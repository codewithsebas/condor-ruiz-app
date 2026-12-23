import "fake-indexeddb/auto";
import { describe, expect, it, beforeEach } from "vitest";
import { SyncEngine, type Transport } from "@/lib/offline/engine";
import type { OpRequest } from "@/lib/offline/ops";
import { deleteStore, openStore } from "@/lib/offline/store";
import type { AdminData, ApiResult, Block, PanelUser, Reservation } from "@/lib/types";

const me: PanelUser = { id: "user-a", email: "a@x.co", name: "A", role: "admin", photo: null };
const quote = { base: 1000, extraGuests: 0, extraAmount: 0, total: 1000, deposit: 300, balance: 700, pricePerNight: 500, extraPerNight: 0, nights: 2 };

const reservation = (over: Partial<Reservation> = {}): Reservation =>
  ({
    code: "ECR-AAAAA",
    version: 1,
    status: "confirmed",
    cabinTypeId: "c1",
    unit: 1,
    checkIn: "2099-02-01",
    checkOut: "2099-02-03",
    adults: 2,
    children: 0,
    pet: { hasPet: false, smallBreedConfirmed: false },
    decoration: { requested: false, occasion: "", notes: "" },
    estimatedArrival: "15:00",
    guest: { fullName: "Ana Prueba", docType: "CC", docNumber: "12345", email: "ana@x.co", phone: "+573001112222", city: "Ibagué" },
    specialRequests: "",
    consents: { policies: false, dataProcessing: false, marketing: false },
    quote,
    depositDueAt: "2099-01-01T00:00:00Z",
    createdAt: "2026-01-01T00:00:00Z",
    notes: [],
    depositPaidAt: null,
    balancePaidAt: null,
    paid: 0,
    checkedInAt: null,
    clientKey: "CC:12345",
    ...over,
  }) as Reservation;

const block = (over: Partial<Block> = {}): Block => ({
  id: "b1",
  version: 1,
  cabinTypeId: "c1",
  unit: 1,
  from: "2099-05-01",
  to: "2099-05-02",
  reason: "Mantenimiento",
  notes: "",
  ...over,
});

const initial = (): AdminData =>
  ({
    cursor: "1:0",
    reservations: [reservation()],
    blocks: [block()],
    cabinTypes: [
      {
        id: "c1",
        version: 1,
        nombre: "Cabaña",
        precioPareja: 500,
        personaAdicional: 100,
        maxPersonas: 4,
        units: 2,
        badge: "",
        descripcion: "",
        caracteristicas: [],
        fotos: [],
        activa: true,
        sort: 1,
      },
    ],
    seasons: [],
    unidades: { c1: 2 },
    site: {
      version: 1,
      settings: { checkInStart: "15:00", checkInEnd: "18:00", checkOutTime: "11:00", depositPct: 30, phones: [], whatsapp: "", rnt: "" },
      policies: [],
      photos: {},
      texts: { payment: { instructions: "" } },
      services: [],
      theme: {},
    },
    proofs: [],
    payments: [],
    emails: [],
    clients: {},
    notifications: [],
    me,
    bathrooms: [],
    bathroomBlocks: [],
  }) as unknown as AdminData;

// Servidor de mentiras: cada prueba decide qué responder; registra lo recibido.
type Call = { req: OpRequest; headers: Record<string, string> };
function fakeServer() {
  const calls: Call[] = [];
  const state = {
    offline: false,
    respond: (() => ({ status: 200, data: [] })) as (c: Call, n: number) => ApiResult<unknown>,
    pullRows: { upserts: {}, deletes: {} } as { upserts: Record<string, unknown>; deletes: Record<string, string[]> },
  };
  const transport: Transport = {
    send: async (req, headers) => {
      if (state.offline) throw { type: "network" };
      const c = { req, headers };
      calls.push(c);
      return state.respond(c, calls.length);
    },
    get: async (path) => {
      if (state.offline) throw { type: "network" };
      if (path.endsWith("/ping")) return { status: 200, data: { me } };
      const data = { cursor: "2:0", hasMore: false, ...state.pullRows };
      state.pullRows = { upserts: {}, deletes: {} };
      return { status: 200, data };
    },
  };
  return { calls, state, transport };
}

