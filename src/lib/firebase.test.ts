import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const initializeFirestore = vi.fn();
const getFirestore = vi.fn();
const terminate = vi.fn();
const clearIndexedDbPersistence = vi.fn();
const persistentLocalCache = vi.fn((cfg) => ({ tipo: 'persistente', cfg }));
const persistentMultipleTabManager = vi.fn(() => ({ tipo: 'multi-abas' }));

vi.mock('firebase/firestore', () => ({
  initializeFirestore: (...a: unknown[]) => initializeFirestore(...a),
  getFirestore: (...a: unknown[]) => getFirestore(...a),
  terminate: (...a: unknown[]) => terminate(...a),
  clearIndexedDbPersistence: (...a: unknown[]) => clearIndexedDbPersistence(...a),
  persistentLocalCache: (...a: unknown[]) => persistentLocalCache(...(a as [unknown])),
  persistentMultipleTabManager: () => persistentMultipleTabManager(),
}));
vi.mock('firebase/app', () => ({ getApps: () => [], initializeApp: () => ({ name: '[DEFAULT]' }) }));
vi.mock('firebase/auth', () => ({ getAuth: vi.fn(), createUserWithEmailAndPassword: vi.fn(), signOut: vi.fn() }));

async function carregar() {
  vi.resetModules();
  vi.stubEnv('VITE_FIREBASE_API_KEY', 'k');
  vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'p');
  vi.stubEnv('VITE_FIREBASE_APP_ID', 'a');
  return import('./firebase');
}

beforeEach(() => {
  initializeFirestore.mockReset().mockReturnValue({ id: 'db' });
  getFirestore.mockReset().mockReturnValue({ id: 'db-padrao' });
  terminate.mockReset().mockResolvedValue(undefined);
  clearIndexedDbPersistence.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe('banco com cópia local (menos leituras)', () => {
  it('abre o Firestore uma vez só, com cache persistente compartilhado entre abas', async () => {
    const { getDb } = await carregar();
    const a = getDb();
    const b = getDb();
    expect(a).toBe(b);
    expect(initializeFirestore).toHaveBeenCalledTimes(1);
    expect(persistentMultipleTabManager).toHaveBeenCalled();
    expect(initializeFirestore.mock.calls[0][1]).toHaveProperty('localCache');
  });

  it('se o navegador não permitir o cache persistente, usa o modo comum', async () => {
    initializeFirestore.mockImplementation(() => { throw new Error('indisponível'); });
    const { getDb } = await carregar();
    expect(getDb()).toEqual({ id: 'db-padrao' });
  });

  it('ao sair: encerra o banco, apaga a cópia local e avisa que a página deve recarregar', async () => {
    const { getDb, limparCacheLocal } = await carregar();
    getDb();
    expect(await limparCacheLocal()).toBe(true);
    expect(terminate).toHaveBeenCalledTimes(1);
    expect(clearIndexedDbPersistence).toHaveBeenCalledTimes(1);
  });

  it('se outra aba impedir a limpeza, não quebra a saída', async () => {
    clearIndexedDbPersistence.mockRejectedValue(new Error('failed-precondition'));
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { getDb, limparCacheLocal } = await carregar();
    getDb();
    await expect(limparCacheLocal()).resolves.toBe(true);
    expect(aviso).toHaveBeenCalled();
    aviso.mockRestore();
  });

  it('sem banco aberto (ex.: visitante), não faz nada', async () => {
    const { limparCacheLocal } = await carregar();
    expect(await limparCacheLocal()).toBe(false);
    expect(terminate).not.toHaveBeenCalled();
  });
});
