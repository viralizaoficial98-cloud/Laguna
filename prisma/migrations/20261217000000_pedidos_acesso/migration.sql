-- Auto-cadastro com aprovação: pedidos de acesso submetidos na página pública.
-- Apenas ADICIONA uma tabela. Não altera nem apaga dados existentes.

-- CreateTable
CREATE TABLE `access_requests` (
    `id` VARCHAR(64) NOT NULL,
    `name` VARCHAR(160) NOT NULL,
    `email` VARCHAR(190) NOT NULL,
    `phone` VARCHAR(40) NOT NULL,
    `block` VARCHAR(4) NOT NULL,
    `number` VARCHAR(8) NOT NULL,
    `apartmentId` VARCHAR(64) NULL,
    `relation` VARCHAR(12) NOT NULL,
    `notes` TEXT NULL,
    `status` VARCHAR(12) NOT NULL,
    `pendingKey` VARCHAR(220) NULL,
    `clientKey` VARCHAR(64) NULL,
    `submitted` TEXT NOT NULL,
    `ip` VARCHAR(64) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `reviewedBy` VARCHAR(160) NULL,
    `reviewedById` VARCHAR(64) NULL,
    `reviewedAt` DATETIME(3) NULL,
    `rejectReason` TEXT NULL,
    `residentId` VARCHAR(64) NULL,
    `partyId` VARCHAR(64) NULL,
    `userId` VARCHAR(64) NULL,
    `inviteStatus` VARCHAR(20) NULL,
    `inviteSentAt` DATETIME(3) NULL,
    `inviteError` VARCHAR(500) NULL,
    `lastError` VARCHAR(500) NULL,
    `history` LONGTEXT NULL,

    UNIQUE INDEX `access_requests_pendingKey_key`(`pendingKey`),
    UNIQUE INDEX `access_requests_clientKey_key`(`clientKey`),
    INDEX `access_requests_status_createdAt_idx`(`status`, `createdAt`),
    INDEX `access_requests_email_idx`(`email`),
    INDEX `access_requests_ip_createdAt_idx`(`ip`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

