import { describe, expect, it } from "vitest";
import { criarServicosContratos } from "./escritaContratos";
import { ErroConflito, montarGravacaoJunta, type FonteEscrita, type Operacao, type RegistroAuditoria } from "./escritaRest";
import type { Documento } from "./firestoreRest";
import { FERRAMENTAS_ESCRITA } from "./rotas";
import { criarLimitador, lerCnpj } from "./validacao";

const AGORA = new Date("2026-12-29T14:00:00Z");
const CNPJ = "07.340.993/0001-90";
const OUTRO_CNPJ = "34.028.316/0001-03";

function montar(banco: Record<string, Documento[]>, conflito = false) {
  const gravados: { operacoes: Operacao[]; auditoria: RegistroAuditoria }[] = [];
  const lidos = (docs: Documento[]) => docs.map((dados) => ({ dados, versao: "v1" }));
  const fonte: FonteEscrita = {
    buscarProcessos: async (n) => lidos((banco.processos ?? []).filter((d) => n.includes(d.numero_processo as string))),
    ajustesRito: async () => [],
    gravar: async () => {},
    buscar: async (colecao, campo, valores) => lidos((banco[colecao] ?? []).filter((d) => valores.includes(d[campo] as string))),
    gravarJunto: async (operacoes, auditoria) => {
      if (conflito) throw new ErroConflito("x");
      montarGravacaoJunta("raiz", operacoes, auditoria, "log"); // confere as listas fechadas
      gravados.push({ operacoes, auditoria });
    },
  };
  return { s: criarServicosContratos(fonte, () => AGORA, criarLimitador(() => AGORA)), gravados };
}
const contrato = (extra: Partial<Documento> = {}): Documento => ({
  id: "c1", numero: "045/2024", empresa: "WEBTRIP", cnpj: CNPJ, saldoAtualFinanceiro: 1000, fonteRecurso: "TESOURO", ...extra,
});

describe("lerCnpj", () => {
  it("confere os dígitos e padroniza", () => {
    expect(lerCnpj("34028316000103")).toBe(OUTRO_CNPJ);
    expect(() => lerCnpj("34028316000104")).toThrow("CNPJ");
    expect(() => lerCnpj("11111111111111")).toThrow("CNPJ");
  });
});

describe("atualizar_contrato", () => {
  it("troca contato, acha o número sem zero à esquerda e audita", async () => {
    const { s, gravados } = montar({ contratos: [contrato({ contatoEmail: "a@x.com" })] });
    const r = await s.atualizarContrato("rosinha", { contrato: "45/2024", campos: { contatoEmail: "b@x.com", categoria: "agua mineral" } });
    expect(r).toMatchObject({ gravado: true, antes: { contatoEmail: "a@x.com" }, depois: { contatoEmail: "b@x.com", categoria: "Água Mineral" } });
    expect(gravados[0].auditoria).toMatchObject({ usuarioNome: "Rosinha (agente)" });
  });
  it("campo da planilha só entra vazio; valor, saldo e e-mail de fiscal nunca", async () => {
    const { s, gravados } = montar({ contratos: [contrato()] });
    const tentar = (campos: unknown) => s.atualizarContrato("a", { contrato: "045/2024", campos });
    await expect(tentar({ cnpj: OUTRO_CNPJ })).rejects.toThrow("já têm valor");
    for (const campo of ["valorGlobal", "saldoAtualFinanceiro", "fiscalEmail", "concluido", "numero", "__proto__x"]) await expect(tentar({ [campo]: "1" })).rejects.toThrow("Campo não aceito");
    expect(gravados).toHaveLength(0);
    expect(await tentar({ prd: "10/2026" })).toMatchObject({ gravado: true });
  });
  it("número repetido entre empresas exige o CNPJ", async () => {
    const { s, gravados } = montar({ contratos: [contrato(), contrato({ id: "c2", numero: "45/2024", cnpj: OUTRO_CNPJ })] });
    await expect(s.atualizarContrato("a", { contrato: "045/2024", campos: { doe: "1" } })).rejects.toThrow("cnpj");
    await s.atualizarContrato("a", { contrato: "045/2024", cnpj: OUTRO_CNPJ, campos: { doe: "1" } });
    expect(gravados[0].operacoes[0]).toMatchObject({ lido: { dados: { id: "c2" } } });
  });
  it("simular não grava; conflito vira recusa", async () => {
    const { s, gravados } = montar({ contratos: [contrato()] });
    expect(await s.atualizarContrato("a", { contrato: "045/2024", campos: { doe: "1" }, simular: true })).toMatchObject({ gravado: false, simulacao: true });
    expect(gravados).toHaveLength(0);
    await expect(montar({ contratos: [contrato()] }, true).s.atualizarContrato("a", { contrato: "045/2024", campos: { doe: "1" } })).rejects.toThrow("outra pessoa");
  });
});

