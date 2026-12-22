/** Identificação dos agentes de IA que gravam pela API (ex.: Rosinha), para auditoria e telas. */
const PREFIXO = 'agente:';

export const idDoAgente = (nome: string) => `${PREFIXO}${nome}`;

/** "agente:rosinha" → "Rosinha (agente)"; undefined quando o id não é de agente. */
export function nomeDoAgente(id: string | undefined): string | undefined {
  if (!id?.startsWith(PREFIXO)) return undefined;
  const nome = id.slice(PREFIXO.length);
  return `${nome.charAt(0).toUpperCase()}${nome.slice(1)} (agente)`;
}
