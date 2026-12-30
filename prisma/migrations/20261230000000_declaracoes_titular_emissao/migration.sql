-- Declarações: requerente separado do titular, modo de emissão (com/sem assinatura) e emissor.
-- Não altera PDFs, hashes nem códigos de verificação existentes.
ALTER TABLE `declarations`
  ADD COLUMN `requesterResidentId` VARCHAR(64) NULL,
  ADD COLUMN `signatureMode` VARCHAR(20) NULL,
  ADD COLUMN `issuedAt` DATETIME(3) NULL,
  ADD COLUMN `issuedByUserId` VARCHAR(64) NULL,
  ADD COLUMN `issuedByName` VARCHAR(160) NULL;

CREATE INDEX `declarations_requesterResidentId_idx` ON `declarations`(`requesterResidentId`);

-- pedidos feitos pelo portal: o requerente é o morador associado ao pedido
UPDATE `declarations` SET `requesterResidentId` = `residentId` WHERE `channel` = 'portal' AND `residentId` IS NOT NULL;

-- documentos já emitidos: foram todos assinados (único modo existente até agora)
UPDATE `declarations`
  SET `signatureMode` = 'com_assinatura', `issuedAt` = `signedAt`, `issuedByUserId` = `signedByUserId`, `issuedByName` = `signerName`
  WHERE `signedAt` IS NOT NULL;
