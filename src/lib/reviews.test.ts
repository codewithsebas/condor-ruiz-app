import { describe, expect, it } from "vitest";
import {
  DEFAULT_REVIEW_SETTINGS,
  bandOf,
  dedupeKey,
  filterReviews,
  invalidSettings,
  invitationState,
  manualInviteProblem,
  inSendingWindow,
  publicName,
  publicReviews,
  reviewStageDue,
  summariesByCabin,
  summarize,
  validateReview,
  type EligibilityContext,
  type EligibilityReservation,
  type GuestReview,
} from "@/lib/reviews";
import { checkReviewToken, reviewToken, tokenInvitationId } from "@/lib/server/review-token";

// 18 dic 2030, 11:00 de Colombia (16:00 UTC): dentro del horario de envío.
const NOW = Date.parse("2030-12-18T11:00:00-05:00");
const H = 36e5;

const ctx = (over: Partial<EligibilityContext> = {}): EligibilityContext => ({
  now: NOW,
  settings: DEFAULT_REVIEW_SETTINGS,
  checkOutTime: "12:00",
  invited: new Set(),
  reviewedDuringStay: new Set(),
  ...over,
});
const stay = (over: Partial<EligibilityReservation> = {}): EligibilityReservation => ({
  code: "ECR-A1",
  status: "checked_in",
  source: "web",
  groupCode: null,
  checkedInAt: new Date(NOW - 21 * H).toISOString(),
  checkOut: "2030-12-19",
  email: "ana@ejemplo.com",
  ...over,
});

describe("etapas y elegibilidad de las invitaciones", () => {
  it("durante la estadía: después de las horas configuradas desde el check-in y antes de la salida", () => {
    expect(reviewStageDue(stay(), ctx())).toBe("during_stay");
    expect(reviewStageDue(stay({ checkedInAt: new Date(NOW - 19 * H).toISOString() }), ctx())).toBeNull();
    expect(
      reviewStageDue(stay({ checkedInAt: new Date(NOW - 2 * H).toISOString() }), ctx({ settings: { ...DEFAULT_REVIEW_SETTINGS, stayDelayHours: 1 } })),
    ).toBe("during_stay");
    // Ya pasó la hora de salida (12:00 del 18): no se invita «durante» la estadía.
    const out = stay({ checkOut: "2030-12-18", checkedInAt: new Date(NOW - 30 * H).toISOString() });
    expect(reviewStageDue(out, ctx())).toBe("during_stay");
    expect(reviewStageDue(out, ctx({ now: Date.parse("2030-12-18T12:00:00-05:00") }))).toBeNull();
    expect(reviewStageDue(stay({ checkedInAt: null }), ctx())).toBeNull();
  });

  it("después de la salida: reserva finalizada, pasadas las horas configuradas y como máximo 7 días después", () => {
    const done = stay({ status: "completed", checkOut: "2030-12-18" });
    // Salida a las 12:00 + 3 h = 15:00; a las 11:00 aún no.
    expect(reviewStageDue(done, ctx())).toBeNull();
    expect(reviewStageDue(done, ctx({ now: Date.parse("2030-12-18T15:00:00-05:00") }))).toBe("after_checkout");
    expect(reviewStageDue(stay({ status: "completed", checkOut: "2030-12-11" }), ctx())).toBe("after_checkout");
    expect(reviewStageDue(stay({ status: "completed", checkOut: "2030-12-10" }), ctx())).toBeNull();
    // Si dejó su reseña durante la estadía, no se le vuelve a pedir.
    expect(reviewStageDue(stay({ status: "completed", checkOut: "2030-12-15" }), ctx({ reviewedDuringStay: new Set(["ECR-A1"]) }))).toBeNull();
  });

  it("con check-out anticipado cuenta desde el check-out real", () => {
    // Salida programada en 5 días; se fue hace 4 horas.
    const early = stay({ status: "completed", checkOut: "2030-12-23", checkedOutAt: new Date(NOW - 4 * H).toISOString() });
    expect(reviewStageDue(early, ctx())).toBe("after_checkout");
    expect(reviewStageDue({ ...early, checkedOutAt: new Date(NOW - 2 * H).toISOString() }, ctx())).toBeNull();
    expect(
      reviewStageDue({ ...early, checkedOutAt: new Date(NOW - 1).toISOString() }, ctx({ settings: { ...DEFAULT_REVIEW_SETTINGS, afterDelayHours: 0 } })),
    ).toBe("after_checkout");
    // Sin check-out real registrado, espera la salida programada.
    expect(reviewStageDue({ ...early, checkedOutAt: null }, ctx())).toBeNull();
    // Hace más de 7 días: ya no.
    expect(reviewStageDue({ ...early, checkedOutAt: new Date(NOW - 8 * 24 * H).toISOString() }, ctx())).toBeNull();
  });

  it("respeta el estado real de la reserva, el origen, los grupos y el correo", () => {
    for (const status of ["pending_deposit", "confirmed", "rescheduled", "cancelled", "expired"] as const)
      expect(reviewStageDue(stay({ status }), ctx())).toBeNull();
    expect(reviewStageDue(stay({ source: "import" }), ctx())).toBeNull();
    expect(reviewStageDue(stay({ groupCode: "ECR-OTRA" }), ctx())).toBeNull();
    expect(reviewStageDue(stay({ groupCode: "ECR-A1" }), ctx())).toBe("during_stay");
    expect(reviewStageDue(stay({ email: "sin-correo" }), ctx())).toBeNull();
  });

  it("solo en horario de envío (9:00 a 19:59 de Colombia) y no con el correo apagado", () => {
    expect(inSendingWindow(Date.parse("2030-12-18T08:59:00-05:00"))).toBe(false);
    expect(inSendingWindow(Date.parse("2030-12-18T09:00:00-05:00"))).toBe(true);
    expect(inSendingWindow(Date.parse("2030-12-18T19:59:00-05:00"))).toBe(true);
    expect(inSendingWindow(Date.parse("2030-12-18T20:00:00-05:00"))).toBe(false);
    expect(reviewStageDue(stay(), ctx({ now: Date.parse("2030-12-18T22:00:00-05:00") }))).toBeNull();
    expect(reviewStageDue(stay(), ctx({ disabled: new Set(["during_stay"]) }))).toBeNull();
  });
});

