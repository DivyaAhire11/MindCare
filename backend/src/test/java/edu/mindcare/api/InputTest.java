package edu.mindcare.api;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import java.util.Map;
import org.junit.jupiter.api.Test;

class InputTest {
    @Test
    void textTrimsRequiredValuesAndRejectsOversizedInput() {
        assertEquals("Alex", Input.text(Map.of("name", " Alex "), "name", "Name", 10, true));
        assertThrows(ApiException.class, () -> Input.text(Map.of("name", "A very long name"),
                "name", "Name", 10, true));
    }

    @Test
    void integerRequiresAWholeValueWithinBounds() {
        assertEquals(2, Input.integer(2, "Year of study", 1, 6));
        assertThrows(ApiException.class, () -> Input.integer(7, "Year of study", 1, 6));
        assertThrows(ApiException.class, () -> Input.integer(2.5, "Year of study", 1, 6));
    }

    @Test
    void passwordPolicyRequiresLengthAndCharacterClasses() {
        Input.password("SecurePass!234");
        assertThrows(ApiException.class, () -> Input.password("weak"));
        assertThrows(ApiException.class, () -> Input.password("LongbutNoSymbol123"));
    }

    @Test
    void registrationPasswordOnlyRequiresANonemptyValueUpToTwoHundredCharacters() {
        Input.registrationPassword("x");
        assertThrows(ApiException.class, () -> Input.registrationPassword(""));
        assertThrows(ApiException.class, () -> Input.registrationPassword(" ".repeat(200)));
        assertThrows(ApiException.class, () -> Input.registrationPassword("x".repeat(201)));
    }
}
