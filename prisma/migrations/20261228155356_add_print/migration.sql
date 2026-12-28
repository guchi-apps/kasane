-- CreateTable
CREATE TABLE `prints` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `jobName` VARCHAR(255) NOT NULL,
    `status` VARCHAR(16) NOT NULL,
    `startedAt` DATETIME(3) NOT NULL,
    `endedAt` DATETIME(3) NULL,
    `progress` INTEGER NULL,
    `usedG` DOUBLE NULL,
    `estimated` BOOLEAN NOT NULL DEFAULT false,
    `usageKey` VARCHAR(200) NULL,
    `spoolName` VARCHAR(60) NULL,
    `deduction` VARCHAR(20) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `prints_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
