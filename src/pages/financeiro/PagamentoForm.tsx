import React, { useEffect, useMemo, useRef, useState } from 'react';
import DotacaoOrcamentariaEditor from '../../components/processo/DotacaoOrcamentariaEditor';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, PlusCircle, Save, Trash2, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { OPCOES_FONTE_PROCESSO } from '../../lib/planilhaProcessos';
import { formatarMoeda, type ExecucaoContrato } from '../../lib/contratos';
import BuscaContrato from './BuscaContrato';
import AnexoNe from '../../components/financeiro/AnexoNe';
import { NovoEmpenhoOriginalModal, NovoReforcoModal } from './ModaisEmpenho';
import { limparClassificacoes } from '../../lib/orcamento';
import {
  IMPOSTOS_SUGERIDOS,
  calcularImposto,
  totalImpostos,
  ultimasAliquotas,
  valorLiquido,
} from '../../lib/impostos';
import {
  ETAPAS_PAGAMENTO,
  SETORES_PAGAMENTO,
  diferencaDocumentos,
  execucoesArquivadas,
  reforcoNecessario,
  registrarAndamento,
  saldoDoExercicio,
  statusDoPagamento,
  totaisPorMes,
  valorSemPagamentoLancado,
  valorDoPagamento,
} from '../../lib/financeiro';
import {
  STATUS_PAGAMENTO_LABELS,
  type ClassificacaoOrcamentaria,
  type DocumentoPagamento,
  type ImpostoPagamento,
  type OrdemBancaria,
  type StatusPagamento,
  CAMPOS_ORCAMENTARIOS,
} from '../../types';

const CLASSE_INPUT =
  'mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-1.5 px-2.5 border';
const CLASSE_INPUT_LINHA =
  'block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-1.5 px-2 border';

const mesAtual = () => new Date().toISOString().slice(0, 7);
const paraDataInput = (isoOuVazio?: string) => (isoOuVazio ? isoOuVazio.split('T')[0] : '');
const numeroOuVazio = (n?: number) => (n === undefined ? '' : String(n));
const paraNumero = (texto: string) => (texto.trim() === '' ? undefined : Number(texto.replace(',', '.')));

interface LinhaDocumento {
  tipo: DocumentoPagamento['tipo'];
  numero: string;
  valor: string;
  execucaoId: string;
}
/** Soma dos valores digitados nas NFs (vazio quando nenhuma tem valor). */
const somarNfs = (lista: { valor: string }[]): string => {
  const soma = Math.round(lista.reduce((acc, d) => acc + (paraNumero(d.valor) ?? 0), 0) * 100) / 100;
  return soma > 0 ? String(soma) : '';
};
interface LinhaImposto {
  nome: string;
  base: string;
  aliquota: string;
  valor: string;
  /** true quando o valor foi digitado à mão — para de recalcular com base × alíquota. */
  valorManual: boolean;
  contaContabil: string;
}
interface LinhaOb {
  numero: string;
  documento: string;
  valor: string;
  data: string;
}

/**
 * Processo de pagamento de uma fatura (controle da Diretoria de Finanças):
 * PAE da fatura, NFs (ligadas às execuções que o fiscal já lançou), NEs de
 * origem/reforço que cobrem o valor, OBs e o andamento (setor + etapa).
 */
interface PagamentoFormProps {
  /** Contrato já escolhido (tela do contrato no Financeiro). */
  contratoIdInicial?: string;
  /** Dentro da tela do contrato: sem cabeçalho/cartão do contrato (já aparecem acima). */
  embutido?: boolean;
  /** Chamado ao salvar ou cancelar quando embutido. */
  aoTerminar?: () => void;
}

