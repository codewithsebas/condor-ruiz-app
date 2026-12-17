import type { NextRequest } from "next/server";
import { STAGE_EMAIL, invalidSettings, invitationState, manualInviteProblem, type ReviewSettings } from "@/lib/reviews";
import { toEmail } from "@/lib/server/db";
import { processOutbox } from "@/lib/server/mailer";
import { env } from "@/lib/server/env";
import { fail, json, readJson, requireAdmin, requireStaff, route } from "@/lib/server/http";
import { reviewToken, reviewUrl } from "@/lib/server/review-token";
import { loadAdminReviews, toSettings } from "@/lib/server/reviews";
import { originOf, siteUrl } from "@/lib/server/site";
import { createActorClient, createServiceClient } from "@/lib/supabase/server";

// Panel → Reseñas. Las lee todo el equipo; publicar, despublicar y ocultar exige el permiso de contenido, eliminar el de
// eliminar registros y los ajustes el de contenido. Nada de esto ocurre solo: cada cambio lo hace una persona del equipo y
// queda en el registro de actividad (createActorClient).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/admin/reviews → { reviews, invitations, settings }
export const GET = route(async () => {
  const { sb, error } = await requireStaff();
  if (error) return error;
  return json(await loadAdminReviews(sb));
});

// PATCH /api/admin/reviews { id, action: "publish" | "unpublish" | "hide" } → la lista actualizada.
export const PATCH = route(async (req: NextRequest) => {
  const { me, error } = await requireAdmin("content");
  if (error) return error;
  const b = await readJson<{ id?: unknown; action?: unknown }>(req);
  const action = b?.action;
  if (typeof b?.id !== "string" || !UUID.test(b.id) || (action !== "publish" && action !== "unpublish" && action !== "hide")) return fail(400, "INVALID_BODY");
  const sb = await createActorClient(me.id);
  const now = new Date().toISOString();
  const patch =
    action === "publish"
      ? { status: "published", published_at: now, moderated_at: now, moderated_by: me.id }
      : action === "hide"
        ? { status: "hidden", moderated_at: now, moderated_by: me.id }
        : { status: "pending", published_at: null, moderated_at: now, moderated_by: me.id };
  const { data } = await sb.from("guest_reviews").update(patch).eq("id", b.id).select("id").maybeSingle().throwOnError();
  if (!data) return fail(404, "NOT_FOUND");
  return json(await loadAdminReviews(sb));
});

// DELETE /api/admin/reviews?id → la lista actualizada. La confirmación la pide el panel.
export const DELETE = route(async (req: NextRequest) => {
  const { me, error } = await requireAdmin("delete");
  if (error) return error;
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!UUID.test(id)) return fail(400, "INVALID_BODY");
  const sb = await createActorClient(me.id);
  const { data } = await sb.from("guest_reviews").delete().eq("id", id).select("id").maybeSingle().throwOnError();
  if (!data) return fail(404, "NOT_FOUND");
  return json(await loadAdminReviews(sb));
});

// PUT /api/admin/reviews { stayDelayHours, afterDelayHours, linkValidDays } → la lista con los ajustes nuevos.
export const PUT = route(async (req: NextRequest) => {
  const { me, error } = await requireAdmin("content");
  if (error) return error;
  const b = await readJson<Partial<Record<keyof ReviewSettings, unknown>>>(req);
  if (!b) return fail(400, "INVALID_BODY");
  const fields = invalidSettings(b);
  if (Object.keys(fields).length) return fail(422, "VALIDATION_ERROR", { fields });
  const s = b as ReviewSettings;
  const sb = await createActorClient(me.id);
  await sb
    .from("review_settings")
    .upsert(
      { id: true, stay_delay_hours: s.stayDelayHours, after_delay_hours: s.afterDelayHours, link_valid_days: s.linkValidDays, updated_by: me.id },
      { onConflict: "id" },
    )
    .throwOnError();
  return json(await loadAdminReviews(sb));
});

// POST /api/admin/reviews
//   { action: "link", id } → { url }: el enlace de una invitación abierta, para enviarlo por WhatsApp. Lo firma el
//     servidor (el nonce nunca sale de aquí).
//   { action: "invite", code, requestId } → envía ya el correo «Reseña después de la salida» de una reserva finalizada
//     (en un grupo, la principal) → { email, reviews }. Usa la invitación de la reserva si existe (si venció, la renueva)
//     o la crea; así el envío automático no repite. Si ese correo está en cola o falló, se reintenta esa fila; si no, se
//     encola uno nuevo. `requestId` hace la solicitud idempotente: repetirla no envía dos correos.
export const POST = route(async (req: NextRequest) => {
  const { me, uid, error } = await requireStaff();
  if (error) return error;
  const b = await readJson<{ action?: unknown; id?: unknown; code?: unknown; requestId?: unknown }>(req);
  if (b?.action === "invite") return invite(req, me.id, uid, b);
  if (b?.action !== "link" || typeof b.id !== "string" || !UUID.test(b.id)) return fail(400, "INVALID_BODY");
  const secret = env.reviewLinkSecret;
  if (!secret) return fail(503, "NOT_CONFIGURED");
  const { data: inv } = await createServiceClient()
    .from("review_invitations")
    .select("id,nonce,expires_at,used_at")
    .eq("id", b.id)
    .maybeSingle()
    .throwOnError();
  if (!inv) return fail(404, "NOT_FOUND");
  const state = invitationState({ expiresAt: inv.expires_at, usedAt: inv.used_at }, Date.now());
  if (state !== "open") return fail(409, state === "used" ? "ALREADY_USED" : "EXPIRED");
  return json({ url: reviewUrl(siteUrl(originOf(req)), reviewToken(secret, inv)) });
});

