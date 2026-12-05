import { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { ETAPAS, PERGUNTAS, type CampoDecisao } from '../../config/fluxoCompras';
import { estadosDoProcesso, montarDiagrama, resumirNome, type EstadoNo, type NoDiagrama } from '../../lib/diagramaFluxo';
import type { FluxoCalculado, ProcessoFluxo } from '../../lib/fluxoCompras';
import type { PassagemEtapa } from '../../types';

interface Props {
  processo: ProcessoFluxo;
  historico: PassagemEtapa[];
  fluxo: FluxoCalculado;
  /** Quem pode movimentar o processo (master, apoio e contratos). Os demais só veem o mapa. */
  podeEditar: boolean;
  /** Leva o processo para a etapa (avançar, voltar ou mover para outra). */
  onMover?: (etapaId: string) => void;
  /** Responde uma decisão (Sim/Não) do fluxo. */
  onResponder?: (campo: CampoDecisao, valor: boolean) => void;
}

const LARGURA_RAIA_ROTULO = 150;
const LARGURA_PISCINA = 26;
const ZOOMS = [0.4, 0.55, 0.7, 0.85, 1, 1.2];

const COR = {
  feita: { fundo: '#ecfdf5', borda: '#10b981', texto: '#065f46' },
  atual: { fundo: '#fef2f2', borda: '#dc2626', texto: '#7f1d1d' },
  futura: { fundo: '#ffffff', borda: '#9ca3af', texto: '#1f2937' },
  fora: { fundo: '#f9fafb', borda: '#d1d5db', texto: '#9ca3af' },
} as const;

/**
 * Mapa do fluxo de compras (piscinas e raias, como no Bizagi): a etapa em que o processo está fica
 * acesa, com os botões de avançar e voltar; clicar em outra etapa permite mover o processo para ela.
 */
export default function DiagramaFluxo({ processo, historico, fluxo, podeEditar, onMover, onResponder }: Props) {
  const diagrama = useMemo(() => montarDiagrama(), []);
  const estados = useMemo(() => estadosDoProcesso(processo, historico, fluxo), [processo, historico, fluxo]);
  const [zoom, setZoom] = useState(0.85);
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const rolagem = useRef<HTMLDivElement>(null);
  const atualId = fluxo.etapaAtual?.id ?? null;
  const noAtual = diagrama.nos.find((n) => n.id === atualId);

  // Ao abrir (e ao mudar de etapa), rola até a etapa atual.
  useEffect(() => {
    const el = rolagem.current;
    if (!el || !noAtual) return;
    el.scrollTo({
      left: Math.max(0, (noAtual.x + noAtual.w / 2) * zoom - el.clientWidth / 2),
      top: Math.max(0, (noAtual.y + noAtual.h / 2) * zoom - el.clientHeight / 2),
      behavior: 'auto',
    });
    // Só quando a etapa atual muda (não a cada clique de zoom).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atualId]);

  const estadoDe = (n: NoDiagrama): EstadoNo => estados.nos.get(n.id) ?? 'futura';
  const noSelecionado = diagrama.nos.find((n) => n.id === selecionada && n.tipo === 'tarefa');
  const etapaSelecionada = noSelecionado ? ETAPAS.find((e) => e.id === noSelecionado.etapaId) : undefined;
  const larguraSvg = diagrama.largura;

  const tarefaComTexto = (n: NoDiagrama, estado: EstadoNo) => (
    <foreignObject x={n.x + 4} y={n.y + 3} width={n.w - 8} height={n.h - 6} style={{ pointerEvents: 'none' }}>
      <div style={{ color: COR[estado].texto, fontSize: 11, lineHeight: '13px', textAlign: 'center', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', overflow: 'hidden' }}>
        <b style={{ fontSize: 11 }}>{n.etapaId}</b>
        <span style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{resumirNome(n.rotulo)}</span>
      </div>
    </foreignObject>
  );

  const botao = (x: number, y: number, w: number, texto: string, titulo: string, acao: () => void, ativo = true, destaque = false) => (
    <g
      role="button"
      tabIndex={ativo ? 0 : -1}
      aria-label={titulo}
      aria-disabled={!ativo}
      onClick={(e) => { e.stopPropagation(); if (ativo) acao(); }}
      onKeyDown={(e) => { if (ativo && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); acao(); } }}
      style={{ cursor: ativo ? 'pointer' : 'not-allowed', opacity: ativo ? 1 : 0.4 }}
    >
      <title>{titulo}</title>
      <rect x={x} y={y} width={w} height={22} rx={11} fill={destaque ? '#b91c1c' : '#ffffff'} stroke={destaque ? '#b91c1c' : '#6b7280'} />
      <text x={x + w / 2} y={y + 15} textAnchor="middle" fontSize={11} fontWeight={600} fill={destaque ? '#ffffff' : '#374151'}>{texto}</text>
    </g>
  );

  return (
    <section aria-label="Mapa do fluxo" className="rounded-lg border border-gray-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-3 py-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
          <span className="inline-flex items-center gap-1"><i className="inline-block h-3 w-3 rounded border-2" style={{ background: COR.atual.fundo, borderColor: COR.atual.borda }} /> Etapa atual</span>
          <span className="inline-flex items-center gap-1"><i className="inline-block h-3 w-3 rounded border-2" style={{ background: COR.feita.fundo, borderColor: COR.feita.borda }} /> Já percorrida</span>
          <span className="inline-flex items-center gap-1"><i className="inline-block h-3 w-3 rounded border-2" style={{ background: COR.futura.fundo, borderColor: COR.futura.borda }} /> A percorrer</span>
          <span className="inline-flex items-center gap-1"><i className="inline-block h-3 w-3 rounded border-2 border-dashed" style={{ background: COR.fora.fundo, borderColor: COR.fora.borda }} /> Fora do caminho</span>
        </div>
        <div className="flex items-center gap-1" role="group" aria-label="Zoom">
          <button type="button" aria-label="Diminuir" onClick={() => setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)] ?? z)} className="rounded border border-gray-300 p-1 text-gray-600 hover:bg-gray-50"><Minus className="h-4 w-4" /></button>
          <span className="w-12 text-center text-xs text-gray-600">{Math.round(zoom * 100)}%</span>
          <button type="button" aria-label="Aumentar" onClick={() => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)] ?? z)} className="rounded border border-gray-300 p-1 text-gray-600 hover:bg-gray-50"><Plus className="h-4 w-4" /></button>
        </div>
      </div>

      {noSelecionado && etapaSelecionada && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 text-sm" role="status">
          <span><b>{etapaSelecionada.id}</b> — {etapaSelecionada.nome} <span className="text-gray-500">· quem age: {etapaSelecionada.setor}</span></span>
          {podeEditar && etapaSelecionada.id !== atualId && (
            <button type="button" onClick={() => { onMover?.(etapaSelecionada.id); setSelecionada(null); }} className="rounded-md bg-red-700 px-3 py-1 text-xs font-semibold text-white hover:bg-red-800">
              Mover o processo para esta etapa
            </button>
          )}
        </div>
      )}

      <div ref={rolagem} className="overflow-auto" style={{ maxHeight: '72vh' }}>
        <div className="flex" style={{ width: (larguraSvg * zoom) + LARGURA_RAIA_ROTULO + LARGURA_PISCINA }}>
          {/* Nomes das piscinas e raias, fixos à esquerda ao rolar */}
          <div className="sticky left-0 z-10 flex shrink-0 bg-white" style={{ width: LARGURA_RAIA_ROTULO + LARGURA_PISCINA }}>
            <div className="shrink-0" style={{ width: LARGURA_PISCINA }}>
              {diagrama.piscinas.map((p) => (
                <div key={p.nome} className="flex items-center justify-center border-b border-r border-gray-300 bg-gray-100" style={{ height: p.h * zoom }}>
                  <span className="flex items-center justify-center overflow-hidden text-center font-bold uppercase tracking-wide text-gray-600" style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', height: '100%', maxHeight: p.h * zoom - 6, fontSize: Math.max(6, Math.min(10, 10 * zoom)), lineHeight: 1.1 }}>{p.nome}</span>
                </div>
              ))}
            </div>
            <div className="shrink-0" style={{ width: LARGURA_RAIA_ROTULO }}>
              {diagrama.raias.map((r) => (
                <div key={r.nome} className="flex items-center border-b border-r border-gray-200 bg-gray-50 px-2" style={{ height: r.h * zoom }}>
                  <span className="text-xs font-semibold text-gray-700">{r.nome}</span>
                </div>
              ))}
            </div>
          </div>

          <svg width={larguraSvg * zoom} height={diagrama.altura * zoom} viewBox={`0 0 ${larguraSvg} ${diagrama.altura}`} role="img" aria-label="Fluxo de compras em piscinas e raias" style={{ fontFamily: 'inherit' }}>
            <defs>
              {(['#9ca3af', '#10b981', '#dc2626'] as const).map((c) => (
                <marker key={c} id={`seta-${c.slice(1)}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill={c} />
                </marker>
              ))}
            </defs>

            {diagrama.raias.map((r, i) => (
              <rect key={r.nome} x={0} y={r.y} width={larguraSvg} height={r.h} fill={i % 2 ? '#fafafa' : '#ffffff'} stroke="#e5e7eb" />
            ))}
            {diagrama.piscinas.map((p) => <line key={p.nome} x1={0} x2={larguraSvg} y1={p.y + p.h} y2={p.y + p.h} stroke="#9ca3af" strokeWidth={1.5} />)}

            {diagrama.arestas.map((a) => {
              const eDe = estados.nos.get(a.de) ?? 'futura';
              const ePara = estados.nos.get(a.para) ?? 'futura';
              const percorrida = (eDe === 'feita' || eDe === 'atual') && (ePara === 'feita' || ePara === 'atual');
              const fora = ePara === 'fora' || eDe === 'fora';
              const cor = percorrida ? '#10b981' : '#9ca3af';
              const d = a.pontos.map((p, i) => `${i ? 'L' : 'M'} ${p[0]} ${p[1]}`).join(' ');
              return (
                <g key={a.id} opacity={fora ? 0.35 : 1}>
                  <path d={d} fill="none" stroke={cor} strokeWidth={percorrida ? 2 : 1.4} strokeDasharray={fora ? '4 3' : undefined} markerEnd={`url(#seta-${cor.slice(1)})`} />
                  {a.rotulo && a.rotuloEm && (
                    <text x={a.rotuloEm[0]} y={a.rotuloEm[1]} fontSize={10} fontWeight={700} fill={estados.respostas.get(a.de) === a.rotulo ? '#047857' : '#6b7280'}>{a.rotulo}</text>
                  )}
                </g>
              );
            })}

            {diagrama.nos.map((n) => {
              const estado = estadoDe(n);
              const cor = COR[estado];
              if (n.tipo === 'inicio' || n.tipo === 'fim') {
                return (
                  <g key={n.id} opacity={estado === 'fora' ? 0.4 : 1}>
                    <circle cx={n.x + n.w / 2} cy={n.y + n.h / 2} r={n.w / 2 - 2} fill="#ffffff" stroke={n.tipo === 'fim' ? '#374151' : '#10b981'} strokeWidth={n.tipo === 'fim' ? 4 : 2} />
                    <text x={n.x + n.w / 2} y={n.y + n.h + 12} textAnchor="middle" fontSize={10} fill="#6b7280">{n.rotulo}</text>
                  </g>
                );
              }
              if (n.tipo === 'decisao') {
                const cx = n.x + n.w / 2;
                const cy = n.y + n.h / 2;
                const resposta = estados.respostas.get(n.id);
                const pendente = estados.decisaoPendente === n.id;
                return (
                  <g key={n.id} opacity={estado === 'fora' ? 0.4 : 1}>
                    <polygon points={`${cx},${n.y} ${n.x + n.w},${cy} ${cx},${n.y + n.h} ${n.x},${cy}`} fill={pendente ? '#fffbeb' : cor.fundo} stroke={pendente ? '#d97706' : cor.borda} strokeWidth={pendente ? 3 : 2} />
                    <text x={cx} y={cy + 5} textAnchor="middle" fontSize={15} fontWeight={700} fill={cor.texto}>{resposta ? (resposta === 'Sim' ? '✓' : '✗') : '?'}</text>
                    <foreignObject x={cx - 62} y={n.y + n.h + 2} width={124} height={30} style={{ pointerEvents: 'none' }}>
                      <div style={{ fontSize: 9.5, lineHeight: '11px', textAlign: 'center', color: '#6b7280' }}>{n.rotulo}</div>
                    </foreignObject>
                    {pendente && podeEditar && n.campo && (
                      <>
                        {botao(cx - 52, n.y + n.h + 32, 48, 'Sim', `Responder: ${PERGUNTAS[n.campo].texto} — Sim`, () => onResponder?.(n.campo as CampoDecisao, true), true, true)}
                        {botao(cx + 4, n.y + n.h + 32, 48, 'Não', `Responder: ${PERGUNTAS[n.campo].texto} — Não`, () => onResponder?.(n.campo as CampoDecisao, false), true)}
                      </>
                    )}
                  </g>
                );
              }
              const atual = n.id === atualId;
              const interativo = n.tipo === 'tarefa';
              return (
                <g
                  key={n.id}
                  role={interativo ? 'button' : undefined}
                  tabIndex={interativo ? 0 : undefined}
                  aria-label={`${n.etapaId} — ${n.rotulo}${atual ? ' (etapa atual)' : ''}`}
                  data-estado={estado}
                  onClick={() => interativo && setSelecionada(n.id)}
                  onKeyDown={(e) => { if (interativo && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setSelecionada(n.id); } }}
                  style={{ cursor: interativo ? 'pointer' : 'default' }}
                  opacity={estado === 'fora' ? 0.55 : 1}
                >
                  {atual && (
                    <rect x={n.x - 5} y={n.y - 5} width={n.w + 10} height={n.h + 10} rx={13} fill="none" stroke="#dc2626" strokeWidth={3}>
                      <animate attributeName="stroke-opacity" values="0.15;0.9;0.15" dur="2s" repeatCount="indefinite" />
                    </rect>
                  )}
                  <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={8} fill={cor.fundo} stroke={selecionada === n.id ? '#2563eb' : cor.borda} strokeWidth={atual || selecionada === n.id ? 3 : 1.6} strokeDasharray={estado === 'fora' ? '5 3' : undefined} />
                  {tarefaComTexto(n, estado)}
                  {atual && (
                    <>
                      <g>
                        <rect x={n.x + n.w / 2 - 44} y={n.y - 24} width={88} height={17} rx={8.5} fill="#dc2626" />
                        <text x={n.x + n.w / 2} y={n.y - 12} textAnchor="middle" fontSize={10} fontWeight={700} fill="#ffffff">Você está aqui</text>
                      </g>
                      {podeEditar && (
                        <>
                          {botao(n.x - 2, n.y + n.h + 10, 64, '◀ Voltar', estados.anterior ? `Voltar para a etapa ${estados.anterior}` : 'Não há etapa anterior', () => estados.anterior && onMover?.(estados.anterior), !!estados.anterior)}
                          {botao(n.x + n.w - 62, n.y + n.h + 10, 64, 'Avançar ▶', estados.proxima ? `Avançar para a etapa ${estados.proxima}` : estados.decisaoPendente ? 'Responda a decisão (losango) para avançar' : 'Não há próxima etapa', () => estados.proxima && onMover?.(estados.proxima), !!estados.proxima, true)}
                        </>
                      )}
                    </>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      </div>
      <p className="border-t border-gray-100 px-3 py-1.5 text-xs text-gray-500">
        Clique numa etapa para ver os detalhes{podeEditar ? ' ou mover o processo para ela' : ''}. {podeEditar ? 'Use Voltar e Avançar na etapa acesa para movimentar.' : 'Só quem confirma etapas (Master, Apoio e Contratos) movimenta o processo.'}
      </p>
    </section>
  );
}
