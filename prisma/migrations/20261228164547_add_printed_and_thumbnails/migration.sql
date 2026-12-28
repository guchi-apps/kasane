-- AlterTable
ALTER TABLE `works` ADD COLUMN `printed` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `work_thumbnails` (
    `workId` INTEGER NOT NULL,
    `sourceKey` VARCHAR(64) NOT NULL,
    `data` MEDIUMBLOB NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`workId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `work_thumbnails` ADD CONSTRAINT `work_thumbnails_workId_fkey` FOREIGN KEY (`workId`) REFERENCES `works`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
