/**
 * API REST (`/api/agente/*`) e endpoint MCP (`/mcp`) para agentes de IA.
 * Consultas para todo token; gravações só para as ferramentas liberadas no token
 * (`escrita`) e com a credencial de escrita configurada. Autenticação por token de agente (ver tokens.ts), limite
 * de uso por token e uma linha de log por consulta (quem e qual ferramenta —
 * nunca o conteúdo).
 */
import express from "express";
import rateLimit from "express-rate-limit";
import type { FonteDados } from "./firestoreRest";
import { criarServicosEscrita, ErroDePedido, NOMES_CAMPOS_VAZIOS, type ServicosEscrita } from "./escrita";
import type { FonteEscrita } from "./escritaRest";
import { criarServicos, type Servicos } from "./servicos";
import { identificarAgente, lerAgentes, podeGravar, tokenDoCabecalho, type AgenteToken } from "./tokens";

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
    descricao: "Saldo financeiro de contratos: valor global, total pago, a pagar e saldo atual (já descontados os pagamentos lançados, mesmo os ainda não pagos). Busque por número do contrato, PAE, empresa ou CNPJ.",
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

interface FerramentaEscrita extends Omit<Ferramenta, "executar"> {
  executar: (s: ServicosEscrita, agente: string, p: Params) => Promise<unknown>;
}

const PROCESSO = {
  pae: { type: "string", description: "Número do PAE do processo" },
  ordem: { type: "integer", description: "Nº de ordem; só quando houver mais de um processo com o mesmo PAE" },
  simular: { type: "boolean", description: "true = mostra o antes e o depois sem gravar" },
};

export const FERRAMENTAS_ESCRITA: FerramentaEscrita[] = [
  {
    nome: "registrar_andamento",
    descricao: "GRAVA o andamento de um processo de compras, substituindo o texto atual.",
    schema: { type: "object", properties: { ...PROCESSO, andamento: { type: "string", description: "Texto do andamento (até 1500 caracteres)" } }, required: ["pae", "andamento"] },
    executar: (s, a, p) => s.registrarAndamento(a, p),
  },
  {
    nome: "mover_etapa",
    descricao: "GRAVA a etapa atual do processo no fluxo de compras. A próxima etapa do fluxo é aceita direto; pular ou voltar exige motivo.",
    schema: {
      type: "object",
      properties: {
        ...PROCESSO,
        etapa: { type: "string", description: "Código da etapa de destino, de E01 a E35" },
        motivo: { type: "string", description: "Obrigatório ao pular ou voltar etapa" },
        data_chegada: { type: "string", description: "Quando o processo chegou na etapa (AAAA-MM-DD); padrão: agora" },
      },
      required: ["pae", "etapa"],
    },
    executar: (s, a, p) => s.moverEtapa(a, p),
  },
  {
    nome: "marcar_checklist",
    descricao: "GRAVA itens do checklist do rito como concluídos. Não desmarca itens.",
    schema: { type: "object", properties: { ...PROCESSO, itens: { type: "array", items: { type: "string" }, description: "Nomes dos itens, como no checklist do rito" } }, required: ["pae", "itens"] },
    executar: (s, a, p) => s.marcarChecklist(a, p),
  },
  {
    nome: "preencher_campos_vazios",
    descricao: `GRAVA informações que faltam no processo. Só preenche campos vazios; nunca troca um valor existente. Campos: ${NOMES_CAMPOS_VAZIOS.join(", ")}.`,
    schema: { type: "object", properties: { ...PROCESSO, campos: { type: "object", description: "Nome do campo e valor" } }, required: ["pae", "campos"] },
    executar: (s, a, p) => s.preencherCamposVazios(a, p),
  },
];

export interface OpcoesAgente {
  fonte: FonteDados | null;
  /** `null`/ausente = nenhuma gravação disponível, mesmo para token com `escrita`. */
  fonteEscrita?: FonteEscrita | null;
  agentes?: AgenteToken[];
}

