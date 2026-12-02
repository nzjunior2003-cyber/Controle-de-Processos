import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const onSnapshot = vi.fn();
const cancelar = vi.fn();
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, nome: string) => ({ nome }),
  onSnapshot: (...args: unknown[]) => onSnapshot(...args),
}));
vi.mock('../lib/firebase', () => ({ getDb: () => ({}) }));

import { useColecaoSob } from './useColecaoSob';

beforeEach(() => {
  onSnapshot.mockReset();
  cancelar.mockReset();
  onSnapshot.mockImplementation((_ref: unknown, ok: (s: unknown) => void) => {
    ok({ docs: [{ id: 'a', data: () => ({ x: 1 }) }] });
    return cancelar;
  });
});

describe('useColecaoSob', () => {
  it('NÃO assina (não lê nenhum documento) enquanto inativo', () => {
    const { result } = renderHook(() => useColecaoSob('logs_auditoria', false));
    expect(onSnapshot).not.toHaveBeenCalled();
    expect(result.current).toEqual([]);
  });

  it('assina quando ativo e devolve os documentos com id', async () => {
    const { result } = renderHook(() => useColecaoSob<{ id: string; x: number }>('logs_auditoria', true));
    await waitFor(() => expect(result.current).toEqual([{ x: 1, id: 'a' }]));
    expect(onSnapshot).toHaveBeenCalledTimes(1);
  });

  it('cancela a assinatura ao desativar ou sair da tela', () => {
    const { rerender, unmount } = renderHook(({ ativo }) => useColecaoSob('logs_acesso', ativo), { initialProps: { ativo: true } });
    rerender({ ativo: false });
    expect(cancelar).toHaveBeenCalledTimes(1);
    rerender({ ativo: true });
    unmount();
    expect(cancelar).toHaveBeenCalledTimes(2);
  });
});
