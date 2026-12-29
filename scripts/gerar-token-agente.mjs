#!/usr/bin/env node
/**
 * Gera um token para um agente (ex.: node scripts/gerar-token-agente.mjs rosinha).
 * Sem opções, o token só consulta. Cada opção libera um grupo de gravações:
 * --escrita-processos, --escrita-contratos, --escrita-pagamentos, --escrita-arps
 * ou --escrita-tudo.
 * Mostra o TOKEN (entregue só ao agente, uma vez) e o item a acrescentar em
 * AGENTES_API_TOKENS no .env da VPS (guarda só o hash).
 */
import { createHash, randomBytes } from "node:crypto";

const nome = (process.argv[2] ?? "").trim();
if (!/^[a-z0-9_-]{2,30}$/i.test(nome)) {
  console.error("Uso: node scripts/gerar-token-agente.mjs <nome-do-agente> [--escrita-processos] [--escrita-contratos] [--escrita-pagamentos] [--escrita-arps] [--escrita-tudo]");
  process.exit(1);
}
const GRUPOS = {
  "--escrita-processos": ["registrar_andamento", "mover_etapa", "marcar_checklist", "preencher_campos_vazios"],
  "--escrita-contratos": ["atualizar_contrato"],
  "--escrita-pagamentos": ["lancar_pagamento"],
  "--escrita-arps": ["cadastrar_arp", "cadastrar_participe"],
};
const opcoes = process.argv.slice(3);
const desconhecida = opcoes.find((o) => o !== "--escrita-tudo" && !Object.hasOwn(GRUPOS, o));
if (desconhecida) {
  console.error(`Opção desconhecida: ${desconhecida}`);
  process.exit(1);
}
const liberadas = Object.keys(GRUPOS).filter((g) => opcoes.includes(g) || opcoes.includes("--escrita-tudo")).flatMap((g) => GRUPOS[g]);
const escrita = liberadas.length > 0 ? liberadas : undefined;
const token = `agt_${randomBytes(32).toString("base64url")}`;
const hash = createHash("sha256").update(token).digest("hex");
console.log(`\nToken do agente "${nome}" (guarde agora; não será mostrado de novo):\n  ${token}\n`);
console.log("Item para AGENTES_API_TOKENS no .env da VPS (lista JSON; junte com os outros agentes):");
console.log(`  ${JSON.stringify([{ nome, hash, escrita }])}\n`);
