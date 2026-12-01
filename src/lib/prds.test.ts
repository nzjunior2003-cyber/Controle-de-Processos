import { describe, expect, it } from 'vitest';
import { chavePrd, exercicioDoPrd, normalizarPrd, prdDuplicado, type FontesPrd } from './prds';

const vazio: FontesPrd = { prds: [], processos: [], empenhos: [], contratos: [{ id: 'c1', numero: '133/2024', empresa: 'WEBTRIP' }] };

describe('PRD: normalização e chave', () => {
  it('normaliza variações do mesmo número', () => {
    expect(normalizarPrd('PRD 010/2026')).toBe('10/2026');
    expect(normalizarPrd(' 10 / 2026 ')).toBe('10/2026');
    expect(chavePrd('PRD 10/2026')).toBe('10-2026');
    expect(exercicioDoPrd('64/2026')).toBe(2026);
  });
  it('recusa texto sem número/ano', () => {
    expect(normalizarPrd('sem número')).toBeNull();
    expect(chavePrd('')).toBeNull();
  });
});

describe('PRD: trava contra duplicidade', () => {
  it('livre quando não existe em lugar nenhum', () => expect(prdDuplicado('10/2026', vazio)).toBeNull());
  it('barra PRD já registrado, mesmo escrito de outro jeito', () => {
    const f = { ...vazio, prds: [{ id: '10-2026', numero: '10/2026', contratoId: 'c1' }] };
    expect(prdDuplicado('PRD 010/2026', f)).toMatch(/já está cadastrado \(contrato 133\/2024/);
  });
  it('barra PRD que já está digitado em outro processo, mas não no próprio', () => {
    const f = { ...vazio, processos: [{ id: 'p1', numero_processo: '2026/1', prd: '10/2026' }] };
    expect(prdDuplicado('10/2026', f)).toMatch(/processo 2026\/1/);
    expect(prdDuplicado('10/2026', f, { ignorarProcessoId: 'p1' })).toBeNull();
  });
  it('barra PRD de NE de origem antiga, mas não da própria NE em edição', () => {
    const f = { ...vazio, empenhos: [{ id: 'e1', contratoId: 'c1', prd: '10/2026' }] };
    expect(prdDuplicado('10/2026', f)).toMatch(/contrato 133\/2024/);
    expect(prdDuplicado('10/2026', f, { ignorarEmpenhoId: 'e1' })).toBeNull();
  });
  it('registro do próprio contrato/processo é o mesmo PRD, não duplicata', () => {
    const f = { ...vazio, prds: [{ id: '10-2026', numero: '10/2026', contratoId: 'c1', processoId: 'p1' }] };
    expect(prdDuplicado('10/2026', f, { doContratoId: 'c1' })).toBeNull();
    expect(prdDuplicado('10/2026', f, { doProcessoId: 'p1' })).toBeNull();
    expect(prdDuplicado('10/2026', f, { doContratoId: 'c2', doProcessoId: 'p2' })).toMatch(/já está cadastrado/);
  });
  it('anos diferentes são PRDs diferentes', () => {
    const f = { ...vazio, prds: [{ id: '10-2025', numero: '10/2025' }] };
    expect(prdDuplicado('10/2026', f)).toBeNull();
  });
});
