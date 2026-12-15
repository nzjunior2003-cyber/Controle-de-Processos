import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Download, Filter, PlusCircle, Search } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useMilitares } from '../../hooks/useMilitares';
import FiltroAno from '../../components/contratos/FiltroAno';
import ExecucaoModal from '../../components/contratos/ExecucaoModal';
import { pushSaldoNaPlanilha } from '../../lib/saldoPlanilha';
import {
  calcularStatusContrato,
  extrairAnosDisponiveis,
  filtrarContratosPorAno,
  linhasCsvContratos,
} from '../../lib/contratos';
import { exportarCsv } from '../../lib/exportarCsv';
import { RITO_ADESAO_ARP, RITO_GERENCIADOR_ARP, RITO_PARTICIPE_ARP } from '../../lib/ritosProcessuais';
import type {
  PortariaFiscal,
  ProcedimentoLicitatorio,
  ProcessoSancionatorio,
} from '../../types';
import {
  MENU_ABAS,
  filtroModalidade,
  isAbaProcedimento,
  modalidadePadrao,
  rotuloNovoRegistro,
  type AbaContratos,
  type RegistroFormData,
} from './abas';
import TabelaContratos from './TabelaContratos';
import TabelaProcedimentos from './TabelaProcedimentos';
import TabelaSancionatorios from './TabelaSancionatorios';
import TabelaPortarias from './TabelaPortarias';
import RegistroModal from './RegistroModal';
import AditivoArpModal from './AditivoArpModal';
import AlterarFiscaisModal from './AlterarFiscaisModal';
import ApostilamentoModal from './ApostilamentoModal';
import { limparClassificacoes } from '../../lib/orcamento';
import { criarBuscaVinculada } from '../../lib/buscaVinculada';

