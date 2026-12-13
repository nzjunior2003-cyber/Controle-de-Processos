import { describe, expect, it } from 'vitest';
import type { Contrato, Empenho, PagamentoContrato, ProcedimentoLicitatorio, ProcessoSancionatorio } from '../types';
import type { ExecucaoContrato, Ocorrencia } from './contratos';
import {
  contratoEmExecucao,
  execucaoPorFonte,
  linhaCasaBusca,
  linhasContratosEmExecucao,
  maioresContratos,
  pagamentosPorMes,
  resumoAtas,
  resumoContratos,
  resumoFiscalizacao,
  sancionatorioEmCurso,
  vencidosSemEncerramento,
  vencimentosPorMes,
  type DadosPainelContratos,
} from './painelContratos';

const HOJE = new Date('2026-12-13T12:00:00Z');

const contrato = (extra: Partial<Contrato>): Contrato => ({
  id: 'c',
  pae: '',
  numero: '1/2026',
  objeto: 'Objeto',
  empresa: 'Empresa',
  valorGlobal: 1000,
  saldoInicialFinanceiro: 1000,
  saldoAtualFinanceiro: 1000,
  inicioVigencia: '2026-01-01',
  fimVigencia: '2027-12-31',
  fiscalTitular: 'CAP QOBM FULANO',
  fonteRecurso: 'TESOURO',
  ...extra,
});

const pagamento = (extra: Partial<PagamentoContrato>): PagamentoContrato =>
  ({ id: 'p', contratoId: 'c', fonteRecurso: 'TESOURO', criado_em: '2026-01-01T00:00:00Z', atualizado_em: '', ...extra }) as PagamentoContrato;

const empenho = (extra: Partial<Empenho>): Empenho =>
  ({ id: 'e', contratoId: 'c', exercicio: 2026, tipo: 'origem', numero: '1', valor: 0, criado_em: '', atualizado_em: '', ...extra }) as Empenho;

const vazio: DadosPainelContratos = {
  contratos: [],
  execucoes: [],
  ocorrencias: [],
  pagamentos: [],
  empenhos: [],
  procedimentos: [],
  processos: [],
  sancionatorios: [],
};

