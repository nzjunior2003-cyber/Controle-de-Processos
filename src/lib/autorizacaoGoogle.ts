/**
 * Autorização do Google que não segura o salvamento. A janela de login precisa ser aberta logo após
 * o clique (senão o navegador bloqueia), mas quem salva não pode depender da resposta: num navegador
 * automatizado, ou com a janela escondida, ela nunca vem. Então: abre a janela, grava no sistema, e
 * só depois espera o Google, por tempo limitado.
 */
import { getAccessToken, googleSignIn } from './googleAuth';

export const ESPERA_GOOGLE_MS = 60_000;

export interface ResultadoGoogle {
  token: string | null;
  erro: unknown;
}

/** Abre a autorização já e devolve a função que espera o resultado (nunca lança). */
export function iniciarAutorizacaoGoogle(): (limiteMs?: number) => Promise<ResultadoGoogle> {
  const pedido = (async (): Promise<ResultadoGoogle> => {
    try {
      const token = (await getAccessToken()) ?? (await googleSignIn())?.accessToken ?? null;
      return { token, erro: null };
    } catch (erro) {
      return { token: null, erro };
    }
  })();

  return (limiteMs = ESPERA_GOOGLE_MS) => {
    let relogio: ReturnType<typeof setTimeout>;
    const limite = new Promise<ResultadoGoogle>((resolver) => {
      relogio = setTimeout(
        () => resolver({ token: null, erro: new Error('a janela de login do Google não foi respondida.') }),
        limiteMs,
      );
    });
    return Promise.race([pedido, limite]).finally(() => clearTimeout(relogio));
  };
}
