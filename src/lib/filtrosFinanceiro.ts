/** Filtros da lista de contratos do Financeiro: pelos dados do contrato e pelos pagamentos lançados nele. */
import type { Contrato, PagamentoContrato } from '../types';
import { filtrarPorCategoria } from './categoriasContratos';
import { calcularStatusContrato } from './contratos';
import { competenciaDoPagamento, pagamentosAtivos, statusDoPagamento } from './financeiro';

export const CHAVES_FILTRO = ['pagamento', 'ano', 'mes', 'setor', 'autenticado', 'fonte', 'categoria', 'situacao'] as const;
export type ChaveFiltro = (typeof CHAVES_FILTRO)[number];
/** Cada filtro vazio ('') não restringe nada. */
export type FiltrosFinanceiro = Record<ChaveFiltro, string>;

export const OPCOES_PAGAMENTO = { em_tramitacao: 'Em tramitação', pago: 'Pago', arquivado: 'Arquivado', nenhum: 'Sem pagamento lançado' };
export const OPCOES_SITUACAO = { vigente: 'Vigente', vencido: 'Vencido', concluido: 'Concluído' };

const limpo = (t: string | undefined) => (t ?? '').trim().toUpperCase();

const noPeriodo = (p: PagamentoContrato, f: FiltrosFinanceiro) => {
  const [ano, mes] = competenciaDoPagamento(p).split('-');
  return (!f.ano || ano === f.ano) && (!f.mes || mes === f.mes);
};

/** Algum filtro olha para os pagamentos (e não só para o contrato)? */
export const filtraPagamentos = (f: FiltrosFinanceiro) => !!(f.pagamento || f.ano || f.mes || f.setor || f.autenticado);

/** O pagamento atende a todos os filtros de pagamento? Arquivado só aparece quando pedido. */
export function pagamentoPassa(p: PagamentoContrato, f: FiltrosFinanceiro): boolean {
  if (f.pagamento ? statusDoPagamento(p) !== f.pagamento : statusDoPagamento(p) === 'arquivado') return false;
  if (!noPeriodo(p, f)) return false;
  if (f.setor && limpo(p.setorAtual) !== f.setor) return false;
  return !f.autenticado || (p.autenticado ? 'sim' : 'nao') === f.autenticado;
}

/** Contratos que passam nos filtros, cada um com os pagamentos que atenderam a eles. */
export function filtrarContratosFinanceiro<T extends Contrato>(
  contratos: T[],
  pagamentos: PagamentoContrato[],
  f: FiltrosFinanceiro,
  hoje: Date = new Date(),
): { contrato: T; pagamentos: PagamentoContrato[] }[] {
  return filtrarPorCategoria(contratos, f.categoria)
    .filter((c) => !f.fonte || limpo(c.fonteRecurso) === f.fonte)
    .filter((c) => {
      if (!f.situacao) return true;
      const situacao = c.concluido ? 'concluido' : calcularStatusContrato(c, hoje).status === 'VENCIDO' ? 'vencido' : 'vigente';
      return situacao === f.situacao;
    })
    .map((contrato) => ({ contrato, doContrato: pagamentos.filter((p) => p.contratoId === contrato.id) }))
    .filter(({ doContrato }) => {
      if (f.pagamento === 'nenhum') return !pagamentosAtivos(doContrato).some((p) => noPeriodo(p, f));
      return !filtraPagamentos(f) || doContrato.some((p) => pagamentoPassa(p, f));
    })
    .map(({ contrato, doContrato }) => ({ contrato, pagamentos: doContrato.filter((p) => pagamentoPassa(p, f)) }));
}

const unicos = (valores: string[]) => [...new Set(valores.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));

/** Opções que dependem do que está cadastrado. */
export function opcoesDosFiltros(contratos: Contrato[], pagamentos: PagamentoContrato[]) {
  return {
    anos: unicos(pagamentos.map((p) => competenciaDoPagamento(p).slice(0, 4))).reverse(),
    setores: unicos(pagamentos.map((p) => limpo(p.setorAtual))),
    fontes: unicos(contratos.map((c) => limpo(c.fonteRecurso))),
  };
}