describe("envío manual de la invitación de después de la salida", () => {
  const ok = { reviewed: false, disabled: false };
  it("solo a reservas finalizadas, con correo, con el correo encendido y sin reseña previa", () => {
    expect(manualInviteProblem({ status: "completed", email: "a@b.co" }, ok)).toBeNull();
    for (const status of ["checked_in", "confirmed", "pending_deposit", "cancelled", "expired", "rescheduled"] as const)
      expect(manualInviteProblem({ status, email: "a@b.co" }, ok)).toMatch(/finalizadas/);
    expect(manualInviteProblem({ status: "completed", email: "x" }, ok)).toMatch(/correo válido/);
    expect(manualInviteProblem({ status: "completed", email: "a@b.co" }, { ...ok, disabled: true })).toMatch(/apagado/);
    expect(manualInviteProblem({ status: "completed", email: "a@b.co" }, { ...ok, reviewed: true })).toMatch(/ya dejó/);
  });
});

describe("deduplicación por reserva y etapa", () => {
  it("una reserva ya invitada en una etapa no se vuelve a invitar en esa etapa", () => {
    expect(dedupeKey("ECR-A1", "during_stay")).toBe("resena:ECR-A1:during_stay");
    expect(reviewStageDue(stay(), ctx({ invited: new Set([dedupeKey("ECR-A1", "during_stay")]) }))).toBeNull();
    // La otra etapa sigue su propio camino.
    const done = stay({ status: "completed", checkOut: "2030-12-15" });
    expect(reviewStageDue(done, ctx({ invited: new Set([dedupeKey("ECR-A1", "during_stay")]) }))).toBe("after_checkout");
    expect(reviewStageDue(done, ctx({ invited: new Set([dedupeKey("ECR-A1", "after_checkout")]) }))).toBeNull();
  });

  it("una invitación usada o vencida ya no abre el formulario", () => {
    expect(invitationState({ expiresAt: new Date(NOW + H).toISOString(), usedAt: null }, NOW)).toBe("open");
    expect(invitationState({ expiresAt: new Date(NOW - 1).toISOString(), usedAt: null }, NOW)).toBe("expired");
    expect(invitationState({ expiresAt: new Date(NOW + H).toISOString(), usedAt: new Date(NOW).toISOString() }, NOW)).toBe("used");
  });
});

