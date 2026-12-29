import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const updatePagamento = vi.fn().mockResolvedValue(undefined);
const descontarPagamentosLancados = vi.fn().mockResolvedValue(undefined);
let perfil = 'financeiro';
const ano = new Date().getFullYear();

const contratos = [
  { id: 'c1', numero: '133/2024', empresa: 'WEBTRIP AGÊNCIA DE VIAGENS', objeto: 'Emissão de passagem aérea', cnpj: '07.340.993/0001-90', valorGlobal: 1123762.95, saldoAtualFinanceiro: 900000, pae: '2026/1', fonteRecurso: 'TESOURO', inicioVigencia: '2024-01-01', fimVigencia: '2027-01-01' },
  { id: 'c2', numero: '6/2023', empresa: 'CORREIOS', objeto: 'Serviço de correios', cnpj: '34.028.316/0018-51', valorGlobal: 449051, saldoAtualFinanceiro: 441000, pae: '2026/2', inicioVigencia: '2023-01-01', fimVigencia: '2026-12-31' },
];
const empenhos = [
  { id: 'e1', contratoId: 'c1', exercicio: ano, tipo: 'origem', numero: '73', valor: 1, estimativo: true, prd: '10/2026', data: `${ano}-01-10`, anexoLink: '/api/drive/arquivo/abc', anexoNome: 'ne73.pdf' },
  { id: 'e2', contratoId: 'c1', exercicio: ano, tipo: 'reforco', neOrigemId: 'e1', numero: '85', valor: 50000 },
];
const pagamentos = [
  { id: 'p1', contratoId: 'c1', competencia: `${ano}-01`, paeFatura: '2026/2176046', valorTotal: 44812.5, empenhoIds: ['e2'], status: 'em_tramitacao', setorAtual: 'GAB', etapa: 'P/ ASS DE NE + OB', autenticado: false, observacao: 'aguardando',
    documentos: [{ tipo: 'NF', numero: '141355', valor: 5581.4 }, { tipo: 'NF', numero: '141673', valor: 39231.1 }],
    ordensBancarias: [{ numero: '231', documento: '141355' }, { numero: '232', documento: '141673' }], criado_em: '', atualizado_em: '' },
  { id: 'p2', contratoId: 'c1', competencia: `${ano}-02`, paeFatura: '2026/2328415', valorTotal: 52614.89, empenhoIds: ['e2'], status: 'pago', autenticado: true, documentos: [{ tipo: 'NF', numero: '142859' }], ordensBancarias: [{ numero: '307' }], criado_em: '', atualizado_em: '' },
];

vi.mock('../../context/AppContext', () => ({
  useApp: () => ({
    usuarioAtual: { id: 'u1', nome: 'Fin', perfil },
    contratos, empenhos, pagamentos, dotacoes: [], execucoes: [], processos: [], procedimentos: [], prds: [], catalogoOrcamentario: [], salvarItemCatalogo: vi.fn(),
    updatePagamento, descontarPagamentosLancados, addPagamento: vi.fn(), deletePagamento: vi.fn(), updateContrato: vi.fn(), updateEmpenho: vi.fn(), addEmpenho: vi.fn(), addPrd: vi.fn(),
  }),
}));
vi.mock('../../lib/linksSeguros', () => ({ abrirLink: vi.fn() }));
vi.mock('../../lib/driveUploadService', () => ({ uploadArquivoContrato: vi.fn() }));

import Financeiro from './index';

const montar = (url = '/sistema/financeiro') => render(<MemoryRouter initialEntries={[url]}><Financeiro /></MemoryRouter>);
afterEach(() => { cleanup(); updatePagamento.mockClear(); perfil = 'financeiro'; });

