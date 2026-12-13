import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileSignature,
  FilterX,
  Hourglass,
  Receipt,
  Search,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { LucideIcon } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatarMoeda, LIMITE_CONTRATOS_FISCAL, TIPO_OCORRENCIA_LABELS } from '../../lib/contratos';
import {
  execucaoPorFonte,
  LIMITE_SALDO_BAIXO,
  linhaCasaBusca,
  linhasContratosEmExecucao,
  maioresContratos,
  ORDEM_PENDENCIAS,
  pagamentosPorMes,
  PENDENCIAS_META,
  resumoContratos,
  resumoFiscalizacao,
  saldoPorContrato,
  vencidosSemEncerramento,
  vencimentosPorMes,
  type LinhaContratoExecucao,
  type PendenciaContrato,
} from '../../lib/painelContratos';

const TOOLTIP_STYLE = { borderRadius: '0.5rem', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' };
const COR_EXECUTADO = '#dc2626';
const COR_SALDO = '#9ca3af';
const COR_PAGO = '#059669';
const COR_TRAMITACAO = '#d97706';
const TAMANHO_PAGINA = 10;

const encurtar = (t: string, max = 22) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);
const dataBR = (texto: string) => {
  const data = new Date(texto);
  return Number.isNaN(data.getTime()) ? texto : data.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
};
/** Valor curto pros eixos dos gráficos (R$ 1,2 mi / R$ 350 mil). */
function moedaCurta(valor: number): string {
  const abs = Math.abs(valor);
  if (abs >= 1_000_000) return `R$ ${(valor / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (abs >= 1_000) return `R$ ${(valor / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`;
  return `R$ ${valor.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`;
}

// ------------------------------------------------------------------ KPIs

interface Cartao {
  chave: string;
  rotulo: string;
  valor: string;
  dica?: string;
  icone: LucideIcon;
  borda: string;
  corIcone: string;
}

function Indicadores({ cartoes }: { cartoes: Cartao[] }) {
  return (
    <section aria-label="Indicadores principais" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
      {cartoes.map((c) => (
        <div key={c.chave} className={`bg-white px-3 py-2 rounded-lg border border-gray-200 border-l-[3px] ${c.borda} shadow-sm`}>
          <div className="flex items-start justify-between gap-2">
            <p className="text-[10px] font-medium text-gray-500 uppercase tracking-wide leading-tight">{c.rotulo}</p>
            <c.icone className={`h-4 w-4 flex-shrink-0 ${c.corIcone}`} aria-hidden />
          </div>
          <p className="text-base sm:text-lg font-bold leading-tight tabular-nums text-gray-900 whitespace-nowrap">{c.valor}</p>
          {c.dica && <p className="text-[10px] leading-tight text-gray-500">{c.dica}</p>}
        </div>
      ))}
    </section>
  );
}

// ------------------------------------------------------- pontos de atenção

function PontosDeAtencao({
  porPendencia,
  vencidos,
  filtro,
  aoFiltrar,
}: {
  porPendencia: Record<PendenciaContrato, number>;
  vencidos: number;
  filtro: PendenciaContrato | null;
  aoFiltrar: (p: PendenciaContrato | null) => void;
}) {
  return (
    <section aria-label="Pontos de atenção" className="bg-white rounded-lg border border-gray-200 shadow-sm p-4">
      <div className="flex items-center gap-2 mb-3">
        <AlertTriangle className="h-4 w-4 text-amber-500" aria-hidden />
        <h3 className="text-sm font-semibold text-gray-900">Pontos de atenção</h3>
        <span className="text-xs text-gray-500">clique para filtrar a lista de contratos</span>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2">
        {ORDEM_PENDENCIAS.map((p) => {
          const ativo = filtro === p;
          return (
            <button
              key={p}
              type="button"
              aria-pressed={ativo}
              onClick={() => aoFiltrar(ativo ? null : p)}
              className={`rounded-md border px-3 py-2 text-left transition-shadow hover:shadow-md ${PENDENCIAS_META[p].classe} ${ativo ? 'ring-2 ring-red-600' : ''}`}
            >
              <p className="text-lg font-bold leading-tight tabular-nums">{porPendencia[p]}</p>
              <p className="text-[11px] leading-tight">{PENDENCIAS_META[p].rotulo}</p>
            </button>
          );
        })}
        <Link
          to="/sistema/gestao-contratos"
          className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-left text-red-800 transition-shadow hover:shadow-md"
          title="Contratos com vigência vencida que ainda não foram marcados como concluídos na Gestão de Contratos"
        >
          <p className="text-lg font-bold leading-tight tabular-nums">{vencidos}</p>
          <p className="text-[11px] leading-tight">Vencidos sem encerramento</p>
        </Link>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ tabela

function BarraExecucao({ percentual }: { percentual: number }) {
  const cor = percentual >= 80 ? 'bg-red-500' : percentual >= 50 ? 'bg-amber-500' : 'bg-emerald-500';
  return (
    <div className="flex items-center gap-2 justify-end">
      <div className="h-1.5 w-16 rounded-full bg-gray-200 overflow-hidden" aria-hidden>
        <div className={`h-full ${cor}`} style={{ width: `${Math.min(100, percentual)}%` }} />
      </div>
      <span className="tabular-nums text-gray-700 w-11 text-right">{percentual.toFixed(0)}%</span>
    </div>
  );
}

function SeloDias({ dias }: { dias: number }) {
  const classe =
    dias <= 30 ? 'bg-red-50 text-red-700 border-red-200' : dias <= 90 ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200';
  return <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium border whitespace-nowrap ${classe}`}>{dias} dias</span>;
}

function TabelaContratos({
  linhas,
  total,
  filtro,
  aoLimpar,
}: {
  linhas: LinhaContratoExecucao[];
  total: number;
  filtro: PendenciaContrato | null;
  aoLimpar: () => void;
}) {
  const [busca, setBusca] = useState('');
  const [pagina, setPagina] = useState(0);
  const filtradas = useMemo(() => linhas.filter((l) => linhaCasaBusca(l, busca)), [linhas, busca]);
  const totalPaginas = Math.max(1, Math.ceil(filtradas.length / TAMANHO_PAGINA));
  const paginaAtual = Math.min(pagina, totalPaginas - 1);
  const visiveis = filtradas.slice(paginaAtual * TAMANHO_PAGINA, (paginaAtual + 1) * TAMANHO_PAGINA);

  return (
    <section className="bg-white rounded-lg border border-gray-200 shadow-sm p-4 space-y-3" aria-label="Contratos em execução">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">Contratos em execução</h3>
          <p className="text-xs text-gray-500">Do vencimento mais próximo para o mais distante.</p>
        </div>
        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
          <input
            type="search"
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setPagina(0);
            }}
            aria-label="Buscar contratos em execução"
            placeholder="Contrato, empresa, objeto ou fiscal"
            className="block w-full rounded-md border border-gray-300 bg-white py-1.5 pl-8 pr-3 text-sm focus:border-red-500 focus:ring-red-500"
          />
        </div>
      </div>

      {filtro && (
        <div className="flex items-center justify-between rounded-md bg-gray-50 px-3 py-2 text-sm text-gray-600">
          <span>
            Filtro: <strong className="font-medium text-gray-900">{PENDENCIAS_META[filtro].rotulo}</strong> — {linhas.length} de {total} contratos.
          </span>
          <button type="button" onClick={aoLimpar} className="inline-flex items-center gap-1.5 text-red-700 hover:underline">
            <FilterX className="h-4 w-4" /> Limpar filtro
          </button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-200 text-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">Contrato</th>
              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">Objeto</th>
              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">Fiscal titular</th>
              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">Fim da vigência</th>
              <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase">Valor global</th>
              <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase">Executado</th>
              <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase">Saldo</th>
              <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase">A pagar</th>
              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">Atenção</th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {visiveis.map((l) => (
              <tr key={l.id} className="align-top">
                <td className="px-3 py-2">
                  <p className="font-medium text-gray-900 whitespace-nowrap">{l.numero}</p>
                  <p className="text-xs text-gray-500" title={l.empresa}>{encurtar(l.empresa ?? '', 28)}</p>
                </td>
                <td className="px-3 py-2 text-gray-700" title={l.objeto}>{encurtar(l.objeto ?? '', 40)}</td>
                <td className="px-3 py-2 text-gray-700">{l.fiscalTitular || <span className="text-red-700">Não informado</span>}</td>
                <td className="px-3 py-2">
                  <p className="text-gray-700 whitespace-nowrap">{dataBR(l.fimVigencia)}</p>
                  <SeloDias dias={l.diasRestantes} />
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-gray-900 whitespace-nowrap">{formatarMoeda(l.valorGlobal)}</td>
                <td className="px-3 py-2 text-right">
                  <BarraExecucao percentual={l.percentualExecutado} />
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-gray-900 whitespace-nowrap">{formatarMoeda(l.saldoFinanceiro)}</td>
                <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                  {l.aPagar > 0 ? <span className="text-amber-700">{formatarMoeda(l.aPagar)}</span> : <span className="text-gray-400">—</span>}
                </td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-1">
                    {l.pendencias.map((p) => (
                      <span key={p} className={`inline-flex px-1.5 py-0.5 rounded border text-[11px] whitespace-nowrap ${PENDENCIAS_META[p].classe}`}>
                        {PENDENCIAS_META[p].curto}
                      </span>
                    ))}
                    {l.pendencias.length === 0 && <span className="text-xs text-emerald-700">Em dia</span>}
                  </div>
                </td>
              </tr>
            ))}
            {visiveis.length === 0 && (
              <tr>
                <td colSpan={9} className="px-3 py-8 text-center text-sm text-gray-500">Nenhum contrato encontrado.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
        <p className="text-xs text-gray-500">{filtradas.length} contrato(s) • página {paginaAtual + 1} de {totalPaginas}</p>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setPagina((p) => Math.max(0, p - 1))} disabled={paginaAtual === 0} className="inline-flex items-center rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            <ChevronLeft className="h-4 w-4" /> Anterior
          </button>
          <button type="button" onClick={() => setPagina((p) => Math.min(totalPaginas - 1, p + 1))} disabled={paginaAtual >= totalPaginas - 1} className="inline-flex items-center rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            Próxima <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- gráficos

function Legenda({ itens }: { itens: { cor: string; rotulo: string }[] }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
      {itens.map((i) => (
        <li key={i.rotulo} className="flex items-center gap-1.5 text-xs text-gray-500">
          <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ backgroundColor: i.cor }} aria-hidden />
          {i.rotulo}
        </li>
      ))}
    </ul>
  );
}

