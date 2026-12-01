package edu.mindcare.security;

import edu.mindcare.api.ApiException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HexFormat;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

@Component
public class ApiSecurityInterceptor implements HandlerInterceptor {
    public static final String CSRF_SESSION_KEY = "mindcare.csrf";
    private final SecureRandom random = new SecureRandom();

    public String csrfToken(HttpSession session) {
        String token = (String) session.getAttribute(CSRF_SESSION_KEY);
        if (token == null) {
            byte[] bytes = new byte[32];
            random.nextBytes(bytes);
            token = HexFormat.of().formatHex(bytes);
            session.setAttribute(CSRF_SESSION_KEY, token);
        }
        return token;
    }

    public String rotateCsrfToken(HttpSession session) {
        session.removeAttribute(CSRF_SESSION_KEY);
        return csrfToken(session);
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        String method = request.getMethod();
        if (method.equals("GET") || method.equals("HEAD") || method.equals("OPTIONS")) return true;
        HttpSession session = request.getSession(false);
        String expected = session == null ? null : (String) session.getAttribute(CSRF_SESSION_KEY);
        String supplied = request.getHeader("X-CSRF-Token");
        if (expected == null || supplied == null
                || !MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), supplied.getBytes(StandardCharsets.UTF_8))) {
            throw new ApiException(403, "Your session has expired. Refresh the page and try again.", "CSRF_INVALID");
        }
        return true;
    }
}
