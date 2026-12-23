/**
 * Mapeamento das colunas da planilha de controle de processos usadas
 * para sincronizar em mão dupla com o sistema: ao criar/editar um
 * processo no app, grava/atualiza a linha correspondente; colunas que o
 * app não gerencia (Setor Atual, Última Tramitação, Status SEPLAD/GTAF,
 * valores homologado/executado, Fase/Subfase) nunca são tocadas por essa
 * sincronização — continuam só do RPA/preenchimento manual.
 */
import type { Processo } from '../types';
import { separarPaes } from './ordemProcesso';

export const OPCOES_NATUREZA_DESPESA = [
  'CONSUMO',
  'CONSUMO E PERMANENTE',
  'PERMANENTE',
  'PERMANENTE E SERVIÇO',
  'SERVIÇO',
  'SERVIÇO E INVESTIMENTO',
];

export const OPCOES_FONTE_PROCESSO = [
  'A DEFINIR',
  'BNDES',
  'FEBOM',
  'NOA',
  'PREGÃO ELETRÔNICO',
  'SRP',
  'TED MPPA',
  'TESOURO',
];

/** Unidades demandantes — mesma lista usada no cadastro de processo e no de IRP (Planejamento). */
export const OPCOES_UNIDADE_DEMANDANTE = [
  'AASINT/PEV',
  'AJG',
  'ASCOM',
  'CEDEC',
  'CEINT',
  'CENTROPAT',
  'COP',
  'COP/GMAF',
  'COP/GSE',
  'CSMV/MOP',
  'DAL',
  'DGCEP',
  'DS',
  'DTIC',
];

/** Rótulo gravado na coluna Q (Subfase do Processo) ao marcar um processo como contratado/aditivado pelo app. */
export const SUBFASE_CONTRATADO = 'CONTRATADO';

/** Índices (0-based) das colunas da planilha que o app pode gravar/atualizar. */
export const COLUNA = {
  ORDEM: 0,
  N_PAE: 1,
  OBJETO: 2,
  OBSERVACAO: 6,
  SETOR_DEMANDANTE: 7,
  NATUREZA_DESPESA: 8,
  FONTE: 9,
  V_ESTIMADO: 11,
  RITO_PROCESSUAL: 14,
  SUBFASE_PROCESSO: 16,
  ANDAMENTO: 18,
  /** Coluna V — "Data de Cadastro" (mesmo campo `data_entrada` do app; antes ficava na coluna U). */
  DATA_ENTRADA: 21,
  ANO_ENTRADA: 23,
  PREVISAO_NO_PCA: 24,
} as const;

function paraDataBR(iso?: string): string {
  const data = iso ? new Date(iso) : undefined;
  if (!data || Number.isNaN(data.getTime())) return '';
  const dia = String(data.getDate()).padStart(2, '0');
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  return `${dia}/${mes}/${data.getFullYear()}`;
}

