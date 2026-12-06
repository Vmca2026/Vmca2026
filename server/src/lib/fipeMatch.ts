// Casa um texto livre (marca/modelo/ano, do jeito que aparece num anúncio ou numa mensagem de
// grupo) com a Tabela FIPE oficial, pra poder calcular a margem (FIPE - preço pedido) de uma
// oportunidade de compra. Reaproveita o mesmo proxy pago (apifipe.com.br) que a tela de Consulta
// FIPE do CRM já usa — ver server/src/routes/fipe.ts.

const APIFIPE_BASE = "https://api.apifipe.com.br";

async function proxyApiFipe(path: string) {
  const token = process.env.APIFIPE_TOKEN;
  if (!token) throw new Error("APIFIPE_TOKEN não configurado no servidor (veja server/.env)");

  const res = await fetch(`${APIFIPE_BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data: any = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.mensagem || `apifipe respondeu ${res.status}`);
  return data;
}

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // remove acentos
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Escolhe, entre as opções, a que tem mais palavras do texto buscado em comum — não é uma busca
// difusa sofisticada, mas cobre bem os casos reais (ex: query "Civic" acha "Honda Civic",
// query "Onix 2019" acha o modelo "Onix" e depois o ano "2019").
function bestMatch<T>(query: string, options: T[], getName: (o: T) => string): T | null {
  const queryWords = new Set(normalize(query).split(" ").filter(Boolean));
  if (queryWords.size === 0 || options.length === 0) return null;

  let best: T | null = null;
  let bestScore = 0;
  for (const option of options) {
    const optionWords = normalize(getName(option)).split(" ").filter(Boolean);
    let score = 0;
    for (const word of optionWords) {
      if (queryWords.has(word)) score++;
      // palavra do anúncio contida na palavra da FIPE ou vice-versa (ex: "corolla" em "corolla xei")
      else if ([...queryWords].some((q) => q.length > 2 && (word.includes(q) || q.includes(word)))) score += 0.5;
    }
    if (score > bestScore) {
      bestScore = score;
      best = option;
    }
  }
  return bestScore > 0 ? best : null;
}

export interface FipeLookupResult {
  fipeValue: number;
  fipeCode: string;
  brandName: string;
  modelName: string;
  yearName: string;
}

// query: texto livre com marca + modelo (ex: "Honda Civic", "Chevrolet Onix LT"). Opcional
// anoHint: ano de referência (ex: "2018", "2018/2019") pra escolher a versão certa quando o
// modelo teve vários anos — sem isso, pega o ano mais recente disponível (aproximação razoável
// pra um primeiro garimpo; dá pra refinar manualmente depois na ficha da oportunidade).
export async function lookupFipeByText(query: string, anoHint?: string): Promise<FipeLookupResult | null> {
  try {
    const marcas: { codigo: string; nome: string }[] = (await proxyApiFipe("/carros")).map((m: any) => ({
      codigo: String(m.codMarca),
      nome: m.nomeMarca,
    }));
    const marca = bestMatch(query, marcas, (m) => m.nome);
    if (!marca) return null;

    const modelos: { codigo: string; nome: string }[] = (await proxyApiFipe(`/carros/${marca.codigo}`)).map(
      (m: any) => ({ codigo: String(m.codModelo), nome: m.nomeModelo })
    );
    const modelo = bestMatch(query, modelos, (m) => m.nome);
    if (!modelo) return null;

    const anos: { codigo: string; nome: string }[] = (
      await proxyApiFipe(`/carros/${marca.codigo}/${modelo.codigo}`)
    ).map((a: any) => ({ codigo: a.codAno, nome: a.nomeAno }));
    if (anos.length === 0) return null;

    let ano = anoHint ? bestMatch(anoHint, anos, (a) => a.nome) : null;
    if (!ano) ano = anos[0]; // mais recente primeiro, por padrão da apifipe

    const valor = await proxyApiFipe(`/carros/${marca.codigo}/${modelo.codigo}/${ano.codigo}`);
    if (!valor?.valorVeiculo) return null;

    return {
      fipeValue: Number(valor.valorVeiculo),
      fipeCode: String(valor.codFipe ?? ""),
      brandName: marca.nome,
      modelName: modelo.nome,
      yearName: ano.nome,
    };
  } catch (err) {
    console.error(`Falha ao casar "${query}" (ano: ${anoHint ?? "—"}) com a FIPE:`, err);
    return null;
  }
}
