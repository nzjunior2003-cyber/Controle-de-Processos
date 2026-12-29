import { describe, expect, it } from 'vitest';
import type { Contrato, PagamentoContrato } from '../types';
import { filtrarContratosFinanceiro, opcoesDosFiltros, type FiltrosFinanceiro } from './filtrosFinanceiro';

const vazio: FiltrosFinanceiro = { pagamento: '', ano: '', mes: '', setor: '', autenticado: '', fonte: '', categoria: '', situacao: '' };
const contrato = (id: string, extra: Partial<Contrato> = {}) =>
  ({ id, numero: `${id}/2026`, fimVigencia: '2027-06-01', fonteRecurso: 'TESOURO', ...extra }) as Contrato;
const pagamento = (contratoId: string, extra: Partial<PagamentoContrato> = {}) =>
  ({ id: `${contratoId}-${extra.competencia}`, contratoId, status: 'em_tramitacao', fonteRecurso: '', competencia: '2026-03', criado_em: '', atualizado_em: '', ...extra }) as PagamentoContrato;

const contratos = [
  contrato('a', { categoria: 'Água Mineral' }),
  contrato('b', { fonteRecurso: 'Febom ', fimVigencia: '2026-01-01' }),
  contrato('c', { concluido: true }),
];
const pagamentos = [
  pagamento('a', { setorAtual: 'GAB' }),
  pagamento('a', { competencia: '2025-03', status: 'pago', autenticado: true }),
  pagamento('b', { competencia: '2026-04', status: 'pago', setorAtual: 'gab' }),
  pagamento('c', { status: 'arquivado' }),
];
const hoje = new Date('2026-12-29T12:00:00');
const ids = (f: Partial<FiltrosFinanceiro>) =>
  filtrarContratosFinanceiro(contratos, pagamentos, { ...vazio, ...f }, hoje).map((x) => x.contrato.id);

describe('filtros do Financeiro', () => {
  it('sem filtro mostra todos', () => expect(ids({})).toEqual(['a', 'b', 'c']));

  it('situação do pagamento, inclusive quem não tem nenhum (arquivado não conta)', () => {
    expect(ids({ pagamento: 'pago' })).toEqual(['a', 'b']);
    expect(ids({ pagamento: 'arquivado' })).toEqual(['c']);
    expect(ids({ pagamento: 'nenhum' })).toEqual(['c']);
    expect(ids({ pagamento: 'nenhum', ano: '2025' })).toEqual(['b', 'c']);
  });

  it('os filtros valem juntos no mesmo pagamento', () => {
    expect(ids({ pagamento: 'pago', ano: '2026' })).toEqual(['b']);
    expect(ids({ ano: '2026', autenticado: 'sim' })).toEqual([]);
    expect(ids({ mes: '03', autenticado: 'sim' })).toEqual(['a']);
  });

  it('setor e fonte sem diferenciar maiúsculas', () => {
    expect(ids({ setor: 'GAB' })).toEqual(['a', 'b']);
    expect(ids({ fonte: 'FEBOM' })).toEqual(['b']);
  });

  it('categoria e situação do contrato', () => {
    expect(ids({ categoria: 'Água Mineral' })).toEqual(['a']);
    expect(ids({ situacao: 'vigente' })).toEqual(['a']);
    expect(ids({ situacao: 'vencido' })).toEqual(['b']);
    expect(ids({ situacao: 'concluido' })).toEqual(['c']);
  });

  it('devolve só os pagamentos que atenderam e as opções sem repetição', () => {
    expect(filtrarContratosFinanceiro(contratos, pagamentos, { ...vazio, ano: '2025' }, hoje)[0].pagamentos).toEqual([pagamentos[1]]);
    expect(opcoesDosFiltros(contratos, pagamentos)).toEqual({ anos: ['2026', '2025'], setores: ['GAB'], fontes: ['FEBOM', 'TESOURO'] });
  });
});
