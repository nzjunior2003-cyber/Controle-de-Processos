import { DollarSign } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../../context/AppContext';
import AjusteSaldos from './AjusteSaldos';
import ContratoFinanceiro from './ContratoFinanceiro';
import ListaContratosFinanceiro from './ListaContratosFinanceiro';

/**
 * Módulo Financeiro (Diretoria de Finanças): busca e lista de contratos; ao abrir um
 * contrato aparecem os dados cadastrados, os pagamentos dele mês a mês e o novo pagamento.
 * O contrato aberto fica na URL (?contrato=ID), então o botão voltar do navegador e os
 * atalhos de outras telas funcionam.
 */
export default function Financeiro() {
  const { usuarioAtual } = useApp();
  const [params, setParams] = useSearchParams();
  const contratoId = params.get('contrato');
  // Abre/fecha o contrato sem perder os filtros da lista, que também ficam na URL.
  const abrir = (id: string | null) =>
    setParams((atuais) => {
      const novos = new URLSearchParams(atuais);
      if (id) novos.set('contrato', id);
      else novos.delete('contrato');
      return novos;
    });

  if (usuarioAtual?.perfil === 'demandante') {
    return <div className="p-8 text-center text-gray-500">Você não tem permissão para acessar este módulo.</div>;
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 flex items-center">
          <DollarSign className="w-6 h-6 mr-2 text-red-700 flex-shrink-0" />
          Financeiro
        </h1>
        <p className="mt-1 text-sm text-gray-500">
          Controle de pagamentos da Diretoria de Finanças: escolha o contrato para ver os pagamentos e lançar uma fatura.
        </p>
      </div>

      {contratoId ? (
        <ContratoFinanceiro contratoId={contratoId} onVoltar={() => abrir(null)} />
      ) : (
        <>
          <AjusteSaldos />
          <ListaContratosFinanceiro onEscolher={abrir} />
        </>
      )}
    </div>
  );
}
