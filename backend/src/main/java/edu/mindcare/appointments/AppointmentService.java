package edu.mindcare.appointments;

import edu.mindcare.api.ApiException;
import edu.mindcare.api.TransactionLocks;
import edu.mindcare.security.AuthService.Principal;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AppointmentService {
    private static final String APPOINTMENT_SELECT = """
            SELECT ap.id, ap.student_id, ap.counsellor_id, ap.status::text AS status,
                   ap.session_type,
                   ap.created_at, ap.updated_at,
                   COALESCE(s.full_name, 'Former student') AS student_name,
                   s.roll_no, s.department, s.year_of_study,
                   c.full_name AS counsellor_name, c.specialization, c.office_location,
                   av.id AS availability_id, av.available_date, av.start_time, av.end_time,
                   (av.available_date + av.start_time > CURRENT_TIMESTAMP + INTERVAL '2 hours') AS can_cancel,
                   (av.available_date + av.end_time <= CURRENT_TIMESTAMP) AS can_complete,
                   EXISTS (SELECT 1 FROM appointment_feedback fb WHERE fb.appointment_id = ap.id) AS feedback_submitted
            FROM appointments ap
            LEFT JOIN users s ON s.id = ap.student_id
            JOIN users c ON c.id = ap.counsellor_id
            JOIN availability av ON av.id = ap.availability_id
            """;

    private final JdbcTemplate jdbc;

    public AppointmentService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<Map<String, Object>> list(Principal user) {
        String select = switch (user.role()) {
            case "STUDENT" -> APPOINTMENT_SELECT.replace("SELECT ap.id,", "SELECT ap.meeting_link, ap.student_note, ap.id,");
            case "COUNSELLOR" -> APPOINTMENT_SELECT.replace("SELECT ap.id,", "SELECT ap.meeting_link, ap.counsellor_note, ap.student_note, ap.id,");
            default -> APPOINTMENT_SELECT;
        };
        String scope = switch (user.role()) {
            case "STUDENT" -> " WHERE ap.student_id = ?";
            case "COUNSELLOR" -> " WHERE ap.counsellor_id = ?";
            default -> "";
        };
        if (scope.isEmpty()) return jdbc.queryForList(select + " ORDER BY av.available_date DESC, av.start_time DESC");
        return jdbc.queryForList(select + scope + " ORDER BY av.available_date DESC, av.start_time DESC", user.id());
    }

    @Transactional
    public Map<String, Object> book(int studentId, int slotId, String sessionType, String studentNote) {
        Integer student = jdbc.queryForObject(
                "SELECT id FROM users WHERE id = ? AND role = 'STUDENT' AND status = 'ACTIVE' FOR UPDATE",
                Integer.class, studentId);
        if (student == null) throw ApiException.unauthorized("Your student account is inactive.");
        TransactionLocks.lock(jdbc, studentId);

        Integer counsellorId;
        try {
            counsellorId = jdbc.queryForObject("SELECT counsellor_id FROM availability WHERE id = ?", Integer.class, slotId);
        } catch (org.springframework.dao.EmptyResultDataAccessException exception) {
            throw slotUnavailable();
        }
        TransactionLocks.lock(jdbc, counsellorId);

        Map<String, Object> slot;
        try {
            slot = jdbc.queryForMap("""
                    SELECT av.id, av.counsellor_id, av.available_date, av.start_time, av.end_time,
                           av.is_active, av.is_booked, u.role::text AS counsellor_role,
                           u.status::text AS counsellor_status
                    FROM availability av JOIN users u ON u.id = av.counsellor_id
                    WHERE av.id = ? FOR UPDATE OF av, u
                    """, slotId);
        } catch (org.springframework.dao.EmptyResultDataAccessException exception) {
            throw slotUnavailable();
        }
        if (!Boolean.TRUE.equals(slot.get("is_active")) || Boolean.TRUE.equals(slot.get("is_booked"))
                || !"COUNSELLOR".equals(slot.get("counsellor_role"))
                || !"ACTIVE".equals(slot.get("counsellor_status"))) {
            throw slotUnavailable();
        }
        if (((Number) slot.get("counsellor_id")).intValue() == studentId) {
            throw ApiException.badRequest("You cannot book an appointment with your own account.");
        }
        boolean future = jdbc.queryForObject(
                "SELECT (?::date + ?::time) > CURRENT_TIMESTAMP + INTERVAL '2 hours'",
                Boolean.class, slot.get("available_date"), slot.get("start_time"));
        if (!future) throw ApiException.badRequest("Appointments must be booked at least two hours ahead.");

        Integer pendingRequests = jdbc.queryForObject("""
                SELECT COUNT(*) FROM appointments
                WHERE student_id = ? AND status IN ('PENDING', 'SUGGESTED')
                """, Integer.class, studentId);
        if (pendingRequests != null && pendingRequests >= 2) {
            throw ApiException.conflict("You can have no more than two appointment requests waiting at a time.", "PENDING_REQUEST_LIMIT");
        }

        Integer conflict = jdbc.queryForObject("""
                SELECT COUNT(*) FROM appointments ap
                JOIN availability other_slot ON other_slot.id = ap.availability_id
                WHERE ap.status IN ('PENDING', 'APPROVED', 'SUGGESTED')
                  AND other_slot.available_date = ?
                  AND other_slot.start_time < ? AND other_slot.end_time > ?
                  AND (ap.student_id = ? OR ap.counsellor_id = ?)
                """, Integer.class, slot.get("available_date"), slot.get("end_time"), slot.get("start_time"),
                studentId, slot.get("counsellor_id"));
        if (conflict != null && conflict > 0) {
            throw ApiException.conflict("The student or counsellor already has an appointment at that time.", "APPOINTMENT_CONFLICT");
        }
        Integer appointmentId = jdbc.queryForObject("""
                INSERT INTO appointments
                  (student_id, counsellor_id, availability_id, status, session_type, student_note)
                VALUES (?, ?, ?, 'PENDING', ?, ?) RETURNING id
                """, Integer.class, studentId, slot.get("counsellor_id"), slotId, sessionType, studentNote);
        jdbc.update("UPDATE availability SET is_booked = TRUE WHERE id = ?", slotId);
        notify(((Number) slot.get("counsellor_id")).intValue(),
                "A student has requested an appointment. Please review the request.");
        return Map.of("appointmentId", appointmentId, "message", "Request sent. You'll be notified.");
    }

    @Transactional
    public void update(int appointmentId, Principal user, String status, String note, String meetingLink) {
        Map<String, Object> appointment;
        try {
            appointment = jdbc.queryForMap(APPOINTMENT_SELECT + " WHERE ap.id = ? FOR UPDATE OF ap", appointmentId);
        } catch (org.springframework.dao.EmptyResultDataAccessException exception) {
            throw ApiException.notFound("Appointment not found.");
        }
        int studentId = ((Number) appointment.get("student_id")).intValue();
        int counsellorId = ((Number) appointment.get("counsellor_id")).intValue();
        int availabilityId = ((Number) appointment.get("availability_id")).intValue();
        String oldStatus = (String) appointment.get("status");

        if (user.role().equals("STUDENT") && studentId != user.id()
                || user.role().equals("COUNSELLOR") && counsellorId != user.id()) {
            throw ApiException.notFound("Appointment not found.");
        }
        if (!List.of("PENDING", "APPROVED", "SUGGESTED").contains(oldStatus)) {
            throw ApiException.conflict("This appointment is no longer active.", "INVALID_TRANSITION");
        }
        boolean studentAcceptsSuggestion = user.role().equals("STUDENT")
                && oldStatus.equals("SUGGESTED") && status.equals("APPROVED");
        boolean studentDeclinesSuggestion = user.role().equals("STUDENT")
                && oldStatus.equals("SUGGESTED") && status.equals("REJECTED");
        if (user.role().equals("STUDENT") && !status.equals("CANCELLED")
                && !studentAcceptsSuggestion && !studentDeclinesSuggestion) {
            throw ApiException.forbidden("Students may only cancel their own appointments.");
        }
        if (status.equals("APPROVED") || status.equals("REJECTED")) {
            if (!studentAcceptsSuggestion && !studentDeclinesSuggestion
                    && (!user.role().equals("COUNSELLOR") || !oldStatus.equals("PENDING"))) {
                throw invalidTransition("Only the assigned counsellor can decide a pending request.");
            }
        }
        if (status.equals("COMPLETED") || status.equals("NO_SHOW")) {
            if (!user.role().equals("COUNSELLOR") || !oldStatus.equals("APPROVED")) {
                throw invalidTransition("Only the assigned counsellor can close an approved appointment.");
            }
            boolean ended = jdbc.queryForObject(
                    "SELECT (?::date + ?::time) <= CURRENT_TIMESTAMP",
                    Boolean.class, appointment.get("available_date"), appointment.get("end_time"));
            if (!ended) throw ApiException.badRequest("An appointment can only be completed after its scheduled end time.");
        }
        if (status.equals("CANCELLED")) {
            boolean canCancel = jdbc.queryForObject(
                    "SELECT (?::date + ?::time) > CURRENT_TIMESTAMP + INTERVAL '2 hours'",
                    Boolean.class, appointment.get("available_date"), appointment.get("start_time"));
            if (!canCancel && !user.role().equals("ADMIN")) {
                throw new ApiException(400,
                        "Appointments can only be cancelled at least two hours before they start. Contact the support centre for help.",
                        "CANCELLATION_WINDOW");
            }
        }

        String validatedMeetingLink = null;
        if (status.equals("APPROVED") && user.role().equals("COUNSELLOR")
                && "ONLINE".equals(appointment.get("session_type"))) {
            validatedMeetingLink = validateMeetingLink(meetingLink);
        }
        jdbc.update("""
                UPDATE appointments SET status = ?::appointment_status,
                    counsellor_note = COALESCE(?::varchar, counsellor_note),
                    meeting_link = CASE WHEN ? THEN ? ELSE meeting_link END
                WHERE id = ?
                """, status, user.role().equals("COUNSELLOR") ? note : null,
                status.equals("APPROVED") && user.role().equals("COUNSELLOR"), validatedMeetingLink, appointmentId);
        boolean active = status.equals("PENDING") || status.equals("APPROVED") || status.equals("SUGGESTED");
        jdbc.update("UPDATE availability SET is_booked = ? WHERE id = ?", active, availabilityId);
        String message = switch (status) {
            case "APPROVED" -> user.role().equals("STUDENT")
                    ? "The student accepted the suggested appointment time."
                    : "Your appointment request was approved.";
            case "REJECTED" -> user.role().equals("STUDENT")
                    ? "The student declined the suggested appointment time."
                    : "Your appointment request was declined. Please choose another available time.";
            case "CANCELLED" -> user.role().equals("STUDENT")
                    ? "A student has cancelled an appointment." : "An appointment was cancelled.";
            case "COMPLETED" -> "Your counselling session was marked complete.";
            case "NO_SHOW" -> "Your counsellor marked the appointment as missed.";
            default -> throw ApiException.badRequest("Choose a supported appointment status.");
        };
        notify(user.role().equals("STUDENT") ? counsellorId : studentId, message);
    }

    @Transactional
    public Map<String, String> suggestTime(int appointmentId, Principal user, int slotId,
                                           String note, String meetingLink) {
        Map<String, Object> appointment;
        try {
            appointment = jdbc.queryForMap(APPOINTMENT_SELECT.replace("SELECT ap.id,", "SELECT ap.meeting_link, ap.id,")
                    + " WHERE ap.id = ? FOR UPDATE OF ap", appointmentId);
        } catch (org.springframework.dao.EmptyResultDataAccessException exception) {
            throw ApiException.notFound("Appointment not found.");
        }
        int studentId = ((Number) appointment.get("student_id")).intValue();
        int counsellorId = ((Number) appointment.get("counsellor_id")).intValue();
        int oldAvailabilityId = ((Number) appointment.get("availability_id")).intValue();
        if (!user.role().equals("COUNSELLOR") || counsellorId != user.id()) {
            throw ApiException.notFound("Appointment not found.");
        }
        if (!"PENDING".equals(appointment.get("status"))) {
            throw invalidTransition("Only a pending request can receive a different time suggestion.");
        }
        TransactionLocks.lock(jdbc, studentId);
        TransactionLocks.lock(jdbc, counsellorId);

        Map<String, Object> proposed;
        try {
            proposed = jdbc.queryForMap("""
                    SELECT id, counsellor_id, available_date, start_time, end_time, is_active, is_booked
                    FROM availability WHERE id = ? FOR UPDATE
                    """, slotId);
        } catch (org.springframework.dao.EmptyResultDataAccessException exception) {
            throw slotUnavailable();
        }
        if (((Number) proposed.get("counsellor_id")).intValue() != counsellorId
                || !Boolean.TRUE.equals(proposed.get("is_active"))
                || Boolean.TRUE.equals(proposed.get("is_booked"))
                || slotId == oldAvailabilityId) {
            throw slotUnavailable();
        }
        boolean future = jdbc.queryForObject(
                "SELECT (?::date + ?::time) > CURRENT_TIMESTAMP + INTERVAL '2 hours'",
                Boolean.class, proposed.get("available_date"), proposed.get("start_time"));
        if (!future) throw ApiException.badRequest("The suggested time must be at least two hours ahead.");

        Integer conflict = jdbc.queryForObject("""
                SELECT COUNT(*) FROM appointments ap
                JOIN availability other_slot ON other_slot.id = ap.availability_id
                WHERE ap.id <> ? AND ap.status IN ('PENDING', 'APPROVED', 'SUGGESTED')
                  AND other_slot.available_date = ?
                  AND other_slot.start_time < ? AND other_slot.end_time > ?
                  AND (ap.student_id = ? OR ap.counsellor_id = ?)
                """, Integer.class, appointmentId, proposed.get("available_date"), proposed.get("end_time"),
                proposed.get("start_time"), studentId, counsellorId);
        if (conflict != null && conflict > 0) {
            throw ApiException.conflict("The student or counsellor already has an appointment at that time.", "APPOINTMENT_CONFLICT");
        }
        String validatedLink = "ONLINE".equals(appointment.get("session_type"))
                ? validateMeetingLink(meetingLink) : null;
        jdbc.update("""
                UPDATE appointments
                SET availability_id = ?, status = 'SUGGESTED', counsellor_note = ?,
                    meeting_link = COALESCE(?, meeting_link),
                    reminder_24_sent = FALSE, reminder_1_sent = FALSE
                WHERE id = ?
                """, slotId, note, validatedLink, appointmentId);
        notify(studentId, "Your counsellor suggested a different appointment time. Review it in your appointments.");
        return Map.of("message", "Alternative time sent to the student.");
    }

    @Transactional
    public Map<String, String> reschedule(int appointmentId, Principal user, int slotId,
                                         String sessionType, String studentNote) {
        if (!user.role().equals("STUDENT")) throw ApiException.notFound("Appointment not found.");
        if (!List.of("IN_PERSON", "ONLINE", "PHONE").contains(sessionType)) {
            throw ApiException.badRequest("Choose in-person, online, or phone for your session.");
        }
        TransactionLocks.lock(jdbc, user.id());
        Map<String, Object> appointment;
        try {
            appointment = jdbc.queryForMap(APPOINTMENT_SELECT + " WHERE ap.id = ? FOR UPDATE OF ap", appointmentId);
        } catch (org.springframework.dao.EmptyResultDataAccessException exception) {
            throw ApiException.notFound("Appointment not found.");
        }
        if (!userIdEquals(appointment.get("student_id"), user.id())) {
            throw ApiException.notFound("Appointment not found.");
        }
        String status = (String) appointment.get("status");
        if (!List.of("PENDING", "APPROVED", "SUGGESTED").contains(status)) {
            throw ApiException.conflict("Only a pending or approved appointment can be rescheduled.", "INVALID_TRANSITION");
        }
        boolean canReschedule = jdbc.queryForObject(
                "SELECT (?::date + ?::time) > CURRENT_TIMESTAMP + INTERVAL '2 hours'",
                Boolean.class, appointment.get("available_date"), appointment.get("start_time"));
        if (!canReschedule) {
            throw ApiException.badRequest("Appointments can only be rescheduled at least two hours before they start.");
        }
        int oldCounsellorId = ((Number) appointment.get("counsellor_id")).intValue();
        Integer newCounsellorId;
        try {
            newCounsellorId = jdbc.queryForObject("SELECT counsellor_id FROM availability WHERE id = ?",
                    Integer.class, slotId);
        } catch (org.springframework.dao.EmptyResultDataAccessException exception) {
            throw slotUnavailable();
        }
        TransactionLocks.lock(jdbc, Math.min(oldCounsellorId, newCounsellorId));
        if (oldCounsellorId != newCounsellorId.intValue()) {
            TransactionLocks.lock(jdbc, Math.max(oldCounsellorId, newCounsellorId));
        }
        Map<String, Object> proposed;
        try {
            proposed = jdbc.queryForMap("""
                    SELECT av.id, av.counsellor_id, av.available_date, av.start_time, av.end_time,
                           av.is_active, av.is_booked, u.role::text AS counsellor_role,
                           u.status::text AS counsellor_status
                    FROM availability av JOIN users u ON u.id = av.counsellor_id
                    WHERE av.id = ? FOR UPDATE OF av, u
                    """, slotId);
        } catch (org.springframework.dao.EmptyResultDataAccessException exception) {
            throw slotUnavailable();
        }
        if (slotId == ((Number) appointment.get("availability_id")).intValue()
                || !Boolean.TRUE.equals(proposed.get("is_active")) || Boolean.TRUE.equals(proposed.get("is_booked"))
                || !"COUNSELLOR".equals(proposed.get("counsellor_role"))
                || !"ACTIVE".equals(proposed.get("counsellor_status"))) {
            throw slotUnavailable();
        }
        boolean future = jdbc.queryForObject(
                "SELECT (?::date + ?::time) > CURRENT_TIMESTAMP + INTERVAL '2 hours'",
                Boolean.class, proposed.get("available_date"), proposed.get("start_time"));
        if (!future) throw ApiException.badRequest("Appointments must be booked at least two hours ahead.");

        Integer pendingRequests = jdbc.queryForObject("""
                SELECT COUNT(*) FROM appointments
                WHERE student_id = ? AND id <> ? AND status IN ('PENDING', 'SUGGESTED')
                """, Integer.class, user.id(), appointmentId);
        if (pendingRequests != null && pendingRequests >= 2) {
            throw ApiException.conflict("You can have no more than two appointment requests waiting at a time.", "PENDING_REQUEST_LIMIT");
        }
        Integer conflict = jdbc.queryForObject("""
                SELECT COUNT(*) FROM appointments ap
                JOIN availability other_slot ON other_slot.id = ap.availability_id
                WHERE ap.id <> ? AND ap.status IN ('PENDING', 'APPROVED', 'SUGGESTED')
                  AND other_slot.available_date = ?
                  AND other_slot.start_time < ? AND other_slot.end_time > ?
                  AND (ap.student_id = ? OR ap.counsellor_id = ?)
                """, Integer.class, appointmentId, proposed.get("available_date"), proposed.get("end_time"),
                proposed.get("start_time"), user.id(), newCounsellorId);
        if (conflict != null && conflict > 0) {
            throw ApiException.conflict("The student or counsellor already has an appointment at that time.", "APPOINTMENT_CONFLICT");
        }
        Integer changed = jdbc.queryForObject("""
                UPDATE appointments
                SET availability_id = ?, counsellor_id = ?, status = 'PENDING', session_type = ?,
                    student_note = ?, meeting_link = NULL, counsellor_note = NULL,
                    reminder_24_sent = FALSE, reminder_1_sent = FALSE
                WHERE id = ? RETURNING counsellor_id
                """, Integer.class, slotId, newCounsellorId, sessionType, studentNote, appointmentId);
        if (changed == null) throw ApiException.notFound("Appointment not found.");
        notify(changed, "A student has requested to reschedule an appointment. Please review the request.");
        return Map.of("message", "Reschedule request sent. You'll be notified.");
    }

    @Transactional
    public void submitFeedback(int appointmentId, Principal user, int rating) {
        if (!user.role().equals("STUDENT")) throw ApiException.notFound("Appointment not found.");
        int inserted = jdbc.update("""
                INSERT INTO appointment_feedback (appointment_id, student_id, rating)
                SELECT ap.id, ap.student_id, ?
                FROM appointments ap
                WHERE ap.id = ? AND ap.student_id = ? AND ap.status = 'COMPLETED'
                ON CONFLICT (appointment_id) DO NOTHING
                """, rating, appointmentId, user.id());
        if (inserted == 0) {
            throw ApiException.conflict("Feedback is only available once for your completed session.", "FEEDBACK_UNAVAILABLE");
        }
    }

    private void notify(int userId, String message) {
        jdbc.update("""
                INSERT INTO notifications (user_id, message, link_url)
                SELECT id, ?, '/appointments' FROM users
                WHERE id = ? AND in_app_notifications_enabled = TRUE
                """, message, userId);
        jdbc.update("""
                INSERT INTO appointment_email_outbox (recipient_email, recipient_name, subject, body)
                SELECT email, full_name, 'MindCare appointment update', ?
                FROM users WHERE id = ? AND status = 'ACTIVE'
                """, "Hello,\n\n" + message + "\n\nSign in to MindCare College to review your appointment.", userId);
    }

    private static String validateMeetingLink(String raw) {
        if (raw == null || raw.isBlank()) {
            throw ApiException.badRequest("Add the online meeting link before confirming this session.");
        }
        String link = raw.trim();
        try {
            java.net.URI uri = java.net.URI.create(link);
            if (!("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))
                    || uri.getHost() == null) throw new IllegalArgumentException();
        } catch (IllegalArgumentException exception) {
            throw ApiException.badRequest("Enter a valid online meeting link beginning with https://.");
        }
        if (link.length() > 500) throw ApiException.badRequest("The meeting link must be 500 characters or fewer.");
        return link;
    }

    private static boolean userIdEquals(Object value, int userId) {
        return value instanceof Number number && number.intValue() == userId;
    }

    private static ApiException slotUnavailable() {
        return ApiException.conflict("That time is no longer available. Choose another slot.", "SLOT_UNAVAILABLE");
    }

    private static ApiException invalidTransition(String message) {
        return ApiException.conflict(message, "INVALID_TRANSITION");
    }
}
