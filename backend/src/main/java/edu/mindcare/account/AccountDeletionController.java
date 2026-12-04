package edu.mindcare.account;

import edu.mindcare.api.ApiException;
import edu.mindcare.security.AuthService;
import edu.mindcare.security.AuthService.Principal;
import jakarta.servlet.http.HttpSession;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/account/deletion")
public class AccountDeletionController {
    private final AccountDeletionService deletions;
    private final AuthService auth;

    public AccountDeletionController(AccountDeletionService deletions, AuthService auth) {
        this.deletions = deletions;
        this.auth = auth;
    }

    @PostMapping
    public ResponseEntity<Map<String, String>> requestDeletion(
            @RequestBody Map<String, Object> body, HttpSession session) {
        Principal user = auth.requireUser(session, "STUDENT");
        Object currentPassword = body.get("currentPassword");
        Object confirmation = body.get("confirmation");
        if (!(currentPassword instanceof String password) || !(confirmation instanceof String typed)) {
            throw ApiException.badRequest("Enter your current password and type DELETE to confirm.");
        }
        deletions.requestDeletion(user.id(), password, typed);
        session.invalidate();
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(Map.of(
                "message", "Your account has been deactivated. Check your email to cancel deletion within 7 days."));
    }

    @PostMapping("/cancel")
    public Map<String, String> cancelDeletion(@RequestBody Map<String, Object> body) {
        Object token = body.get("token");
        if (!(token instanceof String value)) {
            throw ApiException.badRequest("This account deletion link is invalid or has expired.");
        }
        deletions.cancelDeletion(value);
        return Map.of("message", "Deletion cancelled. You can sign in to your account again.");
    }
}
