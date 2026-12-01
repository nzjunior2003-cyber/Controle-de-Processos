import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const addPrd = vi.fn();
let perfil = 'apoio';
vi.mock('../../context/AppContext', () => ({
  useApp: () => ({
    usuarioAtual: { id: 'u1', nome: 'Ana', perfil },
    prds: [{ id: '64-2026-tesouro', numero: '64/2026', fonte: 'TESOURO', exercicio: 2026, valor: 1, estimativo: true, contratoId: 'c1', criado_em: '2026-09-01', criado_por: 'u1', atualizado_em: '' }],
    processos: [{ id: 'p1', numero_processo: '2026/1', prd: 'PRD 10/2026', valor_prd: 5000, fonte: 'FEBOM' }],
    empenhos: [],
    contratos: [{ id: 'c1', numero: '133/2024', empresa: 'WEBTRIP', pae: '2026/1' }],
    addPrd,
  }),
}));

import PainelPrds from './PainelPrds';

afterEach(() => { cleanup(); addPrd.mockReset(); perfil = 'apoio'; });

describe('PainelPrds', () => {
  it('lista os PRDs do contrato: o registrado e o antigo digitado no processo', () => {
    render(<PainelPrds contratoId="c1" />);
    expect(screen.getByText('PRD 64/2026 (TESOURO)')).toBeTruthy();
    expect(screen.getByText('PRD 10/2026 (FEBOM)')).toBeTruthy();
    expect(screen.getByText(/estimativo/)).toBeTruthy();
  });
  it('apoio registra um novo PRD pelo painel', async () => {
    addPrd.mockResolvedValue('99-2026');
    render(<PainelPrds contratoId="c1" />);
    fireEvent.click(screen.getByText('Registrar PRD'));
    fireEvent.change(screen.getByLabelText('Nº do PRD'), { target: { value: '99/2026' } });
    fireEvent.change(screen.getByLabelText('Fonte de despesa'), { target: { value: 'FEBOM' } });
    fireEvent.change(screen.getByLabelText('Valor (R$)'), { target: { value: '1,00' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Registrar PRD' }).find((b) => b.getAttribute('type') === 'submit')!);
    await waitFor(() => expect(addPrd).toHaveBeenCalled());
    expect(addPrd.mock.calls[0][0]).toMatchObject({ numero: '99/2026', fonte: 'FEBOM', valor: 1, contratoId: 'c1' });
  });
  it('mostra o aviso de PRD duplicado vindo da trava', async () => {
    addPrd.mockRejectedValue(new Error('O PRD 64/2026 já está cadastrado. Não é possível inserir o mesmo PRD duas vezes.'));
    render(<PainelPrds contratoId="c1" />);
    fireEvent.click(screen.getByText('Registrar PRD'));
    fireEvent.change(screen.getByLabelText('Nº do PRD'), { target: { value: '64/2026' } });
    fireEvent.change(screen.getByLabelText('Fonte de despesa'), { target: { value: 'TESOURO' } });
    fireEvent.change(screen.getByLabelText('Valor (R$)'), { target: { value: '1' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Registrar PRD' }).find((b) => b.getAttribute('type') === 'submit')!);
    expect((await screen.findByRole('alert')).textContent).toMatch(/duas vezes/);
  });
  it('recusa número fora do formato sem chamar o servidor', async () => {
    render(<PainelPrds contratoId="c1" />);
    fireEvent.click(screen.getByText('Registrar PRD'));
    fireEvent.change(screen.getByLabelText('Nº do PRD'), { target: { value: 'abc' } });
    fireEvent.change(screen.getByLabelText('Valor (R$)'), { target: { value: '1' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Registrar PRD' }).find((b) => b.getAttribute('type') === 'submit')!);
    expect((await screen.findByRole('alert')).textContent).toMatch(/número\/ano/);
    expect(addPrd).not.toHaveBeenCalled();
  });
  it('quem não é apoio/financeiro/master só vê a lista, sem botão', () => {
    perfil = 'fiscal';
    render(<PainelPrds contratoId="c1" />);
    expect(screen.queryByText('Registrar PRD')).toBeNull();
    expect(screen.getByText('PRD 64/2026 (TESOURO)')).toBeTruthy();
  });
  it('exige escolher a fonte antes de registrar', async () => {
    render(<PainelPrds contratoId="c1" />);
    fireEvent.click(screen.getByText('Registrar PRD'));
    expect((screen.getByLabelText('Fonte de despesa') as HTMLSelectElement).value).toBe('FEBOM'); // sugerida pelo processo
    fireEvent.change(screen.getByLabelText('Fonte de despesa'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Nº do PRD'), { target: { value: '12/2026' } });
    fireEvent.change(screen.getByLabelText('Valor (R$)'), { target: { value: '1' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Registrar PRD' }).find((b) => b.getAttribute('type') === 'submit')!);
    expect((await screen.findByRole('alert')).textContent).toMatch(/fonte/);
    expect(addPrd).not.toHaveBeenCalled();
  });
});
