import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { processListingText } from "../lib/opportunities";

export const opportunitiesRouter = Router();
opportunitiesRouter.use(requireAuth);

// Lista as oportunidades encontradas, as com maior margem primeiro — é o que a tela do
// Buscador mostra. Filtra por status (padrão: esconde as descartadas) e, opcionalmente, por
// modelo monitorado.
opportunitiesRouter.get("/", async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const opportunities = await prisma.purchaseOpportunity.findMany({
    where: status ? { status } : { status: { not: "DESCARTADA" } },
    orderBy: { marginPercent: "desc" },
    take: 300,
  });
  res.json(opportunities);
});

const updateSchema = z.object({
  status: z.enum(["NOVA", "DESCARTADA", "CONTATADO", "COMPRADO"]),
});

opportunitiesRouter.patch("/:id", async (req, res) => {
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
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
    return res.status(422).json({
      error:
        "Não foi possível aproveitar esse texto: ou não parece um anúncio de veículo, ou não achou o valor FIPE, ou a margem ficou abaixo de 5%.",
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