async function start(server: ReturnType<typeof fakeServer>, online = true) {
  const store = await openStore(me.id);
  const engine = await SyncEngine.open({ store, transport: server.transport, me, initial: initial(), online });
  return { engine: engine!, store };
}

const key = (c: Call) => c.headers["Idempotency-Key"];

beforeEach(async () => {
  await deleteStore(me.id);
});

describe("escribir sin conexión", () => {
  it("guarda en la cola, proyecta y responde con la forma del servidor", async () => {
    const srv = fakeServer();
    srv.state.offline = true;
    const { engine, store } = await start(srv, false);
    const r = await engine.mutate<Block[]>("block.create", {
      cabinTypeId: "c1",
      unit: 2,
      from: "2099-06-01",
      to: "2099-06-02",
      reason: "Mantenimiento",
      notes: "",
    });
    expect(r.status).toBe(200);
    expect(r.queued).toBe(true);
    expect(r.data?.length).toBe(2);
    expect(engine.data.blocks).toHaveLength(2);
    expect(engine.status.pending).toBe(1);
    expect(await store.ops()).toHaveLength(1);
    expect(srv.calls).toHaveLength(0);
  });

  it("persiste: otro arranque ve la misma cola y la misma proyección", async () => {
    const srv = fakeServer();
    const first = await start(srv, false);
    await first.engine.mutate("block.delete", { id: "b1" });
    first.store.close();
    const store = await openStore(me.id);
    const second = (await SyncEngine.open({ store, transport: srv.transport, me, online: false }))!;
    expect(second.data.blocks).toHaveLength(0);
    expect(second.status.pending).toBe(1);
  });

  it("valida en local con los mismos errores del servidor", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    const overlap = await engine.mutate("block.create", {
      cabinTypeId: "c1",
      unit: 1,
      from: "2099-05-02",
      to: "2099-05-03",
      reason: "Mantenimiento",
      notes: "",
    });
    expect(overlap.status).toBe(409);
    expect((overlap.data as { error: string }).error).toBe("BLOCK_OVERLAP");
    const withReservation = await engine.mutate("block.create", {
      cabinTypeId: "c1",
      unit: 1,
      from: "2099-02-01",
      to: "2099-02-01",
      reason: "Mantenimiento",
      notes: "",
    });
    expect((withReservation.data as { error: string; conflicts: string[] }).conflicts).toEqual(["ECR-AAAAA"]);
    expect(engine.status.pending).toBe(0);
  });

  it("niega lo que el rol no permite, sin encolarlo", async () => {
    const srv = fakeServer();
    const store = await openStore(me.id);
    const engine = (await SyncEngine.open({ store, transport: srv.transport, me: { ...me, role: "recepcion" }, initial: initial(), online: false }))!;
    expect((await engine.mutate("block.delete", { id: "b1" })).status).toBe(403);
    expect((await engine.mutate("reservation.action", { code: "ECR-AAAAA", action: "cancel" })).status).toBe(403);
    expect(engine.status.pending).toBe(0);
  });
});

describe("compactar", () => {
  it("crear y borrar sin enviar no deja nada", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    await engine.mutate("block.create", { cabinTypeId: "c1", unit: 2, from: "2099-06-01", to: "2099-06-02", reason: "Mantenimiento", notes: "" });
    const id = engine.data.blocks.find((b) => b.id !== "b1")!.id;
    await engine.mutate("block.delete", { id });
    expect(engine.status.pending).toBe(0);
    expect(engine.data.blocks).toHaveLength(1);
  });

  it("varias ediciones del mismo registro se envían como una", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    const edit = (notes: string) =>
      engine.mutate("block.update", { id: "b1", cabinTypeId: "c1", unit: 1, from: "2099-05-01", to: "2099-05-02", reason: "Mantenimiento", notes });
    await edit("uno");
    await edit("dos");
    await edit("tres");
    expect(engine.status.pending).toBe(1);
    expect(engine.data.blocks[0].notes).toBe("tres");
    await engine.probe();
    expect(srv.calls).toHaveLength(1);
    expect((srv.calls[0].req.body as Block).notes).toBe("tres");
    expect(srv.calls[0].headers["X-Base-Version"]).toBe("1");
  });

  it("los pagos nunca se compactan", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    await engine.mutate("reservation.action", { code: "ECR-AAAAA", action: "balance", amount: 100 });
    await engine.mutate("reservation.action", { code: "ECR-AAAAA", action: "balance", amount: 200 });
    expect(engine.status.pending).toBe(2);
    expect(engine.data.reservations[0].paid).toBe(300);
    expect(engine.data.payments).toHaveLength(2);
  });
});

