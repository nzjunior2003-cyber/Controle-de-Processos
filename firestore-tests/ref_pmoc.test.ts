// @vitest-environment node
// Regras do PMOC Digital (Sub Seção de Refrigeração): ref_pmoc/{colecao}/itens/{id} e ref_pmoc/meta.
// Só contas ATIVAS com usuarios/{uid}.refPerfil em chefe, auxiliar ou master operam; o resto é negado.
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, setDoc, setLogLevel } from 'firebase/firestore';
import { afterAll, beforeAll, describe, it } from 'vitest';

let env: RulesTestEnvironment;

const USUARIOS: Record<string, Record<string, unknown>> = {
  chefe: { perfil: 'fiscal', refPerfil: 'chefe', ativo: true },
  auxiliar: { perfil: 'apoio', refPerfil: 'auxiliar', ativo: true },
  master: { perfil: 'master', refPerfil: 'master', ativo: true },
  inativo: { perfil: 'fiscal', refPerfil: 'chefe', ativo: false },
  semrefperfil: { perfil: 'fiscal', ativo: true },
  gestor: { perfil: 'fiscal', refPerfil: 'gestor', ativo: true },
  dal: { perfil: 'dal', ativo: true },
};

beforeAll(async () => {
  setLogLevel('error');
  env = await initializeTestEnvironment({ projectId: 'demo-rules-pmoc', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const [k, d] of Object.entries(USUARIOS)) await setDoc(doc(db, 'usuarios', `u_${k}`), { nome: k, email: `${k}@teste.com`, setor_id: '1', ...d });
    await setDoc(doc(db, 'ref_pmoc', 'equipment', 'itens', 'E1'), { code: 'E1' });
    await setDoc(doc(db, 'ref_pmoc', 'meta'), { inventoryImport: 3 });
  });
});
afterAll(async () => env?.cleanup());

const como = (k: string) => env.authenticatedContext(`u_${k}`, { email: `${k}@teste.com` }).firestore();

describe('ref_pmoc: quem opera', () => {
  for (const k of ['chefe', 'auxiliar', 'master']) {
    it(`${k} lê, grava e apaga registros e o meta`, async () => {
      await assertSucceeds(getDoc(doc(como(k), 'ref_pmoc', 'equipment', 'itens', 'E1')));
      await assertSucceeds(setDoc(doc(como(k), 'ref_pmoc', 'orders', 'itens', `OS-${k}`), { number: `OS-${k}` }));
      await assertSucceeds(deleteDoc(doc(como(k), 'ref_pmoc', 'orders', 'itens', `OS-${k}`)));
      await assertSucceeds(setDoc(doc(como(k), 'ref_pmoc', 'meta'), { inventoryImport: 3 }));
    });
  }
  it('coleção fora da lista é negada até para o chefe', async () => {
    await assertFails(setDoc(doc(como('chefe'), 'ref_pmoc', 'qualquer', 'itens', 'x'), { a: 1 }));
  });
});

describe('ref_pmoc: quem não opera', () => {
  for (const k of ['inativo', 'semrefperfil', 'gestor', 'dal']) {
    it(`${k} não lê nem grava`, async () => {
      await assertFails(getDoc(doc(como(k), 'ref_pmoc', 'equipment', 'itens', 'E1')));
      await assertFails(getDoc(doc(como(k), 'ref_pmoc', 'meta')));
      await assertFails(setDoc(doc(como(k), 'ref_pmoc', 'orders', 'itens', 'x'), { number: 'x' }));
    });
  }
  it('sem login não lê', async () => {
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'ref_pmoc', 'equipment', 'itens', 'E1')));
  });
});
