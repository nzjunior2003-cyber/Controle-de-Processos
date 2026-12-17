#!/usr/bin/env node
/**
 * Gera um token para um agente (ex.: node scripts/gerar-token-agente.mjs rosinha).
 * Mostra o TOKEN (entregue só ao agente, uma vez) e o item a acrescentar em
 * AGENTES_API_TOKENS no .env da VPS (guarda só o hash).
 */
import { createHash, randomBytes } from "node:crypto";

const nome = (process.argv[2] ?? "").trim();
if (!/^[a-z0-9_-]{2,30}$/i.test(nome)) {
  console.error("Uso: node scripts/gerar-token-agente.mjs <nome-do-agente>");
  process.exit(1);
}
const token = `agt_${randomBytes(32).toString("base64url")}`;
const hash = createHash("sha256").update(token).digest("hex");
console.log(`\nToken do agente "${nome}" (guarde agora; não será mostrado de novo):\n  ${token}\n`);
console.log("Item para AGENTES_API_TOKENS no .env da VPS (lista JSON; junte com os outros agentes):");
console.log(`  [{"nome":"${nome}","hash":"${hash}"}]\n`);
