import { useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import PainelPrds from '../../components/prds/PainelPrds';
import { competenciaDoPagamento } from '../../lib/financeiro';
import PagamentoForm from './PagamentoForm';
import TabelaContrato, { CabecalhoContrato } from './TabelaContrato';

/**
 * Um contrato no Financeiro: dados cadastrados, pagamentos já registrados (mês a mês)
 * e, para master/financeiro, os campos do novo pagamento.
 */
export default function ContratoFinanceiro({ contratoId, onVoltar }: { contratoId: string; onVoltar: () => void }) {
  const { contratos, pagamentos, usuarioAtual } = useApp();
  const podeLancar = usuarioAtual?.perfil === 'master' || usuarioAtual?.perfil === 'financeiro';
  const [ano, setAno] = useState(new Date().getFullYear());
  const [formulario, setFormulario] = useState(0);

  const contrato = contratos.find((c) => c.id === contratoId);
  const doContrato = useMemo(() => pagamentos.filter((p) => p.contratoId === contratoId), [pagamentos, contratoId]);
  const anos = useMemo(() => {
    const s = new Set<number>([new Date().getFullYear(), ano]);
    doContrato.forEach((p) => { const a = Number(competenciaDoPagamento(p).slice(0, 4)); if (a) s.add(a); });
    return Array.from(s).sort((a, b) => b - a);
  }, [doContrato, ano]);
  const doAno = useMemo(() => doContrato.filter((p) => competenciaDoPagamento(p).startsWith(String(ano))), [doContrato, ano]);

  if (!contrato) {
    return (
      <div className="space-y-4">
        <button type="button" onClick={onVoltar} className="inline-flex items-center text-sm font-medium text-gray-600 hover:text-gray-900"><ArrowLeft className="h-4 w-4 mr-1" /> Voltar</button>
        <div className="bg-white rounded-lg border border-gray-200 p-10 text-center text-sm text-gray-500">Contrato não encontrado.</div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <button type="button" onClick={onVoltar} className="inline-flex items-center px-3 py-1.5 border border-gray-300 rounded-md text-sm font-medium text-gray-700 bg-white hover:bg-gray-50">
        <ArrowLeft className="h-4 w-4 mr-1.5" /> Voltar à lista
      </button>

      <section aria-label="Dados cadastrados" className="space-y-3">
        <CabecalhoContrato contrato={contrato} exercicio={ano} pagamentosDoContrato={doAno} />
        <PainelPrds contratoId={contrato.id} />
      </section>

      <section aria-label="Pagamentos já registrados" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-gray-900">Pagamentos já registrados</h2>
          <label className="flex items-center gap-2 text-sm text-gray-600">
            Ano
            <select value={ano} onChange={(e) => setAno(Number(e.target.value))} aria-label="Ano" className="rounded-md border-gray-300 shadow-sm sm:text-sm py-1.5 px-2 border bg-white">
              {anos.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        </div>
        <TabelaContrato contrato={contrato} exercicio={ano} pagamentos={doAno} mostrarMesesVazios={false} />
      </section>

      {podeLancar && (
        <section aria-label="Novo pagamento" className="rounded-lg border-2 border-red-700 bg-white p-4 sm:p-6">
          <h2 className="text-lg font-semibold text-red-700 mb-4">Novo pagamento</h2>
          <PagamentoForm key={formulario} contratoIdInicial={contrato.id} embutido aoTerminar={() => setFormulario((n) => n + 1)} />
        </section>
      )}
    </div>
  );
}
