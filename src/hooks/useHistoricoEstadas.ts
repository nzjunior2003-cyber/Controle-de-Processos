import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { getDb } from '../lib/firebase';
import type { EstadaProcesso } from '../lib/fluxoProcesso';

/**
 * Histórico completo de estadas de UM processo, lido só enquanto o detalhe dele está aberto.
 * O contexto global guarda apenas as estadas em curso (`estadasEmCurso`), que são mostradas
 * enquanto o histórico não chega (ou se a leitura falhar).
 */
export function useHistoricoEstadas(
  processoId: string | undefined,
  estadasEmCurso: EstadaProcesso[],
): EstadaProcesso[] {
  const [historico, setHistorico] = useState<{ processoId: string; estadas: EstadaProcesso[] } | null>(null);

  useEffect(() => {
    const db = getDb();
    if (!db || !processoId) return;
    return onSnapshot(
      query(collection(db, 'estadas_processo'), where('processo_id', '==', processoId)),
      (snapshot) =>
        setHistorico({
          processoId,
          estadas: snapshot.docs.map((d) => ({ ...(d.data() as Omit<EstadaProcesso, 'id'>), id: d.id })),
        }),
      (erro) => console.error('Erro ao carregar o histórico de estadas do processo:', erro),
    );
  }, [processoId]);

  return useMemo(
    () =>
      historico && historico.processoId === processoId
        ? historico.estadas
        : estadasEmCurso.filter((e) => e.processo_id === processoId),
    [historico, processoId, estadasEmCurso],
  );
}
