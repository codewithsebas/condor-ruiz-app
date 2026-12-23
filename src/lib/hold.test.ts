import { describe, expect, it, vi } from "vitest";
import { availability, depositDueAt, findUnit, offWebBlocks, type Occupancy } from "@/lib/booking";
import { WEB_HOLD_HOURS, holdUntil } from "@/lib/payments";
import type { CabinType, ReservationStatus } from "@/lib/types";

const CI = "2030-12-19";
const CO = "2030-12-20";
const type = {
  id: "estandar",
  nombre: "Estándar",
  precioPareja: 290000,
  personaAdicional: 75000,
  maxPersonas: 4,
  units: 4,
  unitsOffWeb: [3, 4],
} as unknown as CabinType;
const res = (code: string, unit: number, status: ReservationStatus = "pending_deposit") => ({
  code,
  cabinTypeId: "estandar",
  unit,
  checkIn: CI,
  checkOut: CO,
  status,
});
const web = (reservations: Occupancy["reservations"]): Occupancy => ({ reservations, blocks: offWebBlocks([type], CI, CO) });
const next = (rs: Occupancy["reservations"]) => findUnit(web(rs), 4, "estandar", CI, CO);

describe("sin sobreventa: una reserva aparta su cabaña desde que se crea", () => {
  it("tres reservas seguidas por la web para las mismas noches: dos cabañas distintas y la tercera no cabe", () => {
    expect(next([])).toBe(1);
    expect(next([res("A", 1)])).toBe(2);
    expect(next([res("A", 1), res("B", 2)])).toBe(0);
    expect(availability(web([res("A", 1), res("B", 2)]), [type], { estandar: 4 }, CI, CO, 2).options[0]).toMatchObject({ available: false, unitsLeft: 0 });
  });
  it("al vencer o cancelarse, la cabaña vuelve a quedar libre", () => {
    expect(next([res("A", 1, "expired"), res("B", 2)])).toBe(1);
    expect(next([res("A", 1), res("B", 2, "cancelled")])).toBe(2);
  });
});

describe("plazo para pagar el abono", () => {
  it("por la web, 2 horas desde que se crea", () => {
    vi.useFakeTimers({ now: new Date("2030-12-01T15:00:00.000Z") });
    expect(WEB_HOLD_HOURS).toBe(2);
    expect(depositDueAt(CI)).toBe("2030-12-01T17:00:00.000Z");
    vi.setSystemTime(new Date("2030-12-20T04:00:00.000Z"));
    expect(depositDueAt(CI)).toBe("2030-12-20T05:00:00.000Z");
    vi.useRealTimers();
  });
  it("tomada por el equipo, 24 horas", () => {
    expect(holdUntil(CI, "2030-12-01T15:00:00.000Z")).toBe("2030-12-02T15:00:00.000Z");
  });
  it("sin pasar del final del día de llegada (hora de Colombia)", () => {
    expect(holdUntil(CI, "2030-12-19T18:00:00.000Z")).toBe("2030-12-20T05:00:00.000Z");
  });
});
