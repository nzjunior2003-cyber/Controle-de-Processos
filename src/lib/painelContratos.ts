/**
 * Painel executivo dos contratos em execução (aba "Dashboard Executivo" do
 * Dashboard Corporativo). Só cruza dados que o sistema já carrega — Gestão
 * de Contratos, Fiscal do Contrato, Contratos e ARP's e Financeiro — e
 * reaproveita as regras desses módulos (status de vigência, saldo de
 * empenho, NFs a pagar, saldo da ata). Nada aqui lê ou grava no Firestore.
 */
import { addMonths, differenceInDays, format, startOfMonth } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import type { Contrato, Empenho, PagamentoContrato, ProcedimentoLicitatorio, Processo, ProcessoSancionatorio } from '../types';
import { ehProcedimentoArp, saldoDaArp } from './arp';
import {
  calcularStatusContrato,
  LIMITE_CONTRATOS_FISCAL,
  normalizarNomeFiscal,
  pareceNomeDeFiscal,
  type ExecucaoContrato,
  type Ocorrencia,
} from './contratos';
import { competenciaDoPagamento, saldoDoExercicio, statusDoPagamento, valorAPagarDoContrato, valorDoPagamento } from './financeiro';

/** Pontos de atenção de um contrato em execução — cada um vira um filtro do painel. */
export type PendenciaContrato = 'vence90' | 'saldoBaixo' | 'semFiscal' | 'faltaReforco' | 'semEmpenho' | 'sancionatorio';

export const PENDENCIAS_META: Record<PendenciaContrato, { rotulo: string; curto: string; classe: string }> = {
  vence90: { rotulo: 'Vencem em até 90 dias', curto: 'Vence ≤ 90d', classe: 'bg-amber-50 text-amber-800 border-amber-200' },
  saldoBaixo: { rotulo: 'Saldo financeiro ≤ 20%', curto: 'Saldo baixo', classe: 'bg-orange-50 text-orange-800 border-orange-200' },
  semFiscal: { rotulo: 'Sem fiscal titular', curto: 'Sem fiscal', classe: 'bg-red-50 text-red-800 border-red-200' },
  faltaReforco: { rotulo: 'NE do ano não cobre as faturas', curto: 'Falta reforço', classe: 'bg-red-50 text-red-800 border-red-200' },
  semEmpenho: { rotulo: 'Sem NE lançada no ano', curto: 'Sem NE', classe: 'bg-slate-50 text-slate-700 border-slate-200' },
  sancionatorio: { rotulo: 'Empresa com processo sancionatório', curto: 'Sancionatório', classe: 'bg-purple-50 text-purple-800 border-purple-200' },
};

export const ORDEM_PENDENCIAS: PendenciaContrato[] = ['vence90', 'saldoBaixo', 'semFiscal', 'faltaReforco', 'semEmpenho', 'sancionatorio'];

/** Percentual de saldo financeiro a partir do qual o contrato entra em "saldo baixo". */
export const LIMITE_SALDO_BAIXO = 20;

export interface LinhaContratoExecucao {
  id: string;
  numero: string;
  empresa: string;
  objeto: string;
  fiscalTitular: string;
  fimVigencia: string;
  diasRestantes: number;
  fonteRecurso: string;
  valorGlobal: number;
  saldoFinanceiro: number;
  /** valor global − saldo financeiro atual (o que já saiu do contrato). */
  executado: number;
  /** % do valor global já executado (0 quando o contrato não tem valor). */
  percentualExecutado: number;
  /** NFs lançadas pelo fiscal que ainda não foram pagas. */
  aPagar: number;
  /** Faturas pagas no exercício (competência no ano). */
  pagoNoAno: number;
  pendencias: PendenciaContrato[];
}

export interface DadosPainelContratos {
  contratos: Contrato[];
  execucoes: ExecucaoContrato[];
  ocorrencias: Ocorrencia[];
  pagamentos: PagamentoContrato[];
  empenhos: Empenho[];
  procedimentos: ProcedimentoLicitatorio[];
  processos: Pick<Processo, 'id' | 'numero_processo' | 'objeto' | 'arpUtilizada'>[];
  sancionatorios: ProcessoSancionatorio[];
}

