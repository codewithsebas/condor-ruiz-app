import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AdminData } from "@/lib/types";
import type { AdminReviews, InvitationView } from "@/lib/reviews";
import type { PublicReviews } from "@/lib/client/api";

// Flujo de reseñas en modo simulado: invitaciones automáticas, enlace, formulario, moderación y lo público.
function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

vi.mock("@/lib/format", async (orig) => ({ ...(await orig<typeof import("@/lib/format")>()), sleep: () => Promise.resolve() }));
const { mockRequest } = await import("@/lib/mock/mock-server");
const login = (email: string) => mockRequest("POST", "/admin/login", { body: { email, password: "x" } });
const reviews = async () => (await mockRequest("GET", "/admin/reviews", {})).data as AdminReviews;
const tokenOf = (url: string) => new URL(url).searchParams.get("t")!;

describe("modo simulado: reseñas de principio a fin", () => {
  beforeAll(() => {
    // 11:00 de Colombia: dentro del horario de envío de las invitaciones.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2030-06-12T16:00:00.000Z"));
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("sessionStorage", memoryStorage());
    vi.stubGlobal("location", { origin: "http://localhost:3000" });
  });
  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("invita una sola vez por reserva y etapa, solo a estadías reales, y deja el correo registrado", async () => {
    await login("jefe@condor.test");
    const { invitations } = await reviews();
    const keys = invitations.map((i) => `${i.reservationCode}:${i.stage}`).sort();
    // ECR-D0102 está en estadía (check-in hace dos días) y ECR-D0107 salió hace 4 días; las demás no aplican.
    expect(keys).toEqual(["ECR-D0102:during_stay", "ECR-D0107:after_checkout"]);
    const data = (await mockRequest("GET", "/admin/data", {})).data as AdminData;
    expect(
      data.emails
        .filter((e) => e.kind.startsWith("review_"))
        .map((e) => e.reservationCode)
        .sort(),
    ).toEqual(["ECR-D0102", "ECR-D0107"]);
    // Otra lectura no duplica nada.
    expect((await reviews()).invitations).toHaveLength(2);
  });

  it("el huésped abre su enlace, envía una reseña (solo una) y queda pendiente", async () => {
    const inv = (await reviews()).invitations.find((i) => i.reservationCode === "ECR-D0107")!;
    const link = await mockRequest("POST", "/admin/reviews", { body: { action: "link", id: inv.id } });
    const t = tokenOf((link.data as { url: string }).url);

    const view = (await mockRequest("GET", "/reviews/invitation", { query: { t } })).data as InvitationView;
    expect(view).toMatchObject({ state: "open", guestName: "Clara Vélez", stage: "after_checkout" });
    expect(((await mockRequest("GET", "/reviews/invitation", { query: { t: "x".repeat(48) } })).data as InvitationView).state).toBe("invalid");

    expect((await mockRequest("POST", "/reviews/invitation", { body: { t, name: "Clara Vélez", rating: 0 } })).status).toBe(422);
    const sent = await mockRequest("POST", "/reviews/invitation", { body: { t, name: "Clara Vélez", rating: 2, comment: "  Faltó agua caliente  " } });
    expect(sent.status).toBe(201);
    expect((await mockRequest("POST", "/reviews/invitation", { body: { t, name: "Clara", rating: 5 } })).status).toBe(409);
    expect(((await mockRequest("GET", "/reviews/invitation", { query: { t } })).data as InvitationView).state).toBe("used");

    const [rv] = (await reviews()).reviews;
    expect(rv).toMatchObject({ status: "pending", rating: 2, comment: "Faltó agua caliente", reservationCode: "ECR-D0107" });
    // Pendiente: nada en el sitio público.
    expect(((await mockRequest("GET", "/reviews", {})).data as PublicReviews).reviews).toEqual([]);
    // Ya enlazada a una reseña usada: el enlace no se vuelve a entregar.
    expect((await mockRequest("POST", "/admin/reviews", { body: { action: "link", id: inv.id } })).status).toBe(409);
  });

  it("el equipo publica, oculta y elimina; recepción no", async () => {
    const [rv] = (await reviews()).reviews;
    await mockRequest("POST", "/admin/logout", {});
    await login("recepcion@condor.test");
    expect((await mockRequest("PATCH", "/admin/reviews", { body: { id: rv.id, action: "publish" } })).status).toBe(403);
    expect((await mockRequest("DELETE", "/admin/reviews", { query: { id: rv.id } })).status).toBe(403);

    await mockRequest("POST", "/admin/logout", {});
    await login("jefe@condor.test");
    expect((await mockRequest("PATCH", "/admin/reviews", { body: { id: rv.id, action: "publish" } })).status).toBe(200);
    const pub = (await mockRequest("GET", "/reviews", { query: { cabin: "estandar" } })).data as PublicReviews;
    expect(pub.summaries.estandar).toEqual({ average: 2, total: 1, distribution: { 1: 0, 2: 1, 3: 0, 4: 0, 5: 0 } });
    expect(pub.reviews.map((r) => r.name)).toEqual(["Clara V."]);

    await mockRequest("PATCH", "/admin/reviews", { body: { id: rv.id, action: "hide" } });
    expect(((await mockRequest("GET", "/reviews", {})).data as PublicReviews).summaries).toEqual({});
    expect((await mockRequest("DELETE", "/admin/reviews", { query: { id: rv.id } })).status).toBe(200);
    expect((await reviews()).reviews).toEqual([]);
  });

  it("el equipo envía a mano la invitación de después de la salida, sin duplicarla", async () => {
    // ECR-D0111 salió hace más de 7 días: nunca recibió invitación automática.
    expect((await reviews()).invitations.some((i) => i.reservationCode === "ECR-D0111")).toBe(false);
    const r = await mockRequest("POST", "/admin/reviews", { body: { action: "invite", code: "ECR-D0111", requestId: crypto.randomUUID() } });
    expect(r.status).toBe(200);
    const again = await mockRequest("POST", "/admin/reviews", { body: { action: "invite", code: "ECR-D0111", requestId: crypto.randomUUID() } });
    expect(again.status).toBe(200);
    expect((await reviews()).invitations.filter((i) => i.reservationCode === "ECR-D0111")).toHaveLength(1);
    // En estadía todavía no; Clara (ECR-D0107) ya dejó su reseña.
    expect((await mockRequest("POST", "/admin/reviews", { body: { action: "invite", code: "ECR-D0102", requestId: crypto.randomUUID() } })).status).toBe(422);
    expect((await mockRequest("POST", "/admin/reviews", { body: { action: "invite", code: "ECR-D0107", requestId: crypto.randomUUID() } })).status).toBe(422);
  });

  it("los ajustes se validan", async () => {
    expect((await mockRequest("PUT", "/admin/reviews", { body: { stayDelayHours: 0, afterDelayHours: 3, linkValidDays: 30 } })).status).toBe(422);
    const ok = await mockRequest("PUT", "/admin/reviews", { body: { stayDelayHours: 4, afterDelayHours: 1, linkValidDays: 14 } });
    expect((ok.data as AdminReviews).settings).toEqual({ stayDelayHours: 4, afterDelayHours: 1, linkValidDays: 14 });
  });
});
