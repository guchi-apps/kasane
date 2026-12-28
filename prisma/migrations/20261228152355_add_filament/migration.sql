-- IDと `jobKey` は大文字小文字を区別する（kurashio と同じく、別の値として扱う）。
-- CreateTable
CREATE TABLE `filament_spools` (
    `id` VARCHAR(64) COLLATE utf8mb4_bin NOT NULL,
    `seq` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(60) NOT NULL,
    `material` VARCHAR(20) NOT NULL,
    `color` VARCHAR(7) NULL,
    `purchasedOn` VARCHAR(10) NULL,
    `netG` DOUBLE NOT NULL,
    `tareG` DOUBLE NULL,
    `archived` BOOLEAN NOT NULL DEFAULT false,
    `memo` TEXT NOT NULL,

    UNIQUE INDEX `filament_spools_seq_key`(`seq`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `filament_weighings` (
    `spoolId` VARCHAR(64) COLLATE utf8mb4_bin NOT NULL,
    `id` VARCHAR(64) COLLATE utf8mb4_bin NOT NULL,
    `seq` INTEGER NOT NULL AUTO_INCREMENT,
    `date` VARCHAR(10) NOT NULL,
    `grossG` DOUBLE NOT NULL,
    `recordedAt` VARCHAR(25) NOT NULL,

    UNIQUE INDEX `filament_weighings_seq_key`(`seq`),
    PRIMARY KEY (`spoolId`, `id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `filament_usages` (
    `spoolId` VARCHAR(64) COLLATE utf8mb4_bin NOT NULL,
    `id` VARCHAR(64) COLLATE utf8mb4_bin NOT NULL,
    `seq` INTEGER NOT NULL AUTO_INCREMENT,
    `date` VARCHAR(10) NOT NULL,
    `grams` DOUBLE NOT NULL,
    `note` VARCHAR(60) NOT NULL,
    `recordedAt` VARCHAR(25) NOT NULL,
    `source` VARCHAR(20) NOT NULL,
    `jobKey` VARCHAR(200) COLLATE utf8mb4_bin NULL,

    UNIQUE INDEX `filament_usages_seq_key`(`seq`),
    UNIQUE INDEX `filament_usages_jobKey_key`(`jobKey`),
    PRIMARY KEY (`spoolId`, `id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `filament_weighings` ADD CONSTRAINT `filament_weighings_spoolId_fkey` FOREIGN KEY (`spoolId`) REFERENCES `filament_spools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `filament_usages` ADD CONSTRAINT `filament_usages_spoolId_fkey` FOREIGN KEY (`spoolId`) REFERENCES `filament_spools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