const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
const normalizarEmpresa = (t: string) => semAcento(t).replace(/[^a-z0-9]/g, '');

/** Converte uma data do sistema (AAAA-MM-DD ou ISO) em Date; null se vazia/inválida. */
function lerData(texto: string | undefined): Date | null {
  if (!texto) return null;
  const data = new Date(texto);
  return Number.isNaN(data.getTime()) ? null : data;
}

/** Processo sancionatório ainda em curso (a fase é texto livre: arquivado/concluído/encerrado/finalizado = encerrado). */
export function sancionatorioEmCurso(s: Pick<ProcessoSancionatorio, 'fase'>): boolean {
  return !/arquiv|conclu|encerr|finaliz/i.test(semAcento(s.fase ?? ''));
}

/** Contrato em execução: não marcado como concluído e com a vigência ainda não vencida. */
export function contratoEmExecucao(contrato: Contrato, hoje: Date = new Date()): boolean {
  if (contrato.concluido) return false;
  return calcularStatusContrato(contrato, hoje).diasRestantes >= 0 && !!lerData(contrato.fimVigencia);
}

/** Contratos vencidos que ninguém marcou como concluídos na Gestão de Contratos. */
export function vencidosSemEncerramento(contratos: Contrato[], hoje: Date = new Date()): Contrato[] {
  return contratos.filter((c) => !c.concluido && !!lerData(c.fimVigencia) && calcularStatusContrato(c, hoje).diasRestantes < 0);
}

/** Uma linha por contrato em execução, com os números de cada módulo e os pontos de atenção. */
export function linhasContratosEmExecucao(dados: DadosPainelContratos, hoje: Date = new Date()): LinhaContratoExecucao[] {
  const ano = hoje.getFullYear();
  const empresasSancionadas = new Set(
    dados.sancionatorios.filter(sancionatorioEmCurso).map((s) => normalizarEmpresa(s.empresa ?? '')).filter(Boolean),
  );
  const contratosComNeNoAno = new Set(dados.empenhos.filter((e) => e.exercicio === ano).map((e) => e.contratoId));

  return dados.contratos
    .filter((c) => contratoEmExecucao(c, hoje))
    .map((c) => {
      const { diasRestantes } = calcularStatusContrato(c, hoje);
      const valorGlobal = c.valorGlobal || 0;
      const saldoFinanceiro = c.saldoAtualFinanceiro ?? 0;
      const executado = Math.max(0, valorGlobal - saldoFinanceiro);
      const percentualExecutado = valorGlobal > 0 ? Math.min(100, (executado / valorGlobal) * 100) : 0;
      const aPagar = valorAPagarDoContrato(c.id, dados.execucoes, dados.pagamentos);
      const pagoNoAno = dados.pagamentos
        .filter((p) => p.contratoId === c.id && statusDoPagamento(p) === 'pago' && competenciaDoPagamento(p).startsWith(String(ano)))
        .reduce((acc, p) => acc + valorDoPagamento(p), 0);

      const pendencias: PendenciaContrato[] = [];
      if (diasRestantes <= 90) pendencias.push('vence90');
      if (valorGlobal > 0 && (saldoFinanceiro / valorGlobal) * 100 <= LIMITE_SALDO_BAIXO) pendencias.push('saldoBaixo');
      if (!c.fiscalTitular || !pareceNomeDeFiscal(c.fiscalTitular)) pendencias.push('semFiscal');
      if (contratosComNeNoAno.has(c.id)) {
        if (saldoDoExercicio(c.id, ano, dados.empenhos, dados.pagamentos).saldo < 0) pendencias.push('faltaReforco');
      } else {
        pendencias.push('semEmpenho');
      }
      if (c.empresa && empresasSancionadas.has(normalizarEmpresa(c.empresa))) pendencias.push('sancionatorio');

      return {
        id: c.id,
        numero: c.numero,
        empresa: c.empresa,
        objeto: c.objeto,
        fiscalTitular: c.fiscalTitular && pareceNomeDeFiscal(c.fiscalTitular) ? c.fiscalTitular : '',
        fimVigencia: c.fimVigencia,
        diasRestantes,
        fonteRecurso: c.fonteRecurso?.trim() || 'Não informado',
        valorGlobal,
        saldoFinanceiro,
        executado,
        percentualExecutado,
        aPagar,
        pagoNoAno,
        pendencias,
      };
    })
    .sort((a, b) => a.diasRestantes - b.diasRestantes);
}

