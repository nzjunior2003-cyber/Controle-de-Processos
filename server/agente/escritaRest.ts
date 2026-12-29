/**
 * Gravação no Firestore para os agentes, com conta de serviço PRÓPRIA (FIREBASE_ESCRITA_AGENTE_JSON,
 * separada das de leitura). O servidor grava por fora das Rules, então a trava está aqui: listas
 * fechadas do que pode ser atualizado e criado, por coleção e campo, e cada gravação leva junto,
 * na mesma operação, o registro de auditoria. Não existe caminho para apagar nada.
 */
import { randomUUID } from "node:crypto";
import { google } from "googleapis";
import { decodificarCampos, lerConta, type Documento } from "./firestoreRest";

export const CAMPOS_GRAVAVEIS = new Set([
  "andamento", "andamento_editado_em", "atualizado_em", "checklist_rito",
  "etapaAtualId", "etapaOrigem", "etapaConfirmadaEm", "etapaConfirmadaPor", "historicoEtapas",
  "fonte", "natureza_despesa", "valor_estimado", "rito_processual", "descricao",
  "necessitaDotacao", "cbmGerenciadorOuParticipeArp", "parecerJuridicoAprovadoSemRecomendacoes",
  "haveraFaseExterna", "dispensaAteMetadeLimite",
]);

/** O que pode ser ATUALIZADO fora de processos: só em contratos. Saldo entra por causa do pagamento lançado. */
export const CAMPOS_CONTRATO = new Set([
  "contatosFornecedor", "contatoEmail", "contatoTelefone", "portaria", "fonteRecurso", "naturezaDespesa", "categoria", "dotacao", "doe",
  "fiscalTitularCargo", "fiscalTitularMf", "fiscalTitularUbm", "fiscalTitularContato",
  "fiscalSuplenteCargo", "fiscalSuplenteMf", "fiscalSuplenteUbm", "fiscalSuplenteContato",
  "cnpj", "pae", "prd", "empenho", "inicioVigencia", "fimVigencia", "fiscalTitular", "fiscalSuplente",
  "saldoAtualFinanceiro", "atualizado_em",
]);

/** O que pode ser CRIADO, e com quais campos. */
export const CAMPOS_CRIACAO: Record<string, ReadonlySet<string>> = {
  pagamentos: new Set([
    "contratoId", "paeFatura", "documentos", "valorTotal", "empenhoIds", "ordensBancarias", "impostos", "classificacao", "fonteRecurso",
    "competencia", "setorAtual", "etapa", "status", "autenticado", "historico", "observacao", "valorAbatidoSaldo", "criado_em", "atualizado_em",
  ]),
  procedimentos: new Set([
    "pae", "numero", "modalidade", "objeto", "fase", "dataPublicacao", "previsaoAbertura", "registroPrecos", "orgaoGerenciador",
    "inicioVigencia", "vigenciaArp", "doe", "fornecedor", "fornecedorNome", "fornecedorEmail", "fornecedorTelefone", "valorHomologado",
    "itens", "criado_em", "atualizado_em",
  ]),
};

/** Consultas que as gravações precisam fazer antes (para achar o registro e barrar repetição). */
const CONSULTAS_PERMITIDAS: Record<string, string[]> = {
  contratos: ["numero"], pagamentos: ["contratoId"], execucoes: ["contratoId"], empenhos: ["contratoId"], procedimentos: ["numero", "pae"],
};

export interface ProcessoLido {
  dados: Documento;
  /** Versão lida: a gravação só vale se o processo não mudou desde então. */
  versao: string;
}

/** Documento de qualquer coleção, com a versão lida. */
export type DocumentoLido = ProcessoLido;

export type Operacao =
  | { tipo: "atualizar"; colecao: "contratos"; lido: DocumentoLido; campos: Record<string, unknown> }
  | { tipo: "criar"; colecao: "pagamentos" | "procedimentos"; id: string; campos: Record<string, unknown> };

