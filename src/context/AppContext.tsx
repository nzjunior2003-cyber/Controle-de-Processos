import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { atribuirProcessosAsLinhas, chavesPae, contarLinhasPorPrincipal, idProcessoDaLinha, principalDoProcesso, observacaoComPaesVinculados, ordensFaltantes } from '../lib/ordemProcesso';
import { diagnosticarProcessos } from '../lib/diagnosticoProcessos';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  criarContaAuthIsolada,
  getDb,
  getFirebaseAuth,
  isFirebaseConfigured,
  limparCacheLocal,
  mensagemErroAuth,
  requireDb,
  requireFirebaseAuth,
} from '../lib/firebase';
import {
  mapSheetArrayToPca,
  mapSheetRowToPca,
  mapSheetRowToProcesso,
  type LinhaPlanilha,
  type ProcessoDaPlanilha,
} from '../lib/csv';
import { localizacaoEfetiva, type EstadaProcesso } from '../lib/fluxoProcesso';
import { avisarPedidoDeAcesso } from '../lib/emailService';
import {
  ABA_GESTAO_CONTRATOS,
  linhaTemOrdemValida,
  mapLinhaContratoDaPlanilha,
  type ContratoDaPlanilha,
} from '../lib/planilhaContratos';
import {
  abaterItens,
  abaterSaldo,
  aplicarAditivoFinanceiro,
  aditivoDuplicado,
  aplicarAditivoQuantidade,
  contratoComNumeroDuplicado,
  criarProcedimentoDeIrp,
  descreverVinculos,
  execucaoDuplicada,
  devolverItens,
  devolverSaldo,
  registrarTrocaFiscal,
  validarLimiteFiscal,
  vinculosDoContrato,
  type Aditivo,
  type ExecucaoContrato,
  type Ocorrencia,
} from '../lib/contratos';
import { destinatariosEventoProcesso, montarNotificacao } from '../lib/notificacoesProcesso';
import { normalizarRito } from '../lib/ritosProcessuais';
import {
  resumirAuditoria,
  type AcaoAuditoria,
} from '../lib/auditoria';
import { ERRO_MATRICULA_NAO_ENCONTRADA } from '../lib/militares';
import { MENSAGEM_FONTE_PRD, MENSAGEM_PRD_INVALIDO, chavePrd, exercicioDoPrd, normalizarPrd, prdDuplicado, prdEmUso } from '../lib/prds';
import {
  Processo,
  Setor,
  Usuario,
  MovimentacaoProcesso,
  PCA,
  Alerta,
  Parecer,
  Contrato,
  ProcedimentoLicitatorio,
  ProcessoSancionatorio,
  PortariaFiscal,
  IRP,
  DotacaoOrcamentaria,
  Empenho,
  PrdRegistro,
  CampoOrcamentario,
  AditivoArp,
  Apostilamento,
  ItemCatalogoOrcamentario,
  ClassificacaoOrcamentaria,
  PaeAcessorio,
  PagamentoContrato,
  Notificacao,
  PushSubscriptionRegistro,
  TipoEventoProcesso,
} from '../types';
import { idItemCatalogo, normalizarCodigoOrcamentario, trocarCodigoNaFicha, trocarCodigoNasClassificacoes } from '../lib/orcamento';
import { resolverAndamento } from '../lib/andamentoProcesso';
import { avaliarTrava, TravaSincronizacaoError } from '../lib/travaSincronizacao';
import { idAjusteRito, type AjusteRito } from '../lib/ajustesRito';
import type { ConfigPrazos } from '../lib/prazosFluxo';
import {
  destinatariosFinanceiro,
  destinatariosFiscais,
  execucaoEhCobranca,
  montarNotificacaoAndamentoPagamento,
  montarNotificacaoNfAguardando,
  mudouAndamentoPagamento,
} from '../lib/notificacoesPagamento';
import { getAccessToken } from '../lib/googleAuth';
import { lerAbaArquivados, paesSoArquivados, processosParaArquivar } from '../lib/arquivados';
import { sincronizarProcessoNaPlanilha } from '../lib/sheetsService';
import { montarItensRastreio, type EscopoPae } from '../lib/paesAcessorios';
import { ID_PLANILHA_PROCESSOS } from '../lib/csv';
import { OPCOES_UNIDADE_DEMANDANTE, processoParaDadosPlanilha } from '../lib/planilhaProcessos';
import { acharSetor, idSetorPersonalizado, idUnidadeDemandante, normalizarChave, parseSetor } from '../lib/cadastroLivre';
import { execucoesArquivadas, valorASerAbatido, valorJaAbatido } from '../lib/financeiro';

const URL_PLANILHA_PCA =
  'https://docs.google.com/spreadsheets/d/1-XrRG5oLqrcMPLNHePm3KS4671vCp1r0/gviz/tq?tqx=out:csv&sheet=GERAL%20PCA';

interface AppContextData {
  setores: Setor[];
  /** Resolve o texto digitado para um setor: usa o que já existe ou cadastra um novo (só Master). Devolve o id. */
  addSetorPersonalizado: (texto: string) => Promise<string>;
  /** Devolve a grafia oficial da unidade demandante e, se for nova, a registra para todos. */
  addUnidadeDemandante: (nome: string) => Promise<string>;
  usuarios: Usuario[];
  processos: Processo[];
  pcas: PCA[];
  /** Só as estadas EM CURSO (data_fim nula). O histórico de um processo vem de `useHistoricoEstadas`. */
  estadasProcesso: EstadaProcesso[];
  alertas: Alerta[];
  pareceres: Parecer[];
  contratos: Contrato[];
  execucoes: ExecucaoContrato[];
  ocorrencias: Ocorrencia[];
  aditivos: Aditivo[];
  procedimentos: ProcedimentoLicitatorio[];
  sancionatorios: ProcessoSancionatorio[];
  portarias: PortariaFiscal[];
  irps: IRP[];
  pagamentos: PagamentoContrato[];
  dotacoes: DotacaoOrcamentaria[];
  empenhos: Empenho[];
  prds: PrdRegistro[];
  catalogoOrcamentario: ItemCatalogoOrcamentario[];
  ajustesRito: AjusteRito[];
  /** Prazos do fluxo de compras editados por DAL/Master (undefined = valem os padrões do código). */
  configPrazos: ConfigPrazos | undefined;
  aditivosArp: AditivoArp[];
  /** Registra um aditivo de ata (ARP/adesão/partícipe); se ele prorroga o prazo, atualiza a vigência da ata. */
  addAditivoArp: (dados: Omit<AditivoArp, 'id' | 'criado_em' | 'vigenciaAnterior'>) => Promise<void>;
  /** Guarda o PDF do termo aditivo (já enviado ao Drive) num aditivo de ARP que ainda não o tinha. */
  anexarTermoAditivoArp: (id: string, arquivo: { linkTermo: string; arquivoTermoNome: string }) => Promise<void>;
  /** Guarda o PDF do termo num aditivo de contrato (master, contratos ou gestão). */
  anexarTermoAditivo: (id: string, arquivo: { linkTermo: string; arquivoTermoNome: string }) => Promise<void>;
  apostilamentos: Apostilamento[];
  /** Registra um apostilamento e aplica ao contrato a fonte/dotação novas (quando for o caso). */
  addApostilamento: (dados: Omit<Apostilamento, 'id' | 'criado_em' | 'fonteAnterior' | 'dotacoesAnteriores'>) => Promise<void>;
  /** Master: grava os itens incluídos/excluídos de um rito (sobre a lista oficial da planilha). */
  salvarAjusteRito: (rito: string, adicionar: string[], remover: string[]) => Promise<void>;
  salvarConfigPrazos: (config: ConfigPrazos) => Promise<void>;
  /** Só as últimas 50 do usuário logado (ver `useNotificacoesDoUsuario`). */
  notificacoes: Notificacao[];
  pushSubscriptions: PushSubscriptionRegistro[];
  usuarioAtual: Usuario | null;
  isAuthenticated: boolean;
  /** true enquanto o estado de autenticação ainda não foi resolvido. */
  carregandoAuth: boolean;
  /** false quando faltam as variáveis VITE_FIREBASE_* no .env. */
  firebaseConfigurado: boolean;
  login: (email: string, senha?: string) => Promise<void>;
  logout: () => Promise<void>;
  solicitarAcesso: (dados: {
    nome: string;
    email: string;
    senha: string;
    cargo?: string;
    mf?: string;
    nomeGuerra?: string;
    ubm?: string;
  }) => Promise<void>;
  enviarResetSenha: (email: string) => Promise<void>;
  addProcesso: (
    processo: Omit<
      Processo,
      'id' | 'criado_em' | 'atualizado_em' | 'status' | 'possui_alerta' | 'data_abertura'
    >,
  ) => Promise<string>;
  deleteProcesso: (id: string) => Promise<void>;
  /** Só master: exclui vários processos de uma vez (com o histórico de estadas e movimentações deles). Devolve quantos processos foram excluídos. */
  excluirProcessosEmLote: (ids: string[]) => Promise<number>;
  updateProcessoStatus: (
    id: string,
    status: Processo['status'],
    fase_id?: string,
  ) => Promise<void>;
  updateProcesso: (id: string, dados: Partial<Processo>) => Promise<void>;
  addMovimentacao: (
    movimentacao: Omit<MovimentacaoProcesso, 'id' | 'data_movimentacao'>,
  ) => Promise<void>;
  syncPcasFromPublicUrl: (url: string) => Promise<void>;
  syncProcessosDaPlanilha: (
    url: string,
    opcoes?: { ignorarTrava?: boolean },
  ) => Promise<{ criados: number; atualizados: number; ignorados: number; semLinha: number }>;
  /** Motivo pelo qual a última sincronização foi parada pela trava de segurança (nada foi gravado); null se não houve. */
  travaSincronizacao: string | null;
  /** Processos do sistema sem linha na planilha na última sincronização; null enquanto não sincronizou nesta sessão. */
  processosSemLinha: number | null;
  syncContratosDaPlanilha: (
    url: string,
  ) => Promise<{ criados: number; atualizados: number; ignorados: number }>;
  updateUsuario: (id: string, dados: Partial<Usuario>) => Promise<void>;
  addUsuario: (dados: Omit<Usuario, 'id'> & { senha?: string }) => Promise<void>;
  deleteUsuario: (id: string) => Promise<void>;
  addContrato: (dados: Omit<Contrato, 'id'>) => Promise<string>;
  updateContrato: (id: string, dados: Partial<Contrato>) => Promise<void>;
  /** Grava os PAEs acessórios de um processo/contrato e publica a lista na planilha para o robô rastrear (`publicado` = false se a planilha não respondeu; o PAE fica salvo mesmo assim). */
  salvarPaesAcessorios: (escopo: EscopoPae, id: string, lista: PaeAcessorio[]) => Promise<{ publicado: boolean }>;
  deleteContrato: (id: string) => Promise<void>;
  addExecucao: (
    dados: Omit<ExecucaoContrato, 'id'>,
  ) => Promise<{ saldoAtualFinanceiro: number; saldoAtualQuantitativo?: number }>;
  deleteExecucao: (id: string, contratoId: string) => Promise<void>;
  addOcorrencia: (dados: Omit<Ocorrencia, 'id'>) => Promise<void>;
  addAditivo: (dados: Omit<Aditivo, 'id'>) => Promise<Partial<Contrato>>;
  addProcedimento: (dados: Omit<ProcedimentoLicitatorio, 'id'>) => Promise<void>;
  updateProcedimento: (id: string, dados: Partial<ProcedimentoLicitatorio>) => Promise<void>;
  addSancionatorio: (dados: Omit<ProcessoSancionatorio, 'id'>) => Promise<void>;
  updateSancionatorio: (id: string, dados: Partial<ProcessoSancionatorio>) => Promise<void>;
  addPortaria: (dados: Omit<PortariaFiscal, 'id'>) => Promise<void>;
  updatePortaria: (id: string, dados: Partial<PortariaFiscal>) => Promise<void>;
  addIrp: (dados: Omit<IRP, 'id' | 'criado_em' | 'atualizado_em'>) => Promise<string>;
  updateIrp: (id: string, dados: Partial<IRP>) => Promise<void>;
  deleteIrp: (id: string) => Promise<void>;
  addPca: (dados: Omit<PCA, 'id' | 'criado_em' | 'atualizado_em'>) => Promise<string>;
  updatePca: (id: string, dados: Partial<PCA>) => Promise<void>;
  deletePca: (id: string) => Promise<void>;
  addPagamento: (dados: Omit<PagamentoContrato, 'id' | 'criado_em' | 'atualizado_em'>) => Promise<string>;
  updatePagamento: (id: string, dados: Partial<PagamentoContrato>) => Promise<void>;
  deletePagamento: (id: string) => Promise<void>;
  descontarPagamentosLancados: (ids: string[]) => Promise<void>;
  addDotacao: (dados: Omit<DotacaoOrcamentaria, 'id' | 'criado_em' | 'atualizado_em'>) => Promise<string>;
  updateDotacao: (id: string, dados: Partial<DotacaoOrcamentaria>) => Promise<void>;
  deleteDotacao: (id: string) => Promise<void>;
  /** Cadastra (ou atualiza) a descrição de um código orçamentário no catálogo. */
  salvarItemCatalogo: (campo: CampoOrcamentario, codigo: string, descricao: string) => Promise<void>;
  /** Só master: troca um código do catálogo e nas dotações de todos os processos que o usam (mantém a descrição). */
  renomearCodigoCatalogo: (campo: CampoOrcamentario, codigoAntigo: string, codigoNovo: string) => Promise<number>;
  /** Só master: apaga um código do catálogo (cadastrado por engano). Os registros que já usam o texto do código não são alterados. */
  excluirCodigoCatalogo: (campo: CampoOrcamentario, codigo: string) => Promise<void>;
  /** Registra um PRD (Apoio, Financeiro ou Master). Recusa PRD já cadastrado (aqui e nas Rules). */
  addPrd: (dados: { numero: string; fonte: string; valor: number; estimativo: boolean; validade?: string; paeOrigem?: string; processoId?: string; contratoId?: string }) => Promise<string>;
  deletePrd: (id: string) => Promise<void>;
  updatePrd: (id: string, dados: Partial<Pick<PrdRegistro, 'valor' | 'estimativo' | 'validade' | 'paeOrigem' | 'processoId' | 'contratoId'>>) => Promise<void>;
  addEmpenho: (dados: Omit<Empenho, 'id' | 'criado_em' | 'atualizado_em'>) => Promise<string>;
  updateEmpenho: (id: string, dados: Partial<Empenho>) => Promise<void>;
  deleteEmpenho: (id: string) => Promise<void>;
  marcarNotificacaoLida: (id: string) => Promise<void>;
  excluirNotificacao: (id: string) => Promise<void>;
  marcarTodasNotificacoesLidas: () => Promise<void>;
  limparNotificacoes: () => Promise<void>;
  registrarPushSubscription: (dados: Omit<PushSubscriptionRegistro, 'id' | 'criado_em'>) => Promise<void>;
  removerPushSubscription: (endpoint: string) => Promise<void>;
}

/**
 * Setores são configuração estática do fluxo do CBMPA (não são dados de
 * usuário), por isso continuam no código.
 */
