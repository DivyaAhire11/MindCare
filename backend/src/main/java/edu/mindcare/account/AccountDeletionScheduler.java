package edu.mindcare.account;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.mail.MailException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
public class AccountDeletionScheduler {
    private static final Logger log = LoggerFactory.getLogger(AccountDeletionScheduler.class);

    private final AccountDeletionService deletions;

    public AccountDeletionScheduler(AccountDeletionService deletions) {
        this.deletions = deletions;
    }

    @Scheduled(fixedDelayString = "${mindcare.account.deletion.poll-interval-ms:60000}")
    public void processDeletions() {
        deletions.eraseDueAccounts();
        for (var message : deletions.claimErasureEmails()) {
            long id = ((Number) message.get("id")).longValue();
            try {
                deletions.sendErasureEmail((String) message.get("email_address"));
                deletions.markErasureEmailSent(id);
            } catch (MailException exception) {
                deletions.releaseErasureEmail(id);
                log.warn("Could not deliver an account erasure confirmation; delivery will be retried.");
            }
        }
    }
}
