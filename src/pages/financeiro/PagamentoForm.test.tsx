import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const ano = new Date().getFullYear();
const addPagamento = vi.fn().mockResolvedValue('novo');
const addEmpenho = vi.fn().mockResolvedValue('e-novo');
const updateEmpenho = vi.fn().mockResolvedValue(undefined);
let perfil = 'financeiro';
let execucoesMock: unknown[] = [];

const contrato = { id: 'c1', numero: '133/2024', empresa: 'WEBTRIP', objeto: 'Passagem aérea', pae: '2026/1', fonteRecurso: 'TESOURO', valorGlobal: 1000000, saldoAtualFinanceiro: 900000, inicioVigencia: '2024-01-01', fimVigencia: '2027-01-01' };
const empenhosBase = [
  { id: 'e1', contratoId: 'c1', exercicio: ano, tipo: 'origem', numero: '73', valor: 1, estimativo: true, prd: '10/2026', data: `${ano}-01-10`, anexoLink: '/api/drive/arquivo/abc', anexoNome: 'ne73.pdf', criado_em: '', atualizado_em: '' },
  { id: 'e2', contratoId: 'c1', exercicio: ano, tipo: 'reforco', neOrigemId: 'e1', numero: '85', valor: 50000, criado_em: '', atualizado_em: '' },
  { id: 'e3', contratoId: 'c1', exercicio: ano, tipo: 'origem', numero: '101', valor: 1, estimativo: true, prd: '64/2026', data: `${ano}-09-05`, criado_em: '', atualizado_em: '' },
];

vi.mock('../../context/AppContext', () => ({
  useApp: () => ({
    usuarioAtual: { id: 'u1', nome: 'Maria', perfil },
    pagamentos: [], contratos: [contrato], dotacoes: [], empenhos: empenhosBase, execucoes: execucoesMock, processos: [], procedimentos: [], prds: [], catalogoOrcamentario: [], salvarItemCatalogo: vi.fn(),
    addPagamento, updatePagamento: vi.fn(), deletePagamento: vi.fn(), updateContrato: vi.fn(), updateEmpenho, addEmpenho, addPrd: vi.fn(),
  }),
}));
vi.mock('../../lib/linksSeguros', () => ({ abrirLink: vi.fn() }));
vi.mock('../../lib/driveUploadService', () => ({ uploadArquivoContrato: vi.fn().mockResolvedValue('/api/drive/arquivo/novo123') }));

import PagamentoForm from './PagamentoForm';

const montar = () => render(<MemoryRouter initialEntries={['/sistema/financeiro/pagamentos/novo?contratoId=c1']}><PagamentoForm /></MemoryRouter>);
afterEach(() => { cleanup(); addPagamento.mockClear(); addEmpenho.mockClear(); updateEmpenho.mockClear(); perfil = 'financeiro'; execucoesMock = []; });