const SETORES: Setor[] = [
  { id: '1', nome: 'Demandante', sigla: 'DEM', ordem_fluxo: 1 },
  { id: '2', nome: 'Diretoria de Finanças / FEBOM', sigla: 'DF/FEBOM', ordem_fluxo: 2 },
  { id: '3', nome: 'Gabinete do Cmt Geral', sigla: 'GCG', ordem_fluxo: 3 },
  { id: '4', nome: 'Secretaria de Planejamento e Admnistração', sigla: 'SEPLAD', ordem_fluxo: 4 },
  {
    id: '5',
    nome: 'Grupo de Trabalho de Acompanhamento Financeiro',
    sigla: 'GTAF',
    ordem_fluxo: 5,
  },
  { id: '6', nome: 'Consultoria Jurídica', sigla: 'CONJUR', ordem_fluxo: 6 },
  { id: '7', nome: 'Delegacia de Controle Administrativo', sigla: 'DCA', ordem_fluxo: 7 },
];

const AppContext = createContext<AppContextData>({} as AppContextData);

/** Filtro de igualdade aplicado no servidor (só os documentos que batem são lidos e contam na cota). */
interface FiltroIgualdade {
  campo: string;
  valor: string | null;
}

/** Só a estada em curso de cada processo. Constante: a assinatura não é refeita a cada render. */
const SO_ESTADAS_EM_CURSO: FiltroIgualdade = { campo: 'data_fim', valor: null };

/** Assina uma coleção do Firestore em tempo real (somente quando autenticado). */
function useColecaoCarregada<T extends { id: string }>(
  nome: string,
  ativo: boolean,
  filtro?: FiltroIgualdade,
): { dados: T[]; carregado: boolean } {
  const [dados, setDados] = useState<T[]>([]);
  const [carregado, setCarregado] = useState(false);

  useEffect(() => {
    const db = getDb();
    if (!ativo || !db) {
      setDados([]);
      setCarregado(false);
      return;
    }

    let primeiraEntrega = true;
    const cancelar = onSnapshot(
      filtro ? query(collection(db, nome), where(filtro.campo, '==', filtro.valor)) : collection(db, nome),
      // Sem isto, quando o cache já está em dia, o Firestore não avisa que o servidor confirmou os
      // dados e `carregado` ficaria falso (não gera leituras a mais).
      { includeMetadataChanges: true },
      (snapshot) => {
        // Avisos só de metadados não mudam os dados: evita redesenhar as telas à toa.
        if (primeiraEntrega || snapshot.docChanges().length > 0) {
          setDados(
            snapshot.docs.map((documento) => ({
              ...(documento.data() as object),
              id: documento.id,
            })) as T[],
          );
        }
        primeiraEntrega = false;
        // Só vale como "carregado" depois que o servidor respondeu (a primeira entrega pode vir do cache, incompleta).
        if (!snapshot.metadata.fromCache) setCarregado(true);
      },
      (erro) => {
        console.error(`Erro ao carregar a coleção "${nome}":`, erro);
      },
    );

    return () => cancelar();
  }, [nome, ativo, filtro]);

  return { dados, carregado };
}

function useColecao<T extends { id: string }>(nome: string, ativo: boolean): T[] {
  return useColecaoCarregada<T>(nome, ativo).dados;
}

/**
 * Assina só as notificações do usuário logado (últimas 50), em vez de
 * trazer a coleção `notificacoes` inteira como o `useColecao` genérico
 * faria — evita que o cliente de um usuário receba notificações de outro
 * pela rede.
 */
function useNotificacoesDoUsuario(usuarioId: string | undefined, ativo: boolean): Notificacao[] {
  const [dados, setDados] = useState<Notificacao[]>([]);

  useEffect(() => {
    const db = getDb();
    if (!ativo || !db || !usuarioId) {
      setDados([]);
      return;
    }

    // Só filtro por igualdade (sem orderBy no servidor): filtro + ordenação
    // em campos diferentes exigiria um índice composto no Firestore, e sem
    // ele a consulta falha silenciosamente. Ordena e limita no cliente.
    const consulta = query(collection(db, 'notificacoes'), where('destinatarioId', '==', usuarioId));

    const cancelar = onSnapshot(
      consulta,
      (snapshot) => {
        const todas = snapshot.docs.map((documento) => ({
          ...(documento.data() as object),
          id: documento.id,
        })) as Notificacao[];
        setDados(todas.sort((a, b) => b.criado_em.localeCompare(a.criado_em)).slice(0, 50));
      },
      (erro) => {
        console.error('Erro ao carregar notificações:', erro);
      },
    );

    return () => cancelar();
  }, [usuarioId, ativo]);

  return dados;
}

/**
 * Indica se algum dos campos novos difere do que já está gravado no
 * documento. Usado pelas sincronizações com planilha pra só gravar o que
 * mudou de verdade — rodando automaticamente a cada poucos minutos, gravar
 * todas as linhas sempre estouraria a cota de escritas do Firestore e
 * dispararia releitura em todos os navegadores abertos.
 */
function algumCampoMudou(existente: object, novos: Record<string, unknown>): boolean {
  const atual = existente as Record<string, unknown>;
  return Object.entries(novos).some(([chave, valor]) => JSON.stringify(atual[chave]) !== JSON.stringify(valor));
}

/** Normaliza uma MF pra usar como id de documento em `matriculas/{mf}` (sem espaço/caixa divergente virando "matrículas diferentes"). */
function normalizarMf(mf: string): string {
  return mf.trim().toLowerCase().replace(/\s+/g, '');
}

/**
 * MF -> e-mail para o login. Pede ao servidor (que consulta o banco com
 * credencial própria, com limite de tentativas). Se o servidor ainda não estiver
 * configurado para isso (503/rede), cai na leitura direta antiga — assim o login
 * não quebra durante a transição; quando as Rules fecharem, só o servidor vale.
 */
async function resolverEmailDaMatricula(db: ReturnType<typeof requireDb>, mf: string): Promise<string> {
  try {
    const resp = await fetch('/api/login/matricula', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ matricula: mf }),
    });
    if (resp.ok) return ((await resp.json()) as { email: string }).email;
    if (resp.status === 404) throw new Error(ERRO_MATRICULA_NAO_ENCONTRADA);
    if (resp.status === 429) throw new Error('Muitas tentativas. Aguarde alguns minutos e tente de novo.');
  } catch (erro) {
    if (erro instanceof Error && (erro.message === ERRO_MATRICULA_NAO_ENCONTRADA || erro.message.startsWith('Muitas'))) throw erro;
  }
  const snap = await getDoc(doc(db, 'matriculas', normalizarMf(mf)));
  if (!snap.exists()) throw new Error(ERRO_MATRICULA_NAO_ENCONTRADA);
  return (snap.data() as { email: string }).email;
}

