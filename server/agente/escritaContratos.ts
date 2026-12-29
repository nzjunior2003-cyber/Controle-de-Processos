/**
 * Gravações dos agentes em Contratos, Financeiro e ARPs, com as mesmas contas das telas. O agente
 * atualiza dados cadastrais de contrato, lança pagamento (sempre em tramitação; dar como pago é de
 * uma pessoa) e cadastra ata/partícipe. Não apaga nada, não muda valor, saldo digitado, e-mail de
 * fiscal (dá acesso ao contrato) nem prorroga vigência (isso é aditivo).
 */
import { randomUUID } from "node:crypto";
import { idDoAgente, nomeDoAgente } from "../../src/lib/agentes";
import { resumirAuditoria } from "../../src/lib/auditoria";
import { CATEGORIAS_CONTRATO } from "../../src/lib/categoriasContratos";
import { OPCOES_FONTE_RECURSO_CONTRATO, OPCOES_NATUREZA_DESPESA_CONTRATO, pareceNomeDeFiscal, type ExecucaoContrato } from "../../src/lib/contratos";
import { registrarAndamento, statusDoPagamento, valorASerAbatido } from "../../src/lib/financeiro";
import { execucaoEhCobranca } from "../../src/lib/notificacoesPagamento";
import { limparClassificacoes } from "../../src/lib/orcamento";
import { chavesPae } from "../../src/lib/ordemProcesso";
import type { Contrato, DocumentoPagamento, Empenho, PagamentoContrato } from "../../src/types";
import { ErroConflito, type DocumentoLido, type FonteEscrita, type Operacao } from "./escritaRest";
import {
  chave, ErroDePedido, grafiasDoNumero, lerCnpj, lerData, lerEmail, lerNumeroAno, lerTexto, lerValor, opcaoDaLista, vazio,
  type Limitador, type Params,
} from "./validacao";

export interface ServicosContratos {
  atualizarContrato(agente: string, p: Params): Promise<unknown>;
  lancarPagamento(agente: string, p: Params): Promise<unknown>;
  cadastrarArp(agente: string, p: Params): Promise<unknown>;
  cadastrarParticipe(agente: string, p: Params): Promise<unknown>;
}

const texto = (nome: string, max = 200) => (v: unknown) => lerTexto(v, nome, max);
const reais = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const arredonda = (n: number) => Math.round(n * 100) / 100;

function lerPae(v: unknown, nome: string): string {
  const t = lerTexto(v, nome, 60);
  if (chavesPae(t).length === 0) throw new ErroDePedido(`"${nome}" deve ter o ano e o número do PAE (ex.: E-2026/1234567).`);
  return t;
}
const mesmoPae = (a: string | undefined, b: string | undefined) => !!a && !!b && chavesPae(a).some((c) => chavesPae(b).includes(c));

function lerFiscal(nome: string) {
  return (v: unknown) => {
    const t = lerTexto(v, nome, 150);
    if (!pareceNomeDeFiscal(t)) throw new ErroDePedido(`"${nome}" não parece o nome de uma pessoa.`);
    return t;
  };
}

/** Campos que só existem no sistema: podem ser trocados (o antes e o depois ficam na Auditoria). */
const TROCAVEIS: Record<string, (v: unknown) => string> = {
  contatosFornecedor: texto("contatosFornecedor", 300),
  contatoEmail: (v) => lerEmail(v, "contatoEmail"),
  contatoTelefone: texto("contatoTelefone", 60),
  portaria: texto("portaria"),
  fonteRecurso: (v) => opcaoDaLista(v, "fonteRecurso", OPCOES_FONTE_RECURSO_CONTRATO),
  naturezaDespesa: (v) => opcaoDaLista(v, "naturezaDespesa", OPCOES_NATUREZA_DESPESA_CONTRATO),
  categoria: (v) => opcaoDaLista(v, "categoria", [...CATEGORIAS_CONTRATO]),
  dotacao: texto("dotacao"),
  doe: texto("doe", 100),
  fiscalTitularCargo: texto("fiscalTitularCargo", 100),
  fiscalTitularMf: texto("fiscalTitularMf", 30),
  fiscalTitularUbm: texto("fiscalTitularUbm", 100),
  fiscalTitularContato: texto("fiscalTitularContato", 60),
  fiscalSuplenteCargo: texto("fiscalSuplenteCargo", 100),
  fiscalSuplenteMf: texto("fiscalSuplenteMf", 30),
  fiscalSuplenteUbm: texto("fiscalSuplenteUbm", 100),
  fiscalSuplenteContato: texto("fiscalSuplenteContato", 60),
};
/**
 * Campos que também estão na planilha de contratos, que os regrava no sistema a cada sincronização:
 * trocar aqui seria desfeito depois. Por isso só podem ser preenchidos quando vazios.
 */
