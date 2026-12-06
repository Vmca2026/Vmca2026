// Monitora mensagens de grupos de WhatsApp configurados (ex: grupos de ofertas/repasse entre
// lojistas) atrás de anúncios de veículos com preço abaixo da FIPE. Roda em paralelo ao
// atendimento normal de leads (client.ts ignora grupos nesse fluxo de propósito) — isto aqui é
// um caminho totalmente separado, só de leitura, que nunca responde no grupo nem cria lead.

import type { Message } from "whatsapp-web.js";
import { prisma } from "../lib/prisma";
import { processListingText } from "../lib/opportunities";

function getWatchedGroupIds(watchedGroupIdsRaw: string | null | undefined): Set<string> {
  return new Set(
    (watchedGroupIdsRaw ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean)
  );
}

// Chamada para TODA mensagem vinda de um grupo (msg.from termina em "@g.us"). Decide sozinha se
// o grupo é monitorado e se o texto vale a pena processar — devolve cedo na grande maioria das
// mensagens (recados do grupo, figurinhas, etc.) sem gastar chamada de IA nem de FIPE à toa.
export async function handleGroupMessage(msg: Message) {
  try {
    if (!msg.body || msg.body.trim().length < 8) return; // sem texto suficiente pra ser anúncio

    const settings = await prisma.settings.findUnique({
      where: { id: "singleton" },
      select: { watchedGroupIds: true },
    });
    const watched = getWatchedGroupIds(settings?.watchedGroupIds);
    if (watched.size === 0 || !watched.has(msg.from)) return;

    // Preço em texto solto, bem comum em grupo ("45 mil", "R$45.000", "45.000"): um filtro
    // barato antes de acionar a IA, que custa mais caro e tem limite de uso.
    const looksLikePrice = /r\$|\bmil\b|\d{2}[.,]?\d{3}/i.test(msg.body);
    if (!looksLikePrice) return;

    let groupName: string | undefined;
    try {
      const chat = await msg.getChat();
      groupName = chat.name;
    } catch {
      // segue sem o nome do grupo — não é crítico
    }

    await processListingText({
      source: "WHATSAPP_GROUP",
      sourceDetail: groupName ?? msg.from,
      rawText: msg.body,
    });
  } catch (err) {
    // Nunca deixa um erro aqui derrubar o processamento normal de mensagens do WhatsApp — isto é
    // um recurso a mais, não pode arriscar o atendimento de leads de verdade.
    console.error("Buscador: falha ao processar mensagem de grupo monitorado:", err);
  }
}
