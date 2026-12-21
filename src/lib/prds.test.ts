import { describe, expect, it } from 'vitest';
import { chavePrd, exercicioDoPrd, listarPrdsDoContrato, normalizarPrd, prdDuplicado, prdEmUso, slugFonte, type FontesPrd } from './prds';

const vazio: FontesPrd = { prds: [], processos: [], empenhos: [], contratos: [{ id: 'c1', numero: '133/2024', empresa: 'WEBTRIP' }] };

describe('PRD: normalização e chave (número + fonte)', () => {
  it('normaliza variações do mesmo número', () => {
    expect(normalizarPrd('PRD 010/2026')).toBe('10/2026');
    expect(normalizarPrd(' 10 / 2026 ')).toBe('10/2026');
    expect(exercicioDoPrd('64/2026')).toBe(2026);
  });
  it('a chave inclui a fonte, sem diferenciar maiúsculas/espaços', () => {
    expect(chavePrd('PRD 10/2026', 'TESOURO')).toBe('10-2026-tesouro');
    expect(chavePrd('10/2026', 'Tesouro')).toBe('10-2026-tesouro');
    expect(chavePrd('10/2026', 'TED MPPA')).toBe('10-2026-tedmppa');
    expect(chavePrd('10/2026', 'FEBOM')).not.toBe(chavePrd('10/2026', 'TESOURO'));
    expect(slugFonte('TED MPPA')).toBe('tedmppa');
  });
  it('recusa texto sem número/ano ou sem fonte', () => {
    expect(normalizarPrd('sem número')).toBeNull();
    expect(chavePrd('', 'TESOURO')).toBeNull();
    expect(chavePrd('10/2026', '')).toBeNull();
  });
});