function CartaoGrafico({ titulo, subtitulo, children }: { titulo: string; subtitulo: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-lg border border-gray-200 shadow-sm p-4">
      <h3 className="text-sm font-semibold text-gray-900">{titulo}</h3>
      <p className="text-xs text-gray-500 mb-3">{subtitulo}</p>
      {children}
    </div>
  );
}

function Graficos({ linhas }: { linhas: LinhaContratoExecucao[] }) {
  const { pagamentos } = useApp();
  const maiores = useMemo(() => maioresContratos(linhas, 8), [linhas]);
  const porMes = useMemo(() => pagamentosPorMes(linhas, pagamentos), [linhas, pagamentos]);
  const vencimentos = useMemo(() => vencimentosPorMes(linhas), [linhas]);
  const porFonte = useMemo(() => execucaoPorFonte(linhas), [linhas]);
  const legendaExecucao = [
    { cor: COR_EXECUTADO, rotulo: 'Executado' },
    { cor: COR_SALDO, rotulo: 'Saldo' },
  ];
  const moeda = (v: unknown) => formatarMoeda(Number(v));

  return (
    <section aria-label="Gráficos" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <CartaoGrafico titulo="Execução dos maiores contratos" subtitulo="Executado x saldo financeiro dos 8 contratos de maior valor">
        <div className="h-[280px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={maiores} layout="vertical" margin={{ left: 0, right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} />
              <XAxis type="number" tickFormatter={(v: number) => moedaCurta(v)} fontSize={11} />
              <YAxis type="category" dataKey="nome" width={150} tick={{ fontSize: 11 }} tickFormatter={(v: string) => encurtar(v, 24)} />
              <Tooltip formatter={moeda} contentStyle={TOOLTIP_STYLE} cursor={{ fill: '#f9fafb' }} />
              <Bar dataKey="Executado" stackId="v" fill={COR_EXECUTADO} />
              <Bar dataKey="Saldo" stackId="v" fill={COR_SALDO} radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <Legenda itens={legendaExecucao} />
      </CartaoGrafico>

      <CartaoGrafico titulo="Faturas por mês" subtitulo="Faturas dos contratos em execução nos últimos 12 meses (mês de competência)">
        <div className="h-[280px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={porMes}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="rotulo" fontSize={11} />
              <YAxis tickFormatter={(v: number) => moedaCurta(v)} fontSize={11} width={80} />
              <Tooltip formatter={moeda} contentStyle={TOOLTIP_STYLE} cursor={{ fill: '#f9fafb' }} />
              <Bar dataKey="Pago" stackId="v" fill={COR_PAGO} />
              <Bar dataKey="Em tramitação" stackId="v" fill={COR_TRAMITACAO} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <Legenda itens={[{ cor: COR_PAGO, rotulo: 'Pago' }, { cor: COR_TRAMITACAO, rotulo: 'Em tramitação' }]} />
      </CartaoGrafico>

      <CartaoGrafico titulo="Vencimentos nos próximos 12 meses" subtitulo="Quantos contratos em execução vencem em cada mês (prorrogar ou licitar de novo)">
        <div className="h-[260px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={vencimentos}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="rotulo" fontSize={11} />
              <YAxis allowDecimals={false} fontSize={11} width={30} />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                cursor={{ fill: '#f9fafb' }}
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const d = payload[0].payload as ReturnType<typeof vencimentosPorMes>[number];
                  return (
                    <div className="rounded-lg border border-gray-200 bg-white p-2.5 text-xs shadow-md">
                      <p className="font-medium text-gray-900">{d.rotulo}</p>
                      <p className="text-gray-600">{d.Contratos} contrato(s) • {formatarMoeda(d.Valor)}</p>
                    </div>
                  );
                }}
              />
              <Bar dataKey="Contratos" fill="#d97706" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CartaoGrafico>

      <CartaoGrafico titulo="Execução por fonte de recurso" subtitulo="Executado x saldo financeiro dos contratos em execução">
        <div className="h-[260px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={porFonte} layout="vertical" margin={{ left: 0, right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} />
              <XAxis type="number" tickFormatter={(v: number) => moedaCurta(v)} fontSize={11} />
              <YAxis type="category" dataKey="fonte" width={110} tick={{ fontSize: 11 }} tickFormatter={(v: string) => encurtar(v, 16)} />
              <Tooltip formatter={moeda} contentStyle={TOOLTIP_STYLE} cursor={{ fill: '#f9fafb' }} />
              <Bar dataKey="Executado" stackId="v" fill={COR_EXECUTADO} />
              <Bar dataKey="Saldo" stackId="v" fill={COR_SALDO} radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <Legenda itens={legendaExecucao} />
      </CartaoGrafico>
    </section>
  );
}

