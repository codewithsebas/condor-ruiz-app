// Reseñas de los huéspedes: etapas, quién recibe invitación y cuándo, validación del formulario, filtros del panel y
// agregados públicos. Funciones puras: las usan el servidor, el panel, el sitio público y el modo simulado. Las reglas de
// las invitaciones son las de enqueue_review_invitations (supabase/migrations/20261215000000_resenas_de_huespedes.sql).
import type { CabinTypeId } from "@/lib/config";
import type { FieldErrors, ReservationStatus } from "@/lib/types";

/* ───────────── Tipos ───────────── */

export type ReviewStage = "during_stay" | "after_checkout";
export type ReviewStatus = "pending" | "published" | "hidden";
export type RatingBand = "buenas" | "regulares" | "malas";

export const REVIEW_STAGES: ReviewStage[] = ["during_stay", "after_checkout"];
export const STAGE_LABEL: Record<ReviewStage, string> = { during_stay: "Durante la estadía", after_checkout: "Después de la salida" };
export const STATUS_LABEL: Record<ReviewStatus, string> = { pending: "Pendiente", published: "Publicada", hidden: "Oculta" };
export const BAND_LABEL: Record<RatingBand, string> = { buenas: "Buenas (4–5)", regulares: "Regulares (3)", malas: "Malas (1–2)" };
// El correo de invitación de cada etapa (email_outbox.kind y email_templates.kind).
export const STAGE_EMAIL: Record<ReviewStage, "review_during_stay" | "review_after_checkout"> = {
  during_stay: "review_during_stay",
  after_checkout: "review_after_checkout",
};

// Lo que ve el equipo en el panel.
export type GuestReview = {
  id: string;
  reservationCode: string;
  cabinTypeId: CabinTypeId;
  unit: number | null;
  stage: ReviewStage;
  guestName: string;
  rating: number;
  comment: string;
  status: ReviewStatus;
  checkIn: string;
  checkOut: string;
  createdAt: string;
  publishedAt: string | null;
  moderatedAt: string | null;
};

// Lo que ve cualquiera en el sitio: sin código de reserva ni apellido completo.
export type PublicReview = { id: string; cabinTypeId: CabinTypeId; name: string; rating: number; comment: string; stayMonth: string; createdAt: string };

export type ReviewSummary = { average: number; total: number; distribution: Record<1 | 2 | 3 | 4 | 5, number> };

export type ReviewInvitation = {
  id: string;
  reservationCode: string;
  cabinTypeId: CabinTypeId;
  stage: ReviewStage;
  guestName: string;
  email: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
};

export type ReviewSettings = { stayDelayHours: number; afterDelayHours: number; linkValidDays: number };
export const DEFAULT_REVIEW_SETTINGS: ReviewSettings = { stayDelayHours: 20, afterDelayHours: 3, linkValidDays: 30 };
export const SETTINGS_LIMITS: Record<keyof ReviewSettings, [number, number]> = {
  stayDelayHours: [1, 96],
  afterDelayHours: [0, 168],
  linkValidDays: [3, 120],
};

// Panel → Reseñas: todo de una vez (son pocas).
export type AdminReviews = { reviews: GuestReview[]; invitations: ReviewInvitation[]; settings: ReviewSettings };

// Lo que muestra el formulario público al abrir el enlace.
export type InvitationState = "open" | "used" | "expired" | "invalid";
export type InvitationView = {
  state: InvitationState;
  guestName?: string;
  cabinName?: string;
  stage?: ReviewStage;
  checkIn?: string;
  checkOut?: string;
  expiresAt?: string;
};

export type ReviewInput = { name: string; rating: number; comment: string };

/* ───────────── Reglas ───────────── */

export const NAME_MIN = 2;
export const NAME_MAX = 80;
export const COMMENT_MAX = 1500;
// Después de la salida solo se invita a quien salió hace una semana o menos (al estrenar el módulo no se escribe a
// huéspedes de hace meses).
export const AFTER_CHECKOUT_MAX_DAYS = 7;
// Horario de envío (hora de Colombia): de 9:00 a 19:59.
export const SEND_FROM_HOUR = 9;
export const SEND_TO_HOUR = 19;

const TZ_OFFSET_MS = -5 * 36e5; // Colombia, sin horario de verano
const localHour = (now: number) => new Date(now + TZ_OFFSET_MS).getUTCHours();
const localDate = (now: number) => new Date(now + TZ_OFFSET_MS).toISOString().slice(0, 10);
// «2026-12-18» a las «12:00» de Colombia → milisegundos.
const localTime = (date: string, hhmm: string) => Date.parse(`${date}T${(hhmm || "12:00").slice(0, 5)}:00-05:00`);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

