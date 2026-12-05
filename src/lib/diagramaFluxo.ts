/**
 * Mapa do fluxo de compras no estilo BPMN (piscinas e raias), montado em funções puras a partir de
 * `src/config/fluxoCompras.ts`: se o fluxo mudar lá, o mapa muda junto. Aqui só há geometria e
 * estados; o desenho (SVG) fica em src/components/processo/DiagramaFluxo.tsx.
 */
import { ETAPAS, PERGUNTAS, PISCINAS, TRANSICOES, type CampoDecisao, type Desvio } from '../config/fluxoCompras';
import { caminhoDoProcesso, etapasPossiveis, type FluxoCalculado, type ProcessoFluxo } from './fluxoCompras';
import type { PassagemEtapa } from '../types';

/** Tamanhos do desenho. O "foco" mostra um trecho com quadros legíveis; o "completo", o fluxo todo, mais compacto. */
export interface Geometria {
  colW: number;
  noW: number;
  noH: number;
  gate: number;
  raiaH: number;
  margemEsq: number;
  margemDir: number;
}

export const GEOMETRIA_FOCO: Geometria = { colW: 136, noW: 120, noH: 54, gate: 40, raiaH: 80, margemEsq: 30, margemDir: 30 };
export const GEOMETRIA_COMPLETA: Geometria = { colW: 106, noW: 94, noH: 44, gate: 34, raiaH: 64, margemEsq: 20, margemDir: 24 };

export type TipoNo = 'inicio' | 'tarefa' | 'decisao' | 'fim';
export type Ponto = [number, number];

