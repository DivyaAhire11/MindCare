package edu.mindcare.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import edu.mindcare.api.ApiException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.MailSendException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;

@ExtendWith(MockitoExtension.class)
class EmailVerificationServiceTest {
    @Mock
    private JdbcTemplate jdbc;

    @Mock
    private JavaMailSender mailSender;

    private EmailVerificationService verification;

    @BeforeEach
    void setUp() {
        verification = new EmailVerificationService(jdbc, mailSender, "no-reply@kkw.edu", "https://mindcare.example");
    }

    @Test
    void sendsRawTokenByEmailAndStoresOnlyItsHash() throws Exception {
        verification.sendVerificationEmail(17, "student@kkw.edu", "Student Name");

        ArgumentCaptor<SimpleMailMessage> messageCaptor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mailSender).send(messageCaptor.capture());
        Matcher tokenMatcher = Pattern.compile("/verify-email\\?token=([a-f0-9]{64})")
                .matcher(messageCaptor.getValue().getText());
        assertTrue(tokenMatcher.find());
        String token = tokenMatcher.group(1);

        ArgumentCaptor<Object> hashCaptor = ArgumentCaptor.forClass(Object.class);
        verify(jdbc).update(contains("INSERT INTO email_verification_tokens"), eq(17), hashCaptor.capture());
        String storedHash = String.valueOf(hashCaptor.getValue());
        String expectedHash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(token.getBytes(StandardCharsets.UTF_8)));
        assertEquals(expectedHash, storedHash);
        assertTrue(messageCaptor.getValue().getText().contains("https://mindcare.example/verify-email?token="));
    }

    @Test
    void rejectsMalformedVerificationTokensWithoutDatabaseAccess() {
        assertThrows(ApiException.class, () -> verification.verify("not-a-token"));
        verifyNoInteractions(jdbc);
    }

    @Test
    void marksTheAccountVerifiedAndConsumesTheToken() throws Exception {
        String token = "a".repeat(64);
        String expectedHash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(token.getBytes(StandardCharsets.UTF_8)));
        when(jdbc.queryForList(contains("SELECT user_id"), any(Object[].class)))
                .thenReturn(List.of(Map.<String, Object>of("user_id", 17)));

        verification.verify(token);

        verify(jdbc).update(contains("UPDATE users SET email_verified"), eq(17));
        verify(jdbc).update(contains("UPDATE email_verification_tokens SET used_at"), eq(expectedHash));
    }

    @Test
    void reportsMailDeliveryFailure() {
        doThrow(new MailSendException("SMTP unavailable")).when(mailSender).send(any(SimpleMailMessage.class));

        assertThrows(ApiException.class, () -> verification.sendVerificationEmail(17, "student@kkw.edu", "Student Name"));
    }
}
