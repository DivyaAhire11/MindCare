package edu.mindcare.api;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeParseException;
import java.util.Map;

public final class Input {
    private Input() {}

    public static String text(Map<String, ?> body, String key, String label, int max, boolean required) {
        Object raw = body.get(key);
        if (raw == null) {
            if (required) throw ApiException.badRequest(label + " is required.");
            return null;
        }
        if (!(raw instanceof String value)) {
            throw ApiException.badRequest(label + " must be text.");
        }
        String result = value.trim();
        if (required && result.isEmpty()) throw ApiException.badRequest(label + " is required.");
        if (result.length() > max) throw ApiException.badRequest(label + " must be " + max + " characters or fewer.");
        return result.isEmpty() ? null : result;
    }

    public static int integer(Object raw, String label, int min, int max) {
        if (raw == null) throw ApiException.badRequest(label + " is required.");
        try {
            int value = raw instanceof Number number ? number.intValue() : Integer.parseInt(raw.toString());
            if (raw instanceof Number number && number.doubleValue() != value) {
                throw ApiException.badRequest(label + " must be a whole number.");
            }
            if (value < min || value > max) throw ApiException.badRequest(label + " must be between " + min + " and " + max + ".");
            return value;
        } catch (NumberFormatException exception) {
            throw ApiException.badRequest(label + " must be a whole number.");
        }
    }

    public static int positiveId(String raw, String label) {
        try {
            int id = Integer.parseInt(raw);
            if (id < 1) throw new NumberFormatException();
            return id;
        } catch (NumberFormatException exception) {
            throw ApiException.badRequest(label + " must be a positive number.");
        }
    }

    public static LocalDate date(Object raw, String label) {
        if (!(raw instanceof String value)) throw ApiException.badRequest("Enter a valid " + label.toLowerCase() + ".");
        try {
            return LocalDate.parse(value);
        } catch (DateTimeParseException exception) {
            throw ApiException.badRequest("Enter a valid " + label.toLowerCase() + ".");
        }
    }

    public static LocalTime time(Object raw, String label) {
        if (!(raw instanceof String value)) throw ApiException.badRequest("Choose a valid " + label.toLowerCase() + ".");
        try {
            return LocalTime.parse(value);
        } catch (DateTimeParseException exception) {
            throw ApiException.badRequest("Choose a valid " + label.toLowerCase() + ".");
        }
    }

    public static String email(Map<String, ?> body) {
        String email = text(body, "email", "Email", 150, true).toLowerCase();
        if (!email.matches("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")) {
            throw ApiException.badRequest("Enter a valid email address.");
        }
        return email;
    }

    public static String phone(Map<String, ?> body) {
        String phone = text(body, "phone", "Phone", 15, false);
        if (phone != null && !phone.matches("^[+()\\d -]{7,15}$")) {
            throw ApiException.badRequest("Enter a valid phone number.");
        }
        return phone;
    }

    public static void password(String password) {
        if (password == null || password.length() < 12 || password.length() > 200
                || !password.matches("(?s).*[a-z].*")
                || !password.matches("(?s).*[A-Z].*")
                || !password.matches("(?s).*\\d.*")
                || !password.matches("(?s).*[^A-Za-z0-9].*")) {
            throw ApiException.badRequest("Use at least 12 characters with uppercase and lowercase letters, a number, and a symbol.");
        }
    }

    public static void registrationPassword(String password) {
        if (password == null || password.isBlank() || password.length() > 200) {
            throw ApiException.badRequest("Enter a password of 1 to 200 characters.");
        }
    }

    public static String requiredString(Object value, String label, int max) {
        if (!(value instanceof String text)) throw ApiException.badRequest(label + " is required.");
        String result = text.trim();
        if (result.isEmpty()) throw ApiException.badRequest(label + " is required.");
        if (result.length() > max) throw ApiException.badRequest(label + " must be " + max + " characters or fewer.");
        return result;
    }
}
