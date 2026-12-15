import "server-only";
import type { Tables } from "@/lib/supabase/database.types";
import type { Db } from "@/lib/server/db";
import { env } from "@/lib/server/env";
import { checkReviewToken, tokenInvitationId } from "@/lib/server/review-token";
import {
  DEFAULT_REVIEW_SETTINGS,
  invitationState,
  type AdminReviews,
  type GuestReview,
  type InvitationView,
  type ReviewInvitation,
  type ReviewSettings,
  type ReviewStage,
  type ReviewStatus,
} from "@/lib/reviews";

// Lectura y escritura de las reseñas en Supabase (tablas guest_reviews, review_invitations y review_settings).

type ReviewRow = Tables<"guest_reviews">;
type InvitationRow = Tables<"review_invitations">;

const toReview = (r: ReviewRow, res?: { check_in: string; check_out: string; unit: number }): GuestReview => ({
  id: r.id,
  reservationCode: r.reservation_code,
  cabinTypeId: r.cabin_type_id,
  unit: res?.unit ?? null,
  stage: r.stage as ReviewStage,
  guestName: r.guest_name,
  rating: r.rating,
  comment: r.comment,
  status: r.status as ReviewStatus,
  checkIn: res?.check_in ?? "",
  checkOut: res?.check_out ?? "",
  createdAt: r.created_at,
  publishedAt: r.published_at,
  moderatedAt: r.moderated_at,
});

const toInvitation = (i: Omit<InvitationRow, "nonce">): ReviewInvitation => ({
  id: i.id,
  reservationCode: i.reservation_code,
  cabinTypeId: i.cabin_type_id,
  stage: i.stage as ReviewStage,
  guestName: i.guest_name,
  email: i.email,
  createdAt: i.created_at,
  expiresAt: i.expires_at,
  usedAt: i.used_at,
});

export const toSettings = (s: Tables<"review_settings"> | null): ReviewSettings =>
  s ? { stayDelayHours: s.stay_delay_hours, afterDelayHours: s.after_delay_hours, linkValidDays: s.link_valid_days } : DEFAULT_REVIEW_SETTINGS;

// Fechas y cabaña (unidad) de cada reserva de la lista.
async function staysOf(sb: Db, codes: string[]) {
  if (!codes.length) return new Map<string, { check_in: string; check_out: string; unit: number }>();
  const { data } = await sb
    .from("reservations")
    .select("code,check_in,check_out,unit")
    .in("code", [...new Set(codes)])
    .throwOnError();
  return new Map(data.map((r) => [r.code, r]));
}

export async function loadReview(sb: Db, id: string): Promise<GuestReview | null> {
  const { data } = await sb.from("guest_reviews").select("*").eq("id", id).maybeSingle().throwOnError();
  if (!data) return null;
  return toReview(data, (await staysOf(sb, [data.reservation_code])).get(data.reservation_code));
}

// Panel → Reseñas: todas las reseñas, las últimas 500 invitaciones y los ajustes.
export async function loadAdminReviews(sb: Db): Promise<AdminReviews> {
  const [{ data: reviews }, { data: invitations }, { data: settings }] = await Promise.all([
    sb.from("guest_reviews").select("*").order("created_at", { ascending: false }).limit(2000).throwOnError(),
    sb
      .from("review_invitations")
      .select("id,reservation_code,cabin_type_id,stage,guest_name,email,expires_at,used_at,created_at")
      .order("created_at", { ascending: false })
      .limit(500)
      .throwOnError(),
    sb.from("review_settings").select("*").maybeSingle().throwOnError(),
  ]);
  const stays = await staysOf(
    sb,
    reviews.map((r) => r.reservation_code),
  );
  return {
    reviews: reviews.map((r) => toReview(r, stays.get(r.reservation_code))),
    invitations: invitations.map(toInvitation),
    settings: toSettings(settings),
  };
}

// Sitio público: solo las publicadas (nunca pendientes ni ocultas), con la fecha de la estadía.
export async function loadPublishedReviews(sb: Db): Promise<GuestReview[]> {
  const { data } = await sb.from("guest_reviews").select("*").eq("status", "published").order("published_at", { ascending: false }).limit(1000).throwOnError();
  const stays = await staysOf(
    sb,
    data.map((r) => r.reservation_code),
  );
  return data.filter((r) => r.status === "published").map((r) => toReview(r, stays.get(r.reservation_code)));
}

// La invitación de un enlace, si la firma es válida (si no, null: mismo trato para «no existe» y «firma falsa»).
export async function invitationOfToken(sb: Db, token: unknown): Promise<InvitationRow | null> {
  const id = tokenInvitationId(token);
  const secret = env.reviewLinkSecret;
  if (!id || !secret) return null;
  const { data } = await sb.from("review_invitations").select("*").eq("id", id).maybeSingle().throwOnError();
  return data && checkReviewToken(secret, token as string, data) ? data : null;
}

// Lo que muestra el formulario: nombre precargado, alojamiento y fechas (sin el código ni el correo).
export async function invitationView(sb: Db, inv: InvitationRow | null): Promise<InvitationView> {
  if (!inv) return { state: "invalid" };
  const [{ data: res }, { data: cabin }] = await Promise.all([
    sb.from("reservations").select("check_in,check_out,status").eq("code", inv.reservation_code).maybeSingle().throwOnError(),
    sb.from("cabin_types").select("nombre").eq("id", inv.cabin_type_id).maybeSingle().throwOnError(),
  ]);
  if (!res || ["cancelled", "expired", "pending_deposit"].includes(res.status)) return { state: "invalid" };
  return {
    state: invitationState({ expiresAt: inv.expires_at, usedAt: inv.used_at }, Date.now()),
    guestName: inv.guest_name,
    cabinName: cabin?.nombre ?? inv.cabin_type_id,
    stage: inv.stage as ReviewStage,
    checkIn: res.check_in,
    checkOut: res.check_out,
    expiresAt: inv.expires_at,
  };
}
