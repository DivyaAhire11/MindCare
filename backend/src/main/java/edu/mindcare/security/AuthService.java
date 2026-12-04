package edu.mindcare.security;

import edu.mindcare.api.ApiException;
import jakarta.servlet.http.HttpSession;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class AuthService {
    private static final String USER_FIELDS = """
            id, full_name, email, role::text AS role, status::text AS status, email_verified, phone,
            roll_no, department, year_of_study, designation, specialization, qualification,
            experience_years, bio, office_location, languages, in_app_notifications_enabled
            """;

    private final JdbcTemplate jdbc;
    private final boolean emailVerificationEnabled;

    public AuthService(JdbcTemplate jdbc,
                       @Value("${mindcare.email.verification-enabled:false}") boolean emailVerificationEnabled) {
        this.jdbc = jdbc;
        this.emailVerificationEnabled = emailVerificationEnabled;
    }

    public Map<String, Object> userProfile(int userId) {
        return jdbc.queryForMap("SELECT " + USER_FIELDS + " FROM users WHERE id = ?", userId);
    }

    public Map<String, Object> sessionUser(HttpSession session) {
        Object rawId = session.getAttribute("userId");
        if (!(rawId instanceof Number number)) return null;
        try {
            Map<String, Object> user = userProfile(number.intValue());
            if (!"ACTIVE".equals(user.get("status"))
                    || (emailVerificationEnabled && !Boolean.TRUE.equals(user.get("email_verified")))) {
                session.removeAttribute("userId");
                session.removeAttribute("userRole");
                return null;
            }
            session.setAttribute("userRole", user.get("role"));
            return user;
        } catch (org.springframework.dao.EmptyResultDataAccessException exception) {
            session.removeAttribute("userId");
            session.removeAttribute("userRole");
            return null;
        }
    }

    public Principal requireUser(HttpSession session, String... allowedRoles) {
        if (session == null || !(session.getAttribute("userId") instanceof Number number)) {
            throw ApiException.unauthorized("Please sign in to continue.");
        }
        Map<String, Object> user;
        try {
            user = jdbc.queryForMap(
                    "SELECT id, role::text AS role, status::text AS status, email_verified FROM users WHERE id = ?",
                    number.intValue());
        } catch (org.springframework.dao.EmptyResultDataAccessException exception) {
            session.removeAttribute("userId");
            throw ApiException.unauthorized("Please sign in to continue.");
        }
        if (!"ACTIVE".equals(user.get("status"))) {
            session.removeAttribute("userId");
            session.removeAttribute("userRole");
            throw ApiException.unauthorized("Your account is inactive. Contact your college administrator.");
        }
        if (emailVerificationEnabled && !Boolean.TRUE.equals(user.get("email_verified"))) {
            session.removeAttribute("userId");
            session.removeAttribute("userRole");
            throw new ApiException(403, "Please verify your college email before continuing.", "EMAIL_NOT_VERIFIED");
        }
        String role = (String) user.get("role");
        session.setAttribute("userRole", role);
        if (allowedRoles.length > 0 && Arrays.stream(allowedRoles).noneMatch(role::equals)) {
            throw ApiException.forbidden("You do not have permission to do that.");
        }
        return new Principal(number.intValue(), role);
    }

    public record Principal(int id, String role) {}
}
