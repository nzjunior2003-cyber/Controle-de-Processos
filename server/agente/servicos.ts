/**
 * As quatro consultas (somente leitura) que os agentes podem fazer. Cada uma
 * devolve só os campos necessários — nada de e-mail/telefone de fiscal ou
 * fornecedor, nem dados de usuários. As regras de cálculo são as mesmas do
 * sistema (src/lib/financeiro.ts e src/lib/arp.ts).
 */
import { ETAPAS } from "../../src/config/fluxoCompras";
import { situacaoVigenciaArp } from "../../src/lib/arp";
import { competenciaDoPagamento, pagamentosAtivos, statusDoPagamento, totalPagoDoContrato, valorAPagarDoContrato, valorDoPagamento } from "../../src/lib/financeiro";
import type { Documento, FonteDados } from "./firestoreRest";

const MAX_RESULTADOS = 10;

const texto = (v: unknown): string => (typeof v === "string" ? v : "");
const numero = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const soDigitos = (s: string) => s.replace(/\D/g, "");
const dia = (d: Date) => d.toISOString().slice(0, 10);
const arredonda = (n: number) => Math.round(n * 100) / 100;

function diasEntre(inicioIso: string, hoje: Date): number | null {
  const t = Date.parse(inicioIso);
  return Number.isNaN(t) ? null : Math.max(0, Math.floor((hoje.getTime() - t) / 86_400_000));
}

export interface Servicos {
  consultarProcesso(p: { pae?: string; objeto?: string }): Promise<unknown>;
  saldoContrato(p: { busca: string }): Promise<unknown>;
  vigencias(p: { dias?: number }): Promise<unknown>;
  valoresPagos(p: { contrato: string; ano?: number }): Promise<unknown>;
}

