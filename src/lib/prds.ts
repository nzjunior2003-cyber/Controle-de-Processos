import type { Contrato, Empenho, PrdRegistro, Processo } from '../types';

/** Fontes de despesa a que um PRD pode estar atrelado (o mesmo número pode existir em fontes diferentes). */
export const OPCOES_FONTE_PRD = ['TESOURO', 'FEBOM', 'BNDES', 'NOA', 'TED MPPA'];

/** Extrai "número/ano" de um texto livre ("PRD 010/2026" -> { numero: 10, ano: 2026 }); null se não houver. */
function extrair(texto: string): { numero: number; ano: number } | null {
  const m = /(\d{1,6})\s*\/\s*(\d{4})/.exec(texto ?? '');
  return m ? { numero: Number(m[1]), ano: Number(m[2]) } : null;
}

/** Número normalizado do PRD ("PRD 010/2026" -> "10/2026"); null se o texto não tem número/ano. */
export function normalizarPrd(texto: string): string | null {
  const e = extrair(texto);
  return e ? `${e.numero}/${e.ano}` : null;
}

/** Fonte em forma de chave ("TED MPPA" -> "tedmppa"): só letras minúsculas e números. Igual ao cálculo das Rules. */
export function slugFonte(fonte: string | undefined): string {
  return (fonte ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Fonte que não identifica de fato uma fonte de despesa (vazia ou "A DEFINIR"). */
export function fonteIndefinida(fonte: string | undefined): boolean {
  const s = slugFonte(fonte);
  return s === '' || s === 'adefinir';
}

/** Id do documento do PRD ("10/2026" + "TESOURO" -> "10-2026-tesouro"): a trava contra duplicidade. */
export function chavePrd(texto: string, fonte: string): string | null {
  const n = normalizarPrd(texto);
  const f = slugFonte(fonte);
  return n && f.length >= 2 ? `${n.replace('/', '-')}-${f}` : null;
}

export function exercicioDoPrd(texto: string): number | null {
  return extrair(texto)?.ano ?? null;
}

export const MENSAGEM_PRD_INVALIDO = 'Informe o PRD no formato número/ano (ex.: 10/2026).';
export const MENSAGEM_FONTE_PRD = 'Escolha a fonte de despesa do PRD (o mesmo número pode existir em fontes diferentes).';

export interface FontesPrd {
  prds: Pick<PrdRegistro, 'id' | 'numero' | 'fonte' | 'contratoId' | 'processoId'>[];
  processos: Pick<Processo, 'id' | 'numero_processo' | 'prd' | 'fonte'>[];
  /** `fonte` do empenho: a do contrato a que ele pertence (NE de origem antiga não tem fonte própria). */
  empenhos: (Pick<Empenho, 'id' | 'contratoId' | 'prd'> & { fonte?: string })[];
  contratos: Pick<Contrato, 'id' | 'numero' | 'empresa'>[];
}

export interface OpcoesDuplicidade {
  /** Processo que está sendo editado (não conta como duplicata de si mesmo). */
  ignorarProcessoId?: string;
  /** Empenho que está sendo editado. */
  ignorarEmpenhoId?: string;
  /** Registro que já pertence a este contrato/processo é o mesmo PRD, não uma duplicata. */
  doContratoId?: string;
  doProcessoId?: string;
}

/**
 * Procura o PRD (mesmo número E mesma fonte) já cadastrado: registro novo, PRD
 * digitado num processo ou numa NE de origem antiga. O mesmo número em outra
 * fonte é outro PRD. Dado antigo sem fonte definida conta como "qualquer fonte"
 * (na dúvida, avisa). Devolve a mensagem de erro, ou null se estiver livre.
 */
export function prdDuplicado(texto: string, fonte: string, fontes: FontesPrd, opcoes: OpcoesDuplicidade = {}): string | null {
  const numero = normalizarPrd(texto);
  if (!numero) return null;
  const slug = slugFonte(fonte);
  const rotulo = `PRD ${numero} (${fonte})`;
  const mesmoNumero = (outro: string | undefined) => !!outro && normalizarPrd(outro) === numero;
  // Dado antigo sem fonte definida: considera possível duplicata.
  const mesmaFonte = (outra: string | undefined) => fonteIndefinida(outra) || slugFonte(outra) === slug;

  const registro = fontes.prds.find((p) => normalizarPrd(p.numero) === numero && slugFonte(p.fonte) === slug);
  const ehDoMesmo = !!registro && ((!!opcoes.doContratoId && registro.contratoId === opcoes.doContratoId) || (!!opcoes.doProcessoId && registro.processoId === opcoes.doProcessoId));
  if (registro && !ehDoMesmo) {
    const contrato = registro.contratoId ? fontes.contratos.find((c) => c.id === registro.contratoId) : undefined;
    return `O ${rotulo} já está cadastrado${contrato ? ` (contrato ${contrato.numero} — ${contrato.empresa})` : ''}. Não é possível inserir o mesmo PRD duas vezes.`;
  }
  const processo = fontes.processos.find((p) => p.id !== opcoes.ignorarProcessoId && mesmoNumero(p.prd) && mesmaFonte(p.fonte));
  if (processo) return `O ${rotulo} já está cadastrado no processo ${processo.numero_processo}. Não é possível inserir o mesmo PRD duas vezes.`;
  const empenho = fontes.empenhos.find((e) => e.id !== opcoes.ignorarEmpenhoId && mesmoNumero(e.prd) && mesmaFonte(e.fonte));
  if (empenho) {
    const contrato = fontes.contratos.find((c) => c.id === empenho.contratoId);
    return `O ${rotulo} já está cadastrado${contrato ? ` no contrato ${contrato.numero}` : ' numa nota de empenho'}. Não é possível inserir o mesmo PRD duas vezes.`;
  }
  return null;
}

/** Quem pode registrar PRD: Apoio, Financeiro e Master. */
export function podeRegistrarPrd(perfil?: string): boolean {
  return perfil === 'master' || perfil === 'apoio' || perfil === 'financeiro';
}

export interface PrdDoContrato {
  /** Chave estável para listas ("10-2026-tesouro" ou "proc-…"/"emp-…" nos PRDs antigos). */
  id: string;
  /** Normalizado (ex.: "10/2026"). */
  numero: string;
  fonte?: string;
  valor?: number;
  validade?: string;
  paeOrigem?: string;
  estimativo: boolean;
  /** 'registro' = cadastrado em PRDs; 'antigo' = digitado no processo ou numa NE de origem. */
  origem: 'registro' | 'antigo';
}

/**
 * PRDs de um contrato: os registrados (por contrato ou pelo processo do contrato)
 * e os antigos, digitados no processo ou numa NE de origem. O mesmo número na
 * mesma fonte aparece uma vez só.
 */
export function listarPrdsDoContrato(
  contratoId: string | undefined,
  processoId: string | undefined,
  fontes: {
    prds: PrdRegistro[];
    processos: Pick<Processo, 'id' | 'prd' | 'fonte' | 'valor_prd' | 'prd_validade'>[];
    empenhos: Pick<Empenho, 'id' | 'contratoId' | 'tipo' | 'prd' | 'prdValor' | 'prdValidade'>[];
    contratos: Pick<Contrato, 'id' | 'fonteRecurso'>[];
  },
): PrdDoContrato[] {
  const registrados = fontes.prds
    .filter((p) => (!!contratoId && p.contratoId === contratoId) || (!!processoId && p.processoId === processoId))
    .sort((a, b) => a.exercicio - b.exercicio || a.criado_em.localeCompare(b.criado_em))
    .map<PrdDoContrato>((p) => ({
      id: p.id, numero: p.numero, fonte: p.fonte, valor: p.valor, validade: p.validade, paeOrigem: p.paeOrigem, estimativo: p.estimativo, origem: 'registro',
    }));
  const jaTem = (numero: string, fonte?: string) =>
    registrados.some((r) => r.numero === numero && (fonteIndefinida(fonte) || slugFonte(r.fonte) === slugFonte(fonte)));
  const antigos: PrdDoContrato[] = [];
  const juntar = (id: string, texto: string, fonte: string | undefined, valor?: number, validade?: string) => {
    const numero = normalizarPrd(texto);
    if (!numero || jaTem(numero, fonte) || antigos.some((a) => a.numero === numero && slugFonte(a.fonte) === slugFonte(fonte))) return;
    antigos.push({ id, numero, fonte: fonteIndefinida(fonte) ? undefined : fonte, valor, validade, estimativo: false, origem: 'antigo' });
  };
  const proc = processoId ? fontes.processos.find((p) => p.id === processoId) : undefined;
  if (proc?.prd) juntar(`proc-${proc.id}`, proc.prd, proc.fonte, proc.valor_prd, proc.prd_validade);
  const fonteContrato = fontes.contratos.find((c) => c.id === contratoId)?.fonteRecurso;
  fontes.empenhos
    .filter((e) => e.contratoId === contratoId && e.tipo === 'origem' && e.prd)
    .forEach((e) => juntar(`emp-${e.id}`, e.prd!, fonteContrato, e.prdValor, e.prdValidade));
  return [...antigos, ...registrados];
}

/**
 * Um PRD em uso por uma NE de origem do contrato não pode ser excluído (as Notas
 * de Reforço e os pagamentos dependem dele). Devolve a mensagem de bloqueio, ou null.
 */
export function prdEmUso(
  prd: Pick<PrdRegistro, 'numero' | 'contratoId'>,
  empenhos: Pick<Empenho, 'contratoId' | 'tipo' | 'prd' | 'numero'>[],
): string | null {
  if (!prd.contratoId) return null;
  const nes = empenhos.filter((e) => e.contratoId === prd.contratoId && e.tipo === 'origem' && normalizarPrd(e.prd ?? '') === prd.numero);
  if (nes.length === 0) return null;
  return `O PRD ${prd.numero} está em uso pela NE original ${nes.map((n) => n.numero).join(', ')}. Corrija ou exclua a NE antes de excluir o PRD.`;
}
