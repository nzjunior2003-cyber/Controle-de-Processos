import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import DiagramaFluxo from './DiagramaFluxo';
import { calcularFluxo, type ProcessoFluxo } from '../../lib/fluxoCompras';

afterEach(cleanup);

// jsdom não tem scrollTo em elementos.
Element.prototype.scrollTo = Element.prototype.scrollTo ?? (() => undefined);

const historicoAte = (...ids: string[]) => ids.map((id) => ({ etapaId: id, inicio: '2026-01-01T00:00:00Z', fim: '2026-01-10T00:00:00Z' }));

function montar(processo: Partial<ProcessoFluxo>, opcoes: { podeEditar?: boolean; historico?: ReturnType<typeof historicoAte> } = {}) {
  const p = { ritoProcessual: 'pregao', etapaOrigem: 'manual', ...processo } as ProcessoFluxo;
  const onMover = vi.fn();
  const onResponder = vi.fn();
  render(
    <DiagramaFluxo processo={p} historico={(opcoes.historico ?? []) as never} fluxo={calcularFluxo(p)} podeEditar={opcoes.podeEditar ?? true} onMover={onMover} onResponder={onResponder} />,
  );
  return { onMover, onResponder };
}

describe('DiagramaFluxo', () => {
  it('desenha as piscinas, as raias e todas as etapas', () => {
    montar({ etapaAtualId: 'E07' });
    for (const nome of ['Unidade Demandante', 'DGA / DAL', 'Finanças e autoridades', 'Execução do contrato', 'Controle interno']) expect(screen.getByText(nome)).toBeTruthy();
    for (const raia of ['Demandante', 'DAL-SIPC', 'CONJUR', 'Fiscal', 'Contr. Interna']) expect(screen.getAllByText(raia).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /^E\d\d — / })).toHaveLength(35);
  });

  it('acende só a etapa atual, com "Você está aqui", e marca as anteriores como percorridas', () => {
    montar({ etapaAtualId: 'E07' });
    expect(screen.getByText('Você está aqui')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^E07 — .*\(etapa atual\)/ }).getAttribute('data-estado')).toBe('atual');
    expect(screen.getByRole('button', { name: /^E03 — / }).getAttribute('data-estado')).toBe('feita');
    expect(screen.getByRole('button', { name: /^E20 — / }).getAttribute('data-estado')).toBe('futura');
  });

  it('Avançar e Voltar levam para a próxima e para a anterior', () => {
    const { onMover } = montar({ etapaAtualId: 'E07' });
    fireEvent.click(screen.getByRole('button', { name: 'Avançar para a etapa E08' }));
    expect(onMover).toHaveBeenLastCalledWith('E08');
    fireEvent.click(screen.getByRole('button', { name: 'Voltar para a etapa E06' }));
    expect(onMover).toHaveBeenLastCalledWith('E06');
  });

  it('"Voltar" usa a passagem anterior do histórico (retorno de verdade)', () => {
    const { onMover } = montar(
      { etapaAtualId: 'E16', cbmGerenciadorOuParticipeArp: false, parecerJuridicoAprovadoSemRecomendacoes: false },
      { historico: historicoAte('E14', 'E15') },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Voltar para a etapa E15' }));
    expect(onMover).toHaveBeenLastCalledWith('E15');
  });

  it('decisão em aberto na etapa atual: "Avançar" fica travado e dá para responder Sim/Não no losango', () => {
    const { onMover, onResponder } = montar({ etapaAtualId: 'E08' });
    const avancar = screen.getByRole('button', { name: /Responda a decisão/ });
    expect(avancar.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(avancar);
    expect(onMover).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /É necessário dotação orçamentária\? — Não/ }));
    expect(onResponder).toHaveBeenCalledWith('necessitaDotacao', false);
  });

  it('decisão respondida: o desvio vale (E09/E10 fora do caminho) e "Avançar" vai para a E11', () => {
    const { onMover } = montar({ etapaAtualId: 'E08', necessitaDotacao: false });
    expect(screen.getByRole('button', { name: /^E09 — / }).getAttribute('data-estado')).toBe('fora');
    fireEvent.click(screen.getByRole('button', { name: 'Avançar para a etapa E11' }));
    expect(onMover).toHaveBeenLastCalledWith('E11');
  });

  it('clicar em outra etapa mostra os detalhes e permite mover o processo para ela', () => {
    const { onMover } = montar({ etapaAtualId: 'E07' });
    fireEvent.click(screen.getByRole('button', { name: /^E20 — / }));
    expect(screen.getByRole('status').textContent).toMatch(/E20.*quem age: DAL-SIPC/);
    fireEvent.click(screen.getByText('Mover o processo para esta etapa'));
    expect(onMover).toHaveBeenLastCalledWith('E20');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('quem só consulta vê o mapa e os detalhes, sem nenhum botão de movimentar', () => {
    montar({ etapaAtualId: 'E07' }, { podeEditar: false });
    expect(screen.queryByRole('button', { name: /^Avançar/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Voltar/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^E20 — / }));
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByText('Mover o processo para esta etapa')).toBeNull();
    expect(screen.getByText(/Só quem confirma etapas/)).toBeTruthy();
  });

  it('zoom: diminuir e aumentar', () => {
    montar({ etapaAtualId: 'E07' });
    expect(screen.getByText('85%')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Diminuir'));
    expect(screen.getByText('70%')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Aumentar'));
    fireEvent.click(screen.getByLabelText('Aumentar'));
    expect(screen.getByText('100%')).toBeTruthy();
  });
});
