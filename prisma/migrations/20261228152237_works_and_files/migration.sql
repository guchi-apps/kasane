-- CreateTable
CREATE TABLE `works` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(255) NOT NULL,
    `category` VARCHAR(255) NOT NULL DEFAULT '',
    `nameEdited` BOOLEAN NOT NULL DEFAULT false,
    `categoryEdited` BOOLEAN NOT NULL DEFAULT false,
    `purpose` TEXT NULL,
    `dimensions` VARCHAR(255) NULL,
    `buildsUrl` VARCHAR(2048) NULL,
    `memo` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `files` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `workId` INTEGER NOT NULL,
    `driveFileId` VARCHAR(128) NOT NULL,
    `path` VARCHAR(1024) NOT NULL,
    `type` VARCHAR(16) NOT NULL,
    `version` VARCHAR(20) NULL,
    `md5` VARCHAR(32) NULL,
    `size` BIGINT NOT NULL,
    `modifiedAt` DATETIME(3) NOT NULL,
    `sliced` BOOLEAN NULL,
    `present` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `files_driveFileId_key`(`driveFileId`),
    INDEX `files_workId_idx`(`workId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `files` ADD CONSTRAINT `files_workId_fkey` FOREIGN KEY (`workId`) REFERENCES `works`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
