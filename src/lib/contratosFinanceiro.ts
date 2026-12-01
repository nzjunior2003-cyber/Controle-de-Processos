import type { Contrato, PagamentoContrato } from '../types';
import { competenciaDoPagamento, statusDoPagamento } from './financeiro';

const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const soDigitos = (t: string) => t.replace(/\D/g, '');

/** Busca da tela do Financeiro: contrato, fornecedor, objeto ou CNPJ (com ou sem pontuação). */
export function contratoCasaBusca(
  contrato: Pick<Contrato, 'numero' | 'empresa' | 'objeto' | 'cnpj'>,
  busca: string,
): boolean {
  const termo = busca.trim();
  if (!termo) return true;
  const digitos = soDigitos(termo);
  // Só números: pode ser CNPJ (sem pontuação) ou parte do nº do contrato.
  if (digitos.length >= 4 && digitos === termo.replace(/[.\-/\s]/g, '') && soDigitos(contrato.cnpj ?? '').includes(digitos)) return true;
  const texto = semAcento(`${contrato.numero} ${contrato.empresa} ${contrato.objeto} ${contrato.cnpj ?? ''}`);
  return semAcento(termo).split(/\s+/).filter(Boolean).every((p) => texto.includes(p));
}

/** Ordena pelo número do contrato (6/2023 antes de 133/2024). */
export const ordenarContratos = <T extends Pick<Contrato, 'numero'>>(contratos: T[]): T[] =>
  [...contratos].sort((a, b) => a.numero.localeCompare(b.numero, 'pt-BR', { numeric: true }));

/** Quantas faturas (não arquivadas) o contrato tem no ano. */
export function faturasNoAno(contratoId: string, ano: number, pagamentos: PagamentoContrato[]): number {
  return pagamentos.filter(
    (p) => p.contratoId === contratoId && statusDoPagamento(p) !== 'arquivado' && competenciaDoPagamento(p).startsWith(String(ano)),
  ).length;
}
