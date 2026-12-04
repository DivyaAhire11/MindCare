package edu.mindcare.auth;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class EmailVerificationSchemaInitializer implements ApplicationRunner {
    private final JdbcTemplate jdbc;

    public EmailVerificationSchemaInitializer(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void run(ApplicationArguments args) {
        jdbc.execute("""
                ALTER TABLE users
                ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT TRUE
                """);
        jdbc.execute("""
                CREATE TABLE IF NOT EXISTS email_verification_tokens (
                    id BIGSERIAL PRIMARY KEY,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    token_hash CHAR(64) NOT NULL UNIQUE,
                    expires_at TIMESTAMPTZ NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    used_at TIMESTAMPTZ
                )
                """);
        jdbc.execute("""
                CREATE INDEX IF NOT EXISTS idx_email_verification_tokens_user_id
                ON email_verification_tokens (user_id)
                """);
    }
}
