import type { MetadataRoute } from "next";
import { config } from "@/lib/config";

// Páginas públicas que Google debe indexar (se envía en Search Console como /sitemap.xml). Quedan fuera las que llevan
// robots noindex (panel, pagos, invitación a reseñar…) y /privacidad mientras tenga campos legales sin completar.
export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/reservar", "/opiniones", "/mi-reserva", "/politicas"].map((path) => ({ url: new URL(path, config.siteUrl).href }));
}
