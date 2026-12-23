import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { ArrowLeft, FileCheck2, RotateCcw, Save } from 'lucide-react';
import { differenceInDays } from 'date-fns';
import { PcaAutocomplete } from '../components/PcaAutocomplete';
import { useEtapasPorRito } from '../hooks/useEtapasPorRito';
import { ID_PLANILHA_PROCESSOS } from '../lib/csv';
import { normalizarRito, RITO_ADESAO_ARP, RITO_GERENCIADOR_ARP } from '../lib/ritosProcessuais';
import UsoDeAtaGerenciador from '../components/processo/UsoDeAtaGerenciador';
import type { ArpUtilizada } from '../types';
import { encontrarObjetosSemelhantes, type CandidatoObjeto } from '../lib/correspondenciaTexto';
import { dataInputParaIso, paraDataInput } from '../lib/dataFormulario';
import { iniciarAutorizacaoGoogle } from '../lib/autorizacaoGoogle';
import { getAccessToken, googleSignIn, initAuth } from '../lib/googleAuth';
import { sincronizarProcessoNaPlanilha } from '../lib/sheetsService';
import { ehItemDotacaoOrcamentaria, limparClassificacoes } from '../lib/orcamento';
import DotacaoOrcamentariaEditor from '../components/processo/DotacaoOrcamentariaEditor';
import { AdicionarEtapa, BotaoExcluirEtapa } from '../components/processo/ControlesChecklistMaster';
import CampoUnidadeDemandante from '../components/ui/CampoUnidadeDemandante';
import type { ClassificacaoOrcamentaria } from '../types';
import { MENSAGEM_FONTE_PRD, MENSAGEM_PRD_INVALIDO, fonteIndefinida, normalizarPrd, prdDuplicado } from '../lib/prds';
import {
  OPCOES_FONTE_PROCESSO,
  OPCOES_NATUREZA_DESPESA,
  mudouAlemDoAndamento,
  processoParaDadosPlanilha,
  SUBFASE_CONTRATADO,
} from '../lib/planilhaProcessos';

const MODALIDADES_ARP = ['Adesão', 'Partícipe'];