describe('contratos em execução', () => {
  it('fica de fora o concluído, o vencido e o sem data de fim', () => {
    expect(contratoEmExecucao(contrato({}), HOJE)).toBe(true);
    expect(contratoEmExecucao(contrato({ concluido: true }), HOJE)).toBe(false);
    expect(contratoEmExecucao(contrato({ fimVigencia: '2026-12-01' }), HOJE)).toBe(false);
    expect(contratoEmExecucao(contrato({ fimVigencia: '' }), HOJE)).toBe(false);
  });

  it('vencido sem marcar como concluído vira pendência à parte', () => {
    const lista = [contrato({ id: 'a', fimVigencia: '2026-11-30' }), contrato({ id: 'b', fimVigencia: '2026-11-30', concluido: true }), contrato({ id: 'c' })];
    expect(vencidosSemEncerramento(lista, HOJE).map((c) => c.id)).toEqual(['a']);
  });

  it('calcula executado, saldo, a pagar e pago no ano, ordenando pelo vencimento', () => {
    const dados: DadosPainelContratos = {
      ...vazio,
      contratos: [
        contrato({ id: 'longe', numero: '2/2026', fimVigencia: '2027-10-01' }),
        contrato({ id: 'perto', numero: '3/2026', fimVigencia: '2027-01-10', valorGlobal: 1000, saldoAtualFinanceiro: 600 }),
      ],
      empenhos: [empenho({ contratoId: 'perto', valor: 1000 }), empenho({ id: 'e2', contratoId: 'longe', valor: 1000 })],
      execucoes: [{ id: 'nf1', contratoId: 'perto', nf: '10', data: '2026-12-01', valor: 150, saldoFinanceiroAbatido: false }] as ExecucaoContrato[],
      pagamentos: [
        pagamento({ id: 'p1', contratoId: 'perto', status: 'pago', valorTotal: 400, competencia: '2026-11', empenhoIds: ['e'] }),
        pagamento({ id: 'p2', contratoId: 'perto', status: 'pago', valorTotal: 999, competencia: '2025-12' }),
      ],
    };
    const linhas = linhasContratosEmExecucao(dados, HOJE);
    expect(linhas.map((l) => l.id)).toEqual(['perto', 'longe']);
    const [perto] = linhas;
    expect(perto.executado).toBe(400);
    expect(perto.percentualExecutado).toBe(40);
    expect(perto.saldoFinanceiro).toBe(600);
    expect(perto.aPagar).toBe(150);
    expect(perto.pagoNoAno).toBe(400);
    expect(perto.pendencias).toEqual(['vence90']);
  });

  it('marca saldo baixo, sem fiscal, sem NE no ano, falta de reforço e empresa com sancionatório em curso', () => {
    const dados: DadosPainelContratos = {
      ...vazio,
      contratos: [
        contrato({ id: 'a', empresa: 'Alfa Ltda', saldoAtualFinanceiro: 150, fiscalTitular: '' }),
        contrato({ id: 'b', empresa: 'Beta S.A.' }),
        contrato({ id: 'c', empresa: 'Gama' }),
      ],
      empenhos: [empenho({ id: 'eb', contratoId: 'b', valor: 100 }), empenho({ id: 'ec', contratoId: 'c', valor: 1000 }), empenho({ id: 'velho', contratoId: 'a', exercicio: 2025, valor: 1000 })],
      pagamentos: [pagamento({ contratoId: 'b', status: 'em_tramitacao', valorTotal: 300, empenhoIds: ['eb'] })],
      sancionatorios: [
        { id: 's1', processo: '1', empresa: 'ALFA LTDA', motivo: 'atraso', fase: 'Instrução', dataAbertura: '' },
        { id: 's2', processo: '2', empresa: 'Gama', motivo: 'atraso', fase: 'Arquivado', dataAbertura: '' },
      ] as ProcessoSancionatorio[],
    };
    const porId = Object.fromEntries(linhasContratosEmExecucao(dados, HOJE).map((l) => [l.id, l.pendencias]));
    expect(porId.a).toEqual(['saldoBaixo', 'semFiscal', 'semEmpenho', 'sancionatorio']);
    expect(porId.b).toEqual(['faltaReforco']);
    expect(porId.c).toEqual([]);
  });

  it('nome de fiscal que é número ou data não conta como fiscal', () => {
    const [linha] = linhasContratosEmExecucao({ ...vazio, contratos: [contrato({ fiscalTitular: '12/03/2026' })] }, HOJE);
    expect(linha.fiscalTitular).toBe('');
    expect(linha.pendencias).toContain('semFiscal');
  });
});

describe('sancionatorioEmCurso', () => {
  it('fase de encerramento não conta', () => {
    expect(sancionatorioEmCurso({ fase: 'Em instrução' })).toBe(true);
    expect(sancionatorioEmCurso({ fase: 'Concluído' })).toBe(false);
    expect(sancionatorioEmCurso({ fase: 'ENCERRADO' })).toBe(false);
  });
});

describe('resumoContratos', () => {
  it('soma os totais e conta as pendências e as faturas em tramitação', () => {
    const dados: DadosPainelContratos = {
      ...vazio,
      contratos: [
        contrato({ id: 'a', empresa: 'Alfa', valorGlobal: 1000, saldoAtualFinanceiro: 100 }),
        contrato({ id: 'b', empresa: 'alfa', valorGlobal: 3000, saldoAtualFinanceiro: 3000 }),
        contrato({ id: 'x', concluido: true }),
      ],
      pagamentos: [
        pagamento({ id: 'p1', contratoId: 'a', status: 'em_tramitacao', valorTotal: 50 }),
        pagamento({ id: 'p2', contratoId: 'x', status: 'em_tramitacao', valorTotal: 70 }),
      ],
    };
    const linhas = linhasContratosEmExecucao(dados, HOJE);
    const r = resumoContratos(linhas, dados.pagamentos);
    expect(r.quantidade).toBe(2);
    expect(r.empresas).toBe(1);
    expect(r.valorGlobal).toBe(4000);
    expect(r.executado).toBe(900);
    expect(r.percentualExecutado).toBeCloseTo(22.5);
    expect(r.saldo).toBe(3100);
    expect(r.faturasEmTramitacao).toBe(1);
    expect(r.valorEmTramitacao).toBe(50);
    expect(r.porPendencia.saldoBaixo).toBe(1);
    expect(r.porPendencia.semEmpenho).toBe(2);
  });
});

