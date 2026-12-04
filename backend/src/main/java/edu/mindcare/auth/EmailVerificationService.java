package edu.mindcare.auth;

import edu.mindcare.api.ApiException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class EmailVerificationService {
    private static final Logger log = LoggerFactory.getLogger(EmailVerificationService.class);
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final int TOKEN_BYTES = 32;

    private final JdbcTemplate jdbc;
    private final JavaMailSender mailSender;
    private final String fromAddress;
    private final String baseUrl;

    public EmailVerificationService(JdbcTemplate jdbc, JavaMailSender mailSender,
                                    @Value("${mindcare.email.from}") String fromAddress,
                                    @Value("${mindcare.email.base-url}") String baseUrl) {
        this.jdbc = jdbc;
        this.mailSender = mailSender;
        this.fromAddress = fromAddress;
        this.baseUrl = baseUrl.replaceAll("/+$", "");
    }

    @Transactional
    public void sendVerificationEmail(int userId, String email, String fullName) {
        byte[] tokenBytes = new byte[TOKEN_BYTES];
        RANDOM.nextBytes(tokenBytes);
        String token = HexFormat.of().formatHex(tokenBytes);
        String tokenHash = hash(token);

        jdbc.update("""
                DELETE FROM email_verification_tokens
                WHERE user_id = ? OR expires_at <= CURRENT_TIMESTAMP
                """, userId);
        jdbc.update("""
                INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
                VALUES (?, ?, CURRENT_TIMESTAMP + INTERVAL '24 hours')
                """, userId, tokenHash);

        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(fromAddress);
        message.setTo(email);
        message.setSubject("Verify your MindCare College account");
        message.setText("""
                Hello %s,

                Please verify your college email address to finish creating your MindCare account:

                %s/verify-email?token=%s

                This link expires in 24 hours. If you did not request this account, you can ignore this message.
                """.formatted(fullName, baseUrl, token));
        try {
            mailSender.send(message);
        } catch (MailException exception) {
            log.warn("Could not deliver a MindCare account verification email", exception);
            throw new ApiException(503,
                    "We couldn't send a verification email right now. Please try again later.",
                    "EMAIL_DELIVERY_FAILED");
        }
    }

    @Transactional
    public void verify(String token) {
        if (token == null || !token.matches("[a-fA-F0-9]{64}")) {
            throw ApiException.badRequest("This verification link is invalid or expired. Request a new email.");
        }
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT user_id
                FROM email_verification_tokens
                WHERE token_hash = ? AND used_at IS NULL AND expires_at > CURRENT_TIMESTAMP
                FOR UPDATE
                """, hash(token));
        if (rows.isEmpty()) {
            throw ApiException.badRequest("This verification link is invalid or expired. Request a new email.");
        }

        int userId = ((Number) rows.getFirst().get("user_id")).intValue();
        jdbc.update("UPDATE users SET email_verified = TRUE WHERE id = ?", userId);
        jdbc.update("UPDATE email_verification_tokens SET used_at = CURRENT_TIMESTAMP WHERE token_hash = ?", hash(token));
    }

    private static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 is required for verification token storage.", exception);
        }
    }
}
