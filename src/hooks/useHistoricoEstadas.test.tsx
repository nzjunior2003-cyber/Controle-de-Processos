import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const onSnapshot = vi.fn();
const cancelar = vi.fn();
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, nome: string) => ({ nome }),
  where: (...args: unknown[]) => ({ where: args }),
  query: (ref: unknown, ...restricoes: unknown[]) => ({ ref, restricoes }),
  onSnapshot: (...args: unknown[]) => onSnapshot(...args),
}));
vi.mock('../lib/firebase', () => ({ getDb: () => ({}) }));

import { useHistoricoEstadas } from './useHistoricoEstadas';

const estada = (id: string, processo_id: string, data_fim: string | null) => ({
  id,
  processo_id,
  localizacao: 'DAL',
  data_inicio: '2026-01-01',
  data_fim,
});
const emCurso = [estada('b', 'p1', null), estada('c', 'p2', null)];

beforeEach(() => {
  onSnapshot.mockReset();
  cancelar.mockReset();
  onSnapshot.mockReturnValue(cancelar);
});

describe('useHistoricoEstadas', () => {
  it('lê só as estadas do processo aberto e mostra a em curso até o histórico chegar', () => {
    const { result } = renderHook(() => useHistoricoEstadas('p1', emCurso));
    expect(onSnapshot.mock.calls[0][0]).toEqual({
      ref: { nome: 'estadas_processo' },
      restricoes: [{ where: ['processo_id', '==', 'p1'] }],
    });
    expect(result.current.map((e) => e.id)).toEqual(['b']);

    const docs = [estada('a', 'p1', '2026-02-01'), estada('b', 'p1', null)].map((e) => ({ id: e.id, data: () => e }));
    act(() => onSnapshot.mock.calls[0][1]({ docs }));
    expect(result.current.map((e) => e.id)).toEqual(['a', 'b']);
  });

  it('ao trocar de processo não mostra o histórico do anterior, e cancela ao sair', () => {
    const { result, rerender, unmount } = renderHook(({ id }) => useHistoricoEstadas(id, emCurso), {
      initialProps: { id: 'p1' },
    });
    act(() => onSnapshot.mock.calls[0][1]({ docs: [{ id: 'a', data: () => estada('a', 'p1', '2026-02-01') }] }));
    rerender({ id: 'p2' });
    expect(result.current.map((e) => e.id)).toEqual(['c']);
    expect(cancelar).toHaveBeenCalledTimes(1);
    unmount();
    expect(cancelar).toHaveBeenCalledTimes(2);
  });
});
