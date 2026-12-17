import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle, ArrowDownAZ, ArrowUpAZ, BellRing, ChevronRight, Clock, Download, FileText, Filter,
  Mail, PlusCircle, RefreshCw, Search, ShieldAlert, Users, UserPlus, UserX,
} from 'lucide-react';
import { format } from 'date-fns';
import { useApp } from '../../context/AppContext';
import { URL_PLANILHA_CONTRATOS } from '../../lib/csv';
import { initAuth } from '../../lib/googleAuth';
import { pushSaldoNaPlanilha } from '../../lib/saldoPlanilha';
import { enviarEmail, escaparHtml } from '../../lib/emailService';
import { AlertasModal } from '../../components/AlertasModal';
import KpisContratos, { type FiltroKpi } from '../../components/contratos/KpisContratos';
import TabelaContratosVigencia from '../../components/contratos/TabelaContratosVigencia';
import ExecucaoModal from '../../components/contratos/ExecucaoModal';
import {
  calcularStatusContrato,
  extrairAnosDisponiveis,
  filtrarContratosPorAno,
  linhasCsvContratos,
  normalizarNomeFiscal,
  ordenarContratosPorNumero,
  pareceNomeDeFiscal,
  OPCOES_FONTE_RECURSO_CONTRATO,
  OPCOES_NATUREZA_DESPESA_CONTRATO,
  type ContratoComStatus,
} from '../../lib/contratos';
import { exportarCsv } from '../../lib/exportarCsv';
import { criarBuscaVinculada } from '../../lib/buscaVinculada';
import { SEM_CATEGORIA, contagemPorCategoria, filtrarPorCategoria } from '../../lib/categoriasContratos';
import FiltroCategoria from '../../components/contratos/FiltroCategoria';
import AplicarCategoriasModal from '../../components/contratos/AplicarCategoriasModal';

