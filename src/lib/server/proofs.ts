import "server-only";

// Comprobantes de pago: bucket privado. Nunca se generan URLs públicas, solo firmadas para el panel.
export const PROOF_BUCKET = "payment-proofs";

// Lo que sube el huésped desde «Mi reserva»: solo imágenes JPEG, PNG o WebP.
export const MAX_PROOF_BYTES = 6 * 1024 * 1024;
export const MAX_PROOFS_PER_RESERVATION = 5; // en total
export const MAX_PENDING_PROOFS = 2; // sin revisar a la vez
const MIN_SIDE = 64;
const MAX_SIDE = 10_000;

export type ProofImage = { mime: "image/jpeg" | "image/png" | "image/webp"; ext: "jpg" | "png" | "webp"; width: number; height: number };

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const u32le = (b: Uint8Array, i: number) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);

// PNG: firma, IHDR primero y el archivo termina exactamente en IEND (nada escondido después).
function png(b: Uint8Array): ProofImage | null {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 57 || sig.some((x, i) => b[i] !== x)) return null;
  if (u32be(b, 8) !== 13 || ascii(b, 12, 16) !== "IHDR") return null;
  const tail = b.length - 12;
  if (u32be(b, tail) !== 0 || ascii(b, tail + 4, tail + 8) !== "IEND") return null;
  return { mime: "image/png", ext: "png", width: u32be(b, 16), height: u32be(b, 20) };
}

// JPEG: SOI, segmentos bien formados hasta un marcador SOF con las medidas, y el archivo termina en EOI.
function jpeg(b: Uint8Array): ProofImage | null {
  if (b.length < 128 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return null;
  if (b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) {
      i++;
      continue;
    }
    const len = u16be(b, i + 2);
    if (len < 2 || i + 2 + len > b.length) return null;
    // SOF0–SOF15, menos DHT (C4), JPG (C8) y DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return { mime: "image/jpeg", ext: "jpg", height: u16be(b, i + 5), width: u16be(b, i + 7) };
    if (marker === 0xda || marker === 0xd9) return null; // datos de imagen sin cabecera de medidas
    i += 2 + len;
  }
  return null;
}

// WebP: RIFF cuyo tamaño declarado coincide con el archivo, y medidas de VP8, VP8L o VP8X.
function webp(b: Uint8Array): ProofImage | null {
  if (b.length < 30 || ascii(b, 0, 4) !== "RIFF" || ascii(b, 8, 12) !== "WEBP") return null;
  if (u32le(b, 4) + 8 !== b.length) return null;
  const chunk = ascii(b, 12, 16);
  let width = 0;
  let height = 0;
  if (chunk === "VP8 ") {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    width = (b[26] | (b[27] << 8)) & 0x3fff;
    height = (b[28] | (b[29] << 8)) & 0x3fff;
  } else if (chunk === "VP8L") {
    if (b[20] !== 0x2f) return null;
    const bits = u32le(b, 21);
    width = (bits & 0x3fff) + 1;
    height = ((bits >> 14) & 0x3fff) + 1;
  } else if (chunk === "VP8X") {
    width = u24le(b, 24) + 1;
    height = u24le(b, 27) + 1;
  } else return null;
  return { mime: "image/webp", ext: "webp", width, height };
}

// Tipo real de la imagen por su contenido (no se confía en la extensión ni en el tipo que declara el navegador). Rechaza
// cualquier otra cosa, archivos truncados o con datos pegados al final y medidas absurdas.
export function inspectProofImage(bytes: Uint8Array): ProofImage | null {
  if (!bytes.length || bytes.length > MAX_PROOF_BYTES) return null;
  const img = png(bytes) ?? jpeg(bytes) ?? webp(bytes);
  if (!img) return null;
  const ok = (n: number) => Number.isInteger(n) && n >= MIN_SIDE && n <= MAX_SIDE;
  return ok(img.width) && ok(img.height) ? img : null;
}

// Nombre para mostrar en el panel: sin rutas ni caracteres de control.
export const safeFileName = (name: string) =>
  (name.split(/[\\/]/).pop() ?? "comprobante")
    .replace(/[\u0000-\u001f\u007f<>"]/g, "")
    .trim()
    .slice(0, 120) || "comprobante";
