import { describe, expect, it } from 'vitest';
import type { PagamentoContrato } from '../types';
import { contratoCasaBusca, faturasNoAno, ordenarContratos } from './contratosFinanceiro';

const c = { numero: '133/2024', empresa: 'WEBTRIP AGÊNCIA DE VIAGENS', objeto: 'Emissão de passagem aérea', cnpj: '07.340.993/0001-90' };

describe('contratoCasaBusca', () => {
  it('sem texto, tudo passa', () => expect(contratoCasaBusca(c, '  ')).toBe(true));
  it('contrato, fornecedor e objeto, sem acento e sem diferenciar maiúsculas', () => {
    expect(contratoCasaBusca(c, '133/2024')).toBe(true);
    expect(contratoCasaBusca(c, 'webtrip')).toBe(true);
    expect(contratoCasaBusca(c, 'agencia viagens')).toBe(true);
    expect(contratoCasaBusca(c, 'passagem aerea')).toBe(true);
    expect(contratoCasaBusca(c, 'correios')).toBe(false);
  });
  it('CNPJ com ou sem pontuação, inteiro ou em parte', () => {
    expect(contratoCasaBusca(c, '07.340.993/0001-90')).toBe(true);
    expect(contratoCasaBusca(c, '07340993000190')).toBe(true);
    expect(contratoCasaBusca(c, '340993')).toBe(true);
    expect(contratoCasaBusca(c, '99999999')).toBe(false);
  });
});

describe('ordenarContratos e faturasNoAno', () => {
  it('ordena pelo número, não pelo texto', () => {
    expect(ordenarContratos([{ numero: '133/2024' }, { numero: '6/2023' }, { numero: '12/2024' }]).map((x) => x.numero)).toEqual(['6/2023', '12/2024', '133/2024']);
  });
  it('conta só as faturas do ano que não estão arquivadas', () => {
    const p = (extra: Partial<PagamentoContrato>) => ({ id: 'x', contratoId: 'c1', fonteRecurso: '', criado_em: '2026-01-01T00:00:00Z', atualizado_em: '', ...extra }) as PagamentoContrato;
    const lista = [p({ competencia: '2026-01' }), p({ competencia: '2026-02', status: 'arquivado' }), p({ competencia: '2025-12' }), p({ contratoId: 'c2', competencia: '2026-03' })];
    expect(faturasNoAno('c1', 2026, lista)).toBe(1);
  });
});
