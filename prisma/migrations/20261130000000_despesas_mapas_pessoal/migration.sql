-- Despesas por família/subfamília com competência explícita, mapas mensal/trimestral, Gestão de Pessoal
-- (trabalhadores e folhas salariais por equipa) e perfil "assistente" (colaboradora administrativa).
-- Apenas ADICIONA colunas, tabelas, índices e valores de ENUM: não altera nem apaga dados existentes.
-- Os lançamentos anteriores ficam com competence/familyId nulos (indicados como "por rever"/"por classificar").

-- AlterTable
ALTER TABLE `action_log` MODIFY `role` ENUM('administrador', 'gestor', 'financeiro', 'morador', 'porteiro', 'assistente') NULL;

-- AlterTable
ALTER TABLE `audit_entries` MODIFY `role` ENUM('administrador', 'gestor', 'financeiro', 'morador', 'porteiro', 'assistente') NOT NULL;

-- AlterTable
ALTER TABLE `expenses` ADD COLUMN `competence` VARCHAR(7) NULL,
    ADD COLUMN `familyId` VARCHAR(64) NULL,
    ADD COLUMN `payrollSheetId` VARCHAR(64) NULL,
    ADD COLUMN `subfamilyId` VARCHAR(64) NULL,
    ADD COLUMN `supplierKind` VARCHAR(12) NULL;

-- AlterTable
ALTER TABLE `payments` MODIFY `reviewedByRole` ENUM('administrador', 'gestor', 'financeiro', 'morador', 'porteiro', 'assistente') NULL;

-- AlterTable
ALTER TABLE `stored_files` MODIFY `ownerRole` ENUM('administrador', 'gestor', 'financeiro', 'morador', 'porteiro', 'assistente') NULL;

-- AlterTable
ALTER TABLE `users` MODIFY `role` ENUM('administrador', 'gestor', 'financeiro', 'morador', 'porteiro', 'assistente') NOT NULL;

