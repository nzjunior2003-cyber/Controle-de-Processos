import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

vi.mock('../../context/AppContext', () => ({
  useApp: () => ({
    processos: [{ unidade_demandante: 'CEDEC/PAE' }, { unidade_demandante: 'dtic' }],
    irps: [{ setoresDemandantes: ['AJG', 'Nova do IRP'] }],
    usuarios: [{ unidadeDemandante: 'ASCOM' }],
  }),
}));
vi.mock('../../hooks/useColecaoSob', () => ({
  useColecaoSob: () => [{ id: 'cadastrada', nome: 'Unidade Cadastrada' }],
}));

import CampoSetor from './CampoSetor';
import CampoUnidadeDemandante from './CampoUnidadeDemandante';

afterEach(cleanup);

const setores = [
  { id: '1', sigla: 'DEM', nome: 'Demandante', ordem_fluxo: 1 },
  { id: 'p_cpci', sigla: 'CPCI', nome: 'Controle de Pagamentos', ordem_fluxo: 100 },
];

function Unidade({ inicial = '' }: { inicial?: string }) {
  const [v, setV] = useState(inicial);
  return <><CampoUnidadeDemandante id="u" valor={v} onChange={setV} /><output data-testid="saida">{v}</output></>;
}
function Setor({ inicial = '' }: { inicial?: string }) {
  const [v, setV] = useState(inicial);
  return <><CampoSetor id="s" valor={v} onChange={setV} setores={setores} /><output data-testid="saida">{v}</output></>;
}

describe('CampoUnidadeDemandante', () => {
  it('oferece as fixas, as já usadas em processos/IRP/usuários e as cadastradas, sem repetir', () => {
    const { container } = render(<Unidade />);
    const opcoes = Array.from(container.querySelectorAll('datalist option')).map((o) => o.getAttribute('value'));
    for (const u of ['AJG', 'DTIC', 'CEDEC/PAE', 'Nova do IRP', 'ASCOM', 'Unidade Cadastrada']) expect(opcoes).toContain(u);
    expect(opcoes.filter((u) => u?.toLowerCase() === 'dtic')).toHaveLength(1);
    expect(new Set(opcoes).size).toBe(opcoes.length);
  });
  it('unidade que já existe: ao sair do campo usa a grafia oficial, sem aviso de nova', () => {
    render(<Unidade inicial="dtic" />);
    expect(screen.queryByText(/Unidade nova/)).toBeNull();
    fireEvent.blur(screen.getByRole('combobox'));
    expect(screen.getByTestId('saida').textContent).toBe('DTIC');
  });
  it('unidade nova: aceita o texto digitado e avisa que será cadastrada', () => {
    render(<Unidade />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Brigada Nova' } });
    expect(screen.getByText(/Unidade nova: será cadastrada para todos ao salvar/)).toBeTruthy();
    fireEvent.blur(screen.getByRole('combobox'));
    expect(screen.getByTestId('saida').textContent).toBe('Brigada Nova');
  });
});

describe('CampoSetor', () => {
  it('lista os setores existentes como "SIGLA - Nome"', () => {
    const { container } = render(<Setor />);
    const opcoes = Array.from(container.querySelectorAll('datalist option')).map((o) => o.getAttribute('value'));
    expect(opcoes).toEqual(['DEM - Demandante', 'CPCI - Controle de Pagamentos']);
  });
  it('setor existente digitado só pela sigla: vira o rótulo oficial e não é "novo"', () => {
    render(<Setor inicial="cpci" />);
    expect(screen.queryByText(/Setor novo/)).toBeNull();
    fireEvent.blur(screen.getByRole('combobox'));
    expect(screen.getByTestId('saida').textContent).toBe('CPCI - Controle de Pagamentos');
  });
  it('setor novo: aceita o texto e avisa que será cadastrado', () => {
    render(<Setor />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'SAD - Seção de Apoio' } });
    expect(screen.getByText(/Setor novo: será cadastrado ao salvar/)).toBeTruthy();
    fireEvent.blur(screen.getByRole('combobox'));
    expect(screen.getByTestId('saida').textContent).toBe('SAD - Seção de Apoio');
  });
});