const STAGE = "after_checkout" as const;
const KIND = STAGE_EMAIL[STAGE];

async function invite(req: NextRequest, actorId: string, uid: string | null, b: { code?: unknown; requestId?: unknown }) {
  if (typeof b.code !== "string" || !UUID.test(String(b.requestId))) return fail(400, "INVALID_BODY");
  const sb = await createActorClient(actorId);
  const { data: row } = await sb.from("reservations").select("code, group_code").eq("code", b.code).maybeSingle().throwOnError();
  if (!row) return fail(404, "NOT_FOUND");
  const code = row.group_code ?? row.code;
  const [{ data: lead }, { data: template }, { data: reviewed }, { data: settings }] = await Promise.all([
    sb.from("reservations").select("code, status, cabin_type_id, guest_full_name, guest_email").eq("code", code).maybeSingle().throwOnError(),
    sb.from("email_templates").select("enabled").eq("kind", KIND).maybeSingle().throwOnError(),
    sb.from("guest_reviews").select("id").eq("reservation_code", code).eq("stage", STAGE).maybeSingle().throwOnError(),
    sb.from("review_settings").select("*").maybeSingle().throwOnError(),
  ]);
  if (!lead) return fail(404, "NOT_FOUND");
  const problem = manualInviteProblem({ status: lead.status, email: lead.guest_email }, { reviewed: !!reviewed, disabled: template?.enabled === false });
  if (problem) return fail(422, "NOT_APPLICABLE", { fields: { email: problem } });

  // La invitación: la de la reserva (renovada si venció) o una nueva.
  const expires = new Date(Date.now() + toSettings(settings).linkValidDays * 864e5).toISOString();
  const { data: inv } = await sb
    .from("review_invitations")
    .select("id, used_at, expires_at")
    .eq("reservation_code", code)
    .eq("stage", STAGE)
    .maybeSingle()
    .throwOnError();
  if (inv?.used_at) return fail(422, "NOT_APPLICABLE", { fields: { email: "El huésped ya dejó su reseña de después de la salida." } });
  if (!inv)
    await sb
      .from("review_invitations")
      .upsert(
        {
          reservation_code: code,
          cabin_type_id: lead.cabin_type_id,
          stage: STAGE,
          guest_name: lead.guest_full_name.slice(0, 160),
          email: lead.guest_email,
          expires_at: expires,
        },
        { onConflict: "reservation_code,stage", ignoreDuplicates: true },
      )
      .throwOnError();
  else if (Date.parse(inv.expires_at) <= Date.now()) await sb.from("review_invitations").update({ expires_at: expires }).eq("id", inv.id).throwOnError();

  // El correo: el que espera en la bandeja (pendiente o fallido) o uno nuevo, enviado ya.
  const { data: waiting } = await sb
    .from("email_outbox")
    .select("id")
    .eq("reservation_code", code)
    .eq("kind", KIND)
    .in("status", ["pending", "failed"])
    .order("created_at", { ascending: false })
    .limit(1)
    .throwOnError();
  let id = waiting[0]?.id;
  if (id) await sb.from("email_outbox").update({ to_email: lead.guest_email }).eq("id", id).throwOnError();
  else {
    const dedupe = `resena-manual:${code}:${String(b.requestId).toLowerCase()}`;
    await sb
      .from("email_outbox")
      .upsert(
        { dedupe_key: dedupe, kind: KIND, reservation_code: code, to_email: lead.guest_email, payload: { stage: STAGE }, created_by: uid },
        { onConflict: "dedupe_key", ignoreDuplicates: true },
      )
      .throwOnError();
    const { data: queued } = await sb.from("email_outbox").select("id, status").eq("dedupe_key", dedupe).maybeSingle().throwOnError();
    if (!queued) return fail(422, "EMAIL_DISABLED", { fields: { email: "El correo «Reseña después de la salida» está apagado en Correos." } });
    id = queued.id;
  }
  const { data: before } = await sb.from("email_outbox").select("status").eq("id", id).single().throwOnError();
  if (before.status !== "sent") await processOutbox(siteUrl(originOf(req)), { ids: [id] });
  const { data: fresh } = await sb.from("email_outbox").select("*").eq("id", id).single().throwOnError();
  return json({ email: toEmail(fresh), reviews: await loadAdminReviews(sb) });
}
