import type { Contrato, Empenho, PrdRegistro, Processo } from '../types';

/** Extrai "número/ano" de um texto livre ("PRD 010/2026" -> { numero: 10, ano: 2026 }); null se não houver. */
function extrair(texto: string): { numero: number; ano: number } | null {
  const m = /(\d{1,6})\s*\/\s*(\d{4})/.exec(texto ?? '');
  return m ? { numero: Number(m[1]), ano: Number(m[2]) } : null;
}

/** Número normalizado do PRD ("PRD 010/2026" -> "10/2026"); null se o texto não tem número/ano. */
export function normalizarPrd(texto: string): string | null {
  const e = extrair(texto);
  return e ? `${e.numero}/${e.ano}` : null;
}

/** Id do documento do PRD ("10/2026" -> "10-2026"): a trava contra duplicidade. */
export function chavePrd(texto: string): string | null {
  const n = normalizarPrd(texto);
  return n ? n.replace('/', '-') : null;
}

export function exercicioDoPrd(texto: string): number | null {
  return extrair(texto)?.ano ?? null;
}

export const MENSAGEM_PRD_INVALIDO = 'Informe o PRD no formato número/ano (ex.: 10/2026).';

export interface FontesPrd {
  prds: Pick<PrdRegistro, 'id' | 'numero' | 'contratoId' | 'processoId'>[];
  processos: Pick<Processo, 'id' | 'numero_processo' | 'prd'>[];
  empenhos: Pick<Empenho, 'id' | 'contratoId' | 'prd'>[];
  contratos: Pick<Contrato, 'id' | 'numero' | 'empresa'>[];
}

export interface OpcoesDuplicidade {
  /** Processo que está sendo editado (não conta como duplicata de si mesmo). */
  ignorarProcessoId?: string;
  /** Empenho que está sendo editado. */
  ignorarEmpenhoId?: string;
  /** Registro que já pertence a este contrato/processo é o mesmo PRD, não uma duplicata. */
  doContratoId?: string;
  doProcessoId?: string;
}

/**
 * Procura o PRD já cadastrado (registro novo, PRD digitado num processo ou numa
 * NE de origem antiga). Devolve a mensagem de erro, ou null se estiver livre.
 */
export function prdDuplicado(texto: string, fontes: FontesPrd, opcoes: OpcoesDuplicidade = {}): string | null {
  const chave = chavePrd(texto);
  if (!chave) return null;
  const mesmo = (outro: string | undefined) => !!outro && chavePrd(outro) === chave;

  const registro = fontes.prds.find((p) => p.id === chave);
  const ehDoMesmo = !!registro && ((!!opcoes.doContratoId && registro.contratoId === opcoes.doContratoId) || (!!opcoes.doProcessoId && registro.processoId === opcoes.doProcessoId));
  if (registro && !ehDoMesmo) {
    const contrato = registro.contratoId ? fontes.contratos.find((c) => c.id === registro.contratoId) : undefined;
    return `O PRD ${normalizarPrd(texto)} já está cadastrado${contrato ? ` (contrato ${contrato.numero} — ${contrato.empresa})` : ''}. Não é possível inserir o mesmo PRD duas vezes.`;
  }
  const processo = fontes.processos.find((p) => p.id !== opcoes.ignorarProcessoId && mesmo(p.prd));
  if (processo) return `O PRD ${normalizarPrd(texto)} já está cadastrado no processo ${processo.numero_processo}. Não é possível inserir o mesmo PRD duas vezes.`;
  const empenho = fontes.empenhos.find((e) => e.id !== opcoes.ignorarEmpenhoId && mesmo(e.prd));
  if (empenho) {
    const contrato = fontes.contratos.find((c) => c.id === empenho.contratoId);
    return `O PRD ${normalizarPrd(texto)} já está cadastrado${contrato ? ` no contrato ${contrato.numero}` : ' numa nota de empenho'}. Não é possível inserir o mesmo PRD duas vezes.`;
  }
  return null;
}

/** Quem pode registrar PRD: Apoio, Financeiro e Master. */
export function podeRegistrarPrd(perfil?: string): boolean {
  return perfil === 'master' || perfil === 'apoio' || perfil === 'financeiro';
}
