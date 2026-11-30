-- CreateTable
CREATE TABLE `VaultRequest` (
    `id` VARCHAR(191) NOT NULL,
    `projectId` VARCHAR(191) NOT NULL,
    `taskId` VARCHAR(191) NOT NULL,
    `requesterId` VARCHAR(191) NOT NULL,
    `providerId` VARCHAR(191) NOT NULL,
    `secretId` VARCHAR(191) NULL,
    `label` VARCHAR(191) NOT NULL,
    `category` ENUM('api_key', 'connection_string', 'credential', 'other') NOT NULL,
    `environment` ENUM('development', 'staging', 'production', 'other') NOT NULL DEFAULT 'other',
    `description` TEXT NOT NULL,
    `status` ENUM('pending', 'awaiting_requester_confirmation', 'changes_requested', 'confirmed') NOT NULL DEFAULT 'pending',
    `providerConfirmedAt` DATETIME(3) NULL,
    `requesterConfirmedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `VaultRequest_taskId_key`(`taskId`),
    UNIQUE INDEX `VaultRequest_secretId_key`(`secretId`),
    INDEX `VaultRequest_projectId_status_createdAt_idx`(`projectId`, `status`, `createdAt`),
    INDEX `VaultRequest_requesterId_status_idx`(`requesterId`, `status`),
    INDEX `VaultRequest_providerId_status_idx`(`providerId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `VaultRequestMessage` (
    `id` VARCHAR(191) NOT NULL,
    `requestId` VARCHAR(191) NOT NULL,
    `authorId` VARCHAR(191) NOT NULL,
    `body` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `VaultRequestMessage_requestId_createdAt_idx`(`requestId`, `createdAt`),
    INDEX `VaultRequestMessage_authorId_idx`(`authorId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `VaultRequest` ADD CONSTRAINT `VaultRequest_projectId_fkey` FOREIGN KEY (`projectId`) REFERENCES `Project`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VaultRequest` ADD CONSTRAINT `VaultRequest_taskId_fkey` FOREIGN KEY (`taskId`) REFERENCES `Task`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VaultRequest` ADD CONSTRAINT `VaultRequest_requesterId_fkey` FOREIGN KEY (`requesterId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VaultRequest` ADD CONSTRAINT `VaultRequest_providerId_fkey` FOREIGN KEY (`providerId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VaultRequest` ADD CONSTRAINT `VaultRequest_secretId_fkey` FOREIGN KEY (`secretId`) REFERENCES `VaultSecret`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VaultRequestMessage` ADD CONSTRAINT `VaultRequestMessage_requestId_fkey` FOREIGN KEY (`requestId`) REFERENCES `VaultRequest`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VaultRequestMessage` ADD CONSTRAINT `VaultRequestMessage_authorId_fkey` FOREIGN KEY (`authorId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
