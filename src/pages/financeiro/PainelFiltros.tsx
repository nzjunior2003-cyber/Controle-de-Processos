import type { ReactNode } from 'react';
import { CATEGORIAS_CONTRATO, SEM_CATEGORIA } from '../../lib/categoriasContratos';
import { OPCOES_PAGAMENTO, OPCOES_SITUACAO, type ChaveFiltro, type FiltrosFinanceiro } from '../../lib/filtrosFinanceiro';

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

interface Props {
  filtros: FiltrosFinanceiro;
  opcoes: { anos: string[]; setores: string[]; fontes: string[] };
  onMudar: (chave: ChaveFiltro, valor: string) => void;
  onLimpar: () => void;
}

/** Campos do botão "Filtros" da lista de contratos do Financeiro. */
export default function PainelFiltros({ filtros, opcoes, onMudar, onLimpar }: Props) {
  const campo = (chave: ChaveFiltro, rotulo: string, itens: ReactNode) => (
    <label className="block text-xs font-medium text-gray-600">
      {rotulo}
      <select
        value={filtros[chave]}
        onChange={(e) => onMudar(chave, e.target.value)}
        className="mt-1 block w-full rounded-md border border-gray-300 bg-white py-2 px-2 text-sm text-gray-900 focus:border-red-500 focus:ring-red-500"
      >
        <option value="">Todos</option>
        {itens}
      </select>
    </label>
  );
  const lista = (valores: readonly string[]) => valores.map((v) => <option key={v} value={v}>{v}</option>);
  const mapa = (opcoesMapa: Record<string, string>) => Object.entries(opcoesMapa).map(([v, r]) => <option key={v} value={v}>{r}</option>);

  return (
    <div id="filtros-financeiro" className="mt-4 border-t border-gray-100 pt-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {campo('pagamento', 'Pagamento', mapa(OPCOES_PAGAMENTO))}
        {campo('ano', 'Ano da fatura', lista(opcoes.anos))}
        {campo('mes', 'Mês da fatura', MESES.map((m, i) => <option key={m} value={String(i + 1).padStart(2, '0')}>{m}</option>))}
        {campo('setor', 'Onde está o pagamento', lista(opcoes.setores))}
        {campo('autenticado', 'Autenticação', <><option value="sim">Sim</option><option value="nao">Não</option></>)}
        {campo('fonte', 'Fonte do contrato', lista(opcoes.fontes))}
        {campo('categoria', 'Categoria do contrato', <>{lista(CATEGORIAS_CONTRATO)}<option value={SEM_CATEGORIA}>Sem categoria</option></>)}
        {campo('situacao', 'Situação do contrato', mapa(OPCOES_SITUACAO))}
      </div>
      <button type="button" onClick={onLimpar} className="mt-3 text-sm font-medium text-red-700 hover:underline">
        Limpar filtros
      </button>
    </div>
  );
}
