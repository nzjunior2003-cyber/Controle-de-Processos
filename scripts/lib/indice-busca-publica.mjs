/**
 * Parte "pura" (sem Firestore) da atualização do índice `busca_publica`:
 * monta o resumo público de cada processo/contrato e diz o que precisa ser
 * gravado ou apagado. Separada do script pra poder ser testada sem banco.
 */
import { differenceInDays } from 'date-fns';

/** Resumo público de um processo (nunca o documento inteiro). */
function resumoProcesso(p, estadaAtual, agora) {
  const diasNoSetorAtual = estadaAtual
    ? Math.max(0, differenceInDays(agora, new Date(estadaAtual.data_inicio)))
    : null;
  return {
    tipo: 'processo',
    numero: p.numero_processo,
    objeto: p.objeto ?? '',
    setorAtual: p.localizacao_atual ?? null,
    andamento: p.andamento ?? null,
    fonte: p.fonte ?? null,
    naturezaDespesa: p.natureza_despesa ?? null,
    valorEstimado: p.valor_estimado ?? null,
    diasNoSetorAtual,
  };
}

/** Resumo público de um contrato (sem CNPJ, contatos, e-mails etc.). */
function resumoContrato(c) {
  return {
    tipo: 'contrato',
    numero: c.numero,
    empresa: c.empresa ?? '',
    objeto: c.objeto ?? '',
    valorGlobal: c.valorGlobal ?? null,
    saldoAtualFinanceiro: c.saldoAtualFinanceiro ?? null,
    fiscalTitular: c.fiscalTitular ?? null,
    inicioVigencia: c.inicioVigencia ?? null,
    fimVigencia: c.fimVigencia ?? null,
  };
}

/** Compara dois resumos campo a campo (a ordem das chaves que o Firestore devolve não importa). */
export function resumosIguais(a, b) {
  if (!a || !b) return false;
  const chaves = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const chave of chaves) {
    if (JSON.stringify(a[chave] ?? null) !== JSON.stringify(b[chave] ?? null)) return false;
  }
  return true;
}

/**
 * @param {object} entrada
 * @param {{id: string, dados: object}[]} entrada.processos
 * @param {{id: string, dados: object}[]} entrada.contratos
 * @param {{id: string, dados: object}[]} entrada.estadasEmCurso  estadas com data_fim nula
 * @param {Map<string, object>} entrada.atuais  documentos já gravados em busca_publica (id -> dados)
 * @param {Date} entrada.agora
 * @returns {{ total: number, gravar: [string, object][], remover: string[] }}
 */
export function planejarIndice({ processos, contratos, estadasEmCurso, atuais, agora }) {
  // Estada em curso (data_fim vazia) de cada processo, pra calcular há
  // quantos dias ele está no setor/localização atual.
  const estadaEmCursoPorProcesso = new Map();
  for (const { dados: e } of estadasEmCurso) {
    if (e.data_fim || !e.processo_id || !e.data_inicio) continue;
    estadaEmCursoPorProcesso.set(e.processo_id, e);
  }

  const esperados = new Map();
  for (const { id, dados: p } of processos) {
    if (!p.numero_processo || p.excluido) continue;
    esperados.set(`processo_${id}`, resumoProcesso(p, estadaEmCursoPorProcesso.get(id), agora));
  }
  for (const { id, dados: c } of contratos) {
    if (!c.numero) continue;
    esperados.set(`contrato_${id}`, resumoContrato(c));
  }

  // Só grava o que mudou: regravar tudo a cada rodada gastava escritas à toa.
  const gravar = [...esperados].filter(([id, dados]) => !resumosIguais(atuais.get(id), dados));
  const remover = [...atuais.keys()].filter((id) => !esperados.has(id));
  return { total: esperados.size, gravar, remover };
}

/** Erro de cota esgotada do Firestore (código 8 do gRPC = RESOURCE_EXHAUSTED). */
export function ehCotaEsgotada(erro) {
  return Boolean(erro && (erro.code === 8 || /RESOURCE_EXHAUSTED|Quota exceeded/i.test(String(erro.message))));
}
