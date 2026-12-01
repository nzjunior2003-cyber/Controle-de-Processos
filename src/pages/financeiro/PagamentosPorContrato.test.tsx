import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const updatePagamento = vi.fn().mockResolvedValue(undefined);
let perfil = 'financeiro';
const ano = new Date().getFullYear();

const contratos = [
  { id: 'c1', numero: '133/2024', empresa: 'WEBTRIP', objeto: 'Passagem aérea', cnpj: '07.340.993/0001-90', valorGlobal: 1123762.95, saldoAtualFinanceiro: 900000, pae: '2026/1' },
  { id: 'c2', numero: '6/2023', empresa: 'CORREIOS', objeto: 'Serviço de correios', valorGlobal: 449051, saldoAtualFinanceiro: 441000, pae: '2026/2' },
];
const empenhos = [
  { id: 'e1', contratoId: 'c1', exercicio: ano, tipo: 'origem', numero: '73', valor: 1, estimativo: true, prd: '10/2026', data: `${ano}-01-10`, anexoLink: '/api/drive/arquivo/abc', anexoNome: 'ne73.pdf' },
  { id: 'e2', contratoId: 'c1', exercicio: ano, tipo: 'reforco', neOrigemId: 'e1', numero: '85', valor: 50000 },
  { id: 'e3', contratoId: 'c1', exercicio: ano, tipo: 'origem', numero: '101', valor: 1, estimativo: true, prd: '64/2026', data: `${ano}-09-05` },
];
const pagamentos = [
  { id: 'p1', contratoId: 'c1', competencia: `${ano}-01`, paeFatura: '2026/2176046', valorTotal: 44812.5, empenhoIds: ['e2'], status: 'em_tramitacao', setorAtual: 'GAB', etapa: 'P/ ASS DE NE + OB', autenticado: false, observacao: 'aguardando',
    documentos: [{ tipo: 'NF', numero: '141355', valor: 5581.4 }, { tipo: 'NF', numero: '141673', valor: 39231.1 }],
    ordensBancarias: [{ numero: '231', documento: '141355' }, { numero: '232', documento: '141673' }], criado_em: '', atualizado_em: '' },
  { id: 'p2', contratoId: 'c1', competencia: `${ano}-02`, paeFatura: '2026/2328415', valorTotal: 52614.89, empenhoIds: ['e2'], status: 'pago', autenticado: true, documentos: [{ tipo: 'NF', numero: '142859' }, { tipo: 'NF', numero: '142861' }], ordensBancarias: [{ numero: '307' }], criado_em: '', atualizado_em: '' },
  { id: 'p3', contratoId: 'c2', competencia: `${ano}-04`, paeFatura: '2026/2601233', valorTotal: 65.66, status: 'em_tramitacao', setorAtual: 'DIRF', documentos: [{ tipo: 'NF', numero: '109234' }], criado_em: '', atualizado_em: '' },
];

vi.mock('../../context/AppContext', () => ({
  useApp: () => ({
    usuarioAtual: { id: 'u1', nome: 'Fin', perfil },
    contratos, empenhos, pagamentos, dotacoes: [], processos: [], procedimentos: [], prds: [], updatePagamento,
  }),
}));
vi.mock('../../lib/linksSeguros', () => ({ abrirLink: vi.fn() }));

import PagamentosPorContrato from './PagamentosPorContrato';

