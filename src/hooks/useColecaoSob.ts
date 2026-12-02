import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { getDb } from '../lib/firebase';

/**
 * Assina uma coleção inteira SÓ enquanto `ativo` for verdadeiro (ou seja, enquanto a tela que a usa
 * estiver aberta). Cada documento lido conta na cota diária do Firestore; coleções que só uma tela
 * usa (como os logs de auditoria, que só crescem) não devem ser baixadas por todo mundo, a cada
 * abertura do sistema.
 */
export function useColecaoSob<T extends { id: string }>(nome: string, ativo: boolean): T[] {
  const [dados, setDados] = useState<T[]>([]);

  useEffect(() => {
    const db = getDb();
    if (!ativo || !db) {
      setDados([]);
      return;
    }
    return onSnapshot(
      collection(db, nome),
      (snapshot) => setDados(snapshot.docs.map((d) => ({ ...(d.data() as object), id: d.id })) as T[]),
      (erro) => console.error(`Erro ao carregar a coleção "${nome}":`, erro),
    );
  }, [nome, ativo]);

  return dados;
}