describe("lancar_pagamento", () => {
  const pedido = { contrato: "045/2024", pae_fatura: "E-2026/500", competencia: "2026-12", documentos: [{ numero: "123", valor: 300.1 }, { numero: "124", valor: 99.9 }] };

  it("cria em tramitação e desconta do saldo na mesma gravação", async () => {
    const { s, gravados } = montar({ contratos: [contrato()] });
    expect(await s.lancarPagamento("rosinha", pedido)).toMatchObject({ gravado: true, saldoAntes: 1000, saldoDepois: 600 });
    expect(gravados[0].operacoes).toMatchObject([
      { tipo: "criar", colecao: "pagamentos", campos: { contratoId: "c1", valorTotal: 400, status: "em_tramitacao", valorAbatidoSaldo: 400, autenticado: false, fonteRecurso: "TESOURO" } },
      { tipo: "atualizar", colecao: "contratos", campos: { saldoAtualFinanceiro: 600 } },
    ]);
  });
  it("recusa PAE ou NF já lançados, mas não os de fatura arquivada", async () => {
    const p = (extra: Partial<Documento>): Documento => ({ id: "p", contratoId: "c1", status: "pago", ...extra });
    const tentar = (pag: Documento) => montar({ contratos: [contrato()], pagamentos: [pag] }).s.lancarPagamento("a", pedido);
    await expect(tentar(p({ paeFatura: "2026/500" }))).rejects.toThrow("Já existe");
    await expect(tentar(p({ documentos: [{ tipo: "NF", numero: "NF 000124" }] }))).rejects.toThrow("Já existe");
    expect(await tentar(p({ paeFatura: "2026/500", status: "arquivado" }))).toMatchObject({ gravado: true });
  });
  it("liga à NF do fiscal; a antiga, já descontada, não desconta de novo", async () => {
    const nf = (extra: Partial<Documento>): Documento => ({ id: "e1", contratoId: "c1", nf: "123", valor: 300.1, ...extra });
    const { s, gravados } = montar({ contratos: [contrato()], execucoes: [nf({})] });
    expect(await s.lancarPagamento("a", pedido)).toMatchObject({ saldoDepois: 900.1 });
    expect((gravados[0].operacoes[0].campos.documentos as unknown[])[0]).toMatchObject({ execucaoId: "e1" });
    await expect(montar({ contratos: [contrato()], execucoes: [nf({ valor: 5 })] }).s.lancarPagamento("a", pedido)).rejects.toThrow("outro valor");
  });
  it("recusa saldo insuficiente, soma errada, NE desconhecida e dados inválidos", async () => {
    const tentar = (extra: object, saldo = 1000) => montar({ contratos: [contrato({ saldoAtualFinanceiro: saldo })] }).s.lancarPagamento("a", { ...pedido, ...extra });
    await expect(tentar({}, 399)).rejects.toThrow("não cobre");
    await expect(tentar({ valor_total: 500 })).rejects.toThrow("não bate");
    await expect(tentar({ empenhos: ["85"] })).rejects.toThrow("NE 85");
    await expect(tentar({ competencia: "12/2026" })).rejects.toThrow("AAAA-MM");
    await expect(tentar({ pae_fatura: "abc" })).rejects.toThrow("PAE");
    await expect(tentar({ documentos: [{ numero: "1", valor: -5 }] })).rejects.toThrow("maior que zero");
    await expect(tentar({ documentos: [{ numero: "1", valor: 5 }, { numero: "01", valor: 5 }] })).rejects.toThrow("duas vezes");
    await expect(tentar({ documentos: [{ numero: "1" }] })).rejects.toThrow("valor_total");
  });
});

