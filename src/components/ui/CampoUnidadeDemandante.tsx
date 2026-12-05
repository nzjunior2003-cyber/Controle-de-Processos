import { useId } from 'react';
import { useUnidadesDemandantes } from '../../hooks/useUnidadesDemandantes';
import { grafiaDaUnidade, normalizarChave } from '../../lib/cadastroLivre';

interface Props {
  id?: string;
  valor: string;
  onChange: (texto: string) => void;
  required?: boolean;
  className?: string;
  disabled?: boolean;
}

/**
 * Unidade demandante: escolhe uma que já existe ou digita uma nova (ela é cadastrada para todos ao
 * salvar a tela que usa o campo). "dtic" é entendido como "DTIC" (sem criar duplicata).
 */
export default function CampoUnidadeDemandante({ id, valor, onChange, required, className, disabled }: Props) {
  const auto = useId();
  const campo = id ?? auto;
  const unidades = useUnidadesDemandantes();
  const texto = valor.trim();
  const existe = !!texto && unidades.some((u) => normalizarChave(u) === normalizarChave(texto));

  return (
    <div>
      <input
        id={campo}
        type="text"
        list={`${campo}-lista`}
        required={required}
        disabled={disabled}
        autoComplete="off"
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        // Ao sair do campo, troca "dtic" pela grafia que já existe.
        onBlur={() => texto && onChange(grafiaDaUnidade(texto, unidades))}
        placeholder="Selecione ou digite a unidade..."
        className={className ?? 'mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white'}
      />
      <datalist id={`${campo}-lista`}>
        {unidades.map((u) => <option key={u} value={u} />)}
      </datalist>
      {texto && !existe && (
        <p className="mt-1 text-xs text-amber-700">Unidade nova: será cadastrada para todos ao salvar.</p>
      )}
    </div>
  );
}