describe('Financeiro: busca e lista de contratos', () => {
  it('só o título, a busca e a lista: sem abas e sem botão "Novo Pagamento"', () => {
    montar();
    expect(screen.getByRole('heading', { name: 'Financeiro' })).toBeTruthy();
    expect(screen.getByLabelText('Buscar')).toBeTruthy();
    for (const aba of ['A pagar', 'Pagamentos', 'Empenhos (NE)', 'Dotações', 'Ficha por contrato', 'Controle orçamentário']) expect(screen.queryByText(aba)).toBeNull();
    expect(screen.queryByRole('button', { name: /Novo Pagamento/i })).toBeNull();
    expect(screen.getByText('WEBTRIP AGÊNCIA DE VIAGENS')).toBeTruthy();
    expect(screen.getByText('CORREIOS')).toBeTruthy();
  });

  it('lista na ordem do número do contrato (6/2023 antes de 133/2024)', () => {
    montar();
    const linhas = screen.getAllByRole('link').map((l) => l.getAttribute('aria-label'));
    expect(linhas[0]).toMatch(/6\/2023/);
    expect(linhas[1]).toMatch(/133\/2024/);
  });

  it('a busca aceita fornecedor, objeto e CNPJ', () => {
    montar();
    const busca = screen.getByLabelText('Buscar');
    fireEvent.change(busca, { target: { value: 'webtrip' } });
    expect(screen.queryByText('CORREIOS')).toBeNull();
    fireEvent.change(busca, { target: { value: 'serviço de correios' } });
    expect(screen.queryByText('WEBTRIP AGÊNCIA DE VIAGENS')).toBeNull();
    fireEvent.change(busca, { target: { value: '34028316001851' } });
    expect(screen.getByText('CORREIOS')).toBeTruthy();
    fireEvent.change(busca, { target: { value: 'zzz' } });
    expect(screen.getByText('Nenhum contrato encontrado.')).toBeTruthy();
  });

  it('mostra os pagamentos ainda não descontados e só desconta com confirmação', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    montar();
    fireEvent.click(screen.getByRole('button', { name: 'Conferir' }));
    const botao = screen.getByRole('button', { name: 'Descontar do contrato 133/2024' });
    fireEvent.click(botao);
    expect(descontarPagamentosLancados).not.toHaveBeenCalled();
    confirmar.mockReturnValue(true);
    fireEvent.click(botao);
    await waitFor(() => expect(descontarPagamentosLancados).toHaveBeenCalledTimes(1));
    expect(descontarPagamentosLancados.mock.calls[0][0]).toContain('p1');
    confirmar.mockRestore();
  });

  it('botão Filtros: abre os campos, filtra, mostra a quantidade e limpa', () => {
    montar();
    expect(screen.queryByLabelText('Pagamento')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Filtros' }));
    fireEvent.change(screen.getByLabelText('Pagamento'), { target: { value: 'pago' } });
    expect(screen.queryByText('CORREIOS')).toBeNull();
    expect(screen.getByText('WEBTRIP AGÊNCIA DE VIAGENS')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Filtros (1)' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/1 contrato\(s\) · 1 fatura\(s\)/);
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(screen.getByText('CORREIOS')).toBeTruthy();
  });

  it('os filtros continuam ao abrir um contrato e voltar', () => {
    montar('/sistema/financeiro?pagamento=pago');
    fireEvent.click(screen.getByRole('link', { name: /133\/2024/ }));
    fireEvent.click(screen.getByRole('button', { name: /Voltar à lista/ }));
    expect(screen.getByRole('button', { name: 'Filtros (1)' })).toBeTruthy();
    expect(screen.queryByText('CORREIOS')).toBeNull();
  });

  it('demandante não acessa', () => {
    perfil = 'demandante';
    montar();
    expect(screen.getByText(/não tem permissão/)).toBeTruthy();
  });
});

describe('Financeiro: contrato aberto', () => {
  const abrir = () => { montar(); fireEvent.click(screen.getByLabelText(/Abrir contrato 133\/2024/)); };

  it('clicar no contrato mostra dados cadastrados, pagamentos já registrados e o novo pagamento', () => {
    abrir();
    const dados = screen.getByLabelText('Dados cadastrados');
    expect(within(dados).getByText('R$ 1.123.762,95')).toBeTruthy();
    expect(within(dados).getByText(/NE original 73/)).toBeTruthy();
    expect(within(dados).getByText(/Reforços: 85/)).toBeTruthy();
    expect(screen.getByLabelText('Pagamentos já registrados')).toBeTruthy();
    const novo = screen.getByLabelText('Novo pagamento');
    expect(within(novo).getByLabelText(/PAE \(protocolo\) da fatura/)).toBeTruthy();
    expect(within(novo).getByLabelText(/Valor da fatura/)).toBeTruthy();
    expect(within(novo).getByLabelText('Autenticação')).toBeTruthy();
    expect(within(novo).getByLabelText('Marcar como concluído')).toBeTruthy();
    expect(within(novo).getByLabelText('Observações')).toBeTruthy();
    expect(within(novo).getByLabelText(/Setor atual/)).toBeTruthy();
  });

  it('o contrato aberto fica na URL e "Voltar à lista" retorna', () => {
    abrir();
    fireEvent.click(screen.getByText('Voltar à lista'));
    expect(screen.getByLabelText('Buscar')).toBeTruthy();
  });

  it('abre direto pelo atalho ?contrato=ID', () => {
    montar('/sistema/financeiro?contrato=c1');
    expect(screen.getByLabelText('Dados cadastrados')).toBeTruthy();
  });

  it('contrato inexistente na URL mostra aviso', () => {
    montar('/sistema/financeiro?contrato=nada');
    expect(screen.getByText('Contrato não encontrado.')).toBeTruthy();
  });

  it('quem só consulta vê os dados e os pagamentos, mas não o novo pagamento', () => {
    perfil = 'fiscal';
    abrir();
    expect(screen.getByLabelText('Dados cadastrados')).toBeTruthy();
    expect(screen.queryByLabelText('Novo pagamento')).toBeNull();
    expect(screen.getAllByText('NF 141355').length).toBeGreaterThan(0);
  });

  it('clicar na fatura abre os detalhes e dá para salvar a observação', async () => {
    abrir();
    fireEvent.click(screen.getAllByText('NF 141355')[0]);
    const det = screen.getAllByTestId('detalhe-pagamento')[0];
    expect(within(det).getByText('Emissão de passagem aérea')).toBeTruthy();
    fireEvent.change(within(det).getByLabelText('Observações'), { target: { value: 'nova nota' } });
    fireEvent.click(within(det).getByText('Salvar observação'));
    await waitFor(() => expect(updatePagamento).toHaveBeenCalledWith('p1', { observacao: 'nova nota' }));
  });

  it('marcar "Concluído" na tabela pede confirmação e só então grava como pago', async () => {
    abrir();
    const caixa = screen.getAllByLabelText(/Concluído — PAE 2026\/2176046/)[0];
    fireEvent.click(caixa);
    expect(screen.getByText('Confirmar conclusão')).toBeTruthy();
    expect(updatePagamento).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Sim, concluir'));
    await waitFor(() => expect(updatePagamento).toHaveBeenCalledWith('p1', { status: 'pago' }));
  });
});
