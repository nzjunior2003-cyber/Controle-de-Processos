import express from "express";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { decodificarCampos, montarConsulta, type Documento, type FonteDados, type Filtro } from "./firestoreRest";
import { criarRotasAgente } from "./rotas";
import { criarServicos } from "./servicos";
import { hashDoToken, identificarAgente, lerAgentes, tokenDoCabecalho } from "./tokens";

const HOJE = new Date(2026, 11, 16, 12);
const dados: Record<string, Documento[]> = {
  processos: [
    { id: 'p1', numero_processo: '2026/100', objeto: 'Aquisição de viaturas', unidade_demandante: 'DAL', status: 'Em andamento', etapaAtualId: 'E05', etapaConfirmadaEm: '2026-12-06T10:00:00Z', data_abertura: '2026-11-01' },
    { id: 'p2', numero_processo: '2026/101', objeto: 'Excluído', excluido: true },
  ],
  movimentacoes: [
    { id: 'm1', processo_id: 'p1', data_movimentacao: '2026-12-01', status_movimentacao: 'aprovado', observacao: 'ok' },
    { id: 'm2', processo_id: 'p1', data_movimentacao: '2026-12-05', status_movimentacao: 'pendente', observacao: 'aguarda' },
  ],
  contratos: [
    { id: 'c1', numero: '010/2025', pae: '2025/1', empresa: 'Alfa Ltda', cnpj: '11.222.333/0001-44', objeto: 'Limpeza', valorGlobal: 1000, saldoAtualFinanceiro: 700, fimVigencia: '2027-01-10', fiscalEmail: 'segredo@x.com' },
    { id: 'c2', numero: '011/2025', empresa: 'Beta SA', valorGlobal: 500, saldoAtualFinanceiro: 500, fimVigencia: '2028-01-01' },
  ],
  pagamentos: [
    { id: 'g1', contratoId: 'c1', valorTotal: 200, status: 'pago', competencia: '2026-03' },
    { id: 'g2', contratoId: 'c1', valorTotal: 100, status: 'pago', competencia: '2026-04' },
    { id: 'g3', contratoId: 'c1', valorTotal: 999, status: 'arquivado', competencia: '2026-04' },
  ],
  execucoes: [{ id: 'e1', contratoId: 'c1', valor: 50, saldoFinanceiroAbatido: false }],
  procedimentos: [{ id: 'a1', numero: '001/2026', vigenciaArp: '2027-02-01', fornecedorNome: 'Gama' }],
};
const fonte: FonteDados = {
  async consultar(colecao, filtros: Filtro[] = []) {
    return (dados[colecao] ?? []).filter((d) =>
      filtros.every((f) => {
        const v = d[f.campo];
        if (f.op === 'IGUAL') return v === f.valor;
        if (typeof v !== 'string') return false;
        return f.op === 'MAIOR_OU_IGUAL' ? v >= String(f.valor) : v <= String(f.valor);
      }),
    );
  },
};
const servicos = () => criarServicos(fonte, () => HOJE);

describe('serviços do agente', () => {
  it('processo: etapa, dias na etapa e movimentações recentes', async () => {
    const r = (await servicos().consultarProcesso({ pae: '2026/100' })) as { processos: Record<string, unknown>[] };
    expect(r.processos[0].etapa).toMatchObject({ id: 'E05' });
    expect(r.processos[0].diasNaEtapa).toBe(10);
    expect((r.processos[0].ultimasMovimentacoes as { data: string }[])[0].data).toBe('2026-12-05');
  });
  it('processo: busca por objeto e ignora excluídos', async () => {
    const r = (await servicos().consultarProcesso({ objeto: 'viaturas' })) as { total: number };
    expect(r.total).toBe(1);
    expect(((await servicos().consultarProcesso({ objeto: 'excluído' })) as { total: number }).total).toBe(0);
  });
  it('saldo: totais sem contar arquivados, e não vaza e-mail', async () => {
    const r = (await servicos().saldoContrato({ busca: 'alfa' })) as { contratos: Record<string, unknown>[] };
    expect(r.contratos[0]).toMatchObject({ valorGlobal: 1000, totalPago: 300, aPagar: 50, saldoAtual: 700 });
    expect(JSON.stringify(r)).not.toContain('segredo');
  });
  it('saldo: acha por CNPJ', async () => {
    expect(((await servicos().saldoContrato({ busca: '11222333000144' })) as { total: number }).total).toBe(1);
  });
  it('vigências: janela e situação, contratos e ARPs', async () => {
    const r = (await servicos().vigencias({ dias: 60 })) as { vigencias: { tipo: string; situacao: string }[] };
    expect(r.vigencias.map((v) => v.tipo)).toEqual(['contrato', 'ARP']);
    expect(r.vigencias[0].situacao).toBe('Vence em 25 dias');
  });
  it('valores pagos: total e por mês, filtrando o ano', async () => {
    const r = (await servicos().valoresPagos({ contrato: '010/2025', ano: 2026 })) as { totalPago: number; porMes: Record<string, number> };
    expect(r.totalPago).toBe(300);
    expect(r.porMes).toEqual({ '2026-03': 200, '2026-04': 100 });
    expect(((await servicos().valoresPagos({ contrato: '010/2025', ano: 2025 })) as { totalPago: number }).totalPago).toBe(0);
  });
  it('valores pagos: busca ambígua ou inexistente devolve erro claro', async () => {
    expect(await servicos().valoresPagos({ contrato: 'zzz' })).toMatchObject({ erro: 'Contrato não encontrado.' });
    expect(await servicos().valoresPagos({ contrato: '/2025' })).toMatchObject({ erro: expect.stringContaining('Mais de um') });
  });
});