function formatarValorParaPlanilha(valor?: number): string {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor === 0) return '';
  return `R$ ${valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export interface DadosProcessoParaPlanilha {
  numero_processo: string;
  objeto: string;
  descricao?: string;
  unidade_demandante: string;
  natureza_despesa?: string;
  fonte?: string;
  valor_estimado?: number;
  rito_processual?: string;
  andamento?: string;
  data_entrada?: string;
  pca_id?: string;
  /** Nº de ordem: identifica a linha quando o PAE se repete e vai para a coluna A quando a linha é nova. */
  ordem?: number;
  /**
   * Só é gravada na planilha quando informada — o app não gerencia essa
   * coluna no dia a dia (é do RPA/preenchimento manual), então omitir a
   * chave preserva o que já estava lá. Hoje só é usada pra marcar
   * `SUBFASE_CONTRATADO` a partir do app.
   */
  subfase_processo?: string;
}

/**
 * Monta só os valores das colunas que o app gerencia, num mapa
 * índice-da-coluna -> valor — pra mesclar numa linha existente sem
 * mexer no resto (Setor Atual, Última Tramitação etc.).
 */
export function montarValoresColunasProcesso(
  dados: DadosProcessoParaPlanilha,
): Record<number, string> {
  const valores: Record<number, string> = {
    [COLUNA.N_PAE]: /^E-/i.test(dados.numero_processo) ? dados.numero_processo : `E-${dados.numero_processo}`,
    [COLUNA.OBJETO]: dados.objeto,
    [COLUNA.OBSERVACAO]: dados.descricao || '',
    [COLUNA.SETOR_DEMANDANTE]: dados.unidade_demandante,
    [COLUNA.NATUREZA_DESPESA]: dados.natureza_despesa || '',
    [COLUNA.FONTE]: dados.fonte || '',
    [COLUNA.V_ESTIMADO]: formatarValorParaPlanilha(dados.valor_estimado),
    [COLUNA.RITO_PROCESSUAL]: dados.rito_processual || '',
    [COLUNA.ANDAMENTO]: dados.andamento || '',
    [COLUNA.PREVISAO_NO_PCA]: dados.pca_id ? 'SIM' : 'NÃO',
  };
  // Sem data no sistema, não mexe no que a planilha tiver.
  const dataEntrada = paraDataBR(dados.data_entrada);
  if (dataEntrada) {
    valores[COLUNA.DATA_ENTRADA] = dataEntrada;
    valores[COLUNA.ANO_ENTRADA] = dataEntrada.slice(-4);
  }
  if (dados.subfase_processo !== undefined) {
    valores[COLUNA.SUBFASE_PROCESSO] = dados.subfase_processo;
  }
  return valores;
}

/**
 * A edição mexeu em alguma coluna da planilha além do Andamento? O andamento tem sincronização
 * própria (ver andamentoProcesso.ts) e chega à planilha depois; as outras colunas precisam ser
 * gravadas na hora, senão a próxima sincronização traz de volta o valor antigo.
 */
export function mudouAlemDoAndamento(antes: DadosProcessoParaPlanilha, depois: DadosProcessoParaPlanilha): boolean {
  const colunas = (d: DadosProcessoParaPlanilha) => {
    const valores = montarValoresColunasProcesso({ ...d, valor_estimado: d.valor_estimado ?? 0 });
    delete valores[COLUNA.ANDAMENTO];
    return valores;
  };
  const a = colunas(antes);
  const b = colunas(depois);
  return Object.keys(b).some((c) => (a[Number(c)] ?? '').trim() !== (b[Number(c)] ?? '').trim());
}

/** Monta um `DadosProcessoParaPlanilha` a partir de um Processo do app, pra reaproveitar em qualquer tela que precise sincronizar. */
export function processoParaDadosPlanilha(
  processo: Pick<
    Processo,
    | 'numero_processo'
    | 'objeto'
    | 'descricao'
    | 'unidade_demandante'
    | 'natureza_despesa'
    | 'fonte'
    | 'valor_estimado'
    | 'rito_processual'
    | 'andamento'
    | 'data_entrada'
    | 'pca_id'
    | 'ordem'
  >,
): DadosProcessoParaPlanilha {
  return {
    numero_processo: processo.numero_processo,
    objeto: processo.objeto,
    descricao: processo.descricao,
    unidade_demandante: processo.unidade_demandante,
    natureza_despesa: processo.natureza_despesa,
    fonte: processo.fonte,
    valor_estimado: processo.valor_estimado,
    rito_processual: processo.rito_processual,
    andamento: processo.andamento,
    data_entrada: processo.data_entrada,
    pca_id: processo.pca_id,
    ordem: processo.ordem,
  };
}

/**
 * Próximo número sequencial pra coluna "Ordem" (A), a partir do valor
 * já preenchido na linha anterior — soma 1 se for numérico, senão
 * recomeça em 1 (primeira linha de dados, ou número anterior não numérico).
 */
export function proximoNumeroSequencial(valorLinhaAnterior: string | undefined): string {
  const numero = Number.parseInt((valorLinhaAnterior ?? '').trim(), 10);
  return Number.isFinite(numero) && numero > 0 ? String(numero + 1) : '1';
}

/** Chave do PAE para comparar grafias diferentes ("E-2026/1", "2026/1 ", "E- 2026/1") e células com vários PAEs. */
const chaveDoPae = (texto: string | undefined) => separarPaes(texto).principal || (texto ?? '').trim().toUpperCase();

/**
 * A linha da planilha (nº de ordem e célula do PAE) é a deste processo? O PAE é comparado sem
 * ligar para a grafia; o nº de ordem só desempata, porque o mesmo PAE pode ter mais de uma linha.
 */
export function linhaEhDoProcesso(linha: string[] | undefined, processo: { numero_processo: string; ordem?: number }): boolean {
  const chave = chaveDoPae(processo.numero_processo);
  if (!chave || chaveDoPae(linha?.[1]) !== chave) return false;
  return processo.ordem === undefined || (linha?.[0] ?? '').trim() === String(processo.ordem);
}

/**
 * Acha a linha (1-based, contando o cabeçalho como linha 1) onde gravar
 * um processo, a partir das colunas A (ordem) e B (N° PAE): a do mesmo PAE
 * e nº de ordem; senão, a primeira do mesmo PAE; ou — se for um processo
 * novo — a primeira linha em branco na coluna do N° PAE.
 */
export function acharLinhaParaProcesso(
  linhas: string[][],
  processo: { numero_processo: string; ordem?: number },
): { linha: number; ehNova: boolean } {
  const achar = (condicao: (l: string[]) => boolean) => linhas.findIndex((l, i) => i > 0 && condicao(l));
  const exata = achar((l) => linhaEhDoProcesso(l, processo));
  const existente = exata > 0 ? exata : achar((l) => linhaEhDoProcesso(l, { numero_processo: processo.numero_processo }));
  if (existente > 0) return { linha: existente + 1, ehNova: false };
  const emBranco = achar((l) => !(l[1] ?? '').trim());
  return { linha: emBranco > 0 ? emBranco + 1 : linhas.length + 1, ehNova: true };
}