export interface ResumoContratos {
  quantidade: number;
  empresas: number;
  valorGlobal: number;
  executado: number;
  percentualExecutado: number;
  saldo: number;
  pagoNoAno: number;
  aPagar: number;
  /** Faturas (não arquivadas) dos contratos em execução que ainda tramitam no Financeiro. */
  faturasEmTramitacao: number;
  valorEmTramitacao: number;
  porPendencia: Record<PendenciaContrato, number>;
}

/** Totais do topo do painel. */
export function resumoContratos(linhas: LinhaContratoExecucao[], pagamentos: PagamentoContrato[]): ResumoContratos {
  const ids = new Set(linhas.map((l) => l.id));
  const emTramitacao = pagamentos.filter((p) => ids.has(p.contratoId) && statusDoPagamento(p) === 'em_tramitacao');
  const valorGlobal = linhas.reduce((acc, l) => acc + l.valorGlobal, 0);
  const executado = linhas.reduce((acc, l) => acc + l.executado, 0);
  const porPendencia = Object.fromEntries(ORDEM_PENDENCIAS.map((p) => [p, 0])) as Record<PendenciaContrato, number>;
  linhas.forEach((l) => l.pendencias.forEach((p) => porPendencia[p]++));
  return {
    quantidade: linhas.length,
    empresas: new Set(linhas.map((l) => normalizarEmpresa(l.empresa ?? '')).filter(Boolean)).size,
    valorGlobal,
    executado,
    percentualExecutado: valorGlobal > 0 ? (executado / valorGlobal) * 100 : 0,
    saldo: linhas.reduce((acc, l) => acc + l.saldoFinanceiro, 0),
    pagoNoAno: linhas.reduce((acc, l) => acc + l.pagoNoAno, 0),
    aPagar: linhas.reduce((acc, l) => acc + l.aPagar, 0),
    faturasEmTramitacao: emTramitacao.length,
    valorEmTramitacao: emTramitacao.reduce((acc, p) => acc + valorDoPagamento(p), 0),
    porPendencia,
  };
}

export interface ResumoFiscalizacao {
  nfsLancadas30d: number;
  valorNfs30d: number;
  ocorrencias30d: number;
  solicitacoesAditivo90d: number;
  fiscais: number;
  /** Fiscais titulares com mais contratos em execução do que o limite. */
  fiscaisAcimaDoLimite: { nome: string; contratos: number }[];
  ultimasOcorrencias: (Ocorrencia & { contrato: string })[];
}

