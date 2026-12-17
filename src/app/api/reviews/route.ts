import type { NextRequest } from "next/server";
import { publicReviews, summariesByCabin } from "@/lib/reviews";
import { fail, route } from "@/lib/server/http";
import { loadPublishedReviews } from "@/lib/server/reviews";
import { createServiceClient } from "@/lib/supabase/server";

// GET /api/reviews[?cabin=ID] → { summaries, reviews }: solo lectura y solo lo publicado (nunca pendientes ni ocultas).
// summaries: promedio, total y distribución por estrellas de cada cabaña; reviews: las últimas 30 de la cabaña pedida
// (sin cabaña, las últimas 30 de todas), con el nombre abreviado y sin datos de la reserva. Caché corta en el CDN.
export const GET = route(async (req: NextRequest) => {
  const cabin = req.nextUrl.searchParams.get("cabin") ?? "";
  if (cabin && !/^[a-z0-9-]{1,60}$/.test(cabin)) return fail(400, "INVALID_QUERY");
  const all = await loadPublishedReviews(createServiceClient());
  return Response.json(
    { summaries: summariesByCabin(all), reviews: publicReviews(all, cabin || undefined) },
    { headers: { "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=600" } },
  );
});
