import { useMemo, useState } from 'react';
import { FilePlus2, FileSignature, UserCog } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import ExecucaoModal from './ExecucaoModal';
import AlterarFiscaisModal from '../../pages/contratos-arps/AlterarFiscaisModal';
import ApostilamentoModal from '../../pages/contratos-arps/ApostilamentoModal';
import { pushSaldoNaPlanilha } from '../../lib/saldoPlanilha';
import { calcularStatusContrato } from '../../lib/contratos';
import { limparClassificacoes } from '../../lib/orcamento';
import type { Contrato } from '../../types';

/**
 * Aditivos (com o PDF do termo), troca de fiscais e apostilamentos de um contrato, dentro do "Editar Contrato".
 * Cada botão abre a mesma janela que antes ficava na lista de contratos.
 */
export default function AcoesContrato({ contrato }: { contrato: Contrato }) {
  const {
    usuarioAtual,
    processos,
    aditivos,
    addAditivo,
    anexarTermoAditivo,
    execucoes,
    ocorrencias,
    addExecucao,
    apostilamentos,
    addApostilamento,
  } = useApp();
  const [aberto, setAberto] = useState<'aditivos' | 'fiscais' | 'apostilamento' | null>(null);

  // Sempre a versão mais atual do contrato (reflete na hora um aditivo recém lançado).
  const contratoComStatus = useMemo(() => calcularStatusContrato(contrato), [contrato]);
  const dotacoesAtuais = contrato.dotacoes_orcamentarias?.length
    ? contrato.dotacoes_orcamentarias
    : limparClassificacoes(processos.find((p) => p.numero_processo === contrato.pae)?.dotacoes_orcamentarias ?? []);

  return (
    <div className="bg-white shadow-sm rounded-lg border border-gray-200 p-6">
      <h2 className="text-base font-medium text-gray-900">Aditivos, fiscais e apostilamentos</h2>
      <p className="mt-1 text-xs text-gray-500">Cada botão abre o registro correspondente; o que for registrado já atualiza o contrato.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setAberto('aditivos')}
          className="inline-flex items-center text-white bg-indigo-600 hover:bg-indigo-700 px-3 py-2 rounded-md shadow-sm text-sm font-medium"
        >
          <FilePlus2 className="w-4 h-4 mr-1.5" />
          Aditivos
        </button>
        <button
          type="button"
          onClick={() => setAberto('fiscais')}
          className="inline-flex items-center text-white bg-amber-600 hover:bg-amber-700 px-3 py-2 rounded-md shadow-sm text-sm font-medium"
        >
          <UserCog className="w-4 h-4 mr-1.5" />
          Alterar Fiscais
        </button>
        <button
          type="button"
          onClick={() => setAberto('apostilamento')}
          className="inline-flex items-center text-white bg-sky-600 hover:bg-sky-700 px-3 py-2 rounded-md shadow-sm text-sm font-medium"
        >
          <FileSignature className="w-4 h-4 mr-1.5" />
          Apostilamento
        </button>
      </div>

      {aberto === 'fiscais' && <AlterarFiscaisModal key={contrato.id} contrato={contrato} onFechar={() => setAberto(null)} />}

      {aberto === 'apostilamento' && (
        <ApostilamentoModal
          contrato={contrato}
          apostilamentos={apostilamentos.filter((a) => a.contratoId === contrato.id)}
          dotacoesAtuais={dotacoesAtuais}
          onAdicionar={(dados) =>
            addApostilamento({
              ...dados,
              contratoId: contrato.id,
              registradoPorId: usuarioAtual?.id ?? '',
              registradoPorNome: usuarioAtual?.nome ?? '',
            })
          }
          onFechar={() => setAberto(null)}
        />
      )}

      {aberto === 'aditivos' && (
        <ExecucaoModal
          contrato={contratoComStatus}
          execucoes={execucoes.filter((e) => e.contratoId === contrato.id)}
          ocorrencias={ocorrencias.filter((o) => o.contratoId === contrato.id)}
          aditivos={aditivos.filter((a) => a.contratoId === contrato.id)}
          comAditivos
          somenteAditivos
          onAddExecucao={async (execucao) => {
            const novoSaldo = await addExecucao(execucao);
            await pushSaldoNaPlanilha(contratoComStatus, novoSaldo);
          }}
          onAddAditivo={async (dados) => {
            const atualizacao = await addAditivo({
              ...dados,
              contratoId: contrato.id,
              registradoPorId: usuarioAtual?.id ?? '',
              registradoPorNome: usuarioAtual?.nome ?? '',
            });
            if (Object.keys(atualizacao).length > 0) {
              await pushSaldoNaPlanilha(contratoComStatus, atualizacao);
            }
          }}
          onAnexarTermo={anexarTermoAditivo}
          onFechar={() => setAberto(null)}
        />
      )}
    </div>
  );
}