export default function PagamentoForm({ contratoIdInicial, embutido = false, aoTerminar }: PagamentoFormProps = {}) {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const {
    pagamentos, contratos, dotacoes, empenhos, execucoes, processos,
    addPagamento, updatePagamento, deletePagamento, updateContrato, updateEmpenho, usuarioAtual,
  } = useApp();
  const navigate = useNavigate();

  const emEdicao = !!id;
  const pagamento = id ? pagamentos.find((p) => p.id === id) : undefined;

  const [contratoId, setContratoId] = useState(pagamento?.contratoId ?? contratoIdInicial ?? searchParams.get('contratoId') ?? '');
  const [competencia, setCompetencia] = useState(
    pagamento?.competencia ?? (pagamento?.dataPagamento ? pagamento.dataPagamento.slice(0, 7) : mesAtual()),
  );
  const [fonteRecurso, setFonteRecurso] = useState(pagamento?.fonteRecurso ?? '');
  const [dotacaoId, setDotacaoId] = useState(pagamento?.dotacaoId ?? '');
  const [classificacao, setClassificacao] = useState<ClassificacaoOrcamentaria>(pagamento?.classificacao ?? {});
  const [paeFatura, setPaeFatura] = useState(pagamento?.paeFatura ?? '');
  const [documentos, setDocumentos] = useState<LinhaDocumento[]>(
    pagamento
      ? (pagamento.documentos ?? []).map((d) => ({
          tipo: d.tipo,
          numero: d.numero,
          valor: numeroOuVazio(d.valor),
          execucaoId: d.execucaoId ?? '',
        }))
      // Pagamento novo: já vem uma linha de NF em branco, para digitar direto.
      : [{ tipo: 'NF', numero: '', valor: '', execucaoId: '' }],
  );
  const [valorTotal, setValorTotal] = useState(pagamento ? numeroOuVazio(valorDoPagamento(pagamento)) : '');
  // Um valor só para a fatura (caso comum) ou o valor de cada NF (o total vira a soma).
  const [valorPorNf, setValorPorNf] = useState(pagamento ? (pagamento.documentos ?? []).some((d) => d.valor !== undefined) : false);
  const [empenhoIds, setEmpenhoIds] = useState<string[]>(pagamento?.empenhoIds ?? []);
  const [ordens, setOrdens] = useState<LinhaOb[]>(
    pagamento?.ordensBancarias?.map((o) => ({ numero: o.numero, documento: o.documento ?? '', valor: numeroOuVazio(o.valor), data: paraDataInput(o.data) })) ??
      (pagamento?.numeroOrdemPagamento ? [{ numero: pagamento.numeroOrdemPagamento, documento: '', valor: '', data: paraDataInput(pagamento.dataPagamento) }] : []),
  );
  const [temImposto, setTemImposto] = useState((pagamento?.impostos?.length ?? 0) > 0);
  const [impostos, setImpostos] = useState<LinhaImposto[]>(
    (pagamento?.impostos ?? []).map((i) => ({
      nome: i.nome,
      base: String(i.base),
      aliquota: i.aliquota !== undefined ? String(i.aliquota) : '',
      valor: String(i.valor),
      valorManual: true,
      contaContabil: i.contaContabil ?? '',
    })),
  );
  const [setorAtual, setSetorAtual] = useState(pagamento?.setorAtual ?? '');
  const [etapa, setEtapa] = useState(pagamento?.etapa ?? '');
  const [status, setStatus] = useState<StatusPagamento>(pagamento ? statusDoPagamento(pagamento) : 'em_tramitacao');
  const [autenticado, setAutenticado] = useState(pagamento?.autenticado ?? false);
  const [autenticadoPor, setAutenticadoPor] = useState(pagamento?.autenticadoPor ?? '');
  const [observacao, setObservacao] = useState(pagamento?.observacao ?? '');
  const [anexoLink, setAnexoLink] = useState(pagamento?.anexoLink ?? '');

  const [salvando, setSalvando] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const CLASSE_SECAO = embutido ? 'bg-white rounded-md border border-gray-200 p-4' : 'bg-white shadow-sm rounded-lg border border-gray-200 p-6';
  const [reforcoAberto, setReforcoAberto] = useState(false);
  const [origemAberta, setOrigemAberta] = useState(false);

  const contrato = contratos.find((c) => c.id === contratoId);
  const exercicio = Number(competencia.slice(0, 4)) || new Date().getFullYear();

  // Dotações lançadas no checklist do processo deste contrato (o PAE do contrato = nº do processo).
  const linhasDoProcesso = useMemo(() => {
    const processo = contrato ? processos.find((p) => p.numero_processo === contrato.pae) : undefined;
    // Dotação do contrato (se um apostilamento a trocou) tem prioridade sobre a do processo de origem.
    if (contrato?.dotacoes_orcamentarias?.length) return limparClassificacoes(contrato.dotacoes_orcamentarias);
    return limparClassificacoes(processo?.dotacoes_orcamentarias ?? []);
  }, [contrato, processos]);
  // Contrato sem dotação no Apoio e Suprimento: o Financeiro pode informá-la aqui, depois.
  const [dotacoesContrato, setDotacoesContrato] = useState<ClassificacaoOrcamentaria[]>([{}]);
  const [salvandoDotacao, setSalvandoDotacao] = useState(false);
  const salvarDotacaoDoContrato = async () => {
    if (!contrato) return;
    const linhas = limparClassificacoes(dotacoesContrato);
    if (linhas.length === 0) return;
    setSalvandoDotacao(true);
    try {
      await updateContrato(contrato.id, { dotacoes_orcamentarias: linhas });
      if (linhas.length === 1) setClassificacao(linhas[0]);
    } catch (erro) {
      alert('Não foi possível salvar a dotação: ' + (erro instanceof Error ? erro.message : String(erro)));
    } finally {
      setSalvandoDotacao(false);
    }
  };
  const rotuloClassificacao = (c: ClassificacaoOrcamentaria) =>
    CAMPOS_ORCAMENTARIOS.map(({ chave }) => c[chave]).filter(Boolean).join(' · ') || '(vazia)';

  const escolherContrato = (c: { id: string; pae?: string; fonteRecurso?: string }) => {
    setContratoId(c.id);
    if (c.fonteRecurso) setFonteRecurso(c.fonteRecurso);
    // Processo com uma única dotação: já usa ela como classificação do pagamento.
    const linhas = limparClassificacoes(processos.find((p) => p.numero_processo === c.pae)?.dotacoes_orcamentarias ?? []);
    setClassificacao(linhas.length === 1 ? linhas[0] : {});
  };

  // NEs do contrato no exercício da fatura.
  const empenhosDoContrato = empenhos.filter((e) => e.contratoId === contratoId && e.exercicio === exercicio);
  // Contrato estimativo: as NEs que cobrem as faturas são Notas de Reforço do empenho original.
  const contratoEstimativo = empenhosDoContrato.some((e) => e.tipo === 'origem' && e.estimativo);

  // Execuções (NFs) do contrato que ainda não estão em outra fatura.
  const execucoesDisponiveis = useMemo(() => {
    const jaVinculadas = new Set(
      pagamentos
        .filter((p) => p.id !== id && statusDoPagamento(p) !== 'arquivado')
        .flatMap((p) => (p.documentos ?? []).map((d) => d.execucaoId))
        .filter(Boolean),
    );
    const canceladas = execucoesArquivadas(pagamentos.filter((p) => p.id !== id));
    return execucoes.filter((e) => e.contratoId === contratoId && !jaVinculadas.has(e.id) && !canceladas.has(e.id));
  }, [execucoes, pagamentos, contratoId, id]);

  // Vindo da fila "A pagar" (?execucaoId=): já inclui a NF, com valor e mês.
  const execucaoDaUrl = searchParams.get('execucaoId');
  const urlAplicada = useRef(false);
  useEffect(() => {
    if (emEdicao || !execucaoDaUrl || urlAplicada.current) return;
    const execucao = execucoes.find((e) => e.id === execucaoDaUrl);
    if (!execucao) return;
    urlAplicada.current = true;
    setDocumentos([{ tipo: 'NF', numero: execucao.nf, valor: String(execucao.valor), execucaoId: execucao.id }]);
    setValorTotal(String(execucao.valor));
    if (execucao.data) setCompetencia(execucao.data.slice(0, 7));
  }, [emEdicao, execucaoDaUrl, execucoes]);

  const valorTotalNumero = paraNumero(valorTotal) ?? 0;

  // Impostos: sugestões de nome/conta (as já usadas) e a última alíquota de cada imposto.
  const historicoImpostos = useMemo(() => ultimasAliquotas(pagamentos), [pagamentos]);
  const nomesImposto = useMemo(() => {
    const usados = pagamentos.flatMap((p) => (p.impostos ?? []).map((i) => i.nome.trim())).filter(Boolean);
    return Array.from(new Set([...IMPOSTOS_SUGERIDOS, ...usados]));
  }, [pagamentos]);
  const contasContabeis = useMemo(
    () => Array.from(new Set(pagamentos.flatMap((p) => (p.impostos ?? []).map((i) => (i.contaContabil ?? '').trim())).filter(Boolean))),
    [pagamentos],
  );
  const recalcular = (linha: LinhaImposto): LinhaImposto => {
    if (linha.valorManual) return linha;
    const base = paraNumero(linha.base);
    const aliquota = paraNumero(linha.aliquota);
    return { ...linha, valor: base !== undefined && aliquota !== undefined ? String(calcularImposto(base, aliquota)) : '' };
  };
  const atualizarImposto = (indice: number, mudanca: Partial<LinhaImposto>) =>
    setImpostos((anterior) => anterior.map((l, i) => (i === indice ? recalcular({ ...l, ...mudanca }) : l)));
  const escolherImposto = (indice: number, nome: string) => {
    const lembrado = historicoImpostos[nome.trim().toLowerCase()];
    setImpostos((anterior) =>
      anterior.map((l, i) =>
        i !== indice
          ? l
          : recalcular({
              ...l,
              nome,
              // Pré-preenche com o que foi usado da última vez nesse imposto (só se o campo ainda está vazio).
              aliquota: l.aliquota === '' && lembrado?.aliquota !== undefined ? String(lembrado.aliquota) : l.aliquota,
              contaContabil: l.contaContabil === '' && lembrado?.contaContabil ? lembrado.contaContabil : l.contaContabil,
            }),
      ),
    );
  };
  const impostosNumericos: ImpostoPagamento[] = impostos
    .filter((l) => l.nome.trim() !== '' && paraNumero(l.valor) !== undefined)
    .map((l) => ({
      nome: l.nome.trim(),
      base: paraNumero(l.base) ?? 0,
      ...(paraNumero(l.aliquota) !== undefined ? { aliquota: paraNumero(l.aliquota) as number } : {}),
      valor: paraNumero(l.valor) as number,
      ...(l.contaContabil.trim() ? { contaContabil: l.contaContabil.trim() } : {}),
    }));
  const documentosParaValidar = documentos.map((d) => ({ tipo: d.tipo, numero: d.numero, valor: paraNumero(d.valor) }));
  const diferenca = valorPorNf ? diferencaDocumentos({ valorTotal: paraNumero(valorTotal), documentos: documentosParaValidar }) : null;

  const saldoNe = useMemo(
    () => saldoDoExercicio(contratoId, exercicio, empenhos, pagamentos.filter((p) => p.id !== id)),
    [contratoId, exercicio, empenhos, pagamentos, id],
  );
  const faltaReforco = reforcoNecessario(valorTotalNumero, saldoNe.saldo);

  // Faturas do mesmo contrato por mês — pra saber quanto já foi lançado/pago em cada um.
  const totaisMeses = useMemo(
    () =>
      totaisPorMes(pagamentos.filter((p) => p.contratoId === contratoId && p.id !== id)).filter((m) =>
        m.mes.startsWith(String(exercicio)),
      ),
    [pagamentos, contratoId, id, exercicio],
  );
  const doMesEscolhido = totaisMeses.find((m) => m.mes === competencia);
  const aPagar = contratoId
    ? valorSemPagamentoLancado(contratoId, execucoes, pagamentos.filter((p) => p.id !== id))
    : 0;
  const incluirNf = (x: ExecucaoContrato) => {
    if (documentos.some((d) => d.execucaoId === x.id)) return;
    const novos = [
      ...documentos.filter((d) => d.numero.trim() !== '' || d.execucaoId),
      { tipo: 'NF' as const, numero: x.nf, valor: String(x.valor), execucaoId: x.id },
    ];
    setDocumentos(novos);
    // A NF do fiscal já tem valor: passa a valer o valor de cada NF e o total é a soma
    // (só se todas as NFs informadas têm valor; senão o total digitado é preservado).
    if (novos.filter((d) => d.numero.trim() !== '').every((d) => d.valor.trim() !== '')) {
      setValorPorNf(true);
      setValorTotal(somarNfs(novos));
    }
  };

  const atualizarDocumento = (indice: number, mudanca: Partial<LinhaDocumento>) => {
    const novos = documentos.map((d, i) => (i === indice ? { ...d, ...mudanca } : d));
    setDocumentos(novos);
    if (valorPorNf && mudanca.valor !== undefined) setValorTotal(somarNfs(novos));
  };

  const atualizarOb = (indice: number, mudanca: Partial<LinhaOb>) =>
    setOrdens((anterior) => anterior.map((o, i) => (i === indice ? { ...o, ...mudanca } : o)));

  const alternarEmpenho = (empenhoId: string) =>
    setEmpenhoIds((anterior) => (anterior.includes(empenhoId) ? anterior.filter((e) => e !== empenhoId) : [...anterior, empenhoId]));

  const pastaDoContrato = `Empenhos ${(contrato?.numero ?? 'contrato').replace(/[/\\]/g, '-')}`;
  // NEs do exercício agrupadas por empenho original (PRD): cada original com as suas Notas de Reforço.
  const gruposNe = useMemo(() => {
    const origens = empenhosDoContrato.filter((e) => e.tipo === 'origem').sort((a, b) => (a.data ?? '').localeCompare(b.data ?? ''));
    const grupos = origens.map((origem) => ({ origem: origem as (typeof origens)[number] | undefined, reforcos: empenhosDoContrato.filter((e) => e.tipo !== 'origem' && e.neOrigemId === origem.id) }));
    const soltos = empenhosDoContrato.filter((e) => e.tipo !== 'origem' && !origens.some((o) => o.id === e.neOrigemId));
    return soltos.length ? [...grupos, { origem: undefined, reforcos: soltos }] : grupos;
  }, [empenhosDoContrato]);

  const alterarAutenticacao = (sim: boolean) => {
    setAutenticado(sim);
    if (sim && !autenticadoPor.trim()) setAutenticadoPor(usuarioAtual?.nome ?? '');
    if (!sim) setAutenticadoPor('');
  };
  const alternarConcluido = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      if (!window.confirm('Deseja marcar este pagamento como CONCLUÍDO? Ao salvar, o valor será descontado do saldo do contrato e o fiscal será avisado.')) return;
      setStatus('pago');
    } else {
      setStatus('em_tramitacao');
    }
  };

  const handleSalvar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contratoId || !competencia) return;
    if (valorTotal === '') {
      alert('Informe o valor da fatura (ou o valor de cada NF).');
      return;
    }

    setSalvando(true);
    try {
      // Objetos aninhados não podem levar `undefined` (o Firestore recusa): só entram as chaves preenchidas.
      const documentosLimpos: DocumentoPagamento[] = documentos
        .filter((d) => d.numero.trim() !== '')
        .map((d) => {
          const valor = valorPorNf ? paraNumero(d.valor) : undefined;
          return {
            tipo: d.tipo,
            numero: d.numero.trim(),
            ...(valor !== undefined ? { valor } : {}),
            ...(d.execucaoId ? { execucaoId: d.execucaoId } : {}),
          };
        });
      const ordensLimpas: OrdemBancaria[] = ordens
        .filter((o) => o.numero.trim() !== '')
        .map((o) => {
          const valor = paraNumero(o.valor);
          return {
            numero: o.numero.trim(),
            ...(o.documento ? { documento: o.documento } : {}),
            ...(valor !== undefined ? { valor } : {}),
            ...(o.data ? { data: new Date(o.data).toISOString() } : {}),
          };
        });

      const dados = {
        contratoId,
        paeFatura,
        documentos: documentosLimpos,
        valorTotal: valorTotalNumero,
        empenhoIds,
        ordensBancarias: ordensLimpas,
        impostos: temImposto ? impostosNumericos : [],
        dotacaoId,
        classificacao: limparClassificacoes([classificacao])[0] ?? {},
        fonteRecurso,
        competencia,
        setorAtual,
        etapa,
        status,
        autenticado,
        autenticadoPor,
        historico: registrarAndamento(pagamento, { setorAtual, etapa }, usuarioAtual?.nome ?? ''),
        observacao,
        anexoLink,
      };

      if (emEdicao && id) {
        await updatePagamento(id, dados);
      } else {
        await addPagamento(dados);
      }

      if (embutido) aoTerminar?.();
      else navigate(`/sistema/financeiro?contrato=${contratoId}`);
    } catch (erro) {
      alert('Não foi possível salvar o pagamento: ' + (erro instanceof Error ? erro.message : String(erro)));
    } finally {
      setSalvando(false);
    }
  };

  const handleExcluir = async () => {
    if (!id) return;
    if (!window.confirm('Excluir este pagamento? Prefira marcá-lo como "Arquivado" — o arquivado não entra nas somas e fica no histórico.')) return;
    setExcluindo(true);
    try {
      await deletePagamento(id);
      navigate(`/sistema/financeiro?contrato=${contratoId}`);
    } catch (erro) {
      alert('Não foi possível excluir o pagamento: ' + (erro instanceof Error ? erro.message : String(erro)));
    } finally {
      setExcluindo(false);
    }
  };

  if (usuarioAtual?.perfil !== 'master' && usuarioAtual?.perfil !== 'financeiro') {
    return (
      <div className="p-8 text-center text-gray-500">
        Você não tem permissão para acessar este módulo.
      </div>
    );
  }

  if (emEdicao && !pagamento) {
    return <div className="p-6">Pagamento não encontrado.</div>;
  }

  if (!emEdicao && !contratoId) {
    return (
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center space-x-4">
          <button onClick={() => navigate(-1)} className="p-2 -ml-2 text-gray-400 hover:text-gray-500 rounded-full hover:bg-gray-100">
            <ArrowLeft className="h-6 w-6" />
          </button>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Novo Pagamento (Fatura)</h1>
            <p className="mt-1 text-sm text-gray-500">Comece pelo contrato — o resto vem dos demais módulos.</p>
          </div>
        </div>
        <BuscaContrato onSelecionar={escolherContrato} />
      </div>
    );
  }

  return (
    <div className={embutido ? 'space-y-6' : 'max-w-4xl mx-auto space-y-6'}>
      {!embutido && (
      <div className="flex items-center space-x-4">
        <button
          onClick={() => navigate(-1)}
          className="p-2 -ml-2 text-gray-400 hover:text-gray-500 rounded-full hover:bg-gray-100"
        >
          <ArrowLeft className="h-6 w-6" />
        </button>
        <div className="flex-1">
          <h1 className="text-2xl font-bold text-gray-900">
            {emEdicao ? 'Editar Pagamento' : 'Novo Pagamento (Fatura)'}
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Processo de pagamento de uma fatura: PAE, NFs, NEs, OBs e andamento.
          </p>
        </div>
        {emEdicao && (
          <button
            type="button"
            onClick={handleExcluir}
            disabled={excluindo}
            className="inline-flex items-center px-3 py-1.5 border border-red-200 shadow-sm text-sm font-medium rounded-md text-red-700 bg-white hover:bg-red-50 disabled:opacity-50"
          >
            <Trash2 className="-ml-1 mr-1.5 h-4 w-4" />
            {excluindo ? 'Excluindo...' : 'Excluir'}
          </button>
        )}
      </div>
      )}

      <form onSubmit={handleSalvar} className={embutido ? 'space-y-3' : 'space-y-6'}>
        <section className={CLASSE_SECAO}>
          <h2 className="text-sm font-semibold text-gray-900 mb-3">Fatura</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {!embutido && contrato && (
              <div className="col-span-full rounded-md bg-gray-50 border border-gray-200 p-4 text-sm space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <p className="font-semibold text-gray-900">Contrato {contrato.numero} — {contrato.empresa}</p>
                  {!emEdicao && (
                    <button type="button" onClick={() => setContratoId('')} className="text-xs font-medium text-red-700 hover:underline whitespace-nowrap">
                      Trocar contrato
                    </button>
                  )}
                </div>
                <p className="text-gray-600">{contrato.objeto}</p>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-2 text-xs text-gray-600">
                  <div><span className="block text-gray-400 uppercase">CNPJ</span>{contrato.cnpj || '-'}</div>
                  <div><span className="block text-gray-400 uppercase">PAE do contrato</span>{contrato.pae || '-'}</div>
                  <div><span className="block text-gray-400 uppercase">Vigência</span>{new Date(contrato.inicioVigencia).toLocaleDateString('pt-BR')} a {new Date(contrato.fimVigencia).toLocaleDateString('pt-BR')}</div>
                  <div><span className="block text-gray-400 uppercase">Fonte</span>{contrato.fonteRecurso || '-'}</div>
                  <div><span className="block text-gray-400 uppercase">Fiscal titular</span>{contrato.fiscalTitular || '-'}</div>
                  <div><span className="block text-gray-400 uppercase">Fiscal suplente</span>{contrato.fiscalSuplente || '-'}</div>
                  <div><span className="block text-gray-400 uppercase">Valor global</span>{formatarMoeda(contrato.valorGlobal || 0)}</div>
                  <div>
                    <span className="block text-gray-400 uppercase">Saldo (após pagamentos lançados)</span>
                    <strong className="text-gray-900">{formatarMoeda(contrato.saldoAtualFinanceiro ?? 0)}</strong>
                    {aPagar > 0 && <span className="block text-amber-700">{formatarMoeda(aPagar)} em NFs sem pagamento lançado</span>}
                  </div>
                </div>
              </div>
            )}
            <div>
              <label htmlFor="paeFatura" className="block text-sm font-medium text-gray-700">PAE (protocolo) da fatura</label>
              <input type="text" id="paeFatura" value={paeFatura} onChange={(e) => setPaeFatura(e.target.value)} className={CLASSE_INPUT} placeholder="Ex.: 2026/2328415" />
            </div>
            <div>
              <label htmlFor="competencia" className="block text-sm font-medium text-gray-700">
                Mês <span className="text-red-500">*</span>
              </label>
              <input type="month" id="competencia" required value={competencia} onChange={(e) => setCompetencia(e.target.value)} className={CLASSE_INPUT} />
              {doMesEscolhido && (
                <p className="mt-1 text-xs text-gray-500">
                  Neste mês já há {doMesEscolhido.quantidade} fatura(s): {formatarMoeda(doMesEscolhido.total)} lançado, {formatarMoeda(doMesEscolhido.pago)} pago.
                </p>
              )}
            </div>
            <div>
              <label htmlFor="valorTotal" className="block text-sm font-medium text-gray-700">
                Valor da fatura (R$) <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                id="valorTotal"
                required
                step="0.01"
                min="0"
                value={valorTotal}
                readOnly={valorPorNf}
                onChange={(e) => setValorTotal(e.target.value)}
                className={`${CLASSE_INPUT}${valorPorNf ? ' bg-gray-50 text-gray-600' : ''}`}
              />
              {valorPorNf && <p className="mt-1 text-xs text-gray-500">Soma dos valores das NFs.</p>}
            </div>
            {diferenca !== null && diferenca !== 0 && (
              <div className="rounded-md bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800 col-span-full">
                O valor da fatura difere da soma das NFs em <strong>{formatarMoeda(Math.abs(diferenca))}</strong>{' '}
                ({diferenca > 0 ? 'fatura maior' : 'NFs somam mais'}). Confira antes de salvar.
              </div>
            )}
          </div>

          <div className="mt-4 pt-3 border-t border-gray-100 flex items-center justify-between mb-2">
            <h3 className="text-sm font-semibold text-gray-900">NF / Fatura e valor</h3>
            <div className="flex items-center gap-4">
              <button type="button" onClick={() => setValorPorNf((v) => !v)} className="text-xs font-medium text-gray-600 hover:text-red-700 hover:underline">
                {valorPorNf ? 'Usar um valor só para a fatura' : 'Informar o valor de cada NF'}
              </button>
            <button
              type="button"
              onClick={() => setDocumentos((anterior) => [...anterior, { tipo: 'NF', numero: '', valor: '', execucaoId: '' }])}
              className="inline-flex items-center text-sm font-medium text-red-700 hover:underline"
            >
              <PlusCircle className="h-4 w-4 mr-1" /> Adicionar NF
            </button>
            </div>
          </div>
          {documentos.length === 0 && (
            <p className="text-sm text-gray-500">Informe a NF/Fatura. Uma fatura pode reunir várias NFs sob o mesmo PAE.</p>
          )}
          <div className="space-y-2">
            {documentos.map((d, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <div className="w-28">
                  <select value={d.tipo} onChange={(e) => atualizarDocumento(i, { tipo: e.target.value as DocumentoPagamento['tipo'] })} className={`${CLASSE_INPUT_LINHA} bg-white`} aria-label="Tipo do documento">
                    {(['NF', 'Fatura', 'Recibo', 'Outro'] as const).map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div className="w-48">
                  <input type="text" value={d.numero} onChange={(e) => atualizarDocumento(i, { numero: e.target.value })} className={CLASSE_INPUT_LINHA} placeholder="Nº" aria-label="Número do documento" />
                </div>
                {valorPorNf && (
                  <div className="w-36">
                    <input type="number" step="0.01" min="0" value={d.valor} onChange={(e) => atualizarDocumento(i, { valor: e.target.value })} className={CLASSE_INPUT_LINHA} placeholder="Valor (R$)" aria-label="Valor do documento" />
                  </div>
                )}
                <button type="button" onClick={() => setDocumentos((anterior) => anterior.filter((_, idx) => idx !== i))} className="p-1.5 text-gray-400 hover:text-red-600" title="Remover">
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          {contratoId && execucoesDisponiveis.length > 0 && (
            <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2">
              <p className="text-xs font-semibold text-amber-900">
                Aguardando pagamento — NF/Fatura já lançada pelo fiscal ({execucoesDisponiveis.length})
              </p>
              <ul className="mt-1.5 space-y-1">
                {execucoesDisponiveis.map((x) => {
                  const incluida = documentos.some((d) => d.execucaoId === x.id);
                  return (
                    <li key={x.id} className="flex items-center justify-between text-xs text-gray-700">
                      <span>NF {x.nf} — {formatarMoeda(x.valor)} <span className="text-gray-400">({new Date(x.data).toLocaleDateString('pt-BR')})</span></span>
                      <button type="button" disabled={incluida} onClick={() => incluirNf(x)} className="font-medium text-red-700 hover:underline disabled:text-gray-400 disabled:no-underline">
                        {incluida ? 'incluída' : 'incluir'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>

        <section className={CLASSE_SECAO}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-semibold text-gray-900">
              {contratoEstimativo ? 'NE original (PRD) e Notas de Reforço que cobrem a fatura' : 'Notas de Empenho (NE) que cobrem a fatura'}
            </h2>
            {contrato && (
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <button type="button" onClick={() => setReforcoAberto(true)} className="text-sm font-medium text-red-700 hover:underline">+ Nota de Reforço</button>
                <button type="button" onClick={() => setOrigemAberta(true)} className="text-sm font-medium text-red-700 hover:underline">+ Novo empenho original (novo PRD)</button>
              </div>
            )}
          </div>
          {!contratoId ? (
            <p className="text-sm text-gray-500">Selecione o contrato para ver as notas de empenho do exercício {exercicio}.</p>
          ) : empenhosDoContrato.length === 0 ? (
            <p className="text-sm text-gray-500">Nenhuma NE cadastrada para este contrato em {exercicio}. Cadastre o empenho original (PRD) e, se for o caso, as Notas de Reforço.</p>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {gruposNe.map(({ origem, reforcos }) => (
                <div key={origem?.id ?? 'sem-origem'} className="rounded-md border border-gray-200 p-3">
                  {origem ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-sm font-medium text-gray-800 cursor-pointer">
                        <input type="checkbox" checked={empenhoIds.includes(origem.id)} onChange={() => alternarEmpenho(origem.id)} className="focus:ring-red-500 h-4 w-4 text-red-600 border-gray-300 rounded cursor-pointer" />
                        PRD {origem.prd || '—'} · NE original {origem.numero} — {formatarMoeda(origem.valor)}{origem.estimativo ? ' (estimativo)' : ''}
                      </label>
                      <AnexoNe pasta={pastaDoContrato} link={origem.anexoLink} nome={origem.anexoNome} onEnviado={(anexoLink, anexoNome) => updateEmpenho(origem.id, { anexoLink, anexoNome })} />
                    </div>
                  ) : (
                    <p className="text-sm font-medium text-gray-800">Notas sem empenho original vinculado</p>
                  )}
                  {reforcos.length > 0 && (
                    <div className="mt-2 ml-6 space-y-1.5">
                      {reforcos.map((emp) => (
                        <div key={emp.id} className="flex flex-wrap items-center justify-between gap-2">
                          <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                            <input type="checkbox" checked={empenhoIds.includes(emp.id)} onChange={() => alternarEmpenho(emp.id)} className="focus:ring-red-500 h-4 w-4 text-red-600 border-gray-300 rounded cursor-pointer" />
                            Nota de Reforço {emp.numero} — {formatarMoeda(emp.valor)}
                          </label>
                          <AnexoNe pasta={pastaDoContrato} link={emp.anexoLink} nome={emp.anexoNome} onEnviado={(anexoLink, anexoNome) => updateEmpenho(emp.id, { anexoLink, anexoNome })} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              </div>
              <div className="rounded-md bg-gray-50 border border-gray-200 px-3 py-2 text-sm text-gray-700 flex flex-wrap gap-x-6 gap-y-1">
                <p>Empenhado no exercício (PRDs + notas de reforço): <strong>{formatarMoeda(saldoNe.empenhado)}</strong></p>
                <p>Já comprometido por outras faturas: <strong>{formatarMoeda(saldoNe.comprometido)}</strong></p>
                <p>Saldo de empenho: <strong className={saldoNe.saldo < 0 ? 'text-red-700' : ''}>{formatarMoeda(saldoNe.saldo)}</strong></p>
                {valorTotalNumero > 0 && (
                  faltaReforco > 0 ? (
                    <p className="text-amber-800">Para cobrir esta fatura falta emitir Nota de Reforço de <strong>{formatarMoeda(faltaReforco)}</strong>.</p>
                  ) : (
                    <p className="text-emerald-700">O saldo de empenho cobre esta fatura.</p>
                  )
                )}
              </div>
            </div>
          )}
        </section>

        <section className={CLASSE_SECAO}>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-gray-900">Pagamento — OB, status e autenticação</h2>
            <button type="button" onClick={() => setOrdens((anterior) => [...anterior, { numero: '', documento: '', valor: '', data: '' }])} className="inline-flex items-center text-sm font-medium text-red-700 hover:underline">
              <PlusCircle className="h-4 w-4 mr-1" /> Adicionar OB
            </button>
          </div>
          {ordens.length === 0 && <p className="text-sm text-gray-500">Nenhuma OB ainda (o pagamento só tem OB depois da assinatura).</p>}
          <div className="space-y-3">
            {ordens.map((o, i) => (
              <div key={i} className="grid grid-cols-12 gap-2 items-start">
                <input type="text" value={o.numero} onChange={(e) => atualizarOb(i, { numero: e.target.value })} className={`${CLASSE_INPUT_LINHA} col-span-12 md:col-span-2`} placeholder="Nº da OB" aria-label="Número da OB" />
                <select value={o.documento} onChange={(e) => atualizarOb(i, { documento: e.target.value })} className={`${CLASSE_INPUT_LINHA} bg-white col-span-12 md:col-span-3`} aria-label="NF desta OB">
                  <option value="">Fatura toda</option>
                  {documentos.filter((d) => d.numero.trim() !== '').map((d) => (
                    <option key={d.numero} value={d.numero.trim()}>{d.tipo} {d.numero}</option>
                  ))}
                </select>
                <input type="number" step="0.01" min="0" value={o.valor} onChange={(e) => atualizarOb(i, { valor: e.target.value })} className={`${CLASSE_INPUT_LINHA} col-span-5 md:col-span-3`} placeholder="Valor (R$)" aria-label="Valor da OB" />
                <input type="date" value={o.data} onChange={(e) => atualizarOb(i, { data: e.target.value })} className={`${CLASSE_INPUT_LINHA} col-span-6 md:col-span-3`} aria-label="Data da OB" />
                <button type="button" onClick={() => setOrdens((anterior) => anterior.filter((_, idx) => idx !== i))} className="col-span-1 p-1.5 text-gray-400 hover:text-red-600" title="Remover">
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="mt-4 pt-4 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-[minmax(7rem,1fr)_minmax(10rem,2fr)_minmax(9rem,1.2fr)_minmax(7rem,1fr)_auto] gap-4">
            <div>
              <label htmlFor="setorAtual" className="block text-sm font-medium text-gray-700">Setor atual</label>
              <input type="text" id="setorAtual" list="setores-pagamento" value={setorAtual} onChange={(e) => setSetorAtual(e.target.value)} className={CLASSE_INPUT} placeholder="Ex.: GAB" />
              <datalist id="setores-pagamento">
                {SETORES_PAGAMENTO.map((s) => <option key={s} value={s} />)}
              </datalist>
            </div>
            <div>
              <label htmlFor="etapa" className="block text-sm font-medium text-gray-700">Status do processo (etapa)</label>
              <input type="text" id="etapa" list="etapas-pagamento" value={etapa} onChange={(e) => setEtapa(e.target.value)} className={CLASSE_INPUT} placeholder="Ex.: P/ ASS DE NE + OB" />
              <datalist id="etapas-pagamento">
                {ETAPAS_PAGAMENTO.map((x) => <option key={x} value={x} />)}
              </datalist>
            </div>
            <div>
              <label htmlFor="status" className="block text-sm font-medium text-gray-700">Status</label>
              <select id="status" value={status} onChange={(e) => setStatus(e.target.value as StatusPagamento)} className={`${CLASSE_INPUT} bg-white`}>
                {(Object.keys(STATUS_PAGAMENTO_LABELS) as StatusPagamento[]).map((s) => (
                  <option key={s} value={s}>{STATUS_PAGAMENTO_LABELS[s]}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="autenticacao" className="block text-sm font-medium text-gray-700">Autenticação</label>
              <select id="autenticacao" value={autenticado ? 'sim' : 'nao'} onChange={(e) => alterarAutenticacao(e.target.value === 'sim')} className={`${CLASSE_INPUT} bg-white`}>
                <option value="nao">Não</option>
                <option value="sim">Sim</option>
              </select>
            </div>
            <div className="flex items-end pb-1.5 whitespace-nowrap">
              <label htmlFor="concluido" className="inline-flex items-center gap-2 text-sm font-medium text-gray-800 cursor-pointer">
                <input id="concluido" type="checkbox" checked={status === 'pago'} onChange={alternarConcluido} className="focus:ring-red-500 h-4 w-4 text-red-600 border-gray-300 rounded cursor-pointer" />
                Marcar como concluído
              </label>
            </div>
          </div>
            <div className="mt-4">
              <label htmlFor="observacao" className="block text-sm font-medium text-gray-700">Observações</label>
              <textarea id="observacao" rows={2} value={observacao} onChange={(e) => setObservacao(e.target.value)} className={CLASSE_INPUT} />
            </div>
          <p className="mt-2 text-xs text-gray-500">Só <strong>Pago</strong> (concluído) desconta do saldo financeiro do contrato e avisa o fiscal ao salvar. Arquivado não entra em nenhuma soma.</p>
        </section>

        <details className={`${CLASSE_SECAO} group`}>
          <summary className="cursor-pointer text-sm font-semibold text-gray-900">Dados complementares (impostos, dotação, classificação, histórico, comprovante)</summary>
          <p className="mt-1 text-xs text-gray-500">Tudo o que já existia no pagamento continua aqui, recolhido para deixar a tela mais simples.</p>
          <div className="mt-4 space-y-4">
        <section className="rounded-md border border-gray-200 p-4">
          <h3 className="text-sm font-semibold text-gray-900 mb-3">Fonte, classificação e dotação</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label htmlFor="fonteRecurso" className="block text-sm font-medium text-gray-700">Fonte do Recurso</label>
              <select id="fonteRecurso" value={fonteRecurso} onChange={(e) => setFonteRecurso(e.target.value)} className={`${CLASSE_INPUT} bg-white`}>
                <option value="">Selecione...</option>
                {OPCOES_FONTE_PROCESSO.map((opcao) => (
                  <option key={opcao} value={opcao}>{opcao}</option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label htmlFor="classificacao" className="block text-sm font-medium text-gray-700">Classificação orçamentária (do processo)</label>
              <select
                id="classificacao"
                value={(() => {
                  const atual = JSON.stringify(limparClassificacoes([classificacao])[0] ?? {});
                  const indice = linhasDoProcesso.findIndex((l) => JSON.stringify(l) === atual);
                  return indice >= 0 ? String(indice) : atual === '{}' ? '' : 'gravada';
                })()}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === 'gravada') return;
                  setClassificacao(v === '' ? {} : linhasDoProcesso[Number(v)]);
                }}
                className={`${CLASSE_INPUT} bg-white`}
              >
                <option value="">Nenhuma</option>
                {!linhasDoProcesso.some((l) => JSON.stringify(l) === JSON.stringify(limparClassificacoes([classificacao])[0] ?? {})) &&
                  Object.keys(classificacao).length > 0 && <option value="gravada">{rotuloClassificacao(classificacao)} (gravada)</option>}
                {linhasDoProcesso.map((l, i) => (
                  <option key={i} value={String(i)}>{rotuloClassificacao(l)}</option>
                ))}
              </select>
              <p className="mt-1 text-xs text-gray-500">
                {linhasDoProcesso.length === 0
                  ? 'Este contrato ainda não tem dotação preenchida (nem no Apoio e Suprimento, nem no cadastro do contrato). Informe abaixo.'
                  : 'Alimenta o controle de pagamentos por fonte, programa de trabalho, natureza, plano interno e UG.'}
              </p>
              {contrato && linhasDoProcesso.length === 0 && (
                <div className="mt-3 rounded-md border border-amber-200 bg-amber-50/50 p-3 space-y-3">
                  <p className="text-sm font-medium text-gray-800">Dotação orçamentária do contrato {contrato.numero}</p>
                  <DotacaoOrcamentariaEditor linhas={dotacoesContrato} onChange={setDotacoesContrato} />
                  <button
                    type="button"
                    onClick={salvarDotacaoDoContrato}
                    disabled={salvandoDotacao || limparClassificacoes(dotacoesContrato).length === 0}
                    className="px-3 py-1.5 text-sm font-medium rounded-md text-white bg-red-600 hover:bg-red-700 disabled:opacity-50"
                  >
                    {salvandoDotacao ? 'Salvando...' : 'Salvar dotação no contrato'}
                  </button>
                </div>
              )}
            </div>
            <div>
              <label htmlFor="dotacaoId" className="block text-sm font-medium text-gray-700">Dotação (ficha orçamentária)</label>
              <select id="dotacaoId" value={dotacaoId} onChange={(e) => setDotacaoId(e.target.value)} className={`${CLASSE_INPUT} bg-white`}>
                <option value="">Nenhuma</option>
                {dotacoes.map((d) => (
                  <option key={d.id} value={d.id}>{d.codigo} — {d.descricao} ({d.exercicio})</option>
                ))}
              </select>
            </div>
          </div>
        </section>

        <section className="rounded-md border border-gray-200 p-4">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-sm font-semibold text-gray-900">Impostos</h2>
            <label className="inline-flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
              <input
                type="checkbox"
                checked={temImposto}
                onChange={(e) => {
                  setTemImposto(e.target.checked);
                  if (e.target.checked && impostos.length === 0) {
                    setImpostos([{ nome: '', base: valorTotal, aliquota: '', valor: '', valorManual: false, contaContabil: '' }]);
                  }
                }}
                className="focus:ring-red-500 h-4 w-4 text-red-600 border-gray-300 rounded cursor-pointer"
              />
              Há pagamento de imposto neste pagamento
            </label>
          </div>
          {!temImposto ? (
            <p className="text-sm text-gray-500">Marque se houver imposto retido/pago junto com esta NF/fatura.</p>
          ) : (
            <div className="space-y-3">
              <datalist id="lista-impostos">{nomesImposto.map((n) => <option key={n} value={n} />)}</datalist>
              <datalist id="lista-contas">{contasContabeis.map((c) => <option key={c} value={c} />)}</datalist>
              {impostos.map((l, i) => (
                <div key={i} className="grid grid-cols-12 gap-2 items-end">
                  <div className="col-span-12 md:col-span-3">
                    {i === 0 && <label className="block text-[11px] font-medium text-gray-500 uppercase">Imposto</label>}
                    <input type="text" list="lista-impostos" value={l.nome} onChange={(e) => escolherImposto(i, e.target.value)} className={CLASSE_INPUT_LINHA} placeholder="Selecione ou digite" aria-label="Imposto" />
                  </div>
                  <div className="col-span-4 md:col-span-2">
                    {i === 0 && <label className="block text-[11px] font-medium text-gray-500 uppercase">Base (R$)</label>}
                    <input type="number" step="0.01" min="0" value={l.base} onChange={(e) => atualizarImposto(i, { base: e.target.value })} className={CLASSE_INPUT_LINHA} aria-label="Base de cálculo" />
                  </div>
                  <div className="col-span-3 md:col-span-1">
                    {i === 0 && <label className="block text-[11px] font-medium text-gray-500 uppercase">Alíq. %</label>}
                    <input type="number" step="0.0001" min="0" value={l.aliquota} onChange={(e) => atualizarImposto(i, { aliquota: e.target.value })} className={CLASSE_INPUT_LINHA} aria-label="Alíquota" />
                  </div>
                  <div className="col-span-5 md:col-span-2">
                    {i === 0 && <label className="block text-[11px] font-medium text-gray-500 uppercase">Valor (R$)</label>}
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={l.valor}
                      onChange={(e) => atualizarImposto(i, { valor: e.target.value, valorManual: true })}
                      className={CLASSE_INPUT_LINHA}
                      aria-label="Valor do imposto"
                      title={l.valorManual ? 'Valor digitado à mão' : 'Calculado: base × alíquota'}
                    />
                  </div>
                  <div className="col-span-10 md:col-span-3">
                    {i === 0 && <label className="block text-[11px] font-medium text-gray-500 uppercase">Conta contábil</label>}
                    <input type="text" list="lista-contas" value={l.contaContabil} onChange={(e) => atualizarImposto(i, { contaContabil: e.target.value })} className={CLASSE_INPUT_LINHA} aria-label="Conta contábil" />
                  </div>
                  <div className="col-span-2 md:col-span-1 flex items-center justify-end gap-1">
                    {l.valorManual && (
                      <button type="button" onClick={() => atualizarImposto(i, { valorManual: false })} className="text-[11px] text-red-700 hover:underline" title="Voltar ao cálculo automático">auto</button>
                    )}
                    <button type="button" onClick={() => setImpostos((anterior) => anterior.filter((_, idx) => idx !== i))} className="p-1.5 text-gray-400 hover:text-red-600" title="Remover">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setImpostos((anterior) => [...anterior, { nome: '', base: valorTotal, aliquota: '', valor: '', valorManual: false, contaContabil: '' }])}
                className="inline-flex items-center text-sm font-medium text-red-700 hover:underline"
              >
                <PlusCircle className="h-4 w-4 mr-1" /> Adicionar imposto
              </button>
              <div className="rounded-md bg-gray-50 border border-gray-200 p-3 text-sm text-gray-700 space-y-1">
                <p>Total de impostos: <strong>{formatarMoeda(totalImpostos(impostosNumericos))}</strong></p>
                <p>Valor líquido ao fornecedor: <strong>{formatarMoeda(valorLiquido(valorTotalNumero, impostosNumericos))}</strong></p>
                <p className="text-xs text-gray-500">O valor é calculado (base × alíquota); digite no campo Valor para ajustar. Cada imposto pode ir para uma conta contábil diferente.</p>
              </div>
            </div>
          )}
        </section>

        <section className="rounded-md border border-gray-200 p-4">
          <h3 className="text-sm font-semibold text-gray-900 mb-3">Andamento</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <label htmlFor="autenticadoPor" className="block text-sm font-medium text-gray-700">Autenticado por</label>
              <input type="text" id="autenticadoPor" value={autenticadoPor} onChange={(e) => setAutenticadoPor(e.target.value)} className={CLASSE_INPUT} placeholder="Ex.: DTIC" />
            </div>
          </div>

          {(pagamento?.historico ?? []).length > 0 && (
            <div className="mt-5">
              <p className="text-xs font-medium text-gray-500 uppercase mb-2">Histórico</p>
              <ul className="text-sm text-gray-700 space-y-1">
                {[...(pagamento?.historico ?? [])].reverse().map((h, i) => (
                  <li key={i}>
                    {new Date(h.data).toLocaleDateString('pt-BR')} — {[h.setor, h.etapa].filter(Boolean).join(' - ')}
                    {h.porNome ? <span className="text-gray-400"> ({h.porNome})</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="rounded-md border border-gray-200 p-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label htmlFor="anexoLink" className="block text-sm font-medium text-gray-700">Comprovante (link)</label>
              <input type="text" id="anexoLink" value={anexoLink} onChange={(e) => setAnexoLink(e.target.value)} className={CLASSE_INPUT} placeholder="https://..." />
            </div>
          </div>
        </section>

          </div>
        </details>

        <div className="flex justify-end space-x-3">
          <button type="button" onClick={() => (embutido ? aoTerminar?.() : navigate(-1))} className="bg-white py-2 px-4 border border-gray-300 rounded-md shadow-sm text-sm font-medium text-gray-700 hover:bg-gray-50">
            Cancelar
          </button>
          <button type="submit" disabled={salvando} className="inline-flex justify-center py-2 px-4 border border-transparent shadow-sm text-sm font-medium rounded-md text-white bg-red-700 hover:bg-red-800 disabled:bg-gray-400 disabled:cursor-not-allowed">
            <Save className="-ml-1 mr-2 h-5 w-5" />
            {salvando ? 'Salvando...' : emEdicao ? 'Salvar Alterações' : 'Salvar Pagamento'}
          </button>
        </div>
      </form>

      {reforcoAberto && contrato && (
        <NovoReforcoModal
          contrato={contrato}
          exercicio={exercicio}
          origens={empenhosDoContrato.filter((e) => e.tipo === 'origem')}
          onFechar={() => setReforcoAberto(false)}
          onCriado={(novoId) => setEmpenhoIds((anterior) => (anterior.includes(novoId) ? anterior : [...anterior, novoId]))}
        />
      )}
      {origemAberta && contrato && (
        <NovoEmpenhoOriginalModal
          contrato={contrato}
          exercicio={exercicio}
          onFechar={() => setOrigemAberta(false)}
          onCriado={(novoId) => setEmpenhoIds((anterior) => (anterior.includes(novoId) ? anterior : [...anterior, novoId]))}
        />
      )}
    </div>
  );
}
