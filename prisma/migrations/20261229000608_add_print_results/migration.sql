-- AlterTable
ALTER TABLE `prints` ADD COLUMN `outcome` VARCHAR(16) NULL,
    ADD COLUMN `resultMemo` TEXT NULL;

-- CreateTable
CREATE TABLE `print_photos` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `printId` INTEGER NOT NULL,
    `data` MEDIUMBLOB NOT NULL,
    `size` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `print_photos_printId_idx`(`printId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `print_fits` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `printId` INTEGER NOT NULL,
    `partner` VARCHAR(60) NOT NULL,
    `designMm` DOUBLE NOT NULL,
    `clearanceMm` DOUBLE NOT NULL,
    `verdict` VARCHAR(16) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `print_fits_printId_idx`(`printId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `print_notices` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `key` VARCHAR(255) NOT NULL,
    `title` VARCHAR(100) NOT NULL,
    `body` VARCHAR(500) NOT NULL,
    `path` VARCHAR(100) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `claimedAt` DATETIME(3) NULL,

    UNIQUE INDEX `print_notices_key_key`(`key`),
    INDEX `print_notices_claimedAt_idx`(`claimedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `push_subscriptions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `endpointHash` CHAR(64) NOT NULL,
    `endpoint` TEXT NOT NULL,
    `p256dh` VARCHAR(100) NOT NULL,
    `auth` VARCHAR(50) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `push_subscriptions_endpointHash_key`(`endpointHash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `print_photos` ADD CONSTRAINT `print_photos_printId_fkey` FOREIGN KEY (`printId`) REFERENCES `prints`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `print_fits` ADD CONSTRAINT `print_fits_printId_fkey` FOREIGN KEY (`printId`) REFERENCES `prints`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