const montar = (contratoId = 'c1') => {
  render(<MemoryRouter><PagamentosPorContrato /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Contrato / Fornecedor'), { target: { value: contratoId } });
};
afterEach(() => { cleanup(); updatePagamento.mockClear(); perfil = 'financeiro'; });

describe('PagamentosPorContrato', () => {
  it('visão "Um contrato": ficha com os quatro números, tabela por mês e linhas de PRD', () => {
    montar();
    const ficha = screen.getByTestId('ficha-contrato');
    expect(within(ficha).getByText(/Valor do contrato/i)).toBeTruthy();
    expect(within(ficha).getByText('R$ 1.123.762,95')).toBeTruthy();
    expect(within(ficha).getByText('Valores pagos')).toBeTruthy();
    expect(within(ficha).getByText('Saldo')).toBeTruthy();
    expect(within(ficha).getByText(/Empenhado \(PRD \+ reforços\)/)).toBeTruthy();
    // linhas de PRD novo no mês do empenho original
    expect(screen.getAllByText('Novo empenho · PRD 64/2026').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Novo empenho · PRD 10/2026').length).toBeGreaterThan(0);
    // valor do mês na faixa do mês (jan = soma das duas NFs)
    expect(screen.getAllByText('R$ 44.812,50').length).toBeGreaterThan(0);
  });

  it('clicar na fatura abre os detalhes (objeto, PRD, NE original com anexo, observações)', () => {
    montar();
    expect(screen.queryByTestId('detalhe-pagamento')).toBeNull();
    fireEvent.click(screen.getAllByText('NF 141355')[0]);
    const det = screen.getAllByTestId('detalhe-pagamento')[0];
    expect(within(det).getByText('Passagem aérea')).toBeTruthy();
    expect(within(det).getByText('PRD 10/2026')).toBeTruthy();
    expect(within(det).getByText(/anexo/)).toBeTruthy();
    expect((within(det).getByLabelText('Observações') as HTMLTextAreaElement).value).toBe('aguardando');
    fireEvent.click(screen.getAllByText('NF 141355')[0]);
    expect(screen.queryByTestId('detalhe-pagamento')).toBeNull();
  });

  it('salvar observação grava só o texto', async () => {
    montar();
    fireEvent.click(screen.getAllByText('NF 141355')[0]);
    fireEvent.change(screen.getAllByLabelText('Observações')[0], { target: { value: 'nova nota' } });
    fireEvent.click(screen.getAllByText('Salvar observação')[0]);
    await waitFor(() => expect(updatePagamento).toHaveBeenCalledWith('p1', { observacao: 'nova nota' }));
  });

  it('marcar "Concluído" pede confirmação e só então grava como pago', async () => {
    montar();
    const caixa = screen.getAllByLabelText(/Concluído — PAE 2026\/2176046/)[0];
    fireEvent.click(caixa);
    expect(screen.getByText('Confirmar conclusão')).toBeTruthy();
    expect(updatePagamento).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Cancelar'));
    expect(updatePagamento).not.toHaveBeenCalled();
    fireEvent.click(caixa);
    fireEvent.click(screen.getByText('Sim, concluir'));
    await waitFor(() => expect(updatePagamento).toHaveBeenCalledWith('p1', { status: 'pago' }));
  });

  it('fatura já paga tem a caixa marcada e travada', () => {
    montar();
    const caixa = screen.getAllByLabelText(/Concluído — PAE 2026\/2328415/)[0] as HTMLInputElement;
    expect(caixa.checked).toBe(true);
    expect(caixa.disabled).toBe(true);
  });

  it('quem não é financeiro/master vê tudo, mas não pode concluir nem editar', () => {
    perfil = 'fiscal';
    montar();
    const caixa = screen.getAllByLabelText(/Concluído — PAE 2026\/2176046/)[0] as HTMLInputElement;
    expect(caixa.disabled).toBe(true);
    fireEvent.click(screen.getAllByText('NF 141355')[0]);
    expect(screen.queryByText('Salvar observação')).toBeNull();
    expect(screen.getAllByText('aguardando').length).toBeGreaterThan(0);
  });

  it('filtros: situação "Pago" deixa só a fatura paga; "Limpar filtros" volta', () => {
    montar();
    fireEvent.change(screen.getByLabelText('Situação'), { target: { value: 'pago' } });
    expect(screen.queryAllByText('NF 141355')).toHaveLength(0);
    expect(screen.getAllByText('NF 142859').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText('Limpar filtros'));
    expect(screen.getAllByText('NF 141355').length).toBeGreaterThan(0);
  });

  it('visão "Todos os contratos": lista os contratos recolhidos e abre a tabela ao clicar', () => {
    render(<MemoryRouter><PagamentosPorContrato /></MemoryRouter>);
    fireEvent.click(screen.getByText('Todos os contratos'));
    expect(screen.queryByTestId('ficha-contrato')).toBeNull();
    expect(screen.getByText('Contrato 133/2024')).toBeTruthy();
    expect(screen.getByText('Contrato 6/2023')).toBeTruthy();
    expect(screen.queryAllByText('NF 109234')).toHaveLength(0);
    fireEvent.click(screen.getByText('Contrato 6/2023'));
    expect(screen.getAllByText('NF 109234').length).toBeGreaterThan(0);
  });
});
