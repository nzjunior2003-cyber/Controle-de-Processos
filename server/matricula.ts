/**
 * Resolve matrícula (MF) -> e-mail para o login por matrícula, no servidor.
 * Substitui a leitura pública de `matriculas/{mf}` no Firestore: o navegador
 * não precisa mais (nem pode, depois que as Rules fecharem) consultar a coleção.
 * Usa uma conta de serviço SÓ DE LEITURA configurada em
 * FIREBASE_SERVICE_ACCOUNT_JSON (nunca no front, nunca no repositório).
 */
import { google } from "googleapis";

/** Mesma normalização usada pelo cliente ao gravar `matriculas/{mf}`. */
export function normalizarMf(mf: string): string {
  return mf.trim().toLowerCase().replace(/\s+/g, "");
}

/** Id de documento válido e curto (sem "/", sem espaços, no máx. 40 caracteres). */
export function mfValida(mfNormalizada: string): boolean {
  return /^[a-z0-9._-]{1,40}$/.test(mfNormalizada);
}

/** Extrai o e-mail de um documento do Firestore REST (`fields.email.stringValue`). */
export function emailDoDocumento(doc: unknown): string | null {
  const email = (doc as { fields?: { email?: { stringValue?: unknown } } } | null)?.fields?.email?.stringValue;
  return typeof email === "string" && email.includes("@") ? email : null;
}

interface ContaServico { project_id: string; client_email: string; private_key: string }

function lerConta(): ContaServico | null {
  const bruto = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!bruto) return null;
  try {
    const txt = bruto.trim().startsWith("{") ? bruto : Buffer.from(bruto, "base64").toString("utf-8");
    const c = JSON.parse(txt) as ContaServico;
    return c.project_id && c.client_email && c.private_key ? c : null;
  } catch {
    return null;
  }
}

let auth: InstanceType<typeof google.auth.GoogleAuth> | null = null;

/** `undefined` = servidor sem credencial configurada; `null` = matrícula não encontrada. */
export async function resolverEmailPorMatricula(mf: string): Promise<string | null | undefined> {
  const conta = lerConta();
  if (!conta) return undefined;
  const id = normalizarMf(mf);
  if (!mfValida(id)) return null;
  auth ??= new google.auth.GoogleAuth({
    credentials: { client_email: conta.client_email, private_key: conta.private_key },
    scopes: ["https://www.googleapis.com/auth/datastore"],
  });
  const token = await auth.getAccessToken();
  const url = `https://firestore.googleapis.com/v1/projects/${conta.project_id}/databases/(default)/documents/matriculas/${encodeURIComponent(id)}`;
  const resp = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (resp.status === 404) return null;
  if (!resp.ok) throw new Error(`Firestore respondeu ${resp.status}`);
  return emailDoDocumento(await resp.json());
}
