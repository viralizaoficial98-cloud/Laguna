-- Painel de configuração: perfil "configurador", cadastro de blocos e conteúdo do site público.
-- Apenas ADICIONA valores de ENUM, tabelas e índices; os dados existentes não são alterados.

-- 1. Perfil Administrador de Configuração
ALTER TABLE `action_log` MODIFY `role` ENUM('administrador', 'gestor', 'financeiro', 'morador', 'porteiro', 'assistente', 'configurador') NULL;
ALTER TABLE `audit_entries` MODIFY `role` ENUM('administrador', 'gestor', 'financeiro', 'morador', 'porteiro', 'assistente', 'configurador') NOT NULL;
ALTER TABLE `payments` MODIFY `reviewedByRole` ENUM('administrador', 'gestor', 'financeiro', 'morador', 'porteiro', 'assistente', 'configurador') NULL;
ALTER TABLE `stored_files` MODIFY `ownerRole` ENUM('administrador', 'gestor', 'financeiro', 'morador', 'porteiro', 'assistente', 'configurador') NULL;
ALTER TABLE `users` MODIFY `role` ENUM('administrador', 'gestor', 'financeiro', 'morador', 'porteiro', 'assistente', 'configurador') NOT NULL;

-- 2. Cadastro de blocos
CREATE TABLE `blocks` (
    `id` VARCHAR(64) NOT NULL,
    `code` VARCHAR(4) NOT NULL,
    `name` VARCHAR(120) NULL,
    `description` TEXT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `createdBy` VARCHAR(160) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `blocks_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- importa os blocos já referidos pelas fracções existentes, conservando o código tal como está (ex.: "01")
INSERT INTO `blocks` (`id`, `code`, `name`, `active`, `createdBy`)
SELECT CONCAT('blk_', a.`block`), a.`block`, CONCAT('Bloco ', a.`block`), true, 'Migração (fracções existentes)'
FROM (SELECT DISTINCT `block` FROM `apartments`) a;

-- 3. Conteúdo do site público (rascunho / publicado / histórico)
CREATE TABLE `site_pages` (
    `key` VARCHAR(40) NOT NULL,
    `draft` LONGTEXT NULL,
    `published` LONGTEXT NULL,
    `draftVersion` INTEGER NOT NULL DEFAULT 0,
    `publishedVersion` INTEGER NOT NULL DEFAULT 0,
    `draftBy` VARCHAR(160) NULL,
    `draftAt` DATETIME(3) NULL,
    `publishedBy` VARCHAR(160) NULL,
    `publishedAt` DATETIME(3) NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `site_page_revisions` (
    `id` VARCHAR(64) NOT NULL,
    `pageKey` VARCHAR(40) NOT NULL,
    `action` VARCHAR(20) NOT NULL,
    `version` INTEGER NOT NULL,
    `content` LONGTEXT NOT NULL,
    `by` VARCHAR(160) NOT NULL,
    `byUserId` VARCHAR(64) NULL,
    `at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `site_page_revisions_pageKey_at_idx`(`pageKey`, `at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `site_page_revisions` ADD CONSTRAINT `site_page_revisions_pageKey_fkey` FOREIGN KEY (`pageKey`) REFERENCES `site_pages`(`key`) ON DELETE RESTRICT ON UPDATE CASCADE;