// -------------------------------------------- fiscalização e saldo dos contratos

function Numero({ rotulo, valor, destaque }: { rotulo: string; valor: string; destaque?: boolean }) {
  return (
    <div className="rounded-md bg-gray-50 px-3 py-2">
      <p className={`text-lg font-bold leading-tight tabular-nums ${destaque ? 'text-amber-700' : 'text-gray-900'}`}>{valor}</p>
      <p className="text-[11px] leading-tight text-gray-500">{rotulo}</p>
    </div>
  );
}

function Fiscalizacao({ linhas }: { linhas: LinhaContratoExecucao[] }) {
  const { execucoes, ocorrencias } = useApp();
  const r = useMemo(() => resumoFiscalizacao(linhas, execucoes, ocorrencias), [linhas, execucoes, ocorrencias]);
  return (
    <section aria-label="Fiscalização" className="bg-white rounded-lg border border-gray-200 shadow-sm p-4 space-y-3">
      <div className="flex items-center gap-2">
        <ClipboardList className="h-4 w-4 text-blue-600" aria-hidden />
        <h3 className="text-sm font-semibold text-gray-900">Fiscalização</h3>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Numero rotulo={`NFs lançadas nos últimos 30 dias (${formatarMoeda(r.valorNfs30d)})`} valor={String(r.nfsLancadas30d)} />
        <Numero rotulo="Ocorrências nos últimos 30 dias" valor={String(r.ocorrencias30d)} destaque={r.ocorrencias30d > 0} />
        <Numero rotulo="Solicitações de aditivo (90 dias)" valor={String(r.solicitacoesAditivo90d)} destaque={r.solicitacoesAditivo90d > 0} />
        <Numero rotulo="Fiscais titulares com contrato em execução" valor={String(r.fiscais)} />
      </div>
      {r.fiscaisAcimaDoLimite.length > 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <p className="font-medium">Fiscais com mais de {LIMITE_CONTRATOS_FISCAL} contratos em execução:</p>
          <p>{r.fiscaisAcimaDoLimite.map((f) => `${f.nome} (${f.contratos})`).join(', ')}</p>
        </div>
      )}
      <div>
        <p className="text-xs font-medium text-gray-500 mb-1.5">Últimas ocorrências</p>
        {r.ultimasOcorrencias.length === 0 ? (
          <p className="text-sm text-gray-500">Nenhuma ocorrência registrada nos contratos em execução.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {r.ultimasOcorrencias.map((o) => (
              <li key={o.id} className="py-1.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-gray-900 truncate">{o.contrato}</span>
                  <span className="text-xs text-gray-500 whitespace-nowrap">{dataBR(o.data)}</span>
                </div>
                <p className="text-xs text-gray-600">
                  <span className="text-gray-500">{TIPO_OCORRENCIA_LABELS[o.tipo] ?? o.tipo}:</span> {encurtar(o.descricao ?? '', 110)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function SaldoDosContratos({ linhas }: { linhas: LinhaContratoExecucao[] }) {
  const itens = useMemo(() => saldoPorContrato(linhas), [linhas]);
  const total = itens.reduce((acc, i) => acc + i.saldo, 0);
  const baixos = itens.filter((i) => i.valorGlobal > 0 && i.percentualSaldo <= LIMITE_SALDO_BAIXO).length;
  return (
    <section aria-label="Saldo dos contratos" className="bg-white rounded-lg border border-gray-200 shadow-sm p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Banknote className="h-4 w-4 text-emerald-600" aria-hidden />
        <h3 className="text-sm font-semibold text-gray-900">Saldo dos contratos</h3>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Numero rotulo="Saldo somado dos contratos em execução" valor={formatarMoeda(total)} />
        <Numero rotulo={`Contratos com até ${LIMITE_SALDO_BAIXO}% de saldo`} valor={String(baixos)} destaque={baixos > 0} />
      </div>
      <div>
        <p className="text-xs font-medium text-gray-500 mb-1.5">Saldo por contrato, do menor percentual para o maior</p>
        <ul className="divide-y divide-gray-100 max-h-80 overflow-y-auto pr-1">
          {itens.map((i) => {
            const baixo = i.valorGlobal > 0 && i.percentualSaldo <= LIMITE_SALDO_BAIXO;
            return (
              <li key={i.id} className="py-1.5 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900 truncate">{i.numero}{i.empresa ? ` — ${i.empresa}` : ''}</p>
                    <p className="text-xs text-gray-500 truncate" title={i.objeto}>{i.objeto}</p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className={`tabular-nums font-medium ${baixo ? 'text-amber-700' : 'text-gray-900'}`}>{formatarMoeda(i.saldo)}</p>
                    <p className="text-xs text-gray-500 tabular-nums">
                      {i.valorGlobal > 0 ? `${i.percentualSaldo.toFixed(0)}% de ${formatarMoeda(i.valorGlobal)}` : 'sem valor global'}
                    </p>
                  </div>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-gray-100 overflow-hidden" aria-hidden>
                  <div className={`h-full rounded-full ${baixo ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${i.percentualSaldo}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ página

/**
 * Dashboard executivo dos contratos em execução: junta Gestão de Contratos
 * (vigência, valores, saldo), Fiscal do Contrato (NFs, ocorrências, fiscais),
 * Contratos e ARP's (sancionatórios) e Financeiro (pago, a pagar,
 * empenhos). Usa só o que o sistema já carregou — não abre nenhuma leitura
 * nova no Firestore.
 */
export default function PainelContratos() {
  const { contratos, execucoes, ocorrencias, pagamentos, empenhos, sancionatorios } = useApp();
  const [filtro, setFiltro] = useState<PendenciaContrato | null>(null);

  const linhas = useMemo(
    () => linhasContratosEmExecucao({ contratos, execucoes, ocorrencias, pagamentos, empenhos, sancionatorios }),
    [contratos, execucoes, ocorrencias, pagamentos, empenhos, sancionatorios],
  );
  const resumo = useMemo(() => resumoContratos(linhas, pagamentos), [linhas, pagamentos]);
  const vencidos = useMemo(() => vencidosSemEncerramento(contratos).length, [contratos]);
  const linhasFiltradas = useMemo(() => (filtro ? linhas.filter((l) => l.pendencias.includes(filtro)) : linhas), [linhas, filtro]);
  const ano = new Date().getFullYear();

  const cartoes: Cartao[] = [
    { chave: 'qtd', rotulo: 'Contratos em execução', valor: String(resumo.quantidade), dica: `${resumo.empresas} empresa(s)`, icone: FileSignature, borda: 'border-l-blue-500', corIcone: 'text-blue-500' },
    { chave: 'global', rotulo: 'Valor global', valor: formatarMoeda(resumo.valorGlobal), dica: 'soma dos contratos em execução', icone: Wallet, borda: 'border-l-slate-500', corIcone: 'text-slate-500' },
    { chave: 'executado', rotulo: 'Executado', valor: formatarMoeda(resumo.executado), dica: `${resumo.percentualExecutado.toFixed(1)}% do valor global`, icone: Receipt, borda: 'border-l-red-600', corIcone: 'text-red-600' },
    { chave: 'saldo', rotulo: 'Saldo disponível', valor: formatarMoeda(resumo.saldo), dica: 'saldo financeiro dos contratos', icone: Banknote, borda: 'border-l-emerald-500', corIcone: 'text-emerald-500' },
    { chave: 'pago', rotulo: `Pago em ${ano}`, valor: formatarMoeda(resumo.pagoNoAno), dica: 'faturas pagas no Financeiro', icone: Banknote, borda: 'border-l-teal-500', corIcone: 'text-teal-500' },
    {
      chave: 'apagar',
      rotulo: 'NFs a pagar',
      valor: formatarMoeda(resumo.aPagar),
      dica: `${resumo.faturasEmTramitacao} fatura(s) em tramitação (${formatarMoeda(resumo.valorEmTramitacao)})`,
      icone: Hourglass,
      borda: 'border-l-amber-500',
      corIcone: 'text-amber-500',
    },
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-gray-900">Dashboard Executivo — Contratos em Execução</h2>
        <p className="text-sm text-gray-500">
          Gestão de Contratos, Fiscal do Contrato, Contratos e ARP&apos;s e Financeiro em uma só tela. Situação em {new Date().toLocaleDateString('pt-BR')}.
        </p>
      </div>

      {linhas.length === 0 ? (
        <div className="rounded-lg border border-gray-200 bg-white p-10 text-center text-sm text-gray-500">
          Nenhum contrato em execução no momento. Os contratos cadastrados na Gestão de Contratos, com vigência em dia e não concluídos, aparecem aqui.
        </div>
      ) : (
        <>
          <Indicadores cartoes={cartoes} />
          <PontosDeAtencao porPendencia={resumo.porPendencia} vencidos={vencidos} filtro={filtro} aoFiltrar={setFiltro} />
          <TabelaContratos key={filtro ?? 'todos'} linhas={linhasFiltradas} total={linhas.length} filtro={filtro} aoLimpar={() => setFiltro(null)} />
          <Graficos linhas={linhas} />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Fiscalizacao linhas={linhas} />
            <SaldoDosContratos linhas={linhas} />
          </div>
        </>
      )}
    </div>
  );
}
