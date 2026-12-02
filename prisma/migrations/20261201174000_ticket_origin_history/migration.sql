-- Preserve the project where a portal ticket was opened and the employee-only
-- history findings produced during triage.
ALTER TABLE `Ticket`
  ADD COLUMN `originProjectId` VARCHAR(191) NULL,
  ADD COLUMN `aiHistoryAnalysis` TEXT NULL;

CREATE INDEX `Ticket_originProjectId_idx` ON `Ticket`(`originProjectId`);

ALTER TABLE `Ticket`
  ADD CONSTRAINT `Ticket_originProjectId_fkey`
  FOREIGN KEY (`originProjectId`) REFERENCES `Project`(`id`)
  ON DELETE SET NULL ON UPDATE CASCADE;
