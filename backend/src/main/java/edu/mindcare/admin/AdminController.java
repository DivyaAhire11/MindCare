package edu.mindcare.admin;

import edu.mindcare.api.ApiException;
import edu.mindcare.api.Input;
import edu.mindcare.security.AuthService;
import edu.mindcare.security.AuthService.Principal;
import jakarta.servlet.http.HttpSession;
import java.util.List;
import java.util.Map;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin")
public class AdminController {
    private static final List<String> ROLES = List.of("STUDENT", "COUNSELLOR", "ADMIN");
    private final JdbcTemplate jdbc;
    private final AuthService auth;
    private final PasswordEncoder passwords;

    public AdminController(JdbcTemplate jdbc, AuthService auth, PasswordEncoder passwords) {
        this.jdbc = jdbc;
        this.auth = auth;
        this.passwords = passwords;
    }

    @PostMapping("/users")
    public Map<String, Object> createUser(@RequestBody Map<String, Object> body, HttpSession session) {
        auth.requireUser(session, "ADMIN");
        String role = Input.requiredString(body.get("role"), "Role", 20).toUpperCase();
        if (!ROLES.contains(role)) throw ApiException.badRequest("Choose a supported account role.");
        String fullName = Input.text(body, "fullName", "Name", 100, true);
        String email = Input.email(body);
        Object rawPassword = body.get("password");
        if (!(rawPassword instanceof String password)) throw ApiException.badRequest("Enter a valid password.");
        Input.password(password);
        String phone = Input.phone(body);

        String rollNo = null;
        String department = null;
        Integer year = null;
        String designation = null;
        String specialization = null;
        String qualification = null;
        Integer experience = null;
        String bio = null;
        String office = null;
        String languages = null;
        if (role.equals("STUDENT")) {
            rollNo = Input.text(body, "rollNo", "Student ID", 30, true);
            department = Input.text(body, "department", "Department", 80, true);
            year = Input.integer(body.get("yearOfStudy"), "Year of study", 1, 6);
        } else if (role.equals("COUNSELLOR")) {
            designation = Input.text(body, "designation", "Designation", 80, true);
            specialization = Input.text(body, "specialization", "Specialization", 150, true);
            qualification = Input.text(body, "qualification", "Qualification", 150, true);
            Object rawExperience = body.get("experienceYears");
            experience = rawExperience == null || rawExperience.toString().isBlank()
                    ? 0 : Input.integer(rawExperience, "Experience", 0, 60);
            bio = Input.text(body, "bio", "Biography", 1500, false);
            office = Input.text(body, "officeLocation", "Office location", 120, true);
            languages = Input.text(body, "languages", "Languages", 120, false);
        }

        try {
            return jdbc.queryForMap("""
                    INSERT INTO users (
                      full_name, email, password_hash, role, status, phone, roll_no, department, year_of_study,
                      designation, specialization, qualification, experience_years, bio, office_location, languages
                    ) VALUES (?, ?, ?, ?::user_role, 'ACTIVE', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    RETURNING id, full_name, email, role::text AS role, status::text AS status
                    """, fullName, email, passwords.encode(password), role, phone, rollNo, department, year,
                    designation, specialization, qualification, experience, bio, office, languages);
        } catch (DataIntegrityViolationException exception) {
            throw ApiException.conflict("An account already uses that email or student ID.", "DUPLICATE_ACCOUNT");
        }
    }

    @GetMapping("/users")
    public Map<String, Object> users(@RequestParam(required = false) String role,
                                     @RequestParam(required = false) String search,
                                     HttpSession session) {
        auth.requireUser(session, "ADMIN");
        String filterRole = role == null ? "" : role.trim().toUpperCase();
        if (!filterRole.isEmpty() && !ROLES.contains(filterRole)) {
            throw ApiException.badRequest("Choose a supported account role.");
        }
        String query = search == null ? "" : search.trim();
        if (query.length() > 100) throw ApiException.badRequest("Search must be 100 characters or fewer.");
        return Map.of("users", jdbc.queryForList("""
                SELECT id, full_name, email, role::text AS role, status::text AS status,
                       phone, roll_no, department, year_of_study, specialization, created_at
                FROM users
                WHERE (? = '' OR role::text = ?)
                  AND (? = '' OR full_name ILIKE '%' || ? || '%' OR email ILIKE '%' || ? || '%')
                ORDER BY role, full_name LIMIT 200
                """, filterRole, filterRole, query, query, query));
    }

    @PatchMapping("/users/{id}/status")
    public Map<String, Object> updateStatus(@PathVariable String id, @RequestBody Map<String, Object> body,
                                            HttpSession session) {
        Principal admin = auth.requireUser(session, "ADMIN");
        int targetId = Input.positiveId(id, "User");
        String status = Input.requiredString(body.get("status"), "Status", 10).toUpperCase();
        if (!List.of("ACTIVE", "INACTIVE").contains(status)) {
            throw ApiException.badRequest("Choose Active or Inactive.");
        }
        if (targetId == admin.id() && status.equals("INACTIVE")) {
            throw ApiException.badRequest("You cannot deactivate your own account.");
        }
        Map<String, Object> updated;
        try {
            updated = jdbc.queryForMap("""
                    UPDATE users SET status = ?::user_status WHERE id = ?
                    RETURNING id, full_name, email, role::text AS role, status::text AS status
                    """, status, targetId);
        } catch (org.springframework.dao.EmptyResultDataAccessException exception) {
            throw ApiException.notFound("User not found.");
        }
        return Map.of("user", updated, "message", "Account " + status.toLowerCase() + ".");
    }
}
