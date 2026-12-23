/**
 * Escrita/leitura na planilha de controle de processos via API do Google
 * Sheets, usando o access token OAuth do usuário (mesmo fluxo já usado
 * para o Google Drive, em googleAuth.ts) — precisa que a conta
 * autenticada tenha permissão de edição na planilha.
 */
import { ABA_ARQUIVADOS } from './arquivados';
import { celulasAlteradas } from './celulasPlanilha';
import { chavesPae, principalDoProcesso } from './ordemProcesso';
import {
  acharLinhaParaProcesso,
  COLUNA,
  montarValoresColunasProcesso,
  proximoNumeroSequencial,
  type DadosProcessoParaPlanilha,
} from './planilhaProcessos';
import {
  ABA_GESTAO_CONTRATOS,
  acharLinhaParaContrato,
  COLUNA_CONTRATO,
  montarValoresColunasContrato,
  proximoNumeroSequencialContrato,
  resolverColunasContrato,
  type DadosContratoParaPlanilha,
} from './planilhaContratos';

async function chamarSheetsApi(
  accessToken: string,
  spreadsheetId: string,
  metodo: 'GET' | 'POST',
  /** O que vem depois de `/values`: `/intervalo` ou `:batchUpdate`. */
  caminho: string,
  corpo?: object,
): Promise<Record<string, unknown>> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values${caminho}`;

  const resposta = await fetch(url, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });

  const dados = await resposta.json().catch(() => null);
  if (!resposta.ok) {
    throw new Error(
      dados?.error?.message || 'Não foi possível acessar a planilha (verifique a permissão de edição).',
    );
  }
  return dados ?? {};
}

/** Lê os valores de um intervalo (ex.: "A:B") da primeira aba da planilha. */
async function getSheetValues(
  accessToken: string,
  spreadsheetId: string,
  range: string,
): Promise<string[][]> {
  const dados = await chamarSheetsApi(accessToken, spreadsheetId, 'GET', `/${encodeURIComponent(range)}`);
  return (dados.values as string[][] | undefined) ?? [];
}

/** Grava só as células informadas, numa única operação; o resto da linha (inclusive fórmulas) não é tocado. */
async function gravarCelulas(
  accessToken: string,
  spreadsheetId: string,
  celulas: Array<{ range: string; valor: string }>,
): Promise<void> {
  if (celulas.length === 0) return;
  await chamarSheetsApi(accessToken, spreadsheetId, 'POST', ':batchUpdate', {
    valueInputOption: 'USER_ENTERED',
    data: celulas.map(({ range, valor }) => ({ range, values: [[valor]] })),
  });
}

/**
 * Cria ou atualiza a linha de um processo na planilha de controle:
 *
 * - Processo novo: acha a primeira linha em branco na coluna do N° PAE
 *   e preenche o número sequencial da coluna "Ordem" se ela estiver vazia.
 * - Processo já existente: acha a linha pelo N° PAE (usando `linhaConhecida`
 *   como atalho quando já sabida, sem precisar buscar de novo) e
 *   sobrescreve só as colunas que o app gerencia — o resto da linha
 *   (Setor Atual, Última Tramitação, valores homologados etc.) é
 *   preservado como estava.
 *
 * Devolve o número da linha usada, para guardar em `planilha_linha` e
 * agilizar a próxima atualização.
 */
export async function sincronizarProcessoNaPlanilha(
  accessToken: string,
  spreadsheetId: string,
  dados: DadosProcessoParaPlanilha,
  linhaConhecida?: number,
): Promise<number> {
  const numeroComPrefixo = /^E-/i.test(dados.numero_processo)
    ? dados.numero_processo
    : `E-${dados.numero_processo}`;

  let linha: number;
  let ehNova: boolean;

  if (linhaConhecida) {
    const [linhaAtual] = await getSheetValues(accessToken, spreadsheetId, `B${linhaConhecida}:B${linhaConhecida}`);
    if ((linhaAtual?.[0] ?? '').trim() === numeroComPrefixo) {
      linha = linhaConhecida;
      ehNova = false;
    } else {
      // A linha guardada não bate mais (planilha reorganizada) — busca de novo.
      const colunaPae = (await getSheetValues(accessToken, spreadsheetId, 'B:B')).map((l) => l[0] ?? '');
      ({ linha, ehNova } = acharLinhaParaProcesso(colunaPae, numeroComPrefixo));
    }
  } else {
    const colunaPae = (await getSheetValues(accessToken, spreadsheetId, 'B:B')).map((l) => l[0] ?? '');
    ({ linha, ehNova } = acharLinhaParaProcesso(colunaPae, numeroComPrefixo));
  }

  // Sem linha na aba principal: antes de criar uma, confere se o processo não foi arquivado.
  if (ehNova) {
    const arquivados = await getSheetValues(accessToken, spreadsheetId, `${ABA_ARQUIVADOS}!B:B`);
    if (arquivados.some((l) => chavesPae(l[0]).includes(principalDoProcesso(dados.numero_processo)))) {
      throw new Error('este processo está na aba Arquivados da planilha, por isso não foi recolocado na aba principal.');
    }
  }

  const linhaExistente = ehNova
    ? undefined
    : (await getSheetValues(accessToken, spreadsheetId, `A${linha}:Z${linha}`))[0];

  const valoresColunas = montarValoresColunasProcesso(dados);

  if (ehNova && !(linhaExistente?.[COLUNA.ORDEM] ?? '').trim()) {
    const [linhaAnterior] = await getSheetValues(accessToken, spreadsheetId, `A${linha - 1}:A${linha - 1}`);
    valoresColunas[COLUNA.ORDEM] = dados.ordem ? String(dados.ordem) : proximoNumeroSequencial(linhaAnterior?.[0]);
  }

  const celulas = celulasAlteradas(linhaExistente, valoresColunas, linha).map((celula) =>
    // O ano vai como fórmula (a mesma do resto da coluna), pra acompanhar a data.
    celula.coluna === COLUNA.ANO_ENTRADA
      ? { ...celula, valor: `=IF(ISBLANK(V${linha}); ""; IFERROR(YEAR(V${linha}); ""))` }
      : celula,
  );
  await gravarCelulas(accessToken, spreadsheetId, celulas);

  return linha;
}

/** Prefixa um intervalo A1 com o nome da aba "Gestão de Contratos" (tem espaços, por isso entre aspas simples). */
function rangeNaAbaContratos(range: string): string {
  return `'${ABA_GESTAO_CONTRATOS}'!${range}`;
}

/**
 * Busca a linha de um contrato pelo N° Contrato (coluna F) da aba "GERAL".
 * Um contrato novo é sempre acrescentado depois da última linha com
 * QUALQUER conteúdo na aba inteira (`A:Z`, não só a coluna F) — a aba tem
 * várias sub-tabelas coladas manualmente ao longo do ano, então uma
 * célula em branco na coluna F no meio da planilha não é uma linha livre
 * seguramente reaproveitável.
 */
async function localizarLinhaContrato(
  accessToken: string,
  spreadsheetId: string,
  numeroContrato: string,
): Promise<{ linha: number; ehNova: boolean }> {
  const [colunaNumero, linhasCompletas] = await Promise.all([
    getSheetValues(accessToken, spreadsheetId, rangeNaAbaContratos('F:F')).then((l) =>
      l.map((v) => v[0] ?? ''),
    ),
    getSheetValues(accessToken, spreadsheetId, rangeNaAbaContratos('A:AE')),
  ]);

  const totalLinhas = Math.max(colunaNumero.length, linhasCompletas.length);
  const colunaAjustada =
    colunaNumero.length >= totalLinhas
      ? colunaNumero
      : [...colunaNumero, ...new Array(totalLinhas - colunaNumero.length).fill('')];

  return acharLinhaParaContrato(colunaAjustada, numeroContrato);
}

/**
 * Cria ou atualiza a linha de um contrato na aba "GERAL":
 *
 * - Contrato novo: acha a primeira linha em branco na coluna do N°
 *   Contrato (F) e preenche o número sequencial da coluna "Nº" (A) se ela
 *   estiver vazia.
 * - Contrato já existente: acha a linha pelo N° Contrato (usando
 *   `linhaConhecida` como atalho quando já sabida) e sobrescreve só as
 *   colunas que o app gerencia — o resto da linha (Data de Emissão,
 *   Alerta, Recebimentos por ano, Valor Aditivado etc.) é preservado como
 *   estava.
 *
 * Devolve o número da linha usada, para guardar em `planilha_linha` e
 * agilizar a próxima atualização.
 */
export async function sincronizarContratoNaPlanilha(
  accessToken: string,
  spreadsheetId: string,
  dados: DadosContratoParaPlanilha,
  linhaConhecida?: number,
): Promise<number> {
  let linha: number;
  let ehNova: boolean;

  if (linhaConhecida) {
    const [linhaAtual] = await getSheetValues(
      accessToken,
      spreadsheetId,
      rangeNaAbaContratos(`F${linhaConhecida}:F${linhaConhecida}`),
    );
    if ((linhaAtual?.[0] ?? '').trim() === dados.numero.trim()) {
      linha = linhaConhecida;
      ehNova = false;
    } else {
      // A linha guardada não bate mais (planilha reorganizada) — busca de novo.
      ({ linha, ehNova } = await localizarLinhaContrato(accessToken, spreadsheetId, dados.numero));
    }
  } else {
    ({ linha, ehNova } = await localizarLinhaContrato(accessToken, spreadsheetId, dados.numero));
  }

  const linhaExistente = ehNova
    ? undefined
    : (await getSheetValues(accessToken, spreadsheetId, rangeNaAbaContratos(`A${linha}:AE${linha}`)))[0];

  const valoresColunas = montarValoresColunasContrato(dados, resolverColunasContrato(linhaExistente));

  if (ehNova && !(linhaExistente?.[0] ?? '').trim()) {
    const [linhaAnterior] = await getSheetValues(
      accessToken,
      spreadsheetId,
      rangeNaAbaContratos(`A${linha - 1}:A${linha - 1}`),
    );
    valoresColunas[COLUNA_CONTRATO.ORDEM] = proximoNumeroSequencialContrato(linhaAnterior?.[0]);
  }

  await gravarCelulas(
    accessToken,
    spreadsheetId,
    celulasAlteradas(linhaExistente, valoresColunas, linha).map((c) => ({ ...c, range: rangeNaAbaContratos(c.range) })),
  );

  return linha;
}