describe('resumoFiscalizacao', () => {
  it('conta NFs e ocorrências recentes só dos contratos em execução e aponta fiscal acima do limite', () => {
    const contratos = ['a', 'b', 'c', 'd'].map((id) => contrato({ id, numero: `${id}/2026`, fiscalTitular: id === 'd' ? 'Beltrano' : 'Fulano (91 9999-0000)' }));
    const linhas = linhasContratosEmExecucao({ ...vazio, contratos: [...contratos, contrato({ id: 'fim', concluido: true })] }, HOJE);
    const execucoes = [
      { id: 'n1', contratoId: 'a', nf: '1', data: '2026-12-01', valor: 100 },
      { id: 'n2', contratoId: 'a', nf: '2', data: '2026-10-01', valor: 100 },
      { id: 'n3', contratoId: 'fim', nf: '3', data: '2026-12-01', valor: 100 },
    ] as ExecucaoContrato[];
    const ocorrencias = [
      { id: 'o1', contratoId: 'b', descricao: 'Atraso', data: '2026-12-10', registradoPorId: '', registradoPorNome: '', tipo: 'OCORRENCIA' },
      { id: 'o2', contratoId: 'c', descricao: 'Aditivo de prazo', data: '2026-10-20', registradoPorId: '', registradoPorNome: '', tipo: 'ADITIVO' },
    ] as Ocorrencia[];
    const r = resumoFiscalizacao(linhas, execucoes, ocorrencias, HOJE);
    expect(r.nfsLancadas30d).toBe(1);
    expect(r.valorNfs30d).toBe(100);
    expect(r.ocorrencias30d).toBe(1);
    expect(r.solicitacoesAditivo90d).toBe(1);
    expect(r.fiscais).toBe(2);
    expect(r.fiscaisAcimaDoLimite).toEqual([]);
    expect(r.ultimasOcorrencias.map((o) => o.id)).toEqual(['o1', 'o2']);
    expect(r.ultimasOcorrencias[0].contrato).toBe('b/2026 — Empresa');

    const comQuatro = linhasContratosEmExecucao({ ...vazio, contratos: ['a', 'b', 'c', 'd'].map((id) => contrato({ id, fiscalTitular: 'Fulano' })) }, HOJE);
    expect(resumoFiscalizacao(comQuatro, [], [], HOJE).fiscaisAcimaDoLimite).toEqual([{ nome: 'Fulano', contratos: 4 }]);
  });
});

describe('resumoAtas', () => {
  it('só atas vigentes cadastradas à mão, com saldo e as que vencem em 90 dias', () => {
    const ata = (extra: Partial<ProcedimentoLicitatorio>) =>
      ({ id: 'ata', pae: '', numero: 'ARP 1/2026', modalidade: 'Adesão', objeto: 'Pneus', fase: '', dataPublicacao: '', previsaoAbertura: '', valorHomologado: 'R$ 10.000,00', vigenciaArp: '2027-01-20', ...extra }) as ProcedimentoLicitatorio;
    const procedimentos = [
      ata({}),
      ata({ id: 'longe', vigenciaArp: '2027-11-01', valorHomologado: 'R$ 5.000,00' }),
      ata({ id: 'vencida', vigenciaArp: '2026-11-01' }),
      ata({ id: 'auto', isAuto: true }),
      ata({ id: 'pregao', modalidade: 'Pregão Eletrônico', registroPrecos: false }),
    ];
    const contratos = [contrato({ id: 'k', arpId: 'ata', valorGlobal: 4000 })];
    const r = resumoAtas({ procedimentos, contratos, processos: [] }, HOJE);
    expect(r.vigentes).toBe(2);
    expect(r.registrado).toBe(15000);
    expect(r.utilizado).toBe(4000);
    expect(r.saldo).toBe(11000);
    expect(r.vencendo90d.map((a) => a.id)).toEqual(['ata']);
  });
});

