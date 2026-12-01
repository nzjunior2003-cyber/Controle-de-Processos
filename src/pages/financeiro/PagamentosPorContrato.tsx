import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { criarBuscaVinculada } from '../../lib/buscaVinculada';
import { formatarMoeda } from '../../lib/contratos';
import { competenciaDoPagamento } from '../../lib/financeiro';
import { STATUS_PAGAMENTO_LABELS, type StatusPagamento } from '../../types';
import {
  FILTROS_PAGAMENTO_VAZIOS,
  passaFiltrosPagamento,
  resumoDoContrato,
  type FiltrosPagamento,
} from '../../lib/tabelaPagamentos';
import TabelaContrato, { CabecalhoContrato } from './TabelaContrato';

const CLASSE_CAMPO =
  'block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white';

type Modo = 'um' | 'todos';

const Rotulo = ({ children, para }: { children: React.ReactNode; para: string }) => (
  <label htmlFor={para} className="block text-[11px] font-semibold uppercase text-gray-500 mb-1">{children}</label>
);

/**
 * Aba "Pagamentos" do Financeiro: duas visões da mesma tabela mês a mês —
 * "Um contrato" (ficha + tabela) e "Todos os contratos" (agrupados por contrato).
 * O que antes eram colunas (setor, etapa, situação, autenticação...) agora são filtros.
 */
