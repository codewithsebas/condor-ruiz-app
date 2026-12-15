import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { BRAND, EMAIL_LOGO_CID, emailLogoPreview, emailPalette, reservationEndedEmail } from "@/lib/emails";
import { defaultContent, mergeSite } from "@/lib/site";
import { THEME_PRESETS } from "@/lib/theme";
import { readAlpha, resizeAlpha, tintedPng } from "@/lib/server/brand-png";
import { EMAIL_BRAND } from "@/lib/server/email-brand";

// Primer píxel opaco de un PNG RGBA sin filtros (los que produce tintedPng).
function firstOpaque(png: Buffer) {
  const w = png.readUInt32BE(16);
  const idat = png.indexOf("IDAT");
  const raw = inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
  for (let i = 0; i < raw.length; i++) {
    const x = i % (w * 4 + 1);
    if (x && (x - 1) % 4 === 3 && raw[i] > 200) return [raw[i - 3], raw[i - 2], raw[i - 1]];
  }
  return null;
}

describe("logo de los correos en el color del sitio", () => {
  it("conserva la silueta y cambia el color", () => {
    const mask = readAlpha(Buffer.from(EMAIL_BRAND.simbolo.png, "base64"));
    const png = tintedPng(mask, "#2b5069");
    expect(readAlpha(png).alpha).toEqual(mask.alpha);
    expect(firstOpaque(png)).toEqual([0x2b, 0x50, 0x69]);
    expect(() => tintedPng(mask, "azul")).toThrow();
  });
  it("reduce manteniendo la proporción", () => {
    const mask = readAlpha(Buffer.from(EMAIL_BRAND.nombre.png, "base64"));
    const small = resizeAlpha(mask, 24);
    expect(small.height).toBe(24);
    expect(Math.abs(small.width / small.height - mask.width / mask.height)).toBeLessThan(0.05);
  });
  it("las medidas del correo son la mitad de las imágenes (retina)", () => {
    for (const parte of ["simbolo", "nombre"] as const) {
      const m = readAlpha(Buffer.from(EMAIL_BRAND[parte].png, "base64"));
      expect([Math.round(m.width / 2), m.height / 2]).toEqual([...BRAND[parte]]);
    }
  });
  it("el encabezado lleva las dos partes: incrustadas al enviar y teñidas en la vista previa", () => {
    const c = mergeSite(defaultContent.settings, defaultContent.policies, defaultContent.texts);
    const d = {
      nombre: "Ana",
      codigo: "ECR-1",
      cabana: "Cabaña",
      checkIn: "2026-12-10",
      checkOut: "2026-12-12",
      adultos: 2,
      ninos: 0,
      vencida: false,
      pagado: 0,
      reservarUrl: "",
      whatsappUrl: "",
    };
    const sent = reservationEndedEmail(c, { ...d, logoUrl: EMAIL_LOGO_CID }).html;
    expect(sent).toContain('src="cid:condor-simbolo"');
    expect(sent).toContain('src="cid:condor-nombre"');
    const bosque = THEME_PRESETS.find((t) => t.id === "bosque")!.theme;
    const preview = reservationEndedEmail({ ...c, theme: bosque }, { ...d, logoUrl: emailLogoPreview(bosque) }).html;
    expect(preview).toContain(`/correo/marca/nombre.png?c=${emailPalette(bosque).ink.slice(1)}`);
  });
});