describe("recargar a mano", () => {
  it("no espera al siguiente reintento", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    await engine.mutate("block.delete", { id: "b1" });
    srv.state.respond = () => ({ status: 500, data: { error: "SERVER_ERROR" } });
    await engine.probe();
    expect([srv.calls.length, engine.status.pending]).toEqual([1, 1]);
    srv.state.respond = () => ({ status: 200, data: [] });
    await engine.probe();
    expect([srv.calls.length, engine.status.pending]).toEqual([1, 1]);
    await engine.retryNow();
    expect([srv.calls.length, engine.status.pending]).toEqual([2, 0]);
  });
});

describe("orden del menú", () => {
  const item = (id: string, sort: number) => ({ id, name: id, description: "", price: 0, visible: true, sort, version: 1 });
  const names = (e: SyncEngine) => e.data.menu.map((m) => m.name);
  const withMenu = (srv: ReturnType<typeof fakeServer>) => {
    srv.state.pullRows = { upserts: { menu: ["Pan", "Café", "Agua"].map((id, i) => ({ key: id, row: item(id, i + 1) })) }, deletes: {} };
  };

  it("un cambio por revisar no devuelve la posición de antes", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv);
    withMenu(srv);
    await engine.sync();
    // Se hizo sin conexión y el servidor lo rechaza: queda por revisar.
    srv.state.offline = true;
    await engine.mutate("menu.update", { ...item("Pan", 1), price: 2000 });
    srv.state.offline = false;
    srv.state.respond = (c) => (c.req.method === "PUT" ? { status: 422, data: { error: "VALIDATION_ERROR" } } : { status: 200, data: [] });
    await engine.probe();
    expect(engine.status.conflicts).toBe(1);

    await engine.mutate("menu.reorder", { order: ["Café", "Agua", "Pan"] });
    await engine.sync();
    srv.state.pullRows = { upserts: { menu: [item("Café", 1), item("Agua", 2), item("Pan", 3)].map((row) => ({ key: row.id, row })) }, deletes: {} };
    await engine.sync();
    expect(engine.status.pending).toBe(0);
    expect(names(engine)).toEqual(["Café", "Agua", "Pan"]);
    expect(engine.data.menu[2].price).toBe(2000);
  });

  it("espera a que se cree lo nuevo, y mientras tanto se ve en su lugar", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv);
    withMenu(srv);
    await engine.sync();
    srv.state.offline = true;
    await engine.mutate("menu.create", { name: "Huevos", description: "", price: 18000, visible: true });
    srv.state.offline = false;
    srv.state.respond = (c) => (c.req.method === "POST" ? { status: 422, data: { error: "VALIDATION_ERROR" } } : { status: 200, data: [] });
    await engine.probe();
    const id = engine.data.menu.find((m) => m.name === "Huevos")!.id;
    await engine.mutate("menu.reorder", { order: [id, "Pan", "Café", "Agua"] });
    await engine.sync();
    expect(srv.calls.some((c) => c.req.method === "PATCH")).toBe(false);
    expect(names(engine)).toEqual(["Huevos", "Pan", "Café", "Agua"]);

    srv.state.respond = () => ({ status: 200, data: [] });
    await engine.resolve(engine.list().find((o) => o.state === "conflict")!.opId, "retry");
    await engine.sync();
    expect(srv.calls.slice(-2).map((c) => c.req.method)).toEqual(["POST", "PATCH"]);
    expect(srv.calls.at(-1)!.req.body).toEqual({ order: [id, "Pan", "Café", "Agua"] });
    expect(engine.status.conflicts + engine.status.pending).toBe(0);
  });
});

