-- Idempotency key for inbound ticket replies ingested from the shared mailbox:
-- the RFC 5322 Message-Id of the customer's email. Unique so a re-run of the
-- ingest can never write the same reply twice.
ALTER TABLE `TicketMessage`
  ADD COLUMN `inboundMessageId` VARCHAR(191) NULL;

CREATE UNIQUE INDEX `TicketMessage_inboundMessageId_key` ON `TicketMessage`(`inboundMessageId`);