export interface RegistroAuditoria { usuarioId: string; usuarioNome: string; resumo: string }

export interface FonteEscrita {
  /** Processos cujo número é um dos informados. */
  buscarProcessos(numeros: string[]): Promise<ProcessoLido[]>;
  ajustesRito(): Promise<Documento[]>;
  /** Atualiza o processo e grava a auditoria juntos. Lança ErroConflito se o processo mudou desde a leitura. */
  gravar(processo: ProcessoLido, campos: Record<string, unknown>, auditoria: RegistroAuditoria): Promise<void>;
  /** Documentos em que `campo` é um dos valores (até 30). */
  buscar(colecao: string, campo: string, valores: string[]): Promise<DocumentoLido[]>;
  /** Todas as operações juntas, ou nenhuma; a auditoria é da primeira. Lança ErroConflito se algo mudou ou já existe. */
  gravarJunto(operacoes: Operacao[], auditoria: RegistroAuditoria): Promise<void>;
}

export class ErroConflito extends Error {}

export function codificar(v: unknown): Record<string, unknown> {
  if (v === null) return { nullValue: null };
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number" && Number.isFinite(v)) return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(codificar) } };
  if (typeof v === "object") return { mapValue: { fields: codificarCampos(v as Record<string, unknown>) } };
  throw new Error("valor não suportado");
}

export function codificarCampos(dados: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(dados).filter(([, v]) => v !== undefined).map(([k, v]) => [k, codificar(v)]));
}

/** Corpo do commit: processo (com máscara e versão) + auditoria, tudo ou nada. */
export function montarGravacao(
  raiz: string, processo: ProcessoLido, campos: Record<string, unknown>, auditoria: RegistroAuditoria, idLog: string,
): { writes: Record<string, unknown>[] } {
  const id = processo.dados.id;
  if (!id || id.includes("/")) throw new Error("processo inválido");
  if (!processo.versao) throw new Error("versão do processo ausente");
  const nomes = Object.keys(campos).filter((c) => campos[c] !== undefined);
  const proibido = nomes.find((c) => !CAMPOS_GRAVAVEIS.has(c));
  if (nomes.length === 0 || proibido) throw new Error(`campo não permitido: ${proibido ?? "(nenhum)"}`);
  return {
    writes: [
      {
        update: { name: `${raiz}/processos/${id}`, fields: codificarCampos(campos) },
        updateMask: { fieldPaths: nomes },
        currentDocument: { updateTime: processo.versao },
      },
      {
        update: {
          name: `${raiz}/logs_auditoria/${idLog}`,
          fields: codificarCampos({ colecao: "processos", documentoId: id, acao: "UPDATE", ...auditoria }),
        },
        currentDocument: { exists: false },
        updateTransforms: [{ fieldPath: "dataHora", setToServerValue: "REQUEST_TIME" }],
      },
    ],
  };
}

const idValido = (id: string) => /^[A-Za-z0-9_-]{1,200}$/.test(id);

