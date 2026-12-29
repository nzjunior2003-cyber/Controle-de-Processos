import { Fragment, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { formatarMoeda } from '../../lib/contratos';
import { STATUS_PAGAMENTO_LABELS, type Contrato, type Empenho, type PagamentoContrato, type StatusPagamento } from '../../types';
import { montarTabelaDoContrato, resumoDoContrato, type GrupoFatura } from '../../lib/tabelaPagamentos';
import PainelPrds from '../../components/prds/PainelPrds';
import AndamentoRapidoModal from './AndamentoRapidoModal';
import DetalhePagamento from './DetalhePagamento';

const COR_SITUACAO: Record<StatusPagamento, string> = {
  em_tramitacao: 'bg-amber-50 text-amber-700',
  pago: 'bg-emerald-50 text-emerald-700',
  arquivado: 'bg-gray-100 text-gray-500',
};

function PilulaSituacao({ g }: { g: GrupoFatura }) {
  const texto = g.situacao === 'em_tramitacao' ? g.andamento : STATUS_PAGAMENTO_LABELS[g.situacao];
  return <span className={`inline-block rounded-xl px-2.5 py-0.5 text-xs font-semibold ${COR_SITUACAO[g.situacao]}`}>{texto}</span>;
}

const formatarData = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '');

/** Ficha do contrato: identificação, os quatro números e a classificação orçamentária. */
export function CabecalhoContrato({ contrato, exercicio, pagamentosDoContrato }: { contrato: Contrato; exercicio: number; pagamentosDoContrato: PagamentoContrato[] }) {
  const { pagamentos, empenhos, dotacoes } = useApp();
  const resumo = resumoDoContrato(contrato, exercicio, pagamentos, empenhos);
  const origem = empenhos.find((e) => e.contratoId === contrato.id && e.exercicio === exercicio && e.tipo === 'origem');
  const dotacao = dotacoes.find((d) => d.id === origem?.dotacaoId) ?? dotacoes.find((d) => pagamentosDoContrato.some((p) => p.dotacaoId === d.id));
  const item = (rotulo: string, valor?: string) => (
    <span>{rotulo} <b className="text-gray-700 font-semibold">{valor || '—'}</b></span>
  );
  const numero = (rotulo: string, valor: number, classe = '') => (
    <div className="text-right"><span className="block text-[10.5px] font-bold uppercase text-gray-500">{rotulo}</span><b className={`text-base ${classe}`}>{formatarMoeda(valor)}</b></div>
  );
  return (
    <div className="bg-white border border-gray-200 rounded-lg p-4" data-testid="ficha-contrato">
      <div className="flex flex-wrap justify-between gap-4">
        <div className="min-w-0">
          <p className="text-base font-bold text-gray-900">Contrato {contrato.numero} <span className="text-sm font-medium text-gray-500 ml-1">{contrato.empresa}{contrato.cnpj ? ` · CNPJ ${contrato.cnpj}` : ''}</span></p>
          <p className="text-sm text-gray-700 mt-0.5">{contrato.objeto}</p>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {numero('Valor do contrato', resumo.valorContrato)}
          {numero('Empenhado (PRD + reforços)', resumo.empenhado)}
          {numero('Valores pagos', resumo.valoresPagos, 'text-emerald-700')}
          {numero('Saldo', resumo.saldo)}
        </div>
      </div>
      <div className="mt-3 pt-3 border-t border-dashed border-gray-200 text-xs text-gray-500 flex flex-wrap gap-x-5 gap-y-1">
        {item('Vigência', contrato.inicioVigencia && contrato.fimVigencia ? `${formatarData(contrato.inicioVigencia)} a ${formatarData(contrato.fimVigencia)}` : undefined)}
        {item('Fiscal', contrato.fiscalTitular)}
        {item('Fonte', dotacao?.fonteCodigo ?? dotacao?.fonteRecurso ?? contrato.fonteRecurso)}
        {item('Plano interno', dotacao?.planoInterno)}
        {item('Natureza', dotacao?.naturezaDespesa)}
        {item('Detalhamento', dotacao?.detalhamento)}
        {item('Funcional', dotacao?.funcionalProgramatica)}
        {item('Projeto-atividade', dotacao?.projetoAtividade)}
      </div>
    </div>
  );
}

