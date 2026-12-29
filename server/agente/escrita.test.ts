import express from "express";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { nomeDoAgente } from "../../src/lib/agentes";
import { RITOS_CANONICOS } from "../../src/lib/ritosProcessuais";
import { criarServicosEscrita, ErroDePedido } from "./escrita";
import { ErroConflito, montarGravacao, type FonteEscrita, type ProcessoLido, type RegistroAuditoria } from "./escritaRest";
import type { Documento, FonteDados } from "./firestoreRest";
import { criarRotasAgente } from "./rotas";
import { hashDoToken, podeGravar } from "./tokens";

const AGORA = new Date("2026-12-22T14:00:00Z");
const RITO = Object.keys(RITOS_CANONICOS)[0];

function montar(processos: Documento[], opcoes: { conflito?: boolean } = {}) {
  const gravados: { id: string; campos: Record<string, unknown>; auditoria: RegistroAuditoria }[] = [];
  const fonte: FonteEscrita = {
    buscarProcessos: async (numeros) =>
      processos.filter((p) => numeros.includes(p.numero_processo as string)).map((dados) => ({ dados, versao: "v1" })),
    ajustesRito: async () => [],
    gravar: async (p, campos, auditoria) => {
      if (opcoes.conflito) throw new ErroConflito("x");
      gravados.push({ id: p.dados.id, campos, auditoria });
    },
    buscar: async () => [],
    gravarJunto: async () => {},
  };
  const s = criarServicosEscrita(fonte, () => AGORA, async () => ({ [RITO]: ["DFD", "Termo de Referência", "Parecer Jurídico"] }));
  return { s, gravados, fonte };
}
const base = (extra: Partial<Documento> = {}): Documento => ({
  id: "p1", numero_processo: "2026/100", objeto: "Viaturas", ordem: 7, andamento: "Em análise",
  ritoProcessual: "pregao", rito_processual: RITO, etapaAtualId: "E07", etapaConfirmadaEm: "2026-12-01T12:00:00Z", ...extra,
});

describe("registrar_andamento", () => {
  it("grava só andamento e controle, com auditoria em nome do agente", async () => {
    const { s, gravados } = montar([base()]);
    const r = await s.registrarAndamento("rosinha", { pae: "2026/100", andamento: "  Enviado\nao  jurídico " });
    expect(r).toMatchObject({ gravado: true, antes: { andamento: "Em análise" }, depois: { andamento: "Enviado ao jurídico" } });
    expect(gravados[0].campos).toEqual({
      andamento: "Enviado ao jurídico", andamento_editado_em: AGORA.toISOString(), atualizado_em: AGORA.toISOString(),
    });
    expect(gravados[0].auditoria).toMatchObject({ usuarioId: "agente:rosinha", usuarioNome: "Rosinha (agente)" });
    expect(gravados[0].auditoria.resumo).toContain("Em análise -> Enviado ao jurídico");
  });
  it("simular não grava; texto igual não grava", async () => {
    const { s, gravados } = montar([base()]);
    expect(await s.registrarAndamento("a", { pae: "2026/100", andamento: "Novo", simular: true })).toMatchObject({ gravado: false, simulacao: true });
    expect(await s.registrarAndamento("a", { pae: "2026/100", andamento: "Em análise" })).toMatchObject({ gravado: false });
    expect(gravados).toHaveLength(0);
  });
  it("recusa texto vazio, gigante ou com cara de fórmula", async () => {
    const { s } = montar([base()]);
    for (const andamento of ["  ", "x".repeat(1501), "=IMPORTXML(1)", 5, undefined]) {
      await expect(s.registrarAndamento("a", { pae: "2026/100", andamento })).rejects.toBeInstanceOf(ErroDePedido);
    }
  });
  it("PAE com prefixo E-, inexistente, excluído e repetido", async () => {
    const { s, gravados } = montar([base(), base({ id: "x", numero_processo: "2026/200", excluido: true }), base({ id: "r1", numero_processo: "2026/300", ordem: 1 }), base({ id: "r2", numero_processo: "2026/300", ordem: 2 })]);
    expect(await s.registrarAndamento("a", { pae: "E-2026/100", andamento: "Novo" })).toMatchObject({ gravado: true });
    await expect(s.registrarAndamento("a", { pae: "2026/999", andamento: "Novo" })).rejects.toThrow("não encontrado");
    await expect(s.registrarAndamento("a", { pae: "2026/200", andamento: "Novo" })).rejects.toThrow("não encontrado");
    await expect(s.registrarAndamento("a", { pae: "2026/300", andamento: "Novo" })).rejects.toThrow("ordem");
    await s.registrarAndamento("a", { pae: "2026/300", ordem: 2, andamento: "Novo" });
    expect(gravados.map((g) => g.id)).toEqual(["p1", "r2"]);
  });
  it("processo alterado no meio: avisa e não conta como gravado", async () => {
    const { s } = montar([base()], { conflito: true });
    await expect(s.registrarAndamento("a", { pae: "2026/100", andamento: "Novo" })).rejects.toThrow("alterado por outra pessoa");
  });
  it("limita as gravações por hora, por agente", async () => {
    const { s } = montar([base()]);
    for (let i = 0; i < 300; i++) await s.registrarAndamento("a", { pae: "2026/100", andamento: `n${i}` });
    await expect(s.registrarAndamento("a", { pae: "2026/100", andamento: "mais" })).rejects.toThrow("Limite");
    expect(await s.registrarAndamento("b", { pae: "2026/100", andamento: "mais" })).toMatchObject({ gravado: true });
  });
});