describe("sincronizar", () => {
  it("con conexión responde lo del servidor y el rechazo llega al formulario sin quedar en la cola", async () => {
    const srv = fakeServer();
    srv.state.respond = () => ({ status: 409, data: { error: "RESERVATION_CONFLICT", conflicts: ["ECR-Z"] } });
    const { engine } = await start(srv);
    const r = await engine.mutate("block.update", {
      id: "b1",
      cabinTypeId: "c1",
      unit: 2,
      from: "2099-05-01",
      to: "2099-05-02",
      reason: "Mantenimiento",
      notes: "",
    });
    expect(r.status).toBe(409);
    expect(r.queued).toBeUndefined();
    expect(engine.list()).toHaveLength(0);
    expect(engine.data.blocks[0].unit).toBe(1);
  });

  it("envía en orden, con la misma clave en cada intento", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    await engine.mutate("reservation.action", { code: "ECR-AAAAA", action: "note", text: "primera" });
    await engine.mutate("reservation.action", { code: "ECR-AAAAA", action: "note", text: "segunda" });
    srv.state.respond = (_c, n) => (n === 1 ? { status: 500, data: null } : { status: 200, data: {} });
    await engine.probe();
    expect(srv.calls).toHaveLength(1);
    expect(engine.status.pending).toBe(2);
    expect(engine.status.waiting).toBe(1);
    const firstKey = key(srv.calls[0]);
    // Se adelanta la espera del reintento.
    await new Promise((r) => setTimeout(r, 2600));
    await engine.sync();
    expect(key(srv.calls[1])).toBe(firstKey);
    expect((srv.calls[2].req.body as { text: string }).text).toBe("segunda");
    expect(engine.status.pending).toBe(0);
  });

  it("una falla de red a mitad de la cola no pierde nada y continúa después", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    await engine.mutate("reservation.action", { code: "ECR-AAAAA", action: "note", text: "a" });
    await engine.mutate("block.delete", { id: "b1" });
    let n = 0;
    srv.state.respond = () => {
      if (++n === 2) {
        srv.state.offline = true;
        throw { type: "network" };
      }
      return { status: 200, data: {} };
    };
    await engine.probe();
    expect(engine.status.network).toBe("offline");
    expect(engine.status.pending).toBe(1);
    srv.state.offline = false;
    srv.state.respond = () => ({ status: 200, data: {} });
    await engine.probe();
    expect(engine.status.pending).toBe(0);
    expect(engine.status.network).toBe("online");
  });

  it("lo confirmado se queda en la vista hasta que llegan los datos del servidor y sin duplicar", async () => {
    const srv = fakeServer();
    const { engine, store } = await start(srv, false);
    await engine.mutate("block.create", { cabinTypeId: "c1", unit: 2, from: "2099-06-01", to: "2099-06-02", reason: "Mantenimiento", notes: "" });
    const id = engine.data.blocks.find((b) => b.id !== "b1")!.id;
    srv.state.pullRows = { upserts: { blocks: [{ key: id, row: block({ id, unit: 2, from: "2099-06-01", to: "2099-06-02" }) }] }, deletes: {} };
    await engine.probe();
    expect(engine.list()).toHaveLength(0);
    expect(engine.data.blocks.filter((b) => b.id === id)).toHaveLength(1);
    expect(await store.ops()).toHaveLength(0);
  });

  it("aplica tombstones del servidor sin tocar lo pendiente", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    await engine.mutate("reservation.action", { code: "ECR-AAAAA", action: "note", text: "mía" });
    srv.state.pullRows = { upserts: {}, deletes: { blocks: ["b1"] } };
    await engine.probe();
    expect(engine.data.blocks).toHaveLength(0);
  });

  it("sesión vencida: pausa, avisa y no descarta", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    let lost = false;
    engine.onAuthLost = () => (lost = true);
    await engine.mutate("reservation.action", { code: "ECR-AAAAA", action: "note", text: "a" });
    srv.state.respond = () => ({ status: 401, data: null });
    await engine.probe();
    expect(lost).toBe(true);
    expect(engine.status.pending).toBe(1);
    expect(engine.status.authLost).toBe(true);
  });
});