function ConfirmarConclusao({ onConfirmar, onCancelar, salvando, erro }: { onConfirmar: () => void; onCancelar: () => void; salvando: boolean; erro: string | null }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-500 bg-opacity-75" onClick={onCancelar} role="dialog" aria-modal="true">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-medium text-gray-900">Confirmar conclusão</h3>
        <p className="mt-2 text-sm text-gray-600">Deseja marcar este pagamento como <b>concluído</b>? O valor será descontado do saldo do contrato e o fiscal será avisado.</p>
        {erro && <p className="mt-3 text-sm text-red-600" role="alert">{erro}</p>}
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" onClick={onCancelar} className="bg-white py-2 px-4 border border-gray-300 rounded-md text-sm font-medium text-gray-700 hover:bg-gray-50">Cancelar</button>
          <button type="button" onClick={onConfirmar} disabled={salvando} className="py-2 px-4 rounded-md text-sm font-medium text-white bg-red-700 hover:bg-red-800 disabled:bg-gray-400">{salvando ? 'Concluindo...' : 'Sim, concluir'}</button>
        </div>
      </div>
    </div>
  );
}

interface Props {
  contrato: Contrato;
  exercicio: number;
  /** Faturas do contrato e do ano, já com os filtros aplicados. */
  pagamentos: PagamentoContrato[];
  mostrarMesesVazios: boolean;
  mostrarPrds?: boolean;
}

/**
 * Pagamentos de um contrato mês a mês (como a planilha da Diretoria de Finanças).
 * Clicar em qualquer ponto de uma fatura abre os detalhes. No celular cada
 * fatura vira um cartão.
 */
