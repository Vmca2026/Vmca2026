import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAdmin, requireAuth } from "../middleware/auth";
import { processListingText } from "../lib/opportunities";
import { getIO } from "../lib/events";

export const opportunitiesRouter = Router();
// Margem de compra e de revenda são dados financeiros sensíveis — mesmo padrão de acesso das
// outras telas que mostram isso (Rentabilidade, Campanhas): só admin.
opportunitiesRouter.use(requireAuth, requireAdmin);

// Lista as oportunidades já aprovadas na moderação, as com maior margem primeiro (prioridade
// primeiro) — é o que a tela do Buscador mostra. Filtra por status (padrão: esconde as
// descartadas) e, opcionalmente, por modelo monitorado. As ainda PENDENTE/BARRADA ficam de fora
// daqui — vivem na fila de Moderação.
opportunitiesRouter.get("/", async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const opportunities = await prisma.purchaseOpportunity.findMany({
    where: {
      moderationStatus: "APROVADA",
      ...(status ? { status } : { status: { not: "DESCARTADA" } }),
    },
    orderBy: [{ priority: "desc" }, { marginPercent: "desc" }],
    take: 300,
  });
  res.json(opportunities);
});

// Fila de moderação: anúncios que passaram na triagem automática e esperam revisão humana.
opportunitiesRouter.get("/moderacao", async (_req, res) => {
  const opportunities = await prisma.purchaseOpportunity.findMany({
    where: { moderationStatus: "PENDENTE" },
    orderBy: { marginPercent: "desc" },
    take: 300,
  });
  res.json(opportunities);
});

const moderateSchema = z.object({ action: z.enum(["aprovar", "priorizar", "ignorar"]) });

opportunitiesRouter.patch("/:id/moderar", async (req, res) => {
  const parsed = moderateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const data =
    parsed.data.action === "ignorar"
      ? { moderationStatus: "IGNORADA" as const }
      : { moderationStatus: "APROVADA" as const, priority: parsed.data.action === "priorizar" };

  const opportunity = await prisma.purchaseOpportunity.update({ where: { id: req.params.id }, data });
  getIO().emit(parsed.data.action === "ignorar" ? "opportunity:ignored" : "opportunity:new", opportunity);
  res.json(opportunity);
});

// Métricas do dia pro dashboard de captação: quantos anúncios foram processados hoje, quantos
// foram barrados automaticamente na triagem e a taxa de elegibilidade (o quanto passou pra
// moderação em vez de ser barrado).
opportunitiesRouter.get("/dashboard", async (_req, res) => {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const where = { createdAt: { gte: startOfDay } };

  const [processados, barrados, pendentes, aprovados] = await Promise.all([
    prisma.purchaseOpportunity.count({ where }),
    prisma.purchaseOpportunity.count({ where: { ...where, moderationStatus: "BARRADA" } }),
    prisma.purchaseOpportunity.count({ where: { ...where, moderationStatus: "PENDENTE" } }),
    prisma.purchaseOpportunity.count({ where: { ...where, moderationStatus: { in: ["APROVADA", "IGNORADA"] } } }),
  ]);
  const enviadosModeracao = pendentes + aprovados;
  const eligibilityRate = processados > 0 ? (enviadosModeracao / processados) * 100 : 0;

  res.json({ processados, barrados, enviadosModeracao, pendentes, eligibilityRate });
});

const updateSchema = z.object({
  status: z.enum(["NOVA", "DESCARTADA", "CONTATADO", "COMPRADO"]),
});

// O status de negociação (NOVA/CONTATADO/COMPRADO/DESCARTADA) só faz sentido depois que a
// oportunidade passou pela moderação — senão o registro fica fora tanto da lista do Buscador
// (que exige moderationStatus "APROVADA") quanto da fila de Moderação (que exige "PENDENTE"),
// e some do app mesmo com o PATCH tendo funcionado.
opportunitiesRouter.patch("/:id", async (req, res) => {
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const current = await prisma.purchaseOpportunity.findUnique({ where: { id: req.params.id } });
  if (!current) return res.status(404).json({ error: "Oportunidade não encontrada" });
  if (current.moderationStatus !== "APROVADA") {
    return res.status(409).json({ error: "Essa oportunidade ainda não foi aprovada na moderação" });
  }

  const opportunity = await prisma.purchaseOpportunity.update({
    where: { id: req.params.id },
    data: parsed.data,
  });
  res.json(opportunity);
});

opportunitiesRouter.delete("/:id", async (req, res) => {
  await prisma.purchaseOpportunity.delete({ where: { id: req.params.id } }).catch(() => {});
  res.json({ ok: true });
});

// Cola um anúncio manualmente (de qualquer lugar — link do grupo, site que o Buscador ainda não
// cobre, etc.) e processa igual ao que chega sozinho. Como é manual, roda mesmo sem um
// WatchedModel ligado.
const manualSchema = z.object({
  rawText: z.string().min(8),
  sourceUrl: z.string().url().optional(),
});

opportunitiesRouter.post("/manual", async (req, res) => {
  const parsed = manualSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const opportunity = await processListingText({
    source: "WEB",
    sourceDetail: "Colado manualmente",
    sourceUrl: parsed.data.sourceUrl ?? null,
    rawText: parsed.data.rawText,
  });

  if (!opportunity) {
    return res.status(422).json({ error: "Esse texto não parece um anúncio de veículo." });
  }
  if (opportunity.moderationStatus === "BARRADA") {
    return res.status(201).json({
      ...opportunity,
      warning: `Anúncio processado, mas barrado na triagem automática: ${opportunity.blockReason}`,
    });
  }
  res.status(201).json(opportunity);
});

// Modelos monitorados — orientam tanto a busca automática na web quanto (opcionalmente) a
// triagem de mensagens dos grupos de WhatsApp.
opportunitiesRouter.get("/watched-models", async (_req, res) => {
  const models = await prisma.watchedModel.findMany({ orderBy: { createdAt: "desc" } });
  res.json(models);
});

const watchedModelSchema = z.object({ query: z.string().min(2).max(120) });

opportunitiesRouter.post("/watched-models", async (req, res) => {
  const parsed = watchedModelSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const model = await prisma.watchedModel.create({ data: { query: parsed.data.query } });
  res.status(201).json(model);
});

opportunitiesRouter.patch("/watched-models/:id", async (req, res) => {
  const parsed = z.object({ active: z.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const model = await prisma.watchedModel.update({ where: { id: req.params.id }, data: parsed.data });
  res.json(model);
});

opportunitiesRouter.delete("/watched-models/:id", async (req, res) => {
  await prisma.watchedModel.delete({ where: { id: req.params.id } }).catch(() => {});
  res.json({ ok: true });
});
