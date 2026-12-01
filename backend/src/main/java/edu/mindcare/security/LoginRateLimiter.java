package edu.mindcare.security;

import edu.mindcare.api.ApiException;
import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

@Component
public class LoginRateLimiter {
    private static final int MAX_ATTEMPTS = 10;
    private static final Duration WINDOW = Duration.ofMinutes(15);
    private final ConcurrentHashMap<String, Window> attempts = new ConcurrentHashMap<>();

    public void check(String address) {
        Instant now = Instant.now();
        Window window = attempts.compute(address, (key, previous) ->
                previous == null || previous.started().plus(WINDOW).isBefore(now)
                        ? new Window(now, 1)
                        : new Window(previous.started(), previous.count() + 1));
        if (window.count() > MAX_ATTEMPTS) {
            throw new ApiException(429, "Too many sign-in attempts. Please wait a few minutes and try again.", "RATE_LIMITED");
        }
    }

    private record Window(Instant started, int count) {}
}
