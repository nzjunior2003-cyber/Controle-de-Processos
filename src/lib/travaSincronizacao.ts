/**
 * Trava de segurança da sincronização automática de processos (planilha → sistema).
 *
 * A planilha é editada por pessoas e por agentes (ex.: Rosinha). Um erro (linhas movidas, coluna
 * colada no lugar errado) ou uma edição indevida entraria no sistema em até 5 minutos. Esta trava
 * para a rodada, sem gravar nada, quando o volume de mudanças de "andamento" foge do normal ou
 * quando algum andamento tem tamanho absurdo — e o master decide se segue mesmo assim.
 */

/** Andamento maior que isto é tratado como suspeito (texto colado por engano). */
export const LIMITE_CARACTERES_ANDAMENTO = 1500;

/** Mínimo de andamentos que podem mudar numa rodada, mesmo com poucos processos. */
const PISO_MUDANCAS = 20;
/** Fração do total de processos que pode ter o andamento alterado numa única rodada. */
const FRACAO_MUDANCAS = 0.25;

export function limiteMudancasDeAndamento(totalProcessos: number): number {
  return Math.max(PISO_MUDANCAS, Math.ceil(totalProcessos * FRACAO_MUDANCAS));
}

export interface EntradaTrava {
  /** Quantos processos o sistema tem hoje. */
  totalProcessos: number;
  /** Quantos processos já existentes teriam o andamento trocado pelo da planilha nesta rodada. */
  andamentosAlterados: number;
  /** Tamanho do maior andamento lido da planilha. */
  maiorAndamento: number;
}

export interface ResultadoTrava {
  bloqueada: boolean;
  motivo?: string;
}

export function avaliarTrava({ totalProcessos, andamentosAlterados, maiorAndamento }: EntradaTrava): ResultadoTrava {
  if (maiorAndamento > LIMITE_CARACTERES_ANDAMENTO) {
    return {
      bloqueada: true,
      motivo: `Um andamento da planilha tem ${maiorAndamento} caracteres (o normal é bem menos). Pode ser texto colado por engano.`,
    };
  }
  const limite = limiteMudancasDeAndamento(totalProcessos);
  if (andamentosAlterados > limite) {
    return {
      bloqueada: true,
      motivo: `A planilha mudaria o andamento de ${andamentosAlterados} processos de uma só vez (o limite de segurança é ${limite}). Pode ser linhas movidas ou uma edição em massa por engano.`,
    };
  }
  return { bloqueada: false };
}

/** Lançado pela sincronização quando a trava para a rodada. Nada foi gravado. */
export class TravaSincronizacaoError extends Error {
  constructor(public readonly motivo: string) {
    super(motivo);
    this.name = 'TravaSincronizacaoError';
  }
}
