import { useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { juntarUnidades } from '../lib/cadastroLivre';
import { OPCOES_UNIDADE_DEMANDANTE } from '../lib/planilhaProcessos';
import { useColecaoSob } from './useColecaoSob';

/**
 * Unidades demandantes que o sistema aceita: as fixas, as que já aparecem nos processos, nas IRPs e
 * nos usuários (vindas da planilha ou digitadas) e as novas cadastradas. Sem repetir ("dtic" = "DTIC").
 * A coleção das novas só é lida enquanto uma tela que usa o campo estiver aberta.
 */
export function useUnidadesDemandantes(): string[] {
  const { processos, irps, usuarios } = useApp();
  const registradas = useColecaoSob<{ id: string; nome: string }>('unidades_demandantes', true);
  return useMemo(
    () =>
      juntarUnidades(
        OPCOES_UNIDADE_DEMANDANTE,
        registradas.map((r) => r.nome),
        processos.map((p) => p.unidade_demandante),
        irps.flatMap((i) => i.setoresDemandantes ?? []),
        usuarios.map((u) => u.unidadeDemandante),
      ),
    [registradas, processos, irps, usuarios],
  );
}
