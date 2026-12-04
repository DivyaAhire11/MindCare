package edu.mindcare.dashboard;

import edu.mindcare.security.AuthService;
import edu.mindcare.security.AuthService.Principal;
import jakarta.servlet.http.HttpSession;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/dashboard")
public class DashboardController {
    private static final String APPOINTMENT_SELECT = """
            SELECT ap.id, ap.student_id, ap.counsellor_id, ap.status::text AS status,
                   ap.session_type,
                   ap.created_at, ap.updated_at,
                   COALESCE(s.full_name, 'Former student') AS student_name,
                   s.roll_no, s.department, s.year_of_study,
                   c.full_name AS counsellor_name, c.specialization, c.office_location,
                   av.id AS availability_id, av.available_date, av.start_time, av.end_time,
                   (av.available_date + av.start_time > CURRENT_TIMESTAMP + INTERVAL '2 hours') AS can_cancel,
                   (av.available_date + av.end_time <= CURRENT_TIMESTAMP) AS can_complete,
                   EXISTS (SELECT 1 FROM appointment_feedback fb WHERE fb.appointment_id = ap.id) AS feedback_submitted
            FROM appointments ap
            LEFT JOIN users s ON s.id = ap.student_id
            JOIN users c ON c.id = ap.counsellor_id
            JOIN availability av ON av.id = ap.availability_id
            """;

    private final JdbcTemplate jdbc;
    private final AuthService auth;

    public DashboardController(JdbcTemplate jdbc, AuthService auth) {
        this.jdbc = jdbc;
        this.auth = auth;
    }

    @GetMapping
    public Map<String, Object> dashboard(HttpSession session) {
        Principal user = auth.requireUser(session, "STUDENT", "COUNSELLOR", "ADMIN");
        Map<String, Object> stats;
        List<Map<String, Object>> appointments;
        List<Map<String, Object>> history = List.of();
        if (user.role().equals("STUDENT")) {
            stats = jdbc.queryForMap("""
                    SELECT
                      COUNT(*) FILTER (WHERE ap.status = 'APPROVED' AND av.available_date + av.start_time > CURRENT_TIMESTAMP)::int AS upcoming,
                      COUNT(*) FILTER (WHERE ap.status IN ('PENDING', 'SUGGESTED'))::int AS pending,
                      COUNT(*) FILTER (WHERE ap.status = 'COMPLETED')::int AS completed
                    FROM appointments ap JOIN availability av ON av.id = ap.availability_id
                    WHERE ap.student_id = ?
                    """, user.id());
            appointments = jdbc.queryForList(APPOINTMENT_SELECT.replace("SELECT ap.id,", "SELECT ap.meeting_link, ap.student_note, ap.id,")
                    + """
                      WHERE ap.student_id = ?
                        AND ap.status IN ('PENDING', 'APPROVED', 'SUGGESTED')
                        AND av.available_date + av.start_time > CURRENT_TIMESTAMP
                      ORDER BY av.available_date, av.start_time LIMIT 8
                      """, user.id());
            history = jdbc.queryForList(APPOINTMENT_SELECT.replace("SELECT ap.id,", "SELECT ap.meeting_link, ap.student_note, ap.id,")
                    + """
                      WHERE ap.student_id = ?
                        AND (ap.status NOT IN ('PENDING', 'APPROVED', 'SUGGESTED')
                          OR av.available_date + av.start_time <= CURRENT_TIMESTAMP)
                      ORDER BY av.available_date DESC, av.start_time DESC LIMIT 8
                      """, user.id());
        } else if (user.role().equals("COUNSELLOR")) {
            stats = jdbc.queryForMap("""
                    SELECT
                      COUNT(*) FILTER (WHERE ap.status = 'PENDING')::int AS pending,
                      COUNT(*) FILTER (WHERE ap.status = 'APPROVED' AND av.available_date + av.start_time > CURRENT_TIMESTAMP)::int AS upcoming,
                      COUNT(*) FILTER (WHERE ap.status = 'COMPLETED')::int AS completed
                    FROM appointments ap JOIN availability av ON av.id = ap.availability_id
                    WHERE ap.counsellor_id = ?
                    """, user.id());
            appointments = jdbc.queryForList(APPOINTMENT_SELECT.replace("SELECT ap.id,", "SELECT ap.meeting_link, ap.counsellor_note, ap.student_note, ap.id,")
                    + """
                      WHERE ap.counsellor_id = ?
                        AND (ap.status IN ('PENDING', 'SUGGESTED')
                          OR (ap.status = 'APPROVED' AND av.available_date + av.start_time > CURRENT_TIMESTAMP))
                      ORDER BY av.available_date, av.start_time LIMIT 10
                      """,
                    user.id());
            history = jdbc.queryForList(APPOINTMENT_SELECT.replace("SELECT ap.id,", "SELECT ap.meeting_link, ap.counsellor_note, ap.student_note, ap.id,")
                    + """
                      WHERE ap.counsellor_id = ?
                        AND (ap.status NOT IN ('PENDING', 'APPROVED', 'SUGGESTED')
                          OR (ap.status = 'APPROVED' AND av.available_date + av.start_time <= CURRENT_TIMESTAMP))
                      ORDER BY av.available_date DESC, av.start_time DESC LIMIT 10
                      """, user.id());
        } else {
            stats = jdbc.queryForMap("""
                    SELECT
                      (SELECT COUNT(*)::int FROM users WHERE role = 'STUDENT' AND status = 'ACTIVE') AS students,
                      (SELECT COUNT(*)::int FROM users WHERE role = 'COUNSELLOR' AND status = 'ACTIVE') AS counsellors,
                      (SELECT COUNT(*)::int FROM appointments WHERE status = 'PENDING') AS pending,
                      (SELECT COUNT(*)::int FROM appointments) AS appointments
                    """);
            appointments = jdbc.queryForList(APPOINTMENT_SELECT + " ORDER BY ap.created_at DESC LIMIT 10");
        }
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("role", user.role());
        response.put("stats", stats);
        response.put("appointments", appointments);
        response.put("history", history);
        return response;
    }
}
