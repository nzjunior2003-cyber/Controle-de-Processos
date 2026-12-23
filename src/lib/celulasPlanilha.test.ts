import { afterEach, describe, expect, it, vi } from 'vitest';
import { celulasAlteradas, letraDaColuna } from './celulasPlanilha';
import { COLUNA, montarValoresColunasProcesso, mudouAlemDoAndamento } from './planilhaProcessos';
import { sincronizarProcessoNaPlanilha } from './sheetsService';

const dados = {
  numero_processo: '2026/1', objeto: 'Objeto', unidade_demandante: 'DAL', andamento: 'Novo',
  data_entrada: new Date(2026, 0, 15).toISOString(),
};
/** Linha como a planilha a mostra, com as colunas de dias (que lá são fórmulas). */
function linhaAtual(extra: Record<number, string> = {}): string[] {
  const linha: string[] = new Array(26).fill('');
  Object.entries({ ...montarValoresColunasProcesso({ ...dados, andamento: 'Antigo' }), 20: '8', 22: '322', ...extra })
    .forEach(([i, v]) => { linha[Number(i)] = v; });
  return linha;
}

/** Simula a API do Google e devolve o que seria gravado. */
function simularPlanilha(linha: string[]) {
  const gravado: Record<string, string> = {};
  vi.stubGlobal('fetch', vi.fn(async (url: string, opcoes: RequestInit) => {
    if (opcoes.method === 'POST') {
      const corpo = JSON.parse(String(opcoes.body)) as { data: { range: string; values: string[][] }[] };
      corpo.data.forEach((d) => { gravado[d.range] = d.values[0][0]; });
      return new Response('{}');
    }
    const values = decodeURIComponent(url).includes('A5:B5') ? [['1', '2026/1 ']] : [linha];
    return new Response(JSON.stringify({ values }));
  }));
  return gravado;
}

describe('gravação célula a célula', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('letras das colunas', () => {
    expect([0, 18, 25, 26, 30].map(letraDaColuna)).toEqual(['A', 'S', 'Z', 'AA', 'AE']);
  });

  it('linha existente: só o que mudou; linha nova: tudo que foi informado', () => {
    expect(celulasAlteradas(['a', 'b'], { 0: 'a', 1: 'c' }, 7)).toEqual([{ coluna: 1, range: 'B7', valor: 'c' }]);
    expect(celulasAlteradas(undefined, { 0: 'a', 1: '' }, 7)).toHaveLength(2);
  });

  it('mudar o andamento grava só a coluna S e não toca nas fórmulas', async () => {
    const gravado = simularPlanilha(linhaAtual());
    await sincronizarProcessoNaPlanilha('t', 'p', dados, 5);
    expect(gravado).toEqual({ S5: 'Novo' });
  });

  it('ano de entrada é gravado como fórmula quando a data muda', async () => {
    const gravado = simularPlanilha(linhaAtual({ [COLUNA.DATA_ENTRADA]: '', [COLUNA.ANO_ENTRADA]: '' }));
    await sincronizarProcessoNaPlanilha('t', 'p', dados, 5);
    expect(gravado.V5).toBe('15/01/2026');
    expect(gravado.X5).toMatch(/^=IF\(ISBLANK\(V5\)/);
  });
});

describe('data de entrada em branco', () => {
  const semData = { ...dados, data_entrada: undefined };

  it('não mexe nas colunas de data da planilha', () => {
    const valores = montarValoresColunasProcesso(semData);
    expect(COLUNA.DATA_ENTRADA in valores).toBe(false);
    expect(COLUNA.ANO_ENTRADA in valores).toBe(false);
  });

  it('continuar em branco não é mudança; preencher é', () => {
    expect(mudouAlemDoAndamento(semData, { ...semData, andamento: 'Outro' })).toBe(false);
    expect(mudouAlemDoAndamento(semData, dados)).toBe(true);
  });
});
