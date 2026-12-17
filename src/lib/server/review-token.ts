// Enlace de la invitación a reseñar: «<id de la invitación>.<firma>». La firma es un HMAC-SHA256 del id y del nonce
// aleatorio de la invitación (review_invitations.nonce) con un secreto que solo tiene el servidor. Así el enlace es único
// por invitación, no se puede adivinar ni armar con los datos de la base, y su vencimiento y uso viven en la invitación.
// Sin "server-only" para poder probarlo con vitest; solo lo importan rutas y módulos del servidor.
import { createHmac, timingSafeEqual } from "node:crypto";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIG_LENGTH = 43; // 32 bytes en base64url, sin relleno

const sign = (secret: string, id: string, nonce: string) => createHmac("sha256", secret).update(`resena:${id.toLowerCase()}:${nonce}`).digest("base64url");

export function reviewToken(secret: string, inv: { id: string; nonce: string }) {
  if (!secret) throw new Error("Falta el secreto para firmar los enlaces de reseña.");
  return `${inv.id.toLowerCase()}.${sign(secret, inv.id, inv.nonce)}`;
}

// El id de la invitación, si el token tiene la forma correcta (aún sin comprobar la firma).
export function tokenInvitationId(token: unknown): string | null {
  if (typeof token !== "string" || token.length > 100) return null;
  const [id, sig, extra] = token.split(".");
  if (extra !== undefined || !id || !sig || !UUID.test(id) || sig.length !== SIG_LENGTH) return null;
  return id.toLowerCase();
}

// Comprueba la firma contra la invitación leída de la base (comparación en tiempo constante).
export function checkReviewToken(secret: string, token: string, inv: { id: string; nonce: string }) {
  const id = tokenInvitationId(token);
  if (!secret || !id || id !== inv.id.toLowerCase()) return false;
  const given = Buffer.from(token.split(".")[1]);
  const expected = Buffer.from(sign(secret, inv.id, inv.nonce));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export const reviewUrl = (base: string, token: string) => `${base}/resena?t=${encodeURIComponent(token)}`;
