// Enlace de reserva que arma el equipo desde el calendario: abre el formulario del sitio con la cabaña y las fechas ya
// elegidas; el huésped pone cuántos vienen y sus datos, y paga como en la web.
// Al crearlo se apartan las fechas: un bloqueo con motivo LINK_REASON que dura LINK_HOLD_HOURS y se
// quita cuando el huésped envía sus datos (la reserva ocupa su lugar). Si vence, el enlace sirve mientras nadie las tome.
import { addDays, fmtLong, isISO, nightsBetween, period } from "@/lib/format";
import { holdUntil } from "@/lib/payments";
import type { Block } from "@/lib/types";

export const MAX_NIGHTS = 30;

export type BookingLink = { cabinTypeId: string; unit: number; checkIn: string; checkOut: string };
// Lo que lleva el enlace para que el servidor asigne esa cabaña: solo vale con su firma (lib/server/booking-link).
export type BookingInvite = BookingLink & { k: string };

// Motivo de los bloqueos que aparta un enlace. No está en BLOCK_REASONS: el equipo no lo elige a mano.
export const LINK_REASON = "Enlace de reserva";
export const isLinkHold = (b: Pick<Block, "reason">) => b.reason === LINK_REASON;
// Horas que tiene el huésped para enviar sus datos, sin pasar del final del día de llegada. Al enviarlos empieza el plazo
// para pagar el abono de una reserva hecha por la web (WEB_HOLD_HOURS).
export const LINK_HOLD_HOURS = 2;
export const linkHeldUntil = (b: Pick<Block, "from" | "createdAt">) => (b.createdAt ? holdUntil(b.from, b.createdAt, LINK_HOLD_HOURS) : null);
// El bloqueo guarda la última noche; el enlace, el día de salida.
export const holdOf = (l: BookingLink) => ({ cabinTypeId: l.cabinTypeId, unit: l.unit, from: l.checkIn, to: addDays(l.checkOut, -1), reason: LINK_REASON });
export const linkOfHold = (b: Pick<Block, "cabinTypeId" | "unit" | "from" | "to">): BookingLink => ({
  cabinTypeId: b.cabinTypeId,
  unit: b.unit,
  checkIn: b.from,
  checkOut: addDays(b.to, 1),
});
export function isHoldOf(b: Pick<Block, "cabinTypeId" | "unit" | "from" | "to" | "reason">, l: BookingLink) {
  const h = holdOf(l);
  return isLinkHold(b) && b.cabinTypeId === h.cabinTypeId && b.unit === h.unit && b.from === h.from && b.to === h.to;
}

export function validLink(l: { cabinTypeId?: unknown; unit?: unknown; checkIn?: unknown; checkOut?: unknown }, today: string): l is BookingLink {
  return (
    typeof l.cabinTypeId === "string" &&
    !!l.cabinTypeId &&
    Number.isInteger(l.unit) &&
    (l.unit as number) >= 1 &&
    isISO(l.checkIn) &&
    isISO(l.checkOut) &&
    l.checkIn >= today &&
    l.checkOut > l.checkIn &&
    nightsBetween(l.checkIn, l.checkOut) <= MAX_NIGHTS
  );
}

export const linkUrl = (base: string, l: BookingInvite, adults = 2) =>
  `${base}/reservar?${new URLSearchParams({
    checkIn: l.checkIn,
    checkOut: l.checkOut,
    type: l.cabinTypeId,
    unidad: String(l.unit),
    adults: String(adults),
    paso: "datos",
    k: l.k,
  })}`;

// La invitación que trae la dirección, si está completa. La firma la comprueba el servidor.
export function inviteOf(p: { get: (k: string) => string | null }): BookingInvite | null {
  const l = { cabinTypeId: p.get("type"), unit: Number(p.get("unidad")), checkIn: p.get("checkIn"), checkOut: p.get("checkOut") };
  const k = p.get("k") ?? "";
  return k && validLink(l, "") ? { ...l, k } : null;
}

export const linkMessage = (site: string, cabin: string, l: BookingLink, url: string, until?: string | null) =>
  [
    `Hola, este es el enlace para tu reserva en ${site}.`,
    "",
    `Cabaña: ${cabin}`,
    `Llegada: ${fmtLong(l.checkIn)}`,
    `Salida: ${fmtLong(l.checkOut)}`,
    "",
    "Completa tus datos y realiza el pago aquí:",
    url,
    ...(until
      ? [
          "",
          `*Importante:* este enlace dura ${LINK_HOLD_HOURS} horas y vence el ${period(until)} Completa tus datos antes de esa hora para no perder las fechas.`,
        ]
      : []),
  ].join("\n");

// Las demás unidades de la cabaña cuentan como ocupadas: así solo se puede tomar la pedida.
export const otherUnits = (units: number, l: BookingLink) =>
  Array.from({ length: units }, (_, i) => i + 1)
    .filter((u) => u !== l.unit)
    .map((unit) => ({ cabinTypeId: l.cabinTypeId, unit, from: l.checkIn, to: addDays(l.checkOut, -1) }));