describe("conflictos", () => {
  const edit = (notes: string, reason = "Mantenimiento") => ({ id: "b1", cabinTypeId: "c1", unit: 1, from: "2099-05-01", to: "2099-05-02", reason, notes });
  const conflictOnce = (srv: ReturnType<typeof fakeServer>) => {
    srv.state.respond = (_c, n) => (n === 1 ? { status: 409, data: { error: "VERSION_CONFLICT" } } : { status: 200, data: [] });
  };

  it("campos distintos: funde los dos cambios", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    await engine.mutate("block.update", edit("mía"));
    conflictOnce(srv);
    srv.state.pullRows = { upserts: { blocks: [{ key: "b1", row: block({ version: 2, reason: "Uso propio" }) }] }, deletes: {} };
    await engine.probe();
    expect(srv.calls).toHaveLength(2);
    const sent = srv.calls[1];
    expect(sent.headers["X-Base-Version"]).toBe("2");
    expect((sent.req.body as Block).notes).toBe("mía");
    expect((sent.req.body as Block).reason).toBe("Uso propio");
    expect(engine.status.conflicts).toBe(0);
  });

  it("mismo campo: queda por revisar con los dos valores, sin sobrescribir", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    await engine.mutate("block.update", edit("mía"));
    conflictOnce(srv);
    srv.state.pullRows = { upserts: { blocks: [{ key: "b1", row: block({ version: 2, notes: "del otro" }) }] }, deletes: {} };
    await engine.probe();
    expect(srv.calls).toHaveLength(1);
    expect(engine.status.conflicts).toBe(1);
    const op = engine.list()[0];
    expect(op.conflict?.fields).toEqual([{ field: "notes", mine: "mía", theirs: "del otro" }]);
    // «Usar lo mío»: con la versión actual, explícitamente.
    srv.state.respond = () => ({ status: 200, data: [] });
    await engine.resolve(op.opId, "mine");
    await engine.sync();
    expect(srv.calls.at(-1)?.headers["X-Base-Version"]).toBe("2");
    expect((srv.calls.at(-1)?.req.body as Block).notes).toBe("mía");
    expect(engine.status.conflicts).toBe(0);
  });

  it("registro borrado en el servidor: no se pierde lo local y se puede recrear", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    await engine.mutate("block.update", edit("mía"));
    srv.state.respond = () => ({ status: 404, data: { error: "NOT_FOUND" } });
    srv.state.pullRows = { upserts: {}, deletes: { blocks: ["b1"] } };
    await engine.probe();
    const op = engine.list()[0];
    expect(op.state).toBe("conflict");
    expect(op.conflict?.gone).toBe(true);
    srv.state.respond = () => ({ status: 200, data: [] });
    await engine.resolve(op.opId, "recreate");
    await engine.sync();
    const last = srv.calls.at(-1)!;
    expect(last.req.method).toBe("POST");
    expect((last.req.body as { ids: string[]; notes: string }).ids).toEqual(["b1"]);
    expect((last.req.body as { notes: string }).notes).toBe("mía");
  });

  it("borrar lo que ya no existe cuenta como hecho", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    await engine.mutate("block.delete", { id: "b1" });
    srv.state.respond = () => ({ status: 404, data: { error: "NOT_FOUND" } });
    await engine.probe();
    expect(engine.list()).toHaveLength(0);
  });

  it("dos personas hacen la misma transición: cuenta como hecha", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    await engine.mutate("reservation.action", { code: "ECR-AAAAA", action: "checkin" });
    srv.state.respond = () => ({ status: 422, data: { error: "INVALID_TRANSITION", status: "checked_in" } });
    await engine.probe();
    expect(engine.list()).toHaveLength(0);
  });

  it("pago con otro pago de por medio: nunca se descarta solo y no se envía dos veces", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    await engine.mutate("reservation.action", { code: "ECR-AAAAA", action: "balance", amount: 300 });
    await engine.mutate("reservation.action", { code: "ECR-AAAAA", action: "note", text: "depende" });
    expect((engine.list()[0].payload as { basePaid: number }).basePaid).toBe(0);
    srv.state.respond = () => ({ status: 409, data: { error: "PAID_CHANGED", paid: 300 } });
    await engine.probe();
    expect(srv.calls).toHaveLength(1);
    const op = engine.list()[0];
    expect(op.state).toBe("conflict");
    expect(op.conflict?.code).toBe("PAID_CHANGED");
    // Lo que depende de la reserva espera.
    expect(engine.list()[1].state).toBe("pending");
    srv.state.respond = () => ({ status: 200, data: {} });
    await engine.resolve(op.opId, "mine");
    await engine.sync();
    expect((srv.calls[1].req.body as { force: boolean }).force).toBe(true);
    expect((srv.calls[2].req.body as { action: string }).action).toBe("note");
    expect(engine.list()).toHaveLength(0);
  });

  it("descartar quita el cambio de la vista", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    await engine.mutate("block.update", edit("mía"));
    srv.state.respond = () => ({ status: 409, data: { error: "RESERVATION_CONFLICT" } });
    await engine.probe();
    await engine.resolve(engine.list()[0].opId, "discard");
    expect(engine.list()).toHaveLength(0);
    expect(engine.data.blocks[0].notes).toBe("");
  });
});

