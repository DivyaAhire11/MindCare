package edu.mindcare.auth;

import edu.mindcare.api.ApiException;
import edu.mindcare.api.Input;
import edu.mindcare.security.ApiSecurityInterceptor;
import edu.mindcare.security.AuthService;
import edu.mindcare.security.LoginRateLimiter;
import edu.mindcare.web.PageController;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class AuthController {
    private final JdbcTemplate jdbc;
    private final AuthService auth;
    private final ApiSecurityInterceptor csrf;
    private final LoginRateLimiter rateLimiter;
    private final PasswordEncoder passwords;
    private final EmailVerificationService emailVerification;
    private final boolean emailVerificationEnabled;

    public AuthController(JdbcTemplate jdbc, AuthService auth, ApiSecurityInterceptor csrf,
                          LoginRateLimiter rateLimiter, PasswordEncoder passwords,
                          EmailVerificationService emailVerification,
                          @Value("${mindcare.email.verification-enabled:false}") boolean emailVerificationEnabled) {
        this.jdbc = jdbc;
        this.auth = auth;
        this.csrf = csrf;
        this.rateLimiter = rateLimiter;
        this.passwords = passwords;
        this.emailVerification = emailVerification;
        this.emailVerificationEnabled = emailVerificationEnabled;
    }

    @GetMapping("/session")
    public Map<String, Object> session(HttpServletRequest request) {
        HttpSession session = request.getSession(true);
        Map<String, Object> body = new LinkedHashMap<>();
        Map<String, Object> user = auth.sessionUser(session);
        body.put("user", user);
        body.put("csrfToken", csrf.csrfToken(session));
        if (user != null) {
            body.put("dashboardUrl", PageController.dashboardForRole(user.get("role")));
            body.put("expiresAt", session.getLastAccessedTime() + session.getMaxInactiveInterval() * 1000L);
        }
        return body;
    }

    @PostMapping("/login")
    public Map<String, Object> login(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        rateLimiter.check(request.getRemoteAddr());
        String email = Input.email(body);
        Object rawPassword = body.get("password");
        if (!(rawPassword instanceof String password) || password.isBlank() || password.length() > 200) {
            throw ApiException.badRequest("Enter a valid password.");
        }
        Map<String, Object> account;
        try {
            account = jdbc.queryForMap(
                    "SELECT id, password_hash, role::text AS role, status::text AS status, email_verified FROM users WHERE lower(email) = ?",
                    email);
        } catch (org.springframework.dao.EmptyResultDataAccessException exception) {
            throw new ApiException(401, "Email or password is incorrect.", "INVALID_CREDENTIALS");
        }
        if (!"ACTIVE".equals(account.get("status"))
                || !passwords.matches(password, (String) account.get("password_hash"))) {
            throw new ApiException(401, "Email or password is incorrect.", "INVALID_CREDENTIALS");
        }
        if (emailVerificationEnabled && !Boolean.TRUE.equals(account.get("email_verified"))) {
            throw new ApiException(403, "Please verify your college email before signing in.", "EMAIL_NOT_VERIFIED");
        }
        HttpSession session = request.getSession(true);
        request.changeSessionId();
        int userId = ((Number) account.get("id")).intValue();
        session.setAttribute("userId", userId);
        session.setAttribute("userRole", account.get("role"));
        jdbc.update("UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?", userId);
        Map<String, Object> user = auth.userProfile(userId);
        return Map.of("user", user, "csrfToken", csrf.rotateCsrfToken(session),
                "dashboardUrl", PageController.dashboardForRole(user.get("role")),
                "expiresAt", session.getLastAccessedTime() + session.getMaxInactiveInterval() * 1000L);
    }

    @PostMapping("/register")
    @Transactional
    public ResponseEntity<Map<String, Object>> register(@RequestBody Map<String, Object> body,
                                                         HttpServletRequest request) {
        rateLimiter.check(request.getRemoteAddr());
        String fullName = Input.text(body, "fullName", "Name", 100, true);
        String email = Input.email(body);
        RegistrationPolicy.requireCollegeEmail(email);
        String rollNo = Input.text(body, "rollNo", "Student ID", 30, true);
        String department = Input.text(body, "department", "Department", 80, true);
        RegistrationPolicy.requireDepartment(department);
        int year = Input.integer(body.get("yearOfStudy"), "Year of study", 1, 6);
        String phone = Input.phone(body);
        Object rawPassword = body.get("password");
        if (!(rawPassword instanceof String password)) throw ApiException.badRequest("Enter a valid password.");
        Input.registrationPassword(password);

        int userId;
        try {
            userId = jdbc.queryForObject("""
                    INSERT INTO users (full_name, email, password_hash, role, status, roll_no, department, year_of_study, phone, email_verified)
                    VALUES (?, ?, ?, 'STUDENT', 'ACTIVE', ?, ?, ?, ?, ?)
                    RETURNING id
                    """, Integer.class, fullName, email, passwords.encode(password), rollNo, department, year, phone,
                    !emailVerificationEnabled);
        } catch (DataIntegrityViolationException exception) {
            throw ApiException.conflict("That email or student ID is already registered.", "DUPLICATE_ACCOUNT");
        }
        if (emailVerificationEnabled) emailVerification.sendVerificationEmail(userId, email, fullName);
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of(
                "email", email,
                "emailVerificationRequired", emailVerificationEnabled,
                "message", emailVerificationEnabled
                        ? "Account created. Please verify your email."
                        : "Account created. You can now sign in."));
    }

    @PostMapping("/verify-email")
    public Map<String, String> verifyEmail(@RequestBody Map<String, Object> body) {
        String token = Input.requiredString(body.get("token"), "Verification token", 64);
        emailVerification.verify(token);
        return Map.of("message", "Your email is verified. You can now sign in.");
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session != null) session.invalidate();
        return ResponseEntity.noContent().build();
    }
}
