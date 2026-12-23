// Firma del enlace de reserva (HMAC de la cabaña, la unidad y las fechas): con ella el huésped toma justo la cabaña que
// eligió el equipo, también una que no se ofrece en la web. Cambiar cualquier dato del enlace la invalida.
// Sin "server-only" para poder probarlo con vitest; solo lo importan rutas del servidor.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { BookingInvite, BookingLink } from "@/lib/booking-link";

export const signLink = (secret: string, l: BookingLink) =>
  createHmac("sha256", secret).update(`reservar:${l.cabinTypeId}:${l.unit}:${l.checkIn}:${l.checkOut}`).digest("base64url").slice(0, 22);

export function checkLink(secret: string | undefined, l: BookingInvite) {
  if (!secret || typeof l.k !== "string") return false;
  const given = Buffer.from(l.k);
  const expected = Buffer.from(signLink(secret, l));
  return given.length === expected.length && timingSafeEqual(given, expected);
}
