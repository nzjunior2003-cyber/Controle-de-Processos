import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { ChevronDown, ChevronUp, Map as IconeMapa } from 'lucide-react';
import type { CampoDecisao } from '../../config/fluxoCompras';
import { camposConfirmacaoComHistorico, camposResposta } from '../../lib/confirmacaoFluxo';
import { calcularFluxo, type ProcessoFluxo, type TramitacaoFluxo } from '../../lib/fluxoCompras';
import { historicoEfetivo } from '../../lib/historicoEtapas';
import type { Processo } from '../../types';
import DiagramaFluxo from './DiagramaFluxo';

interface Props {
  processo: ProcessoFluxo & Pick<Processo, 'id'>;
  tramitacoes: TramitacaoFluxo[];
  /** master, apoio ou contratos; os demais só veem. */
  podeEditar: boolean;
  usuarioId: string;
  onSalvar: (campos: Partial<Processo>) => Promise<void>;
}

const CHAVE_ABERTO = 'mapaFluxoAberto';

function lembrado(): boolean {
  try { return window.localStorage.getItem(CHAVE_ABERTO) === '1'; } catch { return false; }
}
function lembrar(aberto: boolean) {
  try { window.localStorage.setItem(CHAVE_ABERTO, aberto ? '1' : '0'); } catch { /* sem armazenamento: tudo bem */ }
}

/**
 * Mapa do fluxo na tela do processo. Movimentar (avançar, voltar ou mover para outra etapa) grava do
 * mesmo jeito que o cartão do fluxo: a primeira confirmação é "confirmar"; depois, cada movimento
 * fecha a etapa atual no histórico e abre a nova (voltar conta como uma nova passagem).
 */
export default function MapaFluxoDoProcesso({ processo, tramitacoes, podeEditar, usuarioId, onSalvar }: Props) {
  const [aberto, setAberto] = useState(lembrado);
  const [chegada, setChegada] = useState('');
  const [salvando, setSalvando] = useState(false);
  const fluxo = useMemo(() => calcularFluxo(processo, tramitacoes), [processo, tramitacoes]);
  const historico = useMemo(() => historicoEfetivo(processo), [processo]);

  if (fluxo.foraDoFluxo) return null;

  const gravar = async (obterCampos: () => Partial<Processo>) => {
    setSalvando(true);
    try {
      await onSalvar(obterCampos());
      setChegada('');
    } catch (erro) {
      alert('Não foi possível salvar: ' + (erro instanceof Error ? erro.message : String(erro)));
    } finally {
      setSalvando(false);
    }
  };

  const mover = (etapaId: string) => {
    if (etapaId === fluxo.etapaAtual?.id && fluxo.confirmada) return;
    return gravar(() =>
      camposConfirmacaoComHistorico(processo, etapaId, fluxo.sugestao?.etapaId, usuarioId, {
        modo: fluxo.confirmada ? 'avancar' : 'confirmar',
        chegada: chegada ? new Date(`${chegada}T12:00:00`) : undefined,
      }),
    );
  };
  const responder = (campo: CampoDecisao, valor: boolean) => gravar(() => camposResposta(campo, valor));

  const alternar = () => setAberto((a) => { lembrar(!a); return !a; });

  return (
    <section className="rounded-lg border border-gray-200 bg-white shadow-sm" aria-label="Mapa do fluxo do processo">
      <button type="button" onClick={alternar} aria-expanded={aberto} className="flex w-full items-center justify-between gap-2 px-5 py-3 text-left">
        <span className="flex items-center text-base font-medium text-gray-900">
          <IconeMapa className="mr-2 h-5 w-5 text-red-700" />Mapa do fluxo
          <span className="ml-2 hidden text-xs font-normal text-gray-500 sm:inline">piscinas e raias — onde o processo está e como movê-lo</span>
        </span>
        {aberto ? <ChevronUp className="h-5 w-5 text-gray-400" /> : <ChevronDown className="h-5 w-5 text-gray-400" />}
      </button>
      {aberto && (
        <div className="space-y-2 border-t border-gray-100 p-3 sm:p-4">
          {podeEditar && (
            <label className="flex flex-wrap items-center gap-2 text-sm text-gray-600">
              Quando o processo chegou na etapa de destino?
              <span className="text-xs text-gray-400">(opcional; padrão: hoje)</span>
              <input type="date" aria-label="Data de chegada na etapa" value={chegada} max={format(new Date(), 'yyyy-MM-dd')} onChange={(e) => setChegada(e.target.value)} className="rounded-md border border-gray-300 px-2 py-1 text-sm" />
            </label>
          )}
          <DiagramaFluxo processo={processo} historico={historico} fluxo={fluxo} podeEditar={podeEditar} onMover={mover} onResponder={responder} ocupado={salvando} />
        </div>
      )}
    </section>
  );
}
