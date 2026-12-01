package edu.mindcare.directory;

import edu.mindcare.api.ApiException;
import edu.mindcare.api.Input;
import edu.mindcare.security.AuthService;
import jakarta.servlet.http.HttpSession;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class DirectoryController {
    private final JdbcTemplate jdbc;
    private final AuthService auth;

    public DirectoryController(JdbcTemplate jdbc, AuthService auth) {
        this.jdbc = jdbc;
        this.auth = auth;
    }

    @GetMapping("/counsellors")
    public Map<String, Object> counsellors(HttpSession session) {
        auth.requireUser(session, "STUDENT", "COUNSELLOR", "ADMIN");
        return Map.of("counsellors", jdbc.queryForList("""
                SELECT id, full_name, designation, specialization, qualification, experience_years,
                       bio, office_location, languages
                FROM users WHERE role = 'COUNSELLOR' AND status = 'ACTIVE'
                ORDER BY full_name
                """));
    }

    @GetMapping("/resources")
    public Map<String, Object> resources(@RequestParam(required = false) String search, HttpSession session) {
        auth.requireUser(session, "STUDENT", "COUNSELLOR", "ADMIN");
        String query = search == null ? "" : search.trim();
        if (query.length() > 100) throw ApiException.badRequest("Search must be 100 characters or fewer.");
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT id, category, title, summary, content, resource_type::text AS resource_type, read_minutes
                FROM wellness_resources
                WHERE is_published = TRUE
                  AND (? = '' OR to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(summary, '') || ' '
                    || coalesce(content, '') || ' ' || coalesce(category, ''))
                    @@ plainto_tsquery('simple', ?))
                ORDER BY category, title
                """, query, query);
        return Map.of("resources", rows);
    }

    @GetMapping("/support")
    public Map<String, Object> support(HttpSession session) {
        auth.requireUser(session, "STUDENT", "COUNSELLOR", "ADMIN");
        return Map.of("contacts", jdbc.queryForList("""
                SELECT id, name, contact_type::text AS contact_type, description, phone, email, website, available_hours
                FROM support_contacts WHERE is_active = TRUE ORDER BY display_order, name
                """));
    }

    @GetMapping("/notifications")
    public Map<String, Object> notifications(HttpSession session) {
        AuthService.Principal user = auth.requireUser(session, "STUDENT", "COUNSELLOR", "ADMIN");
        return Map.of("notifications", jdbc.queryForList("""
                SELECT id, message, link_url, is_read, created_at
                FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30
                """, user.id()));
    }

    @PatchMapping("/notifications/{id}/read")
    public Map<String, String> markRead(@PathVariable String id, @RequestBody Map<String, Object> ignored,
                                        HttpSession session) {
        AuthService.Principal user = auth.requireUser(session, "STUDENT", "COUNSELLOR", "ADMIN");
        int changed = jdbc.update("UPDATE notifications SET is_read = TRUE WHERE id = ? AND user_id = ?",
                Input.positiveId(id, "Notification"), user.id());
        if (changed == 0) throw ApiException.notFound("Notification not found.");
        return Map.of("message", "Notification marked as read.");
    }
}