export const AppProvider = ({ children }: { children: ReactNode }) => {
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [perfil, setPerfil] = useState<Usuario | null>(null);
  const [carregandoAuth, setCarregandoAuth] = useState(isFirebaseConfigured);

  // --- Autenticação -------------------------------------------------------
  useEffect(() => {
    const auth = getFirebaseAuth();
    if (!auth) {
      setCarregandoAuth(false);
      return;
    }

    return onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      if (!user) {
        setPerfil(null);
        setCarregandoAuth(false);
      }
    });
  }, []);

  // Documento de perfil (coleção `usuarios`, id = UID do Firebase Auth).
  useEffect(() => {
    const db = getDb();
    if (!authUser || !db) {
      setPerfil(null);
      return;
    }

    setCarregandoAuth(true);
    const cancelar = onSnapshot(
      doc(db, 'usuarios', authUser.uid),
      (snapshot) => {
        setPerfil(
          snapshot.exists()
            ? ({ ...(snapshot.data() as object), id: snapshot.id } as Usuario)
            : null,
        );
        setCarregandoAuth(false);
      },
      (erro) => {
        console.error('Erro ao carregar o perfil do usuário:', erro);
        setPerfil(null);
        setCarregandoAuth(false);
      },
    );

    return () => cancelar();
  }, [authUser]);

  const usuarioAtual = perfil && perfil.ativo ? perfil : null;
  const isAuthenticated = !!usuarioAtual;

  // --- Coleções -----------------------------------------------------------
  const usuarios = useColecao<Usuario>('usuarios', isAuthenticated);
  const { dados: processosBrutos, carregado: processosCarregados } = useColecaoCarregada<Processo>('processos', isAuthenticated);
  // Processos do sistema sem linha na planilha na última sincronização (null = ainda não sincronizou nesta sessão).
  const [processosSemLinha, setProcessosSemLinha] = useState<number | null>(null);
  const [travaSincronizacao, setTravaSincronizacao] = useState<string | null>(null);
  // Todo o sistema enxerga o rito pelo nome canônico (ritos unificados — ver
  // src/lib/ritosProcessuais.ts), mesmo que o documento ainda guarde um nome
  // antigo ou a grafia da planilha; o documento é regravado com o nome
  // canônico na próxima edição/sincronização.
  const processos = useMemo(
    () =>
      processosBrutos.filter((p) => !p.excluido).map((p) =>
        p.rito_processual ? { ...p, rito_processual: normalizarRito(p.rito_processual) } : p,
      ),
    [processosBrutos],
  );
  const { dados: estadasProcesso, carregado: estadasCarregadas } = useColecaoCarregada<EstadaProcesso>(
    'estadas_processo',
    isAuthenticated,
    SO_ESTADAS_EM_CURSO,
  );
  const { dados: pcas, carregado: pcasCarregados } = useColecaoCarregada<PCA>('pcas', isAuthenticated);
  const alertas = useColecao<Alerta>('alertas', isAuthenticated);
  const pareceres = useColecao<Parecer>('pareceres', isAuthenticated);
  const contratos = useColecao<Contrato>('contratos', isAuthenticated);
  const execucoes = useColecao<ExecucaoContrato>('execucoes', isAuthenticated);
  const ocorrencias = useColecao<Ocorrencia>('ocorrencias', isAuthenticated);
  const aditivos = useColecao<Aditivo>('aditivos', isAuthenticated);
  const procedimentos = useColecao<ProcedimentoLicitatorio>('procedimentos', isAuthenticated);
  const sancionatorios = useColecao<ProcessoSancionatorio>('sancionatorios', isAuthenticated);
  const portarias = useColecao<PortariaFiscal>('portarias', isAuthenticated);
  const irps = useColecao<IRP>('irps', isAuthenticated);
  const pagamentos = useColecao<PagamentoContrato>('pagamentos', isAuthenticated);
  const dotacoes = useColecao<DotacaoOrcamentaria>('dotacoes', isAuthenticated);
  const empenhos = useColecao<Empenho>('empenhos', isAuthenticated);
  const prds = useColecao<PrdRegistro>('prds', isAuthenticated);
  const setoresPersonalizados = useColecao<{ id: string; sigla: string; nome: string }>('setores_personalizados', isAuthenticated);
  // Os 7 setores fixos do sistema + os que o Master cadastrou ao criar/editar usuários.
  const setores = useMemo<Setor[]>(
    () => [
      ...SETORES,
      ...[...setoresPersonalizados]
        .sort((a, b) => a.sigla.localeCompare(b.sigla, 'pt-BR'))
        .map((s, i) => ({ id: s.id, nome: s.nome, sigla: s.sigla, ordem_fluxo: 100 + i })),
    ],
    [setoresPersonalizados],
  );
  const catalogoOrcamentario = useColecao<ItemCatalogoOrcamentario>('catalogo_orcamentario', isAuthenticated);
  const ajustesRito = useColecao<AjusteRito>('ajustes_rito', isAuthenticated);
  const configFluxo = useColecao<ConfigPrazos & { id: string }>('config_fluxo', isAuthenticated);
  const configPrazos = useMemo(() => configFluxo.find((c) => c.id === 'prazos'), [configFluxo]);
  const aditivosArp = useColecao<AditivoArp>('aditivos_arp', isAuthenticated);
  const apostilamentos = useColecao<Apostilamento>('apostilamentos', isAuthenticated);
  const notificacoes = useNotificacoesDoUsuario(usuarioAtual?.id, isAuthenticated);
  const pushSubscriptions = useColecao<PushSubscriptionRegistro>('push_subscriptions', isAuthenticated);
  // `movimentacoes` (só gravada, nenhuma tela lê) e `logs_acesso`/`logs_auditoria` (só a tela de
  // Auditoria, e só o master) deixaram de ser baixadas por inteiro a cada abertura do sistema:
  // cada documento lido conta na cota diária do Firestore. Os logs agora são assinados pela
  // própria tela de Auditoria (ver hooks/useColecaoSob.ts).

  // --- Autenticação: ações ------------------------------------------------
  /**
   * Grava um log de acesso (coleção `logs_acesso`), sucesso ou falha. Nunca
   * lança: uma falha ao registrar o log não pode travar o login.
   */
  const registrarLogAcesso = useCallback(
    async (userId: string | null, email: string, sucesso: boolean) => {
      try {
        const db = getDb();
        if (!db) return;
        await addDoc(collection(db, 'logs_acesso'), {
          userId,
          email,
          sucesso,
          dataHora: serverTimestamp(),
          userAgent: navigator.userAgent,
        });
      } catch (erro) {
        console.error('Erro ao registrar log de acesso:', erro);
      }
    },
    [],
  );

  const login = useCallback(
    async (email: string, senha?: string) => {
      let userIdParaLog: string | null = null;
      let emailParaEntrar = email;
      try {
        const auth = requireFirebaseAuth();
        const db = requireDb();

        // Quem digitou algo sem "@" está tentando entrar pela MF, não pelo
        // e-mail — resolve pra o e-mail real via a coleção pública
        // `matriculas` (MF -> e-mail), gravada no primeiro acesso por
        // matrícula (ver solicitarAcesso).
        if (email && !email.includes('@')) {
          emailParaEntrar = await resolverEmailDaMatricula(db, email);
        }

        const credencial = await signInWithEmailAndPassword(auth, emailParaEntrar, senha ?? '');
        userIdParaLog = credencial.user.uid;
        const perfilSnap = await getDoc(doc(db, 'usuarios', credencial.user.uid));

        if (!perfilSnap.exists()) {
          await signOut(auth);
          throw new Error(
            'Perfil de usuário não encontrado no sistema. Solicite acesso ao administrador.',
          );
        }

        const perfilCarregado = {
          ...(perfilSnap.data() as object),
          id: perfilSnap.id,
        } as Usuario;

        if (!perfilCarregado.ativo) {
          await signOut(auth);
          throw new Error('Seu usuário ainda não foi aprovado por um administrador.');
        }

        setPerfil(perfilCarregado);
        await registrarLogAcesso(userIdParaLog, email, true);
      } catch (erro) {
        await registrarLogAcesso(userIdParaLog, email, false);
        throw new Error(mensagemErroAuth(erro));
      }
    },
    [registrarLogAcesso],
  );

  const logout = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (auth) await signOut(auth);
    setPerfil(null);
    setAuthUser(null);
    // Não deixa dados do sistema guardados no navegador depois da saída; recarrega para voltar ao início.
    if (await limparCacheLocal()) window.location.reload();
  }, []);

  const solicitarAcesso = useCallback(
    async ({
      nome,
      email,
      senha,
      cargo,
      mf,
      nomeGuerra,
      ubm,
    }: {
      nome: string;
      email: string;
      senha: string;
      cargo?: string;
      mf?: string;
      nomeGuerra?: string;
      ubm?: string;
    }) => {
      try {
        const auth = requireFirebaseAuth();
        const db = requireDb();
        const credencial = await createUserWithEmailAndPassword(auth, email, senha);

        // O perfil nasce inativo: um master precisa aprovar em /sistema/usuarios.
        await setDoc(doc(db, 'usuarios', credencial.user.uid), {
          nome,
          email,
          cargo: cargo ?? '',
          perfil: 'fiscal',
          setor_id: '1',
          ativo: false,
          ...(mf ? { mf } : {}),
          ...(nomeGuerra ? { nomeGuerra } : {}),
          ...(ubm ? { ubm } : {}),
        });

        // Reivindica a MF (índice público mínimo MF -> e-mail, "primeiro a
        // registrar" e imutável depois — ver firestore.rules) pra permitir
        // login por matrícula depois. Não bloqueia o cadastro se falhar
        // (ex.: essa MF já foi reivindicada por outra conta antes).
        if (mf) {
          try {
            await setDoc(doc(db, 'matriculas', normalizarMf(mf)), { email });
          } catch (erroMatricula) {
            console.error('Erro ao reivindicar a matrícula:', erroMatricula);
          }
        }

        // Avisa os masters por e-mail. O servidor monta a mensagem a partir do
        // cadastro recém-criado (nada de HTML vindo daqui) e aceita a conta
        // ainda inativa só para esta rota. Best effort: nunca bloqueia o cadastro.
        try {
          await avisarPedidoDeAcesso();
        } catch (erroNotificacao) {
          console.error('Erro ao notificar masters sobre solicitação de acesso:', erroNotificacao);
        }

        await signOut(auth);
      } catch (erro) {
        throw new Error(mensagemErroAuth(erro));
      }
    },
    [],
  );

  const enviarResetSenha = useCallback(async (email: string) => {
    try {
      const auth = requireFirebaseAuth();
      await sendPasswordResetEmail(auth, email);
    } catch (erro) {
      throw new Error(mensagemErroAuth(erro));
    }
  }, []);

  // --- PCA ----------------------------------------------------------------
  const gravarPcas = useCallback(async (novos: PCA[]) => {
    const db = getDb();
    if (!db || novos.length === 0) return;

    // Firestore aceita no máximo 500 operações por lote.
    for (let inicio = 0; inicio < novos.length; inicio += 400) {
      const lote = writeBatch(db);
      novos.slice(inicio, inicio + 400).forEach((pca) => {
        const campos: Record<string, unknown> = { ...pca };
        lote.set(doc(db, 'pcas', pca.id), campos);
      });
      await lote.commit();
    }
  }, []);

  /**
   * Importa o PCA da planilha pública do CBMPA e persiste em `pcas`.
   * Só roda quando o servidor confirmou que a coleção está vazia. Sem esperar essa
   * confirmação, rodaria a cada abertura do sistema e poderia sobrescrever o PCA.
   */
  useEffect(() => {
    if (!isAuthenticated || !pcasCarregados || pcas.length > 0) return;

    let cancelado = false;

    const importarPcas = async () => {
      try {
        const resposta = await fetch(URL_PLANILHA_PCA);
        if (!resposta.ok) return;

        const csv = await resposta.text();
        const Papa = (await import('papaparse')).default;

        Papa.parse<LinhaPlanilha>(csv, {
          header: true,
          skipEmptyLines: true,
          complete: (resultado) => {
            if (cancelado) return;
            const novos = resultado.data
              .map((linha, indice) => mapSheetRowToPca(linha, indice))
              .filter((pca) => !!pca.codigo_pca);
            if (novos.length > 0) {
              gravarPcas(novos).catch((erro) =>
                console.error('Erro ao gravar o PCA no Firestore:', erro),
              );
            }
          },
        });
      } catch (erro) {
        console.error('Erro ao carregar PCAs automaticamente', erro);
      }
    };

    importarPcas();
    return () => {
      cancelado = true;
    };
  }, [isAuthenticated, pcasCarregados, pcas.length, gravarPcas]);

  const syncPcasFromPublicUrl = useCallback(
    async (url: string) => {
      try {
        const correspondencia = url.match(/\/d\/([a-zA-Z0-9-_]+)/);
        if (!correspondencia) {
          throw new Error('URL inválida. Não foi possível encontrar o ID da planilha.');
        }

        const fetchUrl = `https://docs.google.com/spreadsheets/d/${correspondencia[1]}/gviz/tq?tqx=out:csv`;
        const resposta = await fetch(fetchUrl);
        if (!resposta.ok) {
          throw new Error(
            "Não foi possível acessar a planilha. Verifique se ela está pública ('Qualquer pessoa com o link').",
          );
        }

        const csv = await resposta.text();
        const Papa = (await import('papaparse')).default;

        const resultado = Papa.parse<string[]>(csv, {
          header: false,
          skipEmptyLines: true,
        });

        const linhas = resultado.data;
        if (linhas.length <= 1) {
          alert('A planilha parece estar vazia ou a estrutura não foi reconhecida.');
          return;
        }

        const novos = linhas
          .slice(1)
          .map((colunas, indice) => mapSheetArrayToPca(colunas, indice));

        await gravarPcas(novos);
        alert(`Sincronizado ${novos.length} itens do PCA!`);
      } catch (erro) {
        console.error('Sync error: ', erro);
        alert(
          'Erro ao sincronizar planilha: ' +
            (erro instanceof Error ? erro.message : String(erro)),
        );
      }
    },
    [gravarPcas],
  );

  /**
   * Dispara as notificações (central interna + push best-effort) de um
   * evento-chave de processo. Sem Cloud Functions neste projeto: é sempre
   * o cliente que fez a escrita que monta e envia — por isso nunca lança
   * (erro só logado, pra não quebrar a ação principal que originou o
   * evento).
   */
  const dispararNotificacoesProcesso = useCallback(
    async (
      tipo: TipoEventoProcesso,
      processo: Pick<Processo, 'id' | 'numero_processo' | 'objeto' | 'localizacao_atual' | 'unidade_demandante'>,
    ) => {
      try {
        const db = requireDb();
        const destinatarios = destinatariosEventoProcesso(tipo, processo, usuarios);
        if (destinatarios.length === 0) return;

        const lote = writeBatch(db);
        destinatarios.forEach((destinatario) => {
          const ref = doc(collection(db, 'notificacoes'));
          lote.set(ref, montarNotificacao(tipo, processo, destinatario.id));
        });
        await lote.commit();

        const auth = getFirebaseAuth();
        const idToken = await auth?.currentUser?.getIdToken();
        if (!idToken) return;

        destinatarios.forEach((destinatario) => {
          const inscricoes = pushSubscriptions.filter((s) => s.usuarioId === destinatario.id);
          if (inscricoes.length === 0) return;
          const notificacao = montarNotificacao(tipo, processo, destinatario.id);
          fetch('/api/send-push', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
            body: JSON.stringify({
              subscriptions: inscricoes.map((s) => ({ endpoint: s.endpoint, keys: s.keys })),
              payload: { title: notificacao.titulo, body: notificacao.corpo, url: notificacao.url },
            }),
          }).catch((erro) => console.error('Erro ao enviar push:', erro));
        });
      } catch (erro) {
        console.error('Erro ao disparar notificações do processo:', erro);
      }
    },
    [usuarios, pushSubscriptions],
  );

  /**
   * Grava (uma por destinatário) e envia por push as notificações já montadas
   * — usado pelo fluxo NF/fatura → pagamento. Nunca lança: erro só é logado,
   * pra não quebrar a ação que originou o aviso.
   */
  const enviarNotificacoes = useCallback(
    async (notificacoes: Omit<Notificacao, 'id'>[]) => {
      if (notificacoes.length === 0) return;
      try {
        const db = requireDb();
        const lote = writeBatch(db);
        notificacoes.forEach((notificacao) => lote.set(doc(collection(db, 'notificacoes')), notificacao));
        await lote.commit();

        const idToken = await getFirebaseAuth()?.currentUser?.getIdToken();
        if (!idToken) return;
        notificacoes.forEach((notificacao) => {
          const inscricoes = pushSubscriptions.filter((sub) => sub.usuarioId === notificacao.destinatarioId);
          if (inscricoes.length === 0) return;
          fetch('/api/send-push', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
            body: JSON.stringify({
              subscriptions: inscricoes.map((sub) => ({ endpoint: sub.endpoint, keys: sub.keys })),
              payload: { title: notificacao.titulo, body: notificacao.corpo, url: notificacao.url },
            }),
          }).catch((erro) => console.error('Erro ao enviar push:', erro));
        });
      } catch (erro) {
        console.error('Erro ao enviar notificações:', erro);
      }
    },
    [pushSubscriptions],
  );

  /**
   * Sincroniza os processos com a planilha de controle da equipe (a mesma
   * atualizada pelo RPA de acompanhamento no PAE): casa cada linha pelo
   * número do processo — atualiza o que já existe (status, localização
   * atual, andamento, datas etc.) e cria o que ainda não estava cadastrado.
   * Não mexe em campos que o próprio sistema passa a gerenciar depois de
   * criado (fase_atual_id do fluxo interno, pca_id, checklist_rito).
   */
  /**
   * Garante que a "estada" atual do processo (coleção `estadas_processo`)
   * bate com a localização informada: se a localização mudou desde a
   * última estada aberta, fecha a antiga e abre uma nova. Alimenta o
   * histórico de fluxo/Gantt de cada processo (por localização real, não
   * pelo fluxo fixo de 7 setores).
   */
  const sincronizarEstada = useCallback(
    async (processoId: string, novaLocalizacao: string, dataMudanca: string) => {
      if (!novaLocalizacao) return;
      const db = requireDb();
      const aberta = estadasProcesso.find(
        (e) => e.processo_id === processoId && e.data_fim === null,
      );

      if (aberta && aberta.localizacao === novaLocalizacao) return;

      if (aberta) {
        await updateDoc(doc(db, 'estadas_processo', aberta.id), { data_fim: dataMudanca });
      }
      await addDoc(collection(db, 'estadas_processo'), {
        processo_id: processoId,
        localizacao: novaLocalizacao,
        data_inicio: dataMudanca,
        data_fim: null,
        criado_em: new Date().toISOString(),
      });

      // Só notifica numa mudança de verdade (havia uma estada anterior
      // diferente) — não no primeiro registro de localização de um
      // processo recém-criado/importado.
      if (aberta) {
        const processo = processos.find((p) => p.id === processoId);
        if (processo) {
          dispararNotificacoesProcesso('mudanca_setor', {
            id: processo.id,
            numero_processo: processo.numero_processo,
            objeto: processo.objeto,
            localizacao_atual: novaLocalizacao,
            unidade_demandante: processo.unidade_demandante,
          });
        }
      }
    },
    [estadasProcesso, processos, dispararNotificacoesProcesso],
  );

  const syncProcessosDaPlanilha = useCallback(
    async (url: string, opcoes?: { ignorarTrava?: boolean }) => {
      // Sincronizar com a lista ainda vazia faria o sistema achar que nenhum processo existe e criar tudo de novo.
      // Sem as estadas em curso, abriria uma estada repetida para cada processo.
      if (!processosCarregados || !estadasCarregadas) {
        throw new Error('Os dados do sistema ainda estão carregando. Aguarde alguns segundos e tente de novo.');
      }
      const db = requireDb();
      const correspondencia = url.match(/\/d\/([a-zA-Z0-9-_]+)/);
      if (!correspondencia) {
        throw new Error('URL inválida. Não foi possível encontrar o ID da planilha.');
      }

      const fetchUrl = `https://docs.google.com/spreadsheets/d/${correspondencia[1]}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent('Processos 2026')}`;
      const resposta = await fetch(fetchUrl);
      if (!resposta.ok) {
        throw new Error(
          "Não foi possível acessar a planilha. Verifique se ela está pública ('Qualquer pessoa com o link').",
        );
      }

      const csv = await resposta.text();
      const Papa = (await import('papaparse')).default;

      const linhas = await new Promise<LinhaPlanilha[]>((resolve) => {
        Papa.parse<LinhaPlanilha>(csv, {
          header: true,
          skipEmptyLines: true,
          complete: (resultado) => resolve(resultado.data),
        });
      });

      const validas = linhas
        .map((linha) => mapSheetRowToProcesso(linha))
        .filter((p): p is ProcessoDaPlanilha => p !== null);

      let criados = 0;
      let atualizados = 0;
      // Uma linha da planilha = um processo: linhas com o mesmo PAE ficam com processos separados.
      // A ligação linha → processo é feita antes do loop (o lote ainda não foi confirmado, então
      // `processos` não reflete o que este mesmo lote cria; o id fixo de cada linha evita cópias).
      const processoDaLinha = atribuirProcessosAsLinhas(processos, validas);
      const linhasPorPae = contarLinhasPorPrincipal(validas);

      // Trava de segurança: antes de gravar qualquer coisa, confere se a planilha não trouxe uma
      // mudança em massa de andamento (ou texto gigante). Se trouxe, para e avisa; o master decide.
      if (!opcoes?.ignorarTrava) {
        const instante = new Date().toISOString();
        let andamentosAlterados = 0;
        let maiorAndamento = 0;
        validas.forEach((dados, indice) => {
          maiorAndamento = Math.max(maiorAndamento, (dados.andamento ?? '').trim().length);
          const existente = processoDaLinha[indice];
          if (!existente) return;
          const resolucao = resolverAndamento(existente, dados.andamento, instante);
          if (resolucao.origem === 'planilha' && resolucao.valor !== (existente.andamento ?? '').trim()) {
            andamentosAlterados++;
          }
        });
        const trava = avaliarTrava({ totalProcessos: processos.length, andamentosAlterados, maiorAndamento });
        if (trava.bloqueada) {
          setTravaSincronizacao(trava.motivo ?? 'Mudança fora do normal na planilha.');
          throw new TravaSincronizacaoError(trava.motivo ?? 'Mudança fora do normal na planilha.');
        }
      }
      setTravaSincronizacao(null);
      // Nº de ordem que o lote principal já deu a processos existentes (os demais, sem número, são tratados depois).
      const ordemDoLote = new Map<string, number>();
      const mudancasDeLocalizacao: Array<{
        processoId: string;
        localizacao: string;
        dataMudanca: string;
      }> = [];
      // Processos em que o andamento do sistema venceu e ainda falta gravar na coluna S da planilha.
      const andamentosPendentes: string[] = [];
      const mudancasDeFase: Array<{
        tipo: 'mudanca_fase' | 'conclusao';
        dados: { id: string; numero_processo: string; objeto: string; localizacao_atual?: string; unidade_demandante: string };
      }> = [];

      for (let inicio = 0; inicio < validas.length; inicio += 400) {
        const lote = writeBatch(db);
        const agora = new Date().toISOString();

        for (const [deslocamento, dados] of validas.slice(inicio, inicio + 400).entries()) {
          const { numero_processo, paes_vinculados, ...resto } = dados;
          const campos = Object.fromEntries(
            Object.entries(resto).filter(([, v]) => v !== undefined),
          );

          const processoExistente = processoDaLinha[inicio + deslocamento];
          const idExistente = processoExistente?.id;

          // Processo com mais de um PAE: os demais vão para a observação (sem apagar o que já está escrito).
          if (paes_vinculados?.length) {
            campos.descricao = observacaoComPaesVinculados(processoExistente?.descricao, paes_vinculados);
          }

          // Andamento (coluna S): vale quem mudou por último (planilha ou sistema).
          if (processoExistente) {
            const resolucao = resolverAndamento(processoExistente, dados.andamento, agora);
            if (resolucao.origem === 'sistema') delete campos.andamento;
            else campos.andamento = resolucao.valor;
            Object.assign(campos, resolucao.controle);
            if (resolucao.pendenteNaPlanilha) andamentosPendentes.push(processoExistente.id);
          } else {
            campos.andamento_planilha = dados.andamento ?? '';
            campos.andamento_planilha_em = agora;
          }

          if (processoExistente && typeof campos.ordem === 'number') ordemDoLote.set(processoExistente.id, campos.ordem);

          if (idExistente) {
            if (!processoExistente || algumCampoMudou(processoExistente, { ...campos, numero_processo })) {
              lote.set(
                doc(db, 'processos', idExistente),
                { ...campos, numero_processo, atualizado_em: agora },
                { merge: true },
              );
              atualizados++;
            }
            if (dados.localizacao_atual) {
              mudancasDeLocalizacao.push({
                processoId: idExistente,
                localizacao: dados.localizacao_atual,
                dataMudanca: dados.ultima_tramitacao || agora,
              });
            }
            if (processoExistente) {
              const dadosNotificacao = {
                id: idExistente,
                numero_processo,
                objeto: dados.objeto || processoExistente.objeto,
                localizacao_atual: dados.localizacao_atual ?? processoExistente.localizacao_atual,
                unidade_demandante: dados.unidade_demandante || processoExistente.unidade_demandante,
              };
              if (dados.status === 'concluido' && processoExistente.status !== 'concluido') {
                mudancasDeFase.push({ tipo: 'conclusao', dados: dadosNotificacao });
              } else if (
                (dados.fase_processo !== undefined && dados.fase_processo !== processoExistente.fase_processo) ||
                (dados.subfase_processo !== undefined && dados.subfase_processo !== processoExistente.subfase_processo)
              ) {
                mudancasDeFase.push({ tipo: 'mudanca_fase', dados: dadosNotificacao });
              }
            }
          } else {
            // Id fixo derivado do PAE (e do nº de ordem quando o PAE se repete na planilha): sincronizações simultâneas gravam no mesmo documento.
            const compartilhado = (linhasPorPae.get(principalDoProcesso(numero_processo)) ?? 0) > 1;
            const idFixo = idProcessoDaLinha(numero_processo, dados.ordem, compartilhado);
            const novaRef = idFixo ? doc(db, 'processos', idFixo) : doc(collection(db, 'processos'));
            // Se o documento já existe (a lista local estava defasada), só atualiza: recriar apagaria fase e checklist.
            const jaExiste = idFixo ? (await getDoc(novaRef)).exists() : false;
            if (jaExiste) {
              lote.set(novaRef, { ...campos, numero_processo, atualizado_em: agora }, { merge: true });
              atualizados++;
            } else {
              lote.set(novaRef, {
                ...campos,
                numero_processo,
                demandante_id: '',
                fase_atual_id: '1',
                possui_alerta: false,
                data_abertura: dados.data_entrada || agora,
                criado_em: agora,
                atualizado_em: agora,
              });
              criados++;
            }
            if (dados.localizacao_atual) {
              // Primeira estada: melhor estimativa possível é "desde a
              // data de entrada" — o histórico anterior a esta
              // funcionalidade não existe.
              mudancasDeLocalizacao.push({
                processoId: novaRef.id,
                localizacao: dados.localizacao_atual,
                dataMudanca: dados.data_entrada || dados.ultima_tramitacao || agora,
              });
            }
          }
        }

        await lote.commit();
      }

      // Processos sem Nº de ordem (criados antes dele existir, ou com PAE escrito diferente da planilha):
      // pega o número da linha correspondente da planilha ou continua a sequência.
      const ordensPendentes = ordensFaltantes(
        processos.map((p) => ({ ...p, ordem: p.ordem ?? ordemDoLote.get(p.id) })),
        validas,
      );
      const ordensDaPlanilha = new Set(validas.map((v) => v.ordem));
      const paraPlanilha: Array<{ paes: string[]; objeto: string; ordem: number }> = [];
      for (const [processoId, ordem] of ordensPendentes) {
        await updateDoc(doc(db, 'processos', processoId), { ordem, atualizado_em: new Date().toISOString() });
        atualizados++;
        // Só o que o sistema inventou precisa ir para a coluna A da planilha; o resto já veio dela.
        const alvo = processos.find((p) => p.id === processoId);
        if (alvo && !ordensDaPlanilha.has(ordem)) {
          paraPlanilha.push({ paes: chavesPae(alvo.numero_processo), objeto: alvo.objeto, ordem });
        }
      }
      if (paraPlanilha.length > 0) {
        try {
          const idToken = await getFirebaseAuth()?.currentUser?.getIdToken();
          const resposta = await fetch('/api/planilha/ordens', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken ?? ''}` },
            body: JSON.stringify({ itens: paraPlanilha }),
          });
          if (!resposta.ok) console.warn('Não foi possível gravar os nºs de ordem na planilha:', await resposta.text());
        } catch (erro) {
          console.warn('Não foi possível gravar os nºs de ordem na planilha:', erro);
        }
      }

      // Sequencial (não em paralelo): sincronizarEstada lê o estado atual
      // de `estadasProcesso` para decidir se abre uma estada nova, e esse
      // estado só é confiável se as chamadas não pisarem uma na outra.
      for (const mudanca of mudancasDeLocalizacao) {
        await sincronizarEstada(mudanca.processoId, mudanca.localizacao, mudanca.dataMudanca);
      }

      mudancasDeFase.forEach((mudanca) => {
        dispararNotificacoesProcesso(mudanca.tipo, mudanca.dados);
      });

      // Grava na planilha os andamentos digitados no sistema que ainda não chegaram lá (só se já há login Google nesta sessão).
      const tokenGoogle = andamentosPendentes.length > 0 ? await getAccessToken() : null;
      if (tokenGoogle) {
        for (const idPendente of andamentosPendentes) {
          const alvo = processos.find((p) => p.id === idPendente);
          if (!alvo) continue;
          try {
            const linha = await sincronizarProcessoNaPlanilha(
              tokenGoogle,
              ID_PLANILHA_PROCESSOS,
              processoParaDadosPlanilha(alvo),
              alvo.planilha_linha,
            );
            await updateDoc(doc(db, 'processos', idPendente), {
              andamento_planilha: alvo.andamento ?? '',
              andamento_planilha_em: new Date().toISOString(),
              planilha_linha: linha,
            });
          } catch (erro) {
            console.warn('Não foi possível gravar o andamento na planilha:', erro);
            break;
          }
        }
      }

      // Processos que passaram para a aba Arquivados. Se a aba não puder ser lida, o resto da sincronização vale igual.
      let arquivados = new Set<string>();
      try {
        arquivados = paesSoArquivados(await lerAbaArquivados(), validas);
      } catch (erro) {
        console.warn('Não foi possível ler a aba Arquivados:', erro);
      }
      for (const p of processosParaArquivar(processos, arquivados)) {
        await updateDoc(doc(db, 'processos', p.id), { status: 'arquivado', atualizado_em: new Date().toISOString() });
        atualizados++;
      }

      // Processos do sistema que não têm mais linha na planilha (a sincronização nunca apaga): avisa o master.
      const semLinha = diagnosticarProcessos(processos, validas, arquivados).orfaos.length;
      setProcessosSemLinha(semLinha);

      return { criados, atualizados, ignorados: linhas.length - validas.length, semLinha };
    },
    [processos, processosCarregados, estadasCarregadas, sincronizarEstada, dispararNotificacoesProcesso],
  );

  /**
   * Importa os contratos da aba "GERAL" da planilha para o app: cria os
   * que ainda não existem (casando pelo N° do Contrato) e atualiza os
   * campos que a planilha controla nos que já existem — incluindo Valor
   * Global e Saldo Atual, que aqui são sempre sobrescritos pelo valor da
   * planilha (a pedido: sincronização mútua desses dois campos, e não só
   * na criação). Por isso, depois de rodar isso, qualquer execução (NF)
   * lançada no app que ainda não tenha sido refletida na planilha (ver
   * `pushSaldoAposMovimentacao` em GestaoContratos) seria sobrescrita —
   * o cadastro/edição de contrato e o lançamento de execuções empurram o
   * saldo de volta pra planilha assim que acontecem, pelo mesmo motivo.
   *
   * A tabela principal da aba termina na primeira linha com a coluna "Nº"
   * (Ordem) em branco — abaixo dela há uma segunda tabela solta com
   * colunas deslocadas que não pode ser lida por engano (`limiteLinhasValidas`).
   */
  const syncContratosDaPlanilha = useCallback(
    async (url: string) => {
      const db = requireDb();
      const correspondencia = url.match(/\/d\/([a-zA-Z0-9-_]+)/);
      if (!correspondencia) {
        throw new Error('URL inválida. Não foi possível encontrar o ID da planilha.');
      }

      const fetchUrl = `https://docs.google.com/spreadsheets/d/${correspondencia[1]}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(ABA_GESTAO_CONTRATOS)}`;
      const resposta = await fetch(fetchUrl);
      if (!resposta.ok) {
        throw new Error(
          "Não foi possível acessar a planilha. Verifique se ela está pública ('Qualquer pessoa com o link').",
        );
      }

      const csv = await resposta.text();
      const Papa = (await import('papaparse')).default;

      const linhas = await new Promise<string[][]>((resolve) => {
        Papa.parse<string[]>(csv, {
          header: false,
          skipEmptyLines: true,
          complete: (resultado) => resolve(resultado.data),
        });
      });

      // A aba "GERAL" é várias sub-tabelas coladas manualmente ao longo do
      // ano (cada uma com seu próprio título repetido, às vezes uma
      // segunda tabela solta de controle avulso com colunas deslocadas) —
      // só uma linha de contrato de verdade tem um número inteiro na
      // coluna "Nº" (Ordem); título/separador/segunda tabela não têm.
      const linhasDeDados = linhas.slice(1).filter((linha) => linhaTemOrdemValida(linha[0]));
      const validos = linhasDeDados
        .map((linha) => mapLinhaContratoDaPlanilha(linha))
        .filter((c): c is ContratoDaPlanilha => c !== null);

      let criados = 0;
      let atualizados = 0;
      const idsCriadosNestaSincronizacao = new Map<string, string>();

      for (let inicio = 0; inicio < validos.length; inicio += 400) {
        const lote = writeBatch(db);
        const agora = new Date().toISOString();

        validos.slice(inicio, inicio + 400).forEach((dados) => {
          const { numero, valorGlobal, saldoAtualFinanceiro, ...resto } = dados;
          const campos = Object.fromEntries(
            Object.entries(resto).filter(([, v]) => v !== undefined),
          );

          const contratoExistente = contratos.find((c) => c.numero === numero);
          const idExistente = contratoExistente?.id ?? idsCriadosNestaSincronizacao.get(numero);

          if (idExistente) {
            // saldoAtualFinanceiro NÃO é resincronizado aqui: uma vez que o
            // contrato existe no app, esse saldo passa a ser controlado
            // pelas execuções/aditivos lançados nele (ou por uma correção
            // manual do master) — o valor da planilha oficial fica
            // desatualizado assim que a primeira execução é lançada, e
            // sobrescrever com ele a cada sincronização reverte o saldo
            // vigente pro valor errado da planilha.
            const camposDaPlanilha = {
              ...campos,
              numero,
              ...(valorGlobal !== undefined ? { valorGlobal } : {}),
            };
            if (!contratoExistente || algumCampoMudou(contratoExistente, camposDaPlanilha)) {
              lote.set(
                doc(db, 'contratos', idExistente),
                { ...camposDaPlanilha, atualizado_em: agora },
                { merge: true },
              );
              atualizados++;
            }
          } else {
            const novaRef = doc(collection(db, 'contratos'));
            idsCriadosNestaSincronizacao.set(numero, novaRef.id);
            const valorBase = valorGlobal ?? 0;
            lote.set(novaRef, {
              ...campos,
              numero,
              pae: campos.pae ?? '',
              valorGlobal: valorBase,
              saldoInicialFinanceiro: valorBase,
              saldoAtualFinanceiro: saldoAtualFinanceiro ?? valorBase,
              inicioVigencia: dados.inicioVigencia || agora,
              fimVigencia: dados.fimVigencia || agora,
              criado_em: agora,
              atualizado_em: agora,
            });
            criados++;
          }
        });

        await lote.commit();
      }

      return { criados, atualizados, ignorados: linhasDeDados.length - validos.length };
    },
    [contratos],
  );

  /**
   * Grava um log de auditoria (coleção `logs_auditoria`) para uma alteração
   * de dados. Nunca lança: uma falha ao registrar o log não pode impedir a
   * operação principal que a chamou.
   */
  const registrarAuditoria = useCallback(
    async (
      colecao: string,
      documentoId: string,
      acao: AcaoAuditoria,
      dados: object,
      anterior?: object,
    ) => {
      try {
        const db = getDb();
        if (!db || !usuarioAtual) return;
        await addDoc(collection(db, 'logs_auditoria'), {
          colecao,
          documentoId,
          acao,
          usuarioId: usuarioAtual.id,
          usuarioNome: usuarioAtual.nome,
          dataHora: serverTimestamp(),
          resumo: resumirAuditoria(acao, dados, anterior),
        });
      } catch (erro) {
        console.error('Erro ao registrar log de auditoria:', erro);
      }
    },
    [usuarioAtual],
  );

  // --- Movimentações / Processos ------------------------------------------
  const addMovimentacao = useCallback(
    async (dados: Omit<MovimentacaoProcesso, 'id' | 'data_movimentacao'>) => {
      const db = requireDb();
      await addDoc(collection(db, 'movimentacoes'), {
        ...dados,
        data_movimentacao: new Date().toISOString(),
      });
    },
    [],
  );

  const addProcesso = useCallback(
    async (
      dados: Omit<
        Processo,
        'id' | 'criado_em' | 'atualizado_em' | 'status' | 'possui_alerta' | 'data_abertura'
      >,
    ) => {
      const db = requireDb();
      const agora = new Date().toISOString();
      const novoProcesso = {
        ...dados,
        status: 'em_andamento' as const,
        fase_atual_id: dados.fase_atual_id || '1',
        possui_alerta: false,
        data_abertura: agora,
        data_entrada: dados.data_entrada || agora,
        ultima_tramitacao: dados.ultima_tramitacao || agora,
        criado_em: agora,
        atualizado_em: agora,
      };

      const referencia = await addDoc(collection(db, 'processos'), novoProcesso);

      await addMovimentacao({
        processo_id: referencia.id,
        setor_id: novoProcesso.fase_atual_id,
        usuario_id: usuarioAtual?.id ?? '',
        status_movimentacao: 'concluido',
        observacao: 'Abertura do processo',
      });

      await sincronizarEstada(
        referencia.id,
        localizacaoEfetiva(novoProcesso, (setorId) => SETORES.find((s) => s.id === setorId)?.sigla),
        novoProcesso.data_entrada,
      );

      await registrarAuditoria('processos', referencia.id, 'CREATE', novoProcesso);

      return referencia.id;
    },
    [addMovimentacao, usuarioAtual, sincronizarEstada, registrarAuditoria],
  );

  /**
   * Exclui um processo (ex.: cadastro feito por engano) de forma LÓGICA: o
   * documento fica no banco marcado como `excluido` (recuperável) e some do
   * sistema. Só perfis administrativos (master, contratos, apoio) — as Rules
   * também exigem isso. Não mexe no histórico de movimentações/estadas.
   */
  const deleteProcesso = useCallback(
    async (id: string) => {
      if (!usuarioAtual || !['master', 'contratos', 'apoio'].includes(usuarioAtual.perfil)) {
        throw new Error('Seu perfil não pode excluir processos.');
      }
      const db = requireDb();
      const anterior = processos.find((p) => p.id === id);
      await updateDoc(doc(db, 'processos', id), {
        excluido: true,
        excluido_em: new Date().toISOString(),
        excluido_por: usuarioAtual.id,
      });
      await registrarAuditoria('processos', id, 'DELETE', { excluido: true }, anterior);
    },
    [usuarioAtual, processos, registrarAuditoria],
  );

  /** Exclusão lógica em lote (limpeza do diagnóstico). Só o master; reversível. */
  const excluirProcessosEmLote = useCallback(
    async (ids: string[]) => {
      if (usuarioAtual?.perfil !== 'master') throw new Error('Apenas o master pode excluir processos em lote.');
      const alvo = new Set(ids);
      const existentes = processos.filter((p) => alvo.has(p.id));
      if (existentes.length === 0) return 0;
      const db = requireDb();
      const agora = new Date().toISOString();
      for (let i = 0; i < existentes.length; i += 400) {
        const lote = writeBatch(db);
        existentes.slice(i, i + 400).forEach((p) =>
          lote.update(doc(db, 'processos', p.id), { excluido: true, excluido_em: agora, excluido_por: usuarioAtual.id }),
        );
        await lote.commit();
      }
      await registrarAuditoria('processos', `lote-${Date.now()}`, 'DELETE', {
        total: existentes.length,
        processos: existentes.map((p) => `${p.id}:${p.numero_processo}`),
      });
      return existentes.length;
    },
    [usuarioAtual, processos, registrarAuditoria],
  );

  const updateProcesso = useCallback(
    async (id: string, dados: Partial<Processo>) => {
      const db = requireDb();
      const anterior = processos.find((p) => p.id === id);

      await updateDoc(doc(db, 'processos', id), {
        ...dados,
        atualizado_em: new Date().toISOString(),
      });

      if (anterior && (dados.localizacao_atual !== undefined || dados.fase_atual_id !== undefined)) {
        const siglaDoSetor = (setorId: string) => SETORES.find((s) => s.id === setorId)?.sigla;
        const novaLocalizacao = localizacaoEfetiva({ ...anterior, ...dados }, siglaDoSetor);
        await sincronizarEstada(id, novaLocalizacao, new Date().toISOString());
      }

      if (anterior) {
        const processoAtualizado = { ...anterior, ...dados };
        const dadosNotificacao = {
          id,
          numero_processo: processoAtualizado.numero_processo,
          objeto: processoAtualizado.objeto,
          localizacao_atual: processoAtualizado.localizacao_atual,
          unidade_demandante: processoAtualizado.unidade_demandante,
        };
        if (dados.status === 'concluido' && anterior.status !== 'concluido') {
          dispararNotificacoesProcesso('conclusao', dadosNotificacao);
        } else if (
          (dados.fase_processo !== undefined && dados.fase_processo !== anterior.fase_processo) ||
          (dados.subfase_processo !== undefined && dados.subfase_processo !== anterior.subfase_processo)
        ) {
          dispararNotificacoesProcesso('mudanca_fase', dadosNotificacao);
        }
      }

      await registrarAuditoria('processos', id, 'UPDATE', dados, anterior);
    },
    [processos, sincronizarEstada, registrarAuditoria, dispararNotificacoesProcesso],
  );

  const updateProcessoStatus = useCallback(
    async (id: string, status: Processo['status'], fase_id?: string) => {
      const db = requireDb();
      await updateDoc(doc(db, 'processos', id), {
        status,
        ...(fase_id
          ? { fase_atual_id: fase_id, ultima_tramitacao: new Date().toISOString() }
          : {}),
        atualizado_em: new Date().toISOString(),
      });
    },
    [],
  );

  // --- Usuários -----------------------------------------------------------
  const updateUsuario = useCallback(
    async (id: string, dados: Partial<Usuario>) => {
      const db = requireDb();
      const campos: Record<string, unknown> = { ...dados };
      delete campos.id;
      delete campos.senha;
      const anterior = usuarios.find((u) => u.id === id);
      await updateDoc(doc(db, 'usuarios', id), campos);
      await registrarAuditoria('usuarios', id, 'UPDATE', campos, anterior);
    },
    [usuarios, registrarAuditoria],
  );

  /**
   * Cria a conta no Firebase Auth (numa instância isolada, para não derrubar a
   * sessão do master) e o documento de perfil correspondente. A senha nunca é
   * gravada no Firestore.
   */
  const addUsuario = useCallback(
    async (dados: Omit<Usuario, 'id'> & { senha?: string }) => {
      try {
        const db = requireDb();
        const { senha, ...perfilNovo } = dados;
        if (!senha) {
          throw new Error('Informe uma senha inicial para o novo usuário.');
        }

        const uid = await criarContaAuthIsolada(perfilNovo.email, senha);
        const campos: Record<string, unknown> = { ...perfilNovo };
        delete campos.senha;
        await setDoc(doc(db, 'usuarios', uid), campos);
        await registrarAuditoria('usuarios', uid, 'CREATE', campos);
      } catch (erro) {
        throw new Error(mensagemErroAuth(erro));
      }
    },
    [registrarAuditoria],
  );

  /**
   * Remove o documento de perfil. A conta no Firebase Authentication só pode
   * ser excluída pelo Console ou pelo Admin SDK (não é possível pelo cliente).
   */
  const deleteUsuario = useCallback(
    async (id: string) => {
      const db = requireDb();
      const anterior = usuarios.find((u) => u.id === id);
      await deleteDoc(doc(db, 'usuarios', id));
      await registrarAuditoria('usuarios', id, 'DELETE', {}, anterior);
      if (usuarioAtual?.id === id) {
        await logout();
      }
    },
    [logout, usuarioAtual, usuarios, registrarAuditoria],
  );

  // --- Contratos e afins --------------------------------------------------
  const criarEm = useCallback(async (colecao: string, dados: object) => {
    const db = requireDb();
    const agora = new Date().toISOString();
    const campos: Record<string, unknown> = { ...dados };
    delete campos.id;
    campos.criado_em = agora;
    campos.atualizado_em = agora;
    const referencia = await addDoc(collection(db, colecao), campos);
    return referencia.id;
  }, []);

  const atualizarEm = useCallback(async (colecao: string, id: string, dados: object) => {
    const db = requireDb();
    const campos: Record<string, unknown> = { ...dados };
    delete campos.id;
    campos.atualizado_em = new Date().toISOString();
    // O Firestore rejeita `undefined` em qualquer campo do update — tira
    // esses campos em vez de deixar o updateDoc() lançar um erro genérico
    // (já aconteceu por causa de um campo opcional montado como
    // `valor || undefined` em vez de omitido).
    const camposValidos = Object.fromEntries(
      Object.entries(campos).filter(([, valor]) => valor !== undefined),
    );
    await updateDoc(doc(db, colecao, id), camposValidos);
  }, []);

  const addContrato = useCallback(
    async (dados: Omit<Contrato, 'id'>) => {
      const repetido = contratoComNumeroDuplicado(contratos, dados.numero);
      if (repetido) {
        throw new Error(
          `Já existe um contrato com o número ${repetido.numero} (${repetido.empresa}). ` +
            'Edite o contrato existente em vez de cadastrar outro.',
        );
      }
      if (dados.fiscalEmail && !validarLimiteFiscal(contratos, dados.fiscalEmail).valido) {
        throw new Error(
          'Este fiscal já possui 3 contratos ativos sob sua titularidade (limite atingido).',
        );
      }

      // O saldo atual sempre nasce igual ao saldo inicial informado pelo
      // Gestor no cadastro, independente do que vier em `dados`.
      const contratoCompleto: Omit<Contrato, 'id'> = {
        ...dados,
        saldoAtualFinanceiro: dados.saldoInicialFinanceiro,
        ...(typeof dados.saldoInicialQuantitativo === 'number'
          ? { saldoAtualQuantitativo: dados.saldoInicialQuantitativo }
          : {}),
      };
      const id = await criarEm('contratos', contratoCompleto);
      await registrarAuditoria('contratos', id, 'CREATE', contratoCompleto);
      return id;
    },
    [criarEm, contratos, registrarAuditoria],
  );
  const updateContrato = useCallback(
    async (id: string, dados: Partial<Contrato>) => {
      const repetido = contratoComNumeroDuplicado(contratos, dados.numero, id);
      if (repetido) {
        throw new Error(
          `Já existe outro contrato com o número ${repetido.numero} (${repetido.empresa}).`,
        );
      }
      if (dados.fiscalEmail && !validarLimiteFiscal(contratos, dados.fiscalEmail, id).valido) {
        throw new Error(
          'Este fiscal já possui 3 contratos ativos sob sua titularidade (limite atingido).',
        );
      }
      const anterior = contratos.find((c) => c.id === id);
      const historicoFiscal = anterior ? registrarTrocaFiscal(anterior, dados) : undefined;
      const dadosFinais = historicoFiscal !== undefined ? { ...dados, historicoFiscal } : dados;
      await atualizarEm('contratos', id, dadosFinais);
      await registrarAuditoria('contratos', id, 'UPDATE', dadosFinais, anterior);
    },
    [atualizarEm, contratos, registrarAuditoria],
  );
  // Só o master exclui contrato (ex.: cadastro em duplicidade), e só se não
  // houver nada lançado contra ele — senão as execuções/aditivos/etc. ficariam
  // órfãos. O DELETE fica no log de auditoria com o contrato como estava.
  const deleteContrato = useCallback(
    async (id: string) => {
      if (usuarioAtual?.perfil !== 'master') {
        throw new Error('Só o perfil Master pode excluir contratos.');
      }
      const anterior = contratos.find((c) => c.id === id);
      const vinculos = vinculosDoContrato(id, { execucoes, aditivos, ocorrencias, pagamentos });
      if (vinculos.total > 0) {
        throw new Error(
          `Este contrato tem ${descreverVinculos(vinculos)} lançado(s) e não pode ser excluído. ` +
            'Se for um cadastro duplicado, exclua o outro (o que não tem lançamentos).',
        );
      }
      const db = requireDb();
      await deleteDoc(doc(db, 'contratos', id));
      await registrarAuditoria('contratos', id, 'DELETE', {}, anterior);
    },
    [contratos, execucoes, aditivos, ocorrencias, pagamentos, usuarioAtual, registrarAuditoria],
  );

  /**
   * Lança uma execução (NF/fatura/recibo) e abate o saldo do contrato numa
   * única transação, para não perder atualizações se duas NFs forem
   * lançadas ao mesmo tempo.
   */
  const addExecucao = useCallback(async (dados: Omit<ExecucaoContrato, 'id'>) => {
    if (execucaoDuplicada(execucoes, dados, execucoesArquivadas(pagamentos))) {
      throw new Error(
        `Já existe um lançamento de ${dados.tipo ?? 'NF/Fatura'} com o nº ${dados.nf} neste contrato.`,
      );
    }
    const db = requireDb();
    const contratoRef = doc(db, 'contratos', dados.contratoId);
    const execucaoRef = doc(collection(db, 'execucoes'));
    const agora = new Date().toISOString();

    const novoSaldo = await runTransaction(db, async (transacao) => {
      const contratoSnap = await transacao.get(contratoRef);
      if (!contratoSnap.exists()) {
        throw new Error('Contrato não encontrado.');
      }
      const contrato = contratoSnap.data() as Contrato;
      // O valor só sai do saldo quando o Financeiro lança o pagamento;
      // aqui abate apenas a quantidade (a NF fica "a pagar").
      const saldo = abaterSaldo(contrato, dados, { financeiro: false });
      const itensAtualizados = abaterItens(contrato.itens, dados.itensConsumidos);

      if (saldo.saldoAtualFinanceiro < 0) {
        console.warn(
          `Saldo financeiro do contrato ${dados.contratoId} ficou negativo: ${saldo.saldoAtualFinanceiro}`,
        );
      }
      if ((saldo.saldoAtualQuantitativo ?? 0) < 0 && 'saldoAtualQuantitativo' in saldo) {
        console.warn(
          `Saldo quantitativo do contrato ${dados.contratoId} ficou negativo: ${saldo.saldoAtualQuantitativo}`,
        );
      }

      transacao.set(execucaoRef, { ...dados, saldoFinanceiroAbatido: false, criado_em: agora });
      transacao.update(contratoRef, {
        ...saldo,
        ...(itensAtualizados ? { itens: itensAtualizados } : {}),
        atualizado_em: agora,
      });
      return saldo;
    });

    await registrarAuditoria('execucoes', execucaoRef.id, 'CREATE', dados);

    // NF/fatura nova: avisa o Financeiro que há uma cobrança aguardando pagamento.
    if (execucaoEhCobranca(dados)) {
      const contratoDaNf = contratos.find((c) => c.id === dados.contratoId);
      if (contratoDaNf) {
        void enviarNotificacoes(
          destinatariosFinanceiro(usuarios).map((u) => montarNotificacaoNfAguardando(dados, contratoDaNf, u.id)),
        );
      }
    }
    return novoSaldo;
  }, [execucoes, pagamentos, contratos, usuarios, enviarNotificacoes, registrarAuditoria]);

  /** Remove uma execução e devolve valor/quantidade ao saldo atual do contrato. */
  const deleteExecucao = useCallback(async (id: string, contratoId: string) => {
    if (pagamentos.some((p) => (p.documentos ?? []).some((d) => d.execucaoId === id))) {
      throw new Error('Esta NF está ligada a um pagamento do Financeiro. Remova-a do pagamento antes de excluí-la.');
    }
    const db = requireDb();
    const contratoRef = doc(db, 'contratos', contratoId);
    const execucaoRef = doc(db, 'execucoes', id);

    const execucaoRemovida = await runTransaction(db, async (transacao) => {
      const [contratoSnap, execucaoSnap] = await Promise.all([
        transacao.get(contratoRef),
        transacao.get(execucaoRef),
      ]);
      if (!contratoSnap.exists() || !execucaoSnap.exists()) {
        throw new Error('Contrato ou execução não encontrados.');
      }
      const contrato = contratoSnap.data() as Contrato;
      const execucao = execucaoSnap.data() as ExecucaoContrato;
      const novoSaldo = devolverSaldo(contrato, execucao, {
        financeiro: execucao.saldoFinanceiroAbatido !== false,
      });
      const itensRevertidos = devolverItens(contrato.itens, execucao.itensConsumidos);

      transacao.delete(execucaoRef);
      transacao.update(contratoRef, {
        ...novoSaldo,
        ...(itensRevertidos ? { itens: itensRevertidos } : {}),
        atualizado_em: new Date().toISOString(),
      });
      return execucao;
    });

    await registrarAuditoria('execucoes', id, 'DELETE', {}, execucaoRemovida);
  }, [registrarAuditoria, pagamentos]);

  /**
   * Registra uma ocorrência sobre um contrato: um apontamento (atraso na
   * entrega, atraso de pagamento, desconformidade, item não entregue etc.,
   * descritos livremente em `descricao`) ou uma solicitação de aditivo/
   * esclarecimento. Master/Contratos/Gestão podem registrar em qualquer
   * contrato; um Fiscal só pode registrar (qualquer tipo) para um contrato
   * em que é titular ou suplente — mesma fronteira aplicada nas
   * firestore.rules.
   */
  const addOcorrencia = useCallback(
    async (dados: Omit<Ocorrencia, 'id'>) => {
      const perfil = usuarioAtual?.perfil;
      const gestorOuContratos = perfil === 'master' || perfil === 'gestao' || perfil === 'contratos';

      let podeRegistrar = gestorOuContratos;
      if (!podeRegistrar && perfil === 'fiscal') {
        const contrato = contratos.find((c) => c.id === dados.contratoId);
        podeRegistrar =
          !!contrato &&
          (contrato.fiscalEmail === usuarioAtual?.email ||
            contrato.fiscalSuplenteEmail === usuarioAtual?.email);
      }

      if (!podeRegistrar) {
        throw new Error('Você não tem permissão para registrar esta ocorrência neste contrato.');
      }

      const id = await criarEm('ocorrencias', dados);
      await registrarAuditoria('ocorrencias', id, 'CREATE', dados);
    },
    [criarEm, contratos, usuarioAtual, registrarAuditoria],
  );

  /**
   * Registra um aditivo (financeiro e/ou de prazo, também usado para
   * apostilamentos que mudem valor/vigência) sobre um contrato,
   * atualizando o próprio contrato numa única transação com o registro
   * do aditivo — restrito a Master/Contratos/Gestão, mesma fronteira de
   * quem pode editar o contrato.
   */
  const addAditivo = useCallback(
    async (dados: Omit<Aditivo, 'id'>) => {
      const perfil = usuarioAtual?.perfil;
      const podeRegistrar = perfil === 'master' || perfil === 'gestao' || perfil === 'contratos';
      if (!podeRegistrar) {
        throw new Error('Você não tem permissão para registrar aditivos neste contrato.');
      }
      if (aditivoDuplicado(aditivos, dados.contratoId, dados.numero)) {
        throw new Error(`Já existe um aditivo nº ${dados.numero} registrado neste contrato.`);
      }

      const db = requireDb();
      const contratoRef = doc(db, 'contratos', dados.contratoId);
      const aditivoRef = doc(collection(db, 'aditivos'));
      const agora = new Date().toISOString();

      const { contratoAntes, atualizacaoContrato } = await runTransaction(db, async (transacao) => {
        const contratoSnap = await transacao.get(contratoRef);
        if (!contratoSnap.exists()) {
          throw new Error('Contrato não encontrado.');
        }
        const contrato = contratoSnap.data() as Contrato;

        const atualizacao: Record<string, unknown> = {};
        if (dados.tipo !== 'PRAZO' && dados.tipo !== 'QUANTIDADE' && typeof dados.valorAcrescido === 'number') {
          Object.assign(atualizacao, aplicarAditivoFinanceiro(contrato, dados.valorAcrescido));
        }
        if (dados.tipo !== 'FINANCEIRO' && dados.tipo !== 'QUANTIDADE' && dados.novaFimVigencia) {
          atualizacao.fimVigencia = dados.novaFimVigencia;
        }
        if (dados.tipo === 'QUANTIDADE' && dados.itensAcrescidos) {
          const itensAtualizados = aplicarAditivoQuantidade(contrato.itens, dados.itensAcrescidos);
          if (itensAtualizados) atualizacao.itens = itensAtualizados;
        }

        transacao.set(aditivoRef, { ...dados, criado_em: agora });
        transacao.update(contratoRef, { ...atualizacao, atualizado_em: agora });

        return { contratoAntes: contrato, atualizacaoContrato: atualizacao };
      });

      await registrarAuditoria('aditivos', aditivoRef.id, 'CREATE', dados);
      await registrarAuditoria('contratos', dados.contratoId, 'UPDATE', atualizacaoContrato, contratoAntes);
      return atualizacaoContrato;
    },
    [usuarioAtual, aditivos, registrarAuditoria],
  );

  const addAditivoArp = useCallback(
    async (dados: Omit<AditivoArp, 'id' | 'criado_em' | 'vigenciaAnterior'>) => {
      const perfil = usuarioAtual?.perfil;
      if (perfil !== 'master' && perfil !== 'contratos') {
        throw new Error('Você não tem permissão para registrar aditivos de ARP.');
      }
      if (!dados.novaFimVigencia && !dados.observacao?.trim()) {
        throw new Error('Informe a nova vigência ou, se o termo não prorroga o prazo, descreva na observação o que ele altera.');
      }
      const numero = dados.numero.trim().toLowerCase();
      if (aditivosArp.some((a) => a.procedimentoId === dados.procedimentoId && a.numero.trim().toLowerCase() === numero)) {
        throw new Error(`Já existe um aditivo nº ${dados.numero} registrado nesta ata.`);
      }
      const db = requireDb();
      const procRef = doc(db, 'procedimentos', dados.procedimentoId);
      const aditivoRef = doc(collection(db, 'aditivos_arp'));
      const agora = new Date().toISOString();
      const vigenciaAnterior = await runTransaction(db, async (transacao) => {
        const snap = await transacao.get(procRef);
        if (!snap.exists()) throw new Error('Ata não encontrada.');
        const anterior = (snap.data() as ProcedimentoLicitatorio).vigenciaArp ?? '';
        transacao.set(aditivoRef, { ...dados, vigenciaAnterior: anterior, criado_em: agora });
        // Só mexe na vigência da ata quando o termo a prorroga; um termo que só altera preço/quantidade não muda o prazo.
        if (dados.novaFimVigencia) transacao.update(procRef, { vigenciaArp: dados.novaFimVigencia, atualizado_em: agora });
        return anterior;
      });
      await registrarAuditoria('aditivos_arp', aditivoRef.id, 'CREATE', { ...dados, vigenciaAnterior });
    },
    [usuarioAtual, aditivosArp, registrarAuditoria],
  );

  const anexarTermoAditivoArp = useCallback(
    async (id: string, arquivo: { linkTermo: string; arquivoTermoNome: string }) => {
      const perfil = usuarioAtual?.perfil;
      if (perfil !== 'master' && perfil !== 'contratos') {
        throw new Error('Você não tem permissão para anexar o termo aditivo.');
      }
      const anterior = aditivosArp.find((a) => a.id === id);
      if (!anterior) throw new Error('Aditivo não encontrado.');
      const db = requireDb();
      await updateDoc(doc(db, 'aditivos_arp', id), { ...arquivo });
      await registrarAuditoria('aditivos_arp', id, 'UPDATE', { ...arquivo }, anterior);
    },
    [usuarioAtual, aditivosArp, registrarAuditoria],
  );

  const anexarTermoAditivo = useCallback(
    async (id: string, arquivo: { linkTermo: string; arquivoTermoNome: string }) => {
      const perfil = usuarioAtual?.perfil;
      if (perfil !== 'master' && perfil !== 'contratos' && perfil !== 'gestao') {
        throw new Error('Você não tem permissão para anexar o termo aditivo.');
      }
      const anterior = aditivos.find((a) => a.id === id);
      if (!anterior) throw new Error('Aditivo não encontrado.');
      const db = requireDb();
      await updateDoc(doc(db, 'aditivos', id), { ...arquivo });
      await registrarAuditoria('aditivos', id, 'UPDATE', { ...arquivo }, anterior);
    },
    [usuarioAtual, aditivos, registrarAuditoria],
  );

  const addApostilamento = useCallback(
    async (dados: Omit<Apostilamento, 'id' | 'criado_em' | 'fonteAnterior' | 'dotacoesAnteriores'>) => {
      const perfil = usuarioAtual?.perfil;
      if (perfil !== 'master' && perfil !== 'contratos' && perfil !== 'gestao') {
        throw new Error('Você não tem permissão para registrar apostilamentos.');
      }
      const numero = dados.numero.trim().toLowerCase();
      if (apostilamentos.some((a) => a.contratoId === dados.contratoId && a.numero.trim().toLowerCase() === numero)) {
        throw new Error(`Já existe um apostilamento nº ${dados.numero} registrado neste contrato.`);
      }
      const db = requireDb();
      const contratoRef = doc(db, 'contratos', dados.contratoId);
      const apostilaRef = doc(collection(db, 'apostilamentos'));
      const agora = new Date().toISOString();
      const registro = await runTransaction(db, async (transacao) => {
        const snap = await transacao.get(contratoRef);
        if (!snap.exists()) throw new Error('Contrato não encontrado.');
        const contrato = snap.data() as Contrato;
        const atualizacao: Record<string, unknown> = {};
        const extra: Record<string, unknown> = {};
        if (dados.tipo === 'FONTE_PAGAMENTO' && dados.fonteNova) {
          extra.fonteAnterior = contrato.fonteRecurso ?? '';
          atualizacao.fonteRecurso = dados.fonteNova;
        }
        if (dados.tipo === 'DOTACAO_ORCAMENTARIA' && dados.dotacoesNovas) {
          extra.dotacoesAnteriores = contrato.dotacoes_orcamentarias ?? [];
          atualizacao.dotacoes_orcamentarias = dados.dotacoesNovas;
        }
        const documento = { ...dados, ...extra, criado_em: agora };
        transacao.set(apostilaRef, documento);
        if (Object.keys(atualizacao).length > 0) {
          transacao.update(contratoRef, { ...atualizacao, atualizado_em: agora });
        }
        return documento;
      });
      await registrarAuditoria('apostilamentos', apostilaRef.id, 'CREATE', registro);
    },
    [usuarioAtual, apostilamentos, registrarAuditoria],
  );

  const addProcedimento = useCallback(
    async (dados: Omit<ProcedimentoLicitatorio, 'id'>) => {
      const id = await criarEm('procedimentos', dados);
      await registrarAuditoria('procedimentos', id, 'CREATE', dados);
    },
    [criarEm, registrarAuditoria],
  );
  const updateProcedimento = useCallback(
    async (id: string, dados: Partial<ProcedimentoLicitatorio>) => {
      const anterior = procedimentos.find((p) => p.id === id);
      await atualizarEm('procedimentos', id, dados);
      await registrarAuditoria('procedimentos', id, 'UPDATE', dados, anterior);
    },
    [atualizarEm, registrarAuditoria, procedimentos],
  );

  const addSancionatorio = useCallback(
    async (dados: Omit<ProcessoSancionatorio, 'id'>) => {
      const id = await criarEm('sancionatorios', dados);
      await registrarAuditoria('sancionatorios', id, 'CREATE', dados);
    },
    [criarEm, registrarAuditoria],
  );
  const updateSancionatorio = useCallback(
    async (id: string, dados: Partial<ProcessoSancionatorio>) => {
      const anterior = sancionatorios.find((s) => s.id === id);
      await atualizarEm('sancionatorios', id, dados);
      await registrarAuditoria('sancionatorios', id, 'UPDATE', dados, anterior);
    },
    [atualizarEm, registrarAuditoria, sancionatorios],
  );

  const addPortaria = useCallback(
    async (dados: Omit<PortariaFiscal, 'id'>) => {
      const id = await criarEm('portarias', dados);
      await registrarAuditoria('portarias', id, 'CREATE', dados);
    },
    [criarEm, registrarAuditoria],
  );
  const updatePortaria = useCallback(
    async (id: string, dados: Partial<PortariaFiscal>) => {
      const anterior = portarias.find((p) => p.id === id);
      await atualizarEm('portarias', id, dados);
      await registrarAuditoria('portarias', id, 'UPDATE', dados, anterior);
    },
    [atualizarEm, registrarAuditoria, portarias],
  );

  const addIrp = useCallback(
    async (dados: Omit<IRP, 'id' | 'criado_em' | 'atualizado_em'>) => {
      const id = await criarEm('irps', dados);
      await registrarAuditoria('irps', id, 'CREATE', dados);
      return id;
    },
    [criarEm, registrarAuditoria],
  );
  const updateIrp = useCallback(
    async (id: string, dados: Partial<IRP>) => {
      const anterior = irps.find((i) => i.id === id);
      await atualizarEm('irps', id, dados);
      await registrarAuditoria('irps', id, 'UPDATE', dados, anterior);

      // Quando a IRP passa a "aderida" pela primeira vez, cria
      // automaticamente o procedimento correspondente em Contratos e
      // ARP's (aba "ARP's"), reaproveitando os dados já cadastrados —
      // sem exigir redigitação manual (item 16 do plano de melhorias).
      if (dados.status === 'aderida' && anterior && anterior.status !== 'aderida' && !anterior.procedimentoVinculadoId) {
        const dadosProcedimento = criarProcedimentoDeIrp({ ...anterior, ...dados });
        const procedimentoId = await criarEm('procedimentos', dadosProcedimento);
        await registrarAuditoria('procedimentos', procedimentoId, 'CREATE', dadosProcedimento);
        await atualizarEm('irps', id, { procedimentoVinculadoId: procedimentoId });
      }
    },
    [atualizarEm, criarEm, registrarAuditoria, irps],
  );
  const deleteIrp = useCallback(
    async (id: string) => {
      const db = requireDb();
      const anterior = irps.find((i) => i.id === id);
      await deleteDoc(doc(db, 'irps', id));
      await registrarAuditoria('irps', id, 'DELETE', {}, anterior);
    },
    [irps, registrarAuditoria],
  );

  const addPca = useCallback(
    async (dados: Omit<PCA, 'id' | 'criado_em' | 'atualizado_em'>) => {
      const id = await criarEm('pcas', dados);
      await registrarAuditoria('pcas', id, 'CREATE', dados);
      return id;
    },
    [criarEm, registrarAuditoria],
  );
  const updatePca = useCallback(
    async (id: string, dados: Partial<PCA>) => {
      const anterior = pcas.find((p) => p.id === id);
      await atualizarEm('pcas', id, dados);
      await registrarAuditoria('pcas', id, 'UPDATE', dados, anterior);
    },
    [atualizarEm, registrarAuditoria, pcas],
  );
  const deletePca = useCallback(
    async (id: string) => {
      const db = requireDb();
      const anterior = pcas.find((p) => p.id === id);
      await deleteDoc(doc(db, 'pcas', id));
      await registrarAuditoria('pcas', id, 'DELETE', {}, anterior);
    },
    [pcas, registrarAuditoria],
  );

  /**
   * Grava o pagamento e ajusta o saldo financeiro do contrato numa única
   * transação: o saldo cai assim que o pagamento é **lançado**, e volta se ele
   * for arquivado ou excluído. `valorAbatidoSaldo` guarda quanto já foi
   * abatido — lido de novo aqui dentro, então reeditar (ou duas pessoas
   * gravando juntas) nunca abate duas vezes.
   */
  const gravarPagamentoComSaldo = useCallback(
    async (id: string | null, dados: Partial<PagamentoContrato>) => {
      const db = requireDb();
      const agora = new Date().toISOString();
      const pagamentoRef = id ? doc(db, 'pagamentos', id) : doc(collection(db, 'pagamentos'));

      await runTransaction(db, async (transacao) => {
        const anterior = id ? ((await transacao.get(pagamentoRef)).data() as PagamentoContrato | undefined) : undefined;
        if (id && !anterior) throw new Error('Este pagamento não existe mais.');
        const resultado = { ...anterior, ...dados } as PagamentoContrato;
        const contratoNovo = resultado.contratoId;
        const contratoAnterior = anterior?.contratoId;
        const desejado = valorASerAbatido(resultado, execucoes);
        const jaAbatido = anterior ? valorJaAbatido(anterior, execucoes) : 0;
        const idsContratos = Array.from(new Set([contratoNovo, contratoAnterior].filter(Boolean))) as string[];
        const snaps = new Map(
          await Promise.all(
            idsContratos.map(async (cid) => [cid, await transacao.get(doc(db, 'contratos', cid))] as const),
          ),
        );
        const ajustes = new Map<string, number>();
        if (contratoAnterior && contratoAnterior !== contratoNovo) {
          ajustes.set(contratoAnterior, jaAbatido); // devolve ao contrato antigo
          ajustes.set(contratoNovo, -desejado);
        } else {
          ajustes.set(contratoNovo, jaAbatido - desejado);
        }
        for (const [cid, delta] of ajustes) {
          const snap = snaps.get(cid);
          if (!delta || !snap?.exists()) continue;
          const saldoAtual = (snap.data() as Contrato).saldoAtualFinanceiro ?? 0;
          transacao.update(doc(db, 'contratos', cid), {
            saldoAtualFinanceiro: saldoAtual + delta,
            atualizado_em: agora,
          });
        }
        const campos = Object.fromEntries(
          Object.entries({ ...dados, valorAbatidoSaldo: desejado, atualizado_em: agora }).filter(
            ([, valor]) => valor !== undefined,
          ),
        );
        if (id) transacao.update(pagamentoRef, campos);
        else transacao.set(pagamentoRef, { ...campos, criado_em: agora });
      });
      return pagamentoRef.id;
    },
    [execucoes],
  );

  /** Avisa o fiscal (titular e suplente) do contrato sobre o andamento do pagamento da NF/fatura. */
  const avisarFiscaisDoPagamento = useCallback(
    (pagamento: Parameters<typeof montarNotificacaoAndamentoPagamento>[0] & { contratoId: string }) => {
      const contrato = contratos.find((c) => c.id === pagamento.contratoId);
      if (!contrato) return;
      void enviarNotificacoes(
        destinatariosFiscais(contrato, usuarios).map((u) => montarNotificacaoAndamentoPagamento(pagamento, contrato, u.id)),
      );
    },
    [contratos, usuarios, enviarNotificacoes],
  );

  const addPagamento = useCallback(
    async (dados: Omit<PagamentoContrato, 'id' | 'criado_em' | 'atualizado_em'>) => {
      const id = await gravarPagamentoComSaldo(null, dados);
      await registrarAuditoria('pagamentos', id, 'CREATE', dados);
      avisarFiscaisDoPagamento(dados);
      return id;
    },
    [gravarPagamentoComSaldo, registrarAuditoria, avisarFiscaisDoPagamento],
  );
  const updatePagamento = useCallback(
    async (id: string, dados: Partial<PagamentoContrato>) => {
      const anterior = pagamentos.find((p) => p.id === id);
      await gravarPagamentoComSaldo(id, dados);
      await registrarAuditoria('pagamentos', id, 'UPDATE', dados, anterior);
      if (anterior) {
        const resultado = { ...anterior, ...dados };
        if (mudouAndamentoPagamento(anterior, resultado)) avisarFiscaisDoPagamento(resultado);
      }
    },
    [gravarPagamentoComSaldo, registrarAuditoria, pagamentos, avisarFiscaisDoPagamento],
  );
  /** Desconta do saldo os pagamentos lançados antes de o desconto passar a ser no lançamento. */
  const descontarPagamentosLancados = useCallback(
    async (ids: string[]) => {
      for (const id of ids) {
        await gravarPagamentoComSaldo(id, {});
        await registrarAuditoria('pagamentos', id, 'UPDATE', { ajuste: 'descontado do saldo do contrato' });
      }
    },
    [gravarPagamentoComSaldo, registrarAuditoria],
  );
  const deletePagamento = useCallback(
    async (id: string) => {
      const db = requireDb();
      const anterior = pagamentos.find((p) => p.id === id);
      const devolver = anterior ? valorJaAbatido(anterior, execucoes) : 0;
      await runTransaction(db, async (transacao) => {
        const contratoRef = anterior ? doc(db, 'contratos', anterior.contratoId) : null;
        const contratoSnap = contratoRef ? await transacao.get(contratoRef) : null;
        if (contratoRef && contratoSnap?.exists() && devolver) {
          transacao.update(contratoRef, {
            saldoAtualFinanceiro: ((contratoSnap.data() as Contrato).saldoAtualFinanceiro ?? 0) + devolver,
            atualizado_em: new Date().toISOString(),
          });
        }
        transacao.delete(doc(db, 'pagamentos', id));
      });
      await registrarAuditoria('pagamentos', id, 'DELETE', {}, anterior);
    },
    [pagamentos, execucoes, registrarAuditoria],
  );

  const addDotacao = useCallback(
    async (dados: Omit<DotacaoOrcamentaria, 'id' | 'criado_em' | 'atualizado_em'>) => {
      const id = await criarEm('dotacoes', dados);
      await registrarAuditoria('dotacoes', id, 'CREATE', dados);
      return id;
    },
    [criarEm, registrarAuditoria],
  );
  const updateDotacao = useCallback(
    async (id: string, dados: Partial<DotacaoOrcamentaria>) => {
      const anterior = dotacoes.find((d) => d.id === id);
      await atualizarEm('dotacoes', id, dados);
      await registrarAuditoria('dotacoes', id, 'UPDATE', dados, anterior);
    },
    [atualizarEm, registrarAuditoria, dotacoes],
  );
  const deleteDotacao = useCallback(
    async (id: string) => {
      const db = requireDb();
      const anterior = dotacoes.find((d) => d.id === id);
      await deleteDoc(doc(db, 'dotacoes', id));
      await registrarAuditoria('dotacoes', id, 'DELETE', {}, anterior);
    },
    [dotacoes, registrarAuditoria],
  );

  const salvarAjusteRito = useCallback(
    async (rito: string, adicionar: string[], remover: string[]) => {
      if (usuarioAtual?.perfil !== 'master') throw new Error('Só o master pode alterar os checklists dos ritos.');
      const db = requireDb();
      const id = idAjusteRito(rito);
      const anterior = ajustesRito.find((a) => a.id === id);
      const dados = { rito: normalizarRito(rito) ?? rito, adicionar, remover, atualizado_em: new Date().toISOString() };
      await setDoc(doc(db, 'ajustes_rito', id), dados);
      await registrarAuditoria('ajustes_rito', id, anterior ? 'UPDATE' : 'CREATE', dados, anterior);
    },
    [ajustesRito, usuarioAtual, registrarAuditoria],
  );

  /** DAL e Master definem os prazos do fluxo (as Rules também exigem isso). */
  const salvarConfigPrazos = useCallback(
    async (config: ConfigPrazos) => {
      if (!usuarioAtual || !['master', 'dal'].includes(usuarioAtual.perfil)) {
        throw new Error('Só o DAL e o Master podem alterar os prazos do fluxo.');
      }
      const db = requireDb();
      const limpar = (n: unknown) => Math.min(365, Math.max(0, Math.round(Number(n))));
      const diasPorEtapa = Object.fromEntries(
        Object.entries(config.diasPorEtapa ?? {}).filter(([, v]) => Number.isFinite(Number(v))).map(([k, v]) => [k, limpar(v)]),
      );
      const prazoAteContratoPorRito = Object.fromEntries(
        Object.entries(config.prazoAteContratoPorRito ?? {}).filter(([, v]) => Number.isFinite(Number(v))).map(([k, v]) => [k, limpar(v)]),
      );
      const anterior = configPrazos;
      const dados = { diasPorEtapa, prazoAteContratoPorRito, atualizado_em: new Date().toISOString(), atualizado_por: usuarioAtual.id };
      await setDoc(doc(db, 'config_fluxo', 'prazos'), dados);
      await registrarAuditoria('config_fluxo', 'prazos', anterior ? 'UPDATE' : 'CREATE', dados, anterior);
    },
    [usuarioAtual, configPrazos, registrarAuditoria],
  );

  const salvarItemCatalogo = useCallback(
    async (campo: CampoOrcamentario, codigo: string, descricao: string) => {
      const codigoLimpo = normalizarCodigoOrcamentario(codigo);
      const descricaoLimpa = descricao.trim();
      if (!codigoLimpo || !descricaoLimpa) return;
      const db = requireDb();
      const id = idItemCatalogo(campo, codigoLimpo);
      const agora = new Date().toISOString();
      const existente = catalogoOrcamentario.find((i) => i.id === id);
      await setDoc(
        doc(db, 'catalogo_orcamentario', id),
        { campo, codigo: codigoLimpo, descricao: descricaoLimpa, criado_em: existente?.criado_em ?? agora, atualizado_em: agora },
      );
      await registrarAuditoria('catalogo_orcamentario', id, existente ? 'UPDATE' : 'CREATE', { campo, codigo: codigoLimpo, descricao: descricaoLimpa }, existente);
    },
    [catalogoOrcamentario, registrarAuditoria],
  );

  const excluirCodigoCatalogo = useCallback(
    async (campo: CampoOrcamentario, codigo: string) => {
      if (usuarioAtual?.perfil !== 'master') throw new Error('Apenas o master pode excluir códigos do catálogo.');
      const id = idItemCatalogo(campo, normalizarCodigoOrcamentario(codigo));
      const existente = catalogoOrcamentario.find((i) => i.id === id);
      if (!existente) throw new Error('Esse código não está no catálogo.');
      await deleteDoc(doc(requireDb(), 'catalogo_orcamentario', id));
      await registrarAuditoria('catalogo_orcamentario', id, 'DELETE', {}, existente);
    },
    [usuarioAtual, catalogoOrcamentario, registrarAuditoria],
  );

  const renomearCodigoCatalogo = useCallback(
    async (campo: CampoOrcamentario, codigoAntigo: string, codigoNovo: string) => {
      if (usuarioAtual?.perfil !== 'master') throw new Error('Apenas o master pode renomear códigos da dotação.');
      const antigo = normalizarCodigoOrcamentario(codigoAntigo);
      const novo = normalizarCodigoOrcamentario(codigoNovo);
      if (!antigo || !novo) throw new Error('Informe o novo código.');
      const idAntigo = idItemCatalogo(campo, antigo);
      const idNovo = idItemCatalogo(campo, novo);
      if (idAntigo === idNovo && antigo === novo) return 0;
      if (idAntigo !== idNovo && catalogoOrcamentario.some((i) => i.id === idNovo)) {
        throw new Error(`O código ${novo} já existe no catálogo deste campo.`);
      }
      const db = requireDb();
      const agora = new Date().toISOString();
      const existente = catalogoOrcamentario.find((i) => i.id === idAntigo);
      // Tudo que guarda esse código: dotação dos processos e dos contratos, apostilamentos, pagamentos e fichas do Financeiro.
      const atualizacoes: { colecao: string; id: string; dados: Record<string, unknown> }[] = [];
      const trocar = (linhas?: ClassificacaoOrcamentaria[]) => trocarCodigoNasClassificacoes(linhas, campo, antigo, novo);
      let processosAfetados = 0;
      processos.forEach((p) => {
        const t = trocar(p.dotacoes_orcamentarias);
        if (!t.mudou) return;
        processosAfetados += 1;
        atualizacoes.push({ colecao: 'processos', id: p.id, dados: { dotacoes_orcamentarias: t.linhas } });
      });
      contratos.forEach((c) => {
        const t = trocar(c.dotacoes_orcamentarias);
        if (t.mudou) atualizacoes.push({ colecao: 'contratos', id: c.id, dados: { dotacoes_orcamentarias: t.linhas } });
      });
      apostilamentos.forEach((a) => {
        const novas = trocar(a.dotacoesNovas);
        const anteriores = trocar(a.dotacoesAnteriores);
        if (!novas.mudou && !anteriores.mudou) return;
        atualizacoes.push({
          colecao: 'apostilamentos',
          id: a.id,
          dados: {
            ...(novas.mudou ? { dotacoesNovas: novas.linhas } : {}),
            ...(anteriores.mudou ? { dotacoesAnteriores: anteriores.linhas } : {}),
          },
        });
      });
      pagamentos.forEach((pg) => {
        const t = trocar(pg.classificacao ? [pg.classificacao] : undefined);
        if (t.mudou) atualizacoes.push({ colecao: 'pagamentos', id: pg.id, dados: { classificacao: t.linhas[0] } });
      });
      dotacoes.forEach((d) => {
        const mudanca = trocarCodigoNaFicha(d, campo, antigo, novo);
        if (mudanca) atualizacoes.push({ colecao: 'dotacoes', id: d.id, dados: mudanca });
      });

      // Documentos primeiro (em lotes de 400); o catálogo só muda depois que todos foram gravados.
      for (let i = 0; i < atualizacoes.length; i += 400) {
        const lote = writeBatch(db);
        atualizacoes.slice(i, i + 400).forEach(({ colecao, id, dados }) =>
          lote.update(doc(db, colecao, id), { ...dados, atualizado_em: agora }),
        );
        await lote.commit();
      }
      if (existente) {
        const dados = { campo, codigo: novo, descricao: existente.descricao, criado_em: existente.criado_em, atualizado_em: agora };
        await setDoc(doc(db, 'catalogo_orcamentario', idNovo), dados);
        if (idNovo !== idAntigo) await deleteDoc(doc(db, 'catalogo_orcamentario', idAntigo));
        await registrarAuditoria('catalogo_orcamentario', idNovo, 'UPDATE', { campo, codigo: novo, anterior: antigo, processosAtualizados: processosAfetados, documentosAtualizados: atualizacoes.length }, existente);
      }
      return atualizacoes.length;
    },
    [usuarioAtual, catalogoOrcamentario, processos, contratos, apostilamentos, pagamentos, dotacoes, registrarAuditoria],
  );

  const salvarPaesAcessorios = useCallback(
    async (escopo: EscopoPae, id: string, lista: PaeAcessorio[]) => {
      if (escopo === 'processo') await updateProcesso(id, { paes_acessorios: lista });
      else await updateContrato(id, { paes_acessorios: lista });

      // A planilha recebe a lista inteira (a aba é reescrita pelo Apps Script, que preserva o que o robô já achou).
      try {
        const itens = montarItensRastreio(
          processos.map((p) => (escopo === 'processo' && p.id === id ? { ...p, paes_acessorios: lista } : p)),
          contratos.map((c) => (escopo === 'contrato' && c.id === id ? { ...c, paes_acessorios: lista } : c)),
        );
        const idToken = await getFirebaseAuth()?.currentUser?.getIdToken();
        const resposta = await fetch('/api/planilha/paes-acessorios', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken ?? ''}` },
          body: JSON.stringify({ itens }),
        });
        if (!resposta.ok) console.warn('Não foi possível publicar os PAEs acessórios na planilha:', await resposta.text());
        return { publicado: resposta.ok };
      } catch (erro) {
        console.warn('Não foi possível publicar os PAEs acessórios na planilha:', erro);
        return { publicado: false };
      }
    },
    [updateProcesso, updateContrato, processos, contratos],
  );

  const addEmpenho = useCallback(
    async (dados: Omit<Empenho, 'id' | 'criado_em' | 'atualizado_em'>) => {
      const id = await criarEm('empenhos', dados);
      await registrarAuditoria('empenhos', id, 'CREATE', dados);
      return id;
    },
    [criarEm, registrarAuditoria],
  );
  const updateEmpenho = useCallback(
    async (id: string, dados: Partial<Empenho>) => {
      const anterior = empenhos.find((e) => e.id === id);
      await atualizarEm('empenhos', id, dados);
      await registrarAuditoria('empenhos', id, 'UPDATE', dados, anterior);
    },
    [atualizarEm, registrarAuditoria, empenhos],
  );
  const addSetorPersonalizado = useCallback(
    async (texto: string) => {
      const existente = acharSetor(texto, setores);
      if (existente) return existente.id;
      const { sigla, nome } = parseSetor(texto);
      const id = idSetorPersonalizado(sigla);
      if (!id) throw new Error('Informe um setor com pelo menos 2 letras ou números.');
      if (sigla.length > 40 || nome.length > 120) throw new Error('Nome de setor muito longo (sigla até 40 e nome até 120 caracteres).');
      const db = requireDb();
      const referencia = doc(db, 'setores_personalizados', id);
      // Outro Master pode ter cadastrado o mesmo setor agora há pouco.
      if ((await getDoc(referencia)).exists()) return id;
      const campos = { sigla, nome, criado_por: usuarioAtual?.id ?? '', criado_em: new Date().toISOString() };
      await setDoc(referencia, campos);
      await registrarAuditoria('setores_personalizados', id, 'CREATE', campos);
      return id;
    },
    [setores, usuarioAtual, registrarAuditoria],
  );

  const addUnidadeDemandante = useCallback(
    async (nome: string) => {
      const limpo = nome.replace(/\s+/g, ' ').trim();
      if (!limpo) return '';
      const chave = normalizarChave(limpo);
      const fixa = OPCOES_UNIDADE_DEMANDANTE.find((u) => normalizarChave(u) === chave);
      if (fixa) return fixa;
      const id = idUnidadeDemandante(limpo);
      if (!id) return limpo;
      if (limpo.length > 60) throw new Error('O nome da unidade demandante pode ter até 60 caracteres.');
      try {
        const db = requireDb();
        const referencia = doc(db, 'unidades_demandantes', id);
        const atual = await getDoc(referencia);
        if (atual.exists()) return String((atual.data() as { nome?: string }).nome ?? limpo);
        const campos = { nome: limpo, criado_por: usuarioAtual?.id ?? '', criado_em: new Date().toISOString() };
        await setDoc(referencia, campos);
        await registrarAuditoria('unidades_demandantes', id, 'CREATE', campos);
      } catch (erro) {
        // Sem permissão para cadastrar (ou rede): o processo/IRP segue com o texto digitado.
        console.warn('Não foi possível registrar a unidade demandante:', erro);
      }
      return limpo;
    },
    [usuarioAtual, registrarAuditoria],
  );

  const addPrd = useCallback(
    async (dados: { numero: string; fonte: string; valor: number; estimativo: boolean; validade?: string; paeOrigem?: string; processoId?: string; contratoId?: string }) => {
      const numero = normalizarPrd(dados.numero);
      const exercicio = exercicioDoPrd(dados.numero);
      if (!numero || !exercicio) throw new Error(MENSAGEM_PRD_INVALIDO);
      const chave = chavePrd(dados.numero, dados.fonte);
      if (!chave) throw new Error(MENSAGEM_FONTE_PRD);
      const empenhosComFonte = empenhos.map((e) => ({ ...e, fonte: contratos.find((c) => c.id === e.contratoId)?.fonteRecurso }));
      const duplicado = prdDuplicado(numero, dados.fonte, { prds, processos, empenhos: empenhosComFonte, contratos });
      if (duplicado) throw new Error(duplicado);
      const db = requireDb();
      const agora = new Date().toISOString();
      const campos: Record<string, unknown> = {
        numero,
        fonte: dados.fonte.trim(),
        exercicio,
        valor: dados.valor,
        estimativo: dados.estimativo,
        criado_por: usuarioAtual?.id ?? '',
        criado_por_nome: usuarioAtual?.nome ?? '',
        criado_em: agora,
        atualizado_em: agora,
      };
      for (const k of ['validade', 'paeOrigem', 'processoId', 'contratoId'] as const) {
        if (dados[k]) campos[k] = dados[k];
      }
      try {
        // A existência do documento com este id É a trava: as Rules recusam recriar o mesmo PRD.
        await setDoc(doc(db, 'prds', chave), campos);
      } catch (erro) {
        throw new Error(
          `Não foi possível registrar o PRD ${numero}. Ele pode já estar cadastrado ou você não tem permissão.` +
            (erro instanceof Error && erro.message ? ` (${erro.message})` : ''),
        );
      }
      await registrarAuditoria('prds', chave, 'CREATE', campos);
      return chave;
    },
    [prds, processos, empenhos, contratos, usuarioAtual, registrarAuditoria],
  );
  const updatePrd = useCallback(
    async (id: string, dados: Partial<Pick<PrdRegistro, 'valor' | 'estimativo' | 'validade' | 'paeOrigem' | 'processoId' | 'contratoId'>>) => {
      const anterior = prds.find((p) => p.id === id);
      await atualizarEm('prds', id, dados);
      await registrarAuditoria('prds', id, 'UPDATE', dados, anterior);
    },
    [atualizarEm, registrarAuditoria, prds],
  );

  // Só o Master exclui PRD (as Rules também exigem); PRD em uso por uma NE de origem fica protegido.
  const deletePrd = useCallback(
    async (id: string) => {
      if (usuarioAtual?.perfil !== 'master') throw new Error('Só o Master pode excluir um PRD.');
      const anterior = prds.find((p) => p.id === id);
      if (!anterior) throw new Error('PRD não encontrado.');
      const bloqueio = prdEmUso(anterior, empenhos);
      if (bloqueio) throw new Error(bloqueio);
      const db = requireDb();
      await deleteDoc(doc(db, 'prds', id));
      await registrarAuditoria('prds', id, 'DELETE', {}, anterior);
    },
    [prds, empenhos, usuarioAtual, registrarAuditoria],
  );

  // Uma NE em uso por algum pagamento não pode ser apagada (o pagamento ficaria
  // apontando pra uma NE que não existe mais); arquive o pagamento antes.
  const deleteEmpenho = useCallback(
    async (id: string) => {
      const emUso = pagamentos.filter((p) => (p.empenhoIds ?? []).includes(id));
      if (emUso.length > 0) {
        throw new Error(
          `Esta NE está vinculada a ${emUso.length} pagamento(s) e não pode ser excluída. ` +
            'Remova o vínculo (ou arquive os pagamentos) antes.',
        );
      }
      const db = requireDb();
      const anterior = empenhos.find((e) => e.id === id);
      await deleteDoc(doc(db, 'empenhos', id));
      await registrarAuditoria('empenhos', id, 'DELETE', {}, anterior);
    },
    [empenhos, pagamentos, registrarAuditoria],
  );

  // --- Notificações ---------------------------------------------------------
  const marcarNotificacaoLida = useCallback(async (id: string) => {
    const db = requireDb();
    await updateDoc(doc(db, 'notificacoes', id), { lida: true });
  }, []);

  const excluirNotificacao = useCallback(async (id: string) => {
    const db = requireDb();
    await deleteDoc(doc(db, 'notificacoes', id));
  }, []);

  // As duas ações abaixo consultam o Firestore em vez de usar a lista da
  // tela, que mostra só as 50 mais recentes — senão "limpar todas" deixaria
  // pra trás as mais antigas, que reapareceriam logo em seguida.
  const marcarTodasNotificacoesLidas = useCallback(async () => {
    const db = requireDb();
    if (!usuarioAtual) return;
    const snapshot = await getDocs(
      query(collection(db, 'notificacoes'), where('destinatarioId', '==', usuarioAtual.id)),
    );
    const naoLidas = snapshot.docs.filter((d) => d.data().lida !== true);
    for (let inicio = 0; inicio < naoLidas.length; inicio += 400) {
      const lote = writeBatch(db);
      naoLidas.slice(inicio, inicio + 400).forEach((d) => lote.update(d.ref, { lida: true }));
      await lote.commit();
    }
  }, [usuarioAtual]);

  const limparNotificacoes = useCallback(async () => {
    const db = requireDb();
    if (!usuarioAtual) return;
    const snapshot = await getDocs(
      query(collection(db, 'notificacoes'), where('destinatarioId', '==', usuarioAtual.id)),
    );
    for (let inicio = 0; inicio < snapshot.docs.length; inicio += 400) {
      const lote = writeBatch(db);
      snapshot.docs.slice(inicio, inicio + 400).forEach((d) => lote.delete(d.ref));
      await lote.commit();
    }
  }, [usuarioAtual]);

  const registrarPushSubscription = useCallback(
    async (dados: Omit<PushSubscriptionRegistro, 'id' | 'criado_em'>) => {
      const db = requireDb();
      const existente = pushSubscriptions.find((s) => s.endpoint === dados.endpoint);
      if (existente) {
        await updateDoc(doc(db, 'push_subscriptions', existente.id), { ...dados });
        return;
      }
      await addDoc(collection(db, 'push_subscriptions'), {
        ...dados,
        criado_em: new Date().toISOString(),
      });
    },
    [pushSubscriptions],
  );

  const removerPushSubscription = useCallback(
    async (endpoint: string) => {
      const db = requireDb();
      const existente = pushSubscriptions.find((s) => s.endpoint === endpoint);
      if (!existente) return;
      await deleteDoc(doc(db, 'push_subscriptions', existente.id));
    },
    [pushSubscriptions],
  );

  const valor = useMemo<AppContextData>(
    () => ({
      setores,
      addSetorPersonalizado,
      addUnidadeDemandante,
      usuarios,
      processos,
      pcas,
      estadasProcesso,
      alertas,
      pareceres,
      contratos,
      execucoes,
      ocorrencias,
      aditivos,
      procedimentos,
      sancionatorios,
      portarias,
      irps,
      pagamentos,
      dotacoes,
      empenhos,
      prds,
      catalogoOrcamentario,
      salvarItemCatalogo,
      renomearCodigoCatalogo,
      excluirCodigoCatalogo,
      ajustesRito,
      configPrazos,
      salvarAjusteRito,
      salvarConfigPrazos,
      aditivosArp,
      addAditivoArp,
      anexarTermoAditivoArp,
      anexarTermoAditivo,
      apostilamentos,
      addApostilamento,
      notificacoes,
      pushSubscriptions,
      usuarioAtual,
      isAuthenticated,
      carregandoAuth,
      firebaseConfigurado: isFirebaseConfigured,
      login,
      logout,
      solicitarAcesso,
      enviarResetSenha,
      addProcesso,
      deleteProcesso,
      excluirProcessosEmLote,
      updateProcessoStatus,
      updateProcesso,
      addMovimentacao,
      syncPcasFromPublicUrl,
      syncProcessosDaPlanilha,
      processosSemLinha,
      travaSincronizacao,
      syncContratosDaPlanilha,
      updateUsuario,
      addUsuario,
      deleteUsuario,
      addContrato,
      updateContrato,
      salvarPaesAcessorios,
      deleteContrato,
      addExecucao,
      deleteExecucao,
      addOcorrencia,
      addAditivo,
      addProcedimento,
      updateProcedimento,
      addSancionatorio,
      updateSancionatorio,
      addPortaria,
      updatePortaria,
      addIrp,
      updateIrp,
      deleteIrp,
      addPca,
      updatePca,
      deletePca,
      addPagamento,
      updatePagamento,
      deletePagamento,
      descontarPagamentosLancados,
      addDotacao,
      updateDotacao,
      deleteDotacao,
      addPrd,
      updatePrd,
      deletePrd,
      addEmpenho,
      updateEmpenho,
      deleteEmpenho,
      marcarNotificacaoLida,
      excluirNotificacao,
      marcarTodasNotificacoesLidas,
      limparNotificacoes,
      registrarPushSubscription,
      removerPushSubscription,
    }),
    [
      usuarios,
      processos,
      pcas,
      estadasProcesso,
      alertas,
      pareceres,
      contratos,
      execucoes,
      ocorrencias,
      aditivos,
      procedimentos,
      sancionatorios,
      portarias,
      irps,
      pagamentos,
      dotacoes,
      empenhos,
      prds,
      catalogoOrcamentario,
      salvarItemCatalogo,
      renomearCodigoCatalogo,
      excluirCodigoCatalogo,
      ajustesRito,
      configPrazos,
      salvarAjusteRito,
      salvarConfigPrazos,
      aditivosArp,
      addAditivoArp,
      anexarTermoAditivoArp,
      anexarTermoAditivo,
      apostilamentos,
      addApostilamento,
      notificacoes,
      pushSubscriptions,
      usuarioAtual,
      isAuthenticated,
      carregandoAuth,
      login,
      logout,
      solicitarAcesso,
      enviarResetSenha,
      addProcesso,
      deleteProcesso,
      excluirProcessosEmLote,
      updateProcessoStatus,
      updateProcesso,
      addMovimentacao,
      syncPcasFromPublicUrl,
      syncProcessosDaPlanilha,
      processosSemLinha,
      travaSincronizacao,
      syncContratosDaPlanilha,
      updateUsuario,
      addUsuario,
      deleteUsuario,
      addContrato,
      updateContrato,
      salvarPaesAcessorios,
      deleteContrato,
      addExecucao,
      deleteExecucao,
      addOcorrencia,
      addAditivo,
      addProcedimento,
      updateProcedimento,
      addSancionatorio,
      updateSancionatorio,
      addPortaria,
      updatePortaria,
      addIrp,
      updateIrp,
      deleteIrp,
      addPca,
      updatePca,
      deletePca,
      addPagamento,
      updatePagamento,
      deletePagamento,
      descontarPagamentosLancados,
      addDotacao,
      updateDotacao,
      deleteDotacao,
      setores,
      addSetorPersonalizado,
      addUnidadeDemandante,
      addPrd,
      updatePrd,
      deletePrd,
      addEmpenho,
      updateEmpenho,
      deleteEmpenho,
      marcarNotificacaoLida,
      excluirNotificacao,
      marcarTodasNotificacoesLidas,
      limparNotificacoes,
      registrarPushSubscription,
      removerPushSubscription,
    ],
  );

  return <AppContext.Provider value={valor}>{children}</AppContext.Provider>;
};

export const useApp = () => useContext(AppContext);