/** Atividade da fiscalização sobre os contratos em execução (módulo Fiscal do Contrato). */
export function resumoFiscalizacao(
  linhas: LinhaContratoExecucao[],
  execucoes: ExecucaoContrato[],
  ocorrencias: Ocorrencia[],
  hoje: Date = new Date(),
): ResumoFiscalizacao {
  const porId = new Map(linhas.map((l) => [l.id, l]));
  const dentroDe = (texto: string | undefined, dias: number) => {
    const data = lerData(texto);
    if (!data) return false;
    const passados = differenceInDays(hoje, data);
    return passados >= 0 && passados <= dias;
  };

  const nfs = execucoes.filter((e) => porId.has(e.contratoId) && (e.valor ?? 0) > 0 && dentroDe(e.data, 30));
  const dosContratos = ocorrencias.filter((o) => porId.has(o.contratoId));

  const contagem = new Map<string, { nome: string; contratos: number }>();
  linhas.forEach((l) => {
    if (!l.fiscalTitular) return;
    const chave = normalizarNomeFiscal(l.fiscalTitular);
    const atual = contagem.get(chave) ?? { nome: l.fiscalTitular.replace(/\s*\([^)]*\)\s*$/, '').trim(), contratos: 0 };
    atual.contratos++;
    contagem.set(chave, atual);
  });

  return {
    nfsLancadas30d: nfs.length,
    valorNfs30d: nfs.reduce((acc, e) => acc + (e.valor || 0), 0),
    ocorrencias30d: dosContratos.filter((o) => dentroDe(o.data, 30)).length,
    solicitacoesAditivo90d: dosContratos.filter((o) => o.tipo === 'ADITIVO' && dentroDe(o.data, 90)).length,
    fiscais: contagem.size,
    fiscaisAcimaDoLimite: Array.from(contagem.values())
      .filter((f) => f.contratos > LIMITE_CONTRATOS_FISCAL)
      .sort((a, b) => b.contratos - a.contratos),
    ultimasOcorrencias: [...dosContratos]
      .sort((a, b) => (b.data ?? '').localeCompare(a.data ?? ''))
      .slice(0, 5)
      .map((o) => {
        const linha = porId.get(o.contratoId);
        return { ...o, contrato: linha ? `${linha.numero} — ${linha.empresa}` : '' };
      }),
  };
}

export interface AtaVigente {
  id: string;
  numero: string;
  objeto: string;
  fornecedor: string;
  vigencia: string;
  diasRestantes: number;
  registrado: number;
  utilizado: number;
  saldo: number;
}

export interface ResumoAtas {
  vigentes: number;
  registrado: number;
  utilizado: number;
  saldo: number;
  vencendo90d: AtaVigente[];
}

/** Atas de registro de preços vigentes (módulo Contratos e ARP's), com o saldo que ainda pode virar contrato. */
export function resumoAtas(dados: Pick<DadosPainelContratos, 'procedimentos' | 'contratos' | 'processos'>, hoje: Date = new Date()): ResumoAtas {
  const atas: AtaVigente[] = dados.procedimentos
    .filter((p) => ehProcedimentoArp(p) && !p.isAuto)
    .map((p) => {
      const fim = lerData(p.vigenciaArp);
      return { p, dias: fim ? differenceInDays(fim, hoje) : null };
    })
    .filter((x): x is { p: ProcedimentoLicitatorio; dias: number } => x.dias !== null && x.dias >= 0)
    .map(({ p, dias }) => {
      const saldo = saldoDaArp(p, dados.contratos, dados.processos);
      return {
        id: p.id,
        numero: p.numero,
        objeto: p.objeto,
        fornecedor: p.fornecedorNome || p.orgaoGerenciador || '',
        vigencia: p.vigenciaArp as string,
        diasRestantes: dias,
        registrado: saldo.registrado,
        utilizado: saldo.utilizado,
        saldo: saldo.saldo,
      };
    });
  return {
    vigentes: atas.length,
    registrado: atas.reduce((acc, a) => acc + a.registrado, 0),
    utilizado: atas.reduce((acc, a) => acc + a.utilizado, 0),
    saldo: atas.reduce((acc, a) => acc + Math.max(0, a.saldo), 0),
    vencendo90d: atas.filter((a) => a.diasRestantes <= 90).sort((a, b) => a.diasRestantes - b.diasRestantes),
  };
}

/**
 * 'AAAA-MM' de uma data do sistema. Lê direto do texto quando ele já começa
 * assim: `new Date('2027-03-01')` é meia-noite UTC, que no horário de Brasília
 * ainda é 28/02 e jogaria o vencimento pro mês anterior.
 */
function mesDaData(texto: string | undefined): string {
  if (texto && /^\d{4}-\d{2}/.test(texto)) return texto.slice(0, 7);
  const data = lerData(texto);
  return data ? format(data, 'yyyy-MM') : '';
}

/** Rótulo curto de mês ("dez/26") a partir de 'AAAA-MM'. */
function rotuloMes(mes: string): string {
  const [ano, m] = mes.split('-').map(Number);
  return format(new Date(ano, m - 1, 1), 'MMM/yy', { locale: ptBR });
}

