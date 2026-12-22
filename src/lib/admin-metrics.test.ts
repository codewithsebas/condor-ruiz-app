import { describe, expect, it } from "vitest";
import { finance } from "@/lib/admin-metrics";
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
