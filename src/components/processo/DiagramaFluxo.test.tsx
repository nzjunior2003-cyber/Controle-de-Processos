import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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

const etapasDesenhadas = () => screen.getAllByRole('button', { name: /^E\d\d — / });

describe('DiagramaFluxo: painel de comando', () => {
  it('mostra a etapa atual e quem age', () => {
    montar({ etapaAtualId: 'E07' });
    expect(screen.getAllByText(/Confeccionar artefatos/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Quem age: DAL-SIPC/)).toBeTruthy();
  });

  it('Avançar e Voltar levam para a próxima e para a anterior, com botões grandes no painel', () => {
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

  it('decisão em aberto: Avançar fica travado e a pergunta aparece com Sim e Não grandes', () => {
    const { onMover, onResponder } = montar({ etapaAtualId: 'E08' });
    const avancar = screen.getByRole('button', { name: 'Responda a decisão para avançar' });
    expect((avancar as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(avancar);
    expect(onMover).not.toHaveBeenCalled();
    const grupo = screen.getByRole('group', { name: 'Decisão em aberto' });
    expect(within(grupo).getByText('É necessário dotação orçamentária?')).toBeTruthy();
    fireEvent.click(within(grupo).getByRole('button', { name: /— Não/ }));
    expect(onResponder).toHaveBeenCalledWith('necessitaDotacao', false);
    fireEvent.click(within(grupo).getByRole('button', { name: /— Sim/ }));
    expect(onResponder).toHaveBeenLastCalledWith('necessitaDotacao', true);
  });

  it('decisão respondida: o desvio vale e "Avançar" vai para a E11', () => {
    const { onMover } = montar({ etapaAtualId: 'E08', necessitaDotacao: false });
    expect(screen.queryByRole('group', { name: 'Decisão em aberto' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Avançar para a etapa E11' }));
    expect(onMover).toHaveBeenLastCalledWith('E11');
  });

  it('"Mover para outra etapa": escolhe qualquer etapa da lista e move (a atual fica desabilitada)', () => {
    const { onMover } = montar({ etapaAtualId: 'E07' });
    const lista = screen.getByLabelText('Mover para outra etapa') as HTMLSelectElement;
    expect(Array.from(lista.options).find((o) => o.value === 'E07')!.disabled).toBe(true);
    const botao = screen.getByRole('button', { name: 'Mover o processo para esta etapa' }) as HTMLButtonElement;
    expect(botao.disabled).toBe(true);
    fireEvent.change(lista, { target: { value: 'E20' } });
    expect(screen.getByRole('status').textContent).toMatch(/E20.*quem age: DAL-SIPC/);
    fireEvent.click(botao);
    expect(onMover).toHaveBeenLastCalledWith('E20');
    expect(lista.value).toBe('');
  });

  it('clicar numa etapa do mapa a seleciona para mover', () => {
    const { onMover } = montar({ etapaAtualId: 'E07' });
    fireEvent.click(screen.getByRole('button', { name: /^E06 — / }));
    expect((screen.getByLabelText('Mover para outra etapa') as HTMLSelectElement).value).toBe('E06');
    fireEvent.click(screen.getByRole('button', { name: 'Mover o processo para esta etapa' }));
    expect(onMover).toHaveBeenLastCalledWith('E06');
  });

  it('quem só consulta vê a etapa e o mapa, sem nenhum botão de movimentar', () => {
    montar({ etapaAtualId: 'E07' }, { podeEditar: false });
    expect(screen.queryByRole('button', { name: /^Avançar/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Voltar/ })).toBeNull();
    expect(screen.queryByLabelText('Mover para outra etapa')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^E08 — / }));
    expect(screen.getByRole('status').textContent).toMatch(/quem age/);
    expect(screen.getByText(/Só quem confirma etapas/)).toBeTruthy();
  });

  it('processo fora do fluxo de compras: só o aviso', () => {
    const p = { rito_processual: 'Prorrogação de contrato' } as ProcessoFluxo;
    render(<DiagramaFluxo processo={p} historico={[]} fluxo={calcularFluxo(p)} podeEditar />);
    expect(screen.getByText(/não segue o fluxo de compras/)).toBeTruthy();
  });
});

describe('DiagramaFluxo: mapa em foco', () => {
  it('mostra só um trecho (não as 35 etapas) e acende a etapa atual', () => {
    montar({ etapaAtualId: 'E15', necessitaDotacao: false, cbmGerenciadorOuParticipeArp: false });
    const n = etapasDesenhadas().length;
    expect(n).toBeGreaterThan(3);
    expect(n).toBeLessThan(10);
    expect(screen.getByText('Você está aqui')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^E15 — .*\(etapa atual\)/ }).getAttribute('data-estado')).toBe('atual');
    expect(screen.getByRole('button', { name: /^E14 — / }).getAttribute('data-estado')).toBe('feita');
  });

  it('"Etapas seguintes" e "anteriores" deslocam o trecho', () => {
    montar({ etapaAtualId: 'E15' });
    expect(screen.queryByRole('button', { name: /^E22 — / })).toBeNull();
    fireEvent.click(screen.getByLabelText('Etapas seguintes'));
    fireEvent.click(screen.getByLabelText('Etapas seguintes'));
    expect(screen.getByRole('button', { name: /^E19 — / })).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Etapas anteriores'));
    fireEvent.click(screen.getByLabelText('Etapas anteriores'));
    expect(screen.getByRole('button', { name: /^E15 — / })).toBeTruthy();
  });

  it('"Ver fluxo completo" mostra as 35 etapas, com zoom, e dá para voltar ao trecho', () => {
    montar({ etapaAtualId: 'E15' });
    fireEvent.click(screen.getByText('Ver fluxo completo'));
    expect(etapasDesenhadas()).toHaveLength(35);
    expect(screen.getByText('85%')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Diminuir'));
    expect(screen.getByText('70%')).toBeTruthy();
    fireEvent.click(screen.getByText('Ver só o trecho'));
    expect(etapasDesenhadas().length).toBeLessThan(10);
  });

  it('mostra as piscinas e raias do trecho, não todas', () => {
    montar({ etapaAtualId: 'E15' });
    expect(screen.getAllByText('CONJUR').length).toBeGreaterThan(0);
    expect(screen.queryByText('Contr. Interna')).toBeNull();
  });
});
