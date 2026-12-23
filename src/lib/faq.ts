// Preguntas frecuentes de la portada. Las respuestas salen de lo publicado en el panel (servicios, políticas, abono,
// ubicación y cabañas), así no se contradicen con el resto del sitio: si un servicio se oculta, su pregunta no sale.
import { WEB_HOLD_HOURS } from "@/lib/payments";
import type { Cabin, Policy } from "@/lib/config";
import type { SiteConfig, SiteService, SiteTexts } from "@/lib/site";

export function faqOf({ site, texts, services, cabins }: { site: SiteConfig; texts: SiteTexts; services: SiteService[]; cabins: Cabin[] }): Policy[] {
  // Solo los servicios visibles e incluidos (sin etiqueta de valor adicional).
  const has = (icon: string) => services.some((s) => s.visible && s.icon === icon && !s.note);
  const pets = site.policies.find((p) => /mascota/i.test(p.q))?.a.trim();
  const max = Math.max(0, ...cabins.map((c) => c.max));
  const out: (Policy | false)[] = [
    has("desayuno") && { q: "¿Hay desayuno?", a: "Sí. El desayuno está incluido en tu estadía." },
    has("parqueadero") && { q: "¿Hay parqueadero?", a: "Sí. Contamos con parqueadero para los huéspedes." },
    has("mascota") && {
      q: "¿Se permiten mascotas?",
      a: `${pets || "Sí, tu mascota es bienvenida."} Tu mascota no tiene costo adicional y debe estar bajo tu cuidado durante la estadía. Cuéntanos al reservar que vienes con ella.`,
    },
    { q: "¿Dónde están ubicados?", a: `En ${site.address}. ${texts.location.note}`.trim() },
    max > 0 && {
      q: "¿Cuántas personas caben en una cabaña?",
      a: `Depende de la cabaña: la más amplia recibe hasta ${max} personas. Si vienen más, puedes reservar varias cabañas en una misma reserva.`,
    },
    {
      q: "¿Cómo aparto mi cabaña?",
      a: `Reserva en línea y la apartamos durante ${WEB_HOLD_HOURS} horas (como máximo, hasta el final de tu día de llegada). Para confirmarla, paga en ese plazo el abono del ${site.depositPct} % o el valor total.`,
    },
  ];
  return out.filter((x): x is Policy => !!x);
}
