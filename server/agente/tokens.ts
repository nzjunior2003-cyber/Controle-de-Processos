/**
 * Tokens dos agentes (Rosinha etc.). O servidor guarda só o HASH SHA-256 de
 * cada token em AGENTES_API_TOKENS (JSON: [{"nome":"rosinha","hash":"<hex>"}]);
 * o token em si fica só com o agente. Gere com scripts/gerar-token-agente.mjs.
 * `escrita` lista as gravações liberadas; sem ela, o token só consulta.
 */
import { createHash, timingSafeEqual } from "node:crypto";

export interface AgenteToken { nome: string; hash: string; escrita?: string[] }

export function hashDoToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function lerAgentes(bruto = process.env.AGENTES_API_TOKENS): AgenteToken[] {
  if (!bruto) return [];
  try {
    const lista = JSON.parse(bruto) as unknown;
    if (!Array.isArray(lista)) return [];
    return lista.filter(
      (a): a is AgenteToken =>
        !!a && typeof a.nome === "string" && a.nome.length > 0 && typeof a.hash === "string" && /^[0-9a-f]{64}$/.test(a.hash),
    );
  } catch {
    return [];
  }
}

/** Agente dono do token, ou null. Compara os hashes em tempo constante. */
export function identificarAgente(token: string, agentes: AgenteToken[]): AgenteToken | null {
  if (!token || token.length > 200) return null;
  const alvo = Buffer.from(hashDoToken(token), "hex");
  let achado: AgenteToken | null = null;
  for (const a of agentes) {
    // Compara todos, sem parar no primeiro que bate.
    if (timingSafeEqual(alvo, Buffer.from(a.hash, "hex"))) achado = a;
  }
  return achado;
}

/** O agente pode usar esta ferramenta de gravação? (lista malformada = não) */
export function podeGravar(agente: AgenteToken, ferramenta: string): boolean {
  return Array.isArray(agente.escrita) && agente.escrita.includes(ferramenta);
}

export function tokenDoCabecalho(authorization: string | undefined): string {
  const m = /^Bearer\s+(\S+)$/i.exec(authorization ?? "");
  return m ? m[1] : "";
}
