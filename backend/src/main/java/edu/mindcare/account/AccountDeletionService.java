package edu.mindcare.account;

import edu.mindcare.api.ApiException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AccountDeletionService {
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final List<String> PERSONAL_TABLES = List.of(
            "check_ins", "chat_history", "chat_messages", "feedback", "appointment_feedback",
            "user_preferences", "preferences");
    private static final List<String> SAFETY_CASE_IDENTITY_COLUMNS = List.of(
            "user_id", "student_id", "student_name", "full_name", "email", "phone", "roll_no", "student_id_number");

    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwords;
    private final JavaMailSender mailSender;
    private final String fromAddress;
    private final String baseUrl;
    private final String retentionPolicy;

    public AccountDeletionService(
            JdbcTemplate jdbc,
            PasswordEncoder passwords,
            JavaMailSender mailSender,
            @Value("${mindcare.email.from}") String fromAddress,
            @Value("${mindcare.email.base-url}") String baseUrl,
            @Value("${retention.policy:erase}") String retentionPolicy) {
        this.jdbc = jdbc;
        this.passwords = passwords;
        this.mailSender = mailSender;
        this.fromAddress = fromAddress;
        this.baseUrl = baseUrl.replaceAll("/+$", "");
        this.retentionPolicy = retentionPolicy.trim().toLowerCase(Locale.ROOT);
        if (!List.of("erase", "retain").contains(this.retentionPolicy)) {
            throw new IllegalArgumentException("RETENTION_POLICY must be 'erase' or 'retain'.");
        }
    }

    @Transactional
    public void requestDeletion(int userId, String currentPassword, String confirmation) {
        if (!"DELETE".equals(confirmation)) {
            throw ApiException.badRequest("Type DELETE to confirm account deletion.");
        }
        if (currentPassword == null || currentPassword.isBlank() || currentPassword.length() > 200) {
            throw ApiException.badRequest("Enter your current password.");
        }

        Map<String, Object> account = jdbc.queryForMap("""
                SELECT id, email, password_hash, role::text AS role, status::text AS status
                FROM users WHERE id = ? FOR UPDATE
                """, userId);
        if (!"STUDENT".equals(account.get("role"))) {
            throw ApiException.forbidden("Self-service account deletion is available for student accounts.");
        }
        if (!"ACTIVE".equals(account.get("status"))) {
            throw ApiException.conflict("This account is already inactive.", "ACCOUNT_INACTIVE");
        }
        if (!passwords.matches(currentPassword, (String) account.get("password_hash"))) {
            throw new ApiException(400, "The current password is incorrect.", "INVALID_PASSWORD");
        }

        Integer existingRequest = jdbc.queryForObject(
                "SELECT COUNT(*) FROM account_deletion_requests WHERE user_id = ?",
                Integer.class, userId);
        if (existingRequest != null && existingRequest > 0) {
            throw ApiException.conflict("Account deletion is already scheduled.", "DELETION_ALREADY_SCHEDULED");
        }

        List<Integer> counsellors = jdbc.queryForList("""
                SELECT DISTINCT ap.counsellor_id
                FROM appointments ap
                JOIN availability av ON av.id = ap.availability_id
                WHERE ap.student_id = ?
                  AND ap.status IN ('PENDING', 'APPROVED', 'SUGGESTED')
                  AND (ap.status = 'PENDING' OR av.available_date + av.start_time > CURRENT_TIMESTAMP)
                """, Integer.class, userId);
        jdbc.update("UPDATE users SET status = 'INACTIVE' WHERE id = ?", userId);
        jdbc.update("""
                UPDATE appointments ap SET status = 'CANCELLED'
                FROM availability av
                WHERE ap.availability_id = av.id
                  AND ap.student_id = ?
                  AND ap.status IN ('PENDING', 'APPROVED', 'SUGGESTED')
                  AND (ap.status = 'PENDING' OR av.available_date + av.start_time > CURRENT_TIMESTAMP)
                """, userId);
        for (Integer counsellorId : counsellors) {
            jdbc.update("""
                    INSERT INTO notifications (user_id, message, link_url)
                    VALUES (?, 'A student has requested account deletion. Their pending or upcoming appointment was cancelled.', '/appointments')
                    """, counsellorId);
        }

        String token = newToken();
        jdbc.update("""
                INSERT INTO account_deletion_requests (user_id, token_hash, delete_at)
                VALUES (?, ?, CURRENT_TIMESTAMP + INTERVAL '7 days')
                """, userId, hash(token));
        sendCancellationEmail((String) account.get("email"), token);
    }

    @Transactional
    public void cancelDeletion(String token) {
        if (token == null || !token.matches("[a-fA-F0-9]{64}")) {
            throw invalidCancellationToken();
        }
        List<Integer> users = jdbc.queryForList("""
                SELECT r.user_id
                FROM account_deletion_requests r
                JOIN users u ON u.id = r.user_id
                WHERE r.token_hash = ? AND r.delete_at > CURRENT_TIMESTAMP AND u.status = 'INACTIVE'
                FOR UPDATE OF r, u
                """, Integer.class, hash(token));
        if (users.isEmpty()) throw invalidCancellationToken();

        int userId = users.getFirst();
        int restored = jdbc.update(
                "UPDATE users SET status = 'ACTIVE' WHERE id = ? AND status = 'INACTIVE'", userId);
        if (restored != 1) throw invalidCancellationToken();
        jdbc.update("DELETE FROM account_deletion_requests WHERE user_id = ?", userId);
    }

    @Transactional
    public int eraseDueAccounts() {
        List<Map<String, Object>> accounts = jdbc.queryForList("""
                SELECT r.user_id, r.requested_at, u.email, u.role::text AS role
                FROM account_deletion_requests r
                JOIN users u ON u.id = r.user_id
                WHERE r.delete_at <= CURRENT_TIMESTAMP AND u.status = 'INACTIVE'
                ORDER BY r.delete_at
                FOR UPDATE OF r, u SKIP LOCKED
                """);
        boolean eraseNotes = retentionPolicy.equals("erase");
        for (Map<String, Object> account : accounts) {
            int userId = ((Number) account.get("user_id")).intValue();
            erasePersonalTables(userId);
            int anonymizedAppointments = jdbc.update("""
                    UPDATE appointments
                    SET student_id = NULL,
                        student_note = NULL,
                        counsellor_note = CASE WHEN ? THEN NULL ELSE counsellor_note END
                    WHERE student_id = ? AND status = 'COMPLETED'
                    """, eraseNotes, userId);
            jdbc.update("DELETE FROM appointments WHERE student_id = ? AND status <> 'COMPLETED'", userId);
            jdbc.update("""
                    INSERT INTO account_deletion_audit
                        (account_role, requested_at, retention_policy, anonymized_appointments)
                    VALUES (?, ?, ?, ?)
                    """, account.get("role"), account.get("requested_at"), retentionPolicy, anonymizedAppointments);
            jdbc.update("INSERT INTO account_erasure_email_outbox (email_address) VALUES (?)", account.get("email"));
            jdbc.update("DELETE FROM users WHERE id = ?", userId);
        }
        return accounts.size();
    }

    @Transactional
    public List<Map<String, Object>> claimErasureEmails() {
        List<Map<String, Object>> messages = jdbc.queryForList("""
                SELECT id, email_address
                FROM account_erasure_email_outbox
                WHERE claimed_until IS NULL OR claimed_until <= CURRENT_TIMESTAMP
                ORDER BY id
                LIMIT 20
                FOR UPDATE SKIP LOCKED
                """);
        for (Map<String, Object> message : messages) {
            jdbc.update("""
                    UPDATE account_erasure_email_outbox
                    SET claimed_until = CURRENT_TIMESTAMP + INTERVAL '5 minutes'
                    WHERE id = ?
                    """, message.get("id"));
        }
        return messages;
    }

    @Transactional
    public void markErasureEmailSent(long id) {
        jdbc.update("DELETE FROM account_erasure_email_outbox WHERE id = ?", id);
    }

    @Transactional
    public void releaseErasureEmail(long id) {
        jdbc.update("UPDATE account_erasure_email_outbox SET claimed_until = NULL WHERE id = ?", id);
    }

    public void sendErasureEmail(String emailAddress) {
        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(fromAddress);
        message.setTo(emailAddress);
        message.setSubject("MindCare account deletion complete");
        message.setText("""
                Your MindCare account and associated personal profile data have been erased.
                Completed appointment records, if retained under the configured retention policy,
                have been anonymised.
                """);
        mailSender.send(message);
    }

    private void erasePersonalTables(int userId) {
        for (String table : PERSONAL_TABLES) {
            deleteOptionalUserRows(table, userId);
        }
        if (retentionPolicy.equals("erase")) {
            deleteOptionalUserRows("safety_cases", userId);
        } else {
            anonymizeOptionalSafetyCases(userId);
        }
    }

    private void deleteOptionalUserRows(String table, int userId) {
        if (!tableExists(table)) return;
        List<String> ownerColumns = existingColumns(table, List.of("user_id", "student_id"));
        if (ownerColumns.isEmpty()) {
            throw new IllegalStateException("A personal-data table is missing its account owner column.");
        }
        String predicate = String.join(" OR ", ownerColumns.stream().map(column -> column + " = ?").toList());
        Object[] parameters = ownerColumns.stream().map(column -> (Object) userId).toArray();
        jdbc.update("DELETE FROM " + table + " WHERE " + predicate, parameters);
    }

    private void anonymizeOptionalSafetyCases(int userId) {
        String table = "safety_cases";
        if (!tableExists(table)) return;
        List<String> columns = existingColumns(table, SAFETY_CASE_IDENTITY_COLUMNS);
        if (!columns.contains("user_id") && !columns.contains("student_id")) {
            throw new IllegalStateException("Safety-case records are missing their account owner column.");
        }
        List<String> required = columns.stream().filter(column -> !columnNullable(table, column)).toList();
        if (!required.isEmpty()) {
            throw new IllegalStateException("Safety-case identity fields must allow anonymisation before account erasure.");
        }
        List<String> owners = columns.stream().filter(column -> column.equals("user_id") || column.equals("student_id")).toList();
        String assignments = String.join(", ", columns.stream().map(column -> column + " = NULL").toList());
        String predicate = String.join(" OR ", owners.stream().map(column -> column + " = ?").toList());
        Object[] parameters = owners.stream().map(column -> (Object) userId).toArray();
        jdbc.update("UPDATE " + table + " SET " + assignments + " WHERE " + predicate, parameters);
    }

    private boolean tableExists(String table) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (
                  SELECT 1 FROM information_schema.tables
                  WHERE table_schema = current_schema() AND table_name = ?
                )
                """, Boolean.class, table));
    }

    private List<String> existingColumns(String table, List<String> candidates) {
        List<String> existing = new ArrayList<>();
        for (String column : candidates) {
            Boolean found = jdbc.queryForObject("""
                    SELECT EXISTS (
                      SELECT 1 FROM information_schema.columns
                      WHERE table_schema = current_schema()
                        AND table_name = ? AND column_name = ?
                    )
                    """, Boolean.class, table, column);
            if (Boolean.TRUE.equals(found)) existing.add(column);
        }
        return existing;
    }

    private boolean columnNullable(String table, String column) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT is_nullable = 'YES'
                FROM information_schema.columns
                WHERE table_schema = current_schema()
                  AND table_name = ? AND column_name = ?
                """, Boolean.class, table, column));
    }

    private void sendCancellationEmail(String email, String token) {
        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(fromAddress);
        message.setTo(email);
        message.setSubject("Confirm your MindCare account deletion");
        message.setText("""
                Your account has been deactivated and pending or upcoming appointments have been cancelled.
                Your account will be erased in 7 days. To cancel deletion and restore sign-in, open this link
                within 7 days:

                %s/cancel-account-deletion#token=%s

                If you did not request this, use the link to cancel the deletion.
                """.formatted(baseUrl, token));
        try {
            mailSender.send(message);
        } catch (MailException exception) {
            throw new ApiException(503,
                    "We couldn't send the account deletion email. Your account was not deactivated; please try again.",
                    "EMAIL_DELIVERY_FAILED");
        }
    }

    private static String newToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }

    private static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 is required for account deletion tokens.");
        }
    }

    private static ApiException invalidCancellationToken() {
        return ApiException.badRequest("This account deletion link is invalid or has expired.");
    }
}
