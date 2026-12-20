import { describe, expect, it } from "vitest";
import { monthAfter, monthsRange, weeksRange, yearRange } from "@/lib/periods";

describe("periodos de temporada", () => {
  it("semanas: 7 noches cada una, la última incluida", () => {
    expect(weeksRange("2027-01-04", 1)).toEqual({ from: "2027-01-04", to: "2027-01-10" });
    expect(weeksRange("2026-12-28", 2)).toEqual({ from: "2026-12-28", to: "2027-01-10" });
  });
  it("meses completos, cruzando el año y con febrero", () => {
    expect(monthsRange("2027-02-15", 1)).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(monthsRange("2026-11-01", 3)).toEqual({ from: "2026-11-01", to: "2027-01-31" });
    expect(monthAfter("2027-12-01", 1)).toBe("2028-01-01");
  });
  it("año completo, o desde hoy si ya empezó", () => {
    expect(yearRange(2027)).toEqual({ from: "2027-01-01", to: "2027-12-31" });
    expect(yearRange(2027, "2026-12-19")).toEqual({ from: "2027-01-01", to: "2027-12-31" });
    expect(yearRange(2026, "2026-12-19")).toEqual({ from: "2026-12-19", to: "2026-12-31" });
  });
});
