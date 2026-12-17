import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityPage, AdminData, Employee } from "@/lib/types";

// Almacenamiento del navegador en memoria (el modo simulado guarda todo en localStorage y sessionStorage).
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

describe("modo simulado: superadministrador y registro de actividad", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("sessionStorage", memoryStorage());
  });

  it("un administrador no crea superadministradores ni ve el registro", async () => {
    await login("jefe@condor.test");
    const created = await mockRequest("POST", "/admin/employees", {
      body: { email: "s@condor.test", name: "Súper", role: "superadmin", password: "12345678" },
    });
    expect(created.status).toBe(403);
    expect((await mockRequest("GET", "/admin/activity", {})).status).toBe(403);
  });

  it("un superadministrador crea uno y el administrador no puede cambiarlo", async () => {
    await login("super@condor.test");
    const r = await mockRequest("POST", "/admin/employees", { body: { email: "s2@condor.test", name: "Otra", role: "superadmin", password: "12345678" } });
    expect(r.status).toBe(201);
    const target = (r.data as Employee[]).find((e) => e.email === "s2@condor.test")!;

    await mockRequest("POST", "/admin/logout", {});
    await login("jefe@condor.test");
    // El administrador entra con otra cuenta del mismo navegador: la lista simulada se conserva.
    expect((await mockRequest("PUT", "/admin/employees", { body: { id: target.id, active: false } })).status).toBe(403);
    expect((await mockRequest("PUT", "/admin/employees", { body: { id: target.id, role: "admin" } })).status).toBe(403);
    expect((await mockRequest("DELETE", "/admin/employees", { query: { id: target.id } })).status).toBe(403);
  });

  it("registra inicios de sesión y cambios, y los filtra", async () => {
    await login("super@condor.test");
    await mockRequest("POST", "/admin/login", { body: { email: "nadie@condor.test", password: "" } }); // fallido
    await mockRequest("POST", "/admin/employees", { body: { email: "r@condor.test", name: "Recep", role: "recepcion", password: "12345678" } });

    const sessions = (await mockRequest("GET", "/admin/activity", { query: { view: "sessions" } })).data as ActivityPage;
    expect(sessions.items.map((e) => e.action)).toEqual(["login_failed", "login"]);

    const changes = (await mockRequest("GET", "/admin/activity", { query: { entity: "employees" } })).data as ActivityPage;
    expect(changes.total).toBe(1);
    expect(changes.items[0]).toMatchObject({ action: "insert", entity: "employees", actor: { role: "superadmin" } });
    expect(changes.items[0].changes?.password).toEqual(["…", "nueva"]);
  });
});

describe("sin sobreventa por la API", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("sessionStorage", memoryStorage());
  });

  const guest = { fullName: "Ana María Nieves", docType: "CC", docNumber: "99887766", email: "ana@x.co", phone: "+573001112222", city: "Ibagué" };
  const stay = { checkIn: "2099-12-19", checkOut: "2099-12-20" };
  // Misma cabaña y mismas noches, como desde /reservar.
  const book = () =>
    mockRequest("POST", "/reservations", {
      body: {
        ...stay,
        cabinTypeId: "estandar",
        adults: 2,
        children: 0,
        pet: { hasPet: false, smallBreedConfirmed: false },
        decoration: { requested: false, occasion: "", notes: "" },
        estimatedArrival: "15:00",
        guest,
        specialRequests: "",
        consents: { policies: true, dataProcessing: true, marketing: false },
      },
    });
  const units = async () => {
    const d = (await mockRequest("GET", "/admin/data", {})).data as AdminData;
    return d.reservations.filter((r) => r.checkIn === stay.checkIn && r.status === "pending_deposit").map((r) => r.unit);
  };

  it("cada reserva toma una cabaña distinta y, sin cabañas libres, la siguiente se rechaza; al cancelar una, se libera", async () => {
    await login("super@condor.test");
    expect([(await book()).status, (await book()).status]).toEqual([201, 201]);
    expect((await units()).sort()).toEqual([1, 2]);
    const third = await book();
    expect([third.status, (third.data as { error: string }).error]).toEqual([409, "DATES_UNAVAILABLE"]);
    const d = (await mockRequest("GET", "/admin/data", {})).data as AdminData;
    const code = d.reservations.find((r) => r.checkIn === stay.checkIn && r.unit === 1)!.code;
    expect((await mockRequest("POST", "/admin/action", { body: { code, action: "cancel" } })).status).toBe(200);
    expect((await book()).status).toBe(201);
    expect((await units()).sort()).toEqual([1, 2]);
  });
});
