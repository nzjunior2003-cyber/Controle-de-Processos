import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { iniciarAutorizacaoGoogle } from './autorizacaoGoogle';
import { getAccessToken, googleSignIn } from './googleAuth';

vi.mock('./googleAuth', () => ({ getAccessToken: vi.fn(), googleSignIn: vi.fn() }));

describe('iniciarAutorizacaoGoogle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(getAccessToken).mockReset().mockResolvedValue(null);
    vi.mocked(googleSignIn).mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('janela nunca respondida: desiste no limite em vez de travar', async () => {
    vi.mocked(googleSignIn).mockReturnValue(new Promise(() => undefined));
    const resultado = iniciarAutorizacaoGoogle()(1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await resultado).toMatchObject({ token: null, erro: expect.any(Error) });
  });

  it('usa o acesso que já existe, sem abrir janela', async () => {
    vi.mocked(getAccessToken).mockResolvedValue('tok');
    expect(await iniciarAutorizacaoGoogle()()).toEqual({ token: 'tok', erro: null });
    expect(googleSignIn).not.toHaveBeenCalled();
  });

  it('login recusado vira erro no resultado, sem lançar', async () => {
    vi.mocked(googleSignIn).mockRejectedValue(new Error('popup bloqueado'));
    expect(await iniciarAutorizacaoGoogle()()).toMatchObject({ token: null, erro: new Error('popup bloqueado') });
  });
});
