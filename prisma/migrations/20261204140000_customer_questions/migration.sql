-- CreateTable
CREATE TABLE `CustomerQuestion` (
    `id` VARCHAR(191) NOT NULL,
    `projectId` VARCHAR(191) NOT NULL,
    `askedById` VARCHAR(191) NOT NULL,
    `askedToId` VARCHAR(191) NOT NULL,
    `question` TEXT NOT NULL,
    `answer` TEXT NULL,
    `answeredAt` DATETIME(3) NULL,
    `reminderCount` INTEGER NOT NULL DEFAULT 0,
    `lastReminderAt` DATETIME(3) NULL,
    `meetingNoteId` VARCHAR(191) NULL,
    `taskId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `CustomerQuestion_projectId_answeredAt_idx`(`projectId`, `answeredAt`),
    INDEX `CustomerQuestion_askedToId_answeredAt_idx`(`askedToId`, `answeredAt`),
    INDEX `CustomerQuestion_askedById_idx`(`askedById`),
    INDEX `CustomerQuestion_meetingNoteId_idx`(`meetingNoteId`),
    INDEX `CustomerQuestion_taskId_idx`(`taskId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `CustomerQuestion` ADD CONSTRAINT `CustomerQuestion_projectId_fkey` FOREIGN KEY (`projectId`) REFERENCES `Project`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CustomerQuestion` ADD CONSTRAINT `CustomerQuestion_askedById_fkey` FOREIGN KEY (`askedById`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CustomerQuestion` ADD CONSTRAINT `CustomerQuestion_askedToId_fkey` FOREIGN KEY (`askedToId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CustomerQuestion` ADD CONSTRAINT `CustomerQuestion_meetingNoteId_fkey` FOREIGN KEY (`meetingNoteId`) REFERENCES `MeetingNote`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CustomerQuestion` ADD CONSTRAINT `CustomerQuestion_taskId_fkey` FOREIGN KEY (`taskId`) REFERENCES `Task`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

