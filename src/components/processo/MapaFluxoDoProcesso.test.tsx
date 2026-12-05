import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import MapaFluxoDoProcesso from './MapaFluxoDoProcesso';
import type { ProcessoFluxo } from '../../lib/fluxoCompras';

Element.prototype.scrollTo = Element.prototype.scrollTo ?? (() => undefined);

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

const noE15 = {
  id: 'p1', ritoProcessual: 'pregao', necessitaDotacao: false, cbmGerenciadorOuParticipeArp: false, parecerJuridicoAprovadoSemRecomendacoes: true,
  etapaAtualId: 'E15', etapaOrigem: 'manual', etapaConfirmadaPor: 'u2', etapaConfirmadaEm: '2026-11-20T12:00:00Z',
  historicoEtapas: [
    { etapaId: 'E14', inicio: '2026-11-01T12:00:00Z', fim: '2026-11-20T12:00:00Z' },
    { etapaId: 'E15', inicio: '2026-11-20T12:00:00Z' },
  ],
} as unknown as ProcessoFluxo & { id: string };

function montar(processo: object = noE15, opcoes: { podeEditar?: boolean; onSalvar?: ReturnType<typeof vi.fn> } = {}) {
  const onSalvar = opcoes.onSalvar ?? vi.fn().mockResolvedValue(undefined);
  render(<MapaFluxoDoProcesso processo={processo as never} tramitacoes={[]} podeEditar={opcoes.podeEditar ?? true} usuarioId="u1" onSalvar={onSalvar} />);
  return onSalvar;
}
const abrir = () => fireEvent.click(screen.getByRole('button', { name: /Mapa do fluxo/ }));

describe('MapaFluxoDoProcesso', () => {
  it('começa recolhido; abre e lembra a escolha para a próxima vez', () => {
    montar();
    expect(screen.queryByLabelText('Mover para outra etapa')).toBeNull();
    abrir();
    expect(screen.getByLabelText('Mover para outra etapa')).toBeTruthy();
    cleanup();
    montar();
    expect(screen.getByLabelText('Mover para outra etapa')).toBeTruthy();
  });

  it('processo fora do fluxo de compras não mostra o mapa', () => {
    montar({ id: 'p9', rito_processual: 'Prorrogação de contrato' });
    expect(screen.queryByRole('button', { name: /Mapa do fluxo/ })).toBeNull();
  });

  it('Avançar grava a próxima etapa e fecha a atual no histórico', async () => {
    const onSalvar = montar();
    abrir();
    fireEvent.click(screen.getByRole('button', { name: 'Avançar para a etapa E17' }));
    await waitFor(() => expect(onSalvar).toHaveBeenCalledTimes(1));
    const campos = onSalvar.mock.calls[0][0];
    expect(campos).toMatchObject({ etapaAtualId: 'E17', etapaOrigem: 'manual', etapaConfirmadaPor: 'u1' });
    expect(campos.historicoEtapas).toHaveLength(3);
    expect(campos.historicoEtapas[1].fim).toBeTruthy();
    expect(campos.historicoEtapas[2]).toMatchObject({ etapaId: 'E17' });
  });

  it('Voltar grava a etapa anterior como NOVA passagem (não apaga a que já houve)', async () => {
    const onSalvar = montar();
    abrir();
    fireEvent.click(screen.getByRole('button', { name: 'Voltar para a etapa E14' }));
    await waitFor(() => expect(onSalvar).toHaveBeenCalledTimes(1));
    const campos = onSalvar.mock.calls[0][0];
    expect(campos.etapaAtualId).toBe('E14');
    expect(campos.historicoEtapas.map((h: { etapaId: string }) => h.etapaId)).toEqual(['E14', 'E15', 'E14']);
    expect(campos.historicoEtapas[1].fim).toBeTruthy();
  });

  it('mover para outra etapa usa a data de chegada informada', async () => {
    const onSalvar = montar();
    abrir();
    fireEvent.change(screen.getByLabelText('Data de chegada na etapa'), { target: { value: '2026-11-25' } });
    fireEvent.change(screen.getByLabelText('Mover para outra etapa'), { target: { value: 'E18' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mover o processo para esta etapa' }));
    await waitFor(() => expect(onSalvar).toHaveBeenCalled());
    const campos = onSalvar.mock.calls[0][0];
    expect(campos.etapaAtualId).toBe('E18');
    expect(campos.historicoEtapas.at(-1).inicio).toContain('2026-11-25');
    expect(campos.historicoEtapas[1].fim).toContain('2026-11-25');
  });

  it('processo ainda só com sugestão: o primeiro movimento é uma confirmação', async () => {
    const onSalvar = montar({ id: 'p2', ritoProcessual: 'pregao' });
    abrir();
    fireEvent.change(screen.getByLabelText('Mover para outra etapa'), { target: { value: 'E12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mover o processo para esta etapa' }));
    await waitFor(() => expect(onSalvar).toHaveBeenCalled());
    const campos = onSalvar.mock.calls[0][0];
    expect(campos).toMatchObject({ etapaAtualId: 'E12', etapaOrigem: 'manual' });
    expect(campos.historicoEtapas).toHaveLength(1);
  });

  it('responder Sim/Não da decisão grava só o campo da decisão', async () => {
    const onSalvar = montar({ id: 'p3', ritoProcessual: 'pregao', etapaAtualId: 'E08', etapaOrigem: 'manual', etapaConfirmadaPor: 'u2', etapaConfirmadaEm: '2026-11-20T12:00:00Z' });
    abrir();
    fireEvent.click(screen.getByRole('button', { name: /É necessário dotação orçamentária\? — Sim/ }));
    await waitFor(() => expect(onSalvar).toHaveBeenCalledWith({ necessitaDotacao: true }));
  });

  it('data de chegada antes da etapa atual é recusada com aviso e nada é gravado em duplicidade', async () => {
    const alerta = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    const onSalvar = montar();
    abrir();
    fireEvent.change(screen.getByLabelText('Data de chegada na etapa'), { target: { value: '2026-10-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Avançar para a etapa E17' }));
    await waitFor(() => expect(alerta).toHaveBeenCalled());
    expect(onSalvar).not.toHaveBeenCalled();
    alerta.mockRestore();
  });

  it('falha ao gravar mostra o aviso', async () => {
    const alerta = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    montar(noE15, { onSalvar: vi.fn().mockRejectedValue(new Error('sem rede')) });
    abrir();
    fireEvent.click(screen.getByRole('button', { name: 'Avançar para a etapa E17' }));
    await waitFor(() => expect(alerta).toHaveBeenCalledWith(expect.stringContaining('sem rede')));
    alerta.mockRestore();
  });

  it('quem só consulta vê o mapa, sem data nem botões de movimentar', () => {
    montar(noE15, { podeEditar: false });
    abrir();
    expect(screen.queryByLabelText('Data de chegada na etapa')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Avançar/ })).toBeNull();
    expect(screen.getByText(/Só quem confirma etapas/)).toBeTruthy();
  });
});
