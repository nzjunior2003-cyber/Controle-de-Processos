/**
 * Gravação célula a célula nas planilhas. Regravar a linha inteira trocava as fórmulas das colunas
 * que o app não gerencia (ex.: "Dias no último andamento") por números fixos.
 */

/** Índice 0-based → letra da coluna (0 → A, 26 → AA). */
export function letraDaColuna(indice: number): string {
  let resto = indice + 1;
  let letras = '';
  while (resto > 0) {
    letras = String.fromCharCode(65 + ((resto - 1) % 26)) + letras;
    resto = Math.floor((resto - 1) / 26);
  }
  return letras;
}

/**
 * Só as células gerenciadas pelo app que mudaram em relação ao que a planilha mostra hoje.
 * Linha nova (`linhaExistente` ausente): todas as células informadas.
 */
export function celulasAlteradas(
  linhaExistente: string[] | undefined,
  valores: Record<number, string>,
  linha: number,
): Array<{ coluna: number; range: string; valor: string }> {
  return Object.entries(valores)
    .map(([indice, valor]) => ({ coluna: Number(indice), range: `${letraDaColuna(Number(indice))}${linha}`, valor }))
    .filter(({ coluna, valor }) => !linhaExistente || (linhaExistente[coluna] ?? '').trim() !== valor.trim());
}