/** Quantos contratos em execução vencem em cada um dos próximos 12 meses (incluindo o atual). */
export function vencimentosPorMes(linhas: LinhaContratoExecucao[], hoje: Date = new Date()): { mes: string; rotulo: string; Contratos: number; Valor: number }[] {
  const inicio = startOfMonth(hoje);
  const meses = Array.from({ length: 12 }, (_, i) => format(addMonths(inicio, i), 'yyyy-MM'));
  return meses.map((mes) => {
    const doMes = linhas.filter((l) => mesDaData(l.fimVigencia) === mes);
    return { mes, rotulo: rotuloMes(mes), Contratos: doMes.length, Valor: doMes.reduce((acc, l) => acc + l.valorGlobal, 0) };
  });
}

/** Faturas dos contratos em execução por mês de competência, nos últimos 12 meses: pagas e ainda em tramitação. */
export function pagamentosPorMes(
  linhas: LinhaContratoExecucao[],
  pagamentos: PagamentoContrato[],
  hoje: Date = new Date(),
): { mes: string; rotulo: string; Pago: number; 'Em tramitação': number }[] {
  const ids = new Set(linhas.map((l) => l.id));
  const inicio = startOfMonth(hoje);
  const meses = Array.from({ length: 12 }, (_, i) => format(addMonths(inicio, i - 11), 'yyyy-MM'));
  const porMes = new Map(meses.map((m) => [m, { Pago: 0, 'Em tramitação': 0 }]));
  pagamentos
    .filter((p) => ids.has(p.contratoId))
    .forEach((p) => {
      const atual = porMes.get(competenciaDoPagamento(p));
      if (!atual) return;
      const status = statusDoPagamento(p);
      if (status === 'pago') atual.Pago += valorDoPagamento(p);
      else if (status === 'em_tramitacao') atual['Em tramitação'] += valorDoPagamento(p);
    });
  return meses.map((mes) => ({ mes, rotulo: rotuloMes(mes), ...(porMes.get(mes) as { Pago: number; 'Em tramitação': number }) }));
}

/** Executado x saldo por fonte de recurso dos contratos em execução, do maior valor pro menor. */
export function execucaoPorFonte(linhas: LinhaContratoExecucao[]): { fonte: string; Executado: number; Saldo: number }[] {
  const porFonte = new Map<string, { fonte: string; Executado: number; Saldo: number }>();
  linhas.forEach((l) => {
    const atual = porFonte.get(l.fonteRecurso) ?? { fonte: l.fonteRecurso, Executado: 0, Saldo: 0 };
    atual.Executado += l.executado;
    atual.Saldo += Math.max(0, l.saldoFinanceiro);
    porFonte.set(l.fonteRecurso, atual);
  });
  return Array.from(porFonte.values()).sort((a, b) => b.Executado + b.Saldo - (a.Executado + a.Saldo));
}

/** Os N contratos de maior valor, com executado x saldo, pro gráfico de execução. */
export function maioresContratos(linhas: LinhaContratoExecucao[], limite = 8): { nome: string; Executado: number; Saldo: number }[] {
  return [...linhas]
    .sort((a, b) => b.valorGlobal - a.valorGlobal)
    .slice(0, limite)
    .map((l) => ({ nome: `${l.numero} ${l.empresa}`.trim(), Executado: l.executado, Saldo: Math.max(0, l.saldoFinanceiro) }));
}

/** Busca da tabela: contrato, empresa, objeto ou fiscal, sem acento e sem diferenciar maiúsculas. */
export function linhaCasaBusca(l: Pick<LinhaContratoExecucao, 'numero' | 'empresa' | 'objeto' | 'fiscalTitular'>, busca: string): boolean {
  const termo = semAcento(busca);
  if (!termo) return true;
  const texto = semAcento(`${l.numero} ${l.empresa} ${l.objeto} ${l.fiscalTitular}`);
  return termo.split(/\s+/).every((p) => texto.includes(p));
}
