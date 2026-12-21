import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { getDb } from '../lib/firebase';

export interface OpcoesColecaoSob {
  /** Campo pelo qual ordenar (do mais novo para o mais antigo). Usado junto com `limite`. */
  ordenarPor?: string;
  /** Máximo de documentos lidos. Sem isso, a coleção inteira é baixada. */
  limite?: number;
}

/**
 * Assina uma coleção SÓ enquanto `ativo` for verdadeiro (ou seja, enquanto a tela que a usa
 * estiver aberta). Cada documento lido conta na cota diária do Firestore; coleções que só uma tela
 * usa (como os logs de auditoria, que só crescem) não devem ser baixadas por todo mundo, a cada
 * abertura do sistema. Com `ordenarPor` + `limite`, lê apenas os N documentos mais recentes.
 */
export function useColecaoSob<T extends { id: string }>(
  nome: string,
  ativo: boolean,
  opcoes?: OpcoesColecaoSob,
): T[] {
  const [dados, setDados] = useState<T[]>([]);
  const ordenarPor = opcoes?.ordenarPor;
  const limite = opcoes?.limite;

  useEffect(() => {
    const db = getDb();
    if (!ativo || !db) {
      setDados([]);
      return;
    }
    const origem =
      ordenarPor && limite
        ? query(collection(db, nome), orderBy(ordenarPor, 'desc'), limit(limite))
        : collection(db, nome);
    return onSnapshot(
      origem,
      (snapshot) => setDados(snapshot.docs.map((d) => ({ ...(d.data() as object), id: d.id })) as T[]),
      (erro) => console.error(`Erro ao carregar a coleção "${nome}":`, erro),
    );
  }, [nome, ativo, ordenarPor, limite]);

  return dados;
}
