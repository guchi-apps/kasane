-- AlterTable
ALTER TABLE `print_commands` ADD COLUMN `sliceDriveFileId` VARCHAR(128) NULL;

-- CreateTable
CREATE TABLE `slices` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `fileId` INTEGER NOT NULL,
    `status` VARCHAR(8) NOT NULL,
    `attempt` INTEGER NOT NULL DEFAULT 1,
    `support` BOOLEAN NOT NULL,
    `copies` INTEGER NOT NULL,
    `orient` BOOLEAN NOT NULL,
    `material` VARCHAR(20) NOT NULL,
    `sourceMd5` VARCHAR(32) NOT NULL,
    `message` VARCHAR(200) NULL,
    `driveFileId` VARCHAR(128) NULL,
    `md5` VARCHAR(32) NULL,
    `usedG` DOUBLE NULL,
    `minutes` INTEGER NULL,
    `bedTemp` INTEGER NULL,
    `layerHeight` DOUBLE NULL,
    `requestedAt` DATETIME(3) NOT NULL,
    `claimedAt` DATETIME(3) NULL,
    `finishedAt` DATETIME(3) NULL,

    UNIQUE INDEX `slices_fileId_key`(`fileId`),
    INDEX `slices_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `slices` ADD CONSTRAINT `slices_fileId_fkey` FOREIGN KEY (`fileId`) REFERENCES `files`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
