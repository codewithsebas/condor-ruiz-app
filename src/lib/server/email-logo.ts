import "server-only";
import { readAlpha, tintedPng, type Alpha } from "@/lib/server/brand-png";
import { EMAIL_BRAND, type EmailBrandPart } from "@/lib/server/email-brand";

// Logo de los correos: el del sitio (símbolo y nombre) pintado con el color del texto del tema, como en la landing. Va
// incrustado en cada correo como imagen en línea (cid:condor-simbolo y cid:condor-nombre), no enlazado: así se ve aunque
// el correo salga de un servidor que el cliente de correo no alcanza y sin «mostrar imágenes».

export const isBrandPart = (p: string): p is EmailBrandPart => p in EMAIL_BRAND;

const masks = new Map<EmailBrandPart, Alpha>();
const tinted = new Map<string, Buffer>();

// La parte del logo en ese color ("#rrggbb"). Se guarda en memoria: hay pocas combinaciones.
export function brandPng(parte: EmailBrandPart, hex: string): Buffer {
  const key = `${parte}:${hex.toLowerCase()}`;
  let png = tinted.get(key);
  if (!png) {
    let mask = masks.get(parte);
    if (!mask) masks.set(parte, (mask = readAlpha(Buffer.from(EMAIL_BRAND[parte].png, "base64"))));
    png = tintedPng(mask, hex);
    if (tinted.size > 40) tinted.clear();
    tinted.set(key, png);
  }
  return png;
}

// Los adjuntos en línea del encabezado (los cid que usa EMAIL_LOGO_CID en lib/emails.ts).
export const brandAttachments = (hex: string) =>
  (Object.keys(EMAIL_BRAND) as EmailBrandPart[]).map((parte) => ({
    filename: `el-condor-del-ruiz-${parte}.png`,
    content: brandPng(parte, hex).toString("base64"),
    content_id: `condor-${parte}`,
  }));
