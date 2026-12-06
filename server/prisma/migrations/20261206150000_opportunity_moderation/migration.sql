ALTER TABLE "PurchaseOpportunity" ADD COLUMN "moderationStatus" TEXT NOT NULL DEFAULT 'PENDENTE';
ALTER TABLE "PurchaseOpportunity" ADD COLUMN "blockReason" TEXT;
ALTER TABLE "PurchaseOpportunity" ADD COLUMN "priority" BOOLEAN NOT NULL DEFAULT false;

-- Oportunidades já existentes (criadas antes da fila de moderação, todas com margem >= 5%
-- porque era a única regra até então) entram direto como aprovadas, pra não sumir da tela.
UPDATE "PurchaseOpportunity" SET "moderationStatus" = 'APROVADA';

CREATE INDEX "PurchaseOpportunity_moderationStatus_idx" ON "PurchaseOpportunity"("moderationStatus");