describe("reservas sin conexión", () => {
  const input = {
    cabinTypeId: "c1",
    unit: null,
    checkIn: "2099-03-01",
    checkOut: "2099-03-03",
    adults: 2,
    children: 0,
    pet: { hasPet: false, smallBreedConfirmed: false },
    guest: { fullName: "Bea Prueba", docType: "CC", docNumber: "99887", email: "bea@x.co", phone: "3001112222", city: "" },
    estimatedArrival: "",
    specialRequests: "",
    total: null,
  };

  it("crea con código local, asigna unidad y la deja consultable", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    const r = await engine.mutate<{ reservation: Reservation }>("reservation.create", input);
    expect(r.status).toBe(201);
    const made = r.data!.reservation;
    expect(made.code).toMatch(/^ECR-[A-Z0-9]{5}$/);
    expect(made.unit).toBe(1);
    expect(made.quote.total).toBeGreaterThan(0);
    expect(engine.markOf(`reservations:${made.code}`)).toBe("pending");
    expect((await engine.mutate("reservation.action", { code: made.code, action: "confirm", amount: 1 })).queued).toBe(true);
  });

  it("aparta desde que se crea: cada reserva en su cabaña y, sin cabañas libres, no deja crear otra", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    const create = () => engine.mutate<{ reservation: Reservation }>("reservation.create", input);
    const first = (await create()).data!.reservation;
    const second = (await create()).data!.reservation;
    expect([first.unit, second.unit]).toEqual([1, 2]);
    expect(first.status).toBe("pending_deposit");
    const third = await create();
    expect([third.status, (third.data as { error?: string }).error]).toEqual([409, "DATES_UNAVAILABLE"]);
    // Al confirmarse con un pago, cada una sigue en la suya.
    expect((await engine.mutate("reservation.action", { code: second.code, action: "confirm", full: true })).queued).toBe(true);
    expect(engine.data.reservations.find((r) => r.code === second.code)).toMatchObject({ unit: 2, status: "confirmed" });
    // El servidor manda: si otra persona tomó esas noches mientras tanto, queda como conflicto.
    srv.state.respond = () => ({ status: 409, data: { error: "DATES_UNAVAILABLE" } });
    await engine.probe();
    expect(engine.list()[0].conflict?.code).toBe("DATES_UNAVAILABLE");
  });

  it("la edición del huésped funde con cambios de otro en otro campo", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    const g = reservation().guest;
    await engine.mutate("reservation.guest", { code: "ECR-AAAAA", ...g, city: "Murillo" });
    srv.state.respond = (_c, n) => (n === 1 ? { status: 409, data: { error: "VERSION_CONFLICT" } } : { status: 200, data: {} });
    srv.state.pullRows = {
      upserts: { reservations: [{ key: "ECR-AAAAA", row: reservation({ version: 2, guest: { ...g, email: "nuevo@x.co" } }) }] },
      deletes: {},
    };
    await engine.probe();
    const sent = srv.calls[1].req.body as { guest: typeof g };
    expect(sent.guest.city).toBe("Murillo");
    expect(sent.guest.email).toBe("nuevo@x.co");
  });
});

