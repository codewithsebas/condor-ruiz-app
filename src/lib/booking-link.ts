// Enlace de reserva que arma el equipo desde el calendario: abre el formulario del sitio con la cabaña y las fechas ya
// elegidas; el huésped pone cuántos vienen y sus datos, y paga como en la web. No aparta las fechas hasta que lo envía.
import { addDays, fmtLong, isISO, nightsBetween } from "@/lib/format";

export const MAX_NIGHTS = 30;

export type BookingLink = { cabinTypeId: string; unit: number; checkIn: string; checkOut: string };
// Lo que lleva el enlace para que el servidor asigne esa cabaña: solo vale con su firma (lib/server/booking-link).
export type BookingInvite = BookingLink & { k: string };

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

export const linkMessage = (site: string, cabin: string, l: BookingLink, url: string) =>
  [
    `Hola, este es el enlace para tu reserva en ${site}.`,
    "",
    `Cabaña: ${cabin}`,
    `Llegada: ${fmtLong(l.checkIn)}`,
    `Salida: ${fmtLong(l.checkOut)}`,
    "",
    "Completa tus datos y realiza el pago aquí:",
    url,
  ].join("\n");

// Las demás unidades de la cabaña cuentan como ocupadas: así solo se puede tomar la pedida.
export const otherUnits = (units: number, l: BookingLink) =>
  Array.from({ length: units }, (_, i) => i + 1)
    .filter((u) => u !== l.unit)
    .map((unit) => ({ cabinTypeId: l.cabinTypeId, unit, from: l.checkIn, to: addDays(l.checkOut, -1) }));