export interface NoDiagrama {
  id: string;
  tipo: TipoNo;
  /** Etapa (E01…E35) quando é uma tarefa. */
  etapaId?: string;
  /** Decisão (losango): campo do processo que ela responde e a etapa onde ela acontece. */
  campo?: CampoDecisao;
  apos?: string;
  rotulo: string;
  raia: string;
  coluna: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ArestaDiagrama {
  id: string;
  de: string;
  para: string;
  /** Ligação com um nó fora do trecho mostrado: desenha só um pedaço de seta e o texto "para E19" / "de E13". */
  externa?: { sentido: 'saida' | 'entrada'; outroId: string };
  rotulo?: 'Sim' | 'Não';
  pontos: Ponto[];
  /** Onde fica o rótulo Sim/Não. */
  rotuloEm?: Ponto;
}

export interface RaiaDiagrama { nome: string; piscina: string; y: number; h: number }
export interface PiscinaDiagrama { nome: string; y: number; h: number }

export interface Diagrama {
  nos: NoDiagrama[];
  arestas: ArestaDiagrama[];
  raias: RaiaDiagrama[];
  piscinas: PiscinaDiagrama[];
  largura: number;
  altura: number;
}

const ehDesvio = (t: unknown): t is Desvio => typeof t === 'object' && t !== null;
const idDecisao = (etapaId: string) => `D:${etapaId}`;

/** Quebra um texto longo para caber no retângulo (a tela mostra tudo no detalhe). */
export function resumirNome(nome: string, max = 44): string {
  const limpo = nome.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return limpo.length > max ? `${limpo.slice(0, max - 1).trimEnd()}…` : limpo;
}

type NoBase = Omit<NoDiagrama, 'x' | 'y' | 'w' | 'h' | 'coluna'>;

/** Todos os nós do fluxo, na ordem de leitura (início, etapas com seus losangos, fim). */
export function ordemDosNos(): NoBase[] {
  const ordem: NoBase[] = [{ id: 'inicio', tipo: 'inicio', rotulo: 'Início', raia: ETAPAS[0].setor }];
  for (const e of ETAPAS) {
    ordem.push({ id: e.id, tipo: 'tarefa', etapaId: e.id, rotulo: e.nome, raia: e.setor });
    const regra = TRANSICOES[e.id];
    if (ehDesvio(regra)) {
      ordem.push({ id: idDecisao(e.id), tipo: 'decisao', campo: regra.campo, apos: e.id, rotulo: PERGUNTAS[regra.campo].texto, raia: e.setor });
    }
  }
  ordem.push({ id: 'fim', tipo: 'fim', rotulo: 'Fim', raia: ETAPAS[ETAPAS.length - 1].setor });
  return ordem;
}

/** Trecho do fluxo ao redor de uma etapa: `antes` nós antes e `depois` nós depois (deslocável de 4 em 4). */
export function trechoEm(etapaId: string | null, deslocamento = 0, antes = 3, depois = 4): string[] {
  const ids = ordemDosNos().map((n) => n.id);
  const centro = Math.max(0, etapaId ? ids.indexOf(etapaId) : 0);
  const tamanho = antes + depois + 1;
  const ini = Math.min(Math.max(0, centro - antes + deslocamento * 4), Math.max(0, ids.length - tamanho));
  return ids.slice(ini, ini + tamanho);
}

export function montarDiagrama(opcoes: { geometria?: Geometria; ids?: string[] } = {}): Diagrama {
  const g = opcoes.geometria ?? GEOMETRIA_COMPLETA;
  const todos = ordemDosNos();
  const incluidos = opcoes.ids ? new Set(opcoes.ids) : null;
  const ordem = incluidos ? todos.filter((n) => incluidos.has(n.id)) : todos;

  // 1) Raias na ordem das piscinas; no trecho, só as raias que aparecem nele. Setor fora da configuração vira "Outros".
  const conhecidas = new Set(PISCINAS.flatMap((p) => p.raias));
  const extras = Array.from(new Set(ETAPAS.map((e) => e.setor).filter((s) => !conhecidas.has(s))));
  const piscinasCfg = extras.length ? [...PISCINAS, { nome: 'Outros', raias: extras }] : PISCINAS;
  const usadas = new Set(ordem.map((n) => n.raia));
  const raias: RaiaDiagrama[] = [];
  const piscinas: PiscinaDiagrama[] = [];
  let y = 0;
  for (const p of piscinasCfg) {
    const y0 = y;
    for (const r of p.raias) {
      if (incluidos && !usadas.has(r)) continue;
      raias.push({ nome: r, piscina: p.nome, y, h: g.raiaH });
      y += g.raiaH;
    }
    if (y > y0) piscinas.push({ nome: p.nome, y: y0, h: y - y0 });
  }
  const raiaDe = new Map(raias.map((r) => [r.nome, r]));

  // 2) Uma coluna por nó, na ordem de leitura.
  const nos: NoDiagrama[] = ordem.map((n, coluna) => {
    const raia = raiaDe.get(n.raia) as RaiaDiagrama;
    const w = n.tipo === 'tarefa' ? g.noW : n.tipo === 'decisao' ? g.gate : 30;
    const h = n.tipo === 'tarefa' ? g.noH : n.tipo === 'decisao' ? g.gate : 30;
    const cx = g.margemEsq + coluna * g.colW + g.colW / 2;
    return { ...n, coluna, w, h, x: cx - w / 2, y: raia.y + (raia.h - h) / 2 };
  });
  const noPorId = new Map(nos.map((n) => [n.id, n]));

  // 3) Ligações do fluxo inteiro; as que saem do trecho viram um pedaço de seta com o destino escrito.
  const ligacoes: Array<{ de: string; para: string; rotulo?: 'Sim' | 'Não' }> = [{ de: 'inicio', para: ETAPAS[0].id }];
  ETAPAS.forEach((e, i) => {
    const regra = TRANSICOES[e.id];
    if (regra === null) {
      ligacoes.push({ de: e.id, para: 'fim' });
    } else if (ehDesvio(regra)) {
      ligacoes.push({ de: e.id, para: idDecisao(e.id) });
      ligacoes.push({ de: idDecisao(e.id), para: regra.sim, rotulo: 'Sim' });
      ligacoes.push({ de: idDecisao(e.id), para: regra.nao, rotulo: 'Não' });
    } else if (typeof regra === 'string') {
      ligacoes.push({ de: e.id, para: regra });
    } else if (ETAPAS[i + 1]) {
      ligacoes.push({ de: e.id, para: ETAPAS[i + 1].id });
    }
  });

  const arestas: ArestaDiagrama[] = [];
  ligacoes.forEach((l, i) => {
    const de = noPorId.get(l.de);
    const para = noPorId.get(l.para);
    const id = `a${i}`;
    if (de && para) {
      arestas.push({ id, de: l.de, para: l.para, rotulo: l.rotulo, ...rotear(de, para, raiaDe, (g.raiaH - g.noH) / 4) });
    } else if (de) {
      arestas.push({ id, de: l.de, para: l.para, rotulo: l.rotulo, externa: { sentido: 'saida', outroId: l.para }, ...pedacoDeSaida(de, l.rotulo) });
    } else if (para) {
      arestas.push({ id, de: l.de, para: l.para, rotulo: l.rotulo, externa: { sentido: 'entrada', outroId: l.de }, ...pedacoDeEntrada(para) });
    }
  });

  return {
    nos,
    arestas,
    raias,
    piscinas,
    largura: g.margemEsq + ordem.length * g.colW + g.margemDir,
    altura: y,
  };
}

const TAM_PEDACO = 30;

/** Seta que sai do trecho: decisões saem por cima (Sim) e por baixo (Não); tarefas, pela direita. */
function pedacoDeSaida(de: NoDiagrama, rotulo?: 'Sim' | 'Não'): { pontos: Ponto[]; rotuloEm: Ponto } {
  if (de.tipo === 'decisao' && rotulo) {
    const cx = de.x + de.w / 2;
    const [y0, y1] = rotulo === 'Sim' ? [de.y, de.y - 15] : [de.y + de.h, de.y + de.h + 15];
    return { pontos: [[cx, y0], [cx, y1]], rotuloEm: [cx + 5, rotulo === 'Sim' ? y0 - 3 : y0 + 11] };
  }
  const sx = de.x + de.w;
  const sy = de.y + de.h / 2;
  return { pontos: [[sx, sy], [sx + TAM_PEDACO, sy]], rotuloEm: [sx + 4, sy - 5] };
}

/** Seta que chega de fora do trecho: desce pelo topo do nó (a lateral pode estar ocupada pelo vizinho). */
function pedacoDeEntrada(para: NoDiagrama): { pontos: Ponto[]; rotuloEm: Ponto } {
  const cx = para.x + para.w / 2;
  return { pontos: [[cx, para.y - 12], [cx, para.y]], rotuloEm: [cx + 5, para.y - 3] };
}

/** Caminho em ângulos retos entre dois nós. Salta pelos corredores entre raias para não atravessar tarefas. */
function rotear(de: NoDiagrama, para: NoDiagrama, raias: Map<string, RaiaDiagrama>, folga: number): { pontos: Ponto[]; rotuloEm: Ponto } {
  const sx = de.x + de.w;
  const sy = de.y + de.h / 2;
  const tx = para.x;
  const ty = para.y + para.h / 2;

  if (para.coluna === de.coluna + 1) {
    if (Math.abs(sy - ty) < 1) return { pontos: [[sx, sy], [tx, ty]], rotuloEm: [sx + 8, sy - 6] };
    const mx = (sx + tx) / 2;
    return { pontos: [[sx, sy], [mx, sy], [mx, ty], [tx, ty]], rotuloEm: [sx + 4, ty > sy ? sy - 5 : sy + 13] };
  }

  // Salto (ou volta): sai pelo alto/baixo e anda no corredor da raia de destino.
  const rs = raias.get(de.raia) as RaiaDiagrama;
  const rt = raias.get(para.raia) as RaiaDiagrama;
  const destinoAbaixo = rt.y > rs.y;
  const destinoAcima = rt.y < rs.y;
  // O corredor fica na faixa livre entre a borda da raia e as tarefas (metade da margem).
  const corredorY = destinoAcima ? rt.y + rt.h - folga : rt.y + folga;
  const entraPorBaixo = corredorY > para.y + para.h / 2;
  const cxDe = de.x + de.w / 2;
  const cxPara = para.x + para.w / 2;
  const saidaY = destinoAbaixo ? de.y + de.h : de.y;
  const entradaY = entraPorBaixo ? para.y + para.h : para.y;
  return {
    pontos: [[cxDe, saidaY], [cxDe, corredorY], [cxPara, corredorY], [cxPara, entradaY]],
    rotuloEm: [cxDe + 6, destinoAbaixo ? saidaY + 14 : saidaY - 6],
  };
}

// ----------------------------------------------------------------------------- estados

export type EstadoNo = 'feita' | 'atual' | 'futura' | 'fora';

export interface EstadosDoMapa {
  /** Estado de cada nó (tarefas e decisões). */
  nos: Map<string, EstadoNo>;
  /** Decisões já respondidas: nó → Sim/Não. */
  respostas: Map<string, 'Sim' | 'Não'>;
  /** Decisão que impede avançar agora (resposta pendente na etapa atual). */
  decisaoPendente: string | null;
  /** Etapa para onde "Voltar" leva (a anterior). */
  anterior: string | null;
  /** Etapa para onde "Avançar" leva (a próxima), se já determinada. */
  proxima: string | null;
}

export function estadosDoProcesso(
  processo: ProcessoFluxo,
  historico: PassagemEtapa[],
  fluxo: Pick<FluxoCalculado, 'etapaAtual' | 'proxima' | 'foraDoFluxo'>,
): EstadosDoMapa {
  const nos = new Map<string, EstadoNo>();
  const respostas = new Map<string, 'Sim' | 'Não'>();
  const atualId = fluxo.etapaAtual?.id ?? null;
  const caminho = caminhoDoProcesso(processo).etapas.map((e) => e.id);
  const iAtual = atualId ? caminho.indexOf(atualId) : -1;
  const possiveis = etapasPossiveis(processo);
  const percorridas = new Set<string>(historico.map((h) => h.etapaId));
  caminho.slice(0, Math.max(iAtual, 0)).forEach((id) => percorridas.add(id));

  for (const e of ETAPAS) {
    if (e.id === atualId) nos.set(e.id, 'atual');
    else if (percorridas.has(e.id) && (iAtual < 0 || caminho.indexOf(e.id) < iAtual || caminho.indexOf(e.id) === -1)) nos.set(e.id, 'feita');
    else if (!possiveis.has(e.id)) nos.set(e.id, 'fora');
    else nos.set(e.id, 'futura');
  }

  let decisaoPendente: string | null = null;
  for (const [etapaId, regra] of Object.entries(TRANSICOES)) {
    if (!ehDesvio(regra)) continue;
    const id = idDecisao(etapaId);
    const resposta = processo[regra.campo];
    const origem = nos.get(etapaId);
    if (resposta !== undefined && resposta !== null) respostas.set(id, resposta ? 'Sim' : 'Não');
    if (origem === 'fora') nos.set(id, 'fora');
    else if (origem === 'atual') {
      nos.set(id, 'atual');
      if (resposta === undefined || resposta === null) decisaoPendente = id;
    } else if (origem === 'feita') nos.set(id, 'feita');
    else nos.set(id, 'futura');
  }
  nos.set('inicio', fluxo.foraDoFluxo ? 'futura' : 'feita');
  nos.set('fim', atualId === ETAPAS[ETAPAS.length - 1].id ? 'feita' : 'futura');

  // "Voltar": a passagem anterior do histórico; sem histórico, a etapa anterior do caminho.
  let anterior: string | null = null;
  const passagens = historico.filter((h) => h.etapaId !== atualId || h.fim);
  if (atualId) {
    const ultimaDiferente = [...passagens].reverse().find((h) => h.etapaId !== atualId);
    anterior = ultimaDiferente?.etapaId ?? (iAtual > 0 ? caminho[iAtual - 1] : null);
  }
  return { nos, respostas, decisaoPendente, anterior, proxima: decisaoPendente ? null : fluxo.proxima?.id ?? null };
}
