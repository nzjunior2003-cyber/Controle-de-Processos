import { describe, expect, it } from 'vitest';
import { avaliarTrava, LIMITE_CARACTERES_ANDAMENTO, limiteMudancasDeAndamento } from './travaSincronizacao';

describe('avaliarTrava', () => {
  it('rodada normal passa', () => {
    expect(avaliarTrava({ totalProcessos: 195, andamentosAlterados: 5, maiorAndamento: 200 }).bloqueada).toBe(false);
  });

  it('limite é 25% dos processos, com piso de 20', () => {
    expect(limiteMudancasDeAndamento(195)).toBe(49);
    expect(limiteMudancasDeAndamento(40)).toBe(20);
    expect(limiteMudancasDeAndamento(0)).toBe(20);
  });

  it('bloqueia mudança em massa e explica o motivo', () => {
    const r = avaliarTrava({ totalProcessos: 195, andamentosAlterados: 50, maiorAndamento: 100 });
    expect(r.bloqueada).toBe(true);
    expect(r.motivo).toContain('50 processos');
    expect(avaliarTrava({ totalProcessos: 195, andamentosAlterados: 49, maiorAndamento: 100 }).bloqueada).toBe(false);
  });

  it('bloqueia andamento gigante', () => {
    const r = avaliarTrava({ totalProcessos: 195, andamentosAlterados: 1, maiorAndamento: LIMITE_CARACTERES_ANDAMENTO + 1 });
    expect(r.bloqueada).toBe(true);
    expect(avaliarTrava({ totalProcessos: 195, andamentosAlterados: 1, maiorAndamento: LIMITE_CARACTERES_ANDAMENTO }).bloqueada).toBe(false);
  });
});
