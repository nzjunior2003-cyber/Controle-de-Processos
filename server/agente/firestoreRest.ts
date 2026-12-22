/**
 * Leitura do Firestore pela API REST, com uma conta de serviço SÓ DE LEITURA
 * (FIREBASE_LEITURA_JSON — separada da usada no login por matrícula). Como o
 * servidor lê por fora das Rules, TODA a autorização fica no código da API
 * do agente: lista fechada de coleções e de consultas (ver servicos.ts).
 */
import { google } from "googleapis";

export type Documento = Record<string, unknown> & { id: string };

export interface FonteDados {
  /** Documentos da coleção, com no máximo um filtro de igualdade e/ou intervalo num campo. */
  consultar(colecao: string, filtros?: Filtro[]): Promise<Documento[]>;
}

export type Filtro =
  | { campo: string; op: "IGUAL"; valor: string | number | boolean }
  | { campo: string; op: "MAIOR_OU_IGUAL" | "MENOR_OU_IGUAL"; valor: string | number };

const COLECOES_PERMITIDAS = new Set([
  "processos", "movimentacoes", "contratos", "pagamentos", "execucoes", "procedimentos", "aditivos", "aditivos_arp",
]);

/** Converte um valor do Firestore REST (`{stringValue: ...}`) no valor comum. */
export function decodificarValor(v: unknown): unknown {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if ("stringValue" in o) return o.stringValue;
  if ("integerValue" in o) return Number(o.integerValue);
  if ("doubleValue" in o) return Number(o.doubleValue);
  if ("booleanValue" in o) return o.booleanValue;
  if ("timestampValue" in o) return o.timestampValue;
  if ("nullValue" in o) return null;
  if ("arrayValue" in o) {
    const valores = (o.arrayValue as { values?: unknown[] }).values ?? [];
    return valores.map(decodificarValor);
  }
  if ("mapValue" in o) return decodificarCampos((o.mapValue as { fields?: Record<string, unknown> }).fields);
  return null;
}

export function decodificarCampos(fields: Record<string, unknown> | undefined): Record<string, unknown> {
  const saida: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields ?? {})) saida[k] = decodificarValor(v);
  return saida;
}

function codificarValor(v: string | number | boolean): Record<string, unknown> {
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
}

const OPERADORES = { IGUAL: "EQUAL", MAIOR_OU_IGUAL: "GREATER_THAN_OR_EQUAL", MENOR_OU_IGUAL: "LESS_THAN_OR_EQUAL" } as const;

export function montarConsulta(colecao: string, filtros: Filtro[] = []): Record<string, unknown> {
  if (!COLECOES_PERMITIDAS.has(colecao)) throw new Error("coleção não permitida");
  const condicoes = filtros.map((f) => ({
    fieldFilter: { field: { fieldPath: f.campo }, op: OPERADORES[f.op], value: codificarValor(f.valor) },
  }));
  const structuredQuery: Record<string, unknown> = { from: [{ collectionId: colecao }] };
  if (condicoes.length === 1) structuredQuery.where = condicoes[0];
  else if (condicoes.length > 1) structuredQuery.where = { compositeFilter: { op: "AND", filters: condicoes } };
  return { structuredQuery };
}

interface ContaServico { project_id: string; client_email: string; private_key: string }

/** Conta de serviço em JSON (uma linha) ou base64; `null` se ausente ou inválida. */
export function lerConta(bruto: string | undefined): ContaServico | null {
  if (!bruto) return null;
  try {
    const txt = bruto.trim().startsWith("{") ? bruto : Buffer.from(bruto, "base64").toString("utf-8");
    const c = JSON.parse(txt) as ContaServico;
    return c.project_id && c.client_email && c.private_key ? c : null;
  } catch {
    return null;
  }
}

/** `null` quando o servidor não tem a credencial de leitura configurada. */
export function criarFonteFirestore(): FonteDados | null {
  const conta = lerConta(process.env.FIREBASE_LEITURA_JSON);
  if (!conta) return null;
  const auth = new google.auth.GoogleAuth({
    credentials: { client_email: conta.client_email, private_key: conta.private_key },
    scopes: ["https://www.googleapis.com/auth/datastore"],
  });
  const base = `https://firestore.googleapis.com/v1/projects/${conta.project_id}/databases/(default)/documents:runQuery`;
  return {
    async consultar(colecao, filtros = []) {
      const corpo = montarConsulta(colecao, filtros);
      const token = await auth.getAccessToken();
      const resp = await fetch(base, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
      });
      if (!resp.ok) throw new Error(`Firestore respondeu ${resp.status}`);
      const linhas = (await resp.json()) as { document?: { name: string; fields?: Record<string, unknown> } }[];
      return linhas
        .filter((l) => l.document)
        .map((l) => ({ ...decodificarCampos(l.document!.fields), id: l.document!.name.split("/").pop() ?? "" }));
    },
  };
}
