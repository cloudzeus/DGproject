-- Υπενθυμίσεις και για τα ερωτήματα εργασιών (το CustomerQuestion τα είχε ήδη).
ALTER TABLE `TaskQuestion`
  ADD COLUMN `reminderCount` INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN `lastReminderAt` DATETIME(3) NULL;
