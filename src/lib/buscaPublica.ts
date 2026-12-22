export interface ItemBuscaPublica {
  id: string;
  tipo: 'processo' | 'contrato';
  numero: string;
  objeto: string;
  empresa?: string;
  // Campos extras de processo
  setorAtual?: string | null;
  andamento?: string | null;
  fonte?: string | null;
  naturezaDespesa?: string | null;
  valorEstimado?: number | null;
  diasNoSetorAtual?: number | null;
  // Campos extras de contrato
  valorGlobal?: number | null;
  saldoAtualFinanceiro?: number | null;
  fiscalTitular?: string | null;
  inicioVigencia?: string | null;
  fimVigencia?: string | null;
}

/**
 * Monta a lista da busca pública a partir dos documentos de `busca_publica`. Cada documento é um
 * bloco com vários registros (ver scripts/blocos-busca-publica.mjs). Enquanto o robô não rodar na
 * versão nova, a coleção ainda está no formato antigo (um documento por registro), também aceito;
 * havendo blocos, sobras do formato antigo são ignoradas para não duplicar.
 */
export function itensDaBuscaPublica(documentos: Array<{ id: string; dados: Record<string, unknown> }>): ItemBuscaPublica[] {
  const blocos = documentos.filter((d) => Array.isArray(d.dados.itens));
  if (blocos.length > 0) return blocos.flatMap((d) => d.dados.itens as ItemBuscaPublica[]);
  return documentos.map((d) => ({ ...d.dados, id: d.id }) as ItemBuscaPublica);
}
