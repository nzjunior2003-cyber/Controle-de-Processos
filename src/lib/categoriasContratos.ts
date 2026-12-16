/**
 * Categorias dos contratos (levantamento por categoria do CBMPA): filtro na
 * Gestão de Contratos e carga inicial a partir da planilha de levantamento.
 */
import type { Contrato } from '../types';

export const CATEGORIAS_CONTRATO = [
  'Contratos Mensais',
  'Locação de Veículos',
  'Água Mineral',
  'Higiene e Limpeza',
  'Obras e Manutenção Predial',
  'Entrega Única e EPIs',
  'Contratos por Demanda',
  'Concessão e Serviços',
  'Cursos e Capacitação',
] as const;

/** Valor do filtro para "contratos ainda sem categoria". */
export const SEM_CATEGORIA = '__sem_categoria__';

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

/** Chave 'nº/ano' sem zeros à esquerda ("045/2024" e "45/2024" são o mesmo); null se não houver nº/ano. */
export function chaveNumeroContrato(numero: string): string | null {
  const m = /(\d+)\s*\/\s*(\d{4})/.exec(numero ?? '');
  return m ? `${Number(m[1])}/${m[2]}` : null;
}

/** Quantos contratos há em cada categoria (inclui "sem categoria" e o total). */
export function contagemPorCategoria(contratos: Pick<Contrato, 'categoria'>[]): Record<string, number> {
  const contagem: Record<string, number> = { total: contratos.length, [SEM_CATEGORIA]: 0 };
  for (const c of CATEGORIAS_CONTRATO) contagem[c] = 0;
  for (const c of contratos) {
    const cat = c.categoria && c.categoria in contagem ? c.categoria : SEM_CATEGORIA;
    contagem[cat] += 1;
  }
  return contagem;
}

/** Filtra pela categoria escolhida; '' devolve todos, SEM_CATEGORIA os ainda sem categoria. */
export function filtrarPorCategoria<T extends Pick<Contrato, 'categoria'>>(contratos: T[], escolha: string): T[] {
  if (!escolha) return contratos;
  if (escolha === SEM_CATEGORIA) return contratos.filter((c) => !c.categoria);
  return contratos.filter((c) => c.categoria === escolha);
}

interface EntradaMapa {
  numeros: string[];
  categoria: (typeof CATEGORIAS_CONTRATO)[number];
  /** Só para números repetidos entre empresas: o contrato precisa ter uma destas palavras na razão social. */
  empresa?: string[];
}

/**
 * Categoria de cada contrato segundo a planilha "Levantamento de Contratos —
 * Por Categoria". Contratos que aparecem em mais de uma aba ficam na categoria
 * mais específica (não em "Contratos Mensais").
 */
export const MAPA_CATEGORIAS: EntradaMapa[] = [
  { categoria: 'Contratos Mensais', numeros: ['530/2026', '655/2025', '146/2022', '45/2025', '10/2026', '16/2023', '519/2026', '145/2024', '58/2025', '9/2026'] },
  { categoria: 'Contratos Mensais', numeros: ['3/2026', '36/2025'], empresa: ['EQUATORIAL'] },
  { categoria: 'Contratos Mensais', numeros: ['21/2022'], empresa: ['TICKET'] },
  { categoria: 'Contratos Mensais', numeros: ['21/2022'], empresa: ['PRIME'] },
  { categoria: 'Contratos Mensais', numeros: ['30/2026'], empresa: ['FERRAZ'] },
  { categoria: 'Locação de Veículos', numeros: ['116/2023', '45/2024', '127/2024', '354/2025'] },
  { categoria: 'Água Mineral', numeros: ['149/2024', '148/2024', '151/2024', '153/2024', '150/2024'] },
  { categoria: 'Higiene e Limpeza', numeros: ['369/2025', '363/2025'] },
  { categoria: 'Obras e Manutenção Predial', numeros: ['6/2026', '2/2026', '3/2026', '13/2026'], empresa: ['PREDIAL'] },
  { categoria: 'Entrega Única e EPIs', numeros: ['8/2026', '956/2026', '926/2026', '31/2026', '928/2026', '955/2026'] },
  { categoria: 'Entrega Única e EPIs', numeros: ['30/2026'], empresa: ['HAIX', 'JOBE'] },
  { categoria: 'Contratos por Demanda', numeros: ['382/2025', '377/2025', '526/2026', '133/2024', '14/2026', '87/2022'] },
  { categoria: 'Concessão e Serviços', numeros: ['952/2026'] },
  { categoria: 'Cursos e Capacitação', numeros: ['942/2026', '943/2026', '944/2026', '945/2026', '946/2026', '947/2026', '948/2026', '949/2026', '950/2026', '951/2026', '969/2026'] },
];

export interface PropostaCategoria {
  contratoId: string;
  numero: string;
  empresa: string;
  categoria: string;
}

export interface PlanoCategorias {
  /** Contratos que podem receber a categoria agora. */
  propostas: PropostaCategoria[];
  /** Mesmo nº/ano, mas as categorias possíveis diferem e a empresa não decide: fica pra mão. */
  ambiguos: { numero: string; empresa: string }[];
  /** Já têm categoria (não são alterados). */
  jaCategorizados: number;
}

/** Cruza os contratos do sistema com a planilha de levantamento; só propõe o que tem certeza. */
export function planejarCategorias(contratos: Pick<Contrato, 'id' | 'numero' | 'empresa' | 'categoria'>[]): PlanoCategorias {
  const propostas: PropostaCategoria[] = [];
  const ambiguos: { numero: string; empresa: string }[] = [];
  let jaCategorizados = 0;
  for (const c of contratos) {
    if (c.categoria) { jaCategorizados += 1; continue; }
    const chave = chaveNumeroContrato(c.numero);
    if (!chave) continue;
    const empresa = semAcento(c.empresa ?? '');
    const candidatas = MAPA_CATEGORIAS.filter((e) => e.numeros.includes(chave));
    const certas = candidatas.filter((e) => !e.empresa || e.empresa.some((p) => empresa.includes(p)));
    const categorias = [...new Set(certas.map((e) => e.categoria))];
    if (categorias.length === 1) propostas.push({ contratoId: c.id, numero: c.numero, empresa: c.empresa ?? '', categoria: categorias[0] });
    else if (candidatas.length > 0) ambiguos.push({ numero: c.numero, empresa: c.empresa ?? '' });
  }
  return { propostas, ambiguos, jaCategorizados };
}
