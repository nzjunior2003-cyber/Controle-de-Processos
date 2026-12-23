import { afterEach, describe, expect, it, vi } from 'vitest';
import { paesSoArquivados, processosParaArquivar } from './arquivados';
import { diagnosticarProcessos } from './diagnosticoProcessos';
import { sincronizarProcessoNaPlanilha } from './sheetsService';
import type { DadosProcessoParaPlanilha } from './planilhaProcessos';

const csv = '"N° PAE"\n"E-2026/2613892"\n" E-2025/3253635"\n';

describe('paesSoArquivados', () => {
  it('lê os PAEs da aba e deixa de fora os que ainda estão na aba principal', () => {
    expect([...paesSoArquivados(csv, [{ numero_processo: '2025/3253635' }])]).toEqual(['2026/2613892']);
  });

  it('considera também os PAEs vinculados da aba principal', () => {
    expect(paesSoArquivados(csv, [{ numero_processo: '2026/1', paes_vinculados: ['2026/2613892', '2025/3253635'] }]).size).toBe(0);
  });
});

describe('processosParaArquivar', () => {
  it('escolhe só os que estão arquivados na planilha e ainda não estão encerrados no sistema', () => {
    const processos = [
      { numero_processo: 'E-2026/1', status: 'em_andamento' as const },
      { numero_processo: '2026/2', status: 'arquivado' as const },
      { numero_processo: '2026/3', status: 'concluido' as const },
      { numero_processo: '2026/4', status: 'em_andamento' as const },
    ];
    expect(processosParaArquivar(processos, new Set(['2026/1', '2026/2', '2026/3']))).toEqual([processos[0]]);
  });
});

describe('diagnóstico', () => {
  it('não trata processo arquivado como sem linha na planilha', () => {
    const p = (id: string, numero_processo: string) => ({ id, numero_processo, objeto: 'x', criado_em: '2026-01-01' });
    const r = diagnosticarProcessos([p('a', '2026/1'), p('b', '2026/2')], [], new Set(['2026/1']));
    expect(r.orfaos.map((o) => o.id)).toEqual(['b']);
  });
});

describe('salvar processo arquivado', () => {
  afterEach(() => vi.unstubAllGlobals());

  const dados: DadosProcessoParaPlanilha = { numero_processo: '2026/2613892', objeto: 'Objeto', unidade_demandante: 'DAL' };

  /** Simula a API do Google e conta quantas gravações foram feitas. */
  const simular = (arquivados: string[][]) => {
    const contador = { gravacoes: 0 };
    vi.stubGlobal('fetch', vi.fn(async (url: string, opcoes: RequestInit) => {
      if (opcoes.method === 'POST') {
        contador.gravacoes++;
        return new Response('{}');
      }
      const caminho = decodeURIComponent(url);
      const values = caminho.includes('Arquivados') ? arquivados : caminho.endsWith('/A:B') ? [['p', 'N° PAE'], ['1', 'E-2026/9']] : [];
      return new Response(JSON.stringify({ values }));
    }));
    return contador;
  };

  it('não recoloca na aba principal quem está em Arquivados', async () => {
    const contador = simular([['N° PAE'], ['E-2026/2613892']]);
    await expect(sincronizarProcessoNaPlanilha('t', 'p', dados)).rejects.toThrow(/Arquivados/);
    expect(contador.gravacoes).toBe(0);
  });

  it('continua criando a linha de um processo novo', async () => {
    const contador = simular([['N° PAE'], ['E-2026/5']]);
    await expect(sincronizarProcessoNaPlanilha('t', 'p', dados)).resolves.toBe(3);
    expect(contador.gravacoes).toBe(1);
  });
});
