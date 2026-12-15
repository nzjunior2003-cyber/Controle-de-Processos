import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import TabelaContratos from './TabelaContratos';
import type { Aditivo } from '../../lib/contratos';
import type { Contrato } from '../../types';

const abrirLink = vi.fn();
vi.mock('../../lib/linksSeguros', () => ({ abrirLink: (l: string) => abrirLink(l) }));

afterEach(() => {
  cleanup();
  abrirLink.mockClear();
});

const emDias = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const contrato = (extra: Partial<Contrato> = {}): Contrato =>
  ({
    id: 'c1',
    pae: '2024/111',
    numero: '045/2025',
    objeto: 'Manutenção de viaturas',
    empresa: 'Beta Serviços Ltda',
    cnpj: '11.222.333/0001-44',
    contatoEmail: 'financeiro@beta.com.br',
    contatoTelefone: '(91) 3222-0000',
    valorGlobal: 120000,
    saldoInicialFinanceiro: 120000,
    saldoAtualFinanceiro: 120000,
    inicioVigencia: '2025-01-01',
    fimVigencia: emDias(45),
    fiscalTitular: 'Cap. Souza',
    contratoPdfLink: 'https://drive.example/contrato',
    ...extra,
  }) as Contrato;

const aditivo = (extra: Partial<Aditivo> = {}): Aditivo => ({
  id: 'ad1',
  contratoId: 'c1',
  tipo: 'PRAZO',
  numero: '1º',
  data: '2025-12-01',
  novaFimVigencia: emDias(45),
  registradoPorId: 'u1',
  registradoPorNome: 'Maria',
  ...extra,
});

function abrir(item: Contrato, aditivos: Aditivo[] = [], onEditar?: (c: Contrato) => void) {
  render(<TabelaContratos dados={[item]} aditivos={aditivos} onEditar={onEditar} />);
  fireEvent.click(screen.getByText(/Nº 045\/2025/));
}

describe('TabelaContratos — detalhes do contrato', () => {
  it('mostra o título "Detalhes do Contrato" e o fornecedor num bloco só', () => {
    abrir(contrato());
    expect(screen.getByText('Detalhes do Contrato')).toBeTruthy();
    expect(screen.getAllByText('Fornecedor')).toHaveLength(1);
    expect(screen.getByText('CNPJ 11.222.333/0001-44')).toBeTruthy();
    expect(screen.getByText('financeiro@beta.com.br')).toBeTruthy();
    expect(screen.getByText('(91) 3222-0000')).toBeTruthy();
  });

  it('a etiqueta mostra a situação pela vigência, e não o valor global solto', () => {
    abrir(contrato());
    expect(screen.getAllByText('Vence em 45 dias').length).toBeGreaterThan(0);
  });

  it('contrato concluído mostra "Concluído"', () => {
    abrir(contrato({ concluido: true }));
    expect(screen.getAllByText('Concluído').length).toBeGreaterThan(0);
  });

  it('"já com aditivo" só aparece quando algum aditivo mexe na vigência', () => {
    abrir(contrato(), [aditivo()]);
    expect(screen.getByText('já com aditivo')).toBeTruthy();
    cleanup();
    abrir(contrato(), [aditivo({ tipo: 'FINANCEIRO', novaFimVigencia: undefined, valorAcrescido: 1000 })]);
    expect(screen.queryByText('já com aditivo')).toBeNull();
  });

  it('PDF do contrato e dos termos aditivos abrem o link; aditivo sem arquivo não ganha botão', () => {
    abrir(contrato(), [aditivo({ linkTermo: 'https://drive.example/t1' }), aditivo({ id: 'ad2', numero: '2º', data: '2026-02-01' })]);
    fireEvent.click(screen.getByText('Contrato (PDF)'));
    expect(abrirLink).toHaveBeenCalledWith('https://drive.example/contrato');
    fireEvent.click(screen.getByText('Termo aditivo nº 1º (PDF)'));
    expect(abrirLink).toHaveBeenCalledWith('https://drive.example/t1');
    expect(screen.queryByText('Termo aditivo nº 2º (PDF)')).toBeNull();
  });

  it('sem PDF do contrato, o botão não aparece', () => {
    abrir(contrato({ contratoPdfLink: undefined, linkContrato: null }));
    expect(screen.queryByText('Contrato (PDF)')).toBeNull();
  });

  it('os botões de aditivos, fiscais e apostilamento não ficam mais na lista; "Editar Contrato" fica', () => {
    const onEditar = vi.fn();
    abrir(contrato(), [], onEditar);
    expect(screen.queryByText('Aditivos')).toBeNull();
    expect(screen.queryByText('Alterar Fiscais')).toBeNull();
    expect(screen.queryByText('Apostilamento')).toBeNull();
    fireEvent.click(screen.getByText('Editar Contrato'));
    expect(onEditar).toHaveBeenCalled();
  });

  it('quem não edita não vê "Editar Contrato"', () => {
    abrir(contrato());
    expect(screen.queryByText('Editar Contrato')).toBeNull();
  });
});
