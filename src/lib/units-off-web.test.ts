import { describe, expect, it } from "vitest";
import { availability, cleanUnitsOffWeb, findUnit, offWebBlocks, unavailableDates, unitFree, type Occupancy } from "@/lib/booking";
import type { CabinType } from "@/lib/types";

const type = (unitsOffWeb: number[]): CabinType =>
  ({ id: "estandar", nombre: "Estándar", precioPareja: 290000, personaAdicional: 75000, maxPersonas: 4, units: 4, unitsOffWeb, activa: true }) as CabinType;
const CI = "2030-01-10";
const CO = "2030-01-12";
const panel: Occupancy = {
  reservations: [{ code: "A", cabinTypeId: "estandar", unit: 1, checkIn: CI, checkOut: CO, status: "confirmed" }],
  blocks: [],
};
const web = (t: CabinType): Occupancy => ({ ...panel, blocks: [...panel.blocks, ...offWebBlocks([t], CI, CO)] });

describe("cabañas que no se reservan por la web", () => {
  it("la web solo ofrece y asigna las demás", () => {
    const t = type([3, 4]);
    const [op] = availability(web(t), [t], { estandar: 4 }, CI, CO, 2).options;
    expect(op).toMatchObject({ available: true, unitsLeft: 1, unitsFree: 1 });
    expect(findUnit(web(t), 4, "estandar", CI, CO)).toBe(2);
  });
  it("sin cabañas para la web, sale sin disponibilidad", () => {
    const t = type([2, 3, 4]);
    expect(availability(web(t), [t], { estandar: 4 }, CI, CO, 2).options[0]).toMatchObject({ available: false, reason: "dates" });
    expect(findUnit(web(t), 4, "estandar", CI, CO)).toBe(0);
    expect(unavailableDates(web(t), 4, "estandar", CI, "2030-01-11")).toEqual([CI, "2030-01-11"]);
  });
  it("en el panel siguen libres", () => {
    expect(unitFree(panel, 4, "estandar", 3, CI, CO)).toBe(true);
    expect(unitFree(panel, 4, "estandar", 4, CI, CO)).toBe(true);
  });
  it("limpia las posiciones y descarta las que sobran al reducir cabañas", () => {
    expect(cleanUnitsOffWeb([4, 3, 3, 0, 1.5, "2", 9], 4)).toEqual([2, 3, 4]);
    expect(cleanUnitsOffWeb([3, 4], 3)).toEqual([3]);
    expect(cleanUnitsOffWeb(undefined, 4)).toEqual([]);
  });
});
