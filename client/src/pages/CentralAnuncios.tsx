import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { socket } from "../lib/socket";
import { Lead, ResaleStatus } from "../lib/types";
import { leadVehicleLabel, parseMoney } from "../lib/leadDisplay";

const OWNED_STATUSES: Lead["status"][] = ["GANHO", "FECHADO"];

type ListingStatus = "DISPONIVEL" | "PENDENTE" | "CONCLUIDO";

const LISTING_STATUS_LABEL: Record<ListingStatus, string> = {
  DISPONIVEL: "Disponível",
  PENDENTE: "Pendente",
  CONCLUIDO: "Concluído",
};

const LISTING_STATUS_COLOR: Record<ListingStatus, string> = {
  DISPONIVEL: "bg-emerald-500/15 text-emerald-700",
  PENDENTE: "bg-amber-500/15 text-amber-700",
  CONCLUIDO: "bg-slate-200 text-slate-500",
};

function listingStatus(resaleStatus: ResaleStatus): ListingStatus {
  if (resaleStatus === "VENDIDO") return "CONCLUIDO";
  if (resaleStatus === "NEGOCIANDO") return "PENDENTE";
  return "DISPONIVEL";
}

function shortId(id: string) {
  return id.slice(-6).toUpperCase();
}

function vehicleLabel(lead: Lead) {
  return leadVehicleLabel(lead) || "Veículo sem identificação";
}

function fmtMoney(value: number | null) {
  if (value == null) return "—";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function AdCopyPanel({ leadId, hasVehicleData }: { leadId: string; hasVehicleData: boolean }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function generate() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.post(`/leads/${leadId}/generate-ad`);
      setTitle(res.data.title);
      setDescription(res.data.description);
    } catch {
      setError("Não foi possível gerar o texto agora.");
    } finally {
      setLoading(false);
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(`${title}\n\n${description}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-2 space-y-2">
      {!title && (
        <button
          onClick={generate}
          disabled={loading || !hasVehicleData}
          title={hasVehicleData ? undefined : "Preencha os dados do veículo no lead antes de gerar a legenda"}
          className="w-full rounded-md bg-[#0b2545] px-2 py-1.5 text-xs font-medium text-white hover:bg-[#122f5c] disabled:opacity-50"
        >
          {loading ? "Gerando..." : "Gerar legenda (Story/Feed)"}
        </button>
      )}
      {!hasVehicleData && !title && (
        <div className="text-[11px] text-slate-500">
          Preencha marca/modelo (ou a descrição do veículo) no lead antes de gerar.
        </div>
      )}
      {error && <div className="text-xs text-red-600">{error}</div>}
      {title && (
        <>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-2 py-1 text-xs font-medium"
          />
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={4}
            className="w-full rounded-md border border-slate-300 px-2 py-1 text-xs"
          />
          <button
            onClick={copy}
            className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
          >
            {copied ? "Copiado!" : "Copiar legenda"}
          </button>
        </>
      )}
    </div>
  );
}

function ListingCard({ lead, onSell }: { lead: Lead; onSell: (lead: Lead) => void }) {
  const [showAdPanel, setShowAdPanel] = useState(false);
  const status = listingStatus(lead.resaleStatus);
  const fipe = parseMoney(lead.fipeValue);
  const venda = lead.salePrice ?? parseMoney(lead.askingPrice);
  const margemValor = fipe != null && venda != null ? fipe - venda : null;
  const margemPercent = margemValor != null && fipe ? (margemValor / fipe) * 100 : null;
  const temTelefoneReal = lead.phone && !lead.phone.startsWith("estoque-");
  const hasVehicleData = Boolean(lead.vehicleBrand || lead.vehicleModel || lead.vehicleInfo);

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono text-slate-500">
              {shortId(lead.id)}
            </span>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${LISTING_STATUS_COLOR[status]}`}>
              {LISTING_STATUS_LABEL[status]}
            </span>
          </div>
          <div className="mt-1 truncate font-medium text-slate-900">{vehicleLabel(lead)}</div>
          <div className="text-xs text-slate-500">
            {lead.vehicleKm != null ? `${lead.vehicleKm.toLocaleString("pt-BR")} km · ` : ""}
            {lead.source}
          </div>
        </div>
      </div>

      <div className="mt-2 flex items-center justify-between text-xs">
        <div>
          <div className="text-slate-500">FIPE: {fmtMoney(fipe)}</div>
          <div className="text-slate-500">Venda: {fmtMoney(venda)}</div>
        </div>
        <div className="text-right">
          <div className="font-semibold text-emerald-700">{fmtMoney(margemValor)}</div>
          {margemPercent != null && <div className="text-emerald-600">{margemPercent.toFixed(1)}%</div>}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        <button
          onClick={() => setShowAdPanel((v) => !v)}
          className="rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
        >
          Story/Feed
        </button>
        {temTelefoneReal && (
          <a
            href={`https://wa.me/${lead.phone.replace(/\D/g, "")}?text=${encodeURIComponent(
              "Oi! Pra divulgar seu carro bem, você consegue me mandar mais algumas fotos (ou um vídeo curto) dele?"
            )}`}
            target="_blank"
            rel="noreferrer"
            className="rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
          >
            Solicitar material
          </a>
        )}
        {status !== "CONCLUIDO" && (
          <button
            onClick={() => onSell(lead)}
            className="rounded-md bg-emerald-500 px-2 py-1 text-xs font-medium text-white hover:bg-emerald-600"
          >
            Vender
          </button>
        )}
        <Link
          to={`/leads/${lead.id}`}
          className="rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
        >
          Ver anúncio
        </Link>
      </div>

      {showAdPanel && <AdCopyPanel leadId={lead.id} hasVehicleData={hasVehicleData} />}
    </div>
  );
}

export function CentralAnuncios() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  async function load() {
    const res = await api.get("/leads");
    setLeads(res.data.filter((l: Lead) => OWNED_STATUSES.includes(l.status)));
    setLoading(false);
  }

  useEffect(() => {
    load();
    socket.on("lead:updated", load);
    socket.on("lead:created", load);
    return () => {
      socket.off("lead:updated", load);
      socket.off("lead:created", load);
    };
  }, []);

  async function handleSell(lead: Lead) {
    if (!confirm(`Marcar "${vehicleLabel(lead)}" como vendido?`)) return;
    await api.patch(`/leads/${lead.id}`, { resaleStatus: "VENDIDO" });
    await load();
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return leads;
    return leads.filter(
      (l) =>
        shortId(l.id).toLowerCase().includes(q) ||
        vehicleLabel(l).toLowerCase().includes(q) ||
        l.source.toLowerCase().includes(q)
    );
  }, [leads, search]);

  const disponiveis = filtered.filter((l) => l.resaleStatus !== "VENDIDO");

  return (
    <div className="max-w-6xl space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Central de Anúncios</h1>
          <p className="mt-1 text-sm text-slate-500">
            Veículos da loja prontos pra venda — gere legendas, peça material, acompanhe a margem e marque como
            vendido.
          </p>
        </div>
        <div className="text-sm text-slate-500">{disponiveis.length} anúncio(s) em aberto</div>
      </div>

      <div className="flex gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por ID, veículo ou origem..."
          className="w-full max-w-md rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        {search && (
          <button
            onClick={() => setSearch("")}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-100"
          >
            Limpar
          </button>
        )}
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Carregando...</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-400">
          Nenhum veículo encontrado.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((lead) => (
            <ListingCard key={lead.id} lead={lead} onSell={handleSell} />
          ))}
        </div>
      )}
    </div>
  );
}
