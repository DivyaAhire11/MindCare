package edu.mindcare.web;

import edu.mindcare.api.ApiException;
import edu.mindcare.security.AuthService;
import jakarta.servlet.http.HttpSession;
import java.util.Map;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
public class PageController {
    private static final Map<String, String> PAGES = Map.ofEntries(
            Map.entry("/appointments", "appointments"),
            Map.entry("/book-appointment", "book-appointment"),
            Map.entry("/counsellors", "counsellors"),
            Map.entry("/availability", "availability"),
            Map.entry("/wellness", "wellness"),
            Map.entry("/support", "support"),
            Map.entry("/profile", "profile"),
            Map.entry("/admin/users", "admin-users")
    );

    private final AuthService auth;

    public PageController(AuthService auth) {
        this.auth = auth;
    }

    public static String dashboardForRole(Object role) {
        if ("COUNSELLOR".equals(role)) return "/counsellor/dashboard";
        if ("ADMIN".equals(role)) return "/admin/dashboard";
        return "/student/dashboard";
    }

    @GetMapping("/")
    public String root(HttpSession session) {
        var user = auth.sessionUser(session);
        return user == null ? "redirect:/login" : "redirect:" + dashboardForRole(user.get("role"));
    }

    @GetMapping({"/login", "/register", "/verify-email"})
    public String authPage(jakarta.servlet.http.HttpServletRequest request, HttpSession session) {
        var user = auth.sessionUser(session);
        if (user != null) return "redirect:" + dashboardForRole(user.get("role"));
        String page = request.getRequestURI().equals("/login") ? "login" : "register";
        return "forward:/pages/" + page + ".html";
    }

    @GetMapping("/cancel-account-deletion")
    public String cancelAccountDeletion() {
        return "forward:/pages/cancel-account-deletion.html";
    }

    @GetMapping("/dashboard")
    public String dashboard(HttpSession session) {
        var user = auth.sessionUser(session);
        if (user == null) return "redirect:/login?reason=session_expired";
        return "redirect:" + dashboardForRole(user.get("role"));
    }

    @GetMapping({"/student/dashboard", "/counsellor/dashboard", "/admin/dashboard"})
    public String roleDashboard(jakarta.servlet.http.HttpServletRequest request, HttpSession session) {
        var user = auth.sessionUser(session);
        if (user == null) return "redirect:/login?reason=session_expired";
        String role = (String) user.get("role");
        String dashboard = dashboardForRole(role);
        if (!request.getRequestURI().equals(dashboard)) {
            throw ApiException.forbidden("You do not have permission to access that dashboard.");
        }
        return "forward:/pages/dashboard.html";
    }

    @GetMapping({"/appointments", "/book-appointment", "/counsellors", "/availability",
            "/wellness", "/support", "/profile", "/admin/users"})
    public String page(jakarta.servlet.http.HttpServletRequest request, HttpSession session) {
        var user = auth.sessionUser(session);
        if (user == null) return "redirect:/login?reason=session_expired";
        String role = (String) user.get("role");
        String uri = request.getRequestURI();
        if ("/book-appointment".equals(uri) && !"STUDENT".equals(role)
                || "/availability".equals(uri) && !"COUNSELLOR".equals(role)
                || "/admin/users".equals(uri) && !"ADMIN".equals(role)
                || "/counsellors".equals(uri) && "COUNSELLOR".equals(role)) {
            throw ApiException.forbidden("You do not have permission to access that page.");
        }
        String page = PAGES.get(uri);
        return "forward:/pages/" + page + ".html";
    }
}