describe("token del enlace", () => {
  const inv = { id: "3f2a1c4e-0b5d-4e6f-8a9b-1c2d3e4f5a6b", nonce: "a".repeat(48) };
  it("es único por invitación y solo vale con el mismo secreto y nonce", () => {
    const t = reviewToken("secreto", inv);
    expect(tokenInvitationId(t)).toBe(inv.id);
    expect(checkReviewToken("secreto", t, inv)).toBe(true);
    expect(checkReviewToken("otro", t, inv)).toBe(false);
    expect(checkReviewToken("secreto", t, { ...inv, nonce: "b".repeat(48) })).toBe(false);
    expect(reviewToken("secreto", { ...inv, nonce: "b".repeat(48) })).not.toBe(t);
  });
  it("rechaza tokens mal formados o alterados", () => {
    const t = reviewToken("secreto", inv);
    expect(tokenInvitationId("hola")).toBeNull();
    expect(tokenInvitationId(`${t}.x`)).toBeNull();
    expect(tokenInvitationId(123)).toBeNull();
    const tampered = t.slice(0, -1) + (t.endsWith("A") ? "B" : "A");
    expect(checkReviewToken("secreto", tampered, inv)).toBe(false);
    expect(checkReviewToken("secreto", t, { ...inv, id: "00000000-0000-4000-8000-000000000000" })).toBe(false);
    expect(() => reviewToken("", inv)).toThrow();
  });
});

describe("validación del formulario y de los ajustes", () => {
  it("pide nombre y de 1 a 5 estrellas; el comentario es opcional y con tope", () => {
    expect(validateReview({ name: "Ana", rating: 5, comment: "" })).toEqual({});
    expect(validateReview({ name: "Ana", rating: 4 })).toEqual({});
    expect(Object.keys(validateReview({ name: " ", rating: 0, comment: "x".repeat(1501) }))).toEqual(["name", "rating", "comment"]);
    expect(validateReview({ name: "Ana", rating: 4.5 }).rating).toBeTruthy();
    expect(validateReview({ name: "Ana", rating: "5" as unknown as number }).rating).toBeTruthy();
  });
  it("ajustes dentro de sus límites", () => {
    expect(invalidSettings(DEFAULT_REVIEW_SETTINGS)).toEqual({});
    expect(Object.keys(invalidSettings({ stayDelayHours: 0, afterDelayHours: 200, linkValidDays: 1.5 }))).toEqual([
      "stayDelayHours",
      "afterDelayHours",
      "linkValidDays",
    ]);
  });
});

const review = (over: Partial<GuestReview>): GuestReview => ({
  id: Math.random().toString(36).slice(2),
  reservationCode: "ECR-A1",
  cabinTypeId: "estandar",
  unit: 1,
  stage: "after_checkout",
  guestName: "Ana María Gómez",
  rating: 5,
  comment: "Hermosa vista",
  status: "published",
  checkIn: "2030-12-10",
  checkOut: "2030-12-12",
  createdAt: "2030-12-13T15:00:00.000Z",
  publishedAt: "2030-12-13T16:00:00.000Z",
  moderatedAt: "2030-12-13T16:00:00.000Z",
  ...over,
});

describe("filtros del panel", () => {
  const list = [
    review({ id: "a", rating: 5, status: "published" }),
    review({ id: "b", rating: 3, status: "pending", cabinTypeId: "premium", guestName: "Luis Martínez", comment: "Faltó agua caliente" }),
    review({ id: "c", rating: 1, status: "hidden", createdAt: "2030-11-02T15:00:00.000Z", stage: "during_stay" }),
    review({ id: "d", rating: 2, status: "pending", comment: "Ruido en la noche" }),
  ];
  const ids = (f: Parameters<typeof filterReviews>[1]) => filterReviews(list, f).map((r) => r.id);

  it("buenas, regulares y malas", () => {
    expect(bandOf(4)).toBe("buenas");
    expect(bandOf(3)).toBe("regulares");
    expect(bandOf(2)).toBe("malas");
    expect(ids({ band: "buenas" })).toEqual(["a"]);
    expect(ids({ band: "regulares" })).toEqual(["b"]);
    expect(ids({ band: "malas" })).toEqual(["c", "d"]);
  });
  it("alojamiento, estado, etapa y fecha de la reseña", () => {
    expect(ids({ cabin: "premium" })).toEqual(["b"]);
    expect(ids({ status: "pending" })).toEqual(["b", "d"]);
    expect(ids({ status: "hidden" })).toEqual(["c"]);
    expect(ids({ stage: "during_stay" })).toEqual(["c"]);
    expect(ids({ from: "2030-12-01" })).toEqual(["a", "b", "d"]);
    expect(ids({ to: "2030-11-30" })).toEqual(["c"]);
  });
  it("búsqueda por nombre y comentario, sin tildes ni mayúsculas", () => {
    expect(ids({ q: "martinez" })).toEqual(["b"]);
    expect(ids({ q: "RUIDO" })).toEqual(["d"]);
    expect(ids({ q: "agua", band: "malas" })).toEqual([]);
  });
});