export function criarRotasAgente({ fonte, fonteEscrita = null, agentes = lerAgentes() }: OpcoesAgente): express.Router {
  const router = express.Router();
  const servicos = fonte ? criarServicos(fonte) : null;
  const servicosEscrita = fonteEscrita ? criarServicosEscrita(fonteEscrita) : null;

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

  const agenteDe = (req: express.Request) => (req as express.Request & { agente?: AgenteToken }).agente;
  const quem = (req: express.Request) => agenteDe(req)?.nome ?? "?";

  /** Ferramentas que ESTE token enxerga: consultas + gravações liberadas para ele. */
  const disponiveis = (req: express.Request): Pick<Ferramenta, "nome" | "descricao" | "schema">[] => {
    const agente = agenteDe(req);
    const escrita = agente && servicosEscrita ? FERRAMENTAS_ESCRITA.filter((f) => podeGravar(agente, f.nome)) : [];
    return [...FERRAMENTAS, ...escrita];
  };

  async function rodar(req: express.Request, nome: string, params: Params): Promise<unknown> {
    const e = FERRAMENTAS_ESCRITA.find((x) => x.nome === nome);
    if (e) {
      const agente = agenteDe(req);
      if (!agente || !servicosEscrita || !podeGravar(agente, nome)) {
        console.warn(`[agente] agente=${quem(req)} gravação negada=${nome}`);
        throw new ErroDePedido("Este token não tem permissão para esta gravação.");
      }
      try {
        const r = await e.executar(servicosEscrita, agente.nome, params);
        console.log(`[agente] agente=${agente.nome} ferramenta=${nome} gravado=${(r as { gravado?: boolean }).gravado === true}`);
        return r;
      } catch (erro) {
        if (erro instanceof ErroDePedido) console.log(`[agente] agente=${agente.nome} ferramenta=${nome} recusado`);
        throw erro;
      }
    }
    const f = FERRAMENTAS.find((x) => x.nome === nome);
    if (!f || !servicos) throw Object.assign(new Error("ferramenta desconhecida"), { codigo: 404 });
    console.log(`[agente] agente=${quem(req)} ferramenta=${nome}`);
    return f.executar(servicos, params);
  }

  const recusa = (e: ErroDePedido) => ({ gravado: false, erro: e.message, ...e.detalhes });

  router.get("/api/agente/ferramentas", (req, res) => {
    res.json(disponiveis(req).map(({ nome, descricao, schema }) => ({ nome, descricao, parametros: schema })));
  });

  router.post("/api/agente/:ferramenta", express.json({ limit: "8kb" }), async (req, res) => {
    try {
      res.json(await rodar(req, req.params.ferramenta, (req.body ?? {}) as Params));
    } catch (e) {
      if (e instanceof ErroDePedido) return res.status(422).json(recusa(e));
      if ((e as { codigo?: number }).codigo === 404) return res.status(404).json({ error: "Ferramenta desconhecida." });
      console.error("[agente] erro:", e instanceof Error ? e.message : e);
      res.status(500).json({ error: "Falha no servidor. Se era uma gravação, consulte o processo antes de repetir." });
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
        return ok({ tools: disponiveis(req).map(({ nome, descricao, schema }) => ({ name: nome, description: descricao, inputSchema: schema })) });
      case "tools/call": {
        const nome = msg.params?.name ?? "";
        try {
          const dados = await rodar(req, nome, msg.params?.arguments ?? {});
          return ok({ content: [{ type: "text", text: JSON.stringify(dados) }] });
        } catch (e) {
          if (e instanceof ErroDePedido) return ok({ isError: true, content: [{ type: "text", text: JSON.stringify(recusa(e)) }] });
          if ((e as { codigo?: number }).codigo === 404) return erro(-32602, "Ferramenta desconhecida");
          console.error("[agente] erro:", e instanceof Error ? e.message : e);
          return ok({ isError: true, content: [{ type: "text", text: "Falha no servidor. Se era uma gravação, consulte o processo antes de repetir." }] });
        }
      }
      default:
        return erro(-32601, "Método não suportado");
    }
  });
  router.get("/mcp", (_req, res) => res.status(405).set("Allow", "POST").end());

  return router;
}