describe("mover_etapa", () => {
  it("avança para a próxima do fluxo e fecha a etapa anterior no histórico", async () => {
    const { s, gravados } = montar([base()]);
    await s.moverEtapa("rosinha", { pae: "2026/100", etapa: "e08" });
    expect(gravados[0].campos).toMatchObject({ etapaAtualId: "E08", etapaConfirmadaPor: "agente:rosinha" });
    expect(gravados[0].campos.historicoEtapas).toMatchObject([
      { etapaId: "E07", fim: AGORA.toISOString() }, { etapaId: "E08", inicio: AGORA.toISOString() },
    ]);
  });
  it("pular ou voltar exige motivo, que vai para a auditoria", async () => {
    const { s, gravados } = montar([base()]);
    await expect(s.moverEtapa("a", { pae: "2026/100", etapa: "E12" })).rejects.toThrow("motivo");
    await expect(s.moverEtapa("a", { pae: "2026/100", etapa: "E05", motivo: "ok" })).rejects.toThrow("motivo");
    expect(gravados).toHaveLength(0);
    await s.moverEtapa("a", { pae: "2026/100", etapa: "E12", motivo: "PAE já tramitou para o setor" });
    expect(gravados[0].auditoria.resumo).toContain("PAE já tramitou para o setor");
  });
  it("etapa inválida, igual à atual e datas impossíveis", async () => {
    const { s } = montar([base()]);
    await expect(s.moverEtapa("a", { pae: "2026/100", etapa: "E99" })).rejects.toThrow("E01 a E35");
    expect(await s.moverEtapa("a", { pae: "2026/100", etapa: "E07" })).toMatchObject({ gravado: false });
    for (const data_chegada of ["22/12/2026", "2026-02-31", "2026-12-25", "2026-11-01"]) {
      await expect(s.moverEtapa("a", { pae: "2026/100", etapa: "E08", data_chegada })).rejects.toBeInstanceOf(ErroDePedido);
    }
    expect(await s.moverEtapa("a", { pae: "2026/100", etapa: "E08", data_chegada: "2026-12-22" })).toMatchObject({ gravado: true });
  });
});

describe("marcar_checklist", () => {
  it("acrescenta sem desmarcar e aceita diferença de acento", async () => {
    const { s, gravados } = montar([base({ checklist_rito: ["DFD"] })]);
    expect(await s.marcarChecklist("a", { pae: "2026/100", itens: ["dfd", "termo de referencia"] })).toMatchObject({ marcadosAgora: ["Termo de Referência"], faltando: ["Parecer Jurídico"] });
    expect(gravados[0].campos.checklist_rito).toEqual(["DFD", "Termo de Referência"]);
  });
  it("item desconhecido: nada é marcado", async () => {
    const { s, gravados } = montar([base()]);
    await expect(s.marcarChecklist("a", { pae: "2026/100", itens: ["DFD", "Inventado"] })).rejects.toThrow("não existem");
    expect(gravados).toHaveLength(0);
  });
});

describe("preencher_campos_vazios", () => {
  it("preenche vazios (0 e A DEFINIR contam como vazio)", async () => {
    const { s, gravados } = montar([base({ valor_estimado: 0, fonte: "A DEFINIR" })]);
    await s.preencherCamposVazios("a", { pae: "2026/100", campos: { valor_estimado: 1500.755, fonte: "tesouro", necessitaDotacao: false } });
    expect(gravados[0].campos).toMatchObject({ valor_estimado: 1500.76, fonte: "TESOURO", necessitaDotacao: false });
  });
  it("nunca troca valor existente nem aceita campo fora da lista", async () => {
    const { s, gravados } = montar([base({ fonte: "FEBOM", necessitaDotacao: false })]);
    const tentar = (campos: unknown) => s.preencherCamposVazios("a", { pae: "2026/100", campos });
    await expect(tentar({ fonte: "TESOURO", descricao: "x" })).rejects.toThrow("já têm valor");
    await expect(tentar({ necessitaDotacao: true })).rejects.toThrow("já têm valor");
    for (const campos of [{ status: "concluido" }, { excluido: true }, { constructor: "x" }, { fonte: "Inventada" }, { valor_estimado: -1 }, {}, []]) {
      await expect(tentar(campos)).rejects.toBeInstanceOf(ErroDePedido);
    }
    expect(gravados).toHaveLength(0);
  });
});