const SO_VAZIOS: Record<string, (v: unknown) => string> = {
  cnpj: (v) => lerCnpj(v),
  pae: (v) => lerPae(v, "pae"),
  prd: texto("prd", 60),
  empenho: texto("empenho", 100),
  inicioVigencia: (v) => lerData(v, "inicioVigencia"),
  fimVigencia: (v) => lerData(v, "fimVigencia"),
  fiscalTitular: lerFiscal("fiscalTitular"),
  fiscalSuplente: lerFiscal("fiscalSuplente"),
};
export const CAMPOS_CONTRATO_TROCAVEIS = Object.keys(TROCAVEIS);
export const CAMPOS_CONTRATO_SO_VAZIOS = Object.keys(SO_VAZIOS);

const TIPOS_DOCUMENTO: DocumentoPagamento["tipo"][] = ["NF", "Fatura", "Recibo", "Outro"];

function lerDocumentos(v: unknown): DocumentoPagamento[] {
  if (!Array.isArray(v) || v.length === 0 || v.length > 60) throw new ErroDePedido('"documentos" deve ser uma lista com 1 a 60 NFs/faturas.');
  const lista = v.map((d: unknown) => {
    const o = (d && typeof d === "object" ? d : {}) as Params;
    return {
      tipo: (vazio(o.tipo) ? "NF" : opcaoDaLista(o.tipo, "tipo", TIPOS_DOCUMENTO)) as DocumentoPagamento["tipo"],
      numero: lerTexto(typeof o.numero === "number" ? String(o.numero) : o.numero, "numero", 60),
      ...(vazio(o.valor) ? {} : { valor: lerValor(o.valor, "valor") }),
    };
  });
  const repetido = lista.find((d, i) => lista.findIndex((x) => numeroDoc(x.numero) === numeroDoc(d.numero)) !== i);
  if (repetido) throw new ErroDePedido(`O documento ${repetido.numero} aparece duas vezes na lista.`);
  return lista;
}
/** "NF 000123", "123" e "0123" são o mesmo documento. */
const numeroDoc = (n: string) => chave(n).replace(/^(nf|nfe|nfs|nfse|fatura|recibo)\s+/, "").replace(/^0+(?=\d)/, "");

