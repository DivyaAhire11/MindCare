package edu.mindcare.appointments;

import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class AppointmentNotificationScheduler {
    private static final Logger log = LoggerFactory.getLogger(AppointmentNotificationScheduler.class);

    private final JdbcTemplate jdbc;
    private final JavaMailSender mailSender;
    private final String fromAddress;

    public AppointmentNotificationScheduler(JdbcTemplate jdbc, JavaMailSender mailSender,
                                            @Value("${mindcare.email.from}") String fromAddress) {
        this.jdbc = jdbc;
        this.mailSender = mailSender;
        this.fromAddress = fromAddress;
    }

    @Scheduled(fixedDelayString = "${mindcare.appointments.notification-poll-interval-ms:60000}")
    @Transactional
    public void dispatch() {
        queueReminders("reminder_24_sent", "about 24 hours", "MindCare session reminder");
        queueReminders("reminder_1_sent", "about 1 hour", "MindCare session reminder");
        sendQueuedEmails();
    }

    private void queueReminders(String flag, String timing, String subject) {
        String window = flag.equals("reminder_24_sent")
                ? "av.available_date + av.start_time <= CURRENT_TIMESTAMP + INTERVAL '24 hours' "
                    + "AND av.available_date + av.start_time > CURRENT_TIMESTAMP + INTERVAL '1 hour'"
                : "av.available_date + av.start_time <= CURRENT_TIMESTAMP + INTERVAL '1 hour' "
                    + "AND av.available_date + av.start_time > CURRENT_TIMESTAMP";
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT ap.id, ap.student_id
                FROM appointments ap
                JOIN availability av ON av.id = ap.availability_id
                WHERE ap.status = 'APPROVED' AND ap.%s = FALSE AND %s
                ORDER BY av.available_date, av.start_time
                LIMIT 50
                FOR UPDATE OF ap SKIP LOCKED
                """.formatted(flag, window));
        for (Map<String, Object> row : rows) {
            int appointmentId = ((Number) row.get("id")).intValue();
            int studentId = ((Number) row.get("student_id")).intValue();
            String message = "Your counselling session is in " + timing + ".";
            jdbc.update("""
                    INSERT INTO notifications (user_id, message, link_url)
                    SELECT id, ?, '/appointments' FROM users
                    WHERE id = ? AND in_app_notifications_enabled = TRUE
                    """, message, studentId);
            jdbc.update("""
                    INSERT INTO appointment_email_outbox (recipient_email, recipient_name, subject, body)
                    SELECT email, full_name, ?, ?
                    FROM users WHERE id = ? AND status = 'ACTIVE'
                    """, subject, "Hello,\n\n" + message + "\n\nSign in to MindCare College to view your appointment details.",
                    studentId);
            jdbc.update("UPDATE appointments SET " + flag + " = TRUE WHERE id = ?", appointmentId);
        }
    }

    private void sendQueuedEmails() {
        List<Map<String, Object>> emails = jdbc.queryForList("""
                SELECT id, recipient_email, recipient_name, subject, body
                FROM appointment_email_outbox
                WHERE sent_at IS NULL AND next_attempt_at <= CURRENT_TIMESTAMP
                ORDER BY id
                LIMIT 20
                FOR UPDATE SKIP LOCKED
                """);
        for (Map<String, Object> email : emails) {
            long id = ((Number) email.get("id")).longValue();
            try {
                SimpleMailMessage message = new SimpleMailMessage();
                message.setFrom(fromAddress);
                message.setTo((String) email.get("recipient_email"));
                message.setSubject((String) email.get("subject"));
                message.setText("Hello " + email.get("recipient_name") + ",\n\n" + email.get("body"));
                mailSender.send(message);
                jdbc.update("UPDATE appointment_email_outbox SET sent_at = CURRENT_TIMESTAMP WHERE id = ?", id);
            } catch (MailException exception) {
                jdbc.update("""
                        UPDATE appointment_email_outbox
                        SET attempts = attempts + 1,
                            next_attempt_at = CURRENT_TIMESTAMP + INTERVAL '5 minutes',
                            last_error = ?
                        WHERE id = ?
                        """, exception.getClass().getSimpleName(), id);
                log.warn("Appointment email delivery failed; it will be retried.");
            }
        }
    }
}
