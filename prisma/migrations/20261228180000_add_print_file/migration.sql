-- AlterTable
ALTER TABLE `prints` ADD COLUMN `fileId` INTEGER NULL;

-- CreateIndex
CREATE INDEX `prints_fileId_idx` ON `prints`(`fileId`);

-- AddForeignKey
ALTER TABLE `prints` ADD CONSTRAINT `prints_fileId_fkey` FOREIGN KEY (`fileId`) REFERENCES `files`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
