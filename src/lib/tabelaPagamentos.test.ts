import { describe, expect, it } from 'vitest';
import type { Empenho, PagamentoContrato } from '../types';
import { FILTROS_PAGAMENTO_VAZIOS, grupoDaFatura, montarTabelaDoContrato, passaFiltrosPagamento, resumoDoContrato } from './tabelaPagamentos';

const emp = (id: string, numero: string, tipo: 'origem' | 'reforco', extra: Partial<Empenho> = {}): Empenho =>
  ({ id, contratoId: 'c1', exercicio: 2026, tipo, numero, valor: 100, criado_em: '', atualizado_em: '', ...extra }) as Empenho;
const empenhos = [emp('e1', '73', 'origem', { valor: 1, data: '2026-01-10' }), emp('e2', '85', 'reforco', { neOrigemId: 'e1', valor: 50000 }), emp('e3', '101', 'origem', { data: '2026-09-05', prd: '64/2026' })];
const porId = new Map(empenhos.map((e) => [e.id, e]));
const pag = (extra: Partial<PagamentoContrato>): PagamentoContrato =>
  ({ id: 'p1', contratoId: 'c1', fonteRecurso: 'TESOURO', criado_em: '2026-01-20T00:00:00Z', atualizado_em: '', competencia: '2026-01', ...extra }) as PagamentoContrato;

describe('grupoDaFatura', () => {
  it('várias NFs com valor e OB próprios', () => {
    const g = grupoDaFatura(pag({ empenhoIds: ['e2'], valorTotal: 44812.5, documentos: [{ tipo: 'NF', numero: '1', valor: 5581.4 }, { tipo: 'NF', numero: '2', valor: 39231.1 }], ordensBancarias: [{ numero: '231', documento: '1' }, { numero: '232', documento: '2' }] }), porId);
    expect(g.nfs.map((n) => [n.rotulo, n.valor, n.ob])).toEqual([['NF 1', 5581.4, ['231']], ['NF 2', 39231.1, ['232']]]);
    expect(g.valorPorNf).toBe(true);
    expect(g.ne).toEqual(['85']);
    expect(g.obComum).toEqual([]);
  });
  it('NFs sem valor individual e uma OB só da fatura: valor e OB mesclados', () => {
    const g = grupoDaFatura(pag({ valorTotal: 52614.89, documentos: [{ tipo: 'NF', numero: '1' }, { tipo: 'NF', numero: '2' }], ordensBancarias: [{ numero: '307' }] }), porId);
    expect(g.valorPorNf).toBe(false);
    expect(g.obComum).toEqual(['307']);
    expect(g.nfs).toHaveLength(2);
    expect(g.valor).toBe(52614.89);
  });
  it('fatura sem NF informada ocupa uma linha e modelo antigo usa a NE/OB legadas', () => {
    const g = grupoDaFatura(pag({ valorPago: 10, numeroEmpenho: '9', numeroOrdemPagamento: '8' }), porId);
    expect(g.nfs).toHaveLength(1);
    expect(g.ne).toEqual(['9']);
    expect(g.obComum).toEqual(['8']);
  });
});

describe('montarTabelaDoContrato', () => {
  it('agrupa por mês, soma sem arquivados e coloca o novo PRD no mês do empenho original', () => {
    const t = montarTabelaDoContrato(2026, [
      pag({ id: 'a', competencia: '2026-01', valorTotal: 100, status: 'pago' }),
      pag({ id: 'b', competencia: '2026-01', valorTotal: 50, status: 'em_tramitacao' }),
      pag({ id: 'c', competencia: '2026-01', valorTotal: 999, status: 'arquivado' }),
      pag({ id: 'd', competencia: '2026-03', valorTotal: 10, status: 'pago' }),
    ], empenhos, porId);
    expect(t.meses).toHaveLength(12);
    expect(t.meses[0].total).toBe(150);
    expect(t.meses[0].grupos).toHaveLength(3);
    expect(t.meses[0].origens.map((e) => e.numero)).toEqual(['73']);
    expect(t.meses[8].origens.map((e) => e.numero)).toEqual(['101']);
    expect(t.totalAno).toBe(160);
    expect(t.origensSemData).toEqual([]);
  });
  it('empenho original sem data vai para o topo', () => {
    const t = montarTabelaDoContrato(2026, [], [emp('e9', '5', 'origem')], new Map());
    expect(t.origensSemData.map((e) => e.numero)).toEqual(['5']);
  });
});

describe('resumoDoContrato', () => {
  it('valor do contrato, empenhado (PRD + reforços), valores pagos e saldo', () => {
    const r = resumoDoContrato({ id: 'c1', valorGlobal: 1123762.95, saldoAtualFinanceiro: 900000 }, 2026,
      [pag({ id: 'a', valorTotal: 100, status: 'pago' }), pag({ id: 'b', valorTotal: 50, status: 'em_tramitacao' }), pag({ id: 'c', valorTotal: 7, status: 'arquivado' })], empenhos);
    expect(r).toMatchObject({ valorContrato: 1123762.95, saldo: 900000, valoresPagos: 100 });
    expect(r.empenhado).toBe(1 + 50000 + 100);
  });
});

describe('passaFiltrosPagamento', () => {
  const ctx = { contrato: { numero: '133/2024', empresa: 'WEBTRIP', objeto: 'Passagem aérea' }, empenhoPorId: porId };
  const f = { ...FILTROS_PAGAMENTO_VAZIOS };
  const p = pag({ paeFatura: '2026/2176046', status: 'em_tramitacao', autenticado: true, setorAtual: 'GAB', etapa: 'P/ ASS DE NE + OB', empenhoIds: ['e2'] });
  it('situação, autenticação, setor e etapa', () => {
    expect(passaFiltrosPagamento(p, { ...f, situacao: 'pago' }, ctx)).toBe(false);
    expect(passaFiltrosPagamento(p, { ...f, situacao: 'em_tramitacao' }, ctx)).toBe(true);
    expect(passaFiltrosPagamento(p, { ...f, autenticacao: 'nao' }, ctx)).toBe(false);
    expect(passaFiltrosPagamento(p, { ...f, autenticacao: 'sim' }, ctx)).toBe(true);
    expect(passaFiltrosPagamento(p, { ...f, setor: 'GAB', etapa: 'P/ ASS DE NE + OB' }, ctx)).toBe(true);
    expect(passaFiltrosPagamento(p, { ...f, setor: 'DF' }, ctx)).toBe(false);
  });
  it('busca por PAE, NE, contrato e objeto, sem acento', () => {
    for (const b of ['2176046', '85', 'webtrip', 'passagem aerea']) expect(passaFiltrosPagamento(p, { ...f, busca: b }, ctx)).toBe(true);
    expect(passaFiltrosPagamento(p, { ...f, busca: 'xyz' }, ctx)).toBe(false);
  });
});
