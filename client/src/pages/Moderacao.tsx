import { useEffect, useState } from "react";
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
  createdAt: string;
}

interface DashboardStats {
  processados: number;
  barrados: number;
  enviadosModeracao: number;
  pendentes: number;
  eligibilityRate: number;
}

function formatMoney(value: number | null) {
  if (value == null) return "—";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function Moderacao() {
  const [queue, setQueue] = useState<Opportunity[]>([]);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState<string | null>(null);

  async function loadAll() {
    const [q, d] = await Promise.all([api.get("/opportunities/moderacao"), api.get("/opportunities/dashboard")]);
    setQueue(q.data);
    setStats(d.data);
    setLoading(false);
  }

  useEffect(() => {
    loadAll();
    socket.on("opportunity:pending", loadAll);
    socket.on("opportunity:blocked", loadAll);
    socket.on("opportunity:new", loadAll);
    socket.on("opportunity:ignored", loadAll);
    return () => {
      socket.off("opportunity:pending", loadAll);
      socket.off("opportunity:blocked", loadAll);
      socket.off("opportunity:new", loadAll);
      socket.off("opportunity:ignored", loadAll);
    };
  }, []);

  async function moderar(id: string, action: "aprovar" | "priorizar" | "ignorar") {
    setActingId(id);
    try {
      await api.patch(`/opportunities/${id}/moderar`, { action });
      await loadAll();
    } finally {
      setActingId(null);
    }
  }

  if (loading) return <div className="text-sm text-slate-500">Carregando...</div>;

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Moderação de anúncios</h1>
        <p className="mt-1 text-sm text-slate-500">
          Anúncios captados (grupos de WhatsApp e web) que passaram na triagem automática e esperam sua revisão
          antes de virar oportunidade de compra.
        </p>
      </div>

      {stats && (
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Desempenho da captação · hoje</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <div className="text-xs text-slate-500">Processados</div>
              <div className="text-xl font-bold text-slate-900">{stats.processados}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Enviados pra moderação</div>
              <div className="text-xl font-bold text-slate-900">{stats.enviadosModeracao}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Barrados na triagem</div>
              <div className="text-xl font-bold text-slate-900">{stats.barrados}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Taxa de elegibilidade</div>
              <div className="text-xl font-bold text-emerald-600">{stats.eligibilityRate.toFixed(1)}%</div>
            </div>
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full bg-emerald-500"
              style={{ width: `${Math.min(100, stats.eligibilityRate)}%` }}
            />
          </div>
        </div>
      )}

      <div className="space-y-3">
        {queue.length === 0 && (
          <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-400">
            Nenhum anúncio esperando moderação no momento.
          </div>
        )}
        {queue.map((o) => (
          <div key={o.id} className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="font-semibold text-slate-900">
                  {[o.brand, o.model, o.year].filter(Boolean).join(" ") || "Veículo não identificado"}
                  {o.km != null && <span className="font-normal text-slate-500"> · {o.km.toLocaleString("pt-BR")} km</span>}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  {o.source === "WHATSAPP_GROUP" ? "Grupo WhatsApp" : "Web"}
                  {o.sourceDetail ? ` · ${o.sourceDetail}` : ""}
                  {o.sourceUrl && (
                    <>
                      {" "}
                      ·{" "}
                      <a href={o.sourceUrl} target="_blank" rel="noreferrer" className="underline">
                        ver anúncio original
                      </a>
                    </>
                  )}
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{o.rawText}</p>
              </div>
              <div className="shrink-0 text-right">
                <div className="text-xs text-slate-500">FIPE: {formatMoney(o.fipeValue)}</div>
                <div className="text-xs text-slate-500">Venda: {formatMoney(o.askingPrice)}</div>
                <div className="mt-1 font-semibold text-emerald-700">
                  {o.marginPercent != null ? `${o.marginPercent.toFixed(1)}% abaixo` : "—"}
                </div>
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <button
                disabled={actingId === o.id}
                onClick={() => moderar(o.id, "aprovar")}
                className="rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
              >
                Aprovar
              </button>
              <button
                disabled={actingId === o.id}
                onClick={() => moderar(o.id, "priorizar")}
                className="rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-600 disabled:opacity-50"
              >
                Priorizar
              </button>
              <button
                disabled={actingId === o.id}
                onClick={() => moderar(o.id, "ignorar")}
                className="rounded-md px-3 py-1.5 text-xs font-semibold text-red-700 ring-1 ring-red-300 hover:bg-red-50 disabled:opacity-50"
              >
                Ignorar
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
