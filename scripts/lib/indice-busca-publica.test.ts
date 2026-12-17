// @vitest-environment node
import { describe, expect, it } from 'vitest';
import * as indice from './indice-busca-publica.mjs';

// O módulo é JavaScript puro (roda direto no GitHub Actions); aqui os tipos não interessam.
const { ehCotaEsgotada, planejarIndice, resumosIguais } = indice as any;

const agora = new Date('2026-12-17T12:00:00Z');

const processo = {
  id: 'p1',
  dados: { numero_processo: 'E-2026/1', objeto: 'Ração', localizacao_atual: 'DAL', andamento: 'Em curso' },
};
const contrato = { id: 'c1', dados: { numero: '01/2026', empresa: 'ACME', objeto: 'Ração', valorGlobal: 10 } };
const estadaAberta = { id: 'e1', dados: { processo_id: 'p1', data_inicio: '2026-12-10T12:00:00Z', data_fim: null } };

function planejar(atuais = new Map<string, object>()) {
  return planejarIndice({
    processos: [processo, { id: 'p2', dados: { numero_processo: 'E-2026/2', excluido: true } }],
    contratos: [contrato, { id: 'c2', dados: {} }],
    estadasEmCurso: [estadaAberta],
    atuais,
    agora,
  });
}

describe('planejarIndice', () => {
  it('monta o resumo público e ignora excluídos e contratos sem número', () => {
    const { total, gravar, remover } = planejar();
    expect(total).toBe(2);
    expect(remover).toEqual([]);
    const porId = new Map<string, object>(gravar);
    expect(porId.get('processo_p1')).toMatchObject({ tipo: 'processo', numero: 'E-2026/1', diasNoSetorAtual: 7 });
    expect(porId.get('contrato_c1')).toMatchObject({ tipo: 'contrato', numero: '01/2026', empresa: 'ACME' });
    expect(porId.get('contrato_c1')).not.toHaveProperty('cnpj');
  });

  it('não regrava o que não mudou e apaga o que não existe mais', () => {
    const primeira = new Map<string, object>(planejar().gravar);
    // Mesmo conteúdo com as chaves em outra ordem, como o Firestore pode devolver.
    const contratoReordenado = Object.fromEntries(Object.entries(primeira.get('contrato_c1')!).reverse());
    const atuais = new Map<string, object>([
      ['processo_p1', primeira.get('processo_p1')!],
      ['contrato_c1', contratoReordenado],
      ['processo_antigo', { tipo: 'processo', numero: 'X' }],
    ]);
    const { gravar, remover } = planejar(atuais);
    expect(gravar).toEqual([]);
    expect(remover).toEqual(['processo_antigo']);
  });

  it('regrava quando um campo muda', () => {
    const atuais = new Map<string, object>(planejar().gravar);
    atuais.set('processo_p1', { ...atuais.get('processo_p1')!, diasNoSetorAtual: 6 });
    expect(planejar(atuais).gravar.map(([id]: [string]) => id)).toEqual(['processo_p1']);
  });

  it('sem estada em curso, os dias no setor ficam nulos', () => {
    const { gravar } = planejarIndice({ processos: [processo], contratos: [], estadasEmCurso: [], atuais: new Map(), agora });
    expect(gravar[0][1].diasNoSetorAtual).toBeNull();
  });
});

describe('resumosIguais e ehCotaEsgotada', () => {
  it('trata ausente e nulo como iguais', () => {
    expect(resumosIguais({ a: 1, b: null }, { a: 1 })).toBe(true);
    expect(resumosIguais({ a: 1 }, { a: 2 })).toBe(false);
    expect(resumosIguais(undefined, { a: 1 })).toBe(false);
  });

  it('reconhece o erro de cota do Firestore', () => {
    expect(ehCotaEsgotada({ code: 8, message: '8 RESOURCE_EXHAUSTED: Quota exceeded.' })).toBe(true);
    expect(ehCotaEsgotada(new Error('outra coisa'))).toBe(false);
  });
});
