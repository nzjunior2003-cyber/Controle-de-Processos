import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Contrato, PagamentoContrato } from '../../types';

const contrato = (extra: Partial<Contrato>): Contrato => ({
  id: 'c',
  pae: '',
  numero: '1/2026',
  objeto: 'Objeto',
  empresa: 'Empresa',
  valorGlobal: 1000,
  saldoInicialFinanceiro: 1000,
  saldoAtualFinanceiro: 1000,
  inicioVigencia: '2026-01-01',
  fimVigencia: '2027-12-31',
  fiscalTitular: 'CAP QOBM FULANO',
  fonteRecurso: 'TESOURO',
  ...extra,
});

const dados = {
  contratos: [
    contrato({ id: 'a', numero: '10/2026', empresa: 'Limpeza Pará Ltda', objeto: 'Limpeza predial', fimVigencia: '2027-01-10', saldoAtualFinanceiro: 100 }),
    contrato({ id: 'b', numero: '20/2026', empresa: 'Pneus Norte', objeto: 'Pneus para viaturas', fiscalTitular: '' }),
    contrato({ id: 'c', numero: '30/2025', empresa: 'Vencida SA', fimVigencia: '2026-11-01' }),
    contrato({ id: 'd', numero: '40/2025', empresa: 'Concluída SA', concluido: true }),
  ],
  execucoes: [],
  ocorrencias: [],
  pagamentos: [
    { id: 'p1', contratoId: 'a', fonteRecurso: 'TESOURO', status: 'em_tramitacao', valorTotal: 300, competencia: '2026-12', criado_em: '', atualizado_em: '' },
  ] as PagamentoContrato[],
  empenhos: [],
  sancionatorios: [],
};

vi.mock('../../context/AppContext', () => ({ useApp: () => dados }));
vi.mock('recharts', () => {
  const Vazio = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return { Bar: Vazio, BarChart: Vazio, CartesianGrid: Vazio, ResponsiveContainer: Vazio, Tooltip: Vazio, XAxis: Vazio, YAxis: Vazio };
});

import PainelContratos from './PainelContratos';

const renderizar = () => render(<MemoryRouter><PainelContratos /></MemoryRouter>);

describe('PainelContratos', () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-13T12:00:00Z'));
  });
  afterAll(() => vi.useRealTimers());

  it('mostra só os contratos em execução, com os indicadores do topo', () => {
    renderizar();
    expect(screen.getByText('Dashboard Executivo — Contratos em Execução')).toBeTruthy();
    const tabela = screen.getByLabelText('Contratos em execução');
    expect(within(tabela).getByText('10/2026')).toBeTruthy();
    expect(within(tabela).getByText('20/2026')).toBeTruthy();
    expect(within(tabela).queryByText('30/2025')).toBeNull();
    expect(within(tabela).queryByText('40/2025')).toBeNull();
    const indicadores = screen.getByLabelText('Indicadores principais');
    expect(within(indicadores).getByText('2')).toBeTruthy();
    expect(within(indicadores).getByText(/1 fatura\(s\) em tramitação/)).toBeTruthy();
  });

  it('o vencido sem encerramento aparece nos pontos de atenção', () => {
    renderizar();
    const atencao = screen.getByLabelText('Pontos de atenção');
    const vencidos = within(atencao).getByText('Vencidos sem encerramento').closest('a') as HTMLElement;
    expect(within(vencidos).getByText('1')).toBeTruthy();
    expect(vencidos.getAttribute('href')).toBe('/sistema/gestao-contratos');
  });

  it('o ponto de atenção filtra a lista e a busca procura sem acento', () => {
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: /Sem fiscal titular/ }));
    const tabela = screen.getByLabelText('Contratos em execução');
    expect(within(tabela).getByText('20/2026')).toBeTruthy();
    expect(within(tabela).queryByText('10/2026')).toBeNull();
    fireEvent.click(within(tabela).getByText('Limpar filtro'));
    fireEvent.change(screen.getByLabelText('Buscar contratos em execução'), { target: { value: 'limpeza para' } });
    expect(within(screen.getByLabelText('Contratos em execução')).getByText('10/2026')).toBeTruthy();
    expect(within(screen.getByLabelText('Contratos em execução')).queryByText('20/2026')).toBeNull();
  });

  it('mostra o saldo de cada contrato em execução, o de menor percentual primeiro, e não mostra atas', () => {
    renderizar();
    const saldo = screen.getByLabelText('Saldo dos contratos');
    const itens = within(saldo).getAllByRole('listitem');
    expect(itens).toHaveLength(2);
    expect(within(itens[0]).getByText('10/2026 — Limpeza Pará Ltda')).toBeTruthy();
    expect(within(itens[0]).getByText('10% de R$ 1.000,00')).toBeTruthy();
    expect(within(itens[1]).getByText('20/2026 — Pneus Norte')).toBeTruthy();
    expect(within(saldo).queryByText(/30\/2025/)).toBeNull();
    expect(screen.queryByLabelText('Atas de registro de preços')).toBeNull();
  });
});
