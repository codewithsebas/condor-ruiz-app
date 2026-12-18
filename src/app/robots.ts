import type { MetadataRoute } from "next";
import { config } from "@/lib/config";

// Nada se bloquea aquí: Google debe poder abrir las páginas privadas para leer su noindex.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/" }, sitemap: `${config.siteUrl}/sitemap.xml` };
}
