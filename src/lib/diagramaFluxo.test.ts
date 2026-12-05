import { describe, expect, it } from 'vitest';
import { ETAPAS, PISCINAS, TRANSICOES } from '../config/fluxoCompras';
import { calcularFluxo, type ProcessoFluxo } from './fluxoCompras';
import { GEOMETRIA_FOCO, estadosDoProcesso, montarDiagrama, ordemDosNos, resumirNome, trechoEm, type NoDiagrama, type Ponto } from './diagramaFluxo';

const d = montarDiagrama();

describe('montarDiagrama: estrutura', () => {
  it('toda etapa tem uma raia na configuração das piscinas (nada cai em "Outros")', () => {
    const configuradas = new Set(PISCINAS.flatMap((p) => p.raias));
    ETAPAS.forEach((e) => expect(configuradas.has(e.setor), `${e.id} → ${e.setor}`).toBe(true));
    expect(d.piscinas.map((p) => p.nome)).toEqual(PISCINAS.map((p) => p.nome));
  });
  it('cada etapa aparece uma vez como tarefa, na raia do seu setor', () => {
    const tarefas = d.nos.filter((n) => n.tipo === 'tarefa');
    expect(tarefas.map((n) => n.etapaId)).toEqual(ETAPAS.map((e) => e.id));
    tarefas.forEach((n) => expect(n.raia).toBe(ETAPAS.find((e) => e.id === n.etapaId)!.setor));
  });
  it('há um losango por decisão do fluxo, com as saídas Sim e Não', () => {
    const decisoes = d.nos.filter((n) => n.tipo === 'decisao');
    const esperadas = Object.values(TRANSICOES).filter((t) => typeof t === 'object' && t !== null).length;
    expect(decisoes).toHaveLength(esperadas);
    decisoes.forEach((n) => {
      const saidas = d.arestas.filter((a) => a.de === n.id).map((a) => a.rotulo).sort();
      expect(saidas).toEqual(['Não', 'Sim']);
    });
  });
  it('todas as ligações apontam para nós que existem e o fim é alcançável pela E35', () => {
    const ids = new Set(d.nos.map((n) => n.id));
    d.arestas.forEach((a) => { expect(ids.has(a.de)).toBe(true); expect(ids.has(a.para)).toBe(true); });
    expect(d.arestas.some((a) => a.de === 'E35' && a.para === 'fim')).toBe(true);
  });
  it('cada nó fica dentro da própria raia e nenhum se sobrepõe a outro', () => {
    d.nos.forEach((n) => {
      const raia = d.raias.find((r) => r.nome === n.raia)!;
      expect(n.y).toBeGreaterThanOrEqual(raia.y);
      expect(n.y + n.h).toBeLessThanOrEqual(raia.y + raia.h);
    });
    const colunas = d.nos.map((n) => n.coluna);
    expect(new Set(colunas).size).toBe(colunas.length);
  });
});

const retangulo = (n: NoDiagrama) => ({ x0: n.x, x1: n.x + n.w, y0: n.y, y1: n.y + n.h });
function segmentoCruza(a: Ponto, b: Ponto, n: NoDiagrama): boolean {
  const r = retangulo(n);
  const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
  const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
  return x1 > r.x0 + 1 && x0 < r.x1 - 1 && y1 > r.y0 + 1 && y0 < r.y1 - 1;
}

describe('montarDiagrama: setas', () => {
  it('só andam na horizontal ou na vertical (ângulos retos)', () => {
    d.arestas.forEach((a) => {
      for (let i = 1; i < a.pontos.length; i++) {
        const [p, q] = [a.pontos[i - 1], a.pontos[i]];
        expect(p[0] === q[0] || p[1] === q[1], `${a.de}→${a.para}`).toBe(true);
      }
    });
  });
  it('não atravessam nenhuma outra tarefa ou decisão', () => {
    d.arestas.forEach((a) => {
      const outros = d.nos.filter((n) => n.id !== a.de && n.id !== a.para);
      for (let i = 1; i < a.pontos.length; i++) {
        outros.forEach((n) => expect(segmentoCruza(a.pontos[i - 1], a.pontos[i], n), `${a.de}→${a.para} cruza ${n.id}`).toBe(false));
      }
    });
  });
});