export function criarServicosContratos(fonte: FonteEscrita, agora: () => Date, limitador: Limitador): ServicosContratos {
  async function acharContrato(p: Params): Promise<{ lido: DocumentoLido; contrato: Contrato }> {
    const numero = lerNumeroAno(p.contrato, "contrato");
    let achados = await fonte.buscar("contratos", "numero", grafiasDoNumero(numero));
    if (achados.length > 1 && !vazio(p.cnpj)) {
      const cnpj = lerCnpj(p.cnpj).replace(/\D/g, "");
      achados = achados.filter((l) => String(l.dados.cnpj ?? "").replace(/\D/g, "") === cnpj);
    }
    if (achados.length === 0) throw new ErroDePedido("Contrato não encontrado. Confira o número (e o CNPJ, se informou).");
    if (achados.length > 1) {
      throw new ErroDePedido('Mais de um contrato com este número. Informe também "cnpj" da empresa.', {
        opcoes: achados.map((l) => ({ numero: l.dados.numero, empresa: l.dados.empresa, cnpj: l.dados.cnpj ?? null })),
      });
    }
    return { lido: achados[0], contrato: achados[0].dados as unknown as Contrato };
  }

  async function gravar(agente: string, p: Params, operacoes: Operacao[], resumo: string, conflito: string): Promise<{ gravado: boolean; simulacao?: true }> {
    if (p.simular === true) return { gravado: false, simulacao: true };
    limitador.conferir(agente);
    const usuarioId = idDoAgente(agente);
    try {
      await fonte.gravarJunto(operacoes, { usuarioId, usuarioNome: nomeDoAgente(usuarioId) ?? agente, resumo });
    } catch (e) {
      if (e instanceof ErroConflito) throw new ErroDePedido(conflito);
      throw e;
    }
    limitador.contar(agente);
    return { gravado: true };
  }

  async function cadastrarAta(agente: string, p: Params, modalidade: "Gerenciador da ARP" | "Adesão" | "Partícipe") {
    const numero = lerNumeroAno(p.numero, "numero");
    const pae = lerPae(p.pae, "pae");
    const fim = lerData(p.fim_vigencia, "fim_vigencia");
    const inicio = vazio(p.inicio_vigencia) ? undefined : lerData(p.inicio_vigencia, "inicio_vigencia");
    if (inicio && inicio > fim) throw new ErroDePedido("O início da vigência é depois do fim.");
    const cnpj = lerCnpj(p.cnpj_fornecedor, "cnpj_fornecedor");
    const orgao = vazio(p.orgao_gerenciador) ? undefined : lerTexto(p.orgao_gerenciador, "orgao_gerenciador", 200);
    if (modalidade !== "Gerenciador da ARP" && !orgao) throw new ErroDePedido('Informe "orgao_gerenciador": o órgão dono da ata.');

    const itens = vazio(p.itens) ? [] : p.itens;
    if (!Array.isArray(itens) || itens.length > 200) throw new ErroDePedido('"itens" deve ser uma lista com até 200 itens.');
    const lidos = itens.map((i: unknown) => {
      const o = (i && typeof i === "object" ? i : {}) as Params;
      return { descricao: lerTexto(o.descricao, "descricao do item", 1000), quantidade: lerValor(o.quantidade, "quantidade do item"), valor: lerValor(o.valor_unitario, "valor_unitario do item") };
    });
    const soma = arredonda(lidos.reduce((acc, i) => acc + i.quantidade * i.valor, 0));
    const informado = vazio(p.valor_total) ? undefined : lerValor(p.valor_total, "valor_total");
    if (informado === undefined && lidos.length === 0) throw new ErroDePedido('Informe "valor_total" ou os "itens" da ata.');
    if (informado !== undefined && lidos.length > 0 && Math.abs(informado - soma) > 0.01) {
      throw new ErroDePedido("O valor_total não bate com a soma dos itens. Nada foi gravado.", { valor_total: informado, soma_dos_itens: soma });
    }

    const numerosPae = [...new Set([pae, ...chavesPae(pae).flatMap((c) => [c, `E-${c}`])])];
    const [porNumero, porPae, processos] = await Promise.all([
      fonte.buscar("procedimentos", "numero", grafiasDoNumero(numero)),
      fonte.buscar("procedimentos", "pae", numerosPae),
      fonte.buscarProcessos(numerosPae),
    ]);
    const mesmaModalidade = (l: DocumentoLido) => chave(String(l.dados.modalidade ?? "")).includes(chave(modalidade).split(" ")[0]);
    const cnpjDe = (l: DocumentoLido) => String(l.dados.fornecedor ?? "").replace(/\D/g, "");
    const existente =
      porNumero.find((l) => mesmaModalidade(l) && (!cnpjDe(l) || cnpjDe(l) === cnpj.replace(/\D/g, ""))) ??
      // Registro do mesmo PAE ainda sem número: precisa ser completado na tela, não duplicado.
      porPae.find((l) => mesmaModalidade(l) && !/\d+\s*\/\s*\d{4}/.test(String(l.dados.numero ?? "")));
    if (existente) {
      throw new ErroDePedido("Esta ata já está cadastrada (ou há um cadastro incompleto deste PAE). Nada foi gravado; confira na tela Contratos e ARP's.", {
        existente: { numero: existente.dados.numero, pae: existente.dados.pae, modalidade: existente.dados.modalidade, objeto: existente.dados.objeto },
      });
    }
    const processo = processos.find((l) => l.dados.excluido !== true)?.dados;
    const objeto = vazio(p.objeto) ? processo?.objeto : lerTexto(p.objeto, "objeto", 2000);
    if (typeof objeto !== "string" || !objeto.trim()) throw new ErroDePedido('Informe "objeto": não há processo com este PAE para copiar.');

    const instante = agora().toISOString();
    const [n, ano] = numero.split("/");
    const campos: Record<string, unknown> = {
      // Mesmo texto do processo: é assim que a tela liga a ata ao processo de origem.
      pae: processo?.numero_processo ?? pae,
      numero: `${n.padStart(3, "0")}/${ano}`,
      modalidade, objeto, fase: "Pendente", previsaoAbertura: "-",
      dataPublicacao: vazio(p.data_publicacao) ? "-" : lerData(p.data_publicacao, "data_publicacao"),
      orgaoGerenciador: orgao,
      inicioVigencia: inicio, vigenciaArp: fim,
      doe: vazio(p.doe) ? undefined : lerTexto(p.doe, "doe", 100),
      fornecedor: cnpj,
      fornecedorNome: lerTexto(p.fornecedor, "fornecedor", 200),
      fornecedorEmail: vazio(p.email_fornecedor) ? undefined : lerEmail(p.email_fornecedor, "email_fornecedor"),
      fornecedorTelefone: vazio(p.telefone_fornecedor) ? undefined : lerTexto(p.telefone_fornecedor, "telefone_fornecedor", 60),
      valorHomologado: `R$ ${reais(informado ?? soma)}`,
      itens: lidos.length === 0 ? undefined : lidos.map((i) => ({ descricao: i.descricao, quantidade: String(i.quantidade), valorHomologado: `R$ ${reais(i.valor)}` })),
      criado_em: instante, atualizado_em: instante,
    };
    // Id derivado dos dados: o mesmo pedido enviado duas vezes não cria duas atas.
    const id = `agente-${chave(modalidade).split(" ")[0]}-${n}-${ano}-${cnpj.replace(/\D/g, "")}`;
    const r = await gravar(agente, p, [{ tipo: "criar", colecao: "procedimentos", id, campos }],
      `${resumirAuditoria("CREATE", campos)} — ${modalidade} ${campos.numero}`, "Esta ata acabou de ser cadastrada. Nada foi gravado de novo.");
    return {
      ...r, ata: Object.fromEntries(Object.entries(campos).filter(([c, v]) => v !== undefined && !c.endsWith("_em"))),
      aviso: "O PDF da ata precisa ser anexado pela tela." + (processo ? "" : " Não há processo com este PAE no sistema."),
    };
  }

  return {
    async atualizarContrato(agente, p) {
      const pedidos = p.campos;
      const aceitos = { podem_ser_trocados: CAMPOS_CONTRATO_TROCAVEIS, so_se_estiverem_vazios: CAMPOS_CONTRATO_SO_VAZIOS };
      if (!pedidos || typeof pedidos !== "object" || Array.isArray(pedidos) || Object.keys(pedidos).length === 0) throw new ErroDePedido('"campos" deve ter ao menos um campo.', aceitos);
      const novos: Record<string, string> = {};
      for (const [nome, valor] of Object.entries(pedidos)) {
        const ler = Object.hasOwn(TROCAVEIS, nome) ? TROCAVEIS[nome] : Object.hasOwn(SO_VAZIOS, nome) ? SO_VAZIOS[nome] : undefined;
        if (!ler) throw new ErroDePedido(`Campo não aceito: "${nome.slice(0, 60)}".`, aceitos);
        novos[nome] = ler(valor);
      }
      const { lido } = await acharContrato(p);
      const mudaram = Object.keys(novos).filter((c) => lido.dados[c] !== novos[c]);
      if (mudaram.length === 0) return { gravado: false, aviso: "O contrato já estava assim.", contrato: lido.dados.numero };
      const ocupados = mudaram.filter((c) => Object.hasOwn(SO_VAZIOS, c) && !vazio(lido.dados[c]));
      if (ocupados.length > 0) {
        throw new ErroDePedido("Estes campos já têm valor e só podem ser trocados por uma pessoa, na tela. Nada foi gravado.", {
          jaPreenchidos: Object.fromEntries(ocupados.map((c) => [c, lido.dados[c]])),
        });
      }
      const [inicio, fim] = ["inicioVigencia", "fimVigencia"].map((c) => String(novos[c] ?? lido.dados[c] ?? "").slice(0, 10));
      if ((novos.inicioVigencia || novos.fimVigencia) && inicio && fim && inicio > fim) throw new ErroDePedido("O início da vigência é depois do fim.");
      const antes = Object.fromEntries(mudaram.map((c) => [c, lido.dados[c] ?? null]));
      const depois = Object.fromEntries(mudaram.map((c) => [c, novos[c]]));
      const r = await gravar(agente, p, [{ tipo: "atualizar", colecao: "contratos", lido, campos: { ...depois, atualizado_em: agora().toISOString() } }],
        resumirAuditoria("UPDATE", depois, antes), "O contrato foi alterado por outra pessoa neste instante. Consulte de novo e repita.");
      return { ...r, contrato: lido.dados.numero, empresa: lido.dados.empresa, antes, depois };
    },

    async lancarPagamento(agente, p) {
      const paeFatura = lerPae(p.pae_fatura, "pae_fatura");
      const competencia = lerTexto(p.competencia, "competencia", 7);
      if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(competencia) || Number(competencia.slice(0, 4)) > agora().getUTCFullYear() + 1) throw new ErroDePedido('"competencia" deve ser o mês da fatura no formato AAAA-MM.');
      const documentos = lerDocumentos(p.documentos);
      const soma = arredonda(documentos.reduce((acc, d) => acc + (d.valor ?? 0), 0));
      const todosComValor = documentos.every((d) => d.valor !== undefined);
      const informado = vazio(p.valor_total) ? undefined : lerValor(p.valor_total, "valor_total");
      if (!todosComValor && informado === undefined) throw new ErroDePedido('Informe "valor_total" ou o valor de cada documento.');
      if (informado !== undefined && (todosComValor ? Math.abs(informado - soma) > 0.01 : soma > informado + 0.01)) {
        throw new ErroDePedido("O valor_total não bate com a soma dos documentos. Nada foi gravado.", { valor_total: informado, soma_dos_documentos: soma });
      }
      const valorTotal = informado ?? soma;
      const setorAtual = vazio(p.setor) ? "" : lerTexto(p.setor, "setor", 60);
      const etapa = vazio(p.etapa) ? "" : lerTexto(p.etapa, "etapa", 120);
      const observacao = vazio(p.observacao) ? "" : lerTexto(p.observacao, "observacao", 1000);
      const nes = vazio(p.empenhos) ? [] : p.empenhos;
      if (!Array.isArray(nes) || nes.length > 20) throw new ErroDePedido('"empenhos" deve ser uma lista com os números das NEs.');
      const numerosNe = nes.map((n: unknown) => lerTexto(typeof n === "number" ? String(n) : n, "empenhos", 60));

      // O contrato é lido primeiro e a gravação exige que ele não tenha mudado: como todo lançamento
      // também grava no contrato, dois pedidos iguais ao mesmo tempo não passam os dois.
      const { lido, contrato } = await acharContrato(p);
      const [pagamentosLidos, execucoesLidas, empenhosLidos] = await Promise.all([
        fonte.buscar("pagamentos", "contratoId", [lido.dados.id]),
        fonte.buscar("execucoes", "contratoId", [lido.dados.id]),
        numerosNe.length > 0 ? fonte.buscar("empenhos", "contratoId", [lido.dados.id]) : Promise.resolve([]),
      ]);
      const ativos = pagamentosLidos.map((l) => l.dados as unknown as PagamentoContrato).filter((x) => statusDoPagamento(x) !== "arquivado");
      const execucoes = execucoesLidas.map((l) => l.dados as unknown as ExecucaoContrato);

      const numeros = new Set(documentos.map((d) => numeroDoc(d.numero)));
      const repetido = ativos.find((x) => mesmoPae(x.paeFatura, paeFatura) || (x.documentos ?? []).some((d) => numeros.has(numeroDoc(d.numero))));
      if (repetido) {
        throw new ErroDePedido("Já existe pagamento neste contrato com este PAE ou com uma destas NFs. Nada foi gravado.", {
          existente: { pae: repetido.paeFatura ?? null, competencia: repetido.competencia ?? null, documentos: (repetido.documentos ?? []).map((d) => d.numero), valor: repetido.valorTotal ?? repetido.valorPago ?? null },
        });
      }

      // Liga cada documento à NF que o fiscal já lançou (senão ela continuaria "a pagar").
      const ligados = documentos.map((d) => {
        const doFiscal = execucoes.filter((x) => execucaoEhCobranca(x) && numeroDoc(x.nf ?? "") === numeroDoc(d.numero));
        if (doFiscal.length === 0) return d;
        const valor = d.valor ?? (documentos.length === 1 ? valorTotal : undefined);
        if (doFiscal.length > 1 || (valor !== undefined && Math.abs(doFiscal[0].valor - valor) > 0.01)) {
          throw new ErroDePedido(`A NF ${d.numero} já foi lançada pelo fiscal com outro valor (ou mais de uma vez). Nada foi gravado; confira na tela.`, { valoresDoFiscal: doFiscal.map((x) => x.valor) });
        }
        return { ...d, execucaoId: doFiscal[0].id };
      });

      const exercicio = Number(competencia.slice(0, 4));
      const empenhoIds = numerosNe.map((n) => {
        const achados = empenhosLidos.map((l) => l.dados as unknown as Empenho).filter((e) => e.exercicio === exercicio && numeroDoc(e.numero.replace(/^ne\s+/i, "")) === numeroDoc(n.replace(/^ne\s+/i, "")));
        if (achados.length !== 1) throw new ErroDePedido(`A NE ${n} não foi encontrada (ou aparece mais de uma vez) neste contrato em ${exercicio}. Nada foi gravado.`);
        return achados[0].id;
      });

      const instante = agora().toISOString();
      const abater = arredonda(valorASerAbatido({ status: "em_tramitacao", valorTotal, documentos: ligados }, execucoes));
      const saldoAntes = contrato.saldoAtualFinanceiro ?? 0;
      const saldoDepois = arredonda(saldoAntes - abater);
      if (abater > 0 && saldoDepois < 0) throw new ErroDePedido("O saldo do contrato não cobre este pagamento. Nada foi gravado; uma pessoa precisa conferir na tela.", { saldo: saldoAntes, valorADescontar: abater });
      const classificacoes = limparClassificacoes(contrato.dotacoes_orcamentarias ?? []);
      const campos: Record<string, unknown> = {
        contratoId: lido.dados.id, paeFatura, documentos: ligados, valorTotal, empenhoIds, ordensBancarias: [], impostos: [],
        classificacao: classificacoes.length === 1 ? classificacoes[0] : {}, fonteRecurso: contrato.fonteRecurso ?? "", competencia,
        setorAtual, etapa, status: "em_tramitacao", autenticado: false,
        historico: registrarAndamento(undefined, { setorAtual, etapa }, nomeDoAgente(idDoAgente(agente)) ?? agente, instante),
        observacao, valorAbatidoSaldo: abater, criado_em: instante, atualizado_em: instante,
      };
      const r = await gravar(agente, p, [
        { tipo: "criar", colecao: "pagamentos", id: randomUUID(), campos },
        { tipo: "atualizar", colecao: "contratos", lido, campos: { saldoAtualFinanceiro: saldoDepois, atualizado_em: instante } },
      ], `Pagamento lançado no contrato ${contrato.numero}: PAE ${paeFatura}, ${ligados.map((d) => `${d.tipo} ${d.numero}`).join(", ").slice(0, 300)}, R$ ${reais(valorTotal)}. Saldo: R$ ${reais(saldoAntes)} -> R$ ${reais(saldoDepois)}`,
      "O contrato mudou neste instante (outro lançamento ou edição). Consulte os pagamentos do contrato antes de repetir.");
      return {
        ...r, contrato: contrato.numero, empresa: contrato.empresa,
        pagamento: { pae: paeFatura, competencia, documentos: ligados.map(({ tipo, numero, valor }) => ({ tipo, numero, valor: valor ?? null })), valorTotal, situacao: "Em tramitação" },
        saldoAntes, saldoDepois,
      };
    },

    async cadastrarArp(agente, p) {
      const tipo = opcaoDaLista(p.tipo, "tipo", ["gerenciador", "adesao"]);
      return cadastrarAta(agente, p, tipo === "adesao" ? "Adesão" : "Gerenciador da ARP");
    },
    cadastrarParticipe: (agente, p) => cadastrarAta(agente, p, "Partícipe"),
  };
}
