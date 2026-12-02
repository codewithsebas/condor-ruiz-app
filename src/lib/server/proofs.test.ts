import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { inspectProofImage, safeFileName } = await import("@/lib/server/proofs");

// PNG mínimo con medidas dadas (IHDR + IDAT vacío + IEND); el validador revisa estructura, no los píxeles.
function png(w: number, h: number, extra: number[] = []) {
  const chunk = (type: string, data: number[]) => {
    const len = data.length;
    return [len >>> 24, (len >>> 16) & 255, (len >>> 8) & 255, len & 255, ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  };
  const be = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  return new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...chunk("IHDR", [...be(w), ...be(h), 8, 2, 0, 0, 0]),
    ...chunk("IDAT", [1, 2, 3, 4]),
    ...chunk("IEND", []),
    ...extra,
  ]);
}

// JPEG mínimo: SOI, APP0, SOF0 con medidas, SOS y EOI (relleno para pasar el tamaño mínimo).
function jpeg(w: number, h: number, extra: number[] = []) {
  const app0 = [0xff, 0xe0, 0x00, 0x10, ...Array(14).fill(0)];
  const sof = [0xff, 0xc0, 0x00, 0x11, 8, h >> 8, h & 255, w >> 8, w & 255, 3, ...Array(9).fill(1)];
  const sos = [0xff, 0xda, 0x00, 0x0c, ...Array(10).fill(0)];
  return new Uint8Array([0xff, 0xd8, ...app0, ...sof, ...sos, ...Array(120).fill(0x11), 0xff, 0xd9, ...extra]);
}

describe("inspectProofImage", () => {
  it("reconoce PNG y JPEG por su contenido, con sus medidas", () => {
    expect(inspectProofImage(png(800, 600))).toMatchObject({ mime: "image/png", width: 800, height: 600 });
    expect(inspectProofImage(jpeg(1080, 1920))).toMatchObject({ mime: "image/jpeg", ext: "jpg", width: 1080, height: 1920 });
  });

  it("rechaza datos pegados después del final de la imagen", () => {
    const html = [...new TextEncoder().encode("<script>alert(1)</script>")];
    expect(inspectProofImage(png(800, 600, html))).toBeNull();
    expect(inspectProofImage(jpeg(800, 600, html))).toBeNull();
  });

  it("rechaza otros archivos y medidas absurdas", () => {
    expect(inspectProofImage(new TextEncoder().encode("%PDF-1.7\n" + "x".repeat(200)))).toBeNull();
    expect(inspectProofImage(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'>" + " ".repeat(200) + "</svg>"))).toBeNull();
    expect(inspectProofImage(new TextEncoder().encode("GIF89a" + "x".repeat(200)))).toBeNull();
    expect(inspectProofImage(png(10, 10))).toBeNull();
    expect(inspectProofImage(png(50_000, 600))).toBeNull();
    expect(inspectProofImage(new Uint8Array())).toBeNull();
  });

  it("limpia el nombre del archivo", () => {
    expect(safeFileName("../../etc/<b>pago\u0000.png")).toBe("bpago.png");
  });
});

describe("nota del comprobante", async () => {
  const { proofAmountOf, proofNote } = await import("@/lib/payments");
  it("guarda y vuelve a leer el valor que indicó el huésped", () => {
    const note = proofNote(150000, "otro valor");
    expect(note).toBe("El huésped indica que pagó $150.000 (otro valor).");
    expect(proofAmountOf(note)).toBe(150000);
    expect(proofAmountOf(proofNote(87000, ""))).toBe(87000);
    expect(proofAmountOf("Pago del abono")).toBeNull();
  });
});