describe("cambiar de cabaña sin conexión", () => {
  it("cambia la cabaña y conserva las fechas y el valor", async () => {
    const { engine } = await start(fakeServer(), false);
    const res = await engine.mutate("reservation.action", { code: "ECR-AAAAA", action: "move", cabinTypeId: "c1", unit: 2 });
    expect(res.queued).toBe(true);
    const r = engine.data.reservations[0];
    expect([r.cabinTypeId, r.unit, r.checkIn, r.checkOut, r.quote.total]).toEqual(["c1", 2, "2099-02-01", "2099-02-03", 1000]);
  });

  it("no deja pasar a una cabaña que no existe", async () => {
    const { engine } = await start(fakeServer(), false);
    const taken = await engine.mutate("reservation.action", { code: "ECR-AAAAA", action: "move", cabinTypeId: "c1", unit: 3 });
    expect(taken.status).toBe(400);
    await engine.mutate("reservation.action", { code: "ECR-AAAAA", action: "move", cabinTypeId: "c1", unit: 2 });
    expect(engine.data.reservations[0].unit).toBe(2);
  });
});

describe("editar personas y valor sin conexión", () => {
  it("cambia las personas y el valor, y conserva fechas y cabaña", async () => {
    const { engine } = await start(fakeServer(), false);
    const res = await engine.mutate("reservation.action", { code: "ECR-AAAAA", action: "adjust", adults: 3, children: 1, total: 1500 });
    expect(res.queued).toBe(true);
    const r = engine.data.reservations[0];
    expect([r.adults, r.children, r.quote.total, r.checkIn, r.unit]).toEqual([3, 1, 1500, "2099-02-01", 1]);
  });

  it("no deja pasar de la capacidad de la cabaña", async () => {
    const { engine } = await start(fakeServer(), false);
    const res = await engine.mutate("reservation.action", { code: "ECR-AAAAA", action: "adjust", adults: 4, children: 1, total: 1500 });
    expect(res.status).toBe(422);
    expect(engine.data.reservations[0].adults).toBe(2);
  });
});

describe("agregar personas sin conexión", () => {
  const person = (fullName: string, docNumber: string) => ({ fullName, docType: "CC" as const, docNumber, phone: "", email: "", city: "" });

  it("registra a quien ya estaba contado sin cobro, y suma persona y cobro si no cabe", async () => {
    const { engine } = await start(fakeServer(), false);
    const before = engine.data.reservations[0];
    await engine.mutate("reservation.action", {
      code: "ECR-AAAAA",
      action: "add_guests",
      adults: 2,
      children: 0,
      extra: 0,
      companions: [person("Ana Pérez", "1234567")],
    });
    let r = engine.data.reservations[0];
    expect([r.adults, r.quote.total, r.companions?.length]).toEqual([2, before.quote.total, 1]);
    const res = await engine.mutate("reservation.action", {
      code: "ECR-AAAAA",
      action: "add_guests",
      adults: 3,
      children: 0,
      extra: 200,
      companions: [person("Luis Gómez", "7654321")],
    });
    expect(res.queued).toBe(true);
    r = engine.data.reservations[0];
    expect([r.adults, r.quote.total, r.companions?.length, r.checkIn, r.unit]).toEqual([3, before.quote.total + 200, 2, "2099-02-01", 1]);
    expect(r.notes.at(-1)?.text).toContain("Luis Gómez");
  });

  it("no deja pasar del cupo ni guardar un documento no válido", async () => {
    const { engine } = await start(fakeServer(), false);
    const over = await engine.mutate("reservation.action", {
      code: "ECR-AAAAA",
      action: "add_guests",
      adults: 4,
      children: 1,
      extra: 0,
      companions: [person("Ana Pérez", "1234567")],
    });
    expect(over.status).toBe(422);
    const noDoc = await engine.mutate("reservation.action", {
      code: "ECR-AAAAA",
      action: "add_guests",
      adults: 2,
      children: 0,
      extra: 0,
      companions: [person("Ana Pérez", "12")],
    });
    expect(noDoc.status).toBe(422);
    expect(engine.data.reservations[0].companions ?? []).toHaveLength(0);
  });
});

