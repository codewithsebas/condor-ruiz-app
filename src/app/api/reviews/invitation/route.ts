import type { NextRequest } from "next/server";
import { cleanComment, cleanName, validateReview } from "@/lib/reviews";
import { fail, json, readJson, route } from "@/lib/server/http";
import { invitationOfToken, invitationView } from "@/lib/server/reviews";
import { createServiceClient } from "@/lib/supabase/server";

// Formulario público de reseña (/resena?t=…). No pide cuenta: el enlace firmado de la invitación es la llave.

// GET /api/reviews/invitation?t → { state, guestName, cabinName, stage, checkIn, checkOut, expiresAt }.
// state: open (se puede reseñar), used (ya la dejó), expired (venció) o invalid (enlace falso, de otra reserva o anulada).
export const GET = route(async (req: NextRequest) => {
  const sb = createServiceClient();
  return json(await invitationView(sb, await invitationOfToken(sb, req.nextUrl.searchParams.get("t"))));
});

// Errores de submit_guest_review → respuesta.
const DB_ERRORS: Record<string, [number, string]> = {
  NOT_FOUND: [404, "INVALID_LINK"],
  NOT_APPLICABLE: [404, "INVALID_LINK"],
  DUPLICATE: [409, "ALREADY_REVIEWED"],
  EXPIRED: [410, "EXPIRED"],
  INVALID_RATING: [422, "VALIDATION_ERROR"],
  INVALID_NAME: [422, "VALIDATION_ERROR"],
  INVALID_COMMENT: [422, "VALIDATION_ERROR"],
};

// POST /api/reviews/invitation { t, name, rating, comment } → 201 { ok }. Una reseña por invitación (reserva y etapa):
// la segunda responde 409. Queda pendiente hasta que el equipo la publique.
export const POST = route(async (req: NextRequest) => {
  const b = await readJson<{ t?: unknown; name?: unknown; rating?: unknown; comment?: unknown }>(req);
  if (!b) return fail(400, "INVALID_BODY");
  const fields = validateReview(b);
  if (Object.keys(fields).length) return fail(422, "VALIDATION_ERROR", { fields });
  const sb = createServiceClient();
  const inv = await invitationOfToken(sb, b.t);
  const view = await invitationView(sb, inv);
  if (!inv || view.state === "invalid") return fail(404, "INVALID_LINK");
  if (view.state === "used") return fail(409, "ALREADY_REVIEWED");
  if (view.state === "expired") return fail(410, "EXPIRED");
  const { error } = await sb.rpc("submit_guest_review", {
    p_invitation: inv.id,
    p_name: cleanName(b.name as string),
    p_rating: b.rating as number,
    p_comment: cleanComment((b.comment as string | undefined) ?? ""),
  });
  if (error) {
    const hit = Object.keys(DB_ERRORS).find((k) => error.message === k || error.message.startsWith(k));
    if (!hit) throw error;
    const [status, code] = DB_ERRORS[hit];
    return fail(status, code);
  }
  return json({ ok: true }, 201);
});
