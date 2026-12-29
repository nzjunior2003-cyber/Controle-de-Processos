/** Leitura e validação do que o agente envia, comum a todas as gravações. */
export type Params = Record<string, unknown>;

/** Erro cuja mensagem é para o agente ler (pedido inválido), e não falha do servidor. */
export class ErroDePedido extends Error {
  constructor(mensagem: string, readonly detalhes: Record<string, unknown> = {}) { super(mensagem); }
}

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const chave = (s: string) => semAcento(s).replace(/[^a-z0-9]+/g, " ").trim();
export const vazio = (v: unknown) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

/** Texto numa linha só, sem caracteres de controle nem começo de fórmula (o andamento vai para a planilha). */
export function lerTexto(v: unknown, nome: string, max: number): string {
  if (typeof v !== "string") throw new ErroDePedido(`Informe "${nome}" como texto.`);
  // eslint-disable-next-line no-control-regex
  const t = v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  if (!t) throw new ErroDePedido(`"${nome}" não pode ser vazio.`);
  if (t.length > max) throw new ErroDePedido(`"${nome}" passa de ${max} caracteres.`);
  if (/^[=+@]/.test(t)) throw new ErroDePedido(`"${nome}" não pode começar com "=", "+" ou "@".`);
  return t;
}

export function opcaoDaLista(v: unknown, nome: string, opcoes: string[]): string {
  const alvo = chave(lerTexto(v, nome, 200));
  const achada = opcoes.find((o) => chave(o) === alvo);
  if (!achada) throw new ErroDePedido(`Valor inválido para "${nome}".`, { opcoes });
  return achada;
}

/** Valor em reais, maior que zero, arredondado para centavos. */
export function lerValor(v: unknown, nome: string): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0.01 || v > 1e10) throw new ErroDePedido(`"${nome}" deve ser um número maior que zero, em reais (ex.: 1500.75).`);
  return Math.round(v * 100) / 100;
}

/** Data AAAA-MM-DD que exista no calendário. */
export function lerData(v: unknown, nome: string): string {
  const d = typeof v === "string" && /^20\d{2}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00Z`) : new Date(NaN);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new ErroDePedido(`"${nome}" deve ser uma data no formato AAAA-MM-DD.`);
  return v as string;
}

export function lerCnpj(v: unknown, nome = "cnpj"): string {
  const d = lerTexto(v, nome, 30).replace(/\D/g, "");
  const digito = (n: number) => {
    let soma = 0;
    for (let i = 0, peso = n - 7; i < n; i++, peso = peso === 2 ? 9 : peso - 1) soma += Number(d[i]) * peso;
    return soma % 11 < 2 ? 0 : 11 - (soma % 11);
  };
  if (d.length !== 14 || /^(\d)\1+$/.test(d) || digito(12) !== Number(d[12]) || digito(13) !== Number(d[13])) throw new ErroDePedido(`"${nome}" não é um CNPJ válido.`);
  return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

export function lerEmail(v: unknown, nome: string): string {
  const t = lerTexto(v, nome, 200);
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(t)) throw new ErroDePedido(`"${nome}" não é um e-mail válido.`);
  return t;
}

/** Número/ano sem zeros à esquerda ("045/2024" → "45/2024"). */
export function lerNumeroAno(v: unknown, nome: string): string {
  const m = /^0*([1-9]\d{0,5})\s*\/\s*(20\d{2})$/.exec(lerTexto(v, nome, 30));
  if (!m) throw new ErroDePedido(`"${nome}" deve estar no formato número/ano (ex.: 045/2024).`);
  return `${m[1]}/${m[2]}`;
}

/** O mesmo número escrito com e sem zeros à esquerda, como pode estar gravado. */
export function grafiasDoNumero(numeroAno: string): string[] {
  const [n, ano] = numeroAno.split("/");
  return [...new Set([n, n.padStart(2, "0"), n.padStart(3, "0"), n.padStart(4, "0")])].map((x) => `${x}/${ano}`);
}

/** Limite de gravações por hora, por agente (vale para todas as ferramentas juntas). */
export function criarLimitador(agora: () => Date, limite = 300) {
  const gravacoes = new Map<string, number[]>();
  return {
    conferir(agente: string) {
      const corte = agora().getTime() - 3_600_000;
      const recentes = (gravacoes.get(agente) ?? []).filter((t) => t > corte);
      gravacoes.set(agente, recentes);
      if (recentes.length >= limite) throw new ErroDePedido(`Limite de ${limite} gravações por hora atingido. Tente mais tarde.`);
    },
    contar: (agente: string) => void gravacoes.get(agente)?.push(agora().getTime()),
  };
}
export type Limitador = ReturnType<typeof criarLimitador>;
