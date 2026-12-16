import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { planejarCategorias } from '../../lib/categoriasContratos';
import type { Contrato } from '../../types';

interface Props {
  contratos: Contrato[];
  onFechar: () => void;
  onAplicar: (contratoId: string, categoria: string) => Promise<void>;
}

/** Carga única (só master): mostra o que mudaria e grava a categoria dos contratos que cruzam com a planilha de levantamento. */
export default function AplicarCategoriasModal({ contratos, onFechar, onAplicar }: Props) {
  const plano = useMemo(() => planejarCategorias(contratos), [contratos]);
  const [aplicando, setAplicando] = useState(false);
  const [feitos, setFeitos] = useState(0);
  const [erro, setErro] = useState('');

  const aplicar = async () => {
    setAplicando(true);
    setErro('');
    try {
      for (const p of plano.propostas) {
        await onAplicar(p.contratoId, p.categoria);
        setFeitos((n) => n + 1);
      }
      onFechar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao gravar as categorias.');
      setAplicando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Aplicar categorias da planilha">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="text-lg font-semibold text-gray-900">Aplicar categorias da planilha</h2>
          <button type="button" onClick={onFechar} disabled={aplicando} aria-label="Fechar" className="text-gray-400 hover:text-gray-600">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-4 py-3 space-y-3 text-sm">
          <p className="text-gray-600">
            Só entram contratos <b>sem categoria</b> cujo número cruza com a planilha de levantamento. Nada é alterado até você confirmar.
          </p>
          <p>
            <b>{plano.propostas.length}</b> a categorizar · <b>{plano.ambiguos.length}</b> ambíguo(s) para fazer à mão · {plano.jaCategorizados} já categorizado(s)
          </p>
          {plano.propostas.length > 0 && (
            <table className="w-full text-left">
              <thead>
                <tr className="text-gray-500 border-b"><th className="py-1 pr-2">Contrato</th><th className="pr-2">Empresa</th><th>Categoria</th></tr>
              </thead>
              <tbody>
                {plano.propostas.map((p) => (
                  <tr key={p.contratoId} className="border-b border-gray-100">
                    <td className="py-1 pr-2 font-medium">{p.numero}</td>
                    <td className="pr-2">{p.empresa}</td>
                    <td>{p.categoria}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {plano.ambiguos.length > 0 && (
            <div className="rounded-md bg-yellow-50 border border-yellow-200 p-3">
              <p className="font-medium text-yellow-800 mb-1">Ambíguos (categorize na tela de editar):</p>
              <ul className="list-disc pl-5 text-yellow-800">
                {plano.ambiguos.map((a, i) => <li key={i}>{a.numero} — {a.empresa}</li>)}
              </ul>
            </div>
          )}
          {erro && <p className="text-red-700">{erro}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t px-4 py-3">
          <button type="button" onClick={onFechar} disabled={aplicando} className="px-3 py-2 text-sm rounded-md border border-gray-300 bg-white text-gray-700 hover:bg-gray-50">
            Cancelar
          </button>
          <button
            type="button"
            onClick={aplicar}
            disabled={aplicando || plano.propostas.length === 0}
            className="px-4 py-2 text-sm rounded-md bg-red-700 text-white hover:bg-red-800 disabled:opacity-50"
          >
            {aplicando ? `Gravando… ${feitos}/${plano.propostas.length}` : `Aplicar em ${plano.propostas.length} contrato(s)`}
          </button>
        </div>
      </div>
    </div>
  );
}
