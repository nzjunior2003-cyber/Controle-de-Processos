import { describe, expect, it } from 'vitest';
import { ETAPAS, PISCINAS, TRANSICOES } from '../config/fluxoCompras';
import { calcularFluxo, type ProcessoFluxo } from './fluxoCompras';
import { estadosDoProcesso, montarDiagrama, resumirNome, type NoDiagrama, type Ponto } from './diagramaFluxo';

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
