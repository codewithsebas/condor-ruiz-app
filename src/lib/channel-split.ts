// Reservas seguidas que Booking une en su calendario.
//
// Con la exportación «Las fechas reservadas y cerradas», Booking manda las noches seguidas de una cabaña como un solo evento,
// aunque sean varias reservas o cierres. El panel recuerda las estadías que ya conocía: antes de comparar una lectura, cada
// evento se cambia por las estadías guardadas que contiene, y las noches que sobran llegan como una estadía nueva. Así cada
// reserva conserva su barra, sus fechas y su enlace. Si dos reservas seguidas llegan por primera vez en la misma lectura, no
// hay cómo saberlo: entran como una sola.
import { nightsBetween } from "@/lib/format";

export const LONG_CLOSURE = 30; // más noches que esto es un cierre del extranet, no una reserva

type Nights = { uid: string; checkIn: string; checkOut: string };
export type KnownStay = { key: string; checkIn: string; checkOut: string }; // vigente (Booking la tenía en la última lectura)

// Booking a veces repite el UID en eventos con fechas distintas: la clave de cada estadía es el UID con sus noches.
export const keyOf = (e: Nights) => `${e.uid}|${e.checkIn}|${e.checkOut}`.slice(0, 600);

/** Los eventos de una lectura por su clave, con los que unen varias estadías conocidas cambiados por esas estadías. */
export function splitKnown<E extends Nights>(events: E[], known: KnownStay[], today: string): Map<string, E> {
  const out = new Map<string, E>();
  for (const e of events) {
    let at = e.checkIn;
    const inside = known
      .filter((s) => {
        if (nightsBetween(s.checkIn, s.checkOut) > LONG_CLOSURE) return false; // el final de un cierre largo corre cada día
        // Booking recorta las noches que ya pasaron: una estadía en curso se reconoce por las que le quedan.
        const from = s.checkIn < e.checkIn && e.checkIn <= today ? e.checkIn : s.checkIn;
        return from >= e.checkIn && from < s.checkOut && s.checkOut <= e.checkOut;
      })
      .sort((a, b) => a.checkIn.localeCompare(b.checkIn) || b.checkOut.localeCompare(a.checkOut));
    const rest = (to: string) => {
      if (at >= to) return;
      const part = { ...e, checkIn: at, checkOut: to };
      out.set(keyOf(part), part);
    };
    for (const s of inside) {
      if (s.checkIn < at && at !== e.checkIn) continue; // se cruza con la anterior
      rest(s.checkIn);
      out.set(s.key, { ...e, checkIn: s.checkIn, checkOut: s.checkOut });
      at = s.checkOut;
    }
    rest(e.checkOut);
  }
  return out;
}

export type SavedStay = KnownStay & { firstSeenAt: string; removedAt: string | null; fixed: boolean }; // fixed: enlazada a una reserva o marcada como cierre

/**
 * Las estadías conocidas de un calendario. Una vigente que en realidad es la unión de varias (Booking las quitó todas en una
 * misma lectura, a la vez que mandaba la unida) se cambia por ellas: así también se separa lo que ya se había unido. Solo con
 * dos o más que cubran exactamente sus noches, y nunca si el equipo ya la completó o la marcó como cierre.
 */
export function knownStays(saved: SavedStay[]): KnownStay[] {
  return saved
    .filter((s) => !s.removedAt)
    .flatMap((s): KnownStay[] => {
      if (s.fixed) return [s];
      const batches = new Map<number, SavedStay[]>();
      for (const p of saved) {
        if (!p.removedAt || p.checkIn < s.checkIn || p.checkOut > s.checkOut) continue;
        const at = Date.parse(p.removedAt);
        if (at >= Date.parse(s.firstSeenAt)) batches.set(at, [...(batches.get(at) ?? []), p]);
      }
      for (const [, parts] of [...batches].sort(([a], [b]) => b - a)) {
        parts.sort((a, b) => a.checkIn.localeCompare(b.checkIn));
        const whole = parts[0].checkIn === s.checkIn && parts.at(-1)!.checkOut === s.checkOut;
        if (parts.length > 1 && whole && parts.every((p, i) => i === 0 || p.checkIn === parts[i - 1].checkOut)) return parts;
      }
      return [s];
    });
}
