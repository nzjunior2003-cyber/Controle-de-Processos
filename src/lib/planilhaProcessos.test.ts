import { describe, expect, it } from 'vitest';
import {
  COLUNA,
  acharLinhaParaProcesso,
  montarValoresColunasProcesso,
  processoParaDadosPlanilha,
  proximoNumeroSequencial,
  SUBFASE_CONTRATADO,
} from './planilhaProcessos';

describe('montarValoresColunasProcesso', () => {
  it('monta os valores das colunas gerenciadas pelo app', () => {
    const valores = montarValoresColunasProcesso({
      numero_processo: '2026/1',
      objeto: 'Objeto',
      descricao: 'Observação qualquer',
      unidade_demandante: 'DTIC',
      natureza_despesa: 'SERVIÇO',
      fonte: 'TESOURO',
      valor_estimado: 1500.5,
      rito_processual: 'PREGÃO ELETRÔNICO',
      andamento: 'Em análise',
      data_entrada: new Date(2026, 0, 15).toISOString(),
      pca_id: 'pca-1',
    });

    expect(valores[COLUNA.N_PAE]).toBe('E-2026/1');
    expect(valores[COLUNA.OBJETO]).toBe('Objeto');
    expect(valores[COLUNA.OBSERVACAO]).toBe('Observação qualquer');
    expect(valores[COLUNA.SETOR_DEMANDANTE]).toBe('DTIC');
    expect(valores[COLUNA.NATUREZA_DESPESA]).toBe('SERVIÇO');
    expect(valores[COLUNA.FONTE]).toBe('TESOURO');
    expect(valores[COLUNA.V_ESTIMADO]).toBe('R$ 1.500,50');
    expect(valores[COLUNA.RITO_PROCESSUAL]).toBe('PREGÃO ELETRÔNICO');
    expect(valores[COLUNA.ANDAMENTO]).toBe('Em análise');
    expect(valores[COLUNA.DATA_ENTRADA]).toBe('15/01/2026');
    expect(valores[COLUNA.ANO_ENTRADA]).toBe('2026');
    expect(valores[COLUNA.PREVISAO_NO_PCA]).toBe('SIM');
  });

  it('marca "NÃO" na previsão do PCA quando não há vínculo', () => {
    const valores = montarValoresColunasProcesso({
      numero_processo: '2026/1',
      objeto: 'Objeto',
      unidade_demandante: 'DTIC',
    });
    expect(valores[COLUNA.PREVISAO_NO_PCA]).toBe('NÃO');
  });

  it('não duplica o prefixo "E-" se já vier com ele', () => {
    const valores = montarValoresColunasProcesso({
      numero_processo: 'E-2026/1',
      objeto: 'Objeto',
      unidade_demandante: 'DTIC',
    });
    expect(valores[COLUNA.N_PAE]).toBe('E-2026/1');
  });

  it('só grava a Subfase (coluna Q) quando informada, pra não apagar o que o RPA já preencheu', () => {
    const semSubfase = montarValoresColunasProcesso({
      numero_processo: '2026/1',
      objeto: 'Objeto',
      unidade_demandante: 'DTIC',
    });
    expect(semSubfase[COLUNA.SUBFASE_PROCESSO]).toBeUndefined();

    const comSubfase = montarValoresColunasProcesso({
      numero_processo: '2026/1',
      objeto: 'Objeto',
      unidade_demandante: 'DTIC',
      subfase_processo: SUBFASE_CONTRATADO,
    });
    expect(comSubfase[COLUNA.SUBFASE_PROCESSO]).toBe('CONTRATADO');
  });
});

describe('processoParaDadosPlanilha', () => {
  it('monta os dados pra sincronização a partir de um Processo do app', () => {
    const dados = processoParaDadosPlanilha({
      numero_processo: '2026/1',
      objeto: 'Objeto',
      descricao: 'Descrição',
      unidade_demandante: 'DTIC',
      natureza_despesa: 'SERVIÇO',
      fonte: 'TESOURO',
      valor_estimado: 100,
      rito_processual: 'PREGÃO ELETRÔNICO',
      andamento: 'Em análise',
      data_entrada: '2026-01-15T00:00:00.000Z',
      pca_id: 'pca-1',
    });

    expect(dados).toEqual({
      numero_processo: '2026/1',
      objeto: 'Objeto',
      descricao: 'Descrição',
      unidade_demandante: 'DTIC',
      natureza_despesa: 'SERVIÇO',
      fonte: 'TESOURO',
      valor_estimado: 100,
      rito_processual: 'PREGÃO ELETRÔNICO',
      andamento: 'Em análise',
      data_entrada: '2026-01-15T00:00:00.000Z',
      pca_id: 'pca-1',
    });
  });
});

describe('proximoNumeroSequencial', () => {
  it('soma 1 ao número anterior quando é numérico', () => {
    expect(proximoNumeroSequencial('156')).toBe('157');
  });

  it('recomeça em 1 quando não há número anterior válido', () => {
    expect(proximoNumeroSequencial(undefined)).toBe('1');
    expect(proximoNumeroSequencial('')).toBe('1');
    expect(proximoNumeroSequencial('abc')).toBe('1');
  });
});

describe('acharLinhaParaProcesso', () => {
  const linhas = [['p', 'N° PAE'], ['1', 'E-2026/1'], ['2', 'E-2026/2'], [], ['4', 'E-2026/4']];

  it('acha a linha que já tem o mesmo número (atualização)', () => {
    expect(acharLinhaParaProcesso(linhas, { numero_processo: 'E-2026/2' })).toEqual({ linha: 3, ehNova: false });
  });

  it('acha a primeira linha em branco quando o número não existe ainda', () => {
    expect(acharLinhaParaProcesso(linhas, { numero_processo: 'E-2026/999' })).toEqual({ linha: 4, ehNova: true });
  });

  it('usa a linha seguinte à última quando não há nenhuma linha em branco', () => {
    expect(acharLinhaParaProcesso(linhas.slice(0, 3), { numero_processo: 'E-2026/999' })).toEqual({ linha: 4, ehNova: true });
  });

  it.each(['2026/7', ' E-2026/7 ', 'E- 2026/7', 'E-2025/3 E-2026/7'])('reconhece a grafia "%s" e não cria outra linha', (celula) => {
    expect(acharLinhaParaProcesso([['p', 'N° PAE'], ['1', celula]], { numero_processo: '2026/7' })).toEqual({ linha: 2, ehNova: false });
  });

  it('não confunde com um PAE só vinculado nem com número parecido', () => {
    const outras = [['p', 'N° PAE'], ['1', 'E-2025/3 E-2026/7'], ['2', '2026/77']];
    expect(acharLinhaParaProcesso(outras, { numero_processo: '2025/3' }).ehNova).toBe(true);
  });

  it('PAE em mais de uma linha: vale o nº de ordem; sem ordem igual, a primeira', () => {
    const repetidas = [['p', 'N° PAE'], ['47', 'E- 2026/7'], ['187', 'E-2026/7']];
    expect(acharLinhaParaProcesso(repetidas, { numero_processo: '2026/7', ordem: 187 }).linha).toBe(3);
    expect(acharLinhaParaProcesso(repetidas, { numero_processo: '2026/7', ordem: 47 }).linha).toBe(2);
    expect(acharLinhaParaProcesso(repetidas, { numero_processo: '2026/7', ordem: 5 }).linha).toBe(2);
  });
});
