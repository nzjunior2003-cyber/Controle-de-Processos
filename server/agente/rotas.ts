/**
 * API REST (`/api/agente/*`) e endpoint MCP (`/mcp`) para agentes de IA.
 * Somente leitura. Autenticação por token de agente (ver tokens.ts), limite
 * de uso por token e uma linha de log por consulta (quem e qual ferramenta —
 * nunca o conteúdo).
 */
import express from "express";
import rateLimit from "express-rate-limit";
import type { FonteDados } from "./firestoreRest";
import { criarServicos, type Servicos } from "./servicos";
import { identificarAgente, lerAgentes, tokenDoCabecalho, type AgenteToken } from "./tokens";

type Params = Record<string, unknown>;

interface Ferramenta {
  nome: string;
  descricao: string;
  schema: Record<string, unknown>;
  executar: (s: Servicos, p: Params) => Promise<unknown>;
}

const str = (v: unknown, max = 200): string | undefined => (typeof v === "string" && v.length <= max ? v : undefined);
const inteiro = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && /^\d{1,4}$/.test(v) ? Number(v) : undefined);

export const FERRAMENTAS: Ferramenta[] = [
  {
    nome: "consultar_processo",
    descricao: "Andamento de um processo de compras: setor/localização atual, etapa do fluxo, dias na etapa e últimas movimentações. Busque pelo número do PAE ou por parte do objeto.",
    schema: { type: "object", properties: { pae: { type: "string", description: "Número do PAE" }, objeto: { type: "string", description: "Parte do objeto do processo" } } },
    executar: (s, p) => s.consultarProcesso({ pae: str(p.pae), objeto: str(p.objeto) }),
  },
  {
    nome: "saldo_contrato",
    descricao: "Saldo financeiro de contratos: valor global, total pago, a pagar e saldo atual. Busque por número do contrato, PAE, empresa ou CNPJ.",
    schema: { type: "object", properties: { busca: { type: "string", description: "Número, PAE, empresa ou CNPJ" } }, required: ["busca"] },
    executar: (s, p) => s.saldoContrato({ busca: str(p.busca) ?? "" }),
  },
  {
    nome: "vigencias",
    descricao: "Contratos e ARPs que vencem nos próximos N dias (padrão 90), já considerando aditivos de prazo.",
    schema: { type: "object", properties: { dias: { type: "integer", minimum: 1, maximum: 365 } } },
    executar: (s, p) => s.vigencias({ dias: inteiro(p.dias) }),
  },
  {
    nome: "valores_pagos",
    descricao: "Valores pagos de um contrato, com total e detalhamento por mês de competência. Informe o ano para filtrar.",
    schema: { type: "object", properties: { contrato: { type: "string", description: "Número, PAE, empresa ou CNPJ" }, ano: { type: "integer" } }, required: ["contrato"] },
    executar: (s, p) => s.valoresPagos({ contrato: str(p.contrato) ?? "", ano: inteiro(p.ano) }),
  },
];

export interface OpcoesAgente {
  fonte: FonteDados | null;
  agentes?: AgenteToken[];
}

export function criarRotasAgente({ fonte, agentes = lerAgentes() }: OpcoesAgente): express.Router {
  const router = express.Router();
  const servicos = fonte ? criarServicos(fonte) : null;

  // Limite por token (60 consultas por minuto): impede um agente em laço de estourar a cota do Firestore.
  const limite = rateLimit({
    windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req) => (req as express.Request & { agente?: AgenteToken }).agente?.nome ?? "anonimo",
    validate: { keyGeneratorIpFallback: false },
    message: { error: "Muitas consultas. Aguarde um minuto." },
  });

  router.use(["/api/agente", "/mcp"], (req, res, next) => {
    if (agentes.length === 0 || !servicos) return res.status(503).json({ error: "API de agentes não configurada." });
    const agente = identificarAgente(tokenDoCabecalho(req.headers.authorization), agentes);
    if (!agente) return res.status(401).json({ error: "Token inválido." });
    (req as express.Request & { agente?: AgenteToken }).agente = agente;
    next();
  }, limite);

  const quem = (req: express.Request) => (req as express.Request & { agente?: AgenteToken }).agente?.nome ?? "?";

  async function rodar(req: express.Request, nome: string, params: Params): Promise<unknown> {
    const f = FERRAMENTAS.find((x) => x.nome === nome);
    if (!f || !servicos) throw Object.assign(new Error("ferramenta desconhecida"), { codigo: 404 });
    console.log(`[agente] agente=${quem(req)} ferramenta=${nome}`);
    return f.executar(servicos, params);
  }

  router.get("/api/agente/ferramentas", (_req, res) => {
    res.json(FERRAMENTAS.map(({ nome, descricao, schema }) => ({ nome, descricao, parametros: schema })));
  });

  router.post("/api/agente/:ferramenta", express.json({ limit: "8kb" }), async (req, res) => {
    try {
      res.json(await rodar(req, req.params.ferramenta, (req.body ?? {}) as Params));
    } catch (e) {
      if ((e as { codigo?: number }).codigo === 404) return res.status(404).json({ error: "Ferramenta desconhecida." });
      console.error("[agente] erro:", e instanceof Error ? e.message : e);
      res.status(500).json({ error: "Falha ao consultar." });
    }
  });

  // MCP (Streamable HTTP, sem sessão): JSON-RPC 2.0 com initialize, tools/list e tools/call.
  router.post("/mcp", express.json({ limit: "16kb" }), async (req, res) => {
    const msg = req.body as { jsonrpc?: string; id?: unknown; method?: string; params?: { name?: string; arguments?: Params } };
    const ok = (result: unknown) => res.json({ jsonrpc: "2.0", id: msg.id ?? null, result });
    const erro = (code: number, message: string) => res.json({ jsonrpc: "2.0", id: msg.id ?? null, error: { code, message } });
    if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return erro(-32600, "Requisição inválida");
    if (msg.id === undefined) return res.status(202).end(); // notificação (ex.: notifications/initialized)
    switch (msg.method) {
      case "initialize":
        return ok({ protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "controle-de-processos", version: "1.0.0" } });
      case "ping":
        return ok({});
      case "tools/list":
        return ok({ tools: FERRAMENTAS.map(({ nome, descricao, schema }) => ({ name: nome, description: descricao, inputSchema: schema })) });
      case "tools/call": {
        const nome = msg.params?.name ?? "";
        try {
          const dados = await rodar(req, nome, msg.params?.arguments ?? {});
          return ok({ content: [{ type: "text", text: JSON.stringify(dados) }] });
        } catch (e) {
          if ((e as { codigo?: number }).codigo === 404) return erro(-32602, "Ferramenta desconhecida");
          console.error("[agente] erro:", e instanceof Error ? e.message : e);
          return ok({ isError: true, content: [{ type: "text", text: "Falha ao consultar." }] });
        }
      }
      default:
        return erro(-32601, "Método não suportado");
    }
  });
  router.get("/mcp", (_req, res) => res.status(405).set("Allow", "POST").end());

  return router;
}
