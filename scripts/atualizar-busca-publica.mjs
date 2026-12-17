#!/usr/bin/env node
/**
 * Reconstrói a coleção `busca_publica` (leitura liberada a qualquer um,
 * sem login — ver firestore.rules) a partir de `processos` e `contratos`
 * — um resumo de cada um com os campos de transparência pedidos (nunca o
 * documento inteiro: sem CNPJ, contatos, e-mails etc.), pra alimentar a
 * busca pública da tela inicial (PublicHome.tsx).
 *
 * Pensado pra rodar periodicamente via GitHub Actions (ver
 * .github/workflows/atualizar-busca-publica.yml), usando a mesma conta
 * de serviço já usada pro backup e pelos alertas.
 *
 * Variáveis de ambiente esperadas:
 *   GOOGLE_APPLICATION_CREDENTIALS  caminho do JSON da conta de serviço
 *   FIREBASE_PROJECT_ID             id do projeto Firebase/GCP
 *
 * Uso: node scripts/atualizar-busca-publica.mjs
 */
import { readFileSync } from 'fs';
import { pathToFileURL } from 'url';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { ehCotaEsgotada, planejarIndice } from './lib/indice-busca-publica.mjs';

const CREDENCIAIS_PATH = process.env.GOOGLE_APPLICATION_CREDENTIALS;
const PROJECT_ID = process.env.FIREBASE_PROJECT_ID;

function validarConfiguracao() {
  const faltando = ['GOOGLE_APPLICATION_CREDENTIALS', 'FIREBASE_PROJECT_ID'].filter(
    (chave) => !process.env[chave],
  );
  if (faltando.length > 0) {
    throw new Error(`Variáveis de ambiente ausentes: ${faltando.join(', ')}`);
  }
}

/** Aplica até 500 operações de um array por vez (limite de um batch do Firestore). */
async function aplicarEmLotes(db, operacoes) {
  for (let inicio = 0; inicio < operacoes.length; inicio += 450) {
    const lote = db.batch();
    operacoes.slice(inicio, inicio + 450).forEach((op) => op(lote));
    await lote.commit();
  }
}

async function main() {
  validarConfiguracao();

  const credenciais = JSON.parse(readFileSync(CREDENCIAIS_PATH, 'utf-8'));
  initializeApp({ credential: cert(credenciais), projectId: PROJECT_ID });
  const db = getFirestore();

  // Cada documento lido conta na cota diária do Firestore (plano Spark, 50 mil/dia). De
  // `estadas_processo` (que só cresce: uma estada por movimentação) basta a estada em curso de cada
  // processo, gravada com data_fim nula (ver sincronizarEstada em src/context/AppContext.tsx) —
  // antes o script lia a coleção inteira, que já era a maior parte das leituras de cada rodada.
  const [processosSnap, contratosSnap, estadasSnap, atualSnap] = await Promise.all([
    db.collection('processos').get(),
    db.collection('contratos').get(),
    db.collection('estadas_processo').where('data_fim', '==', null).get(),
    db.collection('busca_publica').get(),
  ]);

  const paraLista = (snap) => snap.docs.map((doc) => ({ id: doc.id, dados: doc.data() }));
  const { total, gravar, remover } = planejarIndice({
    processos: paraLista(processosSnap),
    contratos: paraLista(contratosSnap),
    estadasEmCurso: paraLista(estadasSnap),
    atuais: new Map(atualSnap.docs.map((doc) => [doc.id, doc.data()])),
    agora: new Date(),
  });

  const operacoes = [
    ...gravar.map(([id, dados]) => (lote) => lote.set(db.collection('busca_publica').doc(id), dados)),
    ...remover.map((id) => (lote) => lote.delete(db.collection('busca_publica').doc(id))),
  ];
  await aplicarEmLotes(db, operacoes);

  console.log(
    `Índice público atualizado: ${total} registro(s) (${processosSnap.size} processo(s), ${contratosSnap.size} contrato(s)), ` +
      `${gravar.length} gravado(s) por terem mudado, ${remover.length} removido(s) por não existirem mais.`,
  );
}

// Só roda quando chamado direto (node scripts/atualizar-busca-publica.mjs), não quando importado.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((erro) => {
    if (ehCotaEsgotada(erro)) {
      console.error(
        'Falha ao atualizar o índice de busca pública: a cota diária de leituras do Firestore acabou ' +
          '(plano Spark, 50 mil/dia). Ela zera às 08:00 UTC (05:00 em Belém); a busca pública continua ' +
          'mostrando o índice da última atualização até a próxima rodada.',
      );
    }
    console.error('Falha ao atualizar o índice de busca pública:', erro);
    process.exit(1);
  });
}
