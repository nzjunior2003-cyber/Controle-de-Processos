import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, Minus, Plus } from 'lucide-react';
import { ETAPAS, PERGUNTAS, type CampoDecisao } from '../../config/fluxoCompras';
import {
  GEOMETRIA_COMPLETA,
  GEOMETRIA_FOCO,
  estadosDoProcesso,
  montarDiagrama,
  ordemDosNos,
  resumirNome,
  trechoEm,
  type EstadoNo,
  type NoDiagrama,
} from '../../lib/diagramaFluxo';
import type { FluxoCalculado, ProcessoFluxo } from '../../lib/fluxoCompras';
import { diasDaPassagem, passagemEmAndamento } from '../../lib/historicoEtapas';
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
  /** Gravando: trava os botões para não gravar duas vezes. */
  ocupado?: boolean;
}

const ROTULO_PISCINA = 22;
const ROTULO_RAIA = 104;
const ZOOMS = [0.5, 0.7, 0.85, 1, 1.2];

const COR = {
  feita: { fundo: '#ecfdf5', borda: '#10b981', texto: '#065f46' },
  atual: { fundo: '#fef2f2', borda: '#dc2626', texto: '#7f1d1d' },
  futura: { fundo: '#ffffff', borda: '#9ca3af', texto: '#1f2937' },
  fora: { fundo: '#f9fafb', borda: '#d1d5db', texto: '#9ca3af' },
} as const;

const textoDoNo = (id: string) => (id.startsWith('D:') ? `decisão da ${id.slice(2)}` : id);

/** Celular: o trecho mostrado é menor para os quadros continuarem legíveis. */
function useTelaEstreita(): boolean {
  const consulta = '(max-width: 767px)';
  const [estreita, setEstreita] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(consulta).matches);
  useEffect(() => {
    if (!window.matchMedia) return;
    const m = window.matchMedia(consulta);
    const mudou = () => setEstreita(m.matches);
    m.addEventListener?.('change', mudou);
    return () => m.removeEventListener?.('change', mudou);
  }, []);
  return estreita;
}

/**
 * Fluxo de compras: painel de comando (etapa atual, Voltar, Avançar, decisões Sim/Não e mover para
 * outra etapa) e, abaixo, o mapa em piscinas e raias. O mapa mostra só o trecho ao redor da etapa
 * atual (cabe na tela, sem rolar); "Ver fluxo completo" mostra tudo.
 */
