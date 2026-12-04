package edu.mindcare.profile;

import edu.mindcare.api.ApiException;
import edu.mindcare.api.Input;
import edu.mindcare.security.AuthService;
import edu.mindcare.security.AuthService.Principal;
import jakarta.servlet.http.HttpSession;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class ProfileController {
    private final JdbcTemplate jdbc;
    private final AuthService auth;
    private final PasswordEncoder passwords;

    public ProfileController(JdbcTemplate jdbc, AuthService auth, PasswordEncoder passwords) {
        this.jdbc = jdbc;
        this.auth = auth;
        this.passwords = passwords;
    }

    @PatchMapping("/profile")
    public Map<String, Object> updateProfile(@RequestBody Map<String, Object> body, HttpSession session) {
        Principal user = auth.requireUser(session, "STUDENT", "COUNSELLOR", "ADMIN");
        String name = Input.text(body, "fullName", "Name", 100, true);
        String phone = Input.phone(body);
        int changed;
        if (user.role().equals("STUDENT")) {
            changed = jdbc.update("""
                    UPDATE users SET full_name = ?, phone = ?
                    WHERE id = ? AND role = 'STUDENT' AND status = 'ACTIVE'
                    """, name, phone, user.id());
        } else if (user.role().equals("COUNSELLOR")) {
            String bio = Input.text(body, "bio", "Biography", 1500, false);
            String languages = Input.text(body, "languages", "Languages", 120, false);
            String office = Input.text(body, "officeLocation", "Office location", 120, true);
            changed = jdbc.update("""
                    UPDATE users SET full_name = ?, phone = ?, bio = ?, languages = ?, office_location = ?
                    WHERE id = ? AND role = 'COUNSELLOR' AND status = 'ACTIVE'
                    """, name, phone, bio, languages, office, user.id());
        } else {
            changed = jdbc.update("""
                    UPDATE users SET full_name = ?, phone = ?
                    WHERE id = ? AND role = 'ADMIN' AND status = 'ACTIVE'
                    """, name, phone, user.id());
        }
        if (changed == 0) throw ApiException.notFound("Profile not found.");
        return Map.of("user", auth.userProfile(user.id()), "message", "Profile saved.");
    }

    @PatchMapping("/password")
    public Map<String, String> changePassword(@RequestBody Map<String, Object> body, HttpSession session) {
        Principal user = auth.requireUser(session, "STUDENT", "COUNSELLOR", "ADMIN");
        Object currentValue = body.get("currentPassword");
        Object newValue = body.get("newPassword");
        Object confirmationValue = body.get("confirmPassword");
        if (!(currentValue instanceof String current) || !(newValue instanceof String next)
                || !(confirmationValue instanceof String confirmation)) {
            throw ApiException.badRequest("Enter your current and new password.");
        }
        if (!next.equals(confirmation)) throw ApiException.badRequest("The new passwords do not match.");
        Input.password(next);
        if (current.equals(next)) throw ApiException.badRequest("Choose a password different from your current one.");
        Map<String, Object> account = jdbc.queryForMap(
                "SELECT password_hash FROM users WHERE id = ? AND status = 'ACTIVE'", user.id());
        if (!passwords.matches(current, (String) account.get("password_hash"))) {
            throw new ApiException(400, "Your current password is incorrect.", "INVALID_PASSWORD");
        }
        jdbc.update("UPDATE users SET password_hash = ? WHERE id = ?", passwords.encode(next), user.id());
        return Map.of("message", "Password changed.");
    }

    @PatchMapping("/profile/notifications")
    public Map<String, Object> updateNotificationPreference(@RequestBody Map<String, Object> body,
                                                            HttpSession session) {
        Principal user = auth.requireUser(session, "STUDENT", "COUNSELLOR", "ADMIN");
        Object enabledValue = body.get("inAppNotificationsEnabled");
        if (!(enabledValue instanceof Boolean enabled)) {
            throw ApiException.badRequest("Choose whether to receive in-app notifications.");
        }
        int changed = jdbc.update("""
                UPDATE users SET in_app_notifications_enabled = ?
                WHERE id = ? AND status = 'ACTIVE'
                """, enabled, user.id());
        if (changed == 0) throw ApiException.notFound("Profile not found.");
        return Map.of("user", auth.userProfile(user.id()), "message", "Notification preference saved.");
    }

    @GetMapping("/profile/export")
    public ResponseEntity<Map<String, Object>> exportData(HttpSession session) {
        Principal user = auth.requireUser(session, "STUDENT", "COUNSELLOR", "ADMIN");
        Map<String, Object> export = new LinkedHashMap<>();
        export.put("profile", auth.userProfile(user.id()));
        List<Map<String, Object>> appointments = List.of();
        if (user.role().equals("STUDENT")) {
            appointments = jdbc.queryForList("""
                    SELECT ap.id, ap.status::text AS status, ap.session_type, ap.student_note,
                           av.available_date, av.start_time, av.end_time, c.full_name AS counsellor
                    FROM appointments ap
                    JOIN availability av ON av.id = ap.availability_id
                    JOIN users c ON c.id = ap.counsellor_id
                    WHERE ap.student_id = ?
                    ORDER BY av.available_date DESC, av.start_time DESC
                    """, user.id());
        } else if (user.role().equals("COUNSELLOR")) {
            appointments = jdbc.queryForList("""
                    SELECT ap.id, ap.status::text AS status, ap.session_type,
                           av.available_date, av.start_time, av.end_time
                    FROM appointments ap
                    JOIN availability av ON av.id = ap.availability_id
                    WHERE ap.counsellor_id = ?
                    ORDER BY av.available_date DESC, av.start_time DESC
                    """, user.id());
        }
        export.put("appointments", appointments);
        export.put("notifications", jdbc.queryForList("""
                SELECT message, link_url, is_read, created_at
                FROM notifications WHERE user_id = ? ORDER BY created_at DESC
                """, user.id()));
        export.put("feedback", jdbc.queryForList("""
                SELECT appointment_id, rating, created_at
                FROM appointment_feedback WHERE student_id = ? ORDER BY created_at DESC
                """, user.id()));
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"mindcare-data.json\"")
                .body(export);
    }
}
