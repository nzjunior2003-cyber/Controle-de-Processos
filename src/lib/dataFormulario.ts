/** Datas dos campos `<input type="date">`, sem escorregar de dia por causa do fuso horário. */

const doisDigitos = (n: number) => String(n).padStart(2, '0');

/** ISO → "aaaa-mm-dd", no dia do calendário local (o mesmo que as telas mostram). */
export function paraDataInput(iso?: string): string {
  const data = iso ? new Date(iso) : undefined;
  if (!data || Number.isNaN(data.getTime())) return '';
  return `${data.getFullYear()}-${doisDigitos(data.getMonth() + 1)}-${doisDigitos(data.getDate())}`;
}

/**
 * "aaaa-mm-dd" → ISO. Se o dia não mudou, devolve o valor original intacto; senão usa o meio-dia
 * local (`new Date('aaaa-mm-dd')` é meia-noite em Londres, que em Belém ainda é o dia anterior).
 */
export function dataInputParaIso(valor: string, original?: string): string {
  if (original && paraDataInput(original) === valor) return original;
  return new Date(`${valor}T12:00:00`).toISOString();
}
