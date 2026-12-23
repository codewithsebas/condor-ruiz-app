import { describe, expect, it } from "vitest";
import { availability } from "@/lib/booking";
import { inviteOf, linkMessage, linkUrl, otherUnits, validLink } from "@/lib/booking-link";
import { checkLink, signLink } from "@/lib/server/booking-link";
import type { CabinType } from "@/lib/types";

const LINK = { cabinTypeId: "doble", unit: 2, checkIn: "2030-01-10", checkOut: "2030-01-12" };
const SECRET = "secreto-de-prueba";

describe("enlace de reserva", () => {
  it("la dirección lleva la cabaña y las fechas, y se vuelve a leer igual", () => {
    const url = new URL(linkUrl("https://sitio.test", { ...LINK, k: "firma" }));
    expect(url.pathname).toBe("/reservar");
    expect(url.searchParams.get("paso")).toBe("datos");
    expect(inviteOf(url.searchParams)).toEqual({ ...LINK, k: "firma" });
  });
  it("sin firma o con datos incompletos no hay invitación", () => {
    expect(inviteOf(new URLSearchParams("type=doble&unidad=2&checkIn=2030-01-10&checkOut=2030-01-12"))).toBeNull();
    expect(inviteOf(new URLSearchParams("type=doble&unidad=x&checkIn=2030-01-10&checkOut=2030-01-12&k=a"))).toBeNull();
  });
  it("no acepta fechas pasadas, al revés ni de más de 30 noches", () => {
    expect(validLink(LINK, "2030-01-10")).toBe(true);
    expect(validLink(LINK, "2030-01-11")).toBe(false);
    expect(validLink({ ...LINK, checkOut: LINK.checkIn }, "2030-01-01")).toBe(false);
    expect(validLink({ ...LINK, checkOut: "2030-02-15" }, "2030-01-01")).toBe(false);
  });
  it("la firma deja de valer si cambia cualquier dato, y sin secreto nunca vale", () => {
    const k = signLink(SECRET, LINK);
    expect(checkLink(SECRET, { ...LINK, k })).toBe(true);
    for (const p of [{ unit: 1 }, { cabinTypeId: "familiar" }, { checkIn: "2030-01-09" }, { checkOut: "2030-01-13" }, { k: "" }])
      expect(checkLink(SECRET, { ...LINK, k, ...p })).toBe(false);
    expect(checkLink(undefined, { ...LINK, k })).toBe(false);
  });
  it("solo cuenta la cabaña elegida: si está ocupada, no hay cupo aunque la otra esté libre", () => {
    const types = [{ id: "doble", maxPersonas: 2, precioPareja: 100, personaAdicional: 0 }] as CabinType[];
    const left = (unit: number) =>
      availability(
        { reservations: [], blocks: [...otherUnits(2, LINK), { cabinTypeId: "doble", unit, from: "2030-01-11", to: "2030-01-11" }] },
        types,
        { doble: 2 },
        LINK.checkIn,
        LINK.checkOut,
        2,
      ).options[0].unitsLeft;
    expect(left(1)).toBe(1);
    expect(left(2)).toBe(0);
  });
  it("el mensaje lleva la cabaña y el enlace", () => {
    const text = linkMessage("Mi sitio", "Cabaña 2", LINK, "https://sitio.test/x");
    expect(text).toContain("Cabaña: Cabaña 2");
    expect(text.endsWith("https://sitio.test/x")).toBe(true);
  });
});
