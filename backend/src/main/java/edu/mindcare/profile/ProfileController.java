package edu.mindcare.profile;

import edu.mindcare.api.ApiException;
import edu.mindcare.api.Input;
import edu.mindcare.security.AuthService;
import edu.mindcare.security.AuthService.Principal;
import jakarta.servlet.http.HttpSession;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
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
        if (!(currentValue instanceof String current) || !(newValue instanceof String next)) {
            throw ApiException.badRequest("Enter your current and new password.");
        }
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
}