describe('PRD: trava contra duplicidade (mesmo número na mesma fonte)', () => {
  it('livre quando não existe em lugar nenhum', () => expect(prdDuplicado('10/2026', 'TESOURO', vazio)).toBeNull());
  it('barra PRD já registrado na MESMA fonte, escrito de outro jeito', () => {
    const f = { ...vazio, prds: [{ id: '10-2026-tesouro', numero: '10/2026', fonte: 'TESOURO', contratoId: 'c1' }] };
    expect(prdDuplicado('PRD 010/2026', 'Tesouro', f)).toMatch(/já está cadastrado \(contrato 133\/2024/);
  });
  it('MESMO número em fonte DIFERENTE é outro PRD (permitido)', () => {
    const f = { ...vazio, prds: [{ id: '10-2026-tesouro', numero: '10/2026', fonte: 'TESOURO', contratoId: 'c1' }] };
    expect(prdDuplicado('10/2026', 'FEBOM', f)).toBeNull();
  });
  it('barra PRD já digitado em outro processo da mesma fonte, mas não no próprio nem em outra fonte', () => {
    const f = { ...vazio, processos: [{ id: 'p1', numero_processo: '2026/1', prd: '10/2026', fonte: 'TESOURO' }] };
    expect(prdDuplicado('10/2026', 'TESOURO', f)).toMatch(/processo 2026\/1/);
    expect(prdDuplicado('10/2026', 'TESOURO', f, { ignorarProcessoId: 'p1' })).toBeNull();
    expect(prdDuplicado('10/2026', 'FEBOM', f)).toBeNull();
  });
  it('processo antigo sem fonte definida conta como possível duplicata', () => {
    const f = { ...vazio, processos: [{ id: 'p1', numero_processo: '2026/1', prd: '10/2026', fonte: 'A DEFINIR' }] };
    expect(prdDuplicado('10/2026', 'FEBOM', f)).toMatch(/processo 2026\/1/);
  });
  it('barra PRD de NE de origem antiga na mesma fonte, mas não a própria NE em edição', () => {
    const f = { ...vazio, empenhos: [{ id: 'e1', contratoId: 'c1', prd: '10/2026', fonte: 'FEBOM' }] };
    expect(prdDuplicado('10/2026', 'FEBOM', f)).toMatch(/contrato 133\/2024/);
    expect(prdDuplicado('10/2026', 'FEBOM', f, { ignorarEmpenhoId: 'e1' })).toBeNull();
    expect(prdDuplicado('10/2026', 'TESOURO', f)).toBeNull();
  });
  it('registro do próprio contrato/processo é o mesmo PRD, não duplicata', () => {
    const f = { ...vazio, prds: [{ id: '10-2026-tesouro', numero: '10/2026', fonte: 'TESOURO', contratoId: 'c1', processoId: 'p1' }] };
    expect(prdDuplicado('10/2026', 'TESOURO', f, { doContratoId: 'c1' })).toBeNull();
    expect(prdDuplicado('10/2026', 'TESOURO', f, { doProcessoId: 'p1' })).toBeNull();
    expect(prdDuplicado('10/2026', 'TESOURO', f, { doContratoId: 'c2', doProcessoId: 'p2' })).toMatch(/já está cadastrado/);
  });
  it('anos diferentes são PRDs diferentes', () => {
    const f = { ...vazio, prds: [{ id: '10-2025-tesouro', numero: '10/2025', fonte: 'TESOURO' }] };
    expect(prdDuplicado('10/2026', 'TESOURO', f)).toBeNull();
  });
});

describe('listarPrdsDoContrato', () => {
  const base = { prds: [] as never[], processos: [{ id: 'p1', prd: 'PRD 10/2026', fonte: 'TESOURO', valor_prd: 5000, prd_validade: '2027-01-01' }], empenhos: [{ id: 'e1', contratoId: 'c1', tipo: 'origem' as const, prd: '10/2026', prdValor: 1 }, { id: 'e2', contratoId: 'c1', tipo: 'origem' as const, prd: '64/2026' }], contratos: [{ id: 'c1', fonteRecurso: 'TESOURO' }] };
  it('junta o PRD do processo e os das NEs de origem, sem repetir o mesmo número na mesma fonte', () => {
    const l = listarPrdsDoContrato('c1', 'p1', base);
    expect(l.map((p) => p.numero)).toEqual(['10/2026', '64/2026']);
    expect(l.every((p) => p.origem === 'antigo')).toBe(true);
  });
  it('registro novo vem depois dos antigos e o antigo do mesmo número/fonte some', () => {
    const l = listarPrdsDoContrato('c1', 'p1', {
      ...base,
      prds: [{ id: '10-2026-tesouro', numero: '10/2026', fonte: 'TESOURO', exercicio: 2026, valor: 1, estimativo: true, contratoId: 'c1', criado_por: 'u', criado_em: '2026-02-01', atualizado_em: '' }, { id: '10-2026-febom', numero: '10/2026', fonte: 'FEBOM', exercicio: 2026, valor: 9, estimativo: false, contratoId: 'c1', criado_por: 'u', criado_em: '2026-03-01', atualizado_em: '' }],
    });
    expect(l.map((p) => `${p.numero} ${p.fonte ?? ''} ${p.origem}`)).toEqual(['64/2026 TESOURO antigo', '10/2026 TESOURO registro', '10/2026 FEBOM registro']);
  });
});

describe('PRD: exclusão protegida', () => {
  const ne = { contratoId: 'c1', tipo: 'origem' as const, prd: 'PRD 010/2026', numero: '2026NE001' };
  it('bloqueia quando uma NE de origem do contrato usa o PRD', () => {
    expect(prdEmUso({ numero: '10/2026', contratoId: 'c1' }, [ne])).toContain('2026NE001');
  });
  it('libera quando ninguém usa (outro número, outro contrato ou NE de reforço)', () => {
    expect(prdEmUso({ numero: '11/2026', contratoId: 'c1' }, [ne])).toBeNull();
    expect(prdEmUso({ numero: '10/2026', contratoId: 'c2' }, [ne])).toBeNull();
    expect(prdEmUso({ numero: '10/2026', contratoId: 'c1' }, [{ ...ne, tipo: 'reforco' as never }])).toBeNull();
    expect(prdEmUso({ numero: '10/2026' }, [ne])).toBeNull();
  });
});