describe("cadastrar_arp e cadastrar_participe", () => {
  const ata = { numero: "23/2025", pae: "2026/900", fornecedor: "ACME", cnpj_fornecedor: CNPJ, fim_vigencia: "2027-04-01", itens: [{ descricao: "Bota", quantidade: 10, valor_unitario: 1500.5 }] };
  const processos = [{ id: "x", numero_processo: "E-2026/900", objeto: "Botas" }];

  it("grava com o PAE e o objeto do processo e o valor somado", async () => {
    const { s, gravados } = montar({ processos });
    await s.cadastrarArp("a", { ...ata, tipo: "gerenciador" });
    expect(gravados[0].operacoes[0]).toMatchObject({
      tipo: "criar", colecao: "procedimentos",
      campos: { pae: "E-2026/900", numero: "023/2025", modalidade: "Gerenciador da ARP", objeto: "Botas", vigenciaArp: "2027-04-01", valorHomologado: "R$ 15.005,00", itens: [{ descricao: "Bota", quantidade: "10", valorHomologado: "R$ 1.500,50" }] },
    });
  });
  it("partícipe e adesão exigem o órgão gerenciador", async () => {
    const { s, gravados } = montar({ processos });
    await expect(s.cadastrarParticipe("a", ata)).rejects.toThrow("orgao_gerenciador");
    await expect(s.cadastrarArp("a", { ...ata, tipo: "adesao" })).rejects.toThrow("orgao_gerenciador");
    await s.cadastrarParticipe("a", { ...ata, orgao_gerenciador: "SEGUP" });
    expect(gravados[0].operacoes[0].campos).toMatchObject({ modalidade: "Partícipe", orgaoGerenciador: "SEGUP" });
  });
  it("recusa ata repetida e cadastro incompleto do mesmo PAE; outro fornecedor pode", async () => {
    const tentar = (extra: Partial<Documento>) =>
      montar({ processos, procedimentos: [{ id: "a1", numero: "023/2025", modalidade: "Gerenciador da ARP", fornecedor: CNPJ, pae: "x", ...extra }] }).s.cadastrarArp("a", { ...ata, tipo: "gerenciador" });
    await expect(tentar({})).rejects.toThrow("já está cadastrada");
    await expect(tentar({ numero: "Aguardando", pae: "E-2026/900" })).rejects.toThrow("incompleto");
    expect(await tentar({ fornecedor: OUTRO_CNPJ })).toMatchObject({ gravado: true });
  });
  it("sem processo, exige o objeto; valida datas e soma", async () => {
    const { s } = montar({});
    const tentar = (extra: object) => s.cadastrarArp("a", { ...ata, tipo: "gerenciador", ...extra });
    await expect(tentar({})).rejects.toThrow("objeto");
    await expect(tentar({ fim_vigencia: "2027-02-30" })).rejects.toThrow("AAAA-MM-DD");
    await expect(tentar({ inicio_vigencia: "2028-01-01" })).rejects.toThrow("depois do fim");
    await expect(tentar({ valor_total: 1 })).rejects.toThrow("não bate");
  });
});

describe("travas da gravação", () => {
  const auditoria = { usuarioId: "agente:a", usuarioNome: "A", resumo: "" };
  const lote = (o: unknown) => () => montarGravacaoJunta("raiz", [o as Operacao], auditoria, "log");
  it("fora das listas fechadas, nada passa", () => {
    expect(lote({ tipo: "criar", colecao: "usuarios", id: "u", campos: { perfil: "master" } })).toThrow("coleção");
    expect(lote({ tipo: "atualizar", colecao: "pagamentos", lido: { dados: { id: "p" }, versao: "v" }, campos: { status: "pago" } })).toThrow("coleção");
    expect(lote({ tipo: "atualizar", colecao: "contratos", lido: { dados: { id: "c" }, versao: "v" }, campos: { fiscalEmail: "x" } })).toThrow("campo");
    expect(lote({ tipo: "atualizar", colecao: "contratos", lido: { dados: { id: "c" }, versao: "" }, campos: { doe: "x" } })).toThrow("versão");
    expect(lote({ tipo: "criar", colecao: "pagamentos", id: "a/b", campos: { status: "x" } })).toThrow("documento");
  });
  it("criação exige que não exista; atualização exige a versão lida; auditoria vai junto", () => {
    const { writes } = montarGravacaoJunta("raiz", [
      { tipo: "criar", colecao: "pagamentos", id: "p1", campos: { valorTotal: 1 } },
      { tipo: "atualizar", colecao: "contratos", lido: { dados: { id: "c1" }, versao: "v9" }, campos: { saldoAtualFinanceiro: 2 } },
    ], auditoria, "log");
    expect(writes).toMatchObject([{ currentDocument: { exists: false } }, { currentDocument: { updateTime: "v9" }, updateMask: { fieldPaths: ["saldoAtualFinanceiro"] } }, { update: { name: "raiz/logs_auditoria/log" } }]);
  });
  it("as novas ferramentas existem na API", () => {
    expect(FERRAMENTAS_ESCRITA.map((f) => f.nome)).toEqual(expect.arrayContaining(["atualizar_contrato", "lancar_pagamento", "cadastrar_arp", "cadastrar_participe"]));
  });
});
