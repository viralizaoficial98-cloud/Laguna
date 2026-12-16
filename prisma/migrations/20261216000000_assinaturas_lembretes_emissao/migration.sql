-- Fase 2: assinatura gráfica em recibos e circulares, lembretes de quotas e emissão automática.
-- Apenas ADICIONA colunas e tabelas. Os recibos já emitidos ficam marcados como versão anterior (sem
-- assinatura gráfica), para que voltar a descarregá-los produza o mesmo documento.

-- AlterTable
ALTER TABLE `circulars` ADD COLUMN `signature` TEXT NULL;

-- AlterTable
ALTER TABLE `payments` ADD COLUMN `receiptSignature` TEXT NULL;

-- AlterTable
ALTER TABLE `signatures` ADD COLUMN `useForCirculars` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `useForReceipts` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `quota_reminders` (
    `id` VARCHAR(64) NOT NULL,
    `clientKey` VARCHAR(64) NOT NULL,
    `quotaId` VARCHAR(64) NOT NULL,
    `apartmentId` VARCHAR(64) NOT NULL,
    `residentId` VARCHAR(64) NULL,
    `recipient` VARCHAR(190) NULL,
    `amount` DECIMAL(14, 2) NOT NULL,
    `emailStatus` VARCHAR(20) NOT NULL,
    `notificationId` VARCHAR(80) NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `lastError` VARCHAR(500) NULL,
    `requestedBy` VARCHAR(160) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `sentAt` DATETIME(3) NULL,
    `nextAttemptAt` DATETIME(3) NULL,

    UNIQUE INDEX `quota_reminders_clientKey_key`(`clientKey`),
    INDEX `quota_reminders_quotaId_createdAt_idx`(`quotaId`, `createdAt`),
    INDEX `quota_reminders_emailStatus_nextAttemptAt_idx`(`emailStatus`, `nextAttemptAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `scheduled_runs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `job` VARCHAR(60) NOT NULL,
    `trigger` VARCHAR(20) NOT NULL,
    `periods` VARCHAR(255) NULL,
    `status` VARCHAR(20) NOT NULL,
    `created` INTEGER NOT NULL DEFAULT 0,
    `message` TEXT NULL,
    `startedAt` DATETIME(3) NOT NULL,
    `finishedAt` DATETIME(3) NULL,

    INDEX `scheduled_runs_job_startedAt_idx`(`job`, `startedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;


-- Preserva os recibos emitidos antes desta versão (sem assinatura gráfica).
UPDATE `payments` SET `receiptSignature` = '{"signatureId":null,"legacy":true}'
WHERE `receiptNumber` IS NOT NULL AND `status` = 'aprovado' AND `receiptSignature` IS NULL;