export default function ContratosArps() {
  const {
    processos,
    pcas,
    usuarioAtual,
    contratos,
    aditivos,
    addAditivo,
    execucoes,
    ocorrencias,
    addExecucao,
    procedimentos,
    sancionatorios,
    portarias,
    addProcedimento,
    updateProcedimento,
    addSancionatorio,
    updateSancionatorio,
    addPortaria,
    updatePortaria,
    aditivosArp,
    addAditivoArp,
    anexarTermoAditivoArp,
    apostilamentos,
    addApostilamento,
  } = useApp();
  const { militares } = useMilitares();
  const navigate = useNavigate();

  const [busca, setBusca] = useState('');
  const [filtroAno, setFiltroAno] = useState<number | null>(null);
  const [abaAtiva, setAbaAtiva] = useState<AbaContratos>('contratos');
  const [modalOpen, setModalOpen] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [formData, setFormData] = useState<RegistroFormData>({});
  const [contratoAditivosId, setContratoAditivosId] = useState<string | null>(null);
  const [procedimentoAditivosId, setProcedimentoAditivosId] = useState<string | null>(null);
  const [contratoApostilaId, setContratoApostilaId] = useState<string | null>(null);
  const [contratoFiscaisId, setContratoFiscaisId] = useState<string | null>(null);

  const isMasterOrContratos =
    usuarioAtual?.perfil === 'master' || usuarioAtual?.perfil === 'contratos';

  // Sempre a versão mais atual do contrato aberto (reflete na hora um
  // aditivo recém lançado, sem precisar fechar e reabrir o modal).
  const contratoAditivos = useMemo(() => {
    const contrato = contratos.find((c) => c.id === contratoAditivosId);
    return contrato ? calcularStatusContrato(contrato) : null;
  }, [contratos, contratoAditivosId]);

  // Sempre a versão mais atual da ata/contrato aberto no modal (reflete na hora o que acabou de ser registrado).
  const procedimentoAditivos = procedimentos.find((p) => p.id === procedimentoAditivosId) ?? null;
  const contratoApostila = contratos.find((c) => c.id === contratoApostilaId) ?? null;
  const contratoFiscais = contratos.find((c) => c.id === contratoFiscaisId) ?? null;
  // Dotação em vigor: a do contrato (se um apostilamento já a trocou) ou a lançada no processo de origem.
  const dotacoesDoContrato = (contrato: (typeof contratos)[number]) =>
    contrato.dotacoes_orcamentarias?.length
      ? contrato.dotacoes_orcamentarias
      : limparClassificacoes(processos.find((p) => p.numero_processo === contrato.pae)?.dotacoes_orcamentarias ?? []);

  const getPcaTitleByProcesso = (numeroProcesso: string) => {
    const processo = processos.find((p) => p.numero_processo === numeroProcesso);
    if (processo?.pca_id) {
      return pcas.find((p) => p.id === processo.pca_id)?.codigo_pca ?? null;
    }
    return null;
  };

  /**
   * Procedimentos derivados automaticamente dos processos cujo rito é uma
   * modalidade licitatória e que ainda não têm registro próprio.
   */
  const autoProcedimentos = useMemo<ProcedimentoLicitatorio[]>(
    () =>
      processos
        .filter((p) => {
          if (procedimentos.some((proc) => proc.pae === p.numero_processo)) return false;
          return (
            p.rito_processual === RITO_ADESAO_ARP ||
            p.rito_processual === RITO_PARTICIPE_ARP ||
            !!p.rito_processual?.includes('Pregão') ||
            !!p.rito_processual?.includes('Dispensa') ||
            !!p.rito_processual?.includes('Inexigibilidade')
          );
        })
        .map((p) => {
          let modalidade = '';
          if (p.rito_processual === RITO_ADESAO_ARP) modalidade = 'Adesão';
          else if (p.rito_processual === RITO_PARTICIPE_ARP) modalidade = 'Partícipe';
          else if (p.rito_processual?.includes('Pregão')) modalidade = 'Pregão Eletrônico';
          else if (p.rito_processual?.includes('Dispensa')) modalidade = 'Dispensa';
          else if (p.rito_processual?.includes('Inexigibilidade')) modalidade = 'Inexigibilidade';

          return {
            id: `auto-${p.id}`,
            pae: p.numero_processo,
            numero: 'Aguardando',
            modalidade,
            objeto: p.objeto,
            fase: 'Pendente',
            dataPublicacao: '-',
            previsaoAbertura: '-',
            isAuto: true,
            // Espelhados do processo de origem (Apoio e Suprimento) — só
            // preenchidos pra Adesão à ARP; evita redigitar a mesma
            // informação em Contratos e ARP's.
            ...(p.orgaoGerenciadorArp ? { orgaoGerenciador: p.orgaoGerenciadorArp } : {}),
            ...(p.fornecedorArp ? { fornecedor: p.fornecedorArp } : {}),
          };
        }),
    [processos, procedimentos],
  );

  const todosProcedimentos = useMemo(
    () => [...procedimentos, ...autoProcedimentos],
    [procedimentos, autoProcedimentos],
  );

  // Busca que atravessa os módulos: achar por processo, fornecedor, objeto, fiscal ou nº do contrato/ata.
  const buscaVinculada = useMemo(
    () => criarBuscaVinculada({ processos, contratos, procedimentos: todosProcedimentos }),
    [processos, contratos, todosProcedimentos],
  );

  const filtrarProcedimentos = (tipoModalidade: string) => {
    const termo = busca.toLowerCase();
    return todosProcedimentos.filter(
      (p) =>
        (p.modalidade ?? '').toLowerCase().includes(tipoModalidade.toLowerCase()) &&
        ((p.modalidade ?? '').toLowerCase().includes(termo) ||
          (p.numero ?? '').includes(busca) ||
          (p.objeto ?? '').toLowerCase().includes(termo) ||
          (p.pae ?? '').includes(busca) ||
          buscaVinculada.procedimentos([p], busca).length > 0),
    );
  };

  const contratosFiltrados = filtrarContratosPorAno(buscaVinculada.contratos(contratos, busca), filtroAno);
  const anosDisponiveis = useMemo(() => extrairAnosDisponiveis(contratos), [contratos]);
  const pregoesFiltrados = filtrarProcedimentos('Pregão');
  const inexigibilidadesFiltradas = filtrarProcedimentos('Inexigibilidade');
  const dispensasFiltradas = filtrarProcedimentos('Dispensa');
  const adesoesFiltradas = filtrarProcedimentos('Adesão');
  const gerenciadorFiltradas = filtrarProcedimentos('Gerenciador');
  // Processos de rito Gerenciador da ARP que ainda não indicaram a ata do Órgão que utilizam.
  const processosSemAta = processos.filter((p) => p.rito_processual === RITO_GERENCIADOR_ARP && !p.arpUtilizada?.arpId);
  const participesFiltradas = filtrarProcedimentos('Partícipe');

  const sancionatoriosFiltrados = sancionatorios.filter((s) => {
    const termo = busca.toLowerCase();
    return (
      (s.empresa ?? '').toLowerCase().includes(termo) ||
      (s.processo ?? '').includes(busca) ||
      (s.motivo ?? '').toLowerCase().includes(termo) ||
      (s.fase ?? '').toLowerCase().includes(termo)
    );
  });

  const portariasFiltradas = portarias.filter((p) => {
    const termo = busca.toLowerCase();
    return (
      (p.empresa ?? '').toLowerCase().includes(termo) ||
      (p.contrato ?? '').includes(busca) ||
      (p.fiscalTitular ?? '').toLowerCase().includes(termo) ||
      (p.portaria ?? '').includes(busca)
    );
  });

  const contadores: Record<AbaContratos, number> = {
    contratos: contratosFiltrados.length,
    pregoes: pregoesFiltrados.length,
    inexigibilidades: inexigibilidadesFiltradas.length,
    dispensas: dispensasFiltradas.length,
    adesoes: adesoesFiltradas.length,
    gerenciador: gerenciadorFiltradas.length,
    participe: participesFiltradas.length,
    sancionatorios: sancionatoriosFiltrados.length,
    portarias: portariasFiltradas.length,
  };

  const abrirNovoRegistro = () => {
    setFormData(
      abaAtiva === 'portarias'
        ? { portaria: `00${Math.floor(Math.random() * 10) + 1}/${new Date().getFullYear()}-DP` }
        : {},
    );
    setModalOpen(true);
  };

  const abrirEdicao = (
    item: ProcedimentoLicitatorio | ProcessoSancionatorio | PortariaFiscal,
  ) => {
    setFormData({ ...item });
    setModalOpen(true);
  };

  const handleSalvarRegistro = async () => {
    setSalvando(true);
    try {
      const { id, isAuto: _isAuto, ...dados } = formData;
      // Registros automáticos (derivados de processos) ainda não existem no
      // Firestore: salvar cria um registro próprio.
      const idExistente = typeof id === 'string' && !id.startsWith('auto-') ? id : null;

      if (abaAtiva === 'sancionatorios') {
        const sancionatorio = {
          processo: dados.processo ?? '',
          empresa: dados.empresa ?? '',
          motivo: dados.motivo ?? '',
          fase: dados.fase ?? '',
          dataAbertura: dados.dataAbertura ?? new Date().toISOString().split('T')[0],
        };
        if (idExistente) await updateSancionatorio(idExistente, sancionatorio);
        else await addSancionatorio(sancionatorio);
      } else if (abaAtiva === 'portarias') {
        const portaria = {
          ...dados,
          portaria: dados.portaria ?? '',
          contrato: dados.contrato ?? '',
          empresa: dados.empresa ?? '',
          fiscalTitular: dados.fiscalTitular ?? '',
          dataPublicacao: dados.dataPublicacao ?? new Date().toISOString().split('T')[0],
        } as Omit<PortariaFiscal, 'id'>;
        if (idExistente) await updatePortaria(idExistente, portaria);
        else await addPortaria(portaria);
      } else {
        const processoVinculado = processos.find((p) => p.numero_processo === dados.pae);
        const procedimento = {
          ...dados,
          pae: dados.pae ?? '',
          numero: dados.numero || dados.numeroContrato || 'Aguardando',
          modalidade: dados.modalidade || modalidadePadrao(abaAtiva),
          objeto: dados.objeto || processoVinculado?.objeto || 'Objeto não informado',
          fase: dados.fase ?? 'Pendente',
          dataPublicacao: dados.dataPublicacao ?? '-',
          previsaoAbertura: dados.previsaoAbertura ?? '-',
        } as Omit<ProcedimentoLicitatorio, 'id'>;
        if (idExistente) await updateProcedimento(idExistente, procedimento);
        else await addProcedimento(procedimento);
      }

      setModalOpen(false);
      setFormData({});
    } catch (erro) {
      console.error(erro);
      alert(
        'Não foi possível salvar o registro: ' +
          (erro instanceof Error ? erro.message : String(erro)),
      );
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Contratos e ARP&apos;s</h1>
          <p className="mt-1 text-sm text-gray-500">
            Gestão de contratos, atas de registro de preços e partícipes.
          </p>
        </div>
        {abaAtiva === 'contratos' && isMasterOrContratos && (
          <button
            onClick={() => navigate('/sistema/gestao-contratos/novo')}
            className="inline-flex items-center px-4 py-2 border border-transparent shadow-sm text-sm font-medium rounded-md text-white bg-red-700 hover:bg-red-800"
          >
            <PlusCircle className="-ml-1 mr-2 h-5 w-5" />
            Novo Contrato
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        {MENU_ABAS.map((item) => {
          const Icone = item.icone;
          const isAtivo = abaAtiva === item.id;

          return (
            <div
              key={item.id}
              onClick={() => setAbaAtiva(item.id)}
              className={`bg-white px-3 py-2 rounded-lg border shadow-sm border-l-[3px] ${item.borderLClass} cursor-pointer transition-colors relative ${
                isAtivo
                  ? `ring-1 ${item.ringClass} ${item.bgClass} ${item.borderClass}`
                  : 'border-gray-200 hover:bg-gray-50'
              }`}
            >
              <div className="flex flex-col justify-between h-full">
                <div className="flex items-center justify-between mb-0.5">
                  <span
                    className={`text-[10px] font-semibold uppercase tracking-wide leading-tight line-clamp-2 ${isAtivo ? item.textThemeClass : 'text-gray-500'}`}
                    title={item.nome}
                  >
                    {item.nome}
                  </span>
                  <Icone className={`h-4 w-4 flex-shrink-0 ${isAtivo ? item.textClass : 'text-gray-400'}`} />
                </div>
                <span className={`text-lg font-bold leading-tight ${isAtivo ? item.textNumClass : 'text-gray-900'}`}>
                  {contadores[item.id]}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex-1 space-y-4">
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
              placeholder="Pesquisar..."
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {abaAtiva === 'contratos' ? (
              <>
                <FiltroAno anos={anosDisponiveis} valor={filtroAno} onChange={setFiltroAno} />
                <button
                  type="button"
                  onClick={() => {
                    const { colunas, linhas } = linhasCsvContratos(contratosFiltrados);
                    exportarCsv('contratos', colunas, linhas);
                  }}
                  title="Exporta os contratos filtrados nesta tela em CSV"
                  className="inline-flex items-center px-3 py-2 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50"
                >
                  <Download className="-ml-1 mr-2 h-5 w-5 text-gray-400" />
                  Exportar CSV
                </button>
              </>
            ) : (
              <button className="inline-flex items-center px-3 py-2 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50">
                <Filter className="-ml-1 mr-2 h-5 w-5 text-gray-400" />
                Filtros
              </button>
            )}
            {abaAtiva !== 'contratos' && isMasterOrContratos && (
              <button
                onClick={abrirNovoRegistro}
                className="inline-flex items-center px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-red-700 hover:bg-red-800"
              >
                <PlusCircle className="-ml-1 mr-2 h-5 w-5" />
                {rotuloNovoRegistro(abaAtiva)}
              </button>
            )}
          </div>
        </div>

        <div className="bg-white shadow-sm rounded-lg border border-gray-200 overflow-hidden">
          {abaAtiva === 'contratos' && (
            <TabelaContratos
              dados={contratosFiltrados}
              onEditar={
                isMasterOrContratos
                  ? (contrato) => navigate(`/sistema/gestao-contratos/${contrato.id}/editar`)
                  : undefined
              }
              onAditivos={isMasterOrContratos ? (contrato) => setContratoAditivosId(contrato.id) : undefined}
              onApostilamento={isMasterOrContratos ? (contrato) => setContratoApostilaId(contrato.id) : undefined}
              onFiscais={isMasterOrContratos ? (contrato) => setContratoFiscaisId(contrato.id) : undefined}
              procedimentos={procedimentos}
            />
          )}

          {abaAtiva === 'gerenciador' && processosSemAta.length > 0 && (
            <details className="mx-4 mt-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <summary className="cursor-pointer font-medium">
                {processosSemAta.length} processo(s) de rito Gerenciador da ARP ainda sem ata vinculada
              </summary>
              <p className="mt-2 text-xs">Escolha a ata do Órgão na edição de cada processo, para o consumo entrar no saldo da ata.</p>
              <ul className="mt-2 space-y-1 text-xs">
                {processosSemAta.map((p) => (
                  <li key={p.id}>
                    <Link to={`/sistema/processos/${p.id}/editar`} className="font-medium text-red-700 hover:underline">
                      PAE {p.numero_processo}
                    </Link>{' '}
                    — {p.objeto}
                  </li>
                ))}
              </ul>
            </details>
          )}

          {isAbaProcedimento(abaAtiva) && (
            <TabelaProcedimentos
              dados={filtrarProcedimentos(filtroModalidade(abaAtiva))}
              getPcaTitleByProcesso={getPcaTitleByProcesso}
              podeEditar={isMasterOrContratos}
              onEditar={abrirEdicao}
              contratos={contratos}
              processos={processos}
              onAditivos={(proc) => setProcedimentoAditivosId(proc.id)}
              aditivosArp={aditivosArp}
            />
          )}

          {abaAtiva === 'sancionatorios' && (
            <TabelaSancionatorios
              dados={sancionatoriosFiltrados}
              podeEditar={isMasterOrContratos}
              onEditar={abrirEdicao}
            />
          )}

          {abaAtiva === 'portarias' && (
            <TabelaPortarias
              dados={portariasFiltradas}
              podeEditar={isMasterOrContratos}
              onEditar={abrirEdicao}
            />
          )}
        </div>
      </div>

      {modalOpen && (
        <RegistroModal
          abaAtiva={abaAtiva}
          formData={formData}
          setFormData={setFormData}
          processos={processos}
          pcas={pcas}
          portarias={portarias}
          militares={militares}
          contratos={contratos}
          aditivosArp={aditivosArp}
          onAbrirAditivos={(id) => setProcedimentoAditivosId(id)}
          salvando={salvando}
          onFechar={() => setModalOpen(false)}
          onSalvar={handleSalvarRegistro}
        />
      )}

      {procedimentoAditivos && (
        <AditivoArpModal
          procedimento={procedimentoAditivos}
          aditivos={aditivosArp.filter((a) => a.procedimentoId === procedimentoAditivos.id)}
          onAdicionar={(dados) =>
            addAditivoArp({
              ...dados,
              procedimentoId: procedimentoAditivos.id,
              registradoPorId: usuarioAtual?.id ?? '',
              registradoPorNome: usuarioAtual?.nome ?? '',
            })
          }
          onAnexarTermo={anexarTermoAditivoArp}
          onFechar={() => setProcedimentoAditivosId(null)}
        />
      )}

      {contratoFiscais && (
        <AlterarFiscaisModal key={contratoFiscais.id} contrato={contratoFiscais} onFechar={() => setContratoFiscaisId(null)} />
      )}

      {contratoApostila && (
        <ApostilamentoModal
          contrato={contratoApostila}
          apostilamentos={apostilamentos.filter((a) => a.contratoId === contratoApostila.id)}
          dotacoesAtuais={dotacoesDoContrato(contratoApostila)}
          onAdicionar={(dados) =>
            addApostilamento({
              ...dados,
              contratoId: contratoApostila.id,
              registradoPorId: usuarioAtual?.id ?? '',
              registradoPorNome: usuarioAtual?.nome ?? '',
            })
          }
          onFechar={() => setContratoApostilaId(null)}
        />
      )}

      {contratoAditivos && (
        <ExecucaoModal
          contrato={contratoAditivos}
          execucoes={execucoes.filter((e) => e.contratoId === contratoAditivos.id)}
          ocorrencias={ocorrencias.filter((o) => o.contratoId === contratoAditivos.id)}
          aditivos={aditivos.filter((a) => a.contratoId === contratoAditivos.id)}
          comAditivos
          somenteAditivos
          onAddExecucao={async (execucao) => {
            const novoSaldo = await addExecucao(execucao);
            await pushSaldoNaPlanilha(contratoAditivos, novoSaldo);
          }}
          onAddAditivo={async (dados) => {
            const atualizacao = await addAditivo({
              ...dados,
              contratoId: contratoAditivos.id,
              registradoPorId: usuarioAtual?.id ?? '',
              registradoPorNome: usuarioAtual?.nome ?? '',
            });
            if (Object.keys(atualizacao).length > 0) {
              await pushSaldoNaPlanilha(contratoAditivos, atualizacao);
            }
          }}
          onFechar={() => setContratoAditivosId(null)}
        />
      )}
    </div>
  );
}
