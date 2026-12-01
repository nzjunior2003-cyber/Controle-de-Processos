import { casaBusca } from './buscaVinculada';
import type { Contrato, Empenho, PagamentoContrato, StatusPagamento } from '../types';
import {
  competenciaDoPagamento,
  descreverAndamento,
  saldoDoExercicio,
  statusDoPagamento,
  valorDoPagamento,
} from './financeiro';

export const NOMES_MESES_TABELA = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];

export interface LinhaNf {
  /** "NF 123" (ou "—" quando a fatura não tem NF informada). */
  rotulo: string;
  valor?: number;
  /** OBs desta NF (cada NF pode ter a sua). */
  ob: string[];
}

/** Uma fatura (PAE) com suas NFs, NEs e OBs, pronta para a tabela. */
export interface GrupoFatura {
  pagamento: PagamentoContrato;
  nfs: LinhaNf[];
  /** Há valor por NF (senão o valor da fatura aparece uma vez só, mesclado). */
  valorPorNf: boolean;
  /** OBs que valem para a fatura toda (mescladas quando nenhuma NF tem OB própria). */
  obComum: string[];
  /** Números das NEs (original e reforços) que cobrem a fatura. */
  ne: string[];
  valor: number;
  situacao: StatusPagamento;
  /** "Setor — etapa" (texto do andamento). */
  andamento: string;
}

export function grupoDaFatura(p: PagamentoContrato, empenhoPorId: Map<string, Empenho>): GrupoFatura {
  const documentos = p.documentos ?? [];
  const ordens = p.ordensBancarias?.length
    ? p.ordensBancarias
    : p.numeroOrdemPagamento ? [{ numero: p.numeroOrdemPagamento, documento: undefined as string | undefined }] : [];
  const ne = (p.empenhoIds ?? []).map((id) => empenhoPorId.get(id)?.numero).filter((n): n is string => !!n);
  if (ne.length === 0 && p.numeroEmpenho) ne.push(p.numeroEmpenho);

  const doDocumento = (numero: string) => ordens.filter((o) => o.documento === numero).map((o) => o.numero);
  const gerais = ordens.filter((o) => !o.documento || !documentos.some((d) => d.numero === o.documento)).map((o) => o.numero);

  const nfs: LinhaNf[] = documentos.length
    ? documentos.map((d) => ({ rotulo: `${d.tipo} ${d.numero}`, valor: d.valor, ob: doDocumento(d.numero) }))
    : [{ rotulo: '—', ob: [] }];

  return {
    pagamento: p,
    nfs,
    valorPorNf: documentos.some((d) => d.valor !== undefined),
    obComum: gerais,
    ne,
    valor: valorDoPagamento(p),
    situacao: statusDoPagamento(p),
    andamento: descreverAndamento(p),
  };
}

export interface MesTabela {
  /** 'AAAA-MM'. */
  chave: string;
  nome: string;
  /** Soma das faturas do mês que não estão arquivadas. */
  total: number;
  grupos: GrupoFatura[];
  /** Empenhos originais (novo PRD) lançados neste mês. */
  origens: Empenho[];
}

export interface TabelaDoContrato {
  /** Empenhos originais sem data: aparecem no topo. */
  origensSemData: Empenho[];
  meses: MesTabela[];
  totalAno: number;
}

/**
 * Monta a tabela mês a mês de um contrato num exercício: faturas por mês de
 * competência e cada empenho original (novo PRD) no mês em que foi lançado.
 */
export function montarTabelaDoContrato(
  exercicio: number,
  pagamentos: PagamentoContrato[],
  empenhosDoContrato: Empenho[],
  empenhoPorId: Map<string, Empenho>,
): TabelaDoContrato {
  const origens = empenhosDoContrato.filter((e) => e.tipo === 'origem' && e.exercicio === exercicio);
  const meses: MesTabela[] = NOMES_MESES_TABELA.map((nome, i) => {
    const chave = `${exercicio}-${String(i + 1).padStart(2, '0')}`;
    const grupos = pagamentos
      .filter((p) => competenciaDoPagamento(p) === chave)
      .map((p) => grupoDaFatura(p, empenhoPorId));
    return {
      chave,
      nome,
      grupos,
      origens: origens.filter((e) => (e.data ?? '').slice(0, 7) === chave),
      total: grupos.filter((g) => g.situacao !== 'arquivado').reduce((acc, g) => acc + g.valor, 0),
    };
  });
  return {
    origensSemData: origens.filter((e) => !/^\d{4}-\d{2}/.test(e.data ?? '') || Number((e.data ?? '').slice(0, 4)) !== exercicio),
    meses,
    totalAno: meses.reduce((acc, m) => acc + m.total, 0),
  };
}

