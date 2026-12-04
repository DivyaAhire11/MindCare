package edu.mindcare.auth;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;
import edu.mindcare.api.ApiException;
import org.junit.jupiter.api.Test;

class RegistrationPolicyTest {
    @Test
    void acceptsOnlyTheConfiguredCollegeEmailDomain() {
        assertDoesNotThrow(() -> RegistrationPolicy.requireCollegeEmail("student@kkw.edu"));
        assertDoesNotThrow(() -> RegistrationPolicy.requireCollegeEmail("STUDENT@KKW.EDU"));
        assertThrows(ApiException.class, () -> RegistrationPolicy.requireCollegeEmail("student@notkkw.edu"));
    }

    @Test
    void acceptsOnlyListedDepartments() {
        assertDoesNotThrow(() -> RegistrationPolicy.requireDepartment("Information Technology"));
        assertThrows(ApiException.class, () -> RegistrationPolicy.requireDepartment("Unlisted department"));
    }
}
