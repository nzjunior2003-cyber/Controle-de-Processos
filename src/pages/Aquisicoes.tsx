import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { criarBuscaVinculada } from '../lib/buscaVinculada';
import { Link, useNavigationType, useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { Search, Filter, AlertCircle, FileCheck2, FilePlus, Clock, Database, List, RefreshCw, ArrowUp, ArrowDown, ArrowUpDown, ListChecks, Stethoscope, ChevronDown, ChevronUp, Pencil } from 'lucide-react';
import { differenceInDays, format } from 'date-fns';
import { formatarMoeda } from '../lib/contratos';
import { TravaSincronizacaoError } from '../lib/travaSincronizacao';
import IntegracaoPCA from './IntegracaoPCA';
import StatusRobo from '../components/StatusRobo';
import { limparClassificacoes, descricaoDoCodigo } from '../lib/orcamento';
import type { ClassificacaoOrcamentaria, PaeAcessorio } from '../types';
import { chavePae, diasNoSetorPae, type SituacaoPae } from '../lib/paesAcessorios';
import { useSituacaoPaesAcessorios } from '../hooks/useSituacaoPaesAcessorios';
import { STATUS_PROCESSO_CORES as STATUS_CORES, STATUS_PROCESSO_LABELS as STATUS_LABELS, type StatusProcesso } from '../types';
import { URL_PLANILHA_PROCESSOS } from '../lib/csv';
import { agruparEstadasPorProcesso, calcularProgressoChecklist, ordenarPorProgresso } from '../lib/fluxoProcesso';
import { calcularFluxo, ritoEfetivo } from '../lib/fluxoCompras';
import { calcularPrazos, ROTULO_SITUACAO, type SituacaoPrazo } from '../lib/prazosFluxo';
import { resumoProximoPasso } from '../lib/confirmacaoFluxo';
import { useEtapasPorRito } from '../hooks/useEtapasPorRito';

type FiltroTempo = 'todos' | 'verde' | 'amarelo' | 'vermelho' | 'contratado';
type FiltroPrevisaoPca = 'todos' | 'sim' | 'nao';

/** Dotação orçamentária do processo em linha: unidade, fonte, programa de trabalho, natureza e plano interno. */
const CAMPOS_EM_LINHA = [
  { chave: 'unidadeGestora', rotulo: 'Unidade' },
  { chave: 'fonte', rotulo: 'Fonte' },
  { chave: 'programaTrabalho', rotulo: 'Programa de trabalho' },
  { chave: 'naturezaDespesa', rotulo: 'Natureza de despesa' },
  { chave: 'planoInterno', rotulo: 'Plano interno' },
] as const;

/** PAEs acessórios do processo para consulta rápida: finalidade, setor atual e dias no setor (dados do robô). */
function PaesAcessoriosEmLinha({
  paes,
  situacoes,
  hoje,
}: {
  paes?: PaeAcessorio[];
  situacoes: Map<string, SituacaoPae>;
  hoje: Date;
}) {
  if (!paes || paes.length === 0) return null;
  return (
    <div className="space-y-1.5" aria-label="PAEs acessórios">
      <p className="text-xs font-medium text-gray-500 uppercase">PAEs acessórios</p>
      {paes.map((pae) => {
        const situacao = situacoes.get(chavePae(pae.numero));
        const dias = diasNoSetorPae(situacao, hoje);
        return (
          <div key={pae.id} className="flex flex-wrap items-baseline gap-x-6 gap-y-0.5 text-sm text-gray-600">
            <span>
              PAE: <strong className="text-gray-900">{pae.numero}</strong>
            </span>
            <span>
              Finalidade: <strong className="text-gray-900">{pae.finalidade}</strong>
            </span>
            {situacao?.situacao === 'SUCESSO' ? (
              <>
                <span>
                  Setor atual: <strong className="text-gray-900">{situacao.setorAtual || '—'}</strong>
                </span>
                <span>
                  No setor há: <strong className="text-gray-900">{dias === null ? '—' : `${dias}d`}</strong>
                </span>
              </>
            ) : (
              <span className="text-gray-400">{situacao?.situacao ? `Última consulta: ${situacao.situacao.toLowerCase()}` : 'Aguardando a próxima rodada do robô'}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function DotacaoEmLinha({ dotacoes }: { dotacoes?: ClassificacaoOrcamentaria[] }) {
  const { catalogoOrcamentario } = useApp();
  const linhas = limparClassificacoes(dotacoes ?? []);
  if (linhas.length === 0) return null;
  return (
    <div className="flex-1 min-w-[280px] space-y-1.5" aria-label="Dotação orçamentária">
      <p className="text-xs font-medium text-gray-500 uppercase">Dotação orçamentária</p>
      {linhas.map((linha, i) => (
        <p key={i} className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-gray-900">
          {CAMPOS_EM_LINHA.filter(({ chave }) => linha[chave]).map(({ chave, rotulo }) => (
            <span key={chave} title={descricaoDoCodigo(catalogoOrcamentario, chave, linha[chave] ?? '') || undefined}>
              <span className="text-xs text-gray-500">{rotulo}: </span>
              <span className="font-medium">{linha[chave]}</span>
            </span>
          ))}
        </p>
      ))}
    </div>
  );
}

const CHAVE_POSICAO_LISTA = 'aquisicoes:posicao-lista';

interface PosicaoLista {
  rolagem: number;
  expandido: string | null;
}

function lerPosicaoLista(): PosicaoLista | null {
  try {
    const texto = sessionStorage.getItem(CHAVE_POSICAO_LISTA);
    return texto ? (JSON.parse(texto) as PosicaoLista) : null;
  } catch {
    return null;
  }
}

function guardarPosicaoLista(posicao: PosicaoLista) {
  try {
    sessionStorage.setItem(CHAVE_POSICAO_LISTA, JSON.stringify(posicao));
  } catch {
    /* sessionStorage indisponível (janela privada/bloqueado): a lista só volta ao topo, como antes. */
  }
}

export default function Aquisicoes() {
  const { processos, setores, estadasProcesso, configPrazos, usuarioAtual, syncProcessosDaPlanilha, processosSemLinha, travaSincronizacao, contratos, procedimentos } = useApp();
  const estadasPorProcesso = useMemo(() => agruparEstadasPorProcesso(estadasProcesso), [estadasProcesso]);
  // Situação do prazo (primeiro marco ainda não atingido) de cada processo — usada no selo e no filtro.
  const situacaoPrazoPorProcesso = useMemo(() => {
    const mapa = new Map<string, SituacaoPrazo>();
    // Só processos com rito definido: sem rito não há como estimar a etapa nem o prazo.
    processos.forEach((p) => {
      if (ritoEfetivo(p).rito) mapa.set(p.id, calcularPrazos(p, estadasPorProcesso.get(p.id) ?? [], configPrazos).principal);
    });
    return mapa;
  }, [processos, estadasPorProcesso, configPrazos]);
  // Busca que também olha o contrato e a ata ligados ao processo (pelo PAE): fornecedor, nº do contrato, fiscal...
  const buscaVinculada = useMemo(
    () => criarBuscaVinculada({ processos, contratos, procedimentos }),
    [processos, contratos, procedimentos],
  );
  const etapasPorRito = useEtapasPorRito();
  const situacoesPaes = useSituacaoPaesAcessorios();
  const [sincronizando, setSincronizando] = useState(false);
  const [mostrarFiltros, setMostrarFiltros] = useState(false);
  // Ao VOLTAR de um processo (botão voltar da tela ou do navegador), a lista reabre onde estava: mesma
  // rolagem e mesmo processo expandido. Entrando pelo menu (navegação nova) ela começa no topo.
  const tipoNavegacao = useNavigationType();
  const posicaoSalva = useMemo(() => lerPosicaoLista(), []);
  const deveRestaurar = tipoNavegacao === 'POP' && posicaoSalva !== null;
  const raizRef = useRef<HTMLDivElement>(null);
  const restauradoRef = useRef(false);
  const areaDeRolagem = () => raizRef.current?.closest('main') ?? null;

  // Linha com os detalhes abertos (uma por vez, como na lista de Gestão de Contratos).
  const [expandido, setExpandido] = useState<string | null>(() => (deveRestaurar ? posicaoSalva?.expandido ?? null : null));

  // Filtros na URL (query params), não em useState local — assim, ao entrar
  // no detalhe de um processo e voltar, a lista mantém exatamente os
  // filtros aplicados antes (useState local se perdia ao desmontar a tela).
  const [searchParams, setSearchParams] = useSearchParams();
  const definirParam = (chave: string, valor: string, valorPadrao: string) => {
    const proximos = new URLSearchParams(searchParams);
    if (valor === valorPadrao) proximos.delete(chave);
    else proximos.set(chave, valor);
    setSearchParams(proximos, { replace: true });
  };

  const busca = searchParams.get('busca') ?? '';
  const setBusca = (v: string) => definirParam('busca', v, '');
  const activeTab = (searchParams.get('tab') as 'processos' | 'pca') || 'processos';
  const setActiveTab = (v: 'processos' | 'pca') => definirParam('tab', v, 'processos');

  const filtroTempo = (searchParams.get('tempo') as FiltroTempo) || 'todos';
  const setFiltroTempo = (v: FiltroTempo) => definirParam('tempo', v, 'todos');
  const filtroRito = searchParams.get('rito') ?? '';
  const setFiltroRito = (v: string) => definirParam('rito', v, '');
  const filtroNatureza = searchParams.get('natureza') ?? '';
  const setFiltroNatureza = (v: string) => definirParam('natureza', v, '');
  const filtroSetorAtual = searchParams.get('setor') ?? '';
  const setFiltroSetorAtual = (v: string) => definirParam('setor', v, '');
  const filtroFonte = searchParams.get('fonte') ?? '';
  const setFiltroFonte = (v: string) => definirParam('fonte', v, '');
  const filtroPrevisaoPca = (searchParams.get('pca') as FiltroPrevisaoPca) || 'todos';
  const setFiltroPrevisaoPca = (v: FiltroPrevisaoPca) => definirParam('pca', v, 'todos');
  // Ordenação pelo percentual de andamento (o mesmo exibido sob o status):
  // 'asc' (menor→maior), 'desc' (maior→menor) ou vazio (ordem original da lista).
  const ordemStatus = (searchParams.get('ordem') as 'asc' | 'desc' | null) ?? '';
  const alternarOrdemStatus = () =>
    definirParam('ordem', ordemStatus === '' ? 'asc' : ordemStatus === 'asc' ? 'desc' : '', '');
  const filtroStatus = (searchParams.get('status') ?? '') as StatusProcesso | '';
  const setFiltroStatus = (v: StatusProcesso | '') => definirParam('status', v, '');
  const filtroAno = searchParams.get('ano') ?? '';
  const setFiltroAno = (v: string) => definirParam('ano', v, '');
  const filtroDemandante = searchParams.get('demandante') ?? '';
  const setFiltroDemandante = (v: string) => definirParam('demandante', v, '');
  const filtroPrazo = searchParams.get('prazo') ?? '';
  const setFiltroPrazo = (v: string) => definirParam('prazo', v, '');

  const hoje = new Date();
  const podeEditarProcesso = usuarioAtual?.perfil === 'master' || usuarioAtual?.perfil === 'apoio';

  const opcoesUnicas = (valores: (string | undefined)[]) =>
    Array.from(new Set(valores.filter((v): v is string => !!v))).sort((a, b) => a.localeCompare(b));

  // Ano de entrada do processo (a coluna "Ano de entrada" da planilha) — da data de entrada; sem ela, da abertura/criação.
  const anoDoProcesso = (p: (typeof processos)[number]) => (p.data_entrada ?? p.data_abertura ?? p.criado_em ?? '').slice(0, 4);
  const opcoesAno = opcoesUnicas(processos.map(anoDoProcesso)).sort((a, b) => b.localeCompare(a));
  const opcoesRito = opcoesUnicas(processos.map((p) => p.rito_processual));
  const opcoesNatureza = opcoesUnicas(processos.map((p) => p.natureza_despesa));
  const opcoesSetorAtual = opcoesUnicas(
    processos.map((p) => p.localizacao_atual || setores.find((s) => s.id === p.fase_atual_id)?.sigla),
  );
  const opcoesFonte = opcoesUnicas(processos.map((p) => p.fonte));
  const opcoesDemandante = opcoesUnicas(processos.map((p) => p.unidade_demandante));
  const contagemPorStatus = processos.reduce<Partial<Record<StatusProcesso, number>>>((acc, p) => {
    acc[p.status] = (acc[p.status] ?? 0) + 1;
    return acc;
  }, {});

  const filtrosAtivos = [
    filtroRito, filtroNatureza, filtroSetorAtual, filtroFonte, filtroDemandante, filtroStatus, filtroAno, filtroPrazo,
  ].filter(Boolean).length + (filtroPrevisaoPca !== 'todos' ? 1 : 0);

  const filtradosSemOrdem = processos.filter(p => {
    const setorAtualEfetivo = p.localizacao_atual || setores.find(s => s.id === p.fase_atual_id)?.sigla || '';
    const buscaNormalizada = busca.toLowerCase();
    const matchBusca =
      !buscaNormalizada ||
      [
        p.numero_processo, p.objeto, p.rito_processual, p.natureza_despesa,
        setorAtualEfetivo, p.fonte, p.unidade_demandante,
      ].some((campo) => (campo || '').toLowerCase().includes(buscaNormalizada)) ||
      buscaVinculada.processos([p], busca).length > 0;

    if (!matchBusca) return false;

    if (filtroStatus && p.status !== filtroStatus) return false;
    if (filtroAno && anoDoProcesso(p) !== filtroAno) return false;
    if (filtroRito && p.rito_processual !== filtroRito) return false;
    if (filtroNatureza && p.natureza_despesa !== filtroNatureza) return false;
    if (filtroSetorAtual && setorAtualEfetivo !== filtroSetorAtual) return false;
    if (filtroFonte && p.fonte !== filtroFonte) return false;
    if (filtroDemandante && p.unidade_demandante !== filtroDemandante) return false;
    if (filtroPrazo && situacaoPrazoPorProcesso.get(p.id) !== filtroPrazo) return false;
    if (filtroPrevisaoPca === 'sim' && !p.pca_id) return false;
    if (filtroPrevisaoPca === 'nao' && p.pca_id) return false;

    if (filtroTempo === 'todos') return true;
    if (filtroTempo === 'contratado') return p.status === 'contratado_aditivado';

    const dias = p.ultima_tramitacao ? Math.max(0, differenceInDays(hoje, new Date(p.ultima_tramitacao))) : 0;
    if (filtroTempo === 'verde' && dias < 10) return true;
    if (filtroTempo === 'amarelo' && dias >= 10 && dias <= 20) return true;
    if (filtroTempo === 'vermelho' && dias > 20) return true;

    return false;
  });
  
  // Sem ordenação escolhida, segue a ordem da planilha (coluna A); processos sem nº de ordem vão pro fim.
  const filtrados = ordemStatus
    ? ordenarPorProgresso(filtradosSemOrdem, ordemStatus, etapasPorRito)
    : [...filtradosSemOrdem].sort((a, b) => (a.ordem ?? Number.MAX_SAFE_INTEGER) - (b.ordem ?? Number.MAX_SAFE_INTEGER));

  const contagemTempo = processos.reduce(
    (acc, proc) => {
      const dias = proc.ultima_tramitacao ? Math.max(0, differenceInDays(hoje, new Date(proc.ultima_tramitacao))) : 0;
      if (dias < 10) acc.verde++;
      else if (dias <= 20) acc.amarelo++;
      else acc.vermelho++;
      return acc;
    },
    { verde: 0, amarelo: 0, vermelho: 0 }
  );

  const contagemContratadoAditivado = processos.filter((p) => p.status === 'contratado_aditivado').length;

  const isMasterOrApoio = usuarioAtual?.perfil === 'master' || usuarioAtual?.perfil === 'apoio';

  const handleSincronizar = async (ignorarTrava = false) => {
    setSincronizando(true);
    try {
      const resultado = await syncProcessosDaPlanilha(URL_PLANILHA_PROCESSOS, { ignorarTrava });
      alert(
        `Sincronização concluída: ${resultado.criados} processo(s) novo(s), ` +
          `${resultado.atualizados} atualizado(s)` +
          (resultado.ignorados > 0 ? `, ${resultado.ignorados} linha(s) ignorada(s) (sem número).` : '.') +
          (resultado.semLinha > 0 ? `\n\nAtenção: ${resultado.semLinha} processo(s) do sistema não têm mais linha na planilha.` : ''),
      );
    } catch (erro) {
      if (erro instanceof TravaSincronizacaoError) {
        // Nada foi gravado. Só o master pode mandar seguir mesmo assim.
        if (
          usuarioAtual?.perfil === 'master' &&
          window.confirm(`Sincronização parada por segurança:\n\n${erro.motivo}\n\nConfira a planilha. Deseja sincronizar mesmo assim?`)
        ) {
          setSincronizando(false);
          await handleSincronizar(true);
          return;
        }
        if (usuarioAtual?.perfil !== 'master') alert(`Sincronização parada por segurança:\n\n${erro.motivo}\n\nAvise um administrador (master).`);
        return;
      }
      alert(
        'Erro ao sincronizar a planilha: ' +
          (erro instanceof Error ? erro.message : String(erro)),
      );
    } finally {
      setSincronizando(false);
    }
  };

  // Restaura a rolagem quando os processos já chegaram (antes disso a lista está vazia e a posição seria perdida).
  useLayoutEffect(() => {
    if (restauradoRef.current) return;
    if (!deveRestaurar || activeTab !== 'processos') {
      restauradoRef.current = true;
      return;
    }
    const area = areaDeRolagem();
    if (!area || processos.length === 0) return;
    area.scrollTop = posicaoSalva?.rolagem ?? 0;
    restauradoRef.current = true;
  });

  // Guarda a posição enquanto a pessoa rola e quando expande/recolhe um processo (só depois da restauração).
  useEffect(() => {
    const area = areaDeRolagem();
    if (!area || activeTab !== 'processos') return;
    let quadro = 0;
    const salvar = () => {
      if (!restauradoRef.current) return;
      cancelAnimationFrame(quadro);
      quadro = requestAnimationFrame(() => guardarPosicaoLista({ rolagem: area.scrollTop, expandido }));
    };
    area.addEventListener('scroll', salvar, { passive: true });
    salvar();
    return () => {
      area.removeEventListener('scroll', salvar);
      cancelAnimationFrame(quadro);
    };
  }, [activeTab, expandido]);

  return (
    <div ref={raizRef} className="max-w-7xl mx-auto space-y-6">
      {isMasterOrApoio && travaSincronizacao && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900" role="alert">
          <strong>Sincronização da planilha parada por segurança.</strong> {travaSincronizacao} Nada foi alterado no sistema.
          {usuarioAtual?.perfil === 'master'
            ? ' Confira a planilha e use "Sincronizar Planilha" para decidir se segue mesmo assim.'
            : ' Avise um administrador (master).'}
        </div>
      )}
      {usuarioAtual?.perfil === 'master' && processosSemLinha !== null && processosSemLinha > 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
          <strong>{processosSemLinha}</strong> processo(s) do sistema não têm mais linha na planilha (linha removida, movida de aba ou PAE trocado).{' '}
          <Link to="/sistema/diagnostico-processos" className="font-medium underline">
            Ver no Diagnóstico
          </Link>
        </div>
      )}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center space-y-4 sm:space-y-0">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Apoio e Suprimento</h1>
          <p className="mt-1 text-sm text-gray-500">Gestão de aquisições e controle do PCA</p>
        </div>
        {isMasterOrApoio && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSincronizar()}
              disabled={sincronizando}
              title="Atualiza os processos com os dados mais recentes da planilha de controle"
              className="inline-flex items-center px-3 py-2 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw className={`-ml-1 mr-2 h-5 w-5 ${sincronizando ? 'animate-spin' : ''}`} />
              {sincronizando ? 'Sincronizando...' : 'Sincronizar Planilha'}
            </button>
            {usuarioAtual?.perfil === 'master' && (
              <Link
                to="/sistema/ritos"
                title="Incluir ou excluir etapas dos checklists dos ritos"
                className="inline-flex items-center px-3 py-2 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50"
              >
                <ListChecks className="-ml-1 mr-2 h-5 w-5" />
                Checklists dos ritos
              </Link>
            )}
            {usuarioAtual?.perfil === 'master' && (
              <Link
                to="/sistema/diagnostico-processos"
                title="Compara os processos do sistema com a planilha (só leitura)"
                className="inline-flex items-center px-3 py-2 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50"
              >
                <Stethoscope className="-ml-1 mr-2 h-5 w-5" />
                Diagnóstico
              </Link>
            )}
            <Link
              to="/sistema/processos/novo"
              className="inline-flex items-center px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-red-700 hover:bg-red-800 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-red-500"
            >
              <FilePlus className="-ml-1 mr-2 h-5 w-5" />
              Novo Processo
            </Link>
          </div>
        )}
      </div>

      <StatusRobo />

      <div className="border-b border-gray-200">
        <nav className="-mb-px flex w-full sm:w-auto space-x-2 sm:space-x-8" aria-label="Tabs">
          <button
            onClick={() => setActiveTab('processos')}
            className={`flex-1 sm:flex-none justify-center sm:justify-start whitespace-nowrap py-3 sm:py-4 px-1 border-b-2 font-medium text-sm flex items-center ${
              activeTab === 'processos'
                ? 'border-red-500 text-red-600'
                : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
            }`}
          >
            <List className="w-5 h-5 mr-1.5 sm:mr-2 flex-shrink-0" />
            <span className="sm:hidden">Processos</span>
            <span className="hidden sm:inline">Acompanhamento de Processos</span>
          </button>
          <button
            onClick={() => setActiveTab('pca')}
            className={`flex-1 sm:flex-none justify-center sm:justify-start whitespace-nowrap py-3 sm:py-4 px-1 border-b-2 font-medium text-sm flex items-center ${
              activeTab === 'pca'
                ? 'border-red-500 text-red-600'
                : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
            }`}
          >
            <Database className="w-5 h-5 mr-1.5 sm:mr-2 flex-shrink-0" />
            Integração PCA
          </button>
        </nav>
      </div>

      {activeTab === 'processos' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
             <div
               onClick={() => setFiltroTempo('todos')}
               className={`bg-white px-3 py-2 rounded-lg border shadow-sm border-l-[3px] border-l-gray-400 cursor-pointer transition-colors ${filtroTempo === 'todos' ? 'ring-2 ring-gray-400 bg-gray-50 border-gray-300' : 'border-gray-200 hover:bg-gray-50'}`}
             >
               <div className="flex justify-between items-start">
                  <div>
                    <p className="text-[10px] font-medium text-gray-500 uppercase tracking-wide leading-tight">Total de Processos</p>
                    <h3 className="text-lg font-bold text-gray-900 leading-tight">{processos.length}</h3>
                  </div>
                  <List className="w-4 h-4 text-gray-400" />
               </div>
             </div>
             <div
               onClick={() => setFiltroTempo(filtroTempo === 'verde' ? 'todos' : 'verde')}
               className={`bg-white px-3 py-2 rounded-lg border shadow-sm border-l-[3px] border-l-emerald-500 cursor-pointer transition-colors ${filtroTempo === 'verde' ? 'ring-2 ring-emerald-500 bg-emerald-50 border-emerald-200' : 'border-gray-200 hover:bg-gray-50'}`}
             >
               <div className="flex justify-between items-start">
                  <div>
                    <p className="text-[10px] font-medium text-gray-500 uppercase tracking-wide leading-tight">Menos de 10 dias no setor</p>
                    <h3 className="text-lg font-bold text-gray-900 leading-tight">{contagemTempo.verde}</h3>
                  </div>
                  <Clock className="w-4 h-4 text-emerald-500" />
               </div>
             </div>
             <div 
               onClick={() => setFiltroTempo(filtroTempo === 'amarelo' ? 'todos' : 'amarelo')}
               className={`bg-white px-3 py-2 rounded-lg border shadow-sm border-l-[3px] border-l-amber-500 cursor-pointer transition-colors ${filtroTempo === 'amarelo' ? 'ring-2 ring-amber-500 bg-amber-50 border-amber-200' : 'border-gray-200 hover:bg-gray-50'}`}
             >
               <div className="flex justify-between items-start">
                  <div>
                    <p className="text-[10px] font-medium text-gray-500 uppercase tracking-wide leading-tight">10 a 20 dias no setor</p>
                    <h3 className="text-lg font-bold text-gray-900 leading-tight">{contagemTempo.amarelo}</h3>
                  </div>
                  <Clock className="w-4 h-4 text-amber-500" />
               </div>
             </div>
             <div 
               onClick={() => setFiltroTempo(filtroTempo === 'vermelho' ? 'todos' : 'vermelho')}
               className={`bg-white px-3 py-2 rounded-lg border shadow-sm border-l-[3px] border-l-red-600 cursor-pointer transition-colors ${filtroTempo === 'vermelho' ? 'ring-2 ring-red-500 bg-red-50 border-red-200' : 'border-gray-200 hover:bg-gray-50'}`}
             >
               <div className="flex justify-between items-start">
                  <div>
                    <p className="text-[10px] font-medium text-gray-500 uppercase tracking-wide leading-tight">Mais de 20 dias no setor</p>
                    <h3 className="text-lg font-bold text-gray-900 leading-tight">{contagemTempo.vermelho}</h3>
                  </div>
                  <AlertCircle className="w-4 h-4 text-red-600" />
               </div>
             </div>
             <div
               onClick={() => setFiltroTempo(filtroTempo === 'contratado' ? 'todos' : 'contratado')}
               className={`bg-white px-3 py-2 rounded-lg border shadow-sm border-l-[3px] border-l-purple-500 cursor-pointer transition-colors ${filtroTempo === 'contratado' ? 'ring-2 ring-purple-500 bg-purple-50 border-purple-200' : 'border-gray-200 hover:bg-gray-50'}`}
             >
               <div className="flex justify-between items-start">
                  <div>
                    <p className="text-[10px] font-medium text-gray-500 uppercase tracking-wide leading-tight">Contratado/Aditivado</p>
                    <h3 className="text-lg font-bold text-gray-900 leading-tight">{contagemContratadoAditivado}</h3>
                  </div>
                  <FileCheck2 className="w-4 h-4 text-purple-500" />
               </div>
             </div>
          </div>

          <div className="bg-white shadow-sm rounded-lg border border-gray-200">
            <div className="p-4 border-b border-gray-200 flex flex-col sm:flex-row gap-4 justify-between items-center">
              <div className="relative flex-1 w-full max-w-md">
                <div className="pointer-events-none absolute inset-y-0 left-0 pl-3 flex items-center">
                  <Search className="h-5 w-5 text-gray-400" />
                </div>
                <input
                  type="text"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  className="block w-full rounded-md border-gray-300 pl-10 focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 border"
                  placeholder="Buscar por número, objeto, rito, natureza, setor atual, fonte ou demandante"
                />
              </div>
              <button
                type="button"
                onClick={() => setMostrarFiltros((v) => !v)}
                className={`inline-flex items-center px-3 py-2 border shadow-sm text-sm font-medium rounded-md whitespace-nowrap ${
                  mostrarFiltros ? 'border-red-300 bg-red-50 text-red-700' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                }`}
              >
                <Filter className="-ml-1 mr-2 h-5 w-5 text-gray-400" />
                Filtros{filtrosAtivos > 0 ? ` (${filtrosAtivos})` : ''}
              </button>
            </div>

            {mostrarFiltros && (
              <div className="p-4 border-b border-gray-200 bg-gray-50 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Status</label>
                  <select value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value as StatusProcesso | '')} className="block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white">
                    <option value="">Todos</option>
                    {(Object.keys(STATUS_LABELS) as StatusProcesso[]).map((status) => (
                      <option key={status} value={status}>
                        {STATUS_LABELS[status]} ({contagemPorStatus[status] ?? 0})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Rito</label>
                  <select value={filtroRito} onChange={(e) => setFiltroRito(e.target.value)} className="block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white">
                    <option value="">Todos</option>
                    {opcoesRito.map((op) => <option key={op} value={op}>{op}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Natureza de Despesa</label>
                  <select value={filtroNatureza} onChange={(e) => setFiltroNatureza(e.target.value)} className="block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white">
                    <option value="">Todas</option>
                    {opcoesNatureza.map((op) => <option key={op} value={op}>{op}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Setor Atual</label>
                  <select value={filtroSetorAtual} onChange={(e) => setFiltroSetorAtual(e.target.value)} className="block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white">
                    <option value="">Todos</option>
                    {opcoesSetorAtual.map((op) => <option key={op} value={op}>{op}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Fonte</label>
                  <select value={filtroFonte} onChange={(e) => setFiltroFonte(e.target.value)} className="block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white">
                    <option value="">Todas</option>
                    {opcoesFonte.map((op) => <option key={op} value={op}>{op}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Previsão no PCA</label>
                  <select value={filtroPrevisaoPca} onChange={(e) => setFiltroPrevisaoPca(e.target.value as 'todos' | 'sim' | 'nao')} className="block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white">
                    <option value="todos">Todos</option>
                    <option value="sim">Sim</option>
                    <option value="nao">Não</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Ano</label>
                  <select value={filtroAno} onChange={(e) => setFiltroAno(e.target.value)} className="block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white">
                    <option value="">Todos</option>
                    {opcoesAno.map((op) => <option key={op} value={op}>{op}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Demandante</label>
                  <select value={filtroDemandante} onChange={(e) => setFiltroDemandante(e.target.value)} className="block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white">
                    <option value="">Todos</option>
                    {opcoesDemandante.map((op) => <option key={op} value={op}>{op}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Situação do prazo</label>
                  <select value={filtroPrazo} onChange={(e) => setFiltroPrazo(e.target.value)} className="block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white">
                    <option value="">Todas</option>
                    <option value="atrasado">Atrasado</option>
                    <option value="atencao">Atenção</option>
                    <option value="no_prazo">No prazo</option>
                  </select>
                </div>
                {filtrosAtivos > 0 && (
                  <div className="sm:col-span-2 lg:col-span-3">
                    <button
                      type="button"
                      onClick={() => {
                        setFiltroRito('');
                        setFiltroNatureza('');
                        setFiltroSetorAtual('');
                        setFiltroFonte('');
                        setFiltroPrevisaoPca('todos');
                        setFiltroDemandante('');
                        setFiltroStatus('');
                        setFiltroPrazo('');
                      }}
                      className="text-sm text-red-600 hover:text-red-800 font-medium"
                    >
                      Limpar filtros
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Celular: cartões (a tabela de 7 colunas não cabe na tela) */}
            <div className="lg:hidden divide-y divide-gray-200" aria-label="Lista de processos (celular e tablet)">
              {filtrados.length === 0 ? (
                <p className="px-4 py-10 text-center text-gray-500">Nenhum processo encontrado.</p>
              ) : (
                filtrados.map((proc, indice) => {
                  const diasNoSetor = proc.ultima_tramitacao
                    ? Math.max(0, differenceInDays(hoje, new Date(proc.ultima_tramitacao)))
                    : null;
                  const progresso = calcularProgressoChecklist(proc, etapasPorRito);
                  const proximoPasso = resumoProximoPasso(calcularFluxo(proc, estadasPorProcesso.get(proc.id) ?? []));
                  const situacaoPrazo = situacaoPrazoPorProcesso.get(proc.id);
                  const setorAtual = proc.localizacao_atual || setores.find((s) => s.id === proc.fase_atual_id)?.sigla;
                  return (
                    <Link
                      key={proc.id}
                      to={`/sistema/processos/${proc.id}`}
                      className={`block px-4 py-3 active:bg-gray-200 ${indice % 2 === 1 ? 'bg-gray-100' : 'bg-white'}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="flex items-center text-sm font-semibold text-gray-900 break-all">
                            {proc.possui_alerta && <AlertCircle className="h-4 w-4 text-amber-500 mr-1 flex-shrink-0" />}
                            {proc.numero_processo}
                          </p>
                          {proc.ordem != null && <p className="text-[11px] text-gray-500">Nº de ordem {proc.ordem}</p>}
                        </div>
                        <span
                          className={`flex-shrink-0 inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium outline outline-1 outline-offset-1 text-center ${STATUS_CORES[proc.status]}`}
                        >
                          {STATUS_LABELS[proc.status]}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm text-gray-900 line-clamp-3 break-words">{proc.objeto}</p>
                      {proximoPasso && (
                        <p className="mt-1 text-xs text-red-800 break-words">
                          {proximoPasso}
                          {(situacaoPrazo === 'atrasado' || situacaoPrazo === 'atencao') && (
                            <span className={`ml-1.5 px-1.5 py-0.5 rounded-full font-medium ${situacaoPrazo === 'atrasado' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900'}`}>
                              {ROTULO_SITUACAO[situacaoPrazo as SituacaoPrazo]}
                            </span>
                          )}
                        </p>
                      )}
                      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                        <div className="min-w-0">
                          <dt className="text-[10px] font-medium text-gray-500 uppercase">Setor atual</dt>
                          <dd className="text-gray-900 break-words">{setorAtual || '-'}</dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-[10px] font-medium text-gray-500 uppercase">Rito</dt>
                          <dd className="text-gray-900 break-words">{proc.rito_processual || '-'}</dd>
                        </div>
                        <div>
                          <dt className="text-[10px] font-medium text-gray-500 uppercase">Dias no setor</dt>
                          <dd className="text-gray-900">{diasNoSetor === null ? '-' : `${diasNoSetor} dias`}</dd>
                        </div>
                        {progresso !== null && (
                          <div>
                            <dt className="text-[10px] font-medium text-gray-500 uppercase">Checklist</dt>
                            <dd className="flex items-center gap-1.5">
                              <span className="w-16 bg-gray-200 rounded-full h-1.5 inline-block">
                                <span className="block bg-red-600 h-1.5 rounded-full" style={{ width: `${progresso}%` }} />
                              </span>
                              <span className="text-gray-600">{progresso}%</span>
                            </dd>
                          </div>
                        )}
                      </dl>
                    </Link>
                  );
                })
              )}
            </div>

            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full table-fixed divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th scope="col" className="w-[5%] px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider" title="Nº de ordem na planilha de processos">
                      Nº
                    </th>
                    <th scope="col" className="w-[12%] px-3 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Nº PAE
                    </th>
                    <th scope="col" className="w-[22%] px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Objeto
                    </th>
                    <th scope="col" className="w-[15%] px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Setor Atual
                    </th>
                    <th scope="col" className="w-[19%] px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Rito
                    </th>
                    <th scope="col" className="w-[7%] px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Dias no Setor
                    </th>
                    <th
                      scope="col"
                      aria-sort={ordemStatus === 'asc' ? 'ascending' : ordemStatus === 'desc' ? 'descending' : 'none'}
                      className="w-[20%] px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider"
                    >
                      <button
                        type="button"
                        onClick={alternarOrdemStatus}
                        title={
                          ordemStatus === ''
                            ? 'Ordenar pelo andamento (menor → maior %)'
                            : ordemStatus === 'asc'
                              ? 'Menor → maior % — clique para inverter'
                              : 'Maior → menor % — clique para remover a ordenação'
                        }
                        className={`inline-flex items-center gap-1 uppercase tracking-wider hover:text-gray-900 ${ordemStatus ? 'text-red-700' : ''}`}
                      >
                        Status
                        {ordemStatus === 'asc' ? (
                          <ArrowUp className="h-3.5 w-3.5" />
                        ) : ordemStatus === 'desc' ? (
                          <ArrowDown className="h-3.5 w-3.5" />
                        ) : (
                          <ArrowUpDown className="h-3.5 w-3.5 text-gray-400" />
                        )}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {filtrados.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-gray-500">
                        Nenhum processo encontrado.
                      </td>
                    </tr>
                  ) : (
                    filtrados.map((proc, indice) => {
                      const diasNoSetor = proc.ultima_tramitacao
                        ? Math.max(0, differenceInDays(hoje, new Date(proc.ultima_tramitacao)))
                        : null;
                      const progresso = calcularProgressoChecklist(proc, etapasPorRito);
                      const proximoPasso = resumoProximoPasso(calcularFluxo(proc, estadasPorProcesso.get(proc.id) ?? []));
                      const aberto = expandido === proc.id;
                      const contratoDoProcesso = contratos.find((c) => c.pae === proc.numero_processo);
                      const procedimentoDoProcesso = procedimentos.find((p) => p.pae === proc.numero_processo);
                      const formatarData = (iso?: string) => {
                        const data = iso ? new Date(iso) : null;
                        return data && !Number.isNaN(data.getTime()) ? format(data, 'dd/MM/yyyy') : '-';
                      };
                      const detalhe = (rotulo: string, valor?: React.ReactNode) => (
                        <div>
                          <span className="block text-[11px] font-medium text-gray-500 uppercase">{rotulo}</span>
                          <span className="text-sm text-gray-900 break-words">{valor || '-'}</span>
                        </div>
                      );
                      return (
                        <React.Fragment key={proc.id}>
                        <tr
                          onClick={() => setExpandido(aberto ? null : proc.id)}
                          className={`cursor-pointer transition-colors ${
                            aberto ? 'bg-red-50' : `${indice % 2 === 1 ? 'bg-gray-100' : 'bg-white'} hover:bg-gray-200/70`
                          }`}
                        >
                          <td className={`px-4 py-4 text-sm text-gray-500 border-l-4 ${aberto ? 'border-l-red-500' : 'border-l-transparent'}`}>{proc.ordem ?? '-'}</td>
                          <td className="px-4 py-4">
                            <div className="flex items-center">
                              {proc.possui_alerta && (
                                <AlertCircle className="h-4 w-4 text-amber-500 mr-1.5 flex-shrink-0" />
                              )}
                              <span className="text-xs font-medium text-gray-900 whitespace-nowrap tracking-tight" title={proc.numero_processo}>
                                {proc.numero_processo}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExpandido(aberto ? null : proc.id);
                                }}
                                aria-expanded={aberto}
                                title={aberto ? 'Recolher detalhes' : 'Ver detalhes'}
                                className="ml-1 p-0.5 text-gray-400 hover:text-gray-700 rounded flex-shrink-0"
                              >
                                {aberto ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                              </button>
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <div className="text-sm text-gray-900 line-clamp-2" title={proc.objeto}>
                              {proc.objeto}
                            </div>
                            {proximoPasso && (
                              <div className="mt-0.5 text-[11px] text-red-800 line-clamp-2 break-words" title={proximoPasso}>
                                {proximoPasso}
                                {(situacaoPrazoPorProcesso.get(proc.id) === 'atrasado' || situacaoPrazoPorProcesso.get(proc.id) === 'atencao') && (
                                  <span className={`ml-1.5 px-1.5 py-0.5 rounded-full font-medium ${situacaoPrazoPorProcesso.get(proc.id) === 'atrasado' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900'}`}>
                                    {ROTULO_SITUACAO[situacaoPrazoPorProcesso.get(proc.id) as SituacaoPrazo]}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-4">
                            <div
                              className="text-sm text-gray-900 line-clamp-2"
                              title={proc.localizacao_atual}
                            >
                              {proc.localizacao_atual || setores.find(s => s.id === proc.fase_atual_id)?.sigla}
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <div className="text-sm text-gray-700 line-clamp-3 break-words" title={proc.rito_processual}>
                              {proc.rito_processual || '-'}
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <span className="text-sm text-gray-900">
                              {diasNoSetor === null ? '-' : `${diasNoSetor}d`}
                            </span>
                          </td>
                          <td className="px-4 py-4">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium outline outline-1 outline-offset-1 whitespace-normal text-center ${STATUS_CORES[proc.status]}`}
                            >
                              {STATUS_LABELS[proc.status]}
                            </span>
                            <div className="mt-1.5 flex items-center gap-1.5">
                              {progresso !== null && (
                                <div className="flex items-center gap-1.5" title={`${progresso}% do checklist do rito concluído`}>
                                  <div className="w-16 bg-gray-200 rounded-full h-1.5">
                                    <div className="bg-red-600 h-1.5 rounded-full" style={{ width: `${progresso}%` }}></div>
                                  </div>
                                  <span className="text-xs text-gray-500">{progresso}%</span>
                                </div>
                              )}
                              {podeEditarProcesso && (
                                <Link
                                  to={`/sistema/processos/${proc.id}/editar`}
                                  onClick={(e) => e.stopPropagation()}
                                  title="Editar processo"
                                  className="p-1 text-gray-400 hover:text-red-700 rounded"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Link>
                              )}
                            </div>
                          </td>
                        </tr>
                        {aberto && (
                          <tr className="bg-red-50">
                            <td colSpan={7} className="px-4 py-4 border-b border-red-100 border-l-4 border-l-red-500">
                              <div className="bg-white p-4 rounded-lg border border-red-100 shadow-sm space-y-4">
                                <div>
                                  <span className="block text-[11px] font-medium text-gray-500 uppercase">Objeto</span>
                                  <p className="text-sm text-gray-900">{proc.objeto}</p>
                                  {proc.descricao && <p className="text-xs text-gray-500 mt-1">{proc.descricao}</p>}
                                </div>
                                <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-3">
                                  {detalhe('Demandante', proc.unidade_demandante)}
                                  {detalhe('Rito processual', proc.rito_processual)}
                                  {detalhe('Natureza da despesa', proc.natureza_despesa)}
                                  {detalhe('Fonte', proc.fonte)}
                                  {detalhe('Valor estimado', proc.valor_estimado ? formatarMoeda(proc.valor_estimado) : undefined)}
                                  {detalhe('PRD', proc.prd ? `${proc.prd}${proc.prd_validade ? ` (até ${formatarData(proc.prd_validade)})` : ''}${proc.valor_prd ? ` — ${formatarMoeda(proc.valor_prd)}` : ''}` : undefined)}
                                  {detalhe('Previsão no PCA', proc.pca_id ? 'Sim' : 'Não')}
                                  {detalhe('Data de entrada', formatarData(proc.data_entrada))}
                                  {detalhe('Última tramitação', formatarData(proc.ultima_tramitacao))}
                                  {detalhe('Andamento', proc.andamento)}
                                  {detalhe('Contrato vinculado', contratoDoProcesso ? `${contratoDoProcesso.numero} — ${contratoDoProcesso.empresa}` : undefined)}
                                  {detalhe(
                                    'Ata / procedimento',
                                    procedimentoDoProcesso ? `${procedimentoDoProcesso.modalidade} ${procedimentoDoProcesso.numero}` : undefined,
                                  )}
                                </div>
                                <div className="flex flex-wrap items-start gap-x-8 gap-y-3">
                                  <div className="flex flex-wrap gap-3">
                                  <Link
                                    to={`/sistema/processos/${proc.id}`}
                                    className="inline-flex items-center px-3 py-1.5 text-sm font-medium rounded-md text-white bg-red-700 hover:bg-red-800"
                                  >
                                    Abrir processo
                                  </Link>
                                  {podeEditarProcesso && (
                                    <Link
                                      to={`/sistema/processos/${proc.id}/editar`}
                                      className="inline-flex items-center px-3 py-1.5 text-sm font-medium rounded-md text-gray-700 bg-white border border-gray-300 hover:bg-gray-50"
                                    >
                                      <Pencil className="h-3.5 w-3.5 mr-1.5" /> Editar
                                    </Link>
                                  )}
                                  </div>
                                  <DotacaoEmLinha dotacoes={proc.dotacoes_orcamentarias} />
                                </div>
                                <PaesAcessoriosEmLinha paes={proc.paes_acessorios} situacoes={situacoesPaes} hoje={hoje} />
                              </div>
                            </td>
                          </tr>
                        )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            
            {/* Pagination placeholder */}
            <div className="bg-white px-4 py-3 border-t border-gray-200 flex items-center justify-between sm:px-6">
              <div className="hidden sm:flex-1 sm:flex sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm text-gray-700">
                    Mostrando <span className="font-medium">1</span> a <span className="font-medium">{filtrados.length}</span> de <span className="font-medium">{filtrados.length}</span> resultados
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <IntegracaoPCA />
      )}
    </div>
  );
}