/** Corpo do commit de criação/atualização fora de processos, conferido contra as listas fechadas. */
export function montarGravacaoJunta(raiz: string, operacoes: Operacao[], auditoria: RegistroAuditoria, idLog: string): { writes: Record<string, unknown>[] } {
  if (operacoes.length === 0) throw new Error("nada a gravar");
  const writes = operacoes.map((o) => {
    const criar = o.tipo === "criar";
    const id = criar ? o.id : o.lido.dados.id;
    const permitidos = criar
      ? (Object.hasOwn(CAMPOS_CRIACAO, o.colecao) ? CAMPOS_CRIACAO[o.colecao] : undefined)
      : o.colecao === "contratos" ? CAMPOS_CONTRATO : undefined;
    if (!permitidos) throw new Error("coleção não permitida");
    if (!id || !idValido(id)) throw new Error("documento inválido");
    if (!criar && !o.lido.versao) throw new Error("versão do documento ausente");
    const nomes = Object.keys(o.campos).filter((c) => o.campos[c] !== undefined);
    const proibido = nomes.find((c) => !permitidos.has(c));
    if (nomes.length === 0 || proibido) throw new Error(`campo não permitido: ${proibido ?? "(nenhum)"}`);
    return {
      update: { name: `${raiz}/${o.colecao}/${id}`, fields: codificarCampos(o.campos) },
      ...(criar ? {} : { updateMask: { fieldPaths: nomes } }),
      currentDocument: criar ? { exists: false } : { updateTime: o.lido.versao },
    };
  });
  const principal = operacoes[0];
  return {
    writes: [
      ...writes,
      {
        update: {
          name: `${raiz}/logs_auditoria/${idLog}`,
          fields: codificarCampos({
            colecao: principal.colecao, documentoId: principal.tipo === "criar" ? principal.id : principal.lido.dados.id,
            acao: principal.tipo === "criar" ? "CREATE" : "UPDATE", ...auditoria,
          }),
        },
        currentDocument: { exists: false },
        updateTransforms: [{ fieldPath: "dataHora", setToServerValue: "REQUEST_TIME" }],
      },
    ],
  };
}

/** `null` quando o servidor não tem a credencial de escrita configurada. */
export function criarFonteEscrita(): FonteEscrita | null {
  const conta = lerConta(process.env.FIREBASE_ESCRITA_AGENTE_JSON);
  if (!conta) return null;
  const auth = new google.auth.GoogleAuth({
    credentials: { client_email: conta.client_email, private_key: conta.private_key },
    scopes: ["https://www.googleapis.com/auth/datastore"],
  });
  const raiz = `projects/${conta.project_id}/databases/(default)/documents`;

  async function chamar(metodo: "runQuery" | "commit", corpo: unknown): Promise<unknown> {
    const token = await auth.getAccessToken();
    const resp = await fetch(`https://firestore.googleapis.com/v1/${raiz}:${metodo}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(15_000),
    });
    if (resp.ok) return resp.json();
    const erro = (await resp.json().catch(() => null)) as { error?: { status?: string } } | null;
    const status = erro?.error?.status ?? "";
    if (metodo === "commit" && ["FAILED_PRECONDITION", "ABORTED", "NOT_FOUND", "ALREADY_EXISTS"].includes(status)) throw new ErroConflito(status);
    throw new Error(`Firestore respondeu ${resp.status} ${status}`);
  }

  async function consultar(structuredQuery: Record<string, unknown>): Promise<ProcessoLido[]> {
    const linhas = (await chamar("runQuery", { structuredQuery })) as { document?: { name: string; updateTime: string; fields?: Record<string, unknown> } }[];
    return linhas.filter((l) => l.document).map(({ document: d }) => ({
      dados: { ...decodificarCampos(d!.fields), id: d!.name.split("/").pop() ?? "" },
      versao: d!.updateTime,
    }));
  }

  return {
    buscarProcessos: (numeros) => consultar({
      from: [{ collectionId: "processos" }],
      where: { fieldFilter: { field: { fieldPath: "numero_processo" }, op: "IN", value: codificar(numeros) } },
      limit: 20,
    }),
    ajustesRito: async () => (await consultar({ from: [{ collectionId: "ajustes_rito" }] })).map((d) => d.dados),
    async gravar(processo, campos, auditoria) {
      await chamar("commit", montarGravacao(raiz, processo, campos, auditoria, randomUUID()));
    },
    async buscar(colecao, campo, valores) {
      if (!Object.hasOwn(CONSULTAS_PERMITIDAS, colecao) || !CONSULTAS_PERMITIDAS[colecao].includes(campo)) throw new Error("consulta não permitida");
      return consultar({
        from: [{ collectionId: colecao }],
        where: { fieldFilter: { field: { fieldPath: campo }, op: "IN", value: codificar(valores.slice(0, 30)) } },
      });
    },
    async gravarJunto(operacoes, auditoria) {
      await chamar("commit", montarGravacaoJunta(raiz, operacoes, auditoria, randomUUID()));
    },
  };
}