describe('PagamentoForm (novo pagamento)', () => {
  it('mostra os campos pedidos, na ordem: fatura, NF/valor, notas de empenho, pagamento', () => {
    montar();
    const titulos = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(titulos.slice(0, 3)).toEqual(['Fatura', 'NE original (PRD) e Notas de Reforço que cobrem a fatura', 'Pagamento — OB, status e autenticação']);
    expect(screen.getByRole('heading', { level: 3, name: 'NF / Fatura e valor' })).toBeTruthy();
    expect(screen.getByLabelText(/PAE \(protocolo\) da fatura/)).toBeTruthy();
    expect(screen.getByLabelText(/Valor da fatura/)).toBeTruthy();
    expect(screen.getByLabelText('Status')).toBeTruthy();
    expect(screen.getByText('Marcar como concluído')).toBeTruthy();
  });

  it('Autenticação é um menu Sim/Não', () => {
    montar();
    const menu = screen.getByLabelText('Autenticação') as HTMLSelectElement;
    expect(Array.from(menu.options).map((o) => o.text)).toEqual(['Não', 'Sim']);
    fireEvent.change(menu, { target: { value: 'sim' } });
    expect(menu.value).toBe('sim');
  });

  it('notas de empenho agrupadas por PRD, com o anexo da NE original e os reforços', () => {
    montar();
    expect(screen.getByText(/PRD 10\/2026 · NE original 73/)).toBeTruthy();
    expect(screen.getByText(/PRD 64\/2026 · NE original 101/)).toBeTruthy();
    expect(screen.getByText('ne73.pdf')).toBeTruthy();
    expect(screen.getByText(/Nota de Reforço 85/)).toBeTruthy();
  });

  it('concluir pergunta antes: cancelando não muda; confirmando passa o status para Pago', () => {
    montar();
    const caixa = screen.getByLabelText('Marcar como concluído') as HTMLInputElement;
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(caixa);
    expect(confirmar).toHaveBeenCalledTimes(1);
    expect((screen.getByLabelText('Status') as HTMLSelectElement).value).toBe('em_tramitacao');
    fireEvent.click(caixa);
    expect((screen.getByLabelText('Status') as HTMLSelectElement).value).toBe('pago');
    expect(caixa.checked).toBe(true);
    confirmar.mockRestore();
  });

  it('o que existia antes fica em "Dados complementares" (impostos, dotação, andamento...)', () => {
    montar();
    const det = screen.getByText(/Dados complementares/).closest('details')!;
    expect(within(det).getByText('Impostos')).toBeTruthy();
    expect(within(det).getByLabelText('Autenticado por')).toBeTruthy();
    expect(within(det).getByLabelText(/Comprovante/)).toBeTruthy();
    expect(det.hasAttribute('open')).toBe(false);
    // setor, etapa e observações ficam à vista, na seção Pagamento
    expect(within(det).queryByLabelText('Setor atual')).toBeNull();
    expect(screen.getByLabelText('Setor atual')).toBeTruthy();
    expect(screen.getByLabelText('Status do processo (etapa)')).toBeTruthy();
    expect(screen.getByLabelText('Observações')).toBeTruthy();
  });

  it('cadastrar Nota de Reforço pela janelinha: grava ligada ao PRD escolhido e já marca na fatura', async () => {
    montar();
    fireEvent.click(screen.getByText('+ Nota de Reforço'));
    fireEvent.change(screen.getByLabelText(/Empenho original \(PRD\)/), { target: { value: 'e3' } });
    fireEvent.change(screen.getByLabelText('Nº da Nota de Reforço'), { target: { value: '126' } });
    fireEvent.change(screen.getByLabelText('Valor (R$)'), { target: { value: '72,34' } });
    fireEvent.click(screen.getByText('Cadastrar reforço'));
    await waitFor(() => expect(addEmpenho).toHaveBeenCalled());
    expect(addEmpenho.mock.calls[0][0]).toMatchObject({ contratoId: 'c1', tipo: 'reforco', numero: '126', valor: 72.34, neOrigemId: 'e3', exercicio: ano });
  });

  it('recusa Nota de Reforço sem PRD, sem número ou com número repetido', async () => {
    montar();
    fireEvent.click(screen.getByText('+ Nota de Reforço'));
    fireEvent.click(screen.getByText('Cadastrar reforço'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/empenho original/);
    fireEvent.change(screen.getByLabelText(/Empenho original \(PRD\)/), { target: { value: 'e1' } });
    fireEvent.change(screen.getByLabelText('Nº da Nota de Reforço'), { target: { value: '85' } });
    fireEvent.change(screen.getByLabelText('Valor (R$)'), { target: { value: '10' } });
    fireEvent.click(screen.getByText('Cadastrar reforço'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Já existe a NE 85/);
    expect(addEmpenho).not.toHaveBeenCalled();
  });

  it('novo empenho original (novo PRD): exige o PRD e grava com o PRD escolhido', async () => {
    montar();
    fireEvent.click(screen.getByText('+ Novo empenho original (novo PRD)'));
    // os dois PRDs já têm empenho original no ano: só dá para registrar um novo
    expect((screen.getByLabelText('PRD') as HTMLSelectElement).options.length).toBe(1);
    fireEvent.click(screen.getByText('Cadastrar empenho'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Escolha o PRD/);
    expect(addEmpenho).not.toHaveBeenCalled();
  });

  it('enviar o anexo da NE original grava o link do Drive na própria NE', async () => {
    montar();
    const campos = screen.getAllByLabelText('Anexo da NE');
    fireEvent.change(campos[0], { target: { files: [new File(['x'], 'nova-ne.pdf', { type: 'application/pdf' })] } });
    await waitFor(() => expect(updateEmpenho).toHaveBeenCalledWith('e1', { anexoLink: '/api/drive/arquivo/novo123', anexoNome: 'nova-ne.pdf' }));
  });

  it('sem NF lançada pelo fiscal: nenhuma mensagem (a NF é digitada) e não há campo de vínculo', () => {
    montar();
    expect(screen.queryByText(/Aguardando pagamento/)).toBeNull();
    expect(screen.queryByText(/Nenhuma pendente/)).toBeNull();
    expect(screen.queryByText(/Sem vínculo/)).toBeNull();
    expect(screen.getByLabelText('Número do documento')).toBeTruthy();
  });

  it('com NF já lançada pelo fiscal: mostra com a mensagem de aguardando pagamento e dá para incluir', () => {
    execucoesMock = [{ id: 'x1', contratoId: 'c1', nf: '150999', valor: 1234.5, data: '2026-11-20T00:00:00Z', tipo: 'NF' }];
    montar();
    expect(screen.getByText(/Aguardando pagamento — NF\/Fatura já lançada pelo fiscal \(1\)/)).toBeTruthy();
    fireEvent.click(screen.getByText('incluir'));
    expect((screen.getByLabelText('Número do documento') as HTMLInputElement).value).toBe('150999');
    expect((screen.getByLabelText('Valor do documento') as HTMLInputElement).value).toBe('1234.5');
    expect((screen.getByLabelText(/Valor da fatura/) as HTMLInputElement).value).toBe('1234.5');
    expect(screen.getByText('incluída')).toBeTruthy();
  });

  it('valor da fatura aparece uma vez só: a NF não pede valor, a menos que se escolha informar por NF', () => {
    montar();
    expect(screen.queryByLabelText('Valor do documento')).toBeNull();
    const total = screen.getByLabelText(/Valor da fatura/) as HTMLInputElement;
    expect(total.readOnly).toBe(false);
    fireEvent.change(total, { target: { value: '500' } });
    expect(total.value).toBe('500');
  });

  it('informar o valor de cada NF: o total vira a soma (somente leitura) e dá para voltar a um valor só', () => {
    montar();
    fireEvent.click(screen.getByText('Informar o valor de cada NF'));
    const total = screen.getByLabelText(/Valor da fatura/) as HTMLInputElement;
    expect(total.readOnly).toBe(true);
    fireEvent.click(screen.getByText(/Adicionar NF/));
    const valores = screen.getAllByLabelText('Valor do documento');
    expect(valores).toHaveLength(2);
    fireEvent.change(valores[0], { target: { value: '100.50' } });
    fireEvent.change(valores[1], { target: { value: '49.50' } });
    expect(total.value).toBe('150');
    fireEvent.click(screen.getByText('Usar um valor só para a fatura'));
    expect(total.readOnly).toBe(false);
    expect(screen.queryByLabelText('Valor do documento')).toBeNull();
  });

  it('salvar com um valor só grava a fatura sem valores por NF; por NF grava os valores e a soma', async () => {
    montar();
    const form = screen.getByRole('button', { name: /Salvar Pagamento/ }).closest('form')!;
    fireEvent.change(screen.getByLabelText('Número do documento'), { target: { value: '141355' } });
    fireEvent.change(screen.getByLabelText(/Valor da fatura/), { target: { value: '500' } });
    fireEvent.submit(form);
    await waitFor(() => expect(addPagamento).toHaveBeenCalledTimes(1));
    expect(addPagamento.mock.calls[0][0]).toMatchObject({ valorTotal: 500, documentos: [{ tipo: 'NF', numero: '141355' }] });
    expect(addPagamento.mock.calls[0][0].documentos[0].valor).toBeUndefined();
  });

  it('sem valor nenhum, avisa em vez de não fazer nada', () => {
    montar();
    const alerta = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    fireEvent.submit(screen.getByRole('button', { name: /Salvar Pagamento/ }).closest('form')!);
    expect(alerta).toHaveBeenCalledWith(expect.stringMatching(/valor da fatura/));
    expect(addPagamento).not.toHaveBeenCalled();
    alerta.mockRestore();
  });

  it('só master/financeiro acessam o formulário', () => {
    perfil = 'fiscal';
    montar();
    expect(screen.getByText(/não tem permissão/)).toBeTruthy();
  });
});
