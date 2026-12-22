/**
 * As gravações que um agente pode fazer em processos. Usa as mesmas regras das telas (fluxo de
 * compras, histórico de etapas, checklist do rito). Nada aqui cria, apaga ou desmarca: o agente
 * registra andamento, move etapa, marca checklist e preenche campos VAZIOS.
 */
import { idDoAgente, nomeDoAgente } from "../../src/lib/agentes";
import { resumirAuditoria } from "../../src/lib/auditoria";
import { camposConfirmacaoComHistorico } from "../../src/lib/confirmacaoFluxo";
import { calcularFluxo, etapaPorId } from "../../src/lib/fluxoCompras";
import { chavesPae } from "../../src/lib/ordemProcesso";
import { OPCOES_FONTE_PROCESSO, OPCOES_NATUREZA_DESPESA } from "../../src/lib/planilhaProcessos";
import { normalizarRito, RITOS_CANONICOS } from "../../src/lib/ritosProcessuais";
import { LIMITE_CARACTERES_ANDAMENTO } from "../../src/lib/travaSincronizacao";
import type { Processo } from "../../src/types";
import { criarChecklists } from "./checklists";
import { ErroConflito, type FonteEscrita, type ProcessoLido } from "./escritaRest";

type Params = Record<string, unknown>;

/** Erro cuja mensagem é para o agente ler (pedido inválido), e não falha do servidor. */
export class ErroDePedido extends Error {
  constructor(mensagem: string, readonly detalhes: Record<string, unknown> = {}) { super(mensagem); }
}

export interface ServicosEscrita {
  registrarAndamento(agente: string, p: Params): Promise<unknown>;
  moverEtapa(agente: string, p: Params): Promise<unknown>;
  marcarChecklist(agente: string, p: Params): Promise<unknown>;
  preencherCamposVazios(agente: string, p: Params): Promise<unknown>;
}

const LIMITE_POR_HORA = 300;
const MOTIVO_MINIMO = 10;

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const chave = (s: string) => semAcento(s).replace(/[^a-z0-9]+/g, " ").trim();
const vazio = (v: unknown) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

/** Texto numa linha só, sem caracteres de controle nem começo de fórmula (o andamento vai para a planilha). */
function lerTexto(v: unknown, nome: string, max: number): string {
  if (typeof v !== "string") throw new ErroDePedido(`Informe "${nome}" como texto.`);
  // eslint-disable-next-line no-control-regex
  const t = v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  if (!t) throw new ErroDePedido(`"${nome}" não pode ser vazio.`);
  if (t.length > max) throw new ErroDePedido(`"${nome}" passa de ${max} caracteres.`);
  if (/^[=+@]/.test(t)) throw new ErroDePedido(`"${nome}" não pode começar com "=", "+" ou "@".`);
  return t;
}

function opcaoDaLista(v: unknown, nome: string, opcoes: string[]): string {
  const alvo = chave(lerTexto(v, nome, 200));
  const achada = opcoes.find((o) => chave(o) === alvo);
  if (!achada) throw new ErroDePedido(`Valor inválido para "${nome}".`, { opcoes });
  return achada;
}

function booleano(v: unknown, nome: string): boolean {
  if (typeof v !== "boolean") throw new ErroDePedido(`"${nome}" deve ser true ou false.`);
  return v;
}

/** Campos que podem ser preenchidos (só quando vazios) e como cada valor é validado. */
const CAMPOS_VAZIOS: Record<string, { ler: (v: unknown) => string | number | boolean; vazio?: (v: unknown) => boolean }> = {
  descricao: { ler: (v) => lerTexto(v, "descricao", 2000) },
  fonte: { ler: (v) => opcaoDaLista(v, "fonte", OPCOES_FONTE_PROCESSO), vazio: (v) => vazio(v) || v === "A DEFINIR" },
  natureza_despesa: { ler: (v) => opcaoDaLista(v, "natureza_despesa", OPCOES_NATUREZA_DESPESA) },
  rito_processual: { ler: (v) => opcaoDaLista(normalizarRito(lerTexto(v, "rito_processual", 200)), "rito_processual", Object.keys(RITOS_CANONICOS)) },
  valor_estimado: {
    // A tela grava 0 quando o valor não foi informado.
    vazio: (v) => vazio(v) || v === 0,
    ler: (v) => {
      if (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > 1e10) throw new ErroDePedido('"valor_estimado" deve ser um número maior que zero, em reais (ex.: 1500.75).');
      return Math.round(v * 100) / 100;
    },
  },
  necessitaDotacao: { ler: (v) => booleano(v, "necessitaDotacao") },
  cbmGerenciadorOuParticipeArp: { ler: (v) => booleano(v, "cbmGerenciadorOuParticipeArp") },
  parecerJuridicoAprovadoSemRecomendacoes: { ler: (v) => booleano(v, "parecerJuridicoAprovadoSemRecomendacoes") },
  haveraFaseExterna: { ler: (v) => booleano(v, "haveraFaseExterna") },
  dispensaAteMetadeLimite: { ler: (v) => booleano(v, "dispensaAteMetadeLimite") },
};
export const NOMES_CAMPOS_VAZIOS = Object.keys(CAMPOS_VAZIOS);

