import { describe, expect, it } from "vitest";
import { config, fallbackCabins } from "@/lib/config";
import { faqOf } from "@/lib/faq";
import { defaultTexts, type SiteService } from "@/lib/site";

const site = { ...config, policies: config.policies.map((p, i) => ({ ...p, id: String(i) })) };
const service = (icon: string, p: Partial<SiteService> = {}): SiteService => ({ id: icon, title: icon, description: "", icon, note: "", visible: true, ...p });
const ask = (services: SiteService[]) => faqOf({ site, texts: defaultTexts, services, cabins: fallbackCabins });

describe("preguntas frecuentes", () => {
  it("solo pregunta por los servicios visibles e incluidos", () => {
    const q = ask([service("desayuno"), service("parqueadero", { visible: false }), service("mascota", { note: "Valor adicional" })]).map((x) => x.q);
    expect(q).toContain("¿Hay desayuno?");
    expect(q).not.toContain("¿Hay parqueadero?");
    expect(q).not.toContain("¿Se permiten mascotas?");
  });
  it("responde con la política, el abono y la capacidad publicados", () => {
    const text = ask([service("mascota")])
      .map((x) => x.a)
      .join(" ");
    expect(text).toContain("razas pequeñas");
    expect(text).toContain("30 %");
    expect(text).toContain("hasta 6 personas");
  });
});
