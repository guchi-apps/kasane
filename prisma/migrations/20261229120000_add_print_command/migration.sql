-- CreateTable
CREATE TABLE `print_commands` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `kind` VARCHAR(8) NOT NULL,
    `status` VARCHAR(16) NOT NULL,
    `fileId` INTEGER NULL,
    `jobName` VARCHAR(255) NOT NULL,
    `md5` VARCHAR(32) NULL,
    `size` BIGINT NULL,
    `material` VARCHAR(20) NULL,
    `message` VARCHAR(200) NULL,
    `createdAt` DATETIME(3) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `claimedAt` DATETIME(3) NULL,
    `sentAt` DATETIME(3) NULL,
    `dismissedAt` DATETIME(3) NULL,

    INDEX `print_commands_status_idx`(`status`),
    INDEX `print_commands_fileId_idx`(`fileId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `print_commands` ADD CONSTRAINT `print_commands_fileId_fkey` FOREIGN KEY (`fileId`) REFERENCES `files`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

