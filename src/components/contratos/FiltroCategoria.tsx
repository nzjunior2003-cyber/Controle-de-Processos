import { CATEGORIAS_CONTRATO, SEM_CATEGORIA } from '../../lib/categoriasContratos';

interface Props {
  contagem: Record<string, number>;
  valor: string;
  onChange: (categoria: string) => void;
}

/** Filtro por categoria da Gestão de Contratos: botões no computador, menu suspenso no celular. */
export default function FiltroCategoria({ contagem, valor, onChange }: Props) {
  const itens: { chave: string; rotulo: string; qtd: number; tracejado?: boolean }[] = [
    { chave: '', rotulo: 'Todas', qtd: contagem.total ?? 0 },
    ...CATEGORIAS_CONTRATO.map((c) => ({ chave: c as string, rotulo: c as string, qtd: contagem[c] ?? 0 })),
    { chave: SEM_CATEGORIA, rotulo: 'Sem categoria', qtd: contagem[SEM_CATEGORIA] ?? 0, tracejado: true },
  ];
  return (
    <div>
      <div className="hidden md:flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por categoria">
        {itens.map((i) => (
          <button
            key={i.chave || 'todas'}
            type="button"
            onClick={() => onChange(i.chave)}
            aria-pressed={valor === i.chave}
            className={`rounded-full border px-3 py-1 text-sm ${i.tracejado ? 'border-dashed' : ''} ${
              valor === i.chave
                ? 'border-red-700 bg-red-700 text-white'
                : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            {i.rotulo}
            <span className={`ml-1.5 font-semibold ${valor === i.chave ? 'text-red-100' : 'text-gray-500'}`}>{i.qtd}</span>
          </button>
        ))}
      </div>
      <select
        className="md:hidden block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white"
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Filtrar por categoria"
      >
        {itens.map((i) => (
          <option key={i.chave || 'todas'} value={i.chave}>{i.rotulo} ({i.qtd})</option>
        ))}
      </select>
    </div>
  );
}
