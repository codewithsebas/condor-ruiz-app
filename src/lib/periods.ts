// Rangos de noches (primera y última, incluidas) a partir de un periodo: semanas, meses o un año completo. Los usa el
// editor de temporadas (Tarifas) para cambiar el precio sin contar días a mano.
import { addDays } from "@/lib/format";

export type PeriodKind = "days" | "weeks" | "months" | "year";
export type Range = { from: string; to: string };

const pad = (n: number) => String(n).padStart(2, "0");

// Primer día del mes `n` meses después del de `iso` (YYYY-MM-DD).
export function monthAfter(iso: string, n: number) {
  const [y, m] = iso.split("-").map(Number);
  const k = y * 12 + (m - 1) + n;
  return `${Math.floor(k / 12)}-${pad((k % 12) + 1)}-01`;
}

// `count` semanas desde la noche `from`: 1 semana = 7 noches.
export const weeksRange = (from: string, count: number): Range => ({ from, to: addDays(from, count * 7 - 1) });

// `count` meses completos desde el mes de `month` (cualquier día de ese mes).
export const monthsRange = (month: string, count: number): Range => ({ from: monthAfter(month, 0), to: addDays(monthAfter(month, count), -1) });

// El año completo; si ya empezó (`min`, normalmente hoy), desde `min` hasta el 31 de diciembre.
export function yearRange(year: number, min?: string): Range {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  return { from: min && min > from && min <= to ? min : from, to };
}
