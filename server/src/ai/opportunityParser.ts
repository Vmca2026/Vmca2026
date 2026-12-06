// Lê um texto solto (mensagem de grupo de WhatsApp, ou anúncio colado/raspado da web) e tenta
// extrair os dados do veículo à venda, pra alimentar o Buscador de oportunidades de compra.
// Devolve null quando o texto claramente não é um anúncio de veículo (recado do grupo, figurinha
// descrita como texto, pergunta de alguém, etc.) — isso evita poluir a lista com lixo.

import Anthropic from "@anthropic-ai/sdk";

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

export interface ParsedVehicleAd {
  isVehicleAd: boolean;
  brand?: string;
  model?: string;
  year?: string;
  km?: number;
  price?: number;
}

const SYSTEM_PROMPT = `Você extrai dados estruturados de anúncios de venda de veículos (carros/motos) escritos em
português, vindos de grupos de WhatsApp ou de sites de anúncio. O texto pode vir sujo, com emojis, abreviações e
quebras de linha.

Responda SOMENTE com um JSON válido, sem nenhum texto antes ou depois, neste formato exato:
{"isVehicleAd": boolean, "brand": string|null, "model": string|null, "year": string|null, "km": number|null, "price": number|null}

Regras:
- isVehicleAd: false se o texto não for um anúncio de venda de um veículo específico (ex: é uma pergunta, um
  recado do grupo, procura-se comprar, peça/acessório avulso, já vendido). Nesse caso os outros campos vêm null.
- brand/model: separados quando der (ex: brand "Honda", model "Civic"). Se só der pra saber o modelo, deixe brand
  null.
- year: como está no texto (ex: "2018", "2018/2019"). null se não disser.
- km: só o número, sem pontuação (ex: 85000). null se não disser.
- price: só o número, em reais, sem "R$" nem pontuação (ex: 45000 pra "R$ 45.000" ou "45 mil"). null se o anúncio
  não disser o preço (ex: "aceito proposta", "chama no privado").`;

export async function parseVehicleAd(rawText: string): Promise<ParsedVehicleAd | null> {
  if (!rawText || rawText.trim().length < 8) return null;

  try {
    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-5",
      max_tokens: 300,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: rawText.slice(0, 2000) }],
    });

    const textBlock = response.content.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") return null;

    // A Claude às vezes envolve o JSON em ```json ... ``` mesmo quando instruída a não fazer —
    // essa limpeza evita falhar o parse por causa só disso.
    const cleaned = textBlock.text.trim().replace(/^```json\s*/i, "").replace(/```$/, "").trim();
    const parsed = JSON.parse(cleaned);
    if (typeof parsed?.isVehicleAd !== "boolean") return null;
    return parsed as ParsedVehicleAd;
  } catch (err) {
    console.error("Falha ao interpretar possível anúncio de veículo com a IA:", err);
    return null;
  }
}
