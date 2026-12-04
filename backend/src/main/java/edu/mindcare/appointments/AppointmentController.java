package edu.mindcare.appointments;

import edu.mindcare.api.ApiException;
import edu.mindcare.api.Input;
import edu.mindcare.security.AuthService;
import edu.mindcare.security.AuthService.Principal;
import jakarta.servlet.http.HttpSession;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/appointments")
public class AppointmentController {
    private final AuthService auth;
    private final AppointmentService appointments;

    public AppointmentController(AuthService auth, AppointmentService appointments) {
        this.auth = auth;
        this.appointments = appointments;
    }

    @GetMapping
    public Map<String, Object> list(HttpSession session) {
        Principal user = auth.requireUser(session, "STUDENT", "COUNSELLOR", "ADMIN");
        List<Map<String, Object>> rows = appointments.list(user);
        return Map.of("appointments", rows);
    }

    @PostMapping
    public ResponseEntity<Map<String, Object>> book(@RequestBody Map<String, Object> body, HttpSession session) {
        Principal user = auth.requireUser(session, "STUDENT");
        int availabilityId = Input.integer(body.get("availabilityId"), "Availability", 1, Integer.MAX_VALUE);
        String sessionType = Input.requiredString(body.get("sessionType"), "Session type", 20).toUpperCase();
        if (!List.of("IN_PERSON", "ONLINE", "PHONE").contains(sessionType)) {
            throw ApiException.badRequest("Choose in-person, online, or phone for your session.");
        }
        String studentNote = Input.text(body, "studentNote", "Note", 500, false);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(appointments.book(user.id(), availabilityId, sessionType, studentNote));
    }

    @PatchMapping("/{id}")
    public Map<String, String> update(@PathVariable String id, @RequestBody Map<String, Object> body, HttpSession session) {
        Principal user = auth.requireUser(session, "STUDENT", "COUNSELLOR", "ADMIN");
        String status = Input.requiredString(body.get("status"), "Status", 20).toUpperCase();
        if (!List.of("CANCELLED", "APPROVED", "REJECTED", "COMPLETED", "NO_SHOW").contains(status)) {
            throw ApiException.badRequest("Choose a supported appointment status.");
        }
        String note = user.role().equals("COUNSELLOR")
                ? Input.text(body, "counsellorNote", "Note", 500, false) : null;
        String meetingLink = user.role().equals("COUNSELLOR")
                ? Input.text(body, "meetingLink", "Meeting link", 500, false) : null;
        appointments.update(Input.positiveId(id, "Appointment"), user, status, note, meetingLink);
        return Map.of("message", "Appointment updated.");
    }

    @PostMapping("/{id}/suggest")
    public Map<String, String> suggestTime(@PathVariable String id, @RequestBody Map<String, Object> body,
                                           HttpSession session) {
        Principal user = auth.requireUser(session, "COUNSELLOR");
        int availabilityId = Input.integer(body.get("availabilityId"), "Availability", 1, Integer.MAX_VALUE);
        String note = Input.text(body, "counsellorNote", "Note", 500, false);
        String meetingLink = Input.text(body, "meetingLink", "Meeting link", 500, false);
        return appointments.suggestTime(Input.positiveId(id, "Appointment"), user, availabilityId, note, meetingLink);
    }

    @PostMapping("/{id}/reschedule")
    public Map<String, String> reschedule(@PathVariable String id, @RequestBody Map<String, Object> body,
                                          HttpSession session) {
        Principal user = auth.requireUser(session, "STUDENT");
        int availabilityId = Input.integer(body.get("availabilityId"), "Availability", 1, Integer.MAX_VALUE);
        String sessionType = Input.requiredString(body.get("sessionType"), "Session type", 20).toUpperCase();
        if (!List.of("IN_PERSON", "ONLINE", "PHONE").contains(sessionType)) {
            throw ApiException.badRequest("Choose in-person, online, or phone for your session.");
        }
        String studentNote = Input.text(body, "studentNote", "Note", 500, false);
        return appointments.reschedule(Input.positiveId(id, "Appointment"), user, availabilityId, sessionType, studentNote);
    }

    @PostMapping("/{id}/feedback")
    public Map<String, String> feedback(@PathVariable String id, @RequestBody Map<String, Object> body,
                                        HttpSession session) {
        Principal user = auth.requireUser(session, "STUDENT");
        int rating = Input.integer(body.get("rating"), "Feedback rating", 1, 5);
        if (!List.of(1, 3, 5).contains(rating)) {
            throw ApiException.badRequest("Choose a supported feedback response.");
        }
        appointments.submitFeedback(Input.positiveId(id, "Appointment"), user, rating);
        return Map.of("message", "Thank you for sharing private feedback.");
    }
}
