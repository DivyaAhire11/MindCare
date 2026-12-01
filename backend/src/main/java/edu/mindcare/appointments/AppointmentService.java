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
                   ap.counsellor_note, ap.created_at, ap.updated_at,
                   s.full_name AS student_name, s.roll_no, s.department, s.year_of_study,
                   c.full_name AS counsellor_name, c.specialization, c.office_location,
                   av.id AS availability_id, av.available_date, av.start_time, av.end_time,
                   (av.available_date + av.start_time > CURRENT_TIMESTAMP + INTERVAL '2 hours') AS can_cancel,
                   (av.available_date + av.end_time <= CURRENT_TIMESTAMP) AS can_complete
            FROM appointments ap
            JOIN users s ON s.id = ap.student_id
            JOIN users c ON c.id = ap.counsellor_id
            JOIN availability av ON av.id = ap.availability_id
            """;

    private final JdbcTemplate jdbc;

    public AppointmentService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<Map<String, Object>> list(Principal user) {
        String scope = switch (user.role()) {
            case "STUDENT" -> " WHERE ap.student_id = ?";
            case "COUNSELLOR" -> " WHERE ap.counsellor_id = ?";
            default -> "";
        };
        if (scope.isEmpty()) return jdbc.queryForList(APPOINTMENT_SELECT + " ORDER BY av.available_date DESC, av.start_time DESC");
        return jdbc.queryForList(APPOINTMENT_SELECT + scope + " ORDER BY av.available_date DESC, av.start_time DESC", user.id());
    }

    @Transactional
    public Map<String, Object> book(int studentId, int slotId) {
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

        Integer conflict = jdbc.queryForObject("""
                SELECT COUNT(*) FROM appointments ap
                JOIN availability other_slot ON other_slot.id = ap.availability_id
                WHERE ap.status IN ('PENDING', 'APPROVED')
                  AND other_slot.available_date = ?
                  AND other_slot.start_time < ? AND other_slot.end_time > ?
                  AND (ap.student_id = ? OR ap.counsellor_id = ?)
                """, Integer.class, slot.get("available_date"), slot.get("end_time"), slot.get("start_time"),
                studentId, slot.get("counsellor_id"));
        if (conflict != null && conflict > 0) {
            throw ApiException.conflict("The student or counsellor already has an appointment at that time.", "APPOINTMENT_CONFLICT");
        }
        Integer appointmentId = jdbc.queryForObject("""
                INSERT INTO appointments (student_id, counsellor_id, availability_id, status)
                VALUES (?, ?, ?, 'PENDING') RETURNING id
                """, Integer.class, studentId, slot.get("counsellor_id"), slotId);
        jdbc.update("UPDATE availability SET is_booked = TRUE WHERE id = ?", slotId);
        notify(((Number) slot.get("counsellor_id")).intValue(),
                "A student has requested an appointment. Please review the request.");
        return Map.of("appointmentId", appointmentId, "message", "Your request was sent to the counsellor.");
    }

    @Transactional
    public void update(int appointmentId, Principal user, String status, String note) {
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
        if (!List.of("PENDING", "APPROVED").contains(oldStatus)) {
            throw ApiException.conflict("This appointment is no longer active.", "INVALID_TRANSITION");
        }
        if (user.role().equals("STUDENT") && !status.equals("CANCELLED")) {
            throw ApiException.forbidden("Students may only cancel their own appointments.");
        }
        if (status.equals("APPROVED") || status.equals("REJECTED")) {
            if (!user.role().equals("COUNSELLOR") || !oldStatus.equals("PENDING")) {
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

        jdbc.update("""
                UPDATE appointments SET status = ?::appointment_status,
                    counsellor_note = COALESCE(?::varchar, counsellor_note)
                WHERE id = ?
                """, status, user.role().equals("COUNSELLOR") ? note : null, appointmentId);
        boolean active = status.equals("PENDING") || status.equals("APPROVED");
        jdbc.update("UPDATE availability SET is_booked = ? WHERE id = ?", active, availabilityId);
        String message = switch (status) {
            case "APPROVED" -> "Your appointment request was approved.";
            case "REJECTED" -> "Your appointment request was declined. Please choose another available time.";
            case "CANCELLED" -> user.role().equals("STUDENT")
                    ? "A student has cancelled an appointment." : "An appointment was cancelled.";
            case "COMPLETED" -> "Your counselling session was marked complete.";
            case "NO_SHOW" -> "Your counsellor marked the appointment as missed.";
            default -> throw ApiException.badRequest("Choose a supported appointment status.");
        };
        notify(user.role().equals("STUDENT") ? counsellorId : studentId, message);
    }

    private void notify(int userId, String message) {
        jdbc.update("INSERT INTO notifications (user_id, message, link_url) VALUES (?, ?, '/appointments')", userId, message);
    }

    private static ApiException slotUnavailable() {
        return ApiException.conflict("That time is no longer available. Choose another slot.", "SLOT_UNAVAILABLE");
    }

    private static ApiException invalidTransition(String message) {
        return ApiException.conflict(message, "INVALID_TRANSITION");
    }
}
