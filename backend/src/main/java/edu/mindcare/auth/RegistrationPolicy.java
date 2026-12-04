package edu.mindcare.auth;

import edu.mindcare.api.ApiException;
import java.util.List;
import java.util.Locale;

public final class RegistrationPolicy {
    public static final String EMAIL_DOMAIN = "kkw.edu";
    public static final List<String> DEPARTMENTS = List.of(
            "Master of Computer Application (MCA)",
            "Master of Business Administration (MBA)",
            "Robotics and Automation",
            "Mechanical Engineering",
            "Information Technology",
            "Electronics & Telecommunication Engineering",
            "Electrical Engineering",
            "Computer Science and Design",
            "Computer Engineering",
            "Civil Engineering",
            "Chemical Engineering",
            "Artificial Intelligence and Data Science",
            "Applied Science and Mathematics"
    );

    private RegistrationPolicy() {}

    public static void requireCollegeEmail(String email) {
        if (!email.toLowerCase(Locale.ROOT).endsWith("@" + EMAIL_DOMAIN)) {
            throw ApiException.badRequest("Use your @kkw.edu college email address.");
        }
    }

    public static void requireDepartment(String department) {
        if (!DEPARTMENTS.contains(department)) {
            throw ApiException.badRequest("Choose a department from the list.");
        }
    }
}
