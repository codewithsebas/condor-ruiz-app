import { isFromBooking } from "@/lib/booking";
import { cop, dateOf, fmtClock, fmtDate, mask, nightsBetween, plural, timeAgo } from "@/lib/format";
import type { ApiResult, EmailStatus, Reservation } from "@/lib/types";
import type { DayMark } from "@/components/admin/date-picker";
import type { Tone } from "@/components/admin/ui";

// "sáb 13 oct, 3:45 p. m." (fecha límite de una retención).
export const fmtDeadline = (iso: string) => `${fmtDate(dateOf(iso))}, ${fmtClock(iso)}`;
// El mismo dentro de una frase: «apartada hasta el sáb 13 oct, 3:45 p. m.».
export const fmtHold = (iso: string) => fmtDeadline(iso).replace(/^./, (x) => x.toLowerCase());

// Quién creó la reserva y cuándo. Sin empleado, su origen: el sitio web, Booking o el equipo (las anteriores al registro).
// Las del archivo de importación dicen «Importada».
const createdVerb = (r: Reservation) => (r.source === "import" && !isFromBooking(r) ? "Importada" : "Creada");
// «Importada el sáb 14 nov, 3:45 p. m. por Ana Ruiz» (modal y página de la reserva).
export function createdFull(r: Reservation) {
  const who = r.createdByName
    ? `por ${r.createdByName}`
    : isFromBooking(r)
      ? "desde Booking"
      : r.source === "panel" || r.source === "import"
        ? "por el equipo"
        : "desde el sitio web";
  const when = fmtDeadline(r.createdAt);
  return `${createdVerb(r)} el ${when.charAt(0).toLowerCase()}${when.slice(1)} ${who}`;
}
// «Creada hace 2 h · Ana», «Creada 14 nov · Sitio web» (calendario y tarjetas): el primer nombre o el origen.
export function createdShort(r: Reservation, now: number) {
  const who = r.createdByName
    ? r.createdByName.split("@")[0].trim().split(/\s+/)[0]
    : isFromBooking(r)
      ? "Booking"
      : r.source === "panel" || r.source === "import"
        ? "Equipo"
        : "Sitio web";
  return `${createdVerb(r)} ${timeAgo(r.createdAt, now)} · ${who}`;
}

// Confirmación previa a una acción. Puede pedir fechas nuevas, una nota o una casilla, que llegan a run().
export type ConfirmCfg = {
  title: string;
  text: string;
  okLabel: string;
  done: string;
  danger?: boolean;
  reschedule?: boolean;
  ci?: string;
  co?: string;
  marks?: Record<string, DayMark>; // disponibilidad para elegir las fechas nuevas
  note?: string;
  noteLabel?: string; // si existe, se muestra un campo de texto
  noteHint?: string;
  noteRequired?: boolean;
  option?: boolean;
  optionLabel?: string; // si existe, se muestra una casilla
  amount?: number; // con `amountLabel` y la casilla marcada, se pide un valor en pesos
  amountLabel?: string;
  amountHint?: string;
  amountMax?: number;
  details?: { k: string; v: string }[]; // resumen de lo que va a pasar
  run: (cf: ConfirmCfg) => Promise<ApiResult<unknown>>;
};

export type Ask = (cfg: ConfirmCfg) => void;

// Fila resumida de una reserva para listas y tablas.
export function rowOf(r: Reservation, cabinLabel: (id: string, unit?: number) => string) {
  return {
    code: r.code,
    name: r.guest.fullName,
    doc: `${r.guest.docType} ${mask(r.guest.docNumber)}`,
    cabin: cabinLabel(r.cabinTypeId, r.unit),
    checkIn: fmtDate(r.checkIn, true),
    checkOut: fmtDate(r.checkOut, true),
    dates: `${fmtDate(r.checkIn)} → ${fmtDate(r.checkOut)}`,
    nights: plural(nightsBetween(r.checkIn, r.checkOut), "noche", "noches"),
    total: cop(r.quote?.total),
    deposit: cop(r.quote?.deposit),
    arrival: r.estimatedArrival ? `llega ${r.estimatedArrival}` : "",
  };
}

// Campo compacto del panel (misma pieza .field-input del sitio, variante de densidad).
export const adminInput = "field-input field-compact";

// Nombre de cada correo automático en el panel (el mensaje del equipo se muestra con su asunto).
export const EMAIL_KIND: Record<string, string> = {
  reservation_received: "Reserva recibida",
  reservation_confirmed: "Confirmación de reserva",
  new_reservation: "Aviso de reserva nueva",
  balance_paid: "Pago total recibido",
  reservation_rescheduled: "Reserva reprogramada",
  reservation_moved: "Fechas movidas (sin abono)",
  reservation_cancelled: "Reserva cancelada",
  reservation_expired: "Reserva vencida",
  arrival_reminder: "Recordatorio de llegada",
  review_during_stay: "Reseña durante la estadía",
  review_after_checkout: "Reseña después de la salida",
};

// Estado de un correo en la bandeja de salida, con su color.
export const EMAIL_STATUS: Record<EmailStatus, { label: string; tone: "success" | "danger" | "info" }> = {
  pending: { label: "En cola", tone: "info" },
  sending: { label: "Enviando", tone: "info" },
  sent: { label: "Enviado", tone: "success" },
  failed: { label: "No enviado", tone: "danger" },
};

// Reservas que activan acciones operativas (llegan hoy, salen hoy, etc.).
export const ARRIVING = ["pending_deposit", "confirmed", "rescheduled"];
export const DEPARTING = ["checked_in", "confirmed", "rescheduled"];

// Normaliza para buscar sin tildes ni mayúsculas.
export const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Descarga un CSV (separado por ; para que Excel en español lo abra en columnas).
export function csv(rows: (string | number)[][]) {
  const cell = (v: string | number) => {
    const s = String(v);
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + rows.map((r) => r.map(cell).join(";")).join("\r\n");
}

// Nivel de confianza de la valoración interna de un cliente.
export const TRUST: Record<string, { label: string; tone: Tone }> = {
  sin_evaluar: { label: "Sin evaluar", tone: "neutral" },
  alta: { label: "Confianza alta", tone: "success" },
  media: { label: "Confianza media", tone: "info" },
  baja: { label: "Confianza baja", tone: "warning" },
  no_recomendado: { label: "No recomendado", tone: "danger" },
};
