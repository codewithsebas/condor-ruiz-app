import { describe, expect, it } from "vitest";
import { type KnownStay, keyOf, knownStays, type SavedStay, splitKnown } from "@/lib/channel-split";

const TODAY = "2026-12-21";
const ev = (checkIn: string, checkOut: string, uid = `u${checkIn}`) => ({ uid, checkIn, checkOut, summary: "CLOSED - Not available" });
const known = (checkIn: string, checkOut: string): KnownStay => ({ key: keyOf(ev(checkIn, checkOut)), checkIn, checkOut });
const nights = (m: Map<string, { checkIn: string; checkOut: string }>) => [...m.values()].map((e) => `${e.checkIn} ${e.checkOut}`);

// Las reservas de la Cabaña 1 en Navidad de 2026.
const CABIN1 = [
  known("2026-12-26", "2026-12-27"),
  known("2026-12-27", "2026-12-28"),
  known("2026-12-28", "2026-12-29"),
  known("2026-12-29", "2026-12-31"),
  known("2026-12-31", "2027-01-03"),
];

describe("reservas seguidas que Booking une", () => {
  it("conserva cada estadía conocida, con su misma clave", () => {
    const out = splitKnown([ev("2026-12-26", "2027-01-03")], CABIN1, TODAY);
    expect([...out.keys()]).toEqual(CABIN1.map((s) => s.key));
  });

  it("un cierre pegado a una reserva llega aparte", () => {
    expect(nights(splitKnown([ev("2026-12-25", "2026-12-30")], [known("2026-12-26", "2026-12-28")], TODAY))).toEqual([
      "2026-12-25 2026-12-26",
      "2026-12-26 2026-12-28",
      "2026-12-28 2026-12-30",
    ]);
  });

  it("si se cancela la del medio, las demás siguen igual", () => {
    const out = splitKnown([ev("2026-12-26", "2026-12-28"), ev("2026-12-29", "2027-01-03")], CABIN1, TODAY);
    expect([...out.keys()]).toEqual(CABIN1.filter((s) => s.checkIn !== "2026-12-28").map((s) => s.key));
  });

  it("la estadía en curso se conserva entera aunque Booking quite las noches que ya pasaron", () => {
    const stay = known("2026-12-20", "2026-12-23");
    expect([...splitKnown([ev("2026-12-21", "2026-12-24")], [stay], TODAY)].map(([k, e]) => [k, e.checkIn, e.checkOut])).toEqual([
      [stay.key, "2026-12-20", "2026-12-23"],
      [keyOf(ev("2026-12-23", "2026-12-24", "u2026-12-21")), "2026-12-23", "2026-12-24"],
    ]);
  });

  it("si una reserva se acorta, no se conservan las noches que ya no vienen", () => {
    expect(nights(splitKnown([ev("2026-12-26", "2026-12-27")], [known("2026-12-26", "2026-12-28")], TODAY))).toEqual(["2026-12-26 2026-12-27"]);
  });

  it("sin nada conocido, y con un cierre largo cuyo final corre, el evento queda igual", () => {
    expect(nights(splitKnown([ev("2026-12-26", "2027-01-03")], [], TODAY))).toEqual(["2026-12-26 2027-01-03"]);
    expect(nights(splitKnown([ev("2028-01-01", "2028-06-23")], [known("2028-01-01", "2028-06-22")], TODAY))).toEqual(["2028-01-01 2028-06-23"]);
  });

  it("nunca deja una noche del evento sin cubrir", () => {
    const mixed = [known("2026-12-26", "2026-12-29"), known("2026-12-27", "2026-12-28"), known("2026-12-28", "2026-12-31")];
    const taken = new Set<string>();
    for (const e of splitKnown([ev("2026-12-25", "2027-01-02")], mixed, TODAY).values())
      for (let d = Date.parse(e.checkIn); d < Date.parse(e.checkOut); d += 864e5) taken.add(new Date(d).toISOString().slice(0, 10));
    expect(taken.size).toBe(8);
  });
});

describe("barras que ya se habían unido", () => {
  // Lo que había en producción la noche del 21 de diciembre: la unida vigente y las cinco quitadas en la misma lectura.
  const REMOVED = "2026-12-22T03:15:01.925+00:00";
  const saved = (s: KnownStay, removedAt: string | null, firstSeenAt = "2026-12-02T22:01:01.650921+00:00", fixed = false): SavedStay => ({
    ...s,
    removedAt,
    firstSeenAt,
    fixed,
  });
  const merged = (fixed = false) => saved(known("2026-12-26", "2027-01-03"), null, "2026-12-22T02:35:01.651087+00:00", fixed);
  const parts = CABIN1.map((s) => saved(s, REMOVED));
  const keys = (list: KnownStay[]) => list.map((s) => s.key);

  it("la barra unida vuelve a sus estadías, y en las lecturas siguientes sigue separada", () => {
    const first = splitKnown([ev("2026-12-26", "2027-01-03")], knownStays([merged(), ...parts]), TODAY);
    expect([...first.keys()]).toEqual(keys(CABIN1));
    const after = [saved(merged(), "2026-12-22T04:00:00+00:00", merged().firstSeenAt), ...CABIN1.map((s) => saved(s, null))];
    expect([...splitKnown([ev("2026-12-26", "2027-01-03")], knownStays(after), TODAY).keys()]).toEqual(keys(CABIN1));
  });

  it("no toca la que el equipo ya completó o marcó como cierre", () => {
    expect(keys(knownStays([merged(true), ...parts]))).toEqual([merged().key]);
  });

  it("no la separa si las quitadas no cubren todas sus noches o son anteriores a ella", () => {
    expect(keys(knownStays([merged(), ...parts.slice(1)]))).toEqual([merged().key]);
    expect(keys(knownStays([merged(), ...CABIN1.map((s) => saved(s, "2026-12-05T22:23:02.037+00:00"))]))).toEqual([merged().key]);
  });
});
