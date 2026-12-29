-- AlterTable
ALTER TABLE `files` ADD COLUMN `driveCreatedAt` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `works` ADD COLUMN `setKey` INTEGER NULL;