-- CreateTable
CREATE TABLE `expense_classes` (
    `id` VARCHAR(64) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `parentId` VARCHAR(64) NULL,
    `legacyCategory` VARCHAR(40) NULL,
    `position` INTEGER NOT NULL,
    `active` BOOLEAN NOT NULL,
    `createdAt` DATETIME(3) NOT NULL,
    `createdBy` VARCHAR(160) NULL,

    INDEX `expense_classes_parentId_idx`(`parentId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `staff_teams` (
    `id` VARCHAR(64) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `position` INTEGER NOT NULL,
    `active` BOOLEAN NOT NULL,

    UNIQUE INDEX `staff_teams_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `staff_workers` (
    `id` VARCHAR(64) NOT NULL,
    `name` VARCHAR(160) NOT NULL,
    `jobTitle` VARCHAR(120) NOT NULL,
    `email` VARCHAR(190) NULL,
    `phone` VARCHAR(40) NULL,
    `teamId` VARCHAR(64) NOT NULL,
    `status` VARCHAR(16) NOT NULL,
    `startDate` DATE NULL,
    `endDate` DATE NULL,
    `notes` TEXT NULL,
    `history` LONGTEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `createdBy` VARCHAR(160) NULL,

    INDEX `staff_workers_teamId_idx`(`teamId`),
    INDEX `staff_workers_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payroll_sheets` (
    `id` VARCHAR(64) NOT NULL,
    `year` INTEGER NOT NULL,
    `month` INTEGER NOT NULL,
    `teamId` VARCHAR(64) NOT NULL,
    `status` VARCHAR(16) NOT NULL,
    `notes` TEXT NULL,
    `preparedBy` VARCHAR(160) NULL,
    `validatedBy` VARCHAR(160) NULL,
    `validatedAt` DATETIME(3) NULL,
    `expenseId` VARCHAR(80) NULL,
    `history` LONGTEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `payroll_sheets_expenseId_key`(`expenseId`),
    UNIQUE INDEX `payroll_sheets_year_month_teamId_key`(`year`, `month`, `teamId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payroll_lines` (
    `id` VARCHAR(64) NOT NULL,
    `sheetId` VARCHAR(64) NOT NULL,
    `workerId` VARCHAR(64) NOT NULL,
    `workerName` VARCHAR(160) NOT NULL,
    `jobTitle` VARCHAR(120) NOT NULL,
    `position` INTEGER NOT NULL,
    `baseSalary` DECIMAL(14, 2) NOT NULL,
    `absenceDeduction` DECIMAL(14, 2) NOT NULL,
    `bonuses` DECIMAL(14, 2) NOT NULL,
    `holidaySubsidy` DECIMAL(14, 2) NOT NULL,
    `christmasSubsidy` DECIMAL(14, 2) NOT NULL,
    `overtime` DECIMAL(14, 2) NOT NULL,
    `otherSubsidies` DECIMAL(14, 2) NOT NULL,
    `grossSalary` DECIMAL(14, 2) NOT NULL,
    `irtBase` DECIMAL(14, 2) NOT NULL,
    `irt` DECIMAL(14, 2) NOT NULL,
    `inssWorker` DECIMAL(14, 2) NOT NULL,
    `inssEmployer` DECIMAL(14, 2) NOT NULL,
    `remainder` DECIMAL(14, 2) NOT NULL,
    `advances` DECIMAL(14, 2) NOT NULL,
    `netPay` DECIMAL(14, 2) NOT NULL,
    `notes` TEXT NULL,

    UNIQUE INDEX `payroll_lines_sheetId_workerId_key`(`sheetId`, `workerId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `expenses_competence_idx` ON `expenses`(`competence`);

-- CreateIndex
CREATE INDEX `expenses_familyId_idx` ON `expenses`(`familyId`);

-- CreateIndex
CREATE INDEX `expenses_payrollSheetId_idx` ON `expenses`(`payrollSheetId`);

-- AddForeignKey
ALTER TABLE `staff_workers` ADD CONSTRAINT `staff_workers_teamId_fkey` FOREIGN KEY (`teamId`) REFERENCES `staff_teams`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payroll_sheets` ADD CONSTRAINT `payroll_sheets_teamId_fkey` FOREIGN KEY (`teamId`) REFERENCES `staff_teams`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payroll_lines` ADD CONSTRAINT `payroll_lines_sheetId_fkey` FOREIGN KEY (`sheetId`) REFERENCES `payroll_sheets`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payroll_lines` ADD CONSTRAINT `payroll_lines_workerId_fkey` FOREIGN KEY (`workerId`) REFERENCES `staff_workers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;


-- Lista inicial de famílias e subfamílias (a administração pode completá-la no portal).
INSERT INTO `expense_classes` (`id`, `name`, `parentId`, `legacyCategory`, `position`, `active`, `createdAt`, `createdBy`) VALUES
('xc_agua', 'Água', NULL, 'Energia e água', 1, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_agua_rede', 'Água da rede (EPAL)', 'xc_agua', NULL, 1, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_agua_cisterna', 'Água de cisterna', 'xc_agua', NULL, 2, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_energia', 'Energia e combustíveis', NULL, 'Energia e água', 2, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_energia_ende', 'Electricidade da rede (ENDE)', 'xc_energia', NULL, 1, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_energia_gasoleo', 'Gasóleo para geradores', 'xc_energia', NULL, 2, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_energia_gas', 'Gás butano e propano', 'xc_energia', NULL, 3, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_geradores', 'Geradores', NULL, 'Manutenção', 3, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_geradores_servicos', 'Manutenção e assistência (serviços)', 'xc_geradores', NULL, 1, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_geradores_materiais', 'Peças e materiais (baterias, contactores…)', 'xc_geradores', NULL, 2, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_piscina', 'Produtos de piscina', NULL, 'Manutenção', 4, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_piscina_cloro', 'Cloro', 'xc_piscina', NULL, 1, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_piscina_floculante', 'Floculante', 'xc_piscina', NULL, 2, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_piscina_outros', 'Outros produtos e equipamento de piscina', 'xc_piscina', NULL, 3, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_elevadores', 'Elevadores', NULL, 'Elevadores', 5, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_elevadores_servicos', 'Assistência técnica e manutenção', 'xc_elevadores', NULL, 1, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_elevadores_materiais', 'Materiais', 'xc_elevadores', NULL, 2, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_manutencao', 'Manutenção e reparações', NULL, 'Manutenção', 6, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_manutencao_materiais', 'Materiais de reparação', 'xc_manutencao', NULL, 1, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_manutencao_iluminacao', 'Iluminação (lâmpadas)', 'xc_manutencao', NULL, 2, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_manutencao_pintura', 'Pintura e fachadas', 'xc_manutencao', NULL, 3, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_manutencao_ferramentas', 'Ferramentas e utensílios', 'xc_manutencao', NULL, 4, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_manutencao_servicos', 'Serviços de manutenção', 'xc_manutencao', NULL, 5, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_limpeza', 'Limpeza e higiene', NULL, 'Limpeza', 7, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_limpeza_produtos', 'Produtos de limpeza', 'xc_limpeza', NULL, 1, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_limpeza_servicos', 'Serviços de limpeza', 'xc_limpeza', NULL, 2, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_limpeza_lixo', 'Recolha de lixo', 'xc_limpeza', NULL, 3, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_limpeza_pragas', 'Fumigação e controlo de pragas', 'xc_limpeza', NULL, 4, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_jardinagem', 'Jardinagem', NULL, 'Jardinagem', 8, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_jardinagem_servicos', 'Serviços de jardinagem', 'xc_jardinagem', NULL, 1, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_jardinagem_materiais', 'Materiais e plantas', 'xc_jardinagem', NULL, 2, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_seguranca', 'Segurança', NULL, 'Segurança e portaria', 9, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_seguranca_servico', 'Serviço de segurança', 'xc_seguranca', NULL, 1, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_seguranca_alimentacao', 'Alimentação dos seguranças', 'xc_seguranca', NULL, 2, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_seguranca_equipamento', 'Equipamento e fardamento', 'xc_seguranca', NULL, 3, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_pessoal', 'Pessoal', NULL, 'Administração', 10, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_pessoal_salarios', 'Salários', 'xc_pessoal', NULL, 1, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_pessoal_inss', 'Segurança social (INSS)', 'xc_pessoal', NULL, 2, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_pessoal_irt', 'IRT do trabalho', 'xc_pessoal', NULL, 3, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_impostos', 'Impostos e obrigações fiscais', NULL, 'Administração', 11, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_impostos_retencoes', 'Retenções na fonte (II-R.F.)', 'xc_impostos', NULL, 1, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_impostos_outros', 'Outras obrigações fiscais', 'xc_impostos', NULL, 2, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_administracao', 'Administração e serviços', NULL, 'Administração', 12, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_administracao_gestao', 'Contabilidade e gestão de condomínio', 'xc_administracao', NULL, 1, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_administracao_escritorio', 'Material de escritório', 'xc_administracao', NULL, 2, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_administracao_telecom', 'Internet e telecomunicações', 'xc_administracao', NULL, 3, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_administracao_bancarias', 'Despesas bancárias', 'xc_administracao', NULL, 4, true, '2026-11-30 00:00:00.000', 'Migração'),
('xc_administracao_outros', 'Outros serviços', 'xc_administracao', NULL, 5, true, '2026-11-30 00:00:00.000', 'Migração');

-- Equipas iniciais da Gestão de Pessoal.
INSERT INTO `staff_teams` (`id`, `name`, `position`, `active`) VALUES
('team_administracao', 'Administração', 1, true),
('team_limpeza', 'Limpeza', 2, true),
('team_seguranca', 'Segurança', 3, true);