describe("importar", () => {
  it("las filas que el servidor rechaza quedan a la vista, no se pierden", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    await engine.mutate("import.run", { rows: [{ ref: "A" }, { ref: "B" }] });
    srv.state.respond = () => ({
      status: 200,
      data: {
        results: [
          { ref: "A", ok: true, code: "ECR-1" },
          { ref: "B", ok: false, error: "Las fechas ya están ocupadas en esa cabaña." },
        ],
      },
    });
    await engine.probe();
    const op = engine.list()[0];
    expect(op.state).toBe("conflict");
    expect(op.conflict?.code).toBe("IMPORT_PARTIAL");
    expect((op.conflict?.detail as { failed: { ref: string }[] }).failed.map((f) => f.ref)).toEqual(["B"]);
  });
});

describe("aislamiento", () => {
  it("cada cuenta tiene su propia base y cola", async () => {
    const srv = fakeServer();
    const { engine, store } = await start(srv, false);
    await engine.mutate("block.delete", { id: "b1" });
    store.close();
    await deleteStore("user-b");
    const other = await openStore("user-b");
    expect(await other.ops()).toHaveLength(0);
    expect(await other.rows()).toHaveLength(0);
    other.close();
  });
});

describe("nueva reserva con pago", () => {
  const input = {
    cabinTypeId: "c1",
    unit: null,
    checkIn: "2099-07-01",
    checkOut: "2099-07-03",
    adults: 2,
    children: 0,
    pet: { hasPet: false, smallBreedConfirmed: false },
    guest: { fullName: "Ana Pruebas", docType: "CC", docNumber: "12345678", email: "ana@ejemplo.test", phone: "3001234567", city: "" },
    estimatedArrival: "",
    specialRequests: "",
    total: null,
  };

  it("sin conexión: la reserva queda confirmada en la vista y salen en orden, crear y luego el pago", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    const created = await engine.mutate<{ reservation: { code: string; quote: { total: number } } }>("reservation.create", input);
    expect(created.status).toBe(201);
    const { code, quote } = created.data!.reservation;
    const paid = await engine.mutate("reservation.action", { code, action: "confirm", method: "cash", note: "", amount: 300 });
    expect(paid.status).toBe(200);

    const r = engine.data.reservations.find((x) => x.code === code)!;
    expect([r.status, r.paid]).toEqual(["confirmed", 300]);
    expect(quote.total - r.paid).toBeGreaterThan(0);
    expect(engine.data.payments.filter((p) => p.reservationCode === code).map((p) => p.amount)).toEqual([300]);
    expect(engine.status.pending).toBe(2);

    srv.state.respond = (c) => (c.req.path === "/admin/reservations" ? { status: 201, data: { reservation: r } } : { status: 200, data: r });
    await engine.probe();
    expect(engine.status.pending).toBe(0);
    expect(srv.calls.map((c) => c.req.path)).toEqual(["/admin/reservations", "/admin/action"]);
    expect((srv.calls[1].req.body as { code: string }).code).toBe(code);
  });

  it("sin conexión: un pago dividido queda en una fila por medio y se rechaza si el efectivo no es menor al valor", async () => {
    const srv = fakeServer();
    const { engine } = await start(srv, false);
    const created = await engine.mutate<{ reservation: { code: string } }>("reservation.create", input);
    const { code } = created.data!.reservation;
    const wrong = await engine.mutate("reservation.action", { code, action: "confirm", method: "both", cash: 300, note: "", amount: 300 });
    expect(wrong.status).toBe(422);
    const paid = await engine.mutate("reservation.action", { code, action: "confirm", method: "both", cash: 100, note: "ref. 45", amount: 300 });
    expect(paid.status).toBe(200);
    const rows = engine.data.payments.filter((p) => p.reservationCode === code);
    expect(rows.map((p) => [p.method, p.amount, p.detail]).sort()).toEqual([
      ["cash", 100, "Efectivo · ref. 45"],
      ["transfer", 200, "Transferencia · ref. 45"],
    ]);
    expect(engine.data.reservations.find((x) => x.code === code)!.paid).toBe(300);
  });
});