export default function DiagramaFluxo({ processo, historico, fluxo, podeEditar, onMover, onResponder, ocupado = false }: Props) {
  const estreita = useTelaEstreita();
  const [completo, setCompleto] = useState(false);
  const [deslocamento, setDeslocamento] = useState(0);
  const [zoom, setZoom] = useState(0.85);
  const [selecionada, setSelecionada] = useState('');
  const rolagem = useRef<HTMLDivElement>(null);

  const estados = useMemo(() => estadosDoProcesso(processo, historico, fluxo), [processo, historico, fluxo]);
  const atualId = fluxo.etapaAtual?.id ?? null;
  const etapaAtual = fluxo.etapaAtual;
  const ids = useMemo(
    () => (completo ? undefined : estreita ? trechoEm(atualId, deslocamento, 1, 2) : trechoEm(atualId, deslocamento)),
    [completo, estreita, atualId, deslocamento],
  );
  const diagrama = useMemo(
    () => montarDiagrama({ geometria: completo ? GEOMETRIA_COMPLETA : GEOMETRIA_FOCO, ids }),
    [completo, ids],
  );
  const dias = useMemo(() => {
    const aberta = passagemEmAndamento(historico);
    return aberta && aberta.etapaId === atualId ? Math.round(diasDaPassagem(aberta)) : null;
  }, [historico, atualId]);

  // Mudou a etapa atual: volta o trecho para perto dela.
  useEffect(() => { setDeslocamento(0); setSelecionada(''); }, [atualId]);

  // No fluxo completo, rola até a etapa atual.
  useEffect(() => {
    const el = rolagem.current;
    const no = diagrama.nos.find((n) => n.id === atualId);
    if (!completo || !el || !no) return;
    el.scrollTo({
      left: Math.max(0, (no.x + no.w / 2) * zoom - el.clientWidth / 2),
      top: Math.max(0, (no.y + no.h / 2) * zoom - el.clientHeight / 2),
      behavior: 'auto',
    });
    // Só ao abrir o fluxo completo ou trocar de etapa (não a cada clique de zoom).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completo, atualId]);

  const etapaPorId = (id: string | null) => ETAPAS.find((e) => e.id === id);
  const anterior = etapaPorId(estados.anterior);
  const proxima = etapaPorId(estados.proxima);
  // Pergunta da decisão em aberto na etapa atual (se houver).
  const noPendente = estados.decisaoPendente ? ordemDosNos().find((n) => n.id === estados.decisaoPendente) : undefined;
  const perguntaPendente = noPendente?.campo ? PERGUNTAS[noPendente.campo] : null;
  const selecionadaEtapa = etapaPorId(selecionada);

  const mover = (id: string) => { onMover?.(id); setSelecionada(''); };
  const escala = completo ? zoom : 1;
  const larguraTotal = diagrama.largura + ROTULO_PISCINA + ROTULO_RAIA;

  // ------------------------------------------------------------------ desenho
  const noTarefa = (n: NoDiagrama) => {
    const estado: EstadoNo = estados.nos.get(n.id) ?? 'futura';
    const cor = COR[estado];
    const atual = n.id === atualId;
    return (
      <g
        key={n.id}
        role="button"
        tabIndex={0}
        aria-label={`${n.etapaId} — ${n.rotulo}${atual ? ' (etapa atual)' : ''}`}
        data-estado={estado}
        onClick={() => setSelecionada(n.etapaId as string)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelecionada(n.etapaId as string); } }}
        style={{ cursor: 'pointer' }}
        opacity={estado === 'fora' ? 0.55 : 1}
      >
        {atual && (
          <rect x={n.x - 5} y={n.y - 5} width={n.w + 10} height={n.h + 10} rx={13} fill="none" stroke="#dc2626" strokeWidth={3}>
            <animate attributeName="stroke-opacity" values="0.15;0.9;0.15" dur="2s" repeatCount="indefinite" />
          </rect>
        )}
        <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={8} fill={cor.fundo} stroke={selecionada === n.etapaId ? '#2563eb' : cor.borda} strokeWidth={atual || selecionada === n.etapaId ? 3 : 1.6} strokeDasharray={estado === 'fora' ? '5 3' : undefined} />
        <foreignObject x={n.x + 4} y={n.y + 3} width={n.w - 8} height={n.h - 6} style={{ pointerEvents: 'none' }}>
          <div style={{ color: cor.texto, fontSize: completo ? 9.5 : 11, lineHeight: completo ? '11px' : '13px', textAlign: 'center', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', overflow: 'hidden' }}>
            <b>{n.etapaId}</b>
            <span style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{resumirNome(n.rotulo, completo ? 30 : 40)}</span>
          </div>
        </foreignObject>
        {atual && (
          <g>
            <rect x={n.x + n.w / 2 - 42} y={n.y - 23} width={84} height={16} rx={8} fill="#dc2626" />
            <text x={n.x + n.w / 2} y={n.y - 11.5} textAnchor="middle" fontSize={10} fontWeight={700} fill="#ffffff">Você está aqui</text>
          </g>
        )}
      </g>
    );
  };

  const noDecisao = (n: NoDiagrama) => {
    const estado: EstadoNo = estados.nos.get(n.id) ?? 'futura';
    const cor = COR[estado];
    const resposta = estados.respostas.get(n.id);
    const aberta = estados.decisaoPendente === n.id;
    const cx = n.x + n.w / 2;
    const cy = n.y + n.h / 2;
    const saidaParaBaixo = diagrama.arestas.some((a) => a.de === n.id && a.externa && a.rotulo === 'Não');
    return (
      <g key={n.id} opacity={estado === 'fora' ? 0.4 : 1}>
        <title>{n.rotulo}</title>
        <polygon points={`${cx},${n.y} ${n.x + n.w},${cy} ${cx},${n.y + n.h} ${n.x},${cy}`} fill={aberta ? '#fffbeb' : cor.fundo} stroke={aberta ? '#d97706' : cor.borda} strokeWidth={aberta ? 3 : 2} />
        <text x={cx} y={cy + 5} textAnchor="middle" fontSize={14} fontWeight={700} fill={cor.texto}>{resposta ? (resposta === 'Sim' ? '✓' : '✗') : '?'}</text>
        {!completo && (
          <foreignObject x={cx - 66} y={n.y + n.h + (saidaParaBaixo ? 17 : 1)} width={132} height={24} style={{ pointerEvents: 'none' }}>
            <div style={{ fontSize: 9, lineHeight: '10px', textAlign: 'center', color: '#6b7280' }}>{n.rotulo}</div>
          </foreignObject>
        )}
      </g>
    );
  };

  const noPonta = (n: NoDiagrama) => (
    <g key={n.id} opacity={(estados.nos.get(n.id) ?? 'futura') === 'fora' ? 0.4 : 1}>
      <circle cx={n.x + n.w / 2} cy={n.y + n.h / 2} r={n.w / 2 - 2} fill="#ffffff" stroke={n.tipo === 'fim' ? '#374151' : '#10b981'} strokeWidth={n.tipo === 'fim' ? 4 : 2} />
      <text x={n.x + n.w / 2} y={n.y + n.h + 11} textAnchor="middle" fontSize={9.5} fill="#6b7280">{n.rotulo}</text>
    </g>
  );

  const fundoEmRaias = (deslocarX: number) => (
    <g transform={`translate(${deslocarX},0)`}>
      {diagrama.raias.map((r, i) => <rect key={r.nome} x={0} y={r.y} width={diagrama.largura} height={r.h} fill={i % 2 ? '#fafafa' : '#ffffff'} stroke="#e5e7eb" />)}
      {diagrama.piscinas.map((p) => <line key={p.nome} x1={0} x2={diagrama.largura} y1={p.y + p.h} y2={p.y + p.h} stroke="#9ca3af" strokeWidth={1.5} />)}
    </g>
  );

  const conteudo = (
    <>
      <defs>
        {(['#9ca3af', '#10b981'] as const).map((c) => (
          <marker key={c} id={`seta-${c.slice(1)}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill={c} />
          </marker>
        ))}
      </defs>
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
            {a.rotulo && a.rotuloEm && !a.externa && (
              <text x={a.rotuloEm[0]} y={a.rotuloEm[1]} fontSize={9.5} fontWeight={700} fill={estados.respostas.get(a.de) === a.rotulo ? '#047857' : '#6b7280'}>{a.rotulo}</text>
            )}
            {a.externa && a.rotuloEm && (
              <text x={a.rotuloEm[0]} y={a.rotuloEm[1]} fontSize={9} fill="#6b7280">
                {a.rotulo ? `${a.rotulo} · ` : ''}{a.externa.sentido === 'saida' ? 'para ' : 'de '}{textoDoNo(a.externa.outroId)}
              </text>
            )}
          </g>
        );
      })}
      {diagrama.nos.map((n) => (n.tipo === 'tarefa' ? noTarefa(n) : n.tipo === 'decisao' ? noDecisao(n) : noPonta(n)))}
    </>
  );

  const rotulosHtml = (
    <div className="sticky left-0 z-10 flex shrink-0 bg-white" style={{ width: ROTULO_PISCINA + ROTULO_RAIA }}>
      <div className="shrink-0" style={{ width: ROTULO_PISCINA }}>
        {diagrama.piscinas.map((p) => (
          <div key={p.nome} className="flex items-center justify-center border-b border-r border-gray-300 bg-gray-100" style={{ height: p.h * escala }}>
            <span className="flex items-center justify-center overflow-hidden text-center font-bold uppercase tracking-wide text-gray-600" style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', height: '100%', maxHeight: p.h * escala - 6, fontSize: Math.max(6, Math.min(9.5, 10 * escala)), lineHeight: 1.1 }}>{p.nome}</span>
          </div>
        ))}
      </div>
      <div className="shrink-0" style={{ width: ROTULO_RAIA }}>
        {diagrama.raias.map((r) => (
          <div key={r.nome} className="flex items-center border-b border-r border-gray-200 bg-gray-50 px-2" style={{ height: r.h * escala }}>
            <span className="text-xs font-semibold leading-tight text-gray-700">{r.nome}</span>
          </div>
        ))}
      </div>
    </div>
  );

  const botaoPainel = (texto: string, detalhe: string | undefined, titulo: string, acao: () => void, ativo: boolean, destaque: boolean) => (
    <button
      type="button"
      aria-label={titulo}
      title={titulo}
      disabled={!ativo || ocupado}
      onClick={acao}
      className={`flex min-w-[9.5rem] flex-col items-start rounded-lg border px-3 py-1.5 text-left text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${destaque ? 'border-red-700 bg-red-700 text-white hover:bg-red-800' : 'border-gray-300 bg-white text-gray-800 hover:bg-gray-50'}`}
    >
      <span>{texto}</span>
      {detalhe && <span className={`max-w-[15rem] truncate text-[11px] font-normal ${destaque ? 'text-red-100' : 'text-gray-500'}`}>{detalhe}</span>}
    </button>
  );

  const trechoPodeVoltar = !completo && (ids?.[0] ?? '') !== 'inicio';
  const trechoPodeAvancar = !completo && (ids?.[ids.length - 1] ?? '') !== 'fim';

  return (
    <section aria-label="Mapa do fluxo" className="overflow-hidden rounded-lg border border-gray-200 bg-white">
      {/* Painel de comando */}
      <div className="border-b border-gray-200 p-3 sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase text-gray-500">Etapa atual</p>
            {etapaAtual ? (
              <>
                <p className="text-base font-semibold text-gray-900"><span className="text-red-700">{etapaAtual.id}</span> — {etapaAtual.nome}</p>
                <p className="text-xs text-gray-500">Quem age: {etapaAtual.setor}{dias !== null ? ` · há ${dias} dia(s) nesta etapa` : ''}</p>
              </>
            ) : (
              <p className="text-sm text-gray-600">{fluxo.foraDoFluxo ? 'Este tipo de processo não segue o fluxo de compras.' : 'Etapa ainda não definida. Escolha abaixo onde o processo está.'}</p>
            )}
          </div>
          {podeEditar && etapaAtual && (
            <div className="flex flex-wrap gap-2">
              {botaoPainel('◀ Voltar', anterior ? `${anterior.id} ${resumirNome(anterior.nome, 28)}` : undefined, anterior ? `Voltar para a etapa ${anterior.id}` : 'Não há etapa anterior', () => anterior && mover(anterior.id), !!anterior, false)}
              {botaoPainel('Avançar ▶', proxima ? `${proxima.id} ${resumirNome(proxima.nome, 28)}` : estados.decisaoPendente ? 'responda a decisão' : undefined, proxima ? `Avançar para a etapa ${proxima.id}` : estados.decisaoPendente ? 'Responda a decisão para avançar' : 'Não há próxima etapa', () => proxima && mover(proxima.id), !!proxima, true)}
            </div>
          )}
        </div>

        {podeEditar && perguntaPendente && (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2" role="group" aria-label="Decisão em aberto">
            <span className="text-sm font-medium text-amber-900">{perguntaPendente.texto}</span>
            <button type="button" disabled={ocupado} onClick={() => onResponder?.(perguntaPendente.campo as CampoDecisao, true)} aria-label={`${perguntaPendente.texto} — Sim`} className="rounded-md bg-red-700 px-4 py-1 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50">Sim</button>
            <button type="button" disabled={ocupado} onClick={() => onResponder?.(perguntaPendente.campo as CampoDecisao, false)} aria-label={`${perguntaPendente.texto} — Não`} className="rounded-md border border-gray-300 bg-white px-4 py-1 text-sm font-semibold text-gray-800 hover:bg-gray-50">Não</button>
          </div>
        )}

        {podeEditar && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <label htmlFor="mover-etapa" className="text-gray-600">Não está na etapa certa?</label>
            <select id="mover-etapa" aria-label="Mover para outra etapa" value={selecionada} onChange={(e) => setSelecionada(e.target.value)} className="max-w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm">
              <option value="">Mover para outra etapa...</option>
              {Array.from(new Set(ETAPAS.map((e) => e.grupo))).map((grupo) => (
                <optgroup key={grupo} label={grupo}>
                  {ETAPAS.filter((e) => e.grupo === grupo).map((e) => <option key={e.id} value={e.id} disabled={e.id === atualId}>{e.id} — {resumirNome(e.nome, 52)}</option>)}
                </optgroup>
              ))}
            </select>
            <button type="button" disabled={!selecionada || selecionada === atualId || ocupado} onClick={() => mover(selecionada)} className="rounded-md bg-red-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-45">
              Mover o processo para esta etapa
            </button>
          </div>
        )}
        {selecionadaEtapa && (
          <p className="mt-2 text-xs text-gray-600" role="status"><b>{selecionadaEtapa.id}</b> — {selecionadaEtapa.nome} · quem age: {selecionadaEtapa.setor}</p>
        )}
        {!podeEditar && <p className="mt-2 text-xs text-gray-500">Só quem confirma etapas (Master, Apoio e Contratos) movimenta o processo.</p>}
      </div>

      {/* Barra do mapa */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 bg-gray-50 px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-600">
          <span className="inline-flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded border-2" style={{ background: COR.atual.fundo, borderColor: COR.atual.borda }} /> Atual</span>
          <span className="inline-flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded border-2" style={{ background: COR.feita.fundo, borderColor: COR.feita.borda }} /> Percorrida</span>
          <span className="inline-flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded border-2" style={{ background: COR.futura.fundo, borderColor: COR.futura.borda }} /> A percorrer</span>
          <span className="inline-flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded border-2 border-dashed" style={{ background: COR.fora.fundo, borderColor: COR.fora.borda }} /> Fora do caminho</span>
        </div>
        <div className="flex items-center gap-1">
          {!completo && (
            <>
              <button type="button" aria-label="Etapas anteriores" disabled={!trechoPodeVoltar} onClick={() => setDeslocamento((d) => d - 1)} className="rounded border border-gray-300 bg-white p-1 text-gray-600 hover:bg-gray-50 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
              <button type="button" aria-label="Etapas seguintes" disabled={!trechoPodeAvancar} onClick={() => setDeslocamento((d) => d + 1)} className="rounded border border-gray-300 bg-white p-1 text-gray-600 hover:bg-gray-50 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
            </>
          )}
          {completo && (
            <>
              <button type="button" aria-label="Diminuir" onClick={() => setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)] ?? z)} className="rounded border border-gray-300 bg-white p-1 text-gray-600 hover:bg-gray-50"><Minus className="h-4 w-4" /></button>
              <span className="w-10 text-center text-xs text-gray-600">{Math.round(zoom * 100)}%</span>
              <button type="button" aria-label="Aumentar" onClick={() => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)] ?? z)} className="rounded border border-gray-300 bg-white p-1 text-gray-600 hover:bg-gray-50"><Plus className="h-4 w-4" /></button>
            </>
          )}
          <button type="button" onClick={() => setCompleto((c) => !c)} className="ml-1 inline-flex items-center gap-1 rounded border border-gray-300 bg-white px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50">
            {completo ? <><Minimize2 className="h-3.5 w-3.5" /> Ver só o trecho</> : <><Maximize2 className="h-3.5 w-3.5" /> Ver fluxo completo</>}
          </button>
        </div>
      </div>

      {/* Mapa */}
      {completo ? (
        <div ref={rolagem} className="overflow-auto" style={{ maxHeight: '60vh' }}>
          <div className="flex" style={{ width: diagrama.largura * zoom + ROTULO_PISCINA + ROTULO_RAIA }}>
            {rotulosHtml}
            <svg width={diagrama.largura * zoom} height={diagrama.altura * zoom} viewBox={`0 0 ${diagrama.largura} ${diagrama.altura}`} role="img" aria-label="Fluxo de compras completo em piscinas e raias" style={{ fontFamily: 'inherit' }}>
              {fundoEmRaias(0)}
              {conteudo}
            </svg>
          </div>
        </div>
      ) : (
        <svg viewBox={`0 0 ${larguraTotal} ${diagrama.altura + 34}`} width="100%" role="img" aria-label="Trecho do fluxo de compras em piscinas e raias" style={{ fontFamily: 'inherit', display: 'block', maxHeight: 460 }}>
          <g transform="translate(0,8)">
            {diagrama.piscinas.map((p) => {
              const tam = Math.max(6, Math.min(9.5, (p.h - 10) / (p.nome.length * 0.6)));
              return (
                <g key={p.nome}>
                  <rect x={0} y={p.y} width={ROTULO_PISCINA} height={p.h} fill="#f3f4f6" stroke="#d1d5db" />
                  <text transform={`translate(${ROTULO_PISCINA / 2 + 3},${p.y + p.h / 2}) rotate(-90)`} textAnchor="middle" fontSize={tam} fontWeight={700} fill="#4b5563" style={{ textTransform: 'uppercase' }}>{p.nome}</text>
                </g>
              );
            })}
            {diagrama.raias.map((r) => (
              <g key={r.nome}>
                <rect x={ROTULO_PISCINA} y={r.y} width={ROTULO_RAIA} height={r.h} fill="#f9fafb" stroke="#e5e7eb" />
                <foreignObject x={ROTULO_PISCINA + 4} y={r.y} width={ROTULO_RAIA - 8} height={r.h}>
                  <div style={{ height: '100%', display: 'flex', alignItems: 'center', fontSize: 11, fontWeight: 600, color: '#374151', lineHeight: '13px' }}>{r.nome}</div>
                </foreignObject>
              </g>
            ))}
            <g transform={`translate(${ROTULO_PISCINA + ROTULO_RAIA},0)`}>
              {fundoEmRaias(0)}
              {conteudo}
            </g>
          </g>
        </svg>
      )}
      <p className="border-t border-gray-100 px-3 py-1.5 text-xs text-gray-500">
        {completo ? 'Fluxo completo. ' : 'Mostrando o trecho ao redor da etapa atual. '}Clique numa etapa para ver quem age{podeEditar ? ' e movê-la' : ''}.
      </p>
    </section>
  );
}
