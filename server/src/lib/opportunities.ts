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

// Só vale a pena guardar como oportunidade de compra quando a margem é positiva e relevante —
// um anúncio 2% abaixo da FIPE normalmente nem cobre a negociação, então não é "oportunidade"
// de verdade; isso evita poluir a lista com ruído que ninguém vai converter em compra.
const MIN_MARGIN_PERCENT_TO_SAVE = 5;

// Processa um texto de anúncio: pede pra IA extrair os dados, casa com a FIPE e, se a margem for
// boa, salva a oportunidade. Devolve a oportunidade criada, ou null quando não valeu a pena
// salvar (não é veículo, não achou FIPE, ou margem fraca demais).
export async function processListingText(input: RawListingInput) {
  const parsed = await parseVehicleAd(input.rawText);
  if (!parsed || !parsed.isVehicleAd) return null;

  const price = input.priceHint ?? parsed.price ?? null;
  if (!price || price <= 0) return null; // sem preço não dá pra calcular margem nenhuma

  const queryText = [parsed.brand, parsed.model].filter(Boolean).join(" ") || input.rawText.slice(0, 80);
  const fipe = await lookupFipeByText(queryText, parsed.year ?? undefined);
  if (!fipe) return null;

  const marginValue = fipe.fipeValue - price;
  const marginPercent = (marginValue / fipe.fipeValue) * 100;
  if (marginPercent < MIN_MARGIN_PERCENT_TO_SAVE) return null;

  const opportunity = await prisma.purchaseOpportunity.create({
    data: {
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
    },
  });

  getIO().emit("opportunity:new", opportunity);
  return opportunity;
}
