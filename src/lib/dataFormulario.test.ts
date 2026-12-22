import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dataInputParaIso, paraDataInput } from './dataFormulario';
import { mudouAlemDoAndamento } from './planilhaProcessos';

describe('datas do formulário no fuso de Belém', () => {
  const fusoOriginal = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = 'America/Belem';
  });
  afterAll(() => {
    if (fusoOriginal === undefined) delete process.env.TZ;
    else process.env.TZ = fusoOriginal;
  });

  it('dia inalterado mantém o valor original; dia novo não escorrega', () => {
    const daPlanilha = '2026-10-13T03:00:00.000Z';
    expect(paraDataInput(daPlanilha)).toBe('2026-10-13');
    expect(dataInputParaIso('2026-10-13', daPlanilha)).toBe(daPlanilha);
    expect(paraDataInput(dataInputParaIso('2026-10-14', daPlanilha))).toBe('2026-10-14');
    expect(paraDataInput(undefined)).toBe('');
  });

  it('salvar só o andamento não conta como mudança de outra coluna', () => {
    const base = {
      numero_processo: '2026/1', objeto: 'Objeto', unidade_demandante: 'DAL', andamento: 'Antigo',
      data_entrada: '2026-10-13T03:00:00.000Z',
    };
    const salvo = { ...base, andamento: 'Novo', data_entrada: dataInputParaIso(paraDataInput(base.data_entrada), base.data_entrada) };
    expect(mudouAlemDoAndamento(base, salvo)).toBe(false);
    expect(mudouAlemDoAndamento(base, { ...salvo, objeto: 'Outro' })).toBe(true);
  });
});
