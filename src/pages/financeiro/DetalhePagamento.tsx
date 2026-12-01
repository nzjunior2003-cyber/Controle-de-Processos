import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Paperclip } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatarMoeda } from '../../lib/contratos';
import { abrirLink } from '../../lib/linksSeguros';
import { prdsDaFatura } from '../../lib/tabelaPagamentos';
import type { Contrato, Empenho, PagamentoContrato } from '../../types';

const CLASSE_INPUT =
  'block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-1.5 px-2.5 border bg-white';

const Rotulo = ({ children }: { children: React.ReactNode }) => (
  <p className="text-[11px] font-semibold uppercase text-gray-500 mb-0.5">{children}</p>
);

interface Props {
  pagamento: PagamentoContrato;
  contrato?: Contrato;
  podeEditar: boolean;
  onAlterarAndamento: () => void;
}

/** Parte aberta da fatura: objeto, PRD, NE original (com anexo), reforços, andamento e observações. */
export default function DetalhePagamento({ pagamento, contrato, podeEditar, onAlterarAndamento }: Props) {
  const { empenhos, updatePagamento, usuarioAtual } = useApp();
  const empenhoPorId = new Map(empenhos.map((e) => [e.id, e]));
  const [observacao, setObservacao] = useState(pagamento.observacao ?? '');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salvoEm, setSalvoEm] = useState(false);

  const nes = (pagamento.empenhoIds ?? []).map((id) => empenhoPorId.get(id)).filter((e): e is Empenho => !!e);
  const originais = nes.filter((e) => e.tipo === 'origem');
  const reforcos = nes.filter((e) => e.tipo !== 'origem');
  // Reforço sem a original marcada na fatura: mostra a original a que ele pertence.
  const originaisDosReforcos = reforcos
    .map((e) => empenhoPorId.get(e.neOrigemId ?? ''))
    .filter((e): e is Empenho => !!e && !originais.some((o) => o.id === e.id));
  const todasOriginais = Array.from(new Map([...originais, ...originaisDosReforcos].map((e) => [e.id, e])).values());
  const prds = prdsDaFatura(pagamento, empenhoPorId);

  const salvarObservacao = async () => {
    setSalvando(true);
    setErro(null);
    setSalvoEm(false);
    try {
      await updatePagamento(pagamento.id, { observacao });
      setSalvoEm(true);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível salvar a observação.');
    } finally {
      setSalvando(false);
    }
  };

  const alterarAutenticacao = async (valor: string) => {
    setErro(null);
    try {
      const autenticado = valor === 'sim';
      await updatePagamento(pagamento.id, { autenticado, autenticadoPor: autenticado ? usuarioAtual?.nome ?? '' : '' });
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível alterar a autenticação.');
    }
  };

  return (
    <div className="p-4 bg-gray-50 border-t border-dashed border-gray-200 cursor-default" onClick={(e) => e.stopPropagation()} data-testid="detalhe-pagamento">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-x-6 gap-y-3 text-sm text-gray-800">
        <div className="md:col-span-4"><Rotulo>Objeto</Rotulo>{contrato?.objeto || '—'}</div>
        <div><Rotulo>Nº do PRD</Rotulo>{prds.length ? prds.map((n) => `PRD ${n}`).join(', ') : '—'}</div>
        <div>
          <Rotulo>NE original</Rotulo>
          {todasOriginais.length === 0 ? '—' : todasOriginais.map((e) => (
            <span key={e.id} className="mr-3 inline-flex items-center gap-1">
              {e.numero}
              {e.anexoLink && (
                <button type="button" onClick={() => abrirLink(e.anexoLink)} className="text-red-700 hover:underline inline-flex items-center" title={e.anexoNome || 'Abrir anexo da NE'}>
                  <Paperclip className="h-3.5 w-3.5" /> anexo
                </button>
              )}
            </span>
          ))}
        </div>
        <div><Rotulo>Notas de reforço</Rotulo>{reforcos.length ? reforcos.map((e) => `${e.numero} (${formatarMoeda(e.valor)})`).join(', ') : '—'}</div>
        <div><Rotulo>Andamento</Rotulo>
          {[pagamento.setorAtual, pagamento.etapa].filter(Boolean).join(' — ') || '—'}
          {podeEditar && <button type="button" onClick={onAlterarAndamento} className="ml-2 text-red-700 hover:underline text-xs font-medium">alterar</button>}
        </div>
        <div>
          <Rotulo>Autenticação</Rotulo>
          {podeEditar ? (
            <select aria-label="Autenticação" value={pagamento.autenticado ? 'sim' : 'nao'} onChange={(e) => alterarAutenticacao(e.target.value)} className={CLASSE_INPUT}>
              <option value="nao">Não</option>
              <option value="sim">Sim</option>
            </select>
          ) : (pagamento.autenticado ? 'Sim' : 'Não')}
          {pagamento.autenticado && pagamento.autenticadoPor && <span className="block text-xs text-gray-500 mt-0.5">por {pagamento.autenticadoPor}</span>}
        </div>
        <div className="md:col-span-3">
          <Rotulo>Observações</Rotulo>
          {podeEditar ? (
            <>
              <textarea aria-label="Observações" rows={2} value={observacao} onChange={(e) => { setObservacao(e.target.value); setSalvoEm(false); }} className={CLASSE_INPUT} placeholder="Escreva uma observação..." />
              <div className="mt-1.5 flex items-center gap-3">
                <button type="button" onClick={salvarObservacao} disabled={salvando || observacao === (pagamento.observacao ?? '')} className="px-3 py-1 rounded-md text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:bg-gray-400">
                  {salvando ? 'Salvando...' : 'Salvar observação'}
                </button>
                {salvoEm && <span className="text-xs text-emerald-700">Salvo.</span>}
                <Link to={`/sistema/financeiro/pagamentos/${pagamento.id}/editar`} className="ml-auto text-xs font-medium text-red-700 hover:underline">Editar pagamento completo</Link>
              </div>
            </>
          ) : (pagamento.observacao || '—')}
        </div>
      </div>
      {erro && <p className="mt-2 text-sm text-red-600" role="alert">{erro}</p>}
    </div>
  );
}
