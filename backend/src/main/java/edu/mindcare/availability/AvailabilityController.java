package edu.mindcare.availability;

import edu.mindcare.api.ApiException;
import edu.mindcare.api.Input;
import edu.mindcare.api.TransactionLocks;
import edu.mindcare.security.AuthService;
import edu.mindcare.security.AuthService.Principal;
import jakarta.servlet.http.HttpSession;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/availability")
public class AvailabilityController {
    private final JdbcTemplate jdbc;
    private final AuthService auth;

    public AvailabilityController(JdbcTemplate jdbc, AuthService auth) {
        this.jdbc = jdbc;
        this.auth = auth;
    }

    @GetMapping
    public Map<String, Object> list(@RequestParam(required = false) String counsellorId, HttpSession session) {
        Principal user = auth.requireUser(session, "STUDENT", "COUNSELLOR", "ADMIN");
        List<Map<String, Object>> rows;
        if (user.role().equals("COUNSELLOR")) {
            rows = jdbc.queryForList("""
                    SELECT av.id, av.counsellor_id, av.available_date, av.start_time, av.end_time,
                           av.is_active, av.is_booked
                    FROM availability av
                    WHERE av.counsellor_id = ? AND av.available_date >= CURRENT_DATE
                    ORDER BY av.available_date, av.start_time
                    """, user.id());
        } else if (user.role().equals("STUDENT")) {
            Integer filter = counsellorId == null || counsellorId.isBlank()
                    ? null : Input.positiveId(counsellorId, "Counsellor");
            rows = jdbc.queryForList("""
                    SELECT av.id, av.counsellor_id, u.full_name AS counsellor_name, u.specialization,
                           u.languages, av.available_date, av.start_time, av.end_time, av.is_booked,
                           EXISTS (
                             SELECT 1 FROM appointments ap
                             JOIN availability booked_slot ON booked_slot.id = ap.availability_id
                             WHERE ap.student_id = ?
                               AND ap.status IN ('PENDING', 'APPROVED', 'SUGGESTED')
                               AND booked_slot.available_date = av.available_date
                               AND booked_slot.start_time < av.end_time
                               AND booked_slot.end_time > av.start_time
                           ) AS student_conflict
                    FROM availability av JOIN users u ON u.id = av.counsellor_id
                    WHERE av.is_active = TRUE
                      AND u.role = 'COUNSELLOR' AND u.status = 'ACTIVE'
                      AND (av.available_date + av.start_time) > CURRENT_TIMESTAMP + INTERVAL '2 hours'
                      AND av.available_date < CURRENT_DATE + INTERVAL '7 days'
                      AND (?::int IS NULL OR av.counsellor_id = ?)
                    ORDER BY av.available_date, av.start_time
                    """, user.id(), filter, filter);
        } else {
            rows = jdbc.queryForList("""
                    SELECT av.id, av.counsellor_id, u.full_name AS counsellor_name, av.available_date,
                           av.start_time, av.end_time, av.is_active, av.is_booked
                    FROM availability av JOIN users u ON u.id = av.counsellor_id
                    WHERE av.available_date >= CURRENT_DATE
                    ORDER BY av.available_date, av.start_time
                    """);
        }
        return Map.of("availability", rows);
    }

    @PostMapping
    @Transactional
    public ResponseEntity<Map<String, Object>> publish(@RequestBody Map<String, Object> body, HttpSession session) {
        Principal user = auth.requireUser(session, "COUNSELLOR");
        LocalDate date = Input.date(body.get("date"), "Date");
        LocalTime start = Input.time(body.get("startTime"), "Start time");
        LocalTime end = Input.time(body.get("endTime"), "End time");
        if (!start.isBefore(end)) throw ApiException.badRequest("Choose a valid start and end time.");
        long minutes = Duration.between(start, end).toMinutes();
        if (minutes < 30 || minutes > 120) throw ApiException.badRequest("Availability must be between 30 and 120 minutes.");

        TransactionLocks.lock(jdbc, user.id());
        boolean future = jdbc.queryForObject("""
                SELECT (?::date + ?::time) > CURRENT_TIMESTAMP + INTERVAL '2 hours'
                   AND (?::date + ?::time) < CURRENT_TIMESTAMP + INTERVAL '90 days'
                """, Boolean.class, date, start, date, start);
        if (!future) throw ApiException.badRequest("Availability must start at least two hours from now and within 90 days.");
        Integer overlap = jdbc.queryForObject("""
                SELECT COUNT(*) FROM availability
                WHERE counsellor_id = ? AND available_date = ? AND is_active = TRUE
                  AND start_time < ? AND end_time > ?
                """, Integer.class, user.id(), date, end, start);
        if (overlap != null && overlap > 0) {
            throw ApiException.conflict("This time overlaps another active availability slot.", "SLOT_CONFLICT");
        }
        Map<String, Object> slot = jdbc.queryForMap("""
                INSERT INTO availability (counsellor_id, available_date, start_time, end_time)
                VALUES (?, ?, ?, ?)
                RETURNING id, counsellor_id, available_date, start_time, end_time, is_active, is_booked
                """, user.id(), date, start, end);
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("availability", slot, "message", "Availability published."));
    }

    @PatchMapping("/{id}")
    public Map<String, String> withdraw(@PathVariable String id, HttpSession session) {
        Principal user = auth.requireUser(session, "COUNSELLOR");
        int slotId = Input.positiveId(id, "Availability");
        int changed = jdbc.update("""
                UPDATE availability av SET is_active = FALSE
                WHERE av.id = ? AND av.counsellor_id = ?
                  AND av.is_active = TRUE AND av.is_booked = FALSE
                  AND av.available_date + av.start_time > CURRENT_TIMESTAMP
                  AND NOT EXISTS (
                    SELECT 1 FROM appointments ap
                    WHERE ap.availability_id = av.id AND ap.status IN ('PENDING', 'APPROVED', 'SUGGESTED')
                  )
                """, slotId, user.id());
        if (changed == 0) {
            throw ApiException.conflict("This slot cannot be withdrawn. It may already be booked or has passed.", "SLOT_UNAVAILABLE");
        }
        return Map.of("message", "Availability withdrawn.");
    }
}
