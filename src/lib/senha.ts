/** Regra de senha NOVA: 8+ caracteres, com letra e número. Retorna a mensagem de erro, ou null se estiver ok. */
export function validarSenhaNova(senha: string): string | null {
  if (senha.length < 8) return 'A senha deve ter pelo menos 8 caracteres.';
  if (!/[A-Za-z]/.test(senha) || !/\d/.test(senha)) return 'A senha deve ter letras e números.';
  return null;
}
