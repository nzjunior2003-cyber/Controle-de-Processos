import { competenciaDoPagamento, descreverAndamento, statusDoPagamento, totalPagoDoContrato, valorDoPagamento } from '../../lib/financeiro';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import AcoesContrato from '../../components/contratos/AcoesContrato';
import PaesAcessoriosCard from '../../components/PaesAcessoriosCard';
import { ArrowLeft, FileText, PlusCircle, Save, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { Contrato, ItemContrato } from '../../types';
import { ehProcedimentoArp, saldoDaArp, valorUtilizadoNaArp } from '../../lib/arp';
import { chavesPae } from '../../lib/ordemProcesso';
import { STATUS_PAGAMENTO_LABELS } from '../../types';
import DotacaoOrcamentariaEditor from '../../components/processo/DotacaoOrcamentariaEditor';
import { limparClassificacoes } from '../../lib/orcamento';
import { ID_PLANILHA_CONTRATOS } from '../../lib/csv';
import { getAccessToken, googleSignIn, initAuth } from '../../lib/googleAuth';
import { uploadArquivoContrato } from '../../lib/driveUploadService';
import { enviarEmail, escaparHtml } from '../../lib/emailService';
import { sincronizarContratoNaPlanilha } from '../../lib/sheetsService';
import { sincronizarContratoInstitucional } from '../../lib/sheetsInstitucionalService';
import { contratoParaDadosPlanilha } from '../../lib/planilhaContratos';
import { carregarMilitares, type Militar } from '../../lib/militares';
import BuscaMilitarInput from '../../components/contratos/BuscaMilitarInput';
import {
  formatarMoeda,
  mesclarItensContrato,
  parseValorMonetario,
  somaValorItens,
  OPCOES_FONTE_RECURSO_CONTRATO,
  OPCOES_NATUREZA_DESPESA_CONTRATO,
} from '../../lib/contratos';
import { abrirLink } from '../../lib/linksSeguros';
import { CATEGORIAS_CONTRATO } from '../../lib/categoriasContratos';

/** Unidades de medida mais comuns, oferecidas como sugestão no campo de item. */
const OPCOES_UNIDADE_ITEM = ['UND', 'PCT', 'JG', 'CONJ', 'CX', 'KG', 'L', 'M', 'M²', 'M³'];

interface ItemForm {
  id: string;
  descricao: string;
  unidade: string;
  quantidadeInicial: string;
  valorUnitario: string;
}

function itensParaFormulario(itens?: ItemContrato[]): ItemForm[] {
  return (itens ?? []).map((item) => ({
    id: item.id,
    descricao: item.descricao,
    unidade: item.unidade ?? '',
    quantidadeInicial: String(item.quantidadeInicial),
    // Itens cadastrados antes do valor unitário existir não têm esse
    // campo salvo — cai pra vazio em vez da string "undefined".
    valorUnitario: item.valorUnitario != null ? String(item.valorUnitario) : '',
  }));
}

const CLASSE_INPUT =
  'mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-red-500 focus:border-red-500 sm:text-sm';
const CLASSE_LABEL = 'block text-sm font-medium text-gray-700';

interface FormState {
  pae: string;
  numero: string;
  objeto: string;
  empresa: string;
  cnpj: string;
  contatosFornecedor: string;
  contatoEmail: string;
  contatoTelefone: string;
  valorGlobal: string;
  saldoInicialFinanceiro: string;
  /** Só usado pelo master, na edição, pra corrigir um saldo atual errado (ex.: digitado errado na criação). Vazio = não mexe no saldo atual. */
  saldoAtualFinanceiroCorrigido: string;
  controlaQuantidade: boolean;
  saldoInicialQuantitativo: string;
  inicioVigencia: string;
  fimVigencia: string;
  fiscalTitular: string;
  fiscalEmail: string;
  fiscalTitularContato: string;
  fiscalTitularCargo: string;
  fiscalTitularMf: string;
  fiscalTitularUbm: string;
  fiscalSuplente: string;
  fiscalSuplenteEmail: string;
  fiscalSuplenteContato: string;
  fiscalSuplenteCargo: string;
  fiscalSuplenteMf: string;
  fiscalSuplenteUbm: string;
  portaria: string;
  fonteRecurso: string;
  /** Id da ata (procedimento de ARP/adesão/partícipe) de onde o contrato se originou. */
  arpId: string;
  naturezaDespesa: string;
  categoria: string;
  empenho: string;
  dotacao: string;
  doe: string;
  linkContrato: string;
}

const estadoVazio: FormState = {
  pae: '',
  numero: '',
  objeto: '',
  empresa: '',
  cnpj: '',
  contatosFornecedor: '',
  contatoEmail: '',
  contatoTelefone: '',
  valorGlobal: '',
  saldoInicialFinanceiro: '',
  saldoAtualFinanceiroCorrigido: '',
  controlaQuantidade: false,
  saldoInicialQuantitativo: '',
  inicioVigencia: '',
  fimVigencia: '',
  fiscalTitular: '',
  fiscalEmail: '',
  fiscalTitularContato: '',
  fiscalTitularCargo: '',
  fiscalTitularMf: '',
  fiscalTitularUbm: '',
  fiscalSuplente: '',
  fiscalSuplenteEmail: '',
  fiscalSuplenteContato: '',
  fiscalSuplenteCargo: '',
  fiscalSuplenteMf: '',
  fiscalSuplenteUbm: '',
  portaria: '',
  fonteRecurso: '',
  arpId: '',
  naturezaDespesa: '',
  categoria: '',
  empenho: '',
  dotacao: '',
  doe: '',
  linkContrato: '',
};

function contratoParaFormulario(contrato?: Contrato | null): FormState {
  if (!contrato) return estadoVazio;
  return {
    pae: contrato.pae ?? '',
    numero: contrato.numero ?? '',
    objeto: contrato.objeto ?? '',
    empresa: contrato.empresa ?? '',
    cnpj: contrato.cnpj ?? '',
    contatosFornecedor: contrato.contatosFornecedor ?? '',
    contatoEmail: contrato.contatoEmail ?? '',
    contatoTelefone: contrato.contatoTelefone ?? '',
    valorGlobal: contrato.valorGlobal != null ? String(contrato.valorGlobal) : '',
    saldoInicialFinanceiro:
      contrato.saldoInicialFinanceiro != null ? String(contrato.saldoInicialFinanceiro) : '',
    saldoAtualFinanceiroCorrigido: '',
    controlaQuantidade: contrato.saldoInicialQuantitativo != null,
    saldoInicialQuantitativo:
      contrato.saldoInicialQuantitativo != null ? String(contrato.saldoInicialQuantitativo) : '',
    // O <input type="date"> só aceita "aaaa-mm-dd" — cortar o restante
    // cobre tanto esse formato quanto o ISO completo (com hora) que a
    // sincronização com a planilha grava.
    inicioVigencia: contrato.inicioVigencia ? contrato.inicioVigencia.slice(0, 10) : '',
    fimVigencia: contrato.fimVigencia ? contrato.fimVigencia.slice(0, 10) : '',
    fiscalTitular: contrato.fiscalTitular ?? '',
    fiscalEmail: contrato.fiscalEmail ?? '',
    fiscalTitularContato: contrato.fiscalTitularContato ?? '',
    fiscalTitularCargo: contrato.fiscalTitularCargo ?? '',
    fiscalTitularMf: contrato.fiscalTitularMf ?? '',
    fiscalTitularUbm: contrato.fiscalTitularUbm ?? '',
    fiscalSuplente: contrato.fiscalSuplente ?? '',
    fiscalSuplenteEmail: contrato.fiscalSuplenteEmail ?? '',
    fiscalSuplenteContato: contrato.fiscalSuplenteContato ?? '',
    fiscalSuplenteCargo: contrato.fiscalSuplenteCargo ?? '',
    fiscalSuplenteMf: contrato.fiscalSuplenteMf ?? '',
    fiscalSuplenteUbm: contrato.fiscalSuplenteUbm ?? '',
    portaria: contrato.portaria ?? '',
    fonteRecurso: contrato.fonteRecurso ?? '',
    arpId: contrato.arpId ?? '',
    naturezaDespesa: contrato.naturezaDespesa ?? '',
    categoria: contrato.categoria ?? '',
    empenho: contrato.empenho ?? '',
    dotacao: contrato.dotacao ?? '',
    doe: contrato.doe ?? '',
    linkContrato: contrato.linkContrato ?? '',
  };
}

/**
 * Cadastro/edição de Contrato, como página normal (antes era um modal).
 * Em modo de cadastro, o Gestor informa o saldo inicial (financeiro e,
 * opcionalmente, quantitativo) que servirá de base para o abatimento das
 * execuções (NFs) lançadas depois.
 */
export default function ContratoForm() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { contratos, addContrato, updateContrato, deleteContrato, usuarioAtual, pagamentos, procedimentos, processos } = useApp();

  const contrato = id ? contratos.find((c) => c.id === id) ?? null : null;
  const emEdicao = !!id;
  // Só trava o controle por quantidade quando o contrato JÁ tinha essa
  // baseline definida antes desta edição (evita alterar o saldo depois
  // de execuções já lançadas) — um contrato que nunca teve isso
  // configurado (ex.: importado da planilha, que não rastreia
  // quantidade) pode ativar normalmente na edição.
  const controleQuantidadeJaEstabelecido = contrato?.saldoInicialQuantitativo != null;

  useEffect(() => {
    const cancelar = initAuth();
    return () => cancelar();
  }, []);

  const [militares, setMilitares] = useState<Militar[]>([]);
  useEffect(() => {
    let cancelado = false;
    carregarMilitares()
      .then((lista) => {
        if (!cancelado) setMilitares(lista);
      })
      .catch((erro) => console.error('Erro ao carregar a planilha de militares:', erro));
    return () => {
      cancelado = true;
    };
  }, []);

  const [form, setForm] = useState<FormState>(() => contratoParaFormulario(contrato));
  const [itensForm, setItensForm] = useState<ItemForm[]>(() => itensParaFormulario(contrato?.itens));
  const [arquivoContrato, setArquivoContrato] = useState<File | null>(null);
  const [arquivoEmpenho, setArquivoEmpenho] = useState<File | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const mostrarItens = form.controlaQuantidade;

  const handleItemChange = (id: string, campo: keyof Omit<ItemForm, 'id'>, valor: string) => {
    setItensForm((anterior) =>
      anterior.map((item) => (item.id === id ? { ...item, [campo]: valor } : item)),
    );
  };

  const handleAddItem = () => {
    setItensForm((anterior) => [
      ...anterior,
      { id: crypto.randomUUID(), descricao: '', unidade: '', quantidadeInicial: '', valorUnitario: '' },
    ]);
  };

  const handleRemoveItem = (id: string) => {
    setItensForm((anterior) => anterior.filter((item) => item.id !== id));
  };

  const itensValidos = itensForm.filter((item) => item.descricao.trim());
  const totalItens = somaValorItens(
    itensValidos.map((item) => ({
      quantidadeInicial: Number(item.quantidadeInicial) || 0,
      valorUnitario: parseValorMonetario(item.valorUnitario) || 0,
    })),
  );
  const valorGlobalNumero = parseValorMonetario(form.valorGlobal) || 0;
  // Itens antigos (de antes do valor unitário existir) ficam com
  // valorUnitario zerado — não dá pra validar contra o Valor Global
  // nesse caso, ou qualquer edição nesse contrato (mesmo sem relação
  // com itens) ficaria travada sem explicação nenhuma. Só bloqueia
  // quando os itens têm de fato um preço lançado.
  const itensSemPreco = itensValidos.some((item) => !(parseValorMonetario(item.valorUnitario) > 0));
  // Poucos centavos de diferença por arredondamento não devem travar o
  // cadastro — só sinaliza quando a diferença é de fato relevante.
  const totalItensDivergente =
    mostrarItens &&
    itensValidos.length > 0 &&
    !itensSemPreco &&
    Math.abs(totalItens - valorGlobalNumero) > 0.01;
  const totalQuantidadeItens = itensValidos.reduce(
    (acc, item) => acc + (Number(item.quantidadeInicial) || 0),
    0,
  );

  // Processo (Apoio e Suprimento) de origem do contrato, pelo PAE — se ele indicou uma ata do Órgão, o contrato precisa conferir com isso.
  const processoDoContrato =
    processos.find((p) => p.numero_processo === form.pae.trim()) ??
    (chavesPae(form.pae)[0] ? processos.find((p) => chavesPae(p.numero_processo)[0] === chavesPae(form.pae)[0]) : undefined);
  const usoDaAta = processoDoContrato?.arpUtilizada ?? null;

  // Ata (ARP / adesão / partícipe) deste contrato: escolhida à mão ou achada pelo PAE informado.
  const ataDoPae = useMemo(
    () => (form.pae.trim() ? procedimentos.filter(ehProcedimentoArp).find((proc) => proc.pae.trim() === form.pae.trim()) : undefined),
    [procedimentos, form.pae],
  );
  const ataEscolhida = procedimentos.find((proc) => proc.id === form.arpId);
  const saldoAta = useMemo(() => {
    if (!ataEscolhida) return null;
    // O processo de origem sai da conta: o contrato dele substitui o que o processo tinha declarado.
    const saldo = saldoDaArp(
      ataEscolhida,
      contratos.filter((c) => c.id !== contrato?.id),
      processos.filter((p) => p.id !== processoDoContrato?.id),
    );
    return { ...saldo, restante: saldo.registrado - saldo.utilizado - (parseValorMonetario(form.valorGlobal) || 0) };
  }, [ataEscolhida, contratos, processos, processoDoContrato?.id, contrato?.id, form.valorGlobal]);

  const preencherDaAta = (ata: (typeof procedimentos)[number]) =>
    setForm((anterior) => ({
      ...anterior,
      objeto: anterior.objeto || ata.objeto || '',
      cnpj: anterior.cnpj || (/\d/.test(ata.fornecedor ?? '') ? (ata.fornecedor ?? '') : ''),
    }));

  const escolherAta = (valor: string) => {
    handleChange('arpId', valor);
    const ata = procedimentos.find((proc) => proc.id === valor);
    if (ata) preencherDaAta(ata);
  };

  // Ao informar o PAE de uma ata, o contrato é vinculado a ela sozinho.
  useEffect(() => {
    if (ataDoPae && !form.arpId) {
      setForm((anterior) => (anterior.arpId ? anterior : { ...anterior, arpId: ataDoPae.id }));
      preencherDaAta(ataDoPae);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ataDoPae?.id]);

  // Contrato novo de um processo que usa uma ata do Órgão: liga a ata, traz o valor e os itens declarados no processo.
  useEffect(() => {
    if (!usoDaAta || contrato) return;
    const ata = procedimentos.find((proc) => proc.id === usoDaAta.arpId);
    if (ata) preencherDaAta(ata);
    const itensUsados = usoDaAta.itens ?? [];
    setForm((anterior) => ({
      ...anterior,
      arpId: anterior.arpId || usoDaAta.arpId,
      valorGlobal: anterior.valorGlobal || String(valorUtilizadoNaArp(usoDaAta) || ''),
      controlaQuantidade: anterior.controlaQuantidade || itensUsados.length > 0,
    }));
    if (itensUsados.length > 0) {
      setItensForm((anterior) =>
        anterior.length > 0
          ? anterior
          : itensUsados.map((item) => ({
              id: crypto.randomUUID(),
              descricao: item.descricao,
              unidade: '',
              quantidadeInicial: String(item.quantidade),
              valorUnitario: String(item.valorUnitario),
            })),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processoDoContrato?.id]);

  // Dotação orçamentária que já veio do Apoio e Suprimento (checklist do processo) ou do próprio contrato.
  const dotacoesDoContrato = contrato?.dotacoes_orcamentarias?.length
    ? limparClassificacoes(contrato.dotacoes_orcamentarias)
    : limparClassificacoes(processoDoContrato?.dotacoes_orcamentarias ?? []);

  const camposInvalidos =
    !form.numero ||
    !form.objeto ||
    !form.empresa ||
    !form.valorGlobal ||
    !form.inicioVigencia ||
    !form.fimVigencia ||
    totalItensDivergente;

  const handleChange = (campo: keyof FormState, valor: string | boolean) => {
    setForm((anterior) => ({ ...anterior, [campo]: valor }));
  };

  const handleSalvar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (camposInvalidos) return;
    setSalvando(true);
    setErro(null);
    try {
      // Pede a autorização do Google ANTES de gravar no Firestore: feita
      // depois, o popup de login perde a associação com o clique do
      // usuário e a maioria dos navegadores bloqueia silenciosamente.
      // O mesmo token serve tanto pra sincronizar com a planilha quanto
      // pra anexar o PDF do contrato no Drive.
      let googleToken: string | null = null;
      let erroGoogle: unknown = null;
      try {
        googleToken = await getAccessToken();
        if (!googleToken) {
          const resultado = await googleSignIn();
          googleToken = resultado?.accessToken ?? null;
        }
      } catch (erroAuth) {
        erroGoogle = erroAuth;
      }

      // O upload vai sempre pro Drive institucional (conta fixa ggc.cbmpa@gmail.com,
      // configurada no servidor) — não depende de qual conta Google a
      // pessoa logada autenticou, então todo documento do contrato cai
      // sempre na mesma pasta, não espalhado pelo Drive de cada um.
      let contratoPdfLink: string | null | undefined;
      let empenhoPdfLink: string | null | undefined;
      const pastaContrato = `Contrato ${form.numero} - ${form.empresa}`;
      if (arquivoContrato) {
        try {
          const arquivo = new File(
            [arquivoContrato],
            `Contrato_${form.numero.replace(/\//g, '-')}.pdf`,
            { type: arquivoContrato.type || 'application/pdf' },
          );
          contratoPdfLink = await uploadArquivoContrato(pastaContrato, arquivo);
        } catch (erroUpload) {
          console.error('Erro ao anexar o PDF do contrato:', erroUpload);
          alert(
            'Não foi possível anexar o PDF do contrato: ' +
              (erroUpload instanceof Error ? erroUpload.message : String(erroUpload)),
          );
        }
      }
      if (arquivoEmpenho) {
        try {
          const arquivo = new File(
            [arquivoEmpenho],
            `Empenho_${form.numero.replace(/\//g, '-')}.pdf`,
            { type: arquivoEmpenho.type || 'application/pdf' },
          );
          empenhoPdfLink = await uploadArquivoContrato(pastaContrato, arquivo);
        } catch (erroUpload) {
          console.error('Erro ao anexar a Nota de Empenho:', erroUpload);
          alert(
            'Não foi possível anexar a Nota de Empenho: ' +
              (erroUpload instanceof Error ? erroUpload.message : String(erroUpload)),
          );
        }
      }

      const dados: Omit<Contrato, 'id'> = {
        pae: form.pae,
        numero: form.numero,
        objeto: form.objeto,
        empresa: form.empresa,
        cnpj: form.cnpj || '',
        contatosFornecedor: form.contatosFornecedor || '',
        contatoEmail: form.contatoEmail || '',
        contatoTelefone: form.contatoTelefone || '',
        valorGlobal: parseValorMonetario(form.valorGlobal) || 0,
        // O saldo inicial e sempre o valor inicial do contrato (no cadastro); depois so os pagamentos o abatem.
        saldoInicialFinanceiro: emEdicao
          ? (contrato?.saldoInicialFinanceiro ?? (parseValorMonetario(form.valorGlobal) || 0))
          : parseValorMonetario(form.valorGlobal) || 0,
        // Em cadastro, o AppContext força saldoAtual = saldoInicial; em
        // edição, o saldo atual só muda se o master usar o campo de
        // correção manual — do contrário mantém o valor já existente.
        saldoAtualFinanceiro: emEdicao
          ? (form.saldoAtualFinanceiroCorrigido !== ''
              ? parseValorMonetario(form.saldoAtualFinanceiroCorrigido)
              : (contrato?.saldoAtualFinanceiro ?? (parseValorMonetario(form.valorGlobal) || 0)))
          : parseValorMonetario(form.valorGlobal) || 0,
        ...(form.controlaQuantidade
          ? {
              // O saldo quantitativo agregado agora vem da soma das
              // quantidades dos itens, não de um número digitado à parte.
              saldoInicialQuantitativo: totalQuantidadeItens,
              saldoAtualQuantitativo: emEdicao
                ? (contrato?.saldoAtualQuantitativo ?? totalQuantidadeItens)
                : totalQuantidadeItens,
            }
          : {}),
        inicioVigencia: form.inicioVigencia,
        fimVigencia: form.fimVigencia,
        fiscalTitular: form.fiscalTitular || '',
        fiscalEmail: form.fiscalEmail || '',
        fiscalTitularContato: form.fiscalTitularContato || '',
        fiscalTitularCargo: form.fiscalTitularCargo || '',
        fiscalTitularMf: form.fiscalTitularMf || '',
        fiscalTitularUbm: form.fiscalTitularUbm || '',
        fiscalSuplente: form.fiscalSuplente || '',
        fiscalSuplenteEmail: form.fiscalSuplenteEmail || '',
        fiscalSuplenteContato: form.fiscalSuplenteContato || '',
        fiscalSuplenteCargo: form.fiscalSuplenteCargo || '',
        fiscalSuplenteMf: form.fiscalSuplenteMf || '',
        fiscalSuplenteUbm: form.fiscalSuplenteUbm || '',
        portaria: form.portaria || '',
        fonteRecurso: form.fonteRecurso || '',
        arpId: form.arpId || '',
        naturezaDespesa: form.naturezaDespesa || '',
        categoria: form.categoria || '',
        empenho: form.empenho || '',
        dotacao: form.dotacao || '',
        doe: form.doe || '',
        linkContrato: form.linkContrato || null,
        ...(mostrarItens
          ? {
              itens: mesclarItensContrato(
                contrato?.itens ?? [],
                itensValidos.map((item) => ({
                  id: item.id,
                  descricao: item.descricao.trim(),
                  // Não usar `unidade.trim() || undefined`: o Firestore
                  // rejeita `undefined` em qualquer campo do update,
                  // mesmo dentro de um array — omitir a chave em vez de
                  // setá-la como undefined.
                  ...(item.unidade.trim() ? { unidade: item.unidade.trim() } : {}),
                  quantidadeInicial: Number(item.quantidadeInicial) || 0,
                  valorUnitario: parseValorMonetario(item.valorUnitario) || 0,
                })),
              ),
            }
          : {}),
        ...(contratoPdfLink !== undefined ? { contratoPdfLink } : {}),
        ...(empenhoPdfLink !== undefined ? { empenhoPdfLink } : {}),
      };

      let contratoId: string;
      if (emEdicao && id) {
        await updateContrato(id, dados);
        contratoId = id;
      } else {
        contratoId = await addContrato(dados);
      }

      if (!googleToken) {
        alert(
          'O contrato foi salvo no sistema, mas não foi possível conectar ao Google para ' +
            'replicar na planilha automaticamente' +
            (erroGoogle instanceof Error ? `: ${erroGoogle.message}` : '.') +
            ' Adicione/atualize a linha manualmente ou tente sincronizar depois.',
        );
      } else {
        try {
          const linha = await sincronizarContratoNaPlanilha(
            googleToken,
            ID_PLANILHA_CONTRATOS,
            contratoParaDadosPlanilha(dados),
            contrato?.planilha_linha,
          );
          if (linha !== contrato?.planilha_linha) {
            await updateContrato(contratoId, { planilha_linha: linha });
          }
        } catch (erroPlanilha) {
          console.error('Erro ao gravar o contrato na planilha:', erroPlanilha);
          alert(
            'O contrato foi salvo no sistema, mas não foi possível gravá-lo na planilha automaticamente: ' +
              (erroPlanilha instanceof Error ? erroPlanilha.message : String(erroPlanilha)),
          );
        }
      }

      // Espelha o mesmo contrato na planilha institucional (Drive fixo,
      // ver server.ts) — best-effort, nunca bloqueia o cadastro.
      try {
        await sincronizarContratoInstitucional(contratoParaDadosPlanilha(dados));
      } catch (erroInstitucional) {
        console.error('Erro ao sincronizar a planilha institucional:', erroInstitucional);
        alert(
          'O contrato foi salvo no sistema, mas não foi possível atualizar a planilha institucional: ' +
            (erroInstitucional instanceof Error ? erroInstitucional.message : String(erroInstitucional)),
        );
      }

      // Avisa por e-mail sempre que um fiscal/suplente é definido ou
      // substituído — compara com o que já estava salvo antes (não
      // dispara de novo se a edição não mexeu nesses campos).
      const vigenciaFormatada = form.fimVigencia
        ? new Date(`${form.fimVigencia}T00:00:00`).toLocaleDateString('pt-BR')
        : 'não informada';
      try {
        if (dados.fiscalEmail && dados.fiscalEmail !== (contrato?.fiscalEmail ?? '')) {
          await enviarEmail({
            to: dados.fiscalEmail,
            subject: `Você foi designado Fiscal do Contrato ${form.numero}`,
            html: `
              <h2>Designação de Fiscal — Contrato ${escaparHtml(form.numero)}</h2>
              <p>Prezado(a) ${escaparHtml(form.fiscalTitular || 'Fiscal')},</p>
              <p>Você foi designado(a) <b>Fiscal Titular</b> do contrato <b>${escaparHtml(form.numero)}</b>
              (${escaparHtml(form.empresa)}), com vigência até ${vigenciaFormatada}.</p>
              <p>Acesse o sistema, módulo Fiscal do Contrato, para mais detalhes.</p>
            `,
          });
        }
        if (
          dados.fiscalSuplenteEmail &&
          dados.fiscalSuplenteEmail !== (contrato?.fiscalSuplenteEmail ?? '')
        ) {
          await enviarEmail({
            to: dados.fiscalSuplenteEmail,
            subject: `Você foi designado Fiscal Suplente do Contrato ${form.numero}`,
            html: `
              <h2>Designação de Fiscal Suplente — Contrato ${escaparHtml(form.numero)}</h2>
              <p>Prezado(a) ${escaparHtml(form.fiscalSuplente || 'Fiscal Suplente')},</p>
              <p>Você foi designado(a) <b>Fiscal Suplente</b> do contrato <b>${escaparHtml(form.numero)}</b>
              (${escaparHtml(form.empresa)}), com vigência até ${vigenciaFormatada}.</p>
              <p>Acesse o sistema, módulo Fiscal do Contrato, para mais detalhes.</p>
            `,
          });
        }
      } catch (erroEmail) {
        console.error('Erro ao notificar o novo fiscal/suplente por e-mail:', erroEmail);
        alert(
          'O contrato foi salvo, mas não foi possível enviar o e-mail de aviso ao novo fiscal/suplente: ' +
            (erroEmail instanceof Error ? erroEmail.message : String(erroEmail)),
        );
      }

      // Volta pro módulo de onde a pessoa veio: quem é do perfil Contratos e
      // ARP's edita o contrato por aqui, mas trabalha na tela dele.
      navigate(usuarioAtual?.perfil === 'contratos' ? '/sistema/contratos-arps' : '/sistema/gestao-contratos');
    } catch (erroCapturado) {
      setErro(
        erroCapturado instanceof Error
          ? erroCapturado.message
          : 'Não foi possível salvar o contrato.',
      );
    } finally {
      setSalvando(false);
    }
  };

  const [excluindo, setExcluindo] = useState(false);

  const handleExcluir = async () => {
    if (!contrato) return;
    const confirmado = window.confirm(
      [
        `Excluir o contrato nº ${contrato.numero} (${contrato.empresa}, ${formatarMoeda(contrato.valorGlobal)})?`,
        '',
        'Use isso só para cadastro em duplicidade. A exclusão fica registrada na auditoria.',
        'Se o número ainda estiver na planilha "Gestão de Contratos", a sincronização pode recriá-lo — ' +
          'nesse caso, exclua o outro cadastro ou remova a linha da planilha.',
      ].join('\n'),
    );
    if (!confirmado) return;
    setExcluindo(true);
    setErro(null);
    try {
      await deleteContrato(contrato.id);
      navigate(usuarioAtual?.perfil === 'contratos' ? '/sistema/contratos-arps' : '/sistema/gestao-contratos');
    } catch (erroCapturado) {
      setErro(erroCapturado instanceof Error ? erroCapturado.message : 'Não foi possível excluir o contrato.');
    } finally {
      setExcluindo(false);
    }
  };

  const podeEditarContrato =
    usuarioAtual?.perfil === 'master' || usuarioAtual?.perfil === 'gestao' || usuarioAtual?.perfil === 'contratos';
  if (!podeEditarContrato) {
    return (
      <div className="p-8 text-center text-gray-500">
        Você não tem permissão para cadastrar ou editar contratos.
      </div>
    );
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
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            {emEdicao ? `Editar Contrato nº ${contrato?.numero}` : 'Novo Contrato'}
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            {emEdicao
              ? 'Atualize os dados cadastrais do contrato.'
              : 'Cadastre um novo contrato, informando o saldo inicial que servirá de base para as execuções (NFs).'}
          </p>
        </div>
        {emEdicao && usuarioAtual?.perfil === 'master' && (
          <button
            type="button"
            onClick={handleExcluir}
            disabled={excluindo}
            title="Exclui o contrato (use para cadastro em duplicidade). Só é possível se não houver lançamentos nele."
            className="ml-auto inline-flex items-center px-3 py-1.5 border border-red-200 shadow-sm text-sm font-medium rounded-md text-red-700 bg-white hover:bg-red-50 disabled:opacity-50"
          >
            <Trash2 className="-ml-1 mr-1.5 h-4 w-4" />
            {excluindo ? 'Excluindo...' : 'Excluir contrato'}
          </button>
        )}
      </div>

      <div className="bg-white shadow-sm rounded-lg border border-gray-200">
        <form onSubmit={handleSalvar} className="p-6 space-y-6">
          {erro && (
            <div className="bg-red-50 border border-red-200 text-red-800 text-sm rounded-md p-3">
              {erro}
            </div>
          )}

          {totalItensDivergente && (
            <div className="bg-red-50 border border-red-200 text-red-800 text-sm rounded-md p-3">
              Não é possível salvar: o total dos itens do contrato (mais abaixo, em "Vigência e
              Valores") não bate com o Valor Global. Ajuste os valores dos itens ou o Valor Global
              antes de salvar.
            </div>
          )}

          <div>
            <h4 className="text-base font-medium text-gray-900 mb-4 border-b border-gray-200 pb-2">
              Identificação
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={CLASSE_LABEL}>Nº do Processo (PAE)</label>
                <input
                  type="text"
                  value={form.pae}
                  onChange={(e) => handleChange('pae', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div className="hidden md:block" />
              <div className="md:col-span-2 rounded-md border border-teal-200 bg-teal-50/40 p-4">
                <label className={CLASSE_LABEL}>Origem do contrato — ARP / Adesão / Partícipe</label>
                <select
                  value={form.arpId}
                  onChange={(e) => escolherAta(e.target.value)}
                  className={`${CLASSE_INPUT} bg-white`}
                >
                  <option value="">Nenhuma — contrato não vem de ata</option>
                  {procedimentos.filter(ehProcedimentoArp).map((proc) => (
                    <option key={proc.id} value={proc.id}>
                      {proc.modalidade} {proc.documento_referencia || proc.numero} — {proc.pae || 'sem PAE'} — {proc.fornecedor || proc.objeto}
                    </option>
                  ))}
                </select>
                {ataDoPae && form.arpId === ataDoPae.id && (
                  <p className="mt-1 text-xs text-teal-700">Vinculada automaticamente pelo número do PAE.</p>
                )}
                {usoDaAta && (() => {
                  const valorProcesso = valorUtilizadoNaArp(usoDaAta);
                  const normalizar = (t: string) => t.trim().toLowerCase();
                  const itensDiferentes = (usoDaAta.itens ?? []).filter((uso) => {
                    const doContrato = itensValidos.find((i) => normalizar(i.descricao) === normalizar(uso.descricao));
                    return !doContrato || Number(doContrato.quantidadeInicial) !== uso.quantidade;
                  });
                  const valorDiferente = valorProcesso > 0 && Math.abs(valorGlobalNumero - valorProcesso) > 0.01;
                  const ataDiferente = form.arpId !== usoDaAta.arpId;
                  const ok = !valorDiferente && itensDiferentes.length === 0 && !ataDiferente;
                  return (
                    <div className={`mt-3 rounded-md border p-3 text-xs ${ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-300 bg-amber-50 text-amber-900'}`} role={ok ? undefined : 'alert'}>
                      <p>
                        O processo {processoDoContrato?.numero_processo} indicou usar <strong>{formatarMoeda(valorProcesso)}</strong> desta ata
                        {(usoDaAta.itens?.length ?? 0) > 0 ? ` (${usoDaAta.itens?.map((i) => `${i.quantidade}× ${i.descricao}`).join(', ')})` : ''}.
                      </p>
                      {ataDiferente && <p className="mt-1">Este contrato não está ligado à ata indicada pelo processo.</p>}
                      {valorDiferente && (
                        <p className="mt-1">O valor global do contrato ({formatarMoeda(valorGlobalNumero)}) é diferente do valor indicado no processo.</p>
                      )}
                      {itensDiferentes.map((uso) => (
                        <p key={uso.idx} className="mt-1">Item &quot;{uso.descricao}&quot;: o processo indicou {uso.quantidade} e o contrato não confere.</p>
                      ))}
                      {ok && <p className="mt-1">Valor e itens do contrato conferem com o processo.</p>}
                    </div>
                  );
                })()}
                {ataEscolhida ? (
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-2 text-xs text-gray-700">
                    <p><span className="block text-gray-500">Tipo</span><strong>{ataEscolhida.modalidade}</strong></p>
                    <p><span className="block text-gray-500">Nº da ARP</span><strong>{ataEscolhida.documento_referencia || ataEscolhida.numero || '—'}</strong></p>
                    <p><span className="block text-gray-500">PAE da ata</span><strong>{ataEscolhida.pae || '—'}</strong></p>
                    <p><span className="block text-gray-500">Órgão gerenciador</span><strong>{ataEscolhida.orgaoGerenciador || '—'}</strong></p>
                    <p><span className="block text-gray-500">Vigência da ARP</span><strong>{ataEscolhida.vigenciaArp ? new Date(ataEscolhida.vigenciaArp + 'T00:00:00').toLocaleDateString('pt-BR') : '—'}</strong></p>
                    <p><span className="block text-gray-500">Fornecedor</span><strong>{ataEscolhida.fornecedor || '—'}</strong></p>
                    <p className="sm:col-span-3"><span className="block text-gray-500">Objeto</span><strong>{ataEscolhida.objeto || '—'}</strong></p>
                    {saldoAta && (
                      <p className={`sm:col-span-3 ${saldoAta.registrado > 0 && saldoAta.restante < 0 ? 'text-red-700' : ''}`}>
                        {saldoAta.registrado > 0
                          ? `Registrado ${formatarMoeda(saldoAta.registrado)} · já contratado por outros ${formatarMoeda(saldoAta.utilizado)} · saldo após este contrato ${formatarMoeda(saldoAta.restante)}`
                          : 'Informe o valor homologado ou os itens solicitados na ata para calcular o saldo dela.'}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-gray-500">
                    Se o PAE informado for de uma ata (ARP, adesão ou partícipe), ela é vinculada sozinha. O vínculo controla o saldo da ata nas compras futuras.
                  </p>
                )}
              </div>
              <div>
                <label className={CLASSE_LABEL}>Nº do Contrato (nnnn/aaaa)</label>
                <input
                  type="text"
                  value={form.numero}
                  onChange={(e) => handleChange('numero', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>Nº do DOE (Diário Oficial de publicação)</label>
                <input
                  type="text"
                  value={form.doe}
                  onChange={(e) => handleChange('doe', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div className="md:col-span-2">
                <label className={CLASSE_LABEL}>Objeto</label>
                <textarea
                  rows={2}
                  value={form.objeto}
                  onChange={(e) => handleChange('objeto', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>Empresa Contratada</label>
                <input
                  type="text"
                  value={form.empresa}
                  onChange={(e) => handleChange('empresa', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>CNPJ</label>
                <input
                  type="text"
                  value={form.cnpj}
                  onChange={(e) => handleChange('cnpj', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>Contato do Fornecedor</label>
                <input
                  type="text"
                  value={form.contatosFornecedor}
                  onChange={(e) => handleChange('contatosFornecedor', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>E-mail do Fornecedor</label>
                <input
                  type="email"
                  value={form.contatoEmail}
                  onChange={(e) => handleChange('contatoEmail', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>Telefone do Fornecedor</label>
                <input
                  type="text"
                  value={form.contatoTelefone}
                  onChange={(e) => handleChange('contatoTelefone', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>Link do Contrato</label>
                <input
                  type="text"
                  value={form.linkContrato}
                  onChange={(e) => handleChange('linkContrato', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>PDF do Contrato</label>
                <input
                  type="file"
                  accept=".pdf"
                  onChange={(e) => setArquivoContrato(e.target.files ? e.target.files[0] : null)}
                  className="mt-1 block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded file:border-0 file:text-sm file:font-semibold file:bg-red-50 file:text-red-700 hover:file:bg-red-100"
                />
                {contrato?.contratoPdfLink && !arquivoContrato && (
                  <a
                    href="#"
                    onClick={(e) => { e.preventDefault(); void abrirLink(contrato.contratoPdfLink); }}
                    className="mt-1 inline-flex items-center text-xs text-red-600 hover:text-red-800 font-medium"
                  >
                    <FileText className="w-3 h-3 mr-1" />
                    Ver PDF já anexado (escolher outro arquivo substitui)
                  </a>
                )}
              </div>
            </div>
          </div>

          <div>
            <h4 className="text-base font-medium text-gray-900 mb-4 border-b border-gray-200 pb-2">
              Vigência e Valores
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={CLASSE_LABEL}>Início da Vigência</label>
                <input
                  type="date"
                  value={form.inicioVigencia}
                  onChange={(e) => handleChange('inicioVigencia', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>Fim da Vigência</label>
                <input
                  type="date"
                  value={form.fimVigencia}
                  onChange={(e) => handleChange('fimVigencia', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>Valor Global (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Ex.: 19.239,92"
                  value={form.valorGlobal}
                  onChange={(e) => handleChange('valorGlobal', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>Saldo Financeiro Inicial (R$)</label>
                <input
                  type="text"
                  value={formatarMoeda(emEdicao ? (contrato?.saldoInicialFinanceiro ?? valorGlobalNumero) : valorGlobalNumero)}
                  className={`${CLASSE_INPUT} bg-gray-50 text-gray-600`}
                  disabled
                  readOnly
                  title="O saldo inicial é igual ao valor do contrato e é abatido conforme os pagamentos são lançados."
                />
                <p className="mt-1 text-xs text-gray-500">Igual ao valor do contrato; é abatido conforme os pagamentos forem lançados.</p>
              </div>
              {emEdicao && usuarioAtual?.perfil === 'master' && (
                <div>
                  <label className={CLASSE_LABEL}>
                    Corrigir Saldo Atual (R$){' '}
                    <span className="text-xs font-normal text-gray-500">
                      (só master — deixe em branco pra não alterar)
                    </span>
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder={`Atual: ${formatarMoeda(contrato?.saldoAtualFinanceiro ?? 0)}`}
                    value={form.saldoAtualFinanceiroCorrigido}
                    onChange={(e) => handleChange('saldoAtualFinanceiroCorrigido', e.target.value)}
                    className={CLASSE_INPUT}
                  />
                </div>
              )}
              <div className="md:col-span-2 flex items-center gap-2">
                <input
                  id="controlaQuantidade"
                  type="checkbox"
                  checked={form.controlaQuantidade}
                  onChange={(e) => handleChange('controlaQuantidade', e.target.checked)}
                  disabled={controleQuantidadeJaEstabelecido}
                  className="h-4 w-4 text-red-600 focus:ring-red-500 border-gray-300 rounded"
                />
                <label htmlFor="controlaQuantidade" className="text-sm text-gray-700">
                  Este contrato também tem controle de saldo por quantidade (bens/materiais)
                </label>
              </div>
              {mostrarItens && (
                <div className="md:col-span-2">
                  <p className="text-sm text-gray-500 mb-3">
                    Informe os itens do contrato — o saldo de quantidade é abatido item a item a
                    cada execução (NF) que informar consumo/recebimento.
                  </p>
                  <div className="space-y-3">
                    {itensForm.map((item) => {
                      const totalItem = (Number(item.quantidadeInicial) || 0) * (parseValorMonetario(item.valorUnitario) || 0);
                      return (
                        <div key={item.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start">
                          <input
                            type="text"
                            placeholder="Item (nome do objeto)"
                            value={item.descricao}
                            onChange={(e) => handleItemChange(item.id, 'descricao', e.target.value)}
                            className={`${CLASSE_INPUT} sm:col-span-4`}
                          />
                          <input
                            type="text"
                            list="opcoes-unidade-item"
                            placeholder="Unidade"
                            value={item.unidade}
                            onChange={(e) => handleItemChange(item.id, 'unidade', e.target.value)}
                            className={`${CLASSE_INPUT} sm:col-span-1`}
                          />
                          <input
                            type="number"
                            placeholder="Quantidade"
                            value={item.quantidadeInicial}
                            onChange={(e) => handleItemChange(item.id, 'quantidadeInicial', e.target.value)}
                            className={`${CLASSE_INPUT} sm:col-span-2`}
                          />
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="Valor Unitário (R$)"
                            value={item.valorUnitario}
                            onChange={(e) => handleItemChange(item.id, 'valorUnitario', e.target.value)}
                            className={`${CLASSE_INPUT} sm:col-span-2`}
                          />
                          <div className={`${CLASSE_INPUT} sm:col-span-2 bg-gray-50 text-gray-700 flex items-center`}>
                            {formatarMoeda(totalItem)}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item.id)}
                            className="sm:col-span-1 flex items-center justify-center text-gray-400 hover:text-red-600 py-2"
                            title="Remover item"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })}
                    <datalist id="opcoes-unidade-item">
                      {OPCOES_UNIDADE_ITEM.map((opcao) => (
                        <option key={opcao} value={opcao} />
                      ))}
                    </datalist>
                    <button
                      type="button"
                      onClick={handleAddItem}
                      className="inline-flex items-center text-sm font-medium text-red-700 hover:text-red-800"
                    >
                      <PlusCircle className="w-4 h-4 mr-1" />
                      Adicionar item
                    </button>
                  </div>

                  {itensValidos.length > 0 && (
                    <div
                      className={`mt-3 text-sm font-medium flex justify-between rounded-md p-3 ${
                        totalItensDivergente
                          ? 'bg-red-50 text-red-700 border border-red-200'
                          : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      }`}
                    >
                      <span>Total dos itens: {formatarMoeda(totalItens)}</span>
                      <span>Valor Global do contrato: {formatarMoeda(valorGlobalNumero)}</span>
                    </div>
                  )}
                  {totalItensDivergente && (
                    <p className="mt-1 text-xs text-red-600">
                      O total dos itens precisa bater com o Valor Global do contrato antes de salvar.
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          <div>
            <h4 className="text-base font-medium text-gray-900 mb-4 border-b border-gray-200 pb-2">
              Fiscalização
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={CLASSE_LABEL}>Fiscal Titular</label>
                <BuscaMilitarInput
                  militares={militares}
                  value={form.fiscalTitular}
                  onChange={(valor) => handleChange('fiscalTitular', valor)}
                  onSelecionar={(militar) =>
                    setForm((anterior) => ({
                      ...anterior,
                      fiscalTitularCargo: militar.cargo,
                      fiscalTitularMf: militar.mf,
                      fiscalTitularUbm: militar.ubm || anterior.fiscalTitularUbm,
                    }))
                  }
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>E-mail do Fiscal Titular</label>
                <input
                  type="email"
                  value={form.fiscalEmail}
                  onChange={(e) => handleChange('fiscalEmail', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>Contato do Fiscal Titular</label>
                <input
                  type="text"
                  value={form.fiscalTitularContato}
                  onChange={(e) => handleChange('fiscalTitularContato', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>Cargo do Fiscal Titular</label>
                <input
                  type="text"
                  value={form.fiscalTitularCargo}
                  onChange={(e) => handleChange('fiscalTitularCargo', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>MF do Fiscal Titular</label>
                <input
                  type="text"
                  value={form.fiscalTitularMf}
                  onChange={(e) => handleChange('fiscalTitularMf', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>UBM do Fiscal Titular</label>
                <input
                  type="text"
                  value={form.fiscalTitularUbm}
                  onChange={(e) => handleChange('fiscalTitularUbm', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>Fiscal Suplente</label>
                <BuscaMilitarInput
                  militares={militares}
                  value={form.fiscalSuplente}
                  onChange={(valor) => handleChange('fiscalSuplente', valor)}
                  onSelecionar={(militar) =>
                    setForm((anterior) => ({
                      ...anterior,
                      fiscalSuplenteCargo: militar.cargo,
                      fiscalSuplenteMf: militar.mf,
                      fiscalSuplenteUbm: militar.ubm || anterior.fiscalSuplenteUbm,
                    }))
                  }
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>E-mail do Fiscal Suplente</label>
                <input
                  type="email"
                  value={form.fiscalSuplenteEmail}
                  onChange={(e) => handleChange('fiscalSuplenteEmail', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>Contato do Fiscal Suplente</label>
                <input
                  type="text"
                  value={form.fiscalSuplenteContato}
                  onChange={(e) => handleChange('fiscalSuplenteContato', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>Cargo do Fiscal Suplente</label>
                <input
                  type="text"
                  value={form.fiscalSuplenteCargo}
                  onChange={(e) => handleChange('fiscalSuplenteCargo', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>MF do Fiscal Suplente</label>
                <input
                  type="text"
                  value={form.fiscalSuplenteMf}
                  onChange={(e) => handleChange('fiscalSuplenteMf', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>UBM do Fiscal Suplente</label>
                <input
                  type="text"
                  value={form.fiscalSuplenteUbm}
                  onChange={(e) => handleChange('fiscalSuplenteUbm', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>Nº da Portaria de Fiscalização</label>
                <input
                  type="text"
                  value={form.portaria}
                  onChange={(e) => handleChange('portaria', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
            </div>

            {contrato?.historicoFiscal && contrato.historicoFiscal.length > 0 && (
              <div className="mt-4 pt-4 border-t border-gray-200">
                <p className="text-sm font-medium text-gray-700 mb-2">Histórico de Fiscais Anteriores</p>
                <ul className="space-y-1">
                  {contrato.historicoFiscal
                    .slice()
                    .reverse()
                    .map((periodo) => (
                      <li key={periodo.id} className="text-xs text-gray-600">
                        {periodo.fiscalTitular || 'Sem titular'}
                        {periodo.fiscalSuplente ? ` (suplente: ${periodo.fiscalSuplente})` : ''} —{' '}
                        {new Date(periodo.desde).toLocaleDateString('pt-BR')} a{' '}
                        {new Date(periodo.ate).toLocaleDateString('pt-BR')}
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </div>

          <div>
            <h4 className="text-base font-medium text-gray-900 mb-4 border-b border-gray-200 pb-2">
              Dados Orçamentários
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <p className={CLASSE_LABEL}>Dotação orçamentária</p>
                {dotacoesDoContrato.length > 0 ? (
                  <div className="mt-1">
                    <DotacaoOrcamentariaEditor linhas={dotacoesDoContrato} onChange={() => undefined} somenteLeitura />
                    <p className="mt-1 text-xs text-gray-500">
                      {contrato?.dotacoes_orcamentarias?.length
                        ? 'Dotação do contrato.'
                        : 'Vem do checklist do processo no Apoio e Suprimento (para alterar, edite lá).'}
                    </p>
                  </div>
                ) : (
                  <p className="mt-1 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                    Ainda não preenchida no Apoio e Suprimento. Ela poderá ser informada depois pelo módulo Financeiro (em Novo pagamento).
                  </p>
                )}
              </div>
              <div>
                <label className={CLASSE_LABEL}>Fonte de Recurso</label>
                <select
                  value={form.fonteRecurso}
                  onChange={(e) => handleChange('fonteRecurso', e.target.value)}
                  className={`${CLASSE_INPUT} bg-white`}
                >
                  <option value="">Selecione...</option>
                  {OPCOES_FONTE_RECURSO_CONTRATO.map((opcao) => (
                    <option key={opcao} value={opcao}>{opcao}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={CLASSE_LABEL}>Natureza de Despesa</label>
                <select
                  value={form.naturezaDespesa}
                  onChange={(e) => handleChange('naturezaDespesa', e.target.value)}
                  className={`${CLASSE_INPUT} bg-white`}
                >
                  <option value="">Selecione...</option>
                  {OPCOES_NATUREZA_DESPESA_CONTRATO.map((opcao) => (
                    <option key={opcao} value={opcao}>{opcao}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={CLASSE_LABEL}>Categoria</label>
                <select
                  value={form.categoria}
                  onChange={(e) => handleChange('categoria', e.target.value)}
                  className={`${CLASSE_INPUT} bg-white`}
                >
                  <option value="">Sem categoria</option>
                  {CATEGORIAS_CONTRATO.map((opcao) => (
                    <option key={opcao} value={opcao}>{opcao}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={CLASSE_LABEL}>Empenho</label>
                <input
                  type="text"
                  value={form.empenho}
                  onChange={(e) => handleChange('empenho', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>Dotação</label>
                <input
                  type="text"
                  value={form.dotacao}
                  onChange={(e) => handleChange('dotacao', e.target.value)}
                  className={CLASSE_INPUT}
                />
              </div>
              <div>
                <label className={CLASSE_LABEL}>PDF da Nota de Empenho</label>
                <input
                  type="file"
                  accept=".pdf"
                  onChange={(e) => setArquivoEmpenho(e.target.files ? e.target.files[0] : null)}
                  className="mt-1 block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded file:border-0 file:text-sm file:font-semibold file:bg-red-50 file:text-red-700 hover:file:bg-red-100"
                />
                {contrato?.empenhoPdfLink && !arquivoEmpenho && (
                  <a
                    href="#"
                    onClick={(e) => { e.preventDefault(); void abrirLink(contrato.empenhoPdfLink); }}
                    className="mt-1 inline-flex items-center text-xs text-red-600 hover:text-red-800 font-medium"
                  >
                    <FileText className="w-3 h-3 mr-1" />
                    Ver Nota de Empenho já anexada (escolher outro arquivo substitui)
                  </a>
                )}
              </div>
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
              disabled={salvando || camposInvalidos}
              className="inline-flex items-center justify-center py-2 px-4 border border-transparent shadow-sm text-sm font-medium rounded-md text-white bg-red-700 hover:bg-red-800 disabled:bg-gray-400 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-red-500"
            >
              <Save className="-ml-1 mr-2 h-5 w-5" />
              {salvando ? 'Salvando...' : 'Salvar Contrato'}
            </button>
          </div>
        </form>
      </div>

      {emEdicao && contrato && (usuarioAtual?.perfil === 'master' || usuarioAtual?.perfil === 'contratos') && (
        <AcoesContrato contrato={contrato} />
      )}

      {emEdicao && contrato && (
        <PaesAcessoriosCard
          escopo="contrato"
          donoId={contrato.id}
          paes={contrato.paes_acessorios}
          jaExistentes={[contrato.pae]}
          podeEditar
        />
      )}

      {emEdicao && contrato && (
        <div className="bg-white shadow-sm rounded-lg border border-gray-200 p-6">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-medium text-gray-900">Pagamentos (Financeiro)</h2>
            {(usuarioAtual?.perfil === 'master' || usuarioAtual?.perfil === 'financeiro') && (
              <Link
                to={`/sistema/financeiro?contrato=${contrato.id}`}
                className="text-sm font-medium text-red-700 hover:underline"
              >
                Lançar novo pagamento
              </Link>
            )}
          </div>
          {(() => {
            const pagamentosDoContrato = pagamentos
              .filter((p) => p.contratoId === contrato.id)
              .sort((x, y) => competenciaDoPagamento(y).localeCompare(competenciaDoPagamento(x)));
            const totalPago = totalPagoDoContrato(contrato.id, pagamentos);
            if (pagamentosDoContrato.length === 0) {
              return <p className="text-sm text-gray-500">Nenhum pagamento lançado pra este contrato ainda.</p>;
            }
            return (
              <div className="space-y-2">
                {pagamentosDoContrato.map((p) => {
                  const status = statusDoPagamento(p);
                  const competencia = competenciaDoPagamento(p);
                  const numerosOb = (p.ordensBancarias ?? []).map((o) => o.numero);
                  if (numerosOb.length === 0 && p.numeroOrdemPagamento) numerosOb.push(p.numeroOrdemPagamento);
                  return (
                    <div key={p.id} className={`flex items-center justify-between text-sm border-b border-gray-100 pb-2 ${status === 'arquivado' ? 'text-gray-400' : ''}`}>
                      <div>
                        <span className="font-medium">{formatarMoeda(valorDoPagamento(p))}</span>
                        <span className="text-gray-500 ml-2">
                          {competencia ? `${competencia.slice(5, 7)}/${competencia.slice(0, 4)}` : '-'}
                          {p.paeFatura ? ` · PAE ${p.paeFatura}` : ''}
                          {numerosOb.length > 0 ? ` · OB ${numerosOb.join(' / ')}` : ''}
                          {' · '}{status === 'em_tramitacao' ? descreverAndamento(p) : STATUS_PAGAMENTO_LABELS[status]}
                        </span>
                      </div>
                      <span className="text-xs text-gray-400">{p.fonteRecurso}</span>
                    </div>
                  );
                })}
                <p className="text-sm font-semibold text-gray-900 pt-1">Total pago: {formatarMoeda(totalPago)}</p>
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}