export function criarServicos(fonte: FonteDados, agora: () => Date = () => new Date()): Servicos {
  // Cache curto das listas inteiras (processos/contratos): várias perguntas seguidas não repetem a leitura.
  const cache = new Map<string, { em: number; docs: Documento[] }>();
  async function listaInteira(colecao: string): Promise<Documento[]> {
    const c = cache.get(colecao);
    if (c && Date.now() - c.em < 60_000) return c.docs;
    const docs = await fonte.consultar(colecao);
    cache.set(colecao, { em: Date.now(), docs });
    return docs;
  }

  async function acharContratos(busca: string): Promise<Documento[]> {
    const termo = semAcento(busca.trim());
    const digitos = soDigitos(busca);
    if (!termo) return [];
    return (await listaInteira("contratos")).filter(
      (c) =>
        semAcento(texto(c.numero)).includes(termo) ||
        semAcento(texto(c.pae)).includes(termo) ||
        semAcento(texto(c.empresa)).includes(termo) ||
        (digitos.length >= 6 && soDigitos(texto(c.cnpj)).includes(digitos)),
    );
  }

  return {
    async consultarProcesso({ pae, objeto }) {
      const hoje = agora();
      let achados: Documento[] = [];
      if (pae?.trim()) {
        achados = await fonte.consultar("processos", [{ campo: "numero_processo", op: "IGUAL", valor: pae.trim() }]);
      } else if (objeto?.trim()) {
        const termo = semAcento(objeto.trim());
        achados = (await listaInteira("processos")).filter((p) => semAcento(texto(p.objeto)).includes(termo));
      } else {
        return { erro: "Informe o número do PAE ou parte do objeto." };
      }
      achados = achados.filter((p) => p.excluido !== true);
      const resultados = [];
      for (const p of achados.slice(0, MAX_RESULTADOS)) {
        const etapa = ETAPAS.find((e) => e.id === p.etapaAtualId);
        const movs = await fonte.consultar("movimentacoes", [{ campo: "processo_id", op: "IGUAL", valor: p.id }]);
        const ultimas = movs
          .sort((a, b) => texto(b.data_movimentacao).localeCompare(texto(a.data_movimentacao)))
          .slice(0, 5)
          .map((m) => ({ data: texto(m.data_movimentacao), status: texto(m.status_movimentacao), observacao: texto(m.observacao) }));
        resultados.push({
          pae: texto(p.numero_processo),
          objeto: texto(p.objeto),
          demandante: texto(p.unidade_demandante),
          status: texto(p.status),
          localizacaoAtual: texto(p.localizacao_atual),
          andamento: texto(p.andamento),
          etapa: etapa ? { id: etapa.id, nome: etapa.nome, grupo: etapa.grupo, setor: etapa.setor } : null,
          diasNaEtapa: p.etapaConfirmadaEm ? diasEntre(texto(p.etapaConfirmadaEm), hoje) : null,
          abertura: texto(p.data_abertura),
          ultimasMovimentacoes: ultimas,
        });
      }
      return { total: achados.length, mostrando: resultados.length, processos: resultados };
    },

    async saldoContrato({ busca }) {
      const contratos = await acharContratos(busca ?? "");
      const resultados = [];
      for (const c of contratos.slice(0, MAX_RESULTADOS)) {
        const [pagamentos, execucoes] = await Promise.all([
          fonte.consultar("pagamentos", [{ campo: "contratoId", op: "IGUAL", valor: c.id }]),
          fonte.consultar("execucoes", [{ campo: "contratoId", op: "IGUAL", valor: c.id }]),
        ]);
        const pg = pagamentos as unknown as Parameters<typeof totalPagoDoContrato>[1];
        const ex = execucoes as unknown as Parameters<typeof valorAPagarDoContrato>[1];
        resultados.push({
          contrato: texto(c.numero),
          pae: texto(c.pae),
          empresa: texto(c.empresa),
          objeto: texto(c.objeto),
          valorGlobal: numero(c.valorGlobal),
          totalPago: arredonda(totalPagoDoContrato(c.id, pg)),
          aPagar: arredonda(valorAPagarDoContrato(c.id, ex, pg)),
          saldoAtual: numero(c.saldoAtualFinanceiro),
          fimVigencia: texto(c.fimVigencia),
        });
      }
      return { total: contratos.length, mostrando: resultados.length, contratos: resultados };
    },

    async vigencias({ dias }) {
      const hoje = agora();
      const janela = Math.min(Math.max(Math.trunc(dias ?? 90), 1), 365);
      const limite = new Date(hoje.getTime() + janela * 86_400_000);
      const filtros = (campo: string) => [
        { campo, op: "MAIOR_OU_IGUAL" as const, valor: dia(hoje) },
        { campo, op: "MENOR_OU_IGUAL" as const, valor: dia(limite) },
      ];
      const [contratos, atas] = await Promise.all([
        fonte.consultar("contratos", filtros("fimVigencia")),
        fonte.consultar("procedimentos", filtros("vigenciaArp")),
      ]);
      const item = (tipo: string, numeroDoc: string, quem: string, fim: string) => {
        const s = situacaoVigenciaArp(fim, hoje);
        return { tipo, numero: numeroDoc, fornecedor: quem, fimVigencia: fim, situacao: s.rotulo, diasRestantes: s.dias };
      };
      const lista = [
        ...contratos.filter((c) => c.concluido !== true).map((c) => item("contrato", texto(c.numero), texto(c.empresa), texto(c.fimVigencia))),
        ...atas.map((a) => item("ARP", texto(a.numero), texto(a.fornecedorNome), texto(a.vigenciaArp))),
      ].sort((a, b) => a.fimVigencia.localeCompare(b.fimVigencia));
      return { dentroDeDias: janela, total: lista.length, vigencias: lista };
    },

    async valoresPagos({ contrato, ano }) {
      const contratos = await acharContratos(contrato ?? "");
      if (contratos.length === 0) return { erro: "Contrato não encontrado." };
      if (contratos.length > 1) {
        return { erro: "Mais de um contrato corresponde à busca. Seja mais específico.", opcoes: contratos.slice(0, MAX_RESULTADOS).map((c) => `${texto(c.numero)} — ${texto(c.empresa)}`) };
      }
      const c = contratos[0];
      const todos = (await fonte.consultar("pagamentos", [{ campo: "contratoId", op: "IGUAL", valor: c.id }])) as unknown as Parameters<typeof pagamentosAtivos>[0];
      const anoAlvo = ano && ano > 2000 && ano < 2100 ? String(ano) : null;
      const ativos = pagamentosAtivos(todos).filter((p) => !anoAlvo || competenciaDoPagamento(p).startsWith(anoAlvo));
      const porMes: Record<string, number> = {};
      let total = 0;
      for (const p of ativos) {
        const v = valorDoPagamento(p);
        total += v;
        const mes = competenciaDoPagamento(p) || "sem competência";
        porMes[mes] = arredonda((porMes[mes] ?? 0) + v);
      }
      return {
        contrato: texto(c.numero),
        empresa: texto(c.empresa),
        ano: anoAlvo ? Number(anoAlvo) : "todos",
        totalPago: arredonda(total),
        quantidadeDePagamentos: ativos.length,
        efetivamentePagos: ativos.filter((p) => statusDoPagamento(p) === "pago").length,
        porMes: Object.fromEntries(Object.entries(porMes).sort(([a], [b]) => a.localeCompare(b))),
      };
    },
  };
}
