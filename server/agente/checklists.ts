/** Checklist de cada rito, montado como na tela (useEtapasPorRito): código + planilha + ajustes do master. */
import Papa from "papaparse";
import { ABA_RITO_DE_PROCESSOS, ID_PLANILHA_PROCESSOS, mapAbaRitoDeProcessos } from "../../src/lib/csv";
import { aplicarAjustesRito, type AjusteRito } from "../../src/lib/ajustesRito";
import { unificarEtapasPorRito } from "../../src/lib/ritosProcessuais";
import { CHECKLISTS_RITOS } from "../../src/types";
import type { FonteEscrita } from "./escritaRest";

const VALIDADE_MS = 10 * 60_000;

async function etapasDaPlanilha(): Promise<Record<string, string[]>> {
  try {
    const url = `https://docs.google.com/spreadsheets/d/${ID_PLANILHA_PROCESSOS}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(ABA_RITO_DE_PROCESSOS)}`;
    const resp = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    if (!resp.ok) return {};
    const { data } = Papa.parse<Record<string, string | undefined>>(await resp.text(), { header: true, skipEmptyLines: true });
    return mapAbaRitoDeProcessos(data);
  } catch {
    return {}; // mesma reserva da tela: usa a lista do código
  }
}

export function criarChecklists(fonte: Pick<FonteEscrita, "ajustesRito">): () => Promise<Record<string, string[]>> {
  let guardado: { em: number; valor: Record<string, string[]> } | null = null;
  return async () => {
    if (guardado && Date.now() - guardado.em < VALIDADE_MS) return guardado.valor;
    const [planilha, ajustes] = await Promise.all([etapasDaPlanilha(), fonte.ajustesRito()]);
    const valor = aplicarAjustesRito(unificarEtapasPorRito(CHECKLISTS_RITOS, planilha), ajustes as unknown as AjusteRito[]);
    guardado = { em: Date.now(), valor };
    return valor;
  };
}