export const inSendingWindow = (now: number) => localHour(now) >= SEND_FROM_HOUR && localHour(now) <= SEND_TO_HOUR;

export const validEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim()) && s.trim().length <= 160;

export type EligibilityReservation = {
  code: string;
  status: ReservationStatus;
  source?: string;
  groupCode?: string | null;
  checkedInAt: string | null;
  checkedOutAt?: string | null; // check-out real (vacío: cuenta la hora de salida programada)
  checkOut: string;
  email: string;
};

export type EligibilityContext = {
  now: number;
  settings: ReviewSettings;
  checkOutTime: string; // "12:00"
  invited: Set<string>; // claves «código:etapa» ya invitadas (ver dedupeKey)
  reviewedDuringStay: Set<string>; // reservas con reseña de la etapa «durante la estadía»
  disabled?: Set<ReviewStage>; // etapas con su correo apagado en Correos
};

export const dedupeKey = (code: string, stage: ReviewStage) => `resena:${code}:${stage}`;

// La etapa cuya invitación toca ahora para la reserva (o null): durante la estadía, después de la salida o ninguna.
export function reviewStageDue(r: EligibilityReservation, ctx: EligibilityContext): ReviewStage | null {
  if (!inSendingWindow(ctx.now)) return null;
  if (r.source === "import") return null;
  if (r.groupCode && r.groupCode !== r.code) return null; // en un grupo, solo la principal
  if (!validEmail(r.email ?? "")) return null;
  const checkout = localTime(r.checkOut, ctx.checkOutTime);
  const due = (stage: ReviewStage) => !ctx.invited.has(dedupeKey(r.code, stage)) && !ctx.disabled?.has(stage);
  if (r.status === "checked_in") {
    if (!r.checkedInAt || !due("during_stay")) return null;
    const ready = Date.parse(r.checkedInAt) + ctx.settings.stayDelayHours * 36e5 <= ctx.now;
    return ready && ctx.now < checkout ? "during_stay" : null;
  }
  if (r.status === "completed") {
    if (!due("after_checkout") || ctx.reviewedDuringStay.has(r.code)) return null;
    // Desde el check-out real; si no se registró (reservas de antes), desde la hora de salida programada.
    const left = r.checkedOutAt ? Date.parse(r.checkedOutAt) : checkout;
    const ready = ctx.now >= left + ctx.settings.afterDelayHours * 36e5;
    const recent = daysBetween(localDate(left), localDate(ctx.now)) <= AFTER_CHECKOUT_MAX_DAYS;
    return ready && recent ? "after_checkout" : null;
  }
  // Pendientes, confirmadas, reprogramadas, canceladas y vencidas: nunca.
  return null;
}

// Envío manual (panel): la invitación de «después de la salida» de una reserva finalizada, cuando el equipo lo pide. El
// motivo por el que no se puede (o null). Lo usan el panel (botón deshabilitado), la API y el modo simulado.
export function manualInviteProblem(r: { status: ReservationStatus; email: string }, o: { reviewed: boolean; disabled: boolean }): string | null {
  if (r.status !== "completed") return "Solo se envía a reservas finalizadas (después del check-out).";
  if (!validEmail(r.email ?? "")) return "El huésped no tiene un correo válido.";
  if (o.disabled) return "El correo «Reseña después de la salida» está apagado en Correos.";
  if (o.reviewed) return "El huésped ya dejó su reseña de después de la salida.";
  return null;
}

// Estado de una invitación para el formulario.
export function invitationState(inv: Pick<ReviewInvitation, "expiresAt" | "usedAt">, now: number): Exclude<InvitationState, "invalid"> {
  if (inv.usedAt) return "used";
  return Date.parse(inv.expiresAt) <= now ? "expired" : "open";
}

export const cleanName = (s: string) => s.replace(/\s+/g, " ").trim();
export const cleanComment = (s: string) =>
  s
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

// Errores por campo del formulario (los mismos que revisa submit_guest_review).
export function validateReview(input: Partial<Record<keyof ReviewInput, unknown>>): FieldErrors {
  const f: FieldErrors = {};
  const name = typeof input.name === "string" ? cleanName(input.name) : "";
  if (name.length < NAME_MIN || name.length > NAME_MAX) f.name = `Escribe tu nombre (de ${NAME_MIN} a ${NAME_MAX} caracteres).`;
  if (!Number.isInteger(input.rating) || (input.rating as number) < 1 || (input.rating as number) > 5) f.rating = "Elige de 1 a 5 estrellas.";
  if (input.comment !== undefined && typeof input.comment !== "string") f.comment = "El comentario no es válido.";
  else if (cleanComment((input.comment as string | undefined) ?? "").length > COMMENT_MAX) f.comment = `Máximo ${COMMENT_MAX} caracteres.`;
  return f;
}

