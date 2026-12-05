/**
 * Mapa do fluxo de compras no estilo BPMN (piscinas e raias), montado em funções puras a partir de
 * `src/config/fluxoCompras.ts`: se o fluxo mudar lá, o mapa muda junto. Aqui só há geometria e
 * estados; o desenho (SVG) fica em src/components/processo/DiagramaFluxo.tsx.
 */
import { ETAPAS, PERGUNTAS, PISCINAS, TRANSICOES, type CampoDecisao, type Desvio } from '../config/fluxoCompras';
import { caminhoDoProcesso, etapasPossiveis, type FluxoCalculado, type ProcessoFluxo } from './fluxoCompras';
import type { PassagemEtapa } from '../types';

export const COL_W = 156;
export const NO_W = 132;
export const NO_H = 60;
export const GATE = 46;
export const RAIA_H = 100;
export const MARGEM_ESQ = 24;
export const MARGEM_DIR = 40;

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

export function montarDiagrama(): Diagrama {
  // 1) Raias na ordem das piscinas; setor fora da configuração vira a piscina "Outros".
  const conhecidas = new Set(PISCINAS.flatMap((p) => p.raias));
  const extras = Array.from(new Set(ETAPAS.map((e) => e.setor).filter((s) => !conhecidas.has(s))));
  const piscinasCfg = extras.length ? [...PISCINAS, { nome: 'Outros', raias: extras }] : PISCINAS;
  const raias: RaiaDiagrama[] = [];
  const piscinas: PiscinaDiagrama[] = [];
  let y = 0;
  for (const p of piscinasCfg) {
    const y0 = y;
    for (const r of p.raias) {
      raias.push({ nome: r, piscina: p.nome, y, h: RAIA_H });
      y += RAIA_H;
    }
    piscinas.push({ nome: p.nome, y: y0, h: y - y0 });
  }
  const raiaDe = new Map(raias.map((r) => [r.nome, r]));

  // 2) Sequência de colunas: início, etapas (com um losango depois de cada etapa que tem decisão), fim.
  const ordem: Array<Omit<NoDiagrama, 'x' | 'y' | 'w' | 'h' | 'coluna'>> = [
    { id: 'inicio', tipo: 'inicio', rotulo: 'Início', raia: ETAPAS[0].setor },
  ];
  for (const e of ETAPAS) {
    ordem.push({ id: e.id, tipo: 'tarefa', etapaId: e.id, rotulo: e.nome, raia: e.setor });
    const regra = TRANSICOES[e.id];
    if (ehDesvio(regra)) {
      ordem.push({ id: idDecisao(e.id), tipo: 'decisao', campo: regra.campo, apos: e.id, rotulo: PERGUNTAS[regra.campo].texto, raia: e.setor });
    }
  }
  ordem.push({ id: 'fim', tipo: 'fim', rotulo: 'Fim', raia: ETAPAS[ETAPAS.length - 1].setor });

  const nos: NoDiagrama[] = ordem.map((n, coluna) => {
    const raia = raiaDe.get(n.raia) as RaiaDiagrama;
    const w = n.tipo === 'tarefa' ? NO_W : n.tipo === 'decisao' ? GATE : 34;
    const h = n.tipo === 'tarefa' ? NO_H : n.tipo === 'decisao' ? GATE : 34;
    const cx = MARGEM_ESQ + coluna * COL_W + COL_W / 2;
    return { ...n, coluna, w, h, x: cx - w / 2, y: raia.y + (raia.h - h) / 2 };
  });
  const noPorId = new Map(nos.map((n) => [n.id, n]));
  const primeiroDaEtapa = (etapaId: string) => noPorId.get(etapaId) as NoDiagrama;

  // 3) Ligações.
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

  const arestas: ArestaDiagrama[] = ligacoes.map((l, i) => {
    const de = noPorId.get(l.de) as NoDiagrama;
    const para = primeiroDaEtapa(l.para);
    return { id: `a${i}`, de: l.de, para: l.para, rotulo: l.rotulo, ...rotear(de, para, raiaDe) };
  });

  return {
    nos,
    arestas,
    raias,
    piscinas,
    largura: MARGEM_ESQ + ordem.length * COL_W + MARGEM_DIR,
    altura: y,
  };
}

/** Caminho em ângulos retos entre dois nós. Salta pelos corredores entre raias para não atravessar tarefas. */
function rotear(de: NoDiagrama, para: NoDiagrama, raias: Map<string, RaiaDiagrama>): { pontos: Ponto[]; rotuloEm: Ponto } {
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
  const corredorY = destinoAcima ? rt.y + rt.h - 9 : rt.y + 9;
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
