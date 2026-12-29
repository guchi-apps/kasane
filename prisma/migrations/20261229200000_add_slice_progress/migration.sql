-- AlterTable
ALTER TABLE `slices` ADD COLUMN `heartbeatAt` DATETIME(3) NULL,
    ADD COLUMN `stage` VARCHAR(8) NULL;
