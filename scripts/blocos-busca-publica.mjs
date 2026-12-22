/**
 * Agrupa os registros da busca pública em poucos documentos ("blocos"), porque o Firestore cobra
 * uma leitura por documento: antes, cada visita à página inicial lia um documento por registro.
 */

/** Folga grande em relação ao limite de 1 MiB por documento do Firestore. */
export const TAMANHO_MAXIMO_BLOCO = 400_000;

/** Recebe [id, dados][] e devolve [idDoBloco, documento][]. */
export function dividirEmBlocos(registros, tamanhoMaximo = TAMANHO_MAXIMO_BLOCO) {
  const grupos = [];
  let tamanho = 0;
  for (const [id, dados] of registros) {
    const item = { id, ...dados };
    const bytes = Buffer.byteLength(JSON.stringify(item), 'utf-8');
    if (grupos.length === 0 || tamanho + bytes > tamanhoMaximo) {
      grupos.push([]);
      tamanho = 0;
    }
    grupos[grupos.length - 1].push(item);
    tamanho += bytes;
  }
  return grupos.map((itens, indice) => [
    `bloco_${String(indice).padStart(3, '0')}`,
    // `numero` e `objeto` vazios: uma versão antiga da página, ainda aberta em algum navegador, não quebra ao buscar.
    { tipo: 'bloco', numero: '', objeto: '', itens },
  ]);
}