export function invalidSettings(s: Partial<Record<keyof ReviewSettings, unknown>>): FieldErrors {
  const f: FieldErrors = {};
  for (const k of Object.keys(SETTINGS_LIMITS) as (keyof ReviewSettings)[]) {
    const [min, max] = SETTINGS_LIMITS[k];
    const v = s[k];
    if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) f[k] = `De ${min} a ${max}.`;
  }
  return f;
}

/* ───────────── Panel: filtros ───────────── */

export const bandOf = (rating: number): RatingBand => (rating >= 4 ? "buenas" : rating === 3 ? "regulares" : "malas");

export type ReviewFilters = {
  band?: RatingBand | "todas";
  cabin?: string; // "" = todas
  status?: ReviewStatus | "todos";
  stage?: ReviewStage | "todas";
  from?: string | null; // fecha de la reseña (día de Colombia), incluida
  to?: string | null;
  q?: string; // nombre o comentario
};

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function filterReviews<
  T extends Pick<GuestReview, "rating" | "cabinTypeId" | "status" | "stage" | "createdAt" | "guestName" | "comment" | "reservationCode">,
>(list: T[], f: ReviewFilters): T[] {
  const needle = fold((f.q ?? "").trim());
  return list.filter((r) => {
    if (f.band && f.band !== "todas" && bandOf(r.rating) !== f.band) return false;
    if (f.cabin && r.cabinTypeId !== f.cabin) return false;
    if (f.status && f.status !== "todos" && r.status !== f.status) return false;
    if (f.stage && f.stage !== "todas" && r.stage !== f.stage) return false;
    const day = localDate(Date.parse(r.createdAt));
    if (f.from && day < f.from) return false;
    if (f.to && day > f.to) return false;
    if (needle && !fold(`${r.guestName} ${r.comment} ${r.reservationCode}`).includes(needle)) return false;
    return true;
  });
}

/* ───────────── Sitio público ───────────── */

// «Ana María Gómez» → «Ana María G.»; un solo nombre queda igual.
export function publicName(fullName: string) {
  const parts = cleanName(fullName).split(" ").filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? "Huésped";
  const last = parts.at(-1)!;
  const firsts = parts.length > 2 ? parts.slice(0, 2) : parts.slice(0, 1);
  return `${firsts.join(" ")} ${last[0].toUpperCase()}.`;
}

// Promedio (un decimal), total y cuántas hay de cada estrella. Solo cuentan las publicadas.
export function summarize(list: Pick<GuestReview, "rating" | "status">[]): ReviewSummary {
  const distribution: ReviewSummary["distribution"] = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;
  let total = 0;
  for (const r of list) {
    if (r.status !== "published" || !Number.isInteger(r.rating) || r.rating < 1 || r.rating > 5) continue;
    distribution[r.rating as 1 | 2 | 3 | 4 | 5]++;
    sum += r.rating;
    total++;
  }
  return { average: total ? Math.round((sum / total) * 10) / 10 : 0, total, distribution };
}

// Resumen por cabaña de las publicadas.
export function summariesByCabin(list: Pick<GuestReview, "rating" | "status" | "cabinTypeId">[]): Record<string, ReviewSummary> {
  const by = new Map<string, Pick<GuestReview, "rating" | "status">[]>();
  for (const r of list) if (r.status === "published") by.set(r.cabinTypeId, [...(by.get(r.cabinTypeId) ?? []), r]);
  return Object.fromEntries([...by].map(([k, v]) => [k, summarize(v)]));
}

// Lo que se publica de una reseña: solo si está publicada (nunca pendientes ni ocultas), de la más nueva a la más antigua.
export function publicReviews(list: GuestReview[], cabin?: string, limit = 30): PublicReview[] {
  return list
    .filter((r) => r.status === "published" && (!cabin || r.cabinTypeId === cabin))
    .sort((a, b) => ((a.publishedAt ?? a.createdAt) < (b.publishedAt ?? b.createdAt) ? 1 : -1))
    .slice(0, limit)
    .map((r) => ({
      id: r.id,
      cabinTypeId: r.cabinTypeId,
      name: publicName(r.guestName),
      rating: r.rating,
      comment: r.comment,
      stayMonth: r.checkIn.slice(0, 7),
      createdAt: r.createdAt,
    }));
}

// «4,8» con coma decimal.
export const fmtAverage = (n: number) => n.toLocaleString("es-CO", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
