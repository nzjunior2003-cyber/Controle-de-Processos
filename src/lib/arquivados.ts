/**
 * Aba "Arquivados" da planilha de processos. Quem tem linha nela (e não tem
 * mais na aba principal) fica com status "arquivado" no sistema, não conta
 * como "sem linha na planilha" e não é recolocado na aba principal ao salvar.
 */
import type { Processo } from '../types';
import { ID_PLANILHA_PROCESSOS } from './csv';
import { chavesPae, principalDoProcesso } from './ordemProcesso';

export const ABA_ARQUIVADOS = 'Arquivados';

/**
 * PAEs que estão só na aba Arquivados. A aba principal sempre vence: PAE que
 * aparece nas duas continua valendo como ativo.
 */
export function paesSoArquivados(
  textoArquivados: string,
  linhasPrincipais: { numero_processo: string; paes_vinculados?: string[] }[],
): Set<string> {
  const arquivados = new Set(chavesPae(textoArquivados));
  linhasPrincipais.forEach((l) => {
    [...chavesPae(l.numero_processo), ...(l.paes_vinculados ?? [])].forEach((c) => arquivados.delete(c));
  });
  return arquivados;
}

/** Processos que precisam passar para "arquivado" (os já arquivados ou concluídos ficam como estão). */
export function processosParaArquivar<T extends Pick<Processo, 'numero_processo' | 'status'>>(
  processos: T[],
  arquivados: Set<string>,
): T[] {
  return processos.filter(
    (p) => p.status !== 'arquivado' && p.status !== 'concluido' && arquivados.has(principalDoProcesso(p.numero_processo)),
  );
}

/** Lê só a coluna do PAE da aba Arquivados (leitura da planilha, não gasta cota do Firestore). */
export async function lerAbaArquivados(): Promise<string> {
  const url = `https://docs.google.com/spreadsheets/d/${ID_PLANILHA_PROCESSOS}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(ABA_ARQUIVADOS)}&range=B:B`;
  const resposta = await fetch(url);
  if (!resposta.ok) throw new Error('Não foi possível ler a aba Arquivados da planilha.');
  return resposta.text();
}