/** Data de chegada (AAAA-MM-DD, no fuso de Belém, UTC-3). Hoje = agora; outro dia = meio-dia. */
function lerChegada(v: unknown, agora: Date): Date {
  if (vazio(v)) return agora;
  const d = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T15:00:00Z`) : new Date(NaN);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new ErroDePedido('"data_chegada" deve estar no formato AAAA-MM-DD.');
  const hojeEmBelem = new Date(agora.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
  return v === hojeEmBelem ? agora : d;
}

export function criarServicosEscrita(
  fonte: FonteEscrita,
  agora: () => Date = () => new Date(),
  checklists: () => Promise<Record<string, string[]>> = criarChecklists(fonte),
): ServicosEscrita {
  const gravacoes = new Map<string, number[]>();

  function conferirLimite(agente: string) {
    const corte = agora().getTime() - 3_600_000;
    const recentes = (gravacoes.get(agente) ?? []).filter((t) => t > corte);
    gravacoes.set(agente, recentes);
    if (recentes.length >= LIMITE_POR_HORA) throw new ErroDePedido(`Limite de ${LIMITE_POR_HORA} gravações por hora atingido. Tente mais tarde.`);
  }

  async function acharProcesso(p: Params): Promise<{ lido: ProcessoLido; proc: Processo }> {
    const pae = lerTexto(p.pae, "pae", 60);
    const principal = chavesPae(pae)[0];
    const numeros = [...new Set([pae, ...(principal ? [principal, `E-${principal}`] : [])])];
    let achados = (await fonte.buscarProcessos(numeros)).filter((l) => l.dados.excluido !== true);
    if (achados.length > 1 && p.ordem !== undefined) achados = achados.filter((l) => l.dados.ordem === Number(p.ordem));
    if (achados.length === 0) throw new ErroDePedido("Processo não encontrado. Confira o número do PAE.");
    if (achados.length > 1) {
      throw new ErroDePedido('Mais de um processo com este PAE. Informe também "ordem".', {
        opcoes: achados.map((l) => ({ ordem: l.dados.ordem ?? null, objeto: l.dados.objeto ?? "" })),
      });
    }
    return { lido: achados[0], proc: achados[0].dados as unknown as Processo };
  }

  /** Grava (ou só simula) e devolve o antes e o depois. */
  async function concluir(
    agente: string, p: Params, lido: ProcessoLido, campos: Record<string, unknown>,
    mostrar: string[], extras: { motivo?: string; resposta?: Record<string, unknown> } = {},
  ) {
    const recorte = (o: Record<string, unknown>) => Object.fromEntries(mostrar.map((c) => [c, o[c] ?? null]));
    const antes = recorte(lido.dados);
    const depois = recorte(campos);
    const simulado = p.simular === true;
    if (!simulado) {
      conferirLimite(agente);
      const usuarioId = idDoAgente(agente);
      const resumo = resumirAuditoria("UPDATE", depois, antes) + (extras.motivo ? ` — motivo: ${extras.motivo}` : "");
      try {
        await fonte.gravar(lido, { ...campos, atualizado_em: agora().toISOString() }, { usuarioId, usuarioNome: nomeDoAgente(usuarioId) ?? agente, resumo });
      } catch (e) {
        if (e instanceof ErroConflito) throw new ErroDePedido("O processo foi alterado por outra pessoa neste instante. Consulte de novo e repita.");
        throw e;
      }
      gravacoes.get(agente)!.push(agora().getTime());
    }
    return { gravado: !simulado, ...(simulado ? { simulacao: true } : {}), pae: lido.dados.numero_processo, objeto: lido.dados.objeto, antes, depois, ...extras.resposta };
  }

  const semMudanca = (lido: ProcessoLido, aviso: string) => ({ gravado: false, aviso, pae: lido.dados.numero_processo });

  return {
    async registrarAndamento(agente, p) {
      const andamento = lerTexto(p.andamento, "andamento", LIMITE_CARACTERES_ANDAMENTO);
      const { lido, proc } = await acharProcesso(p);
      if ((proc.andamento ?? "").trim() === andamento) return semMudanca(lido, "O andamento já era este.");
      return concluir(agente, p, lido, { andamento, andamento_editado_em: agora().toISOString() }, ["andamento"]);
    },

    async moverEtapa(agente, p) {
      const etapa = etapaPorId(lerTexto(p.etapa, "etapa", 3).toUpperCase());
      if (!etapa) throw new ErroDePedido('"etapa" deve ser um código de E01 a E35.');
      const motivo = vazio(p.motivo) ? undefined : lerTexto(p.motivo, "motivo", 300);
      const { lido, proc } = await acharProcesso(p);
      const instante = agora();
      const fluxo = calcularFluxo(proc, [], instante);
      if (fluxo.foraDoFluxo) throw new ErroDePedido("O rito deste processo não segue o fluxo de compras.");
      if (fluxo.confirmada && fluxo.etapaAtual?.id === etapa.id) return semMudanca(lido, "O processo já está nesta etapa.");

      // Caminho normal: a próxima etapa do fluxo ou, sem etapa confirmada, a que o sistema sugere.
      const esperada = fluxo.confirmada ? fluxo.proxima?.id : fluxo.sugestao?.etapaId;
      if (etapa.id !== esperada && (motivo?.length ?? 0) < MOTIVO_MINIMO) {
        throw new ErroDePedido(`Esta não é a próxima etapa do fluxo. Para pular ou voltar, informe "motivo" (mínimo ${MOTIVO_MINIMO} caracteres).`, {
          etapaAtual: fluxo.etapaAtual ? `${fluxo.etapaAtual.id} — ${fluxo.etapaAtual.nome}` : null,
          etapaEsperada: esperada ? `${esperada} — ${etapaPorId(esperada)?.nome}` : null,
          perguntasPendentes: fluxo.decisoesPendentes.map((d) => ({ campo: d.campo, pergunta: d.texto })),
        });
      }
      let campos: Record<string, unknown>;
      const chegada = lerChegada(p.data_chegada, instante);
      try {
        campos = { ...camposConfirmacaoComHistorico(proc, etapa.id, fluxo.sugestao?.etapaId, idDoAgente(agente), {
          modo: fluxo.confirmada ? "avancar" : "confirmar", chegada, agora: instante,
        }) };
      } catch (e) {
        throw new ErroDePedido(e instanceof Error ? e.message : "Não foi possível mover a etapa.");
      }
      const proxima = calcularFluxo({ ...proc, ...campos }, [], instante).proxima;
      return concluir(agente, p, lido, campos, ["etapaAtualId"], {
        motivo,
        resposta: { etapa: `${etapa.id} — ${etapa.nome}`, proximaEtapa: proxima ? `${proxima.id} — ${proxima.nome}` : null },
      });
    },

    async marcarChecklist(agente, p) {
      if (!Array.isArray(p.itens) || p.itens.length === 0 || p.itens.length > 40) throw new ErroDePedido('"itens" deve ser uma lista com 1 a 40 itens do checklist.');
      const pedidos = p.itens.map((i) => lerTexto(i, "itens", 300));
      const { lido, proc } = await acharProcesso(p);
      const rito = normalizarRito(proc.rito_processual);
      const disponiveis = rito ? (await checklists())[rito] ?? [] : [];
      if (disponiveis.length === 0) throw new ErroDePedido("O processo não tem rito com checklist definido.");
      const achados = pedidos.map((i) => disponiveis.find((d) => chave(d) === chave(i)));
      const desconhecidos = pedidos.filter((_, n) => !achados[n]);
      if (desconhecidos.length > 0) throw new ErroDePedido("Há itens que não existem no checklist deste rito. Nada foi marcado.", { desconhecidos, itensDoChecklist: disponiveis });
      const marcados = proc.checklist_rito ?? [];
      const novos = [...new Set(achados as string[])].filter((i) => !marcados.includes(i));
      if (novos.length === 0) return semMudanca(lido, "Os itens já estavam marcados.");
      const checklist = [...marcados, ...novos];
      return concluir(agente, p, lido, { checklist_rito: checklist }, ["checklist_rito"], {
        motivo: `marcou ${novos.join("; ")}`.slice(0, 600),
        resposta: { marcadosAgora: novos, faltando: disponiveis.filter((d) => !checklist.includes(d)) },
      });
    },

    async preencherCamposVazios(agente, p) {
      const pedidos = p.campos;
      if (!pedidos || typeof pedidos !== "object" || Array.isArray(pedidos) || Object.keys(pedidos).length === 0) throw new ErroDePedido('"campos" deve ter ao menos um campo.', { camposAceitos: NOMES_CAMPOS_VAZIOS });
      const novos: Record<string, unknown> = {};
      for (const [nome, valor] of Object.entries(pedidos)) {
        if (!Object.hasOwn(CAMPOS_VAZIOS, nome)) throw new ErroDePedido(`Campo não aceito: "${nome.slice(0, 60)}".`, { camposAceitos: NOMES_CAMPOS_VAZIOS });
        novos[nome] = CAMPOS_VAZIOS[nome].ler(valor);
      }
      const { lido } = await acharProcesso(p);
      const ocupados = Object.keys(novos).filter((c) => !(CAMPOS_VAZIOS[c].vazio ?? vazio)(lido.dados[c]));
      if (ocupados.length > 0) {
        throw new ErroDePedido("Estes campos já têm valor e não podem ser trocados por aqui. Nada foi gravado.", {
          jaPreenchidos: Object.fromEntries(ocupados.map((c) => [c, lido.dados[c]])),
        });
      }
      return concluir(agente, p, lido, novos, Object.keys(novos));
    },
  };
}
