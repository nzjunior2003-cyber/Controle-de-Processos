import { PlusCircle } from 'lucide-react';
import { format } from 'date-fns';
import type { AditivoArp } from '../../types';

const dataBr = (valor?: string) => {
  if (!valor) return '-';
  const data = new Date(valor.length === 10 ? `${valor}T12:00:00` : valor);
  return Number.isNaN(data.getTime()) ? '-' : format(data, 'dd/MM/yyyy');
};

interface Props {
  /** Id da ata já salva; sem ele o aditivo ainda não pode ser registrado. */
  idSalvo: string | null;
  aditivos: AditivoArp[];
  onAditivo: (procedimentoId: string) => void;
}

/** Bloco "Aditivos da ARP" do formulário de edição: lista os aditivos e abre o registro de um novo. */
export default function SecaoAditivosArp({ idSalvo, aditivos, onAditivo }: Props) {
  return (
    <div>
      <h4 className="text-base font-medium text-gray-900 mb-2">Aditivos da ARP</h4>
      <button
        type="button"
        onClick={() => idSalvo && onAditivo(idSalvo)}
        disabled={!idSalvo}
        title={idSalvo ? 'Registrar um aditivo (prorrogação da vigência ou alteração de preço)' : 'Salve a ata primeiro para registrar aditivos'}
        className="inline-flex items-center px-3 py-2 text-sm font-medium rounded-md text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-300 disabled:cursor-not-allowed"
      >
        <PlusCircle className="h-4 w-4 mr-2" />
        Adicionar aditivo da ARP
      </button>
      {!idSalvo && <p className="mt-1 text-xs text-gray-500">Disponível depois que a ata for salva.</p>}
      {aditivos.length > 0 && (
        <ul className="mt-2 space-y-1 text-xs text-gray-700">
          {aditivos.map((a) => (
            <li key={a.id}>
              Aditivo {a.numero} ({dataBr(a.data)}):{' '}
              {a.novaFimVigencia ? <>vigência até <strong>{dataBr(a.novaFimVigencia)}</strong></> : 'sem alteração de vigência'}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
