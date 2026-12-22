import { describe, expect, it } from 'vitest';
import { itensDaBuscaPublica } from './buscaPublica';

const item = (id: string) => ({ id, tipo: 'processo', numero: id, objeto: 'x' });
const antigo = (id: string) => ({ id, dados: { tipo: 'processo', numero: id, objeto: 'x' } });
const bloco = (id: string, ids: string[]) => ({ id, dados: { tipo: 'bloco', numero: '', objeto: '', itens: ids.map(item) } });

describe('itensDaBuscaPublica', () => {
  it('junta os registros de todos os blocos', () => {
    expect(itensDaBuscaPublica([bloco('bloco_000', ['a', 'b']), bloco('bloco_001', ['c'])]).map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });

  it('aceita o formato antigo (um documento por registro)', () => {
    expect(itensDaBuscaPublica([antigo('a'), antigo('b')])).toEqual([item('a'), item('b')]);
  });

  it('com blocos, ignora sobras do formato antigo', () => {
    expect(itensDaBuscaPublica([bloco('bloco_000', ['a']), antigo('a')]).map((i) => i.id)).toEqual(['a']);
  });

  it('coleção vazia', () => {
    expect(itensDaBuscaPublica([])).toEqual([]);
  });
});
