import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatarMoeda } from '../../lib/contratos';
import { contratoCasaBusca, faturasNoAno, ordenarContratos } from '../../lib/contratosFinanceiro';

/** Busca (contrato, fornecedor, objeto ou CNPJ) e lista de todos os contratos; clicar abre o contrato. */
export default function ListaContratosFinanceiro({ onEscolher }: { onEscolher: (contratoId: string) => void }) {
  const { contratos, pagamentos } = useApp();
  const [busca, setBusca] = useState('');
  const ano = new Date().getFullYear();

  const lista = useMemo(() => ordenarContratos(contratos).filter((c) => contratoCasaBusca(c, busca)), [contratos, busca]);

  return (
    <div className="space-y-4">
      <div className="bg-white p-4 shadow-sm rounded-lg border border-gray-200">
        <label htmlFor="busca-contrato" className="block text-[11px] font-semibold uppercase text-gray-500 mb-1">Buscar</label>
        <div className="relative">
          <div className="pointer-events-none absolute inset-y-0 left-0 pl-3 flex items-center"><Search className="h-5 w-5 text-gray-400" /></div>
          <input
            id="busca-contrato"
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Digite contrato, fornecedor, objeto ou CNPJ..."
            className="block w-full rounded-md border-gray-300 pl-10 focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 border"
            autoFocus
          />
        </div>
      </div>

      <div className="bg-white shadow-sm rounded-lg border border-gray-200 overflow-hidden">
        <table className="w-full table-fixed divide-y divide-gray-200">
          <colgroup>
            <col className="w-28" /><col className="w-[28%]" /><col /><col className="w-36" /><col className="w-24" />
          </colgroup>
          <thead className="bg-gray-50">
            <tr className="text-left text-xs font-medium text-gray-500 uppercase">
              <th className="px-4 py-3">Contrato</th><th className="px-4 py-3">Fornecedor / CNPJ</th><th className="px-4 py-3">Objeto</th>
              <th className="px-4 py-3 text-right">Saldo</th><th className="px-4 py-3 text-right">Faturas {ano}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {lista.map((c) => (
              <tr
                key={c.id}
                tabIndex={0}
                role="link"
                aria-label={`Abrir contrato ${c.numero} — ${c.empresa}`}
                onClick={() => onEscolher(c.id)}
                onKeyDown={(e) => { if (e.key === 'Enter') onEscolher(c.id); }}
                className="cursor-pointer hover:bg-gray-50 focus:bg-gray-50 focus:outline-none"
              >
                <td className="px-4 py-3 text-sm font-semibold text-gray-900 break-words align-top">{c.numero}</td>
                <td className="px-4 py-3 text-sm text-gray-800 break-words align-top">
                  {c.empresa}
                  {c.cnpj && <span className="block text-xs text-gray-500 mt-0.5">{c.cnpj}</span>}
                </td>
                <td className="px-4 py-3 text-sm text-gray-600 align-top">
                  <span className="line-clamp-2 break-words" title={c.objeto}>{c.objeto}</span>
                </td>
                <td className="px-4 py-3 text-sm text-right align-top">{formatarMoeda(c.saldoAtualFinanceiro ?? 0)}</td>
                <td className="px-4 py-3 text-sm text-right align-top">{faturasNoAno(c.id, ano, pagamentos)}</td>
              </tr>
            ))}
            {lista.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-10 text-center text-sm text-gray-500">Nenhum contrato encontrado.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-500">Clique num contrato para ver os dados cadastrados, os pagamentos dele e lançar um novo pagamento.</p>
    </div>
  );
}