describe("agregados públicos", () => {
  it("promedio, total y distribución solo con las publicadas", () => {
    const s = summarize([
      review({ rating: 5 }),
      review({ rating: 4 }),
      review({ rating: 4 }),
      review({ rating: 1, status: "pending" }),
      review({ rating: 1, status: "hidden" }),
    ]);
    expect(s).toEqual({ average: 4.3, total: 3, distribution: { 1: 0, 2: 0, 3: 0, 4: 2, 5: 1 } });
    expect(summarize([])).toEqual({ average: 0, total: 0, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } });
  });
  it("por cabaña", () => {
    const by = summariesByCabin([
      review({ rating: 5 }),
      review({ rating: 3, cabinTypeId: "premium" }),
      review({ rating: 1, cabinTypeId: "premium", status: "pending" }),
    ]);
    expect(by.estandar.total).toBe(1);
    expect(by.premium).toMatchObject({ total: 1, average: 3 });
  });
  it("nunca muestra pendientes ni ocultas, ni datos de la reserva", () => {
    const out = publicReviews([review({ id: "p" }), review({ id: "x", status: "pending" }), review({ id: "y", status: "hidden" })]);
    expect(out.map((r) => r.id)).toEqual(["p"]);
    expect(out[0]).not.toHaveProperty("reservationCode");
    expect(out[0].name).toBe("Ana María G.");
    expect(publicReviews([review({ cabinTypeId: "premium" })], "estandar")).toEqual([]);
  });
  it("nombre público: primer nombre (o dos) e inicial del apellido", () => {
    expect(publicName("luis  martínez")).toBe("luis M.");
    expect(publicName("Clara")).toBe("Clara");
    expect(publicName("  ")).toBe("Huésped");
  });
});

describe("correo de invitación", async () => {
  const { reviewInvitationEmail, sampleEmail } = await import("@/lib/emails");
  const { defaultContent, mergeSite } = await import("@/lib/site");
  const c = mergeSite(defaultContent.settings, defaultContent.policies, defaultContent.texts);
  const d = {
    nombre: "Laura <b>Gómez</b>",
    codigo: "ECR-7W9DX",
    cabana: "Cabaña Doble",
    checkIn: "2030-12-10",
    checkOut: "2030-12-12",
    adultos: 2,
    ninos: 0,
    logoUrl: "cid:logo",
    resenaUrl: "https://condor.test/resena?t=abc.def",
    vence: "2031-01-10T15:00:00Z",
    whatsappUrl: "https://wa.me/1",
  };
  it("lleva el enlace personal, las estrellas que preeligen la calificación y escapa el nombre", () => {
    const e = reviewInvitationEmail(c, { ...d, etapa: "after_checkout" });
    expect(e.html).toContain("https://condor.test/resena?t=abc.def&amp;r=5");
    expect(e.text).toContain("https://condor.test/resena?t=abc.def");
    expect(e.html).not.toContain("<b>Gómez</b>");
    expect(e.subject).toContain("Laura");
  });
  it("cada etapa tiene su texto y respeta los textos cambiados en Correos", () => {
    expect(reviewInvitationEmail(c, { ...d, etapa: "during_stay" }).subject).toContain("ECR-7W9DX");
    const custom = { ...c, emailTexts: { review_during_stay: { subject: "Hola {nombre}, ¿todo bien en {cabana}?" } } };
    expect(reviewInvitationEmail(custom, { ...d, etapa: "during_stay" }).subject).toBe("Hola Laura, ¿todo bien en Cabaña Doble?");
    expect(sampleEmail(c, "review_after_checkout").subject).toBeTruthy();
  });
});
