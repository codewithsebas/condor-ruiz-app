// Genera src/lib/server/email-brand.ts: las dos partes del logo del sitio (public/marca/simbolo.png y nombre.png)
// reducidas al doble del tamaño con que se ven en el correo, como siluetas negras (y lo formatea con Prettier). El servidor las pinta con el color del
// tema al enviar (lib/server/brand-png.ts). Si cambia el logo: node scripts/email-brand.mjs
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { readAlpha, resizeAlpha, tintedPng } from "../src/lib/server/brand-png.ts";

// Alto con que se ven en el encabezado del correo (px); el archivo lleva el doble.
const PARTS = { simbolo: 40, nombre: 48 };

const out = Object.entries(PARTS).map(([parte, h]) => {
  const img = resizeAlpha(readAlpha(readFileSync(`public/marca/${parte}.png`)), h * 2);
  const png = tintedPng(img, "#000000");
  return { parte, h, width: Math.round(img.width / 2), b64: png.toString("base64") };
});

writeFileSync(
  "src/lib/server/email-brand.ts",
  `// Generado por scripts/email-brand.mjs: no editar a mano.
// Partes del logo del sitio para el encabezado de los correos (siluetas negras al doble de su tamaño en el correo).
export const EMAIL_BRAND = {
${out.map((o) => `  ${o.parte}: { width: ${o.width}, height: ${o.h}, png: "${o.b64}" },`).join("\n")}
} as const;

export type EmailBrandPart = keyof typeof EMAIL_BRAND;
`,
);
execFileSync("pnpm", ["exec", "prettier", "--write", "src/lib/server/email-brand.ts"], { stdio: "ignore" });
console.log(out.map((o) => `${o.parte}: ${o.width}×${o.h} (${Math.round((o.b64.length * 3) / 4 / 1024)} KB)`).join("\n"));
