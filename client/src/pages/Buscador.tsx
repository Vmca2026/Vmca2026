import { FormEvent, useEffect, useState } from "react";
import { api } from "../lib/api";
import { socket } from "../lib/socket";

interface Opportunity {
  id: string;
  source: "WHATSAPP_GROUP" | "WEB";
  sourceDetail: string | null;
  sourceUrl: string | null;
  rawText: string;
  brand: string | null;
  model: string | null;
  year: string | null;
  km: number | null;
  askingPrice: number | null;
  fipeValue: number | null;
  marginValue: number | null;
  marginPercent: number | null;
  status: "NOVA" | "DESCARTADA" | "CONTATADO" | "COMPRADO";
  createdAt: string;
}

interface WatchedModel {
  id: string;
  query: string;
  active: boolean;
}

function formatMoney(value: number | null) {
  if (value == null) return "—";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

const STATUS_LABEL: Record<Opportunity["status"], string> = {
  NOVA: "Nova",
  CONTATADO: "Contatado",
  COMPRADO: "Comprado",
  DESCARTADA: "Descartada",
};

export function Buscador() {
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [models, setModels] = useState<WatchedModel[]>([]);
  const [newModelQuery, setNewModelQuery] = useState("");
  const [manualText, setManualText] = useState("");
  const [manualUrl, setManualUrl] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualLoading, setManualLoading] = useState(false);
  const [loading, setLoading] = useState(true);

  async function loadAll() {
    const [opps, mods] = await Promise.all([api.get("/opportunities"), api.get("/opportunities/watched-models")]);
    setOpportunities(opps.data);
    setModels(mods.data);
    setLoading(false);
  }

  useEffect(() => {
    loadAll();
    // Uma oportunidade aprovada/priorizada na fila de Moderação (possivelmente em outra aba ou
    // por outra pessoa) precisa aparecer aqui sem precisar recarregar a página.
    socket.on("opportunity:new", loadAll);
    return () => {
      socket.off("opportunity:new", loadAll);
    };
  }, []);

  async function addModel(e: FormEvent) {
    e.preventDefault();
    if (!newModelQuery.trim()) return;
    await api.post("/opportunities/watched-models", { query: newModelQuery.trim() });
    setNewModelQuery("");
    await loadAll();
  }

  async function toggleModel(model: WatchedModel) {
    await api.patch(`/opportunities/watched-models/${model.id}`, { active: !model.active });
    await loadAll();
  }

  async function removeModel(model: WatchedModel) {
    if (!confirm(`Parar de monitorar "${model.query}"?`)) return;
    await api.delete(`/opportunities/watched-models/${model.id}`);
    await loadAll();
  }

  async function setStatus(opportunity: Opportunity, status: Opportunity["status"]) {
    await api.patch(`/opportunities/${opportunity.id}`, { status });
    await loadAll();
  }

  async function submitManual(e: FormEvent) {
    e.preventDefault();
    setManualError(null);
    setManualLoading(true);
    try {
      const res = await api.post("/opportunities/manual", {
        rawText: manualText,
        sourceUrl: manualUrl.trim() || undefined,
      });
      if (res.data?.warning) setManualError(res.data.warning);
      setManualText("");
      setManualUrl("");
      await loadAll();
    } catch (err: any) {
      setManualError(err?.response?.data?.error || "Não foi possível processar esse anúncio.");
    } finally {
      setManualLoading(false);
    }
  }

  if (loading) return <div className="text-sm text-slate-500">Carregando...</div>;

  return (
    <div className="max-w-5xl space-y-8">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Buscador de oportunidades de compra</h1>
        <p className="mt-1 text-sm text-slate-500">
          Veículos de terceiros encontrados com preço abaixo da FIPE — em grupos de WhatsApp monitorados (configure
          os grupos em Configurações) e em buscas automáticas na web. Quanto maior a margem, melhor a oportunidade.
        </p>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="mb-3 text-sm font-semibold text-slate-700">Modelos monitorados</h2>
        <form onSubmit={addModel} className="mb-3 flex gap-2">
          <input
            value={newModelQuery}
            onChange={(e) => setNewModelQuery(e.target.value)}
            placeholder='Ex: "Honda Civic 2018", "Onix LT"'
            className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <button type="submit" className="rounded-md bg-[#0b2545] px-3 py-2 text-sm font-medium text-white hover:bg-[#122f5c]">
            + Monitorar
          </button>
        </form>
        <div className="flex flex-wrap gap-2">
          {models.length === 0 && <span className="text-xs text-slate-400">Nenhum modelo monitorado ainda.</span>}
          {models.map((m) => (
            <span
              key={m.id}
              className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${
                m.active ? "bg-emerald-500/15 text-emerald-700" : "bg-slate-200 text-slate-500"
              }`}
            >
              {m.query}
              <button onClick={() => toggleModel(m)} className="underline" title={m.active ? "Pausar" : "Reativar"}>
                {m.active ? "pausar" : "reativar"}
              </button>
              <button onClick={() => removeModel(m)} className="text-red-600" title="Remover">
                ✕
              </button>
            </span>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="mb-3 text-sm font-semibold text-slate-700">Colar um anúncio manualmente</h2>
        <form onSubmit={submitManual} className="space-y-2">
          <textarea
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            rows={3}
            placeholder="Cole aqui o texto do anúncio (título, preço, km, ano...)"
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            value={manualUrl}
            onChange={(e) => setManualUrl(e.target.value)}
            placeholder="Link do anúncio (opcional)"
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          {manualError && <p className="text-xs text-red-600">{manualError}</p>}
          <button
            type="submit"
            disabled={manualLoading || !manualText.trim()}
            className="rounded-md bg-[#0b2545] px-3 py-2 text-sm font-medium text-white hover:bg-[#122f5c] disabled:opacity-50"
          >
            {manualLoading ? "Processando..." : "Calcular margem e adicionar"}
          </button>
        </form>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2">Veículo</th>
              <th className="px-4 py-2">Pedido</th>
              <th className="px-4 py-2">FIPE</th>
              <th className="px-4 py-2">Margem</th>
              <th className="px-4 py-2">Origem</th>
              <th className="px-4 py-2">Status</th>
              <th className="px-4 py-2">Ações</th>
            </tr>
          </thead>
          <tbody>
            {opportunities.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                  Nenhuma oportunidade encontrada ainda. Monitore um grupo de WhatsApp em Configurações, ou adicione
                  um modelo acima pra a busca na web começar.
                </td>
              </tr>
            )}
            {opportunities.map((o) => (
              <tr key={o.id} className="border-t border-slate-200">
                <td className="px-4 py-2">
                  <div className="font-medium text-slate-900">
                    {[o.brand, o.model, o.year].filter(Boolean).join(" ") || "—"}
                  </div>
                  <div className="max-w-xs truncate text-xs text-slate-500" title={o.rawText}>
                    {o.km != null ? `${o.km.toLocaleString("pt-BR")} km · ` : ""}
                    {o.rawText}
                  </div>
                </td>
                <td className="px-4 py-2">{formatMoney(o.askingPrice)}</td>
                <td className="px-4 py-2">{formatMoney(o.fipeValue)}</td>
                <td className="px-4 py-2">
                  <div className="font-semibold text-emerald-700">{formatMoney(o.marginValue)}</div>
                  <div className="text-xs text-emerald-600">
                    {o.marginPercent != null ? `${o.marginPercent.toFixed(1)}% abaixo` : ""}
                  </div>
                </td>
                <td className="px-4 py-2 text-xs text-slate-500">
                  {o.source === "WHATSAPP_GROUP" ? "Grupo WhatsApp" : "Web"}
                  {o.sourceDetail ? ` · ${o.sourceDetail}` : ""}
                  {o.sourceUrl && (
                    <>
                      {" "}
                      ·{" "}
                      <a href={o.sourceUrl} target="_blank" rel="noreferrer" className="underline">
                        abrir
                      </a>
                    </>
                  )}
                </td>
                <td className="px-4 py-2">
                  <select
                    value={o.status}
                    onChange={(e) => setStatus(o, e.target.value as Opportunity["status"])}
                    className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    {Object.entries(STATUS_LABEL).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-2">
                  <button
                    onClick={() => setStatus(o, "DESCARTADA")}
                    className="rounded-md px-2 py-1 text-xs font-medium text-red-700 ring-1 ring-red-300 hover:bg-red-50"
                  >
                    Descartar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
