import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import SecaoAditivosArp from './SecaoAditivosArp';
import type { AditivoArp } from '../../types';

afterEach(cleanup);

const aditivo = (extra: Partial<AditivoArp> = {}): AditivoArp => ({
  id: 'ad1',
  procedimentoId: 'a1',
  numero: '1º',
  data: '2026-03-01',
  novaFimVigencia: '2027-04-06',
  registradoPorId: 'u1',
  registradoPorNome: 'Maria',
  ...extra,
});

describe('SecaoAditivosArp', () => {
  it('ata ainda não salva: botão travado e aviso', () => {
    const onAditivo = vi.fn();
    render(<SecaoAditivosArp idSalvo={null} aditivos={[]} onAditivo={onAditivo} />);
    const botao = screen.getByText('Adicionar aditivo da ARP').closest('button')!;
    expect(botao.disabled).toBe(true);
    expect(screen.getByText('Disponível depois que a ata for salva.')).toBeTruthy();
    fireEvent.click(botao);
    expect(onAditivo).not.toHaveBeenCalled();
  });

  it('ata salva: o botão abre o registro de aditivo e a lista mostra os já registrados', () => {
    const onAditivo = vi.fn();
    render(<SecaoAditivosArp idSalvo="a1" aditivos={[aditivo(), aditivo({ id: 'ad2', numero: '2º', novaFimVigencia: undefined })]} onAditivo={onAditivo} />);
    fireEvent.click(screen.getByText('Adicionar aditivo da ARP'));
    expect(onAditivo).toHaveBeenCalledWith('a1');
    expect(screen.getByText(/Aditivo 1º/)).toBeTruthy();
    expect(screen.getByText('06/04/2027')).toBeTruthy();
    expect(screen.getByText(/sem alteração de vigência/)).toBeTruthy();
  });
});
