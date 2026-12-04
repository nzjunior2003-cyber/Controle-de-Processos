/**
 * Inicialização centralizada do Firebase (App / Auth / Firestore).
 *
 * A configuração vem exclusivamente de variáveis de ambiente `VITE_FIREBASE_*`
 * (arquivo `.env`, veja `.env.example` e o README). Nada de chaves versionadas.
 *
 * Nada é inicializado enquanto a configuração não estiver presente: as funções
 * `get*` devolvem `null` e as `require*` lançam um erro em português com
 * instruções, para que a aplicação mostre uma mensagem clara em vez de quebrar.
 */
import {
  deleteApp,
  getApps,
  initializeApp,
  type FirebaseApp,
  type FirebaseOptions,
} from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  signOut,
  type Auth,
} from 'firebase/auth';
import {
  clearIndexedDbPersistence,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  type Firestore,
} from 'firebase/firestore';

export const firebaseConfig: FirebaseOptions = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId,
);

export const ERRO_FIREBASE_NAO_CONFIGURADO =
  'Firebase não configurado. Defina as variáveis VITE_FIREBASE_* no arquivo .env ' +
  '(consulte o README para o passo a passo no Firebase Console).';

/**
 * Devolve a instância do Firebase App, criando-a sob demanda.
 * `nome` permite instâncias secundárias isoladas (ex.: o Google Sign-In do
 * Drive, que não deve derrubar a sessão de e-mail/senha do usuário).
 */
export function getFirebaseApp(nome?: string): FirebaseApp | null {
  if (!isFirebaseConfigured) return null;
  const existente = getApps().find((app) => app.name === (nome ?? '[DEFAULT]'));
  if (existente) return existente;
  return nome ? initializeApp(firebaseConfig, nome) : initializeApp(firebaseConfig);
}

export function getFirebaseAuth(nome?: string): Auth | null {
  const app = getFirebaseApp(nome);
  return app ? getAuth(app) : null;
}

let dbInstancia: Firestore | null = null;

/**
 * Banco de dados (Firestore). Guarda uma cópia local no navegador (IndexedDB, compartilhada entre
 * abas): ao recarregar a página ou abrir outra aba, o sistema reaproveita o que já baixou e o
 * servidor só envia (e cobra) o que mudou desde então — em vez de reler todas as coleções a cada
 * abertura. Sem suporte do navegador, cai no modo comum (só memória).
 */
export function getDb(): Firestore | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (dbInstancia) return dbInstancia;
  try {
    dbInstancia = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  } catch {
    dbInstancia = getFirestore(app);
  }
  return dbInstancia;
}

/**
 * Apaga a cópia local do banco (usar ao sair da conta, para não deixar dados no navegador).
 * Encerra o Firestore: depois disso a página precisa ser recarregada. Devolve `true` se
 * havia um banco aberto (e a página deve recarregar).
 */
export async function limparCacheLocal(): Promise<boolean> {
  const db = dbInstancia;
  if (!db) return false;
  try {
    await terminate(db);
    await clearIndexedDbPersistence(db);
  } catch (erro) {
    // Outra aba ainda usando o banco impede a limpeza; a cópia fica até a próxima saída.
    console.warn('Não foi possível limpar a cópia local do banco:', erro);
  }
  dbInstancia = null;
  return true;
}

export function requireFirebaseAuth(nome?: string): Auth {
  const auth = getFirebaseAuth(nome);
  if (!auth) throw new Error(ERRO_FIREBASE_NAO_CONFIGURADO);
  return auth;
}

export function requireDb(): Firestore {
  const db = getDb();
  if (!db) throw new Error(ERRO_FIREBASE_NAO_CONFIGURADO);
  return db;
}

/**
 * Cria uma conta no Firebase Authentication usando uma instância secundária
 * e descartável, sem afetar a sessão atual. Útil para o master cadastrar
 * outros usuários pelo módulo de Administração de Usuários.
 *
 * Retorna o UID da conta criada (usado como id do documento em `usuarios`).
 */
export async function criarContaAuthIsolada(email: string, senha: string): Promise<string> {
  if (!isFirebaseConfigured) throw new Error(ERRO_FIREBASE_NAO_CONFIGURADO);
  const nome = `admin-worker-${Date.now()}`;
  const app = initializeApp(firebaseConfig, nome);
  try {
    const auth = getAuth(app);
    const credencial = await createUserWithEmailAndPassword(auth, email, senha);
    await signOut(auth);
    return credencial.user.uid;
  } finally {
    await deleteApp(app).catch(() => undefined);
  }
}

/** Traduz os códigos de erro do Firebase Auth para mensagens em português. */
export function mensagemErroAuth(erro: unknown): string {
  const codigo =
    typeof erro === 'object' && erro !== null && 'code' in erro
      ? String((erro as { code: unknown }).code)
      : '';

  switch (codigo) {
    case 'auth/invalid-email':
      return 'E-mail inválido.';
    case 'auth/user-disabled':
      return 'Este usuário foi desativado.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'E-mail ou senha incorretos.';
    case 'auth/too-many-requests':
      return 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.';
    case 'auth/email-already-in-use':
      return 'Já existe uma conta com este e-mail.';
    case 'auth/weak-password':
      return 'A senha é muito fraca. Use pelo menos 8 caracteres, com letras e números.';
    case 'auth/network-request-failed':
      return 'Falha de rede ao contatar o Firebase. Verifique sua conexão.';
    case 'auth/operation-not-allowed':
      return 'O provedor de E-mail/Senha não está habilitado no Firebase Console.';
    case 'auth/configuration-not-found':
      return 'Projeto Firebase sem Authentication configurado. Veja o README.';
    default:
      return erro instanceof Error && erro.message
        ? erro.message
        : 'Não foi possível concluir a operação. Tente novamente.';
  }
}
