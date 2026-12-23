import { describe, expect, it } from "vitest";
import { finance, nightOccupancy } from "@/lib/admin-metrics";
import type { CabinType, ChannelStay, Reservation } from "@/lib/types";

const CABINS = [
  { id: "doble", nombre: "Doble", units: 2 },
  { id: "familiar", nombre: "Familiar", units: 1 },
] as CabinType[];
const RANGE = { from: "2030-01-01", to: "2030-01-10" }; // 10 noches × 3 unidades

const stay = (extra: Partial<ChannelStay> = {}): ChannelStay => ({
  id: "s1",
  calendarId: "c1",
  cabinTypeId: "doble",
  unit: 1,
  checkIn: "2030-01-03",
  checkOut: "2030-01-05",
  summary: "CLOSED",
  echo: false,
  firstSeenAt: "2029-12-01T00:00:00Z",
  removedAt: null,
  reservationCode: null,
  closure: false,
  ...extra,
});
const res = (checkIn: string, checkOut: string) =>
  ({
    code: "A",
    status: "confirmed",
    cabinTypeId: "doble",
    unit: 1,
    checkIn,
    checkOut,
    adults: 2,
    children: 0,
    paid: 0,
    quote: { total: 0, deposit: 0 },
  }) as Reservation;
const fin = (stays: ChannelStay[], rs: Reservation[] = [], cabin = "") => finance(rs, [], CABINS, RANGE, cabin, new Map(), stays);

describe("ocupación con las noches de Booking", () => {
  it("una estadía sin los datos del huésped cuenta como ocupada, sin la noche de salida", () => {
    expect(fin([stay()])).toMatchObject({ occupied: 2, withData: 0, available: 30 });
  });
  it("solo cuentan las noches dentro del periodo", () => {
    expect(fin([stay({ checkIn: "2029-12-30", checkOut: "2030-01-02" }), stay({ id: "s2", checkIn: "2030-01-10", checkOut: "2030-01-13" })]).occupied).toBe(2);
  });
  it("una noche que se cruza con una reserva cuenta una sola vez", () => {
    expect(fin([stay()], [res("2030-01-04", "2030-01-06")])).toMatchObject({ occupied: 3, withData: 2 });
  });
  it("no cuentan las quitadas, las propias que devuelve Booking ni las que ya son una reserva", () => {
    expect(fin([stay({ removedAt: "2030-01-01T00:00:00Z" }), stay({ echo: true }), stay({ reservationCode: "A" })])).toMatchObject({
      occupied: 0,
      available: 30,
    });
  });
  it("un cierre de más de 30 noches es un bloqueo: baja las disponibles", () => {
    expect(fin([stay({ checkIn: "2030-01-01", checkOut: "2030-03-01" })])).toMatchObject({ occupied: 0, available: 20 });
  });
  it("marcada como cierre es un bloqueo aunque sea corta", () => {
    expect(fin([stay({ closure: true })])).toMatchObject({ occupied: 0, available: 28 });
  });
  it("respeta el filtro de cabaña", () => {
    expect(fin([stay()], [], "familiar")).toMatchObject({ occupied: 0, available: 10 });
  });
});

describe("ocupación de una noche", () => {
  const night = (extra: object) =>
    nightOccupancy({ reservations: [], blocks: [], channelStays: [], cabinTypes: CABINS.map((c) => ({ ...c, activa: true })), ...extra }, "2030-01-04");
  const block = (unit: number) => ({ id: `b${unit}`, cabinTypeId: "doble", unit, from: "2030-01-04", to: "2030-01-05", reason: "Mantenimiento", notes: "" });

  it("solo con bloqueos es 0 %: no son estadías ni cabañas por vender", () => {
    expect(night({ blocks: [block(1), block(2)] })).toEqual({ busy: 0, blocked: 2, total: 1, pc: 0 });
  });
  it("un cierre de Booking es un bloqueo y una estadía de Booking, ocupación", () => {
    expect(night({ channelStays: [stay({ closure: true })] })).toEqual({ busy: 0, blocked: 1, total: 2, pc: 0 });
    expect(night({ channelStays: [stay()] })).toEqual({ busy: 1, blocked: 0, total: 3, pc: 33 });
  });
  it("la noche de salida no cuenta y una reserva que se cruza con un bloqueo cuenta una vez", () => {
    expect(night({ reservations: [res("2030-01-01", "2030-01-04")] }).busy).toBe(0);
    expect(night({ reservations: [res("2030-01-04", "2030-01-06")], blocks: [block(1), block(2)] })).toEqual({ busy: 1, blocked: 1, total: 2, pc: 50 });
  });
  it("todo bloqueado no divide por cero", () => {
    expect(night({ blocks: [block(1), block(2), { ...block(1), cabinTypeId: "familiar" }] })).toEqual({ busy: 0, blocked: 3, total: 0, pc: 0 });
  });
});
