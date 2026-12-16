import { describe, expect, it } from 'vitest';
import { SEM_CATEGORIA, chaveNumeroContrato, contagemPorCategoria, filtrarPorCategoria, planejarCategorias } from './categoriasContratos';

const c = (id: string, numero: string, empresa = '', categoria?: string) => ({ id, numero, empresa, categoria });

describe('categorias de contratos', () => {
  it('normaliza o número ignorando zeros à esquerda', () => {
    expect(chaveNumeroContrato('045/2024')).toBe('45/2024');
    expect(chaveNumeroContrato('4º Termo Aditivo ao Contrato 021/2022/CBMPA')).toBe('21/2022');
    expect(chaveNumeroContrato('sem número')).toBeNull();
  });
  it('conta e filtra por categoria, incluindo "sem categoria"', () => {
    const lista = [c('1', '1/2025', '', 'Água Mineral'), c('2', '2/2025'), c('3', '3/2025', '', 'Água Mineral')];
    const n = contagemPorCategoria(lista);
    expect(n.total).toBe(3);
    expect(n['Água Mineral']).toBe(2);
    expect(n[SEM_CATEGORIA]).toBe(1);
    expect(filtrarPorCategoria(lista, '')).toHaveLength(3);
    expect(filtrarPorCategoria(lista, 'Água Mineral')).toHaveLength(2);
    expect(filtrarPorCategoria(lista, SEM_CATEGORIA).map((x) => x.id)).toEqual(['2']);
  });
  it('propõe só o que cruza com certeza e não mexe em quem já tem categoria', () => {
    const plano = planejarCategorias([
      c('a', '149/2024', 'Santa Rosa'),
      c('b', '045/2024', 'CS BRASIL FROTAS'),
      c('d', '149/2024', 'Outro', 'Higiene e Limpeza'),
      c('e', '777/2020', 'Qualquer'),
    ]);
    expect(plano.propostas).toEqual([
      { contratoId: 'a', numero: '149/2024', empresa: 'Santa Rosa', categoria: 'Água Mineral' },
      { contratoId: 'b', numero: '045/2024', empresa: 'CS BRASIL FROTAS', categoria: 'Locação de Veículos' },
    ]);
    expect(plano.jaCategorizados).toBe(1);
    expect(plano.ambiguos).toHaveLength(0);
  });
  it('separa números repetidos entre empresas pela razão social', () => {
    const plano = planejarCategorias([c('t', '021/2022', 'Ticket Soluções HDFGT'), c('p', '021/2022', 'Prime Consultoria'), c('x', '021/2022', 'Outra Empresa')]);
    expect(plano.propostas.map((p) => p.contratoId)).toEqual(['t', 'p']);
    expect(plano.ambiguos.map((a) => a.empresa)).toEqual(['Outra Empresa']);
  });
  it('030/2026: Ferraz vai para Mensais e HAIX/JOBE para EPIs', () => {
    const plano = planejarCategorias([c('f', '030/2026', 'S D da Silva Ferraz EPP'), c('h', '030/2026', 'JOBE LUV Indústria')]);
    expect(plano.propostas.map((p) => p.categoria)).toEqual(['Contratos Mensais', 'Entrega Única e EPIs']);
  });
});