export default function GestaoContratos() {
  const {
    processos,
    pcas,
    usuarioAtual,
    usuarios,
    contratos,
    updateContrato,
    syncContratosDaPlanilha,
    execucoes,
    addExecucao,
    ocorrencias,
    addOcorrencia,
    aditivos,
    addAditivo,
    anexarTermoAditivo,
    procedimentos,
  } = useApp();
  const navigate = useNavigate();

  const [busca, setBusca] = useState('');
  const [abaAtiva, setAbaAtiva] = useState<'geral' | 'alertas' | 'vinculos'>('geral');
  const [contratoSelecionado, setContratoSelecionado] = useState<ContratoComStatus | null>(null);
  const [alertasModalOpen, setAlertasModalOpen] = useState(false);
  const [filtroKpi, setFiltroKpi] = useState<FiltroKpi>(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [mostrarFiltros, setMostrarFiltros] = useState(false);
  const [filtroNatureza, setFiltroNatureza] = useState('');
  const [filtroFonte, setFiltroFonte] = useState('');
  const [filtroSituacao, setFiltroSituacao] = useState<'todos' | 'ativos' | 'concluidos'>('ativos');
  const [filtroAno, setFiltroAno] = useState<number | null>(null);
  const [filtroCategoria, setFiltroCategoria] = useState('');
  const [categoriasModalAberto, setCategoriasModalAberto] = useState(false);
  const [direcaoOrdenacao, setDirecaoOrdenacao] = useState<'asc' | 'desc'>('asc');
  const [enviandoEmailId, setEnviandoEmailId] = useState<string | null>(null);
  const [fiscalSelecionado, setFiscalSelecionado] = useState<string | null>(null);

  useEffect(() => {
    const cancelar = initAuth();
    return () => cancelar();
  }, []);

  const getPcaTitleByProcesso = (numeroProcesso: string) => {
    const processo = processos.find((p) => p.numero_processo === numeroProcesso);
    if (processo?.pca_id) {
      return pcas.find((p) => p.id === processo.pca_id)?.codigo_pca ?? null;
    }
    return null;
  };

  // A contagem de cada categoria acompanha a aba escolhida (em andamento ou concluídos).
  const contagemCategorias = useMemo(
    () =>
      contagemPorCategoria(
        filtroSituacao === 'todos'
          ? contratos
          : contratos.filter((c) => (filtroSituacao === 'concluidos' ? !!c.concluido : !c.concluido)),
      ),
    [contratos, filtroSituacao],
  );
  const totalConcluidos = useMemo(() => contratos.filter((c) => c.concluido).length, [contratos]);

  const contratosComStatus = useMemo(
    () => contratos.map((contrato) => calcularStatusContrato(contrato)),
    [contratos],
  );

  const buscaVinculada = useMemo(
    () => criarBuscaVinculada({ processos, contratos, procedimentos }),
    [processos, contratos, procedimentos],
  );

  const filtrados = useMemo(() => {
    let lista = buscaVinculada.contratos(contratosComStatus, busca);
    // Os cards de KPI (Vigentes/Atenção/Vencidos) só contam contratos em
    // andamento — um concluído não entra em nenhum dos três, então filtrar
    // por eles aqui também exclui concluídos, senão a lista da tabela não
    // bateria com o número mostrado no card.
    if (filtroKpi === 'vigentes') lista = lista.filter((c) => c.diasRestantes > 90 && !c.concluido);
    else if (filtroKpi === 'atencao') {
      lista = lista.filter((c) => c.diasRestantes >= 0 && c.diasRestantes <= 90 && !c.concluido);
    } else if (filtroKpi === 'vencidos') lista = lista.filter((c) => c.diasRestantes < 0 && !c.concluido);
    else if (filtroKpi === 'concluidos') lista = lista.filter((c) => c.concluido);
    if (filtroNatureza) lista = lista.filter((c) => c.naturezaDespesa === filtroNatureza);
    if (filtroFonte) lista = lista.filter((c) => c.fonteRecurso === filtroFonte);
    // O card de concluídos já define a situação; o filtro de situação não deve esvaziá-lo.
    if (filtroKpi === 'concluidos') {
      // nada a acrescentar
    } else if (filtroSituacao === 'concluidos') lista = lista.filter((c) => c.concluido);
    else if (filtroSituacao === 'ativos') lista = lista.filter((c) => !c.concluido);
    lista = filtrarContratosPorAno(lista, filtroAno);
    lista = filtrarPorCategoria(lista, filtroCategoria);
    return ordenarContratosPorNumero(lista, direcaoOrdenacao);
  }, [contratosComStatus, buscaVinculada, busca, filtroKpi, filtroNatureza, filtroFonte, filtroSituacao, filtroAno, filtroCategoria, direcaoOrdenacao]);

  const anosDisponiveis = useMemo(() => extrairAnosDisponiveis(contratos), [contratos]);

  const filtrosAtivos =
    [filtroNatureza, filtroFonte].filter(Boolean).length +
    (filtroSituacao !== 'ativos' ? 1 : 0) +
    (filtroAno ? 1 : 0);

  const isMasterOrGestao =
    usuarioAtual?.perfil === 'master' || usuarioAtual?.perfil === 'gestao';

  const handleToggleConcluido = async (contrato: ContratoComStatus) => {
    const pergunta = contrato.concluido
      ? `Reabrir o contrato ${contrato.numero}? Ele volta para a lista "Em andamento".`
      : `Marcar o contrato ${contrato.numero} como concluído? Ele sai da lista "Em andamento" e passa para "Concluídos" (você pode reabrir depois).`;
    if (!window.confirm(pergunta)) return;
    try {
      await updateContrato(contrato.id, { concluido: !contrato.concluido });
    } catch (erro) {
      alert('Não foi possível atualizar a situação do contrato: ' + (erro instanceof Error ? erro.message : String(erro)));
    }
  };

  // Contratos já concluídos não entram no painel de alertas — não há mais
  // nada a fazer, mesmo com vigência vencida ou saldo baixo. A janela
  // (180 dias) bate com os marcos de alerta automático (ver
  // marcoAlertaVencimento), mais os já vencidos.
  const contratosEmAlerta = useMemo(
    () => filtrados.filter((c) => c.diasRestantes <= 180 && !c.concluido),
    [filtrados],
  );

  /** Um fiscal/suplente único (agrupado por e-mail, ou pelo nome quando não há e-mail) e os contratos sob sua responsabilidade. */
  interface FiscalDiretorio {
    chave: string;
    nome: string;
    email?: string;
    contratos: Array<{ contrato: ContratoComStatus; papel: 'Titular' | 'Suplente' }>;
  }

  // Diretório de fiscais/suplentes montado a partir dos próprios
  // contratos (não existe cadastro próprio de "fiscal" — é sempre texto
  // livre em Fiscal Titular/Suplente de cada contrato). Agrupa pelo NOME
  // normalizado (não pelo e-mail): o e-mail nem sempre é preenchido de
  // forma consistente entre contratos do mesmo militar, o que fazia a
  // mesma pessoa aparecer em várias linhas separadas.
  const fiscaisDiretorio = useMemo(() => {
    const mapa = new Map<string, FiscalDiretorio>();
    const adicionar = (
      nomeBruto: string | undefined,
      email: string | undefined,
      contrato: ContratoComStatus,
      papel: 'Titular' | 'Suplente',
    ) => {
      const nomeValido = nomeBruto && pareceNomeDeFiscal(nomeBruto) ? nomeBruto.trim() : '';
      const chave = nomeValido ? normalizarNomeFiscal(nomeValido) : (email || '').trim().toLowerCase();
      if (!chave) return;
      const atual =
        mapa.get(chave) ?? { chave, nome: nomeValido || email || '(sem nome)', email, contratos: [] };
      if (!atual.email && email) atual.email = email;
      atual.contratos.push({ contrato, papel });
      mapa.set(chave, atual);
    };
    contratosComStatus.forEach((c) => {
      adicionar(c.fiscalTitular, c.fiscalEmail, c, 'Titular');
      adicionar(c.fiscalSuplente, c.fiscalSuplenteEmail, c, 'Suplente');
    });
    return Array.from(mapa.values()).sort((a, b) => a.nome.localeCompare(b.nome));
  }, [contratosComStatus]);

  // Contratos com Fiscal Titular/Suplente cadastrado (nome ou e-mail
  // preenchido) mas sem nenhum usuário Fiscal ativo com esse e-mail —
  // sinal de que a pessoa não vai enxergar o contrato mesmo depois de
  // ter acesso aprovado, geralmente por erro de digitação no e-mail.
  const emailsFiscaisAtivos = useMemo(
    () =>
      new Set(
        usuarios.filter((u) => u.perfil === 'fiscal' && u.ativo).map((u) => u.email.trim().toLowerCase()),
      ),
    [usuarios],
  );
  const contratosComFiscalSemUsuario = useMemo(() => {
    const temUsuario = (email?: string) => !!email && emailsFiscaisAtivos.has(email.trim().toLowerCase());
    return contratosComStatus
      .filter((c) => !c.concluido)
      .map((c) => ({
        contrato: c,
        titularSemUsuario: !!(c.fiscalTitular || c.fiscalEmail) && !temUsuario(c.fiscalEmail),
        suplenteSemUsuario: !!(c.fiscalSuplente || c.fiscalSuplenteEmail) && !temUsuario(c.fiscalSuplenteEmail),
      }))
      .filter((item) => item.titularSemUsuario || item.suplenteSemUsuario);
  }, [contratosComStatus, emailsFiscaisAtivos]);

  // O sentido inverso: usuários Fiscal já ativados pelo master mas que
  // ainda não foram digitados em nenhum contrato (Titular ou Suplente) —
  // "novo fiscal cadastrado, aguardando vínculo".
  const emailsVinculadosAContrato = useMemo(() => {
    const set = new Set<string>();
    contratos.forEach((c) => {
      if (c.fiscalEmail) set.add(c.fiscalEmail.trim().toLowerCase());
      if (c.fiscalSuplenteEmail) set.add(c.fiscalSuplenteEmail.trim().toLowerCase());
    });
    return set;
  }, [contratos]);
  const fiscaisSemContrato = useMemo(
    () =>
      usuarios.filter(
        (u) => u.perfil === 'fiscal' && u.ativo && !emailsVinculadosAContrato.has(u.email.trim().toLowerCase()),
      ),
    [usuarios, emailsVinculadosAContrato],
  );

  const handleReenviarEmailFiscal = async (contrato: ContratoComStatus) => {
    const destinatario = contrato.fiscalEmail || contrato.contatoEmail;
    if (!destinatario) return;
    setEnviandoEmailId(contrato.id);
    try {
      await enviarEmail({
        to: destinatario,
        subject: `[ALERTA] Contrato ${contrato.numero} - Ações Necessárias`,
        html: `
          <h2>Alerta de Contrato - ${escaparHtml(contrato.numero)}</h2>
          <p>Prezado Fiscal,</p>
          <p>Este é um lembrete sobre o contrato <b>${escaparHtml(contrato.numero)}</b> (${escaparHtml(contrato.empresa)}):</p>
          <p>Fim da Vigência: ${escaparHtml(contrato.fimVigencia)}<br/>
          ${contrato.diasRestantes < 0
            ? `Vencido há ${Math.abs(contrato.diasRestantes)} dias.`
            : `Faltam ${contrato.diasRestantes} dias para o fim da vigência.`}</p>
        `,
      });
      alert(`E-mail reenviado para ${destinatario}.`);
    } catch (erro) {
      alert('Não foi possível enviar o e-mail: ' + (erro instanceof Error ? erro.message : String(erro)));
    } finally {
      setEnviandoEmailId(null);
    }
  };

  const handleSincronizar = async () => {
    setSincronizando(true);
    try {
      const resultado = await syncContratosDaPlanilha(URL_PLANILHA_CONTRATOS);
      alert(
        `Sincronização concluída: ${resultado.criados} contrato(s) novo(s), ` +
          `${resultado.atualizados} atualizado(s)` +
          (resultado.ignorados > 0 ? `, ${resultado.ignorados} linha(s) ignorada(s) (sem N° do Contrato).` : '.'),
      );
    } catch (erro) {
      alert('Erro ao sincronizar a planilha: ' + (erro instanceof Error ? erro.message : String(erro)));
    } finally {
      setSincronizando(false);
    }
  };

  // Sempre a versão mais atual do contrato selecionado (não a foto tirada
  // no clique) — essencial pra refletir na hora um aditivo/execução recém
  // lançados sem precisar fechar e reabrir o modal.
  const contratoModalAtivo = contratoSelecionado
    ? (contratosComStatus.find((c) => c.id === contratoSelecionado.id) ?? contratoSelecionado)
    : null;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col lg:flex-row lg:justify-between lg:items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Gestão de Contratos</h1>
          <p className="mt-1 text-sm text-gray-500">
            Acompanhamento e fiscalização dos contratos em vigor e vigências.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isMasterOrGestao && (
            <button
              type="button"
              onClick={handleSincronizar}
              disabled={sincronizando}
              title="Atualiza os contratos com os dados mais recentes da planilha de Gestão de Contratos"
              className="inline-flex items-center px-3 py-2 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw className={`-ml-1 mr-2 h-5 w-5 ${sincronizando ? 'animate-spin' : ''}`} />
              {sincronizando ? 'Sincronizando...' : 'Sincronizar Planilha'}
            </button>
          )}
          {isMasterOrGestao && (
            <button
              onClick={() => navigate('/sistema/gestao-contratos/novo')}
              className="inline-flex items-center px-4 py-2 border border-transparent shadow-sm text-sm font-medium rounded-md text-white bg-red-700 hover:bg-red-800"
            >
              <PlusCircle className="-ml-1 mr-2 h-5 w-5" />
              Novo Contrato
            </button>
          )}
          <button
            onClick={() => setAlertasModalOpen(true)}
            className="inline-flex items-center px-4 py-2 border border-transparent shadow-sm text-sm font-medium rounded-md text-white bg-indigo-600 hover:bg-indigo-700"
          >
            <BellRing className="-ml-1 mr-2 h-5 w-5" />
            Painel de Alertas
          </button>
        </div>
      </div>

      <AlertasModal
        isOpen={alertasModalOpen}
        onClose={() => setAlertasModalOpen(false)}
        contratos={contratosComStatus}
        execucoes={execucoes}
      />

      {isMasterOrGestao && fiscaisSemContrato.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <UserPlus className="w-5 h-5 text-amber-600 mt-0.5 flex-shrink-0" />
            <div>
              <p className="text-sm font-semibold text-amber-900">
                {fiscaisSemContrato.length === 1
                  ? '1 novo fiscal cadastrado, aguardando vínculo a um contrato'
                  : `${fiscaisSemContrato.length} novos fiscais cadastrados, aguardando vínculo a um contrato`}
              </p>
              <p className="text-xs text-amber-800 mt-0.5">
                {fiscaisSemContrato.map((f) => f.nome).join(', ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAbaAtiva('vinculos')}
            className="inline-flex items-center px-3 py-1.5 border border-amber-300 rounded-md text-sm font-medium text-amber-800 bg-white hover:bg-amber-100 whitespace-nowrap"
          >
            Ver detalhes
          </button>
        </div>
      )}

      <KpisContratos contratos={contratosComStatus} filtro={filtroKpi} onFiltrar={setFiltroKpi} />

      <div className="border-b border-gray-200">
        <nav className="-mb-px flex flex-wrap gap-x-6 sm:gap-x-8" aria-label="Tabs">
          <button
            onClick={() => setAbaAtiva('geral')}
            className={`whitespace-nowrap pb-4 px-1 border-b-2 font-medium text-sm flex items-center ${
              abaAtiva === 'geral'
                ? 'border-red-700 text-red-700'
                : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
            }`}
          >
            <FileText className="w-4 h-4 mr-2" />
            Controle de Contratos
          </button>
          <button
            onClick={() => setAbaAtiva('alertas')}
            className={`whitespace-nowrap pb-4 px-1 border-b-2 font-medium text-sm flex items-center ${
              abaAtiva === 'alertas'
                ? 'border-red-700 text-red-700'
                : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
            }`}
          >
            <ShieldAlert className="w-4 h-4 mr-2" />
            Notificações e Alertas
          </button>
          {isMasterOrGestao && (
            <button
              onClick={() => setAbaAtiva('vinculos')}
              className={`whitespace-nowrap pb-4 px-1 border-b-2 font-medium text-sm flex items-center ${
                abaAtiva === 'vinculos'
                  ? 'border-red-700 text-red-700'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              }`}
            >
              <Users className="w-4 h-4 mr-2" />
              Fiscais e Suplentes
              {contratosComFiscalSemUsuario.length > 0 && (
                <span className="ml-2 inline-flex items-center justify-center px-1.5 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-700">
                  {contratosComFiscalSemUsuario.length}
                </span>
              )}
            </button>
          )}
        </nav>
      </div>

      <div className="bg-white p-4 shadow-sm rounded-lg border border-gray-200 space-y-3">
        <div className="inline-flex rounded-md border border-gray-300 overflow-hidden" role="group" aria-label="Situação dos contratos">
          {([
            ['ativos', `Em andamento (${contratos.length - totalConcluidos})`],
            ['concluidos', `Concluídos (${totalConcluidos})`],
          ] as const).map(([valor, rotulo]) => (
            <button
              key={valor}
              type="button"
              aria-pressed={filtroSituacao === valor && !filtroKpi}
              onClick={() => { setFiltroKpi(null); setFiltroSituacao(valor); }}
              className={`px-4 py-1.5 text-sm font-medium ${
                filtroSituacao === valor && !filtroKpi ? 'bg-red-700 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <FiltroCategoria contagem={contagemCategorias} valor={filtroCategoria} onChange={setFiltroCategoria} />
        {usuarioAtual?.perfil === 'master' && contagemCategorias[SEM_CATEGORIA] > 0 && (
          <button
            type="button"
            onClick={() => setCategoriasModalAberto(true)}
            className="text-sm text-red-700 underline hover:text-red-800"
          >
            Aplicar categorias da planilha de levantamento ({contagemCategorias[SEM_CATEGORIA]} sem categoria)
          </button>
        )}
      </div>

      <div className="bg-white p-4 shadow-sm rounded-lg border border-gray-200 flex flex-col sm:flex-row gap-4 justify-between items-center">
        <div className="relative flex-1 w-full max-w-lg">
          <div className="pointer-events-none absolute inset-y-0 left-0 pl-3 flex items-center">
            <Search className="h-5 w-5 text-gray-400" />
          </div>
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="block w-full rounded-md border-gray-300 pl-10 focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 border"
            placeholder="Buscar por PAE, Contrato, Empresa ou Objeto..."
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setDirecaoOrdenacao((d) => (d === 'asc' ? 'desc' : 'asc'))}
            title="Ordenar por Nº do Contrato"
            className="inline-flex items-center px-3 py-2 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 whitespace-nowrap"
          >
            {direcaoOrdenacao === 'asc' ? (
              <ArrowUpAZ className="-ml-1 mr-2 h-5 w-5 text-gray-400" />
            ) : (
              <ArrowDownAZ className="-ml-1 mr-2 h-5 w-5 text-gray-400" />
            )}
            Nº {direcaoOrdenacao === 'asc' ? 'Crescente' : 'Decrescente'}
          </button>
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
          <button
            type="button"
            onClick={() => {
              const { colunas, linhas } = linhasCsvContratos(filtrados);
              exportarCsv('contratos', colunas, linhas);
            }}
            title="Exporta os contratos filtrados nesta tela em CSV"
            className="inline-flex items-center px-3 py-2 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 whitespace-nowrap"
          >
            <Download className="-ml-1 mr-2 h-5 w-5 text-gray-400" />
            Exportar CSV
          </button>
        </div>
      </div>

      {mostrarFiltros && (
        <div className="bg-white p-4 shadow-sm rounded-lg border border-gray-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Natureza de Despesa</label>
            <select
              value={filtroNatureza}
              onChange={(e) => setFiltroNatureza(e.target.value)}
              className="block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white"
            >
              <option value="">Todas</option>
              {OPCOES_NATUREZA_DESPESA_CONTRATO.map((op) => <option key={op} value={op}>{op}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Fonte de Recurso</label>
            <select
              value={filtroFonte}
              onChange={(e) => setFiltroFonte(e.target.value)}
              className="block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white"
            >
              <option value="">Todas</option>
              {OPCOES_FONTE_RECURSO_CONTRATO.map((op) => <option key={op} value={op}>{op}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Situação</label>
            <select
              value={filtroSituacao}
              onChange={(e) => setFiltroSituacao(e.target.value as 'todos' | 'ativos' | 'concluidos')}
              className="block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white"
            >
              <option value="todos">Todas</option>
              <option value="ativos">Em andamento</option>
              <option value="concluidos">Concluídos</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Ano</label>
            <select
              value={filtroAno ?? ''}
              onChange={(e) => setFiltroAno(e.target.value ? Number(e.target.value) : null)}
              className="block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white"
            >
              <option value="">Todos</option>
              {anosDisponiveis.map((ano) => <option key={ano} value={ano}>{ano}</option>)}
            </select>
          </div>
          {filtrosAtivos > 0 && (
            <div className="sm:col-span-2 lg:col-span-3">
              <button
                type="button"
                onClick={() => {
                  setFiltroNatureza('');
                  setFiltroFonte('');
                  setFiltroSituacao('ativos');
                  setFiltroAno(null);
                }}
                className="text-sm text-red-600 hover:text-red-800 font-medium"
              >
                Limpar filtros
              </button>
            </div>
          )}
        </div>
      )}

      <div className="bg-white shadow-sm rounded-lg border border-gray-200 overflow-hidden">
        {abaAtiva === 'geral' && (
          <TabelaContratosVigencia
            dados={filtrados}
            execucoes={execucoes}
            ocorrencias={ocorrencias}
            podeGerenciar={isMasterOrGestao}
            onGerenciar={setContratoSelecionado}
            onEditar={
              isMasterOrGestao
                ? (contrato) => navigate(`/sistema/gestao-contratos/${contrato.id}/editar`)
                : undefined
            }
            onToggleConcluido={isMasterOrGestao ? handleToggleConcluido : undefined}
            getPcaTitleByProcesso={getPcaTitleByProcesso}
          />
        )}

        {abaAtiva === 'alertas' && (
          <div className="p-6 bg-slate-50">
            <div className="mb-4 flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-red-600" />
              <h3 className="text-lg font-medium text-gray-900">
                Notificações Disparadas para Fiscais
              </h3>
            </div>
            <div className="space-y-4">
              {contratosEmAlerta.map((item) => {
                const destinatario = item.fiscalEmail || item.contatoEmail;
                return (
                  <div
                    key={item.id}
                    className={`p-4 rounded-lg border ${item.diasRestantes < 0 ? 'bg-red-50 border-red-200' : 'bg-orange-50 border-orange-200'} flex justify-between items-center`}
                  >
                    <div>
                      <h4 className={`text-sm font-bold ${item.diasRestantes < 0 ? 'text-red-800' : 'text-orange-800'}`}>
                        Contrato {item.numero} - {item.empresa}
                      </h4>
                      <p className="text-xs text-gray-600 mt-1">
                        PAE: {item.pae} | Fiscal: {item.fiscalTitular}
                      </p>
                      <p className="text-xs text-gray-600 mt-1 flex items-center">
                        <Clock className="w-3 h-3 mr-1" />
                        Vencimento: {format(new Date(item.fimVigencia), 'dd/MM/yyyy')} (
                        {item.diasRestantes < 0
                          ? `Vencido há ${Math.abs(item.diasRestantes)} dias`
                          : `Faltam ${item.diasRestantes} dias`}
                        )
                      </p>
                    </div>
                    <div>
                      <button
                        onClick={() => handleReenviarEmailFiscal(item)}
                        disabled={!destinatario || enviandoEmailId === item.id}
                        title={destinatario ? undefined : 'Contrato sem e-mail de fiscal cadastrado'}
                        className={`px-4 py-2 rounded text-sm font-medium border disabled:opacity-50 disabled:cursor-not-allowed ${
                          item.diasRestantes < 0
                            ? 'bg-red-600 text-white hover:bg-red-700 border-transparent'
                            : 'bg-white text-orange-700 border-orange-300 hover:bg-orange-100'
                        }`}
                      >
                        <Mail className="w-4 h-4 inline mr-2" />
                        {enviandoEmailId === item.id ? 'Enviando...' : 'Reenviar E-mail ao Fiscal'}
                      </button>
                    </div>
                  </div>
                );
              })}
              {contratosEmAlerta.length === 0 && (
                <div className="text-center py-8 text-gray-500">
                  Nenhum contrato em período crítico de alerta.
                </div>
              )}
            </div>
          </div>
        )}

        {abaAtiva === 'vinculos' && (
          <div className="p-6 bg-slate-50 space-y-8">
            <div>
              <div className="mb-4 flex items-center gap-2">
                <Users className="w-5 h-5 text-red-700" />
                <h3 className="text-lg font-medium text-gray-900">Fiscais e Suplentes</h3>
              </div>
              <p className="text-sm text-gray-500 mb-4">
                Clique num fiscal ou suplente para ver quais contratos estão sob a responsabilidade
                dele e abrir qualquer um deles.
              </p>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-1 bg-white rounded-lg border border-gray-200 divide-y divide-gray-100 max-h-[28rem] overflow-y-auto">
                  {fiscaisDiretorio.map((f) => (
                    <button
                      key={f.chave}
                      type="button"
                      onClick={() => setFiscalSelecionado(f.chave)}
                      className={`w-full text-left px-4 py-3 flex items-center justify-between hover:bg-gray-50 ${
                        fiscalSelecionado === f.chave ? 'bg-red-50' : ''
                      }`}
                    >
                      <div>
                        <p className="text-sm font-medium text-gray-900">{f.nome}</p>
                        {f.email && <p className="text-xs text-gray-500">{f.email}</p>}
                      </div>
                      <span className="text-xs text-gray-400 whitespace-nowrap ml-2">
                        {f.contratos.length} contrato{f.contratos.length === 1 ? '' : 's'}
                      </span>
                    </button>
                  ))}
                  {fiscaisDiretorio.length === 0 && (
                    <div className="p-4 text-sm text-gray-500 text-center">
                      Nenhum fiscal/suplente cadastrado em contratos ainda.
                    </div>
                  )}
                </div>

                <div className="lg:col-span-2 bg-white rounded-lg border border-gray-200 p-4">
                  {!fiscalSelecionado ? (
                    <div className="text-sm text-gray-500 text-center py-8">
                      Selecione um fiscal/suplente na lista ao lado.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {fiscaisDiretorio
                        .find((f) => f.chave === fiscalSelecionado)
                        ?.contratos.map(({ contrato, papel }) => (
                          <button
                            key={`${contrato.id}-${papel}`}
                            type="button"
                            onClick={() => navigate(`/sistema/gestao-contratos/${contrato.id}/editar`)}
                            className="w-full text-left px-4 py-3 rounded-md border border-gray-200 hover:border-red-300 hover:bg-red-50 flex items-center justify-between"
                          >
                            <div>
                              <p className="text-sm font-bold text-gray-900">
                                Contrato {contrato.numero} — {contrato.empresa}
                              </p>
                              <p className="text-xs text-gray-500 line-clamp-1">{contrato.objeto}</p>
                              <span className="inline-flex items-center mt-1 px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-700">
                                {papel}
                              </span>
                            </div>
                            <ChevronRight className="w-4 h-4 text-gray-400 flex-shrink-0" />
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div>
              <div className="mb-4 flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-amber-600" />
                <h3 className="text-lg font-medium text-gray-900">
                  Fiscais Aguardando Vínculo a um Contrato
                </h3>
              </div>
              <p className="text-sm text-gray-500 mb-4">
                Usuários com perfil Fiscal já ativados, mas cujo e-mail ainda não foi digitado em
                nenhum contrato (Titular ou Suplente) — edite o contrato correspondente e selecione
                esse fiscal em Fiscalização.
              </p>
              <div className="space-y-3">
                {fiscaisSemContrato.map((f) => (
                  <div key={f.id} className="p-4 rounded-lg border bg-white border-gray-200">
                    <h4 className="text-sm font-bold text-gray-900">{f.nome}</h4>
                    <p className="text-xs text-gray-600 mt-1">{f.email}{f.cargo ? ` — ${f.cargo}` : ''}</p>
                  </div>
                ))}
                {fiscaisSemContrato.length === 0 && (
                  <div className="text-center py-8 text-gray-500">
                    Nenhum fiscal ativo aguardando vínculo no momento.
                  </div>
                )}
              </div>
            </div>

            <div>
              <div className="mb-4 flex items-center gap-2">
                <UserX className="w-5 h-5 text-red-600" />
                <h3 className="text-lg font-medium text-gray-900">
                  Fiscais sem cadastro ativo no sistema
                </h3>
              </div>
            <p className="text-sm text-gray-500 mb-4">
              Estes contratos têm Fiscal Titular/Suplente cadastrado, mas o e-mail não bate com
              nenhum usuário Fiscal já aprovado no sistema — a pessoa não vai ver este contrato em
              "Fiscal do Contrato" até o e-mail ser corrigido (ou até ela solicitar/ter o acesso
              aprovado). <b>Enquanto não tiver cadastro ativo, o sistema também não envia e-mails
              (designação, alertas) para essa pessoa</b> — peça que se cadastre em "Solicitar acesso",
              com o mesmo e-mail do contrato, e aprove em Usuários.
            </p>
            <div className="space-y-3">
              {contratosComFiscalSemUsuario.map(({ contrato, titularSemUsuario, suplenteSemUsuario }) => (
                <div key={contrato.id} className="p-4 rounded-lg border bg-white border-gray-200 flex justify-between items-center">
                  <div>
                    <h4 className="text-sm font-bold text-gray-900">
                      Contrato {contrato.numero} — {contrato.empresa}
                    </h4>
                    {titularSemUsuario && (
                      <p className="text-xs text-red-700 mt-1">
                        Fiscal Titular: {contrato.fiscalTitular || '(sem nome)'} — {contrato.fiscalEmail || 'sem e-mail cadastrado'}
                      </p>
                    )}
                    {suplenteSemUsuario && (
                      <p className="text-xs text-red-700 mt-1">
                        Fiscal Suplente: {contrato.fiscalSuplente || '(sem nome)'} — {contrato.fiscalSuplenteEmail || 'sem e-mail cadastrado'}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(`/sistema/gestao-contratos/${contrato.id}/editar`)}
                    className="px-4 py-2 rounded text-sm font-medium border bg-white text-red-700 border-red-300 hover:bg-red-50 whitespace-nowrap"
                  >
                    Corrigir Contrato
                  </button>
                </div>
              ))}
              {contratosComFiscalSemUsuario.length === 0 && (
                <div className="text-center py-8 text-gray-500">
                  Todos os fiscais cadastrados nos contratos correspondem a um usuário ativo.
                </div>
              )}
            </div>
            </div>
          </div>
        )}
      </div>

      {contratoModalAtivo && (
        <ExecucaoModal
          contrato={contratoModalAtivo}
          execucoes={execucoes.filter((e) => e.contratoId === contratoModalAtivo.id)}
          ocorrencias={ocorrencias.filter((o) => o.contratoId === contratoModalAtivo.id)}
          aditivos={aditivos.filter((a) => a.contratoId === contratoModalAtivo.id)}
          comOcorrencias
          comAditivos={isMasterOrGestao}
          onAddExecucao={async (execucao) => {
            const novoSaldo = await addExecucao(execucao);
            await pushSaldoNaPlanilha(contratoModalAtivo, novoSaldo);
          }}
          onAddOcorrencia={({ descricao, tipo }) =>
            addOcorrencia({
              contratoId: contratoModalAtivo.id,
              descricao,
              tipo,
              data: new Date().toISOString(),
              registradoPorId: usuarioAtual?.id ?? '',
              registradoPorNome: usuarioAtual?.nome ?? '',
            })
          }
          onAddAditivo={async (dados) => {
            const atualizacao = await addAditivo({
              ...dados,
              contratoId: contratoModalAtivo.id,
              registradoPorId: usuarioAtual?.id ?? '',
              registradoPorNome: usuarioAtual?.nome ?? '',
            });
            if (Object.keys(atualizacao).length > 0) {
              await pushSaldoNaPlanilha(contratoModalAtivo, atualizacao);
            }
          }}
          onAnexarTermo={anexarTermoAditivo}
          onFechar={() => setContratoSelecionado(null)}
        />
      )}
      {categoriasModalAberto && (
        <AplicarCategoriasModal
          contratos={contratos}
          onFechar={() => setCategoriasModalAberto(false)}
          onAplicar={(id, categoria) => updateContrato(id, { categoria })}
        />
      )}
    </div>
  );
}
