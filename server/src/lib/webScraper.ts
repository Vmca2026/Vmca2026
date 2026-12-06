// Busca anúncios de veículos de terceiros no OLX pra cada modelo monitorado (WatchedModel) e
// processa os resultados junto com o resto do Buscador (FIPE + margem).
//
// AVISO IMPORTANTE pra quem for mexer nisso depois: isto lê o HTML público do OLX sem usar a API
// oficial dele (o OLX não oferece uma pra isso). Dois riscos reais, que não dá pra eliminar
// escrevendo o código com mais cuidado:
//   1) O OLX muda o HTML do site de vez em quando, sem aviso — quando isso acontecer, os
//      seletores abaixo param de achar resultado (o código já é defensivo: loga o erro e
//      simplesmente não acha nada, nunca derruba o servidor) e precisam ser ajustados de novo
//      olhando o HTML atual da busca.
//   2) Sites de classificados costumam ter termos de uso que restringem raspagem automatizada, e
//      podem bloquear o IP do servidor se detectarem esse tráfego. Rode com um intervalo
//      espaçado (ver SCRAPE_INTERVAL_MS) e, se o OLX passar a bloquear, considere trocar por uma
//      fonte que tenha API oficial, ou por colar os anúncios manualmente (POST /opportunities/manual).

import * as cheerio from "cheerio";
import { prisma } from "./prisma";
import { processListingText } from "./opportunities";

const SCRAPE_INTERVAL_MS = 6 * 60 * 60 * 1000; // a cada 6h — espaçado de propósito, ver aviso acima
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

interface ScrapedListing {
  title: string;
  price: number;
  url: string;
}

async function searchOlx(query: string): Promise<ScrapedListing[]> {
  const url = `https://www.olx.com.br/autos-e-pecas/carros-vans-e-utilitarios?q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, "Accept-Language": "pt-BR" } });
  if (!res.ok) throw new Error(`OLX respondeu ${res.status} pra busca "${query}"`);

  const html = await res.text();
  const $ = cheerio.load(html);
  const listings: ScrapedListing[] = [];

  // Seletor best-effort: cartões de anúncio costumam ser links de resultado com o preço em algum
  // elemento interno. Se o OLX tiver mudado a estrutura, isto simplesmente não acha nada (ver
  // aviso no topo do arquivo) em vez de quebrar.
  $("a[href*='/autos-e-pecas/'][href*='-']").each((_, el) => {
    const href = $(el).attr("href");
    if (!href || !/\d{6,}$/.test(href)) return; // páginas de anúncio terminam com um id numérico longo

    const text = $(el).text();
    const priceMatch = text.match(/r\$\s*([\d.,]+)/i);
    if (!priceMatch) return;
    const price = Number(priceMatch[1].replace(/\./g, "").replace(",", "."));
    if (!price || price < 1000) return; // descarta ruído (preços que não fazem sentido pra um veículo)

    const title = text.replace(priceMatch[0], "").trim().slice(0, 150);
    const absoluteUrl = href.startsWith("http") ? href : `https://www.olx.com.br${href}`;
    listings.push({ title, price, url: absoluteUrl });
  });

  // Evita processar o mesmo cartão duas vezes (o OLX às vezes repete o link dentro do cartão).
  const seen = new Set<string>();
  return listings.filter((l) => (seen.has(l.url) ? false : (seen.add(l.url), true)));
}

async function scrapeWatchedModel(model: { id: string; query: string }) {
  let listings: ScrapedListing[] = [];
  try {
    listings = await searchOlx(model.query);
  } catch (err) {
    console.error(`Buscador: falha ao buscar "${model.query}" no OLX:`, err);
    return;
  }

  const candidates = listings.slice(0, 20);

  // Uma única consulta pra descobrir quais desses links já foram processados antes, em vez de
  // uma consulta por anúncio — como toda tentativa processada fica salva agora (até as
  // barradas), essa tabela só cresce, então os sourceUrl já vistos valem a pena checar em lote.
  const alreadySeen = new Set(
    (
      await prisma.purchaseOpportunity.findMany({
        where: { sourceUrl: { in: candidates.map((l) => l.url) } },
        select: { sourceUrl: true },
      })
    ).map((o) => o.sourceUrl)
  );

  for (const listing of candidates) {
    if (alreadySeen.has(listing.url)) continue; // já processado antes — não gasta IA/FIPE de novo

    await processListingText({
      source: "WEB",
      sourceDetail: "OLX",
      sourceUrl: listing.url,
      rawText: listing.title,
      priceHint: listing.price,
      watchedModelId: model.id,
    }).catch((err) => console.error(`Buscador: falha ao processar anúncio ${listing.url}:`, err));
  }
}

async function runScrapeRound() {
  const models = await prisma.watchedModel.findMany({ where: { active: true } });
  for (const model of models) {
    await scrapeWatchedModel(model);
  }
}

export function startWebScraper() {
  // Primeira rodada logo na subida do servidor (atrasada um pouco pra não competir com o resto
  // da inicialização), depois repete no intervalo configurado.
  setTimeout(() => runScrapeRound().catch((err) => console.error("Buscador: rodada de busca na web falhou:", err)), 60_000);
  setInterval(() => runScrapeRound().catch((err) => console.error("Buscador: rodada de busca na web falhou:", err)), SCRAPE_INTERVAL_MS);
}