describe('Firestore REST', () => {
  it('decodifica os tipos do Firestore', () => {
    expect(decodificarCampos({ a: { stringValue: 'x' }, b: { integerValue: '5' }, c: { mapValue: { fields: { d: { booleanValue: true } } } }, e: { arrayValue: { values: [{ doubleValue: 1.5 }] } } }))
      .toEqual({ a: 'x', b: 5, c: { d: true }, e: [1.5] });
  });
  it('só consulta coleções da lista fechada', () => {
    expect(() => montarConsulta('usuarios')).toThrow();
    expect(() => montarConsulta('matriculas')).toThrow();
    expect(montarConsulta('contratos', [{ campo: 'x', op: 'IGUAL', valor: 1 }])).toHaveProperty('structuredQuery.where.fieldFilter');
  });
});

describe('tokens', () => {
  const agentes = [{ nome: 'rosinha', hash: hashDoToken('agt_segredo') }];
  it('identifica só o token certo', () => {
    expect(identificarAgente('agt_segredo', agentes)?.nome).toBe('rosinha');
    expect(identificarAgente('agt_outro', agentes)).toBeNull();
    expect(identificarAgente('', agentes)).toBeNull();
  });
  it('ignora configuração malformada', () => {
    expect(lerAgentes('lixo')).toEqual([]);
    expect(lerAgentes('[{"nome":"a","hash":"curto"}]')).toEqual([]);
  });
  it('lê o cabeçalho Bearer', () => {
    expect(tokenDoCabecalho('Bearer abc')).toBe('abc');
    expect(tokenDoCabecalho('Basic abc')).toBe('');
  });
});

describe('rotas', () => {
  async function subir(fonteUsada: FonteDados | null) {
    const app = express();
    app.use(express.json());
    app.get('/api/health', (_q, r) => r.json({ ok: true }));
    app.use(criarRotasAgente({ fonte: fonteUsada, agentes: [{ nome: 'rosinha', hash: hashDoToken('tok') }] }));
    const srv = app.listen(0);
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    return { url, fechar: () => srv.close() };
  }
  const post = (url: string, corpo: unknown, token?: string) =>
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(corpo) });

  it('não interfere nas outras rotas e exige token nas do agente', async () => {
    const s = await subir(fonte);
    expect((await fetch(`${s.url}/api/health`)).status).toBe(200);
    expect((await post(`${s.url}/api/agente/saldo_contrato`, { busca: 'alfa' })).status).toBe(401);
    expect((await post(`${s.url}/api/agente/saldo_contrato`, { busca: 'alfa' }, 'errado')).status).toBe(401);
    expect((await post(`${s.url}/mcp`, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).status).toBe(401);
    s.fechar();
  });
  it('REST responde com token válido; ferramenta desconhecida dá 404', async () => {
    const s = await subir(fonte);
    const r = await post(`${s.url}/api/agente/saldo_contrato`, { busca: 'alfa' }, 'tok');
    expect(r.status).toBe(200);
    expect(((await r.json()) as { contratos: unknown[] }).contratos).toHaveLength(1);
    expect((await post(`${s.url}/api/agente/apagar_tudo`, {}, 'tok')).status).toBe(404);
    s.fechar();
  });
  it('MCP: initialize, tools/list e tools/call', async () => {
    const s = await subir(fonte);
    const init = (await (await post(`${s.url}/mcp`, { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, 'tok')).json()) as { result: { serverInfo: { name: string } } };
    expect(init.result.serverInfo.name).toBe('controle-de-processos');
    const lista = (await (await post(`${s.url}/mcp`, { jsonrpc: '2.0', id: 2, method: 'tools/list' }, 'tok')).json()) as { result: { tools: { name: string }[] } };
    expect(lista.result.tools.map((t) => t.name)).toEqual(['consultar_processo', 'saldo_contrato', 'vigencias', 'valores_pagos']);
    const chamada = (await (await post(`${s.url}/mcp`, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'vigencias', arguments: { dias: 60 } } }, 'tok')).json()) as { result: { content: { text: string }[] } };
    expect(JSON.parse(chamada.result.content[0].text).total).toBe(2);
    expect((await post(`${s.url}/mcp`, { jsonrpc: '2.0', method: 'notifications/initialized' }, 'tok')).status).toBe(202);
    s.fechar();
  });
  it('sem credencial do Firestore responde 503', async () => {
    const s = await subir(null);
    expect((await post(`${s.url}/api/agente/vigencias`, {}, 'tok')).status).toBe(503);
    s.fechar();
  });
});
