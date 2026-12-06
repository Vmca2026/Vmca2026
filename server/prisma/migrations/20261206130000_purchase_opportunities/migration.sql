-- Buscador de oportunidades de compra: modelos monitorados e veículos encontrados abaixo da FIPE.

ALTER TABLE "Settings" ADD COLUMN "watchedGroupIds" TEXT;

CREATE TABLE "WatchedModel" (
    "id" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WatchedModel_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PurchaseOpportunity" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceDetail" TEXT,
    "sourceUrl" TEXT,
    "rawText" TEXT NOT NULL,
    "brand" TEXT,
    "model" TEXT,
    "year" TEXT,
    "km" INTEGER,
    "askingPrice" DOUBLE PRECISION,
    "fipeValue" DOUBLE PRECISION,
    "fipeCode" TEXT,
    "marginValue" DOUBLE PRECISION,
    "marginPercent" DOUBLE PRECISION,
    "status" TEXT NOT NULL DEFAULT 'NOVA',
    "watchedModelId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchaseOpportunity_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PurchaseOpportunity_marginPercent_idx" ON "PurchaseOpportunity"("marginPercent");
CREATE INDEX "PurchaseOpportunity_status_idx" ON "PurchaseOpportunity"("status");

ALTER TABLE "PurchaseOpportunity" ADD CONSTRAINT "PurchaseOpportunity_watchedModelId_fkey"
  FOREIGN KEY ("watchedModelId") REFERENCES "WatchedModel"("id") ON DELETE SET NULL ON UPDATE CASCADE;