export default function NovoProcesso() {
  const { id } = useParams<{ id: string }>();
  const { addProcesso, updateProcesso, processos, pcas, irps, procedimentos, contratos, usuarioAtual, prds, empenhos, addUnidadeDemandante } = useApp();
  const navigate = useNavigate();
  const etapasPorRito = useEtapasPorRito();

  useEffect(() => {
    const cancelar = initAuth();
    return () => cancelar();
  }, []);

  const emEdicao = !!id;
  const processo = id ? processos.find((p) => p.id === id) : undefined;
  const pcaVinculado = processo?.pca_id ? pcas.find((p) => p.id === processo.pca_id) : undefined;

  // Quantos processos (além do que está sendo editado, se for o caso) já
  // apontam pra cada item do PCA — um mesmo item pode atender a mais de um
  // processo de contratação, então isso é só um indicativo, não um bloqueio.
  const contagemVinculosPca = processos.reduce<Record<string, number>>((contagem, p) => {
    if (p.pca_id && p.id !== processo?.id) {
      contagem[p.pca_id] = (contagem[p.pca_id] ?? 0) + 1;
    }
    return contagem;
  }, {});

  const [numeroProcesso, setNumeroProcesso] = useState(processo?.numero_processo ?? '');
  const [objeto, setObjeto] = useState(processo?.objeto ?? '');
  const [descricao, setDescricao] = useState(processo?.descricao ?? '');
  const [unidadeDemandante, setUnidadeDemandante] = useState(processo?.unidade_demandante ?? '');
  const [pcaId, setPcaId] = useState(processo?.pca_id ?? '');
  const [pcaSearchText, setPcaSearchText] = useState(
    pcaVinculado ? `${pcaVinculado.codigo_pca} - ${pcaVinculado.objeto_pca}` : '',
  );

  const [ritoProcessual, setRitoProcessual] = useState(normalizarRito(processo?.rito_processual) ?? '');
  const [checklistLocal, setChecklistLocal] = useState<string[]>(processo?.checklist_rito ?? []);
  const [dotacoesLocal, setDotacoesLocal] = useState<ClassificacaoOrcamentaria[]>(
    processo?.dotacoes_orcamentarias?.length ? processo.dotacoes_orcamentarias : [{}],
  );
  const [orgaoGerenciadorArp, setOrgaoGerenciadorArp] = useState(processo?.orgaoGerenciadorArp ?? '');
  const [fornecedorArp, setFornecedorArp] = useState(processo?.fornecedorArp ?? '');
  // Atas do Órgão (CBMPA gerenciador) que o processo de rito Gerenciador pode utilizar.
  const atasDoOrgao = useMemo(
    () => procedimentos.filter((p) => !p.isAuto && (p.modalidade ?? '').toLowerCase().includes('gerenciador')),
    [procedimentos],
  );
  const [arpUtilizada, setArpUtilizada] = useState<ArpUtilizada | null>(processo?.arpUtilizada ?? null);
  const [naturezaDespesa, setNaturezaDespesa] = useState(processo?.natureza_despesa ?? '');
  const [fonte, setFonte] = useState(processo?.fonte ?? '');
  const [prd, setPrd] = useState(processo?.prd ?? '');
  const [prdValidade, setPrdValidade] = useState(processo?.prd_validade ? processo.prd_validade.split('T')[0] : '');
  const [valorPrd, setValorPrd] = useState(processo?.valor_prd != null ? String(processo.valor_prd) : '');
  const [valorEstimado, setValorEstimado] = useState(
    processo?.valor_estimado != null ? String(processo.valor_estimado) : '',
  );
  const [salvando, setSalvando] = useState(false);
  const [marcandoContratado, setMarcandoContratado] = useState(false);

  // Candidatos a "já existe IRP/ARP pra esse objeto" — IRPs em que já
  // manifestamos interesse/aderimos, e ARPs (Adesão/Partícipe) ainda
  // vigentes. Comparados por similaridade de texto livre (item 17).
  const candidatosObjeto = useMemo<CandidatoObjeto<{ tipo: 'IRP' | 'ARP'; rotulo: string }>[]>(() => {
    const hoje = new Date();
    const doIrps = irps
      .filter((irp) => irp.status === 'aderida' || irp.status === 'manifestado_interesse')
      .map((irp) => ({ item: { tipo: 'IRP' as const, rotulo: `IRP ${irp.numeroIrp} (${irp.orgaoGerenciador})` }, objeto: irp.objeto }));

    const doProcedimentos = procedimentos
      .filter((p) => MODALIDADES_ARP.includes(p.modalidade))
      .filter((p) => !p.vigenciaArp || new Date(p.vigenciaArp) >= hoje)
      .map((p) => ({ item: { tipo: 'ARP' as const, rotulo: `ARP ${p.numero} (${p.orgaoGerenciador || p.modalidade})` }, objeto: p.objeto }));

    return [...doIrps, ...doProcedimentos];
  }, [irps, procedimentos]);

  const [correspondenciasObjeto, setCorrespondenciasObjeto] = useState<{ tipo: 'IRP' | 'ARP'; rotulo: string }[]>([]);

  useEffect(() => {
    const temporizador = setTimeout(() => {
      const encontrados = encontrarObjetosSemelhantes(objeto, candidatosObjeto).map((r) => r.item);
      setCorrespondenciasObjeto(encontrados);
    }, 500);
    return () => clearTimeout(temporizador);
  }, [objeto, candidatosObjeto]);

  const jaContratadoAditivado = (processo?.subfase_processo ?? '').toUpperCase().includes('CONTRATADO');

  const sincronizarSubfaseNaPlanilha = async (subfase: string) => {
    if (!processo) return;
    let googleToken = await getAccessToken();
    if (!googleToken) {
      const resultado = await googleSignIn();
      googleToken = resultado?.accessToken ?? null;
    }
    if (!googleToken) {
      alert(
        'Situação atualizada no sistema, mas não foi possível conectar ao Google para ' +
          'replicar na planilha automaticamente. Atualize a coluna Q manualmente ou tente de novo depois.',
      );
      return;
    }

    const linha = await sincronizarProcessoNaPlanilha(
      googleToken,
      ID_PLANILHA_PROCESSOS,
      { ...processoParaDadosPlanilha(processo), subfase_processo: subfase },
      processo.planilha_linha,
    );
    if (linha !== processo.planilha_linha) {
      await updateProcesso(processo.id, { planilha_linha: linha });
    }
  };

  // Marca a Subfase do Processo (coluna Q da planilha) com o valor
  // "CONTRATADO" — a mesma opção já existente no menu suspenso da
  // planilha — e o status "Contratado/Aditivado" no app. Representa o
  // fim da fase de Instrução (que vai da abertura até a publicação do
  // contrato) e a passagem pra fase de Gestão do Contrato. Guarda o
  // status/fase/subfase anteriores pra permitir desmarcar depois (ver
  // handleDesmarcarContratadoAditivado).
  const handleMarcarContratadoAditivado = async () => {
    if (!processo) return;
    setMarcandoContratado(true);
    try {
      await updateProcesso(processo.id, {
        statusAnterior: processo.status,
        faseAnterior: processo.fase_processo ?? '',
        subfaseAnterior: processo.subfase_processo ?? '',
        subfase_processo: SUBFASE_CONTRATADO,
        status: 'contratado_aditivado',
      });
      await sincronizarSubfaseNaPlanilha(SUBFASE_CONTRATADO);
    } catch (erro) {
      alert(
        'Não foi possível atualizar a situação do processo: ' +
          (erro instanceof Error ? erro.message : String(erro)),
      );
    } finally {
      setMarcandoContratado(false);
    }
  };

  const handleDesmarcarContratadoAditivado = async () => {
    if (!processo) return;
    setMarcandoContratado(true);
    try {
      const subfaseRestaurada = processo.subfaseAnterior ?? '';
      await updateProcesso(processo.id, {
        status: processo.statusAnterior ?? 'em_andamento',
        fase_processo: processo.faseAnterior ?? '',
        subfase_processo: subfaseRestaurada,
      });
      await sincronizarSubfaseNaPlanilha(subfaseRestaurada);
    } catch (erro) {
      alert(
        'Não foi possível reverter a situação do processo: ' +
          (erro instanceof Error ? erro.message : String(erro)),
      );
    } finally {
      setMarcandoContratado(false);
    }
  };

  const handleRitoChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const valor = e.target.value;
    setRitoProcessual(valor);
    setChecklistLocal([]); // Reset checklist on changing rito
  };

  const handleToggleChecklist = (item: string) => {
    setChecklistLocal(prev =>
      prev.includes(item) ? prev.filter(i => i !== item) : [...prev, item]
    );
  };

  const [andamento, setAndamento] = useState(processo?.andamento ?? '');

  const hoje = paraDataInput(new Date().toISOString());
  // Processo já cadastrado sem data fica em branco: sugerir hoje gravaria uma data de entrada falsa.
  const [dataEntrada, setDataEntrada] = useState(processo ? paraDataInput(processo.data_entrada) : hoje);

  const handleSalvar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!numeroProcesso || !objeto || !unidadeDemandante) return;

    // Trava: o mesmo PRD não pode ser inserido duas vezes (só confere quando o PRD é novo ou foi alterado).
    if (prd.trim() && prd.trim() !== (processo?.prd ?? '').trim()) {
      if (!normalizarPrd(prd)) {
        alert(MENSAGEM_PRD_INVALIDO);
        return;
      }
      if (fonteIndefinida(fonte)) {
        alert(MENSAGEM_FONTE_PRD + ' Escolha a "Fonte" do processo antes de informar o PRD.');
        return;
      }
      const contratoDoProcesso = contratos.find((c) => c.pae === numeroProcesso);
      const empenhosComFonte = empenhos.map((e) => ({ ...e, fonte: contratos.find((c) => c.id === e.contratoId)?.fonteRecurso }));
      const duplicado = prdDuplicado(
        prd,
        fonte,
        { prds, processos, empenhos: empenhosComFonte.filter((e) => e.contratoId !== contratoDoProcesso?.id), contratos },
        { ignorarProcessoId: id, doContratoId: contratoDoProcesso?.id, doProcessoId: id },
      );
      if (duplicado) {
        alert(duplicado);
        return;
      }
    }

    setSalvando(true);
    try {
      // Unidade nova (ou escrita de outro jeito): usa a grafia oficial e, se for nova, cadastra para todos.
      const unidadeOficial =
        processo && unidadeDemandante === processo.unidade_demandante
          ? unidadeDemandante
          : await addUnidadeDemandante(unidadeDemandante);
      const valorEstimadoNumero = valorEstimado ? Number(valorEstimado.replace(',', '.')) : undefined;

      const agoraIso = new Date().toISOString();
      // Nº de ordem (coluna A da planilha): processo novo continua a sequência.
      const proximaOrdem = processos.reduce((maior, p) => Math.max(maior, p.ordem ?? 0), 0) + 1;
      const dadosComuns = {
        numero_processo: numeroProcesso,
        objeto,
        descricao,
        unidade_demandante: unidadeOficial,
        pca_id: pcaId || '',
        rito_processual: ritoProcessual,
        checklist_rito: checklistLocal,
        dotacoes_orcamentarias: limparClassificacoes(dotacoesLocal),
        andamento,
        ...(andamento !== (processo?.andamento ?? '') ? { andamento_editado_em: agoraIso } : {}),
        ...(dataEntrada ? { data_entrada: dataInputParaIso(dataEntrada, processo?.data_entrada) } : {}),
        natureza_despesa: naturezaDespesa,
        fonte,
        valor_estimado: valorEstimadoNumero ?? 0,
        prd: prd.trim(),
        prd_validade: prdValidade ? new Date(prdValidade).toISOString() : '',
        valor_prd: valorPrd.trim() === '' ? 0 : Number(valorPrd.replace(',', '.')),
        ...(ritoProcessual === RITO_ADESAO_ARP
          ? { orgaoGerenciadorArp, fornecedorArp }
          : { orgaoGerenciadorArp: '', fornecedorArp: '' }),
        arpUtilizada: ritoProcessual === RITO_GERENCIADOR_ARP && arpUtilizada?.arpId ? arpUtilizada : null,
      };

      // Abre a autorização do Google logo após o clique (depois, o navegador bloqueia a janela),
      // mas grava no sistema sem esperar a resposta: a janela pode nunca ser respondida.
      // Se só o andamento mudou, nem abre: ele chega à planilha pela sincronização.
      const precisaDoGoogle =
        !processo || mudouAlemDoAndamento(processoParaDadosPlanilha(processo), processoParaDadosPlanilha(dadosComuns));
      const aguardarGoogle = precisaDoGoogle ? iniciarAutorizacaoGoogle() : null;

      let processoId: string;
      if (emEdicao && id) {
        await updateProcesso(id, dadosComuns);
        processoId = id;
      } else {
        processoId = await addProcesso({
          ...dadosComuns,
          demandante_id: usuarioAtual?.id || '',
          fase_atual_id: '1',
          ordem: proximaOrdem,
        });
      }

      const { token: googleToken, erro: erroGoogle } = aguardarGoogle
        ? await aguardarGoogle()
        : { token: await getAccessToken(), erro: null };
      if (!googleToken) {
        if (precisaDoGoogle) alert(
          'O processo foi salvo no sistema, mas não foi possível conectar ao Google para ' +
            'replicar na planilha automaticamente' +
            (erroGoogle instanceof Error ? `: ${erroGoogle.message}` : '.') +
            ' Adicione/atualize a linha manualmente ou tente sincronizar depois.',
        );
      } else {
        try {
          const linha = await sincronizarProcessoNaPlanilha(
            googleToken,
            ID_PLANILHA_PROCESSOS,
            {
              numero_processo: numeroProcesso,
              objeto,
              descricao,
              unidade_demandante: unidadeOficial,
              natureza_despesa: naturezaDespesa,
              fonte,
              valor_estimado: valorEstimadoNumero,
              rito_processual: ritoProcessual,
              andamento,
              data_entrada: dataEntrada ? dataInputParaIso(dataEntrada, processo?.data_entrada) : undefined,
              pca_id: pcaId,
              ordem: processo?.ordem ?? proximaOrdem,
            },
            processo?.planilha_linha,
          );
          // O que acabou de ir pra coluna S passa a ser o "retrato" da planilha (ver lib/andamentoProcesso.ts).
          await updateProcesso(processoId, {
            planilha_linha: linha,
            andamento_planilha: andamento,
            andamento_planilha_em: new Date().toISOString(),
          });
        } catch (erroPlanilha) {
          console.error('Erro ao gravar o processo na planilha:', erroPlanilha);
          if (precisaDoGoogle) alert(
            'O processo foi salvo no sistema, mas não foi possível gravá-lo na planilha automaticamente: ' +
              (erroPlanilha instanceof Error ? erroPlanilha.message : String(erroPlanilha)),
          );
        }
      }

      navigate(emEdicao ? `/sistema/processos/${processoId}` : '/sistema/aquisicoes');
    } catch (erro) {
      alert(
        'Não foi possível salvar o processo: ' +
          (erro instanceof Error ? erro.message : String(erro)),
      );
    } finally {
      setSalvando(false);
    }
  };

  if (usuarioAtual?.perfil !== 'master' && usuarioAtual?.perfil !== 'apoio') {
    return (
      <div className="p-8 text-center text-gray-500">
        Você não tem permissão para cadastrar ou editar processos.
      </div>
    );
  }

  if (emEdicao && !processo) {
    return <div className="p-6">Processo não encontrado.</div>;
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-center space-x-4">
        <button
          onClick={() => navigate(-1)}
          className="p-2 -ml-2 text-gray-400 hover:text-gray-500 rounded-full hover:bg-gray-100"
        >
          <ArrowLeft className="h-6 w-6" />
        </button>
        <div className="flex-1">
          <h1 className="text-2xl font-bold text-gray-900">
            {emEdicao ? `Editar Processo ${processo?.numero_processo}` : 'Novo Processo'}
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            {emEdicao
              ? 'Atualize os dados cadastrais do processo.'
              : 'Cadastre um novo processo administrativo de aquisição ou contração.'}
          </p>
        </div>
        {emEdicao && processo && (
          jaContratadoAditivado ? (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center px-3 py-1.5 rounded-md text-sm font-medium bg-purple-50 text-purple-700 border border-purple-200">
                <FileCheck2 className="-ml-1 mr-1.5 h-4 w-4" />
                Contratado/Aditivado
              </span>
              <button
                type="button"
                onClick={handleDesmarcarContratadoAditivado}
                disabled={marcandoContratado}
                title="Reverte pra situação anterior a marcar como Contratado/Aditivado"
                className="inline-flex items-center px-3 py-1.5 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RotateCcw className="-ml-1 mr-1.5 h-4 w-4" />
                {marcandoContratado ? 'Atualizando...' : 'Desmarcar'}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleMarcarContratadoAditivado}
              disabled={marcandoContratado}
              title="Marca o fim da fase de Instrução (abertura até a publicação do contrato) e o início da fase de Gestão do Contrato"
              className="inline-flex items-center px-3 py-1.5 border border-purple-200 shadow-sm text-sm font-medium rounded-md text-purple-700 bg-white hover:bg-purple-50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <FileCheck2 className="-ml-1 mr-1.5 h-4 w-4" />
              {marcandoContratado ? 'Atualizando...' : 'Marcar como Contratado/Aditivado'}
            </button>
          )
        )}
      </div>

      <div className="bg-white shadow-sm rounded-lg border border-gray-200">
        <form onSubmit={handleSalvar} className="p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="md:col-span-2">
              <label htmlFor="nOrdem" className="block text-sm font-medium text-gray-700">
                Nº de ordem
              </label>
              <input
                id="nOrdem"
                type="text"
                readOnly
                disabled
                value={emEdicao ? (processo?.ordem ?? '—') : processos.reduce((maior, p) => Math.max(maior, p.ordem ?? 0), 0) + 1}
                className="mt-1 block w-32 rounded-md border-gray-300 bg-gray-50 text-gray-700 sm:text-sm py-2 px-3 border font-semibold"
              />
              <p className="mt-1 text-xs text-gray-500">
                {emEdicao ? 'Número sequencial na planilha de processos.' : 'Gerado automaticamente, seguindo a sequência da planilha.'}
              </p>
            </div>
            <div>
              <label htmlFor="numeroProcesso" className="block text-sm font-medium text-gray-700">
                Número do Processo <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                id="numeroProcesso"
                required
                value={numeroProcesso}
                onChange={(e) => setNumeroProcesso(e.target.value)}
                className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border"
                placeholder="Ex: 2026/012345"
              />
            </div>

            <div>
              <label htmlFor="unidadeDemandante" className="block text-sm font-medium text-gray-700">
                Unidade Demandante <span className="text-red-500">*</span>
              </label>
              <CampoUnidadeDemandante id="unidadeDemandante" required valor={unidadeDemandante} onChange={setUnidadeDemandante} />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="pca" className="block text-sm font-medium text-gray-700 mb-1">
                Vincular PCA (Plano de Contratações Anual)
              </label>
              <PcaAutocomplete
                pcas={pcas}
                value={pcaSearchText}
                onChange={setPcaSearchText}
                onSelect={(pca) => setPcaId(pca.id)}
                placeholder="Digite a ordem, demandante ou descrição..."
                className="block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white"
                contagemVinculos={contagemVinculosPca}
              />
              <p className="mt-1 text-xs text-gray-500">
                Um mesmo item do PCA pode atender a mais de um processo — não há problema em
                selecionar um item já vinculado a outro processo, se este for outra contratação
                para a mesma necessidade.
              </p>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="ritoProcessual" className="block text-sm font-medium text-gray-700">Rito Processual</label>
              <select id="ritoProcessual" value={ritoProcessual} onChange={handleRitoChange} className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white">
                <option value="">Selecione um Rito...</option>
                {Object.keys(etapasPorRito).map(rito => (
                  <option key={rito} value={rito}>{rito}</option>
                ))}
              </select>

              {ritoProcessual && etapasPorRito[ritoProcessual] && (
                <div className="mt-4 p-4 border border-gray-200 rounded-md bg-gray-50">
                  <h4 className="text-sm font-medium text-gray-900 mb-2">Checklist Inicial:</h4>
                  <div className="space-y-2">
                    {etapasPorRito[ritoProcessual].map((item, idx) => (
                      <div key={idx} className="flex items-start">
                        <div className="flex items-center h-5">
                          <input
                            id={`check-novo-${idx}`}
                            type="checkbox"
                            checked={checklistLocal.includes(item)}
                            onChange={() => handleToggleChecklist(item)}
                            className="focus:ring-red-500 h-4 w-4 text-red-600 border-gray-300 rounded cursor-pointer"
                          />
                        </div>
                        <div className="ml-3 text-sm flex-1">
                          <label htmlFor={`check-novo-${idx}`} className={`font-medium cursor-pointer ${checklistLocal.includes(item) ? 'text-gray-400 line-through' : 'text-gray-700'}`}>
                            {item}
                          </label>
                          {ehItemDotacaoOrcamentaria(item) && checklistLocal.includes(item) && (
                            <DotacaoOrcamentariaEditor linhas={dotacoesLocal} onChange={setDotacoesLocal} />
                          )}
                        </div>
                        <BotaoExcluirEtapa rito={ritoProcessual} item={item} />
                      </div>
                    ))}
                  </div>
                  <AdicionarEtapa rito={ritoProcessual} />
                </div>
              )}

              {ritoProcessual === RITO_GERENCIADOR_ARP && (
                <UsoDeAtaGerenciador
                  atas={atasDoOrgao}
                  contratos={contratos}
                  processos={processos}
                  processoId={processo?.id}
                  valorEstimado={valorEstimado}
                  valor={arpUtilizada}
                  onChange={setArpUtilizada}
                />
              )}

              {ritoProcessual === RITO_ADESAO_ARP && (
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="orgaoGerenciadorArp" className="block text-sm font-medium text-gray-700">
                      Órgão Gerenciador da ARP
                    </label>
                    <input
                      id="orgaoGerenciadorArp"
                      type="text"
                      value={orgaoGerenciadorArp}
                      onChange={(e) => setOrgaoGerenciadorArp(e.target.value)}
                      className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border"
                    />
                  </div>
                  <div>
                    <label htmlFor="fornecedorArp" className="block text-sm font-medium text-gray-700">
                      Fornecedor
                    </label>
                    <input
                      id="fornecedorArp"
                      type="text"
                      value={fornecedorArp}
                      onChange={(e) => setFornecedorArp(e.target.value)}
                      className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border"
                    />
                  </div>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="naturezaDespesa" className="block text-sm font-medium text-gray-700">Natureza de Despesa</label>
              <select
                id="naturezaDespesa"
                value={naturezaDespesa}
                onChange={(e) => setNaturezaDespesa(e.target.value)}
                className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white"
              >
                <option value="">Selecione...</option>
                {OPCOES_NATUREZA_DESPESA.map((opcao) => (
                  <option key={opcao} value={opcao}>{opcao}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="fonte" className="block text-sm font-medium text-gray-700">Fonte</label>
              <select
                id="fonte"
                value={fonte}
                onChange={(e) => setFonte(e.target.value)}
                className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white"
              >
                <option value="">Selecione...</option>
                {OPCOES_FONTE_PROCESSO.map((opcao) => (
                  <option key={opcao} value={opcao}>{opcao}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="prd" className="block text-sm font-medium text-gray-700">PRD</label>
              <input
                id="prd"
                type="text"
                value={prd}
                onChange={(e) => setPrd(e.target.value)}
                placeholder="Ex.: 10/2026"
                className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border"
              />
            </div>
            <div>
              <label htmlFor="prdValidade" className="block text-sm font-medium text-gray-700">Validade do PRD</label>
              <input
                id="prdValidade"
                type="date"
                value={prdValidade}
                onChange={(e) => setPrdValidade(e.target.value)}
                className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border"
              />
            </div>
            <div>
              <label htmlFor="valorPrd" className="block text-sm font-medium text-gray-700">Valor do PRD (R$)</label>
              <input
                id="valorPrd"
                type="number"
                step="0.01"
                min="0"
                value={valorPrd}
                onChange={(e) => setValorPrd(e.target.value)}
                className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border"
              />
            </div>

            <div>
              <label htmlFor="valorEstimado" className="block text-sm font-medium text-gray-700">Valor Estimado (R$)</label>
              <input
                type="number"
                id="valorEstimado"
                step="0.01"
                min="0"
                value={valorEstimado}
                onChange={(e) => setValorEstimado(e.target.value)}
                className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border"
                placeholder="0,00"
              />
            </div>

            <div>
              <label htmlFor="andamento" className="block text-sm font-medium text-gray-700">Andamento</label>
              <input type="text" id="andamento" value={andamento} onChange={e => setAndamento(e.target.value)} className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border" placeholder="Aguardando assinatura, Em análise..." />
            </div>

            <div>
              <label htmlFor="dataEntrada" className="block text-sm font-medium text-gray-700">Data de Cadastro</label>
              <input type="date" id="dataEntrada" required={!processo || !!processo.data_entrada} value={dataEntrada} onChange={e => setDataEntrada(e.target.value)} className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border" />
              <p className="mt-1 text-xs text-gray-500">
                {dataEntrada ? (
                  <>Tempo total: <span className="font-semibold text-gray-900">{Math.max(0, differenceInDays(new Date(), new Date(`${dataEntrada}T00:00:00`)))} dias</span></>
                ) : (
                  'Sem data cadastrada. Informe a data real de entrada, se souber.'
                )}
              </p>
            </div>

            {emEdicao && (
              <div className="md:col-span-2 rounded-md bg-blue-50 border border-blue-100 p-3 text-xs text-blue-800">
                Setor atual e última tramitação são atualizados automaticamente pela sincronização com a
                planilha de controle (PAE) e não são editáveis aqui.
              </div>
            )}

            <div className="md:col-span-2">
              <label htmlFor="objeto" className="block text-sm font-medium text-gray-700">
                Objeto <span className="text-red-500">*</span>
              </label>
              <textarea
                id="objeto"
                rows={2}
                required
                value={objeto}
                onChange={(e) => setObjeto(e.target.value)}
                className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border"
                placeholder="Descrição resumida do objeto da aquisição"
              />
              {correspondenciasObjeto.length > 0 && (
                <div className="mt-2 rounded-md bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800">
                  <p className="font-medium">
                    Já existe uma IRP/ARP com objeto semelhante — verifique se este caso é de adesão em vez de novo processo:
                  </p>
                  <ul className="mt-1 list-disc list-inside">
                    {correspondenciasObjeto.map((item, idx) => (
                      <li key={idx}>{item.rotulo}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="md:col-span-2">
              <label htmlFor="descricao" className="block text-sm font-medium text-gray-700">
                Observações
              </label>
              <textarea
                id="descricao"
                rows={4}
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-gray-200 flex justify-end space-x-3">
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="bg-white py-2 px-4 border border-gray-300 rounded-md shadow-sm text-sm font-medium text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-red-500"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={salvando}
              className="inline-flex justify-center py-2 px-4 border border-transparent shadow-sm text-sm font-medium rounded-md text-white bg-red-700 hover:bg-red-800 disabled:bg-gray-400 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-red-500"
            >
              <Save className="-ml-1 mr-2 h-5 w-5" />
              {salvando ? 'Salvando...' : emEdicao ? 'Salvar Alterações' : 'Salvar Processo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
