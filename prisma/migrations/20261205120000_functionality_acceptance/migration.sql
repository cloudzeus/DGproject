-- AlterTable
ALTER TABLE `MeetingNote` ADD COLUMN `recordingUrl` TEXT NULL;

-- AlterTable
ALTER TABLE `Notification` MODIFY `type` ENUM('mention', 'assignment', 'due_soon', 'comment', 'status_change', 'question', 'answer', 'approval', 'ticket', 'meeting', 'acceptance') NOT NULL;

-- AlterTable
ALTER TABLE `ProjectRequirement` ADD COLUMN `acceptanceStatus` ENUM('open', 'pending', 'accepted', 'reserved') NOT NULL DEFAULT 'open',
    ADD COLUMN `contractedAt` DATETIME(3) NULL,
    ADD COLUMN `contractedById` VARCHAR(191) NULL,
    ADD COLUMN `estimatedHours` DOUBLE NULL,
    ADD COLUMN `order` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `priceAmount` DECIMAL(12, 2) NULL,
    ADD COLUMN `promptNotes` TEXT NULL,
    ADD COLUMN `requiresTraining` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `sourceContractId` VARCHAR(191) NULL,
    ADD COLUMN `systemKind` ENUM('out_of_contract', 'out_of_scope') NULL;

-- CreateTable
CREATE TABLE `TicketRequirement` (
    `ticketId` VARCHAR(191) NOT NULL,
    `requirementId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `TicketRequirement_requirementId_idx`(`requirementId`),
    PRIMARY KEY (`ticketId`, `requirementId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CustomerQuestionRequirement` (
    `questionId` VARCHAR(191) NOT NULL,
    `requirementId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `CustomerQuestionRequirement_requirementId_idx`(`requirementId`),
    PRIMARY KEY (`questionId`, `requirementId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `MeetingRequirement` (
    `meetingNoteId` VARCHAR(191) NOT NULL,
    `requirementId` VARCHAR(191) NOT NULL,
    `kind` ENUM('meeting', 'training') NOT NULL DEFAULT 'meeting',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `MeetingRequirement_requirementId_idx`(`requirementId`),
    INDEX `MeetingRequirement_requirementId_kind_idx`(`requirementId`, `kind`),
    PRIMARY KEY (`meetingNoteId`, `requirementId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AcceptanceRequest` (
    `id` VARCHAR(191) NOT NULL,
    `projectId` VARCHAR(191) NOT NULL,
    `requirementId` VARCHAR(191) NULL,
    `scope` ENUM('module', 'project') NOT NULL DEFAULT 'module',
    `status` ENUM('pending', 'accepted', 'reserved', 'cancelled') NOT NULL DEFAULT 'pending',
    `requestedById` VARCHAR(191) NOT NULL,
    `requestedToId` VARCHAR(191) NOT NULL,
    `snapshot` JSON NOT NULL,
    `snapshotHash` VARCHAR(191) NOT NULL,
    `openItemsAtRequest` JSON NULL,
    `overrideReason` TEXT NULL,
    `priceAmount` DECIMAL(12, 2) NULL,
    `promptNotes` TEXT NULL,
    `bodyHtml` LONGTEXT NOT NULL,
    `sentEmailMessageId` VARCHAR(191) NULL,
    `reminderCount` INTEGER NOT NULL DEFAULT 0,
    `lastReminderAt` DATETIME(3) NULL,
    `respondedAt` DATETIME(3) NULL,
    `responseComment` TEXT NULL,
    `evidenceKind` ENUM('portal', 'email', 'document') NULL,
    `evidenceIp` VARCHAR(191) NULL,
    `evidenceUserAgent` TEXT NULL,
    `evidenceRespondedById` VARCHAR(191) NULL,
    `evidenceEmailMessageId` VARCHAR(191) NULL,
    `evidenceAttachmentId` VARCHAR(191) NULL,
    `evidenceFromDesignated` BOOLEAN NULL,
    `evidenceNote` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `AcceptanceRequest_projectId_scope_status_idx`(`projectId`, `scope`, `status`),
    INDEX `AcceptanceRequest_requirementId_status_idx`(`requirementId`, `status`),
    INDEX `AcceptanceRequest_requestedById_idx`(`requestedById`),
    INDEX `AcceptanceRequest_requestedToId_idx`(`requestedToId`),
    INDEX `AcceptanceRequest_evidenceRespondedById_idx`(`evidenceRespondedById`),
    INDEX `AcceptanceRequest_status_lastReminderAt_idx`(`status`, `lastReminderAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `ProjectRequirement_projectId_order_idx` ON `ProjectRequirement`(`projectId`, `order`);

-- CreateIndex
CREATE INDEX `ProjectRequirement_projectId_systemKind_idx` ON `ProjectRequirement`(`projectId`, `systemKind`);

-- CreateIndex
CREATE INDEX `ProjectRequirement_acceptanceStatus_idx` ON `ProjectRequirement`(`acceptanceStatus`);

-- CreateIndex
CREATE INDEX `ProjectRequirement_contractedById_idx` ON `ProjectRequirement`(`contractedById`);

-- AddForeignKey
ALTER TABLE `ProjectRequirement` ADD CONSTRAINT `ProjectRequirement_contractedById_fkey` FOREIGN KEY (`contractedById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TicketRequirement` ADD CONSTRAINT `TicketRequirement_ticketId_fkey` FOREIGN KEY (`ticketId`) REFERENCES `Ticket`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TicketRequirement` ADD CONSTRAINT `TicketRequirement_requirementId_fkey` FOREIGN KEY (`requirementId`) REFERENCES `ProjectRequirement`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CustomerQuestionRequirement` ADD CONSTRAINT `CustomerQuestionRequirement_questionId_fkey` FOREIGN KEY (`questionId`) REFERENCES `CustomerQuestion`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CustomerQuestionRequirement` ADD CONSTRAINT `CustomerQuestionRequirement_requirementId_fkey` FOREIGN KEY (`requirementId`) REFERENCES `ProjectRequirement`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MeetingRequirement` ADD CONSTRAINT `MeetingRequirement_meetingNoteId_fkey` FOREIGN KEY (`meetingNoteId`) REFERENCES `MeetingNote`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MeetingRequirement` ADD CONSTRAINT `MeetingRequirement_requirementId_fkey` FOREIGN KEY (`requirementId`) REFERENCES `ProjectRequirement`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AcceptanceRequest` ADD CONSTRAINT `AcceptanceRequest_projectId_fkey` FOREIGN KEY (`projectId`) REFERENCES `Project`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AcceptanceRequest` ADD CONSTRAINT `AcceptanceRequest_requirementId_fkey` FOREIGN KEY (`requirementId`) REFERENCES `ProjectRequirement`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AcceptanceRequest` ADD CONSTRAINT `AcceptanceRequest_requestedById_fkey` FOREIGN KEY (`requestedById`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AcceptanceRequest` ADD CONSTRAINT `AcceptanceRequest_requestedToId_fkey` FOREIGN KEY (`requestedToId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AcceptanceRequest` ADD CONSTRAINT `AcceptanceRequest_evidenceRespondedById_fkey` FOREIGN KEY (`evidenceRespondedById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