describe('gráficos', () => {
  const linhas = linhasContratosEmExecucao(
    {
      ...vazio,
      contratos: [
        contrato({ id: 'a', numero: '1/2026', empresa: 'Alfa', fimVigencia: '2026-12-20', valorGlobal: 1000, saldoAtualFinanceiro: 200, fonteRecurso: 'FEBOM' }),
        contrato({ id: 'b', numero: '2/2026', empresa: 'Beta', fimVigencia: '2027-03-15', valorGlobal: 5000, saldoAtualFinanceiro: 5000, fonteRecurso: 'TESOURO' }),
        contrato({ id: 'c', numero: '3/2026', empresa: 'Gama', fimVigencia: '2028-03-15', valorGlobal: 2000, saldoAtualFinanceiro: 1000, fonteRecurso: '' }),
      ],
    },
    HOJE,
  );

  it('vencimentos nos próximos 12 meses, a partir do mês atual', () => {
    const v = vencimentosPorMes(linhas, HOJE);
    expect(v).toHaveLength(12);
    expect(v[0]).toMatchObject({ mes: '2026-12', Contratos: 1, Valor: 1000 });
    expect(v[3]).toMatchObject({ mes: '2027-03', Contratos: 1, Valor: 5000 });
    expect(v.reduce((acc, m) => acc + m.Contratos, 0)).toBe(2);
  });

  it('contrato que vence no dia 1º conta no próprio mês', () => {
    const [linha] = linhasContratosEmExecucao({ ...vazio, contratos: [contrato({ fimVigencia: '2027-02-01' })] }, HOJE);
    expect(vencimentosPorMes([linha], HOJE)[2]).toMatchObject({ mes: '2027-02', Contratos: 1 });
  });

  it('faturas por mês nos últimos 12 meses, separando pago e em tramitação', () => {
    const pagamentos = [
      pagamento({ id: '1', contratoId: 'a', status: 'pago', valorTotal: 100, competencia: '2026-12' }),
      pagamento({ id: '2', contratoId: 'a', status: 'em_tramitacao', valorTotal: 40, competencia: '2026-12' }),
      pagamento({ id: '3', contratoId: 'a', status: 'arquivado', valorTotal: 999, competencia: '2026-12' }),
      pagamento({ id: '4', contratoId: 'b', status: 'pago', valorTotal: 70, competencia: '2026-01' }),
      pagamento({ id: '5', contratoId: 'b', status: 'pago', valorTotal: 70, competencia: '2025-11' }),
      pagamento({ id: '6', contratoId: 'outro', status: 'pago', valorTotal: 70, competencia: '2026-12' }),
    ];
    const m = pagamentosPorMes(linhas, pagamentos, HOJE);
    expect(m).toHaveLength(12);
    expect(m[0]).toMatchObject({ mes: '2026-01', Pago: 70 });
    expect(m[11]).toMatchObject({ mes: '2026-12', Pago: 100, 'Em tramitação': 40 });
  });

  it('execução por fonte e maiores contratos', () => {
    expect(execucaoPorFonte(linhas)).toEqual([
      { fonte: 'TESOURO', Executado: 0, Saldo: 5000 },
      { fonte: 'Não informado', Executado: 1000, Saldo: 1000 },
      { fonte: 'FEBOM', Executado: 800, Saldo: 200 },
    ]);
    expect(maioresContratos(linhas, 2).map((m) => m.nome)).toEqual(['2/2026 Beta', '3/2026 Gama']);
  });

  it('busca da tabela sem acento', () => {
    expect(linhaCasaBusca({ numero: '1/2026', empresa: 'Construtora Pará', objeto: 'Reforma', fiscalTitular: 'Fulano' }, 'construtora para')).toBe(true);
    expect(linhaCasaBusca({ numero: '1/2026', empresa: 'Construtora Pará', objeto: 'Reforma', fiscalTitular: 'Fulano' }, 'pneu')).toBe(false);
  });
});