export interface ResumoContrato {
  valorContrato: number;
  /** Empenhado no exercício: PRDs (empenhos originais) + Notas de Reforço. */
  empenhado: number;
  /** Total já pago (faturas concluídas, não arquivadas) em todos os anos. */
  valoresPagos: number;
  /** Saldo financeiro atual do contrato (o que o sistema vem abatendo a cada pagamento). */
  saldo: number;
}

export function resumoDoContrato(
  contrato: Pick<Contrato, 'id' | 'valorGlobal' | 'saldoAtualFinanceiro'>,
  exercicio: number,
  pagamentos: PagamentoContrato[],
  empenhos: Empenho[],
): ResumoContrato {
  return {
    valorContrato: contrato.valorGlobal ?? 0,
    empenhado: saldoDoExercicio(contrato.id, exercicio, empenhos, pagamentos).empenhado,
    valoresPagos: pagamentos
      .filter((p) => p.contratoId === contrato.id && statusDoPagamento(p) === 'pago')
      .reduce((acc, p) => acc + valorDoPagamento(p), 0),
    saldo: contrato.saldoAtualFinanceiro ?? 0,
  };
}

export interface FiltrosPagamento {
  contratoId: string;
  situacao: '' | StatusPagamento;
  autenticacao: '' | 'sim' | 'nao';
  setor: string;
  etapa: string;
  busca: string;
}

export const FILTROS_PAGAMENTO_VAZIOS: FiltrosPagamento = { contratoId: '', situacao: '', autenticacao: '', setor: '', etapa: '', busca: '' };

const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Os filtros da tela de pagamentos (o contrato é tratado à parte, pela visão escolhida). */
export function passaFiltrosPagamento(
  p: PagamentoContrato,
  f: Omit<FiltrosPagamento, 'contratoId'>,
  contexto: { contrato?: Pick<Contrato, 'numero' | 'empresa' | 'objeto'>; empenhoPorId: Map<string, Empenho>; textoVinculado?: string },
): boolean {
  if (f.situacao && statusDoPagamento(p) !== f.situacao) return false;
  if (f.autenticacao === 'sim' && !p.autenticado) return false;
  if (f.autenticacao === 'nao' && p.autenticado) return false;
  if (f.setor && (p.setorAtual ?? '') !== f.setor) return false;
  if (f.etapa && (p.etapa ?? '') !== f.etapa) return false;
  const busca = semAcento(f.busca.trim());
  if (!busca) return true;
  const g = grupoDaFatura(p, contexto.empenhoPorId);
  const textos = [
    p.paeFatura, p.setorAtual, p.etapa, p.observacao, contexto.contrato?.numero, contexto.contrato?.empresa, contexto.contrato?.objeto,
    ...g.nfs.map((n) => n.rotulo), ...g.nfs.flatMap((n) => n.ob), ...g.obComum, ...g.ne,
  ];
  return textos.some((t) => semAcento(t ?? '').includes(busca)) || (!!contexto.textoVinculado && casaBusca(contexto.textoVinculado, f.busca));
}

/** PRD(s) que cobrem a fatura: o da NE original, ou o da original reforçada por cada Nota de Reforço. */
export function prdsDaFatura(p: PagamentoContrato, empenhoPorId: Map<string, Empenho>): string[] {
  const numeros = (p.empenhoIds ?? [])
    .map((id) => {
      const e = empenhoPorId.get(id);
      if (!e) return undefined;
      return e.tipo === 'origem' ? e.prd : empenhoPorId.get(e.neOrigemId ?? '')?.prd;
    })
    .filter((n): n is string => !!n);
  return Array.from(new Set(numeros));
}
