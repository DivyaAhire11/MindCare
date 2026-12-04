package edu.mindcare.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import edu.mindcare.security.ApiSecurityInterceptor;
import edu.mindcare.security.AuthService;
import edu.mindcare.security.LoginRateLimiter;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;

@ExtendWith(MockitoExtension.class)
class AuthControllerTest {
    @Mock
    private JdbcTemplate jdbc;

    @Mock
    private AuthService auth;

    @Mock
    private ApiSecurityInterceptor csrf;

    @Mock
    private LoginRateLimiter rateLimiter;

    @Mock
    private PasswordEncoder passwords;

    @Mock
    private EmailVerificationService emailVerification;

    @Mock
    private HttpServletRequest request;

    @BeforeEach
    void setUp() {
        when(passwords.encode(anyString())).thenReturn("hashed-password");
        when(jdbc.queryForObject(anyString(), eq(Integer.class), any(Object[].class))).thenReturn(42);
    }

    @Test
    void createsAnImmediatelyUsableAccountWithoutSendingEmailByDefault() {
        AuthController controller = controller(false);

        var response = controller.register(registration(), request);

        assertEquals(HttpStatus.CREATED, response.getStatusCode());
        assertEquals(false, response.getBody().get("emailVerificationRequired"));
        assertEquals("Account created. You can now sign in.", response.getBody().get("message"));
        verify(emailVerification, never()).sendVerificationEmail(anyInt(), anyString(), anyString());
        verify(jdbc).queryForObject(contains("INSERT INTO users"), eq(Integer.class),
                eq("Sam Student"), eq("sam@kkw.edu"), eq("hashed-password"), eq("STU-001"),
                eq("Information Technology"), eq(2), eq("9876543210"), eq(true));
    }

    @Test
    void sendsVerificationEmailOnlyWhenExplicitlyEnabled() {
        AuthController controller = controller(true);

        var response = controller.register(registration(), request);

        assertEquals(true, response.getBody().get("emailVerificationRequired"));
        assertEquals("Account created. Please verify your email.", response.getBody().get("message"));
        verify(emailVerification).sendVerificationEmail(42, "sam@kkw.edu", "Sam Student");
        verify(jdbc).queryForObject(contains("INSERT INTO users"), eq(Integer.class),
                eq("Sam Student"), eq("sam@kkw.edu"), eq("hashed-password"), eq("STU-001"),
                eq("Information Technology"), eq(2), eq("9876543210"), eq(false));
    }

    private AuthController controller(boolean verificationEnabled) {
        return new AuthController(jdbc, auth, csrf, rateLimiter, passwords, emailVerification, verificationEnabled);
    }

    private static Map<String, Object> registration() {
        return Map.of(
                "fullName", "Sam Student",
                "email", "sam@kkw.edu",
                "rollNo", "STU-001",
                "department", "Information Technology",
                "yearOfStudy", 2,
                "phone", "9876543210",
                "password", "x");
    }
}
