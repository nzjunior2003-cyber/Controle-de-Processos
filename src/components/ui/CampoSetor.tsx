import { useId } from 'react';
import { acharSetor, rotuloSetor } from '../../lib/cadastroLivre';
import type { Setor } from '../../types';

interface Props {
  id?: string;
  valor: string;
  onChange: (texto: string) => void;
  setores: Setor[];
  className?: string;
}

/**
 * Setor do usuário: escolhe um existente ou digita um novo ("SIGLA - Nome", ou só o nome). O novo é
 * cadastrado ao salvar e passa a aparecer para todos.
 */
export default function CampoSetor({ id, valor, onChange, setores, className }: Props) {
  const auto = useId();
  const campo = id ?? auto;
  const texto = valor.trim();
  const existente = texto ? acharSetor(texto, setores) : undefined;

  return (
    <div>
      <input
        id={campo}
        type="text"
        list={`${campo}-lista`}
        autoComplete="off"
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        // Ao sair, troca o que foi digitado pela grafia do setor que já existe.
        onBlur={() => existente && onChange(rotuloSetor(existente))}
        placeholder="Selecione ou digite o setor..."
        className={className ?? 'mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:ring-red-500 focus:border-red-500 sm:text-sm'}
      />
      <datalist id={`${campo}-lista`}>
        {setores.map((s) => <option key={s.id} value={rotuloSetor(s)} />)}
      </datalist>
      {texto && !existente && (
        <p className="mt-1 text-xs text-amber-700">Setor novo: será cadastrado ao salvar. Dica: use “SIGLA - Nome” para separar a sigla do nome.</p>
      )}
    </div>
  );
}
