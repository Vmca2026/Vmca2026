// Ponto único que recebe um anúncio já interpretado (marca/modelo/ano/km/preço), busca o valor
// FIPE correspondente, calcula a margem e salva como PurchaseOpportunity — usado tanto pelo
// monitor de grupos de WhatsApp quanto pela busca em sites, pra não duplicar essa lógica.

import { prisma } from "./prisma";
import { getIO } from "./events";
import { lookupFipeByText } from "./fipeMatch";
import { parseVehicleAd } from "../ai/opportunityParser";

export interface RawListingInput {
  source: "WHATSAPP_GROUP" | "WEB";
  sourceDetail?: string | null;
  sourceUrl?: string | null;
  rawText: string;
  watchedModelId?: string | null;
  // Quando a origem já vem com preço/km estruturado (ex: resultado de busca num site que lista
  // isso separado do texto), evita depender só da IA pra extrair — mais confiável.
  priceHint?: number | null;
}

// Abaixo disso a margem não cobre nem a negociação — a triagem automática já barra, sem gastar
// tempo de revisão humana com isso; mas a tentativa fica registrada (BARRADA) pra entrar nas
// métricas do dashboard e poder ser conferida depois em "Ver motivos dos bloqueios".
const MIN_MARGIN_PERCENT_TO_SAVE = 5;

async function createBlocked(input: RawListingInput, reason: string, fields: Record<string, unknown> = {}) {
  const opportunity = await prisma.purchaseOpportunity.create({
    data: {
      source: input.source,
      sourceDetail: input.sourceDetail ?? null,
      sourceUrl: input.sourceUrl ?? null,
      rawText: input.rawText.slice(0, 4000),
      watchedModelId: input.watchedModelId ?? null,
      moderationStatus: "BARRADA",
      blockReason: reason,
      ...fields,
    },
  });
  getIO().emit("opportunity:blocked", opportunity);
  return opportunity;
}

// Processa um texto de anúncio: pede pra IA extrair os dados, casa com a FIPE e aplica a
// triagem automática. Toda tentativa que parece mesmo um anúncio de veículo é registrada — ou
// vai pra fila de moderação (PENDENTE), ou já é barrada (BARRADA, com o motivo). Só quando o
// texto nem parece um anúncio de veículo (ex: papo solto no grupo) nada é salvo, pra não virar
// ruído. Devolve a oportunidade criada, ou null quando nem chegou a ser processada.
export async function processListingText(input: RawListingInput) {
  const parsed = await parseVehicleAd(input.rawText);
  if (!parsed || !parsed.isVehicleAd) return null;

  const price = input.priceHint ?? parsed.price ?? null;
  if (!price || price <= 0) {
    return createBlocked(input, "Não foi possível identificar o preço pedido", {
      brand: parsed.brand ?? null,
      model: parsed.model ?? null,
      year: parsed.year ?? null,
      km: parsed.km ?? null,
    });
  }

  const queryText = [parsed.brand, parsed.model].filter(Boolean).join(" ") || input.rawText.slice(0, 80);
  const fipe = await lookupFipeByText(queryText, parsed.year ?? undefined);
  if (!fipe) {
    return createBlocked(input, "Não encontrou o valor FIPE correspondente", {
      brand: parsed.brand ?? null,
      model: parsed.model ?? null,
      year: parsed.year ?? null,
      km: parsed.km ?? null,
      askingPrice: price,
    });
  }

  const marginValue = fipe.fipeValue - price;
  const marginPercent = (marginValue / fipe.fipeValue) * 100;

  const base = {
    source: input.source,
    sourceDetail: input.sourceDetail ?? null,
    sourceUrl: input.sourceUrl ?? null,
    rawText: input.rawText.slice(0, 4000),
    brand: fipe.brandName,
    model: fipe.modelName,
    year: fipe.yearName,
    km: parsed.km ?? null,
    askingPrice: price,
    fipeValue: fipe.fipeValue,
    fipeCode: fipe.fipeCode,
    marginValue,
    marginPercent,
    watchedModelId: input.watchedModelId ?? null,
  };

  if (marginPercent < MIN_MARGIN_PERCENT_TO_SAVE) {
    const opportunity = await prisma.purchaseOpportunity.create({
      data: { ...base, moderationStatus: "BARRADA", blockReason: "Margem abaixo de 5% da FIPE" },
    });
    getIO().emit("opportunity:blocked", opportunity);
    return opportunity;
  }

  const opportunity = await prisma.purchaseOpportunity.create({
    data: { ...base, moderationStatus: "PENDENTE" },
  });

  getIO().emit("opportunity:pending", opportunity);
  return opportunity;
}
