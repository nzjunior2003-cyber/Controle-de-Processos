import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import AditivoArpModal from './AditivoArpModal';
import type { AditivoArp, ProcedimentoLicitatorio } from '../../types';

vi.mock('../../lib/driveUploadService', () => ({ uploadArquivoContrato: vi.fn() }));
vi.mock('../../lib/linksSeguros', () => ({ abrirLink: vi.fn() }));

afterEach(cleanup);

const ata: ProcedimentoLicitatorio = {
  id: 'a1',
  pae: '2025/1',
  numero: '023/2025',
  modalidade: 'Gerenciador da ARP',
  objeto: 'Objeto',
  fase: 'Pendente',
  dataPublicacao: '2025-04-01',
  previsaoAbertura: '',
  vigenciaArp: '2027-04-01',
};

function montar(aditivos: AditivoArp[] = []) {
  const onAdicionar = vi.fn().mockResolvedValue(undefined);
  render(<AditivoArpModal procedimento={ata} aditivos={aditivos} onAdicionar={onAdicionar} onAnexarTermo={vi.fn()} onFechar={() => {}} />);
  return onAdicionar;
}

const preencher = (campo: string, valor: string) => fireEvent.change(screen.getByLabelText(new RegExp(campo)), { target: { value: valor } });
const botaoRegistrar = () => screen.getByRole('button', { name: 'Registrar aditivo' }) as HTMLButtonElement;

describe('AditivoArpModal', () => {
  it('termo que só altera preço: registra sem nova vigência, desde que a observação diga o que altera', async () => {
    const onAdicionar = montar();
    preencher('Nº do aditivo', '2º');
    expect(botaoRegistrar().disabled).toBe(true); // sem vigência e sem observação
    preencher('Observação', 'Reduz o valor da ata para R$ 13.519.800,00');
    expect(botaoRegistrar().disabled).toBe(false);
    fireEvent.click(botaoRegistrar());
    await waitFor(() => expect(onAdicionar).toHaveBeenCalledTimes(1));
    const dados = onAdicionar.mock.calls[0][0];
    expect(dados.numero).toBe('2º');
    expect(dados.observacao).toBe('Reduz o valor da ata para R$ 13.519.800,00');
    expect('novaFimVigencia' in dados).toBe(false);
  });

  it('com nova vigência: registra mesmo sem observação', async () => {
    const onAdicionar = montar();
    preencher('Nº do aditivo', '1º');
    preencher('Nova vigência até', '2028-04-01');
    expect(botaoRegistrar().disabled).toBe(false);
    fireEvent.click(botaoRegistrar());
    await waitFor(() => expect(onAdicionar).toHaveBeenCalledWith(expect.objectContaining({ numero: '1º', novaFimVigencia: '2028-04-01' })));
  });

  it('nova vigência que não passa da atual continua recusada, com aviso', () => {
    montar();
    preencher('Nº do aditivo', '1º');
    preencher('Nova vigência até', '2027-04-01');
    expect(botaoRegistrar().disabled).toBe(true);
    expect(screen.getByText(/precisa ser depois da atual/)).toBeTruthy();
  });

  it('o histórico mostra "sem alteração de vigência" para o termo que não prorroga', () => {
    montar([{ id: 'x', procedimentoId: 'a1', numero: '2º', data: '2026-05-01', observacao: 'Só preço', registradoPorId: 'u', registradoPorNome: 'Maria' }]);
    expect(screen.getByText('sem alteração de vigência')).toBeTruthy();
  });
});
