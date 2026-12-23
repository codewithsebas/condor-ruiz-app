// Reglas de pago compartidas por el sitio, el panel y el servidor (funciones puras).
// La fuente de verdad son la base de datos y la API: aquí solo se interpreta lo que ya respondieron.
import type { PayMethod, PaymentKind, PaymentStatus, PublicReservation, Quote } from "@/lib/types";

/* ───────────── Pagos que registra el equipo ───────────── */

export const PAY_METHODS: { value: PayMethod; label: string }[] = [
  { value: "cash", label: "Efectivo" },
  { value: "transfer", label: "Transferencia" },
  { value: "both", label: "Efectivo y transferencia" },
];

// Medio de una fila de pago: un pago dividido queda en una fila por medio.
export type PaymentPart = { method: Exclude<PayMethod, "both"> | ""; amount: number };

// Partes de un pago por medio, como apply_payment: dividido, primero el efectivo y el resto por transferencia.
export function paymentParts(method: PayMethod | undefined, cash: number | undefined, amount: number): PaymentPart[] {
  if (method === "both")
    return [
      { method: "cash", amount: cash ?? 0 },
      { method: "transfer", amount: amount - (cash ?? 0) },
    ];
  return [{ method: method ?? "", amount }];
}

// La parte de cada cabaña se toma de las partes por medio, en orden: una lista de filas (medio y valor) por cabaña.
export function splitByMethod(shares: number[], parts: PaymentPart[]): PaymentPart[][] {
  const left = parts.map((p) => p.amount);
  let j = 0;
  return shares.map((share) => {
    const rows: PaymentPart[] = [];
    for (let rest = share; rest > 0 && j < parts.length;) {
      if (left[j] <= 0) {
        j++;
        continue;
      }
      const piece = Math.min(rest, left[j]);
      rows.push({ method: parts[j].method, amount: piece });
      left[j] -= piece;
      rest -= piece;
    }
    return rows;
  });
}

// Detalle que queda en el pago: el medio y, si hay, la nota ("Transferencia · Bancolombia, ref. 4521").
export function manualPaymentNote(method: PayMethod | "" | undefined, note: string | undefined) {
  const label = PAY_METHODS.find((m) => m.value === method)?.label ?? "";
  const text = String(note ?? "").trim();
  return [label, text].filter(Boolean).join(" · ").slice(0, 300) || "Registrado por el equipo";
}

/* ───────────── Plazo para pagar el abono ───────────── */

// Una reserva aparta su cabaña desde que se crea. Si la hizo el huésped por la web tiene 2 horas para pagar el abono; si la
// tomó el equipo (o el equipo le da más tiempo), 24. Nunca pasa del final de su día de llegada; si no hay abono, vence y la
// cabaña queda libre. Con un comprobante por revisar no vence antes de llegar. La base de datos fija el plazo (trigger reservations_unpaid_until_arrival, renew_hold y payment_proofs_hold); aquí se calcula igual para
// mostrarlo sin conexión y en modo simulado.
export const HOLD_HOURS = 24;
export const WEB_HOLD_HOURS = 2;
export const holdUntil = (checkIn: string, from: string | number = Date.now(), hours = HOLD_HOURS) =>
  new Date(Math.min(new Date(from).getTime() + hours * 36e5, Date.parse(unpaidUntil(checkIn)))).toISOString();

// Final del día de llegada (hora de Colombia): lo más que puede durar el plazo.
export function unpaidUntil(checkIn: string) {
  return new Date(Date.parse(`${checkIn}T00:00:00-05:00`) + 864e5).toISOString();
}

// Porcentaje del abono de una reserva según su cotización (el configurado cuando se cotizó; puede ser distinto del actual).
// Sobre el alojamiento: las decoraciones no cuentan para el abono.
export const depositPctOf = (q: Quote) => {
  const lodging = q.total - (q.addons ?? 0);
  return lodging > 0 ? Math.round((q.deposit / lodging) * 100) : 0;
};

type Money = { quote: Quote; paid?: number; depositPaidAt?: string | null };

// Total, lo pagado y lo que falta. Antes del abono, el saldo es el total menos el abono esperado.
export function moneyOf(r: Money) {
  const total = r.quote.total;
  const paid = r.paid ?? 0;
  const due = Math.max(0, total - paid);
  return { total, paid, due, deposit: r.quote.deposit, balance: r.depositPaidAt ? due : r.quote.balance };
}

/**
 * Etapa de la reserva para el huésped:
 * awaiting_deposit   falta el abono o el total: la reserva aparta la cabaña hasta su plazo, pero aún no está confirmada
 * hold_expired       pasó el plazo sin abono: las fechas quedaron libres
 * confirmed          reserva confirmada (si queda saldo, se paga antes de llegar o en recepción)
 * balance_due        en estadía con saldo pendiente
 * paid_in_full       en estadía con todo pagado (el equipo ya puede hacer el check-out)
 * completed / cancelled
 */
export type Stage = "awaiting_deposit" | "hold_expired" | "confirmed" | "balance_due" | "paid_in_full" | "completed" | "cancelled";

type StageInput = Pick<PublicReservation, "status" | "depositDueAt" | "balancePaidAt" | "quote" | "paid" | "depositPaidAt">;

// `now`: hora del servidor ajustada. Un plazo que ya pasó en el reloj se muestra vencido mientras llega la confirmación del servidor.
export function stageOf(r: StageInput, now = Date.now()): Stage {
  switch (r.status) {
    case "pending_deposit":
      return Date.parse(r.depositDueAt) <= now ? "hold_expired" : "awaiting_deposit";
    case "expired":
      return "hold_expired";
    case "confirmed":
    case "rescheduled":
      return "confirmed";
    case "checked_in":
      return r.balancePaidAt || moneyOf(r).due === 0 ? "paid_in_full" : "balance_due";
    case "completed":
      return "completed";
    default:
      return "cancelled";
  }
}

export const PAYMENT_STATUS: Record<PaymentStatus, { label: string; tone: "info" | "warning" | "success" | "danger" | "neutral" }> = {
  initiated: { label: "Pago iniciado", tone: "info" },
  pending: { label: "Pago en proceso", tone: "warning" },
  approved: { label: "Pago registrado", tone: "success" },
  declined: { label: "Pago rechazado", tone: "danger" },
  error: { label: "Error en el pago", tone: "danger" },
  expired: { label: "Sin completar", tone: "neutral" },
};

const METHOD: Record<string, string> = { MANUAL: "Registrado por el equipo", cash: "Efectivo", transfer: "Transferencia" };
export const methodLabel = (m: string) => METHOD[m] ?? m;

export const kindLabel = (k: PaymentKind) => (k === "deposit" ? "Abono" : k === "full" ? "Pago total" : "Saldo");

// Nota del comprobante que sube el huésped con el valor que dice haber pagado. El servidor la escribe y el panel la lee
// para proponer ese valor al aprobar.
export const proofNote = (amount: number, kind: string) =>
  `El huésped indica que pagó $${new Intl.NumberFormat("es-CO").format(amount)}${kind ? ` (${kind})` : ""}.`;
export function proofAmountOf(note: string): number | null {
  const m = /indica que pagó \$\s?([\d.]+)/.exec(note);
  const n = m ? Number(m[1].replace(/\D/g, "")) : 0;
  return n > 0 ? n : null;
}
