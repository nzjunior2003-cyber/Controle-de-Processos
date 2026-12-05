import type { Setor } from '../types';

/** Chave de comparação: sem acento, sem maiúscula, só letras e números ("D.T.I.C." = "dtic"). */
export function normalizarChave(texto: string): string {
  return (texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

// ---------------------------------------------------------------- Setor do usuário

/** "SEPLAD - Secretaria de Planejamento" → sigla e nome; sem " - ", o mesmo texto vale para os dois. */
export function parseSetor(texto: string): { sigla: string; nome: string } {
  const limpo = texto.replace(/\s+/g, ' ').trim();
  const i = limpo.indexOf(' - ');
  if (i > 0 && i < limpo.length - 3) return { sigla: limpo.slice(0, i).trim(), nome: limpo.slice(i + 3).trim() };
  return { sigla: limpo, nome: limpo };
}

/** Texto mostrado na lista: "SIGLA - Nome" (ou só o nome quando sigla e nome são iguais). */
export function rotuloSetor(s: Pick<Setor, 'sigla' | 'nome'>): string {
  return normalizarChave(s.sigla) === normalizarChave(s.nome) ? s.nome : `${s.sigla} - ${s.nome}`;
}

/** Texto inicial do campo de setor para um setor já salvo no usuário ("SIGLA - Nome"). */
export function textoDoSetor(setorId: string | undefined, setores: Setor[]): string {
  const s = setores.find((x) => x.id === setorId);
  return s ? rotuloSetor(s) : '';
}

/** Procura, entre os setores que já existem, o que o texto digitado representa (rótulo, sigla ou nome). */
export function acharSetor<T extends Pick<Setor, 'sigla' | 'nome'>>(texto: string, setores: T[]): T | undefined {
  const chave = normalizarChave(texto);
  if (!chave) return undefined;
  const { sigla, nome } = parseSetor(texto);
  const alvos = new Set([chave, normalizarChave(sigla), normalizarChave(nome)]);
  return (
    setores.find((s) => normalizarChave(rotuloSetor(s)) === chave) ??
    setores.find((s) => alvos.has(normalizarChave(s.sigla)) && alvos.has(normalizarChave(s.nome))) ??
    setores.find((s) => normalizarChave(s.sigla) === chave || normalizarChave(s.nome) === chave)
  );
}

/** Id do documento de um setor novo ("p_" + sigla normalizada, até 40 caracteres). */
export function idSetorPersonalizado(sigla: string): string | null {
  const chave = normalizarChave(sigla).slice(0, 38);
  return chave.length >= 2 ? `p_${chave}` : null;
}

// ---------------------------------------------------------------- Unidade demandante

/** Id do documento de uma unidade demandante nova (nome normalizado, até 40 caracteres). */
export function idUnidadeDemandante(nome: string): string | null {
  const chave = normalizarChave(nome).slice(0, 40);
  return chave.length >= 1 ? chave : null;
}

/**
 * Junta as listas de unidades sem repetir (mesma chave = mesma unidade). A primeira
 * grafia que aparece vence — por isso a ordem de `fontes` é a ordem de preferência.
 */
export function juntarUnidades(...fontes: (string | undefined | null)[][]): string[] {
  const vistas = new Map<string, string>();
  fontes.flat().forEach((nome) => {
    const limpo = (nome ?? '').replace(/\s+/g, ' ').trim();
    const chave = normalizarChave(limpo);
    if (chave && !vistas.has(chave)) vistas.set(chave, limpo);
  });
  return Array.from(vistas.values()).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
}

/** A grafia que já existe para o texto digitado ("dtic" → "DTIC"); sem correspondência, o próprio texto limpo. */
export function grafiaDaUnidade(texto: string, existentes: string[]): string {
  const limpo = texto.replace(/\s+/g, ' ').trim();
  const chave = normalizarChave(limpo);
  return existentes.find((u) => normalizarChave(u) === chave) ?? limpo;
}