export default function TabelaContrato({ contrato, exercicio, pagamentos, mostrarMesesVazios, mostrarPrds }: Props) {
  const { empenhos, usuarioAtual, updatePagamento } = useApp();
  const podeEditar = usuarioAtual?.perfil === 'master' || usuarioAtual?.perfil === 'financeiro';
  const [aberta, setAberta] = useState<string | null>(null);
  const [concluir, setConcluir] = useState<PagamentoContrato | null>(null);
  const [andamento, setAndamento] = useState<PagamentoContrato | null>(null);
  const [concluindo, setConcluindo] = useState(false);
  const [erroConcluir, setErroConcluir] = useState<string | null>(null);

  const empenhosDoContrato = useMemo(() => empenhos.filter((e) => e.contratoId === contrato.id), [empenhos, contrato.id]);
  const empenhoPorId = useMemo(() => new Map(empenhos.map((e) => [e.id, e])), [empenhos]);
  const tabela = useMemo(() => montarTabelaDoContrato(exercicio, pagamentos, empenhosDoContrato, empenhoPorId), [exercicio, pagamentos, empenhosDoContrato, empenhoPorId]);

  const alternar = (id: string) => setAberta((atual) => (atual === id ? null : id));

  const confirmarConclusao = async () => {
    if (!concluir) return;
    setConcluindo(true);
    setErroConcluir(null);
    try {
      await updatePagamento(concluir.id, { status: 'pago' });
      setConcluir(null);
    } catch (e) {
      setErroConcluir(e instanceof Error ? e.message : 'Não foi possível concluir o pagamento.');
    } finally {
      setConcluindo(false);
    }
  };

  const caixaConcluido = (g: GrupoFatura) => (
    <input
      type="checkbox"
      aria-label={`Concluído — PAE ${g.pagamento.paeFatura ?? ''}`}
      checked={g.situacao === 'pago'}
      disabled={!podeEditar || g.situacao !== 'em_tramitacao'}
      onClick={(e) => e.stopPropagation()}
      onChange={() => { setErroConcluir(null); setConcluir(g.pagamento); }}
      className="h-4 w-4 accent-red-700"
    />
  );

  const celulaOrigem = (e: Empenho) => (
    <tr key={`origem-${e.id}`} className="bg-orange-50">
      <td className="pl-3 pr-1 py-2 text-sm break-words">{e.paeOrigem || '—'}</td>
      <td className="px-3 py-2 text-sm font-semibold">{e.prd ? `Novo empenho · PRD ${e.prd}` : 'Empenho original'}</td>
      <td className="px-3 py-2 text-sm text-right whitespace-nowrap">{formatarMoeda(e.valor)}</td>
      <td className="px-3 py-2 text-sm">{e.numero}</td>
      <td className="px-3 py-2 text-sm text-gray-400">N/A</td>
      <td className="px-3 py-2 text-sm"><span className="inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold bg-gray-100 text-gray-600">{e.estimativo ? 'estimativo' : 'original'}{e.prdValidade ? ` · até ${formatarData(e.prdValidade)}` : ''}</span></td>
      <td className="px-3 py-2 text-center text-gray-400">—</td>
      <td className="px-3 py-2 text-center text-gray-400">—</td>
      <td className="px-3 py-2 text-sm">{e.observacao || ''}</td>
    </tr>
  );

  const linhasDaFatura = (g: GrupoFatura) => {
    const p = g.pagamento;
    const n = g.nfs.length;
    const obPorNf = g.nfs.some((x) => x.ob.length > 0);
    const base = `cursor-pointer hover:bg-gray-50 ${g.situacao === 'arquivado' ? 'text-gray-400' : ''}`;
    return (
      <Fragment key={p.id}>
        {g.nfs.map((nf, i) => (
          <tr key={`${p.id}-${i}`} className={`${base} border-t ${i === 0 ? 'border-gray-200' : 'border-gray-100'}`} onClick={() => alternar(p.id)}>
            {i === 0 && <td rowSpan={n} className="pl-3 pr-1 py-2 text-sm align-top break-words">{p.paeFatura || '—'}</td>}
            <td className="px-3 py-2 text-sm break-words">{nf.rotulo}</td>
            {g.valorPorNf ? (
              <td className="px-3 py-2 text-sm text-right whitespace-nowrap">{nf.valor !== undefined ? formatarMoeda(nf.valor) : '—'}</td>
            ) : i === 0 ? (
              <td rowSpan={n} className="px-3 py-2 text-sm text-right whitespace-nowrap align-top">{formatarMoeda(g.valor)}</td>
            ) : null}
            {i === 0 && <td rowSpan={n} className="px-3 py-2 text-sm align-top break-words">{g.ne.join(' / ') || '—'}</td>}
            {obPorNf ? (
              <td className="px-3 py-2 text-sm break-words">{[...nf.ob, ...(i === 0 ? g.obComum : [])].join(' / ') || '—'}</td>
            ) : i === 0 ? (
              <td rowSpan={n} className="px-3 py-2 text-sm align-top break-words">{g.obComum.join(' / ') || '—'}</td>
            ) : null}
            {i === 0 && <td rowSpan={n} className="px-3 py-2 text-sm align-top"><PilulaSituacao g={g} /></td>}
            {i === 0 && <td rowSpan={n} className="px-3 py-2 text-sm text-center align-top">{p.autenticado ? <b className="text-emerald-700">Sim</b> : <span className="text-gray-400">Não</span>}</td>}
            {i === 0 && <td rowSpan={n} className="px-3 py-2 text-center align-top">{caixaConcluido(g)}</td>}
            {i === 0 && <td rowSpan={n} className="px-3 py-2 text-sm align-top break-words" title={p.observacao}><span className="line-clamp-3">{p.observacao || ''}</span></td>}
          </tr>
        ))}
        {aberta === p.id && (
          <tr><td colSpan={9} className="p-0"><DetalhePagamento pagamento={p} contrato={contrato} podeEditar={podeEditar} onAlterarAndamento={() => setAndamento(p)} /></td></tr>
        )}
      </Fragment>
    );
  };

  const cartaoDaFatura = (g: GrupoFatura) => {
    const p = g.pagamento;
    return (
      <div key={p.id} className={`bg-white border border-gray-200 rounded-lg ${g.situacao === 'arquivado' ? 'opacity-60' : ''}`}>
        <div className="p-3 cursor-pointer" onClick={() => alternar(p.id)}>
          <div className="flex justify-between items-start gap-2">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-gray-900">PAE {p.paeFatura || '—'}</p>
              <p className="text-xs text-gray-500">{g.nfs.map((n) => n.rotulo).join(', ')}</p>
            </div>
            <div className="text-right"><p className="text-sm font-bold">{formatarMoeda(g.valor)}</p><PilulaSituacao g={g} /></div>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
            <span>NE {g.ne.join(' / ') || '—'}</span>
            <span>OB {[...g.nfs.flatMap((x) => x.ob), ...g.obComum].join(' / ') || '—'}</span>
            <span>Autent. {p.autenticado ? 'Sim' : 'Não'}</span>
            <label className="inline-flex items-center gap-1.5 font-semibold" onClick={(e) => e.stopPropagation()}>{caixaConcluido(g)} Concluído</label>
          </div>
        </div>
        {aberta === p.id && <DetalhePagamento pagamento={p} contrato={contrato} podeEditar={podeEditar} onAlterarAndamento={() => setAndamento(p)} />}
      </div>
    );
  };

  const mesesVisiveis = tabela.meses.filter((m) => mostrarMesesVazios || m.grupos.length > 0 || m.origens.length > 0);

  return (
    <div className="space-y-3">
      {mostrarPrds && <PainelPrds contratoId={contrato.id} />}

      {/* Computador: tabela mês a mês */}
      <div className="hidden xl:block bg-white border border-gray-200 rounded-lg overflow-hidden">
        <table className="w-full table-fixed" data-sem-cartoes>
          <colgroup>
            <col className="w-[8.5rem]" /><col className="w-32" /><col className="w-[7.5rem]" /><col className="w-[6.5rem]" /><col className="w-[6.5rem]" />
            <col /><col className="w-16" /><col className="w-14" /><col className="w-[12%]" />
          </colgroup>
          <thead className="bg-gray-50">
            <tr className="text-left text-[11px] uppercase text-gray-500">
              <th className="px-3 py-2">Protocolo (PAE)</th><th className="px-3 py-2">NF / Fatura</th><th className="px-3 py-2 text-right">Valor</th>
              <th className="px-3 py-2">NE</th><th className="px-3 py-2">OB</th><th className="px-3 py-2">Status do processo</th>
              <th className="px-3 py-2 text-center">Autent.</th><th className="px-3 py-2 text-center">Concl.</th><th className="px-3 py-2">Obs.</th>
            </tr>
          </thead>
          <tbody>
            {tabela.origensSemData.map(celulaOrigem)}
            {mesesVisiveis.map((m) => (
              <Fragment key={m.chave}>
                <tr className="bg-gray-100 border-t border-gray-200">
                  <td colSpan={9} className="px-3 py-1.5 text-xs font-bold text-gray-700">
                    {m.nome}<span className="ml-3 font-medium text-gray-500">Valor do mês: <b className="text-gray-800">{formatarMoeda(m.total)}</b></span>
                    {m.grupos.length === 0 && m.origens.length === 0 && <span className="ml-3 font-normal text-gray-400">sem lançamentos</span>}
                  </td>
                </tr>
                {m.origens.map(celulaOrigem)}
                {m.grupos.map(linhasDaFatura)}
              </Fragment>
            ))}
            {mesesVisiveis.length === 0 && tabela.origensSemData.length === 0 && (
              <tr><td colSpan={9} className="px-3 py-8 text-center text-sm text-gray-500">Nenhum pagamento encontrado.</td></tr>
            )}
          </tbody>
          <tfoot>
            <tr className="bg-gray-50 border-t border-gray-200 font-bold text-sm"><td colSpan={2} className="px-3 py-2 text-right">TOTAL DO ANO {exercicio}</td><td className="px-3 py-2 text-right whitespace-nowrap">{formatarMoeda(tabela.totalAno)}</td><td colSpan={6} /></tr>
          </tfoot>
        </table>
      </div>

      {/* Celular: um cartão por fatura */}
      <div className="xl:hidden space-y-2">
        {tabela.origensSemData.map((e) => <div key={e.id} className="rounded-lg bg-orange-50 border border-orange-100 p-3 text-sm"><b>{e.prd ? `Novo empenho · PRD ${e.prd}` : 'Empenho original'}</b> · NE {e.numero} · {formatarMoeda(e.valor)}</div>)}
        {mesesVisiveis.map((m) => (
          <div key={m.chave} className="space-y-2">
            <p className="text-xs font-bold text-gray-700 bg-gray-100 rounded px-3 py-1.5">{m.nome} <span className="font-medium text-gray-500 ml-2">Valor do mês: {formatarMoeda(m.total)}</span>{m.grupos.length === 0 && m.origens.length === 0 && <span className="ml-2 font-normal text-gray-400">sem lançamentos</span>}</p>
            {m.origens.map((e) => <div key={e.id} className="rounded-lg bg-orange-50 border border-orange-100 p-3 text-sm"><b>{e.prd ? `Novo empenho · PRD ${e.prd}` : 'Empenho original'}</b> · NE {e.numero} · {formatarMoeda(e.valor)}{e.estimativo ? ' (estimativo)' : ''}</div>)}
            {m.grupos.map(cartaoDaFatura)}
          </div>
        ))}
        {mesesVisiveis.length === 0 && <p className="text-center text-sm text-gray-500 py-6">Nenhum pagamento encontrado.</p>}
        <p className="text-sm font-bold text-right">Total do ano {exercicio}: {formatarMoeda(tabela.totalAno)}</p>
      </div>

      {concluir && <ConfirmarConclusao onConfirmar={confirmarConclusao} onCancelar={() => setConcluir(null)} salvando={concluindo} erro={erroConcluir} />}
      {andamento && <AndamentoRapidoModal key={andamento.id} pagamento={andamento} onFechar={() => setAndamento(null)} />}
    </div>
  );
}