describe('trecho em foco (mapa pequeno)', () => {
  it('o trecho tem 8 nós e contém a etapa atual; "próximas" e "anteriores" andam de 4 em 4', () => {
    const t = trechoEm('E15');
    expect(t).toHaveLength(8);
    expect(t).toContain('E15');
    expect(trechoEm('E15', 1)[0]).toBe(ordemDosNos()[ordemDosNos().findIndex((n) => n.id === t[0]) + 4].id);
    expect(trechoEm('E15', -1)[0]).toBe(ordemDosNos()[ordemDosNos().findIndex((n) => n.id === t[0]) - 4].id);
  });
  it('nas pontas do fluxo o trecho não passa do início nem do fim', () => {
    const todos = ordemDosNos().map((n) => n.id);
    expect(trechoEm('E01', -5)[0]).toBe(todos[0]);
    expect(trechoEm('E35', 9).at(-1)).toBe(todos.at(-1));
    expect(trechoEm(null)).toHaveLength(8);
  });
  it('mostra só as raias do trecho (bem menor que o fluxo completo) e cabe na largura de uma tela', () => {
    const ids = trechoEm('E15');
    const foco = montarDiagrama({ geometria: GEOMETRIA_FOCO, ids });
    expect(foco.raias.length).toBeLessThan(d.raias.length);
    expect(foco.raias.length).toBeGreaterThan(0);
    expect(foco.nos).toHaveLength(8);
    expect(foco.largura).toBeLessThan(1200);
    expect(foco.altura).toBeLessThan(500);
  });
  it('ligações que saem do trecho viram um pedaço de seta com o destino; as que chegam, com a origem', () => {
    const foco = montarDiagrama({ geometria: GEOMETRIA_FOCO, ids: trechoEm('E13') });
    const saida = foco.arestas.find((a) => a.de === 'D:E13' && a.rotulo === 'Sim');
    expect(saida?.externa).toEqual({ sentido: 'saida', outroId: 'E19' });
    expect(saida!.pontos).toHaveLength(2);
    const entrada = foco.arestas.find((a) => a.externa?.sentido === 'entrada');
    expect(entrada?.externa?.outroId).toBeTruthy();
  });
  it('em qualquer trecho: setas em ângulo reto, dentro das raias e sem atravessar outras etapas', () => {
    ordemDosNos().forEach((n) => {
      const foco = montarDiagrama({ geometria: GEOMETRIA_FOCO, ids: trechoEm(n.id) });
      foco.nos.forEach((no) => {
        const raia = foco.raias.find((r) => r.nome === no.raia)!;
        expect(no.y).toBeGreaterThanOrEqual(raia.y);
        expect(no.y + no.h).toBeLessThanOrEqual(raia.y + raia.h);
      });
      foco.arestas.forEach((a) => {
        const outros = foco.nos.filter((x) => x.id !== a.de && x.id !== a.para);
        for (let i = 1; i < a.pontos.length; i++) {
          expect(a.pontos[i - 1][0] === a.pontos[i][0] || a.pontos[i - 1][1] === a.pontos[i][1]).toBe(true);
          outros.forEach((o) => expect(segmentoCruza(a.pontos[i - 1], a.pontos[i], o), `${n.id}: ${a.de}→${a.para} cruza ${o.id}`).toBe(false));
        }
      });
    });
  });
});

describe('resumirNome', () => {
  it('tira o que está entre parênteses e corta nomes longos', () => {
    expect(resumirNome('Elaborar minutas (contrato, ata, aditivo)')).toBe('Elaborar minutas');
    expect(resumirNome('x'.repeat(80)).length).toBeLessThanOrEqual(44);
  });
});

const proc = (extra: Partial<ProcessoFluxo> = {}): ProcessoFluxo => ({ ritoProcessual: 'pregao', ...extra } as ProcessoFluxo);
const mapa = (p: ProcessoFluxo, historico = [] as never[]) => estadosDoProcesso(p, historico, calcularFluxo(p));

describe('estadosDoProcesso', () => {
  it('na E08 sem resposta: anteriores feitas, E08 acesa, decisão pendente e "avançar" travado', () => {
    const e = mapa(proc({ etapaAtualId: 'E08', etapaOrigem: 'manual' }));
    expect(e.nos.get('E07')).toBe('feita');
    expect(e.nos.get('E08')).toBe('atual');
    expect(e.nos.get('D:E08')).toBe('atual');
    expect(e.decisaoPendente).toBe('D:E08');
    expect(e.proxima).toBeNull();
    expect(e.anterior).toBe('E07');
    expect(e.nos.get('E20')).toBe('futura');
  });
  it('resposta "não" à dotação: E09 e E10 ficam fora do caminho e a próxima é a E11', () => {
    const e = mapa(proc({ etapaAtualId: 'E08', etapaOrigem: 'manual', necessitaDotacao: false }));
    expect(e.nos.get('E09')).toBe('fora');
    expect(e.nos.get('E10')).toBe('fora');
    expect(e.respostas.get('D:E08')).toBe('Não');
    expect(e.proxima).toBe('E11');
  });
  it('"voltar" usa a passagem anterior do histórico quando existe (ex.: retorno do CONJUR)', () => {
    const historico = [
      { etapaId: 'E14', inicio: '2026-01-01T00:00:00Z', fim: '2026-01-10T00:00:00Z' },
      { etapaId: 'E15', inicio: '2026-01-10T00:00:00Z', fim: '2026-01-20T00:00:00Z' },
      { etapaId: 'E16', inicio: '2026-01-20T00:00:00Z' },
    ] as never[];
    const e = mapa(proc({ etapaAtualId: 'E16', etapaOrigem: 'manual', cbmGerenciadorOuParticipeArp: false, parecerJuridicoAprovadoSemRecomendacoes: false }), historico);
    expect(e.anterior).toBe('E15');
    expect(e.nos.get('E16')).toBe('atual');
  });
  it('processo fora do fluxo (ex.: prorrogação) não acende nada', () => {
    const p = { rito_processual: 'Prorrogação de contrato' } as ProcessoFluxo;
    const e = estadosDoProcesso(p, [], calcularFluxo(p));
    expect([...e.nos.values()].includes('atual')).toBe(false);
  });
});
