package edu.mindcare.api;

public class ApiException extends RuntimeException {
    private final int status;
    private final String code;

    public ApiException(int status, String message, String code) {
        super(message);
        this.status = status;
        this.code = code;
    }

    public int status() {
        return status;
    }

    public String code() {
        return code;
    }

    public static ApiException badRequest(String message) {
        return new ApiException(400, message, "VALIDATION");
    }

    public static ApiException unauthorized(String message) {
        return new ApiException(401, message, "AUTH_REQUIRED");
    }

    public static ApiException forbidden(String message) {
        return new ApiException(403, message, "FORBIDDEN");
    }

    public static ApiException notFound(String message) {
        return new ApiException(404, message, "NOT_FOUND");
    }

    public static ApiException conflict(String message, String code) {
        return new ApiException(409, message, code);
    }
}