export default function PagamentosPorContrato() {
  const { contratos, pagamentos, empenhos, processos, procedimentos } = useApp();
  const buscaVinculada = useMemo(() => criarBuscaVinculada({ processos, contratos, procedimentos }), [processos, contratos, procedimentos]);
  const [modo, setModo] = useState<Modo>('um');
  const [filtros, setFiltros] = useState<FiltrosPagamento>(FILTROS_PAGAMENTO_VAZIOS);
  const [exercicio, setExercicio] = useState(new Date().getFullYear());
  const [abertos, setAbertos] = useState<Set<string>>(new Set());

  const contratoPorId = useMemo(() => new Map(contratos.map((c) => [c.id, c])), [contratos]);
  const empenhoPorId = useMemo(() => new Map(empenhos.map((e) => [e.id, e])), [empenhos]);
  const contratosOrdenados = useMemo(() => [...contratos].sort((a, b) => a.numero.localeCompare(b.numero, 'pt-BR', { numeric: true })), [contratos]);

  const anos = useMemo(() => {
    const s = new Set<number>([new Date().getFullYear(), exercicio]);
    pagamentos.forEach((p) => { const a = Number(competenciaDoPagamento(p).slice(0, 4)); if (a) s.add(a); });
    empenhos.forEach((e) => s.add(e.exercicio));
    return Array.from(s).sort((a, b) => b - a);
  }, [pagamentos, empenhos, exercicio]);

  const setores = useMemo(() => Array.from(new Set(pagamentos.map((p) => p.setorAtual).filter((v): v is string => !!v))).sort(), [pagamentos]);
  const etapas = useMemo(() => Array.from(new Set(pagamentos.map((p) => p.etapa).filter((v): v is string => !!v))).sort(), [pagamentos]);

  // Faturas do ano que passam nos filtros, por contrato.
  const porContrato = useMemo(() => {
    const mapa = new Map<string, typeof pagamentos>();
    pagamentos
      .filter((p) => competenciaDoPagamento(p).startsWith(String(exercicio)))
      .filter((p) => passaFiltrosPagamento(p, filtros, {
        contrato: contratoPorId.get(p.contratoId),
        empenhoPorId,
        textoVinculado: filtros.busca && contratoPorId.get(p.contratoId) ? buscaVinculada.textoDoContrato(contratoPorId.get(p.contratoId)!) : undefined,
      }))
      .forEach((p) => mapa.set(p.contratoId, [...(mapa.get(p.contratoId) ?? []), p]));
    return mapa;
  }, [pagamentos, exercicio, filtros, contratoPorId, empenhoPorId, buscaVinculada]);

  // Visão "Um contrato": o escolhido, ou o primeiro que tem pagamentos no ano.
  const contratoEscolhido = filtros.contratoId || contratosOrdenados.find((c) => (porContrato.get(c.id)?.length ?? 0) > 0)?.id || '';
  const contrato = contratoPorId.get(contratoEscolhido);

  const contratosComFaturas = contratosOrdenados.filter((c) => (porContrato.get(c.id)?.length ?? 0) > 0);
  const totalFaturas = Array.from(porContrato.values()).reduce((a, l) => a + l.length, 0);

  const mudar = <K extends keyof FiltrosPagamento>(chave: K, valor: FiltrosPagamento[K]) => setFiltros((f) => ({ ...f, [chave]: valor }));
  const temFiltro = Boolean(filtros.situacao || filtros.autenticacao || filtros.setor || filtros.etapa || filtros.busca);
  const alternarAberto = (id: string) => setAbertos((a) => { const n = new Set(a); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Visão" className="inline-flex rounded-lg border border-gray-300 overflow-hidden bg-white">
          {([['um', 'Um contrato'], ['todos', 'Todos os contratos']] as [Modo, string][]).map(([id, nome]) => (
            <button
              key={id}
              type="button"
              aria-pressed={modo === id}
              onClick={() => setModo(id)}
              className={`px-4 py-2 text-sm font-semibold ${modo === id ? 'bg-red-700 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
            >
              {nome}
            </button>
          ))}
        </div>
        <p className="text-sm text-gray-500">{totalFaturas} fatura(s) em {exercicio}{temFiltro ? ' com os filtros aplicados' : ''}</p>
      </div>

      <div className="bg-white p-4 shadow-sm rounded-lg border border-gray-200 grid grid-cols-2 md:grid-cols-6 gap-3">
        {modo === 'um' && (
          <div className="col-span-2 md:col-span-3">
            <Rotulo para="f-contrato">Contrato / Fornecedor</Rotulo>
            <select id="f-contrato" value={contratoEscolhido} onChange={(e) => mudar('contratoId', e.target.value)} className={CLASSE_CAMPO}>
              <option value="">Selecione o contrato...</option>
              {contratosOrdenados.map((c) => <option key={c.id} value={c.id}>{c.numero} — {c.empresa}</option>)}
            </select>
          </div>
        )}
        <div>
          <Rotulo para="f-ano">Ano</Rotulo>
          <select id="f-ano" value={exercicio} onChange={(e) => setExercicio(Number(e.target.value))} className={CLASSE_CAMPO}>
            {anos.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
        <div>
          <Rotulo para="f-situacao">Situação</Rotulo>
          <select id="f-situacao" value={filtros.situacao} onChange={(e) => mudar('situacao', e.target.value as '' | StatusPagamento)} className={CLASSE_CAMPO}>
            <option value="">Todas</option>
            {(Object.keys(STATUS_PAGAMENTO_LABELS) as StatusPagamento[]).map((s) => <option key={s} value={s}>{STATUS_PAGAMENTO_LABELS[s]}</option>)}
          </select>
        </div>
        <div>
          <Rotulo para="f-autenticacao">Autenticação</Rotulo>
          <select id="f-autenticacao" value={filtros.autenticacao} onChange={(e) => mudar('autenticacao', e.target.value as '' | 'sim' | 'nao')} className={CLASSE_CAMPO}>
            <option value="">Todas</option><option value="sim">Sim</option><option value="nao">Não</option>
          </select>
        </div>
        <div>
          <Rotulo para="f-setor">Setor atual</Rotulo>
          <select id="f-setor" value={filtros.setor} onChange={(e) => mudar('setor', e.target.value)} className={CLASSE_CAMPO}>
            <option value="">Todos</option>{setores.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <Rotulo para="f-etapa">Etapa</Rotulo>
          <select id="f-etapa" value={filtros.etapa} onChange={(e) => mudar('etapa', e.target.value)} className={CLASSE_CAMPO}>
            <option value="">Todas</option>{etapas.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className={modo === 'um' ? 'col-span-2 md:col-span-3' : 'col-span-2 md:col-span-6'}>
          <Rotulo para="f-busca">Buscar</Rotulo>
          <input id="f-busca" value={filtros.busca} onChange={(e) => mudar('busca', e.target.value)} placeholder="PAE, NF, NE, OB, contrato, fornecedor, objeto..." className={CLASSE_CAMPO} />
        </div>
        {temFiltro && (
          <div className="col-span-2 md:col-span-6">
            <button type="button" onClick={() => setFiltros((f) => ({ ...FILTROS_PAGAMENTO_VAZIOS, contratoId: f.contratoId }))} className="text-sm font-medium text-red-700 hover:underline">Limpar filtros</button>
          </div>
        )}
      </div>

      {modo === 'um' ? (
        !contrato ? (
          <div className="bg-white rounded-lg border border-gray-200 p-10 text-center text-sm text-gray-500">Escolha um contrato para ver os pagamentos.</div>
        ) : (
          <div className="space-y-3">
            <CabecalhoContrato contrato={contrato} exercicio={exercicio} pagamentosDoContrato={porContrato.get(contrato.id) ?? []} />
            <TabelaContrato contrato={contrato} exercicio={exercicio} pagamentos={porContrato.get(contrato.id) ?? []} mostrarMesesVazios={!temFiltro} mostrarPrds />
          </div>
        )
      ) : (
        <div className="space-y-2">
          {contratosComFaturas.length === 0 && <div className="bg-white rounded-lg border border-gray-200 p-10 text-center text-sm text-gray-500">Nenhum pagamento encontrado.</div>}
          {contratosComFaturas.map((c) => {
            const lista = porContrato.get(c.id) ?? [];
            const resumo = resumoDoContrato(c, exercicio, pagamentos, empenhos);
            const aberto = abertos.has(c.id);
            return (
              <div key={c.id} className="bg-white border border-gray-200 rounded-lg overflow-hidden">
                <button type="button" aria-expanded={aberto} onClick={() => alternarAberto(c.id)} className="w-full flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-left hover:bg-gray-50">
                  <span className="flex items-center gap-2 min-w-0">
                    {aberto ? <ChevronDown className="h-4 w-4 text-gray-400 shrink-0" /> : <ChevronRight className="h-4 w-4 text-gray-400 shrink-0" />}
                    <span className="font-bold text-gray-900">Contrato {c.numero}</span>
                    <span className="text-sm text-gray-500 truncate">{c.empresa} · {c.objeto}</span>
                  </span>
                  <span className="flex gap-5 text-xs text-gray-500">
                    <span>Faturas <b className="block text-sm text-gray-900">{lista.length}</b></span>
                    <span>Valores pagos <b className="block text-sm text-emerald-700">{formatarMoeda(resumo.valoresPagos)}</b></span>
                    <span>Saldo <b className="block text-sm text-gray-900">{formatarMoeda(resumo.saldo)}</b></span>
                  </span>
                </button>
                {aberto && (
                  <div className="p-3 border-t border-gray-200 bg-gray-50">
                    <TabelaContrato contrato={c} exercicio={exercicio} pagamentos={lista} mostrarMesesVazios={false} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