describe("montarGravacao", () => {
  const lido: ProcessoLido = { dados: { id: "p1" }, versao: "2026-12-22T00:00:00Z" };
  const log = { usuarioId: "agente:a", usuarioNome: "A (agente)", resumo: "r" };
  it("grava processo e auditoria juntos, só com a máscara e a versão lida", () => {
    const { writes } = montarGravacao("raiz", lido, { andamento: "x", etapaOrigem: undefined }, log, "l1");
    expect(writes).toHaveLength(2);
    expect(writes[0]).toEqual({
      update: { name: "raiz/processos/p1", fields: { andamento: { stringValue: "x" } } },
      updateMask: { fieldPaths: ["andamento"] }, currentDocument: { updateTime: lido.versao },
    });
    expect(writes[1]).toMatchObject({ update: { name: "raiz/logs_auditoria/l1" }, currentDocument: { exists: false } });
  });
  it("recusa campo fora da lista fechada e id suspeito", () => {
    expect(() => montarGravacao("raiz", lido, { excluido: true }, log, "l1")).toThrow("não permitido");
    expect(() => montarGravacao("raiz", { ...lido, dados: { id: "../usuarios/u1" } }, { andamento: "x" }, log, "l1")).toThrow();
  });
});

describe("permissão por token", () => {
  const leitura: FonteDados = { consultar: async () => [] };
  async function subir(comEscrita = true) {
    const { fonte, gravados } = montar([base()]);
    const app = express();
    app.use(criarRotasAgente({
      fonte: leitura, fonteEscrita: comEscrita ? fonte : null,
      agentes: [{ nome: "leitor", hash: hashDoToken("tokL") }, { nome: "rosinha", hash: hashDoToken("tokE"), escrita: ["registrar_andamento"] }],
    }));
    const srv = app.listen(0);
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    const post = (caminho: string, corpo: unknown, token: string) =>
      fetch(url + caminho, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(corpo) });
    const nomes = async (token: string) =>
      ((await (await post("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" }, token)).json()) as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name);
    return { post, nomes, gravados, fechar: () => srv.close() };
  }
  const pedido = { pae: "2026/100", andamento: "Novo" };

  it("token sem escrita não vê nem usa as gravações", async () => {
    const s = await subir();
    expect(await s.nomes("tokL")).not.toContain("registrar_andamento");
    expect((await s.post("/api/agente/registrar_andamento", pedido, "tokL")).status).toBe(422);
    expect(s.gravados).toHaveLength(0);
    s.fechar();
  });
  it("token com escrita usa só o que foi liberado", async () => {
    const s = await subir();
    expect(await s.nomes("tokE")).toContain("registrar_andamento");
    expect(await s.nomes("tokE")).not.toContain("mover_etapa");
    expect((await s.post("/api/agente/registrar_andamento", pedido, "tokE")).status).toBe(200);
    expect((await s.post("/api/agente/mover_etapa", { pae: "2026/100", etapa: "E08" }, "tokE")).status).toBe(422);
    expect(s.gravados).toHaveLength(1);
    s.fechar();
  });
  it("sem credencial de escrita no servidor, ninguém grava", async () => {
    const s = await subir(false);
    expect(await s.nomes("tokE")).toHaveLength(4);
    const r = (await (await s.post("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "registrar_andamento", arguments: pedido } }, "tokE")).json()) as { result: { isError: boolean } };
    expect(r.result.isError).toBe(true);
    s.fechar();
  });
  it("lista de escrita malformada não libera nada", () => {
    expect(podeGravar({ nome: "a", hash: "h", escrita: "registrar_andamento" as never }, "registrar_andamento")).toBe(false);
    expect(podeGravar({ nome: "a", hash: "h" }, "registrar_andamento")).toBe(false);
  });
});

it("nome do agente para as telas", () => {
  expect(nomeDoAgente("agente:rosinha")).toBe("Rosinha (agente)");
  expect(nomeDoAgente("uid123")).toBeUndefined();
});
