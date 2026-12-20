"use client";

// Agregar personas a una reserva que ya existe: cada una con nombre completo, tipo y número de documento (celular, correo y
// ciudad, opcionales). Misma cabaña y mismas fechas.
// · Si ya estaban contadas en la reserva (p. ej. 2 personas y solo el titular registrado), solo se guardan sus datos.
// · Si no caben, la reserva sube a las personas que hagan falta, sin pasar el cupo de la cabaña, y antes de confirmar se ve
//   el cobro (sugerido con la tarifa por persona; quien agrega puede escribir otro). Directas: se suma al total. De un canal
//   (Booking, importadas): el valor del canal no cambia y el cobro queda aparte, como cobro en la finca.
import { useState } from "react";
import { CheckIcon, UserPlusIcon } from "@/components/ui/icons";
import {
  addedGuestsCharge,
  channelTotal,
  joinName,
  nameParts,
  peopleForCompanions,
  companionKey,
  priceFromChannel,
  quoteWithAddedGuests,
  validateCompanions,
} from "@/lib/booking";
import { api } from "@/lib/client/api";
import { cop, fmtDate, plural } from "@/lib/format";
import { groupOf } from "@/lib/groups";
import type { Companion, Reservation } from "@/lib/types";
import { CompanionFields, emptyCompanion } from "@/components/admin/companions";
import { useAdmin } from "@/components/admin/context";
import { Button, Callout, Field, FieldError, Modal, MoneyInput } from "@/components/admin/ui";

const ERRORS: Record<string, string> = {
  OVER_CAPACITY: "En esta cabaña no caben tantas personas.",
  TOO_MANY_COMPANIONS: "En esta cabaña no caben tantas personas.",
  DUPLICATE_COMPANION: "Esa persona ya está registrada en la reserva.",
  FEWER_GUESTS: "Alguien cambió esta reserva mientras tanto. Ciérrala y vuelve a abrirla.",
  VERSION_CONFLICT: "Alguien cambió esta reserva mientras tanto. Ciérrala y vuelve a abrirla.",
  INVALID_TRANSITION: "Esta reserva ya no se puede editar.",
};

const people = (n: number) => plural(n, "persona", "personas");

export function AddGuestsDialog({ r, onClose }: { r: Reservation; onClose: () => void }) {
  const { data, reload, toast, onAuthError } = useAdmin();
  const type = data.cabinTypes.find((c) => c.id === r.cabinTypeId);
  const capacity = type?.maxPersonas ?? r.adults + r.children;
  // Reserva con varias cabañas: los acompañantes son del grupo y caben las personas de todas sus cabañas.
  const others = groupOf(data.reservations, r)
    .filter((x) => x.code !== r.code && x.status !== "cancelled")
    .reduce((sum, x) => sum + x.adults + x.children, 0);
  const existing = r.companions ?? [];
  // Cuántos acompañantes más caben: el cupo de esta cabaña (más las demás del grupo) menos el titular y los registrados.
  const room = Math.max(0, capacity + others - 1 - existing.length);

  const [list, setList] = useState<Companion[]>(() => (room ? [emptyCompanion()] : []));
  // null: sigue el cobro sugerido; con un número, es el que escribió el equipo.
  const [typed, setTyped] = useState<number | null>(null);
  const [tried, setTried] = useState(false);
  const [server, setServer] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const next = peopleForCompanions(r, list, others);
  const before = r.adults + r.children;
  const after = next.adults + next.children;
  const grew = after > before;
  const suggested = type && grew ? addedGuestsCharge(r, type, after, data.seasons) : 0;
  const extra = grew ? (typed ?? suggested) : 0;
  const fromChannel = priceFromChannel(r);
  const quote = type && grew ? quoteWithAddedGuests(r, type, after, extra, data.seasons) : r.quote;
  const owed = Math.max(0, quote.total - r.paid);

  // Nadie repetido: ni un documento que ya esté en la reserva (o el del titular), ni el nombre de alguien sin documento.
  const holderKey = r.guest.docType === "SD" ? null : companionKey({ docType: r.guest.docType as Companion["docType"], docNumber: r.guest.docNumber });
  const taken = new Set([...existing.map(companionKey), ...(holderKey ? [holderKey] : [])]);
  const local: Record<string, string> = validateCompanions(list, list.length + 1);
  list.forEach((c, i) => {
    if (!joinName(nameParts(c))) return;
    const k = companionKey(c);
    if (taken.has(k) || list.findIndex((x) => companionKey(x) === k) !== i)
      local[`companions.${i}.${c.docNumber.trim() ? "docNumber" : "firstName"}`] ??= c.docNumber.trim()
        ? "Ese documento ya está en la reserva."
        : "Esta persona ya está en la reserva.";
  });
  const err = (k: string) => server[k] || (tried ? local[k] : "") || undefined;

  async function save() {
    setTried(true);
    if (busy || !list.length || Object.keys(local).length) return;
    setBusy(true);
    setError("");
    try {
      const res = await api.admin.action({ code: r.code, action: "add_guests", adults: next.adults, children: next.children, extra, companions: list });
      if (res.status === 401 || res.status === 403) return onAuthError();
      if (res.status !== 200) {
        const body = res.data as { error?: string; fields?: Record<string, string> } | null;
        if (body?.fields) setServer(body.fields);
        return setError(body?.fields ? "Revisa los datos marcados." : (ERRORS[body?.error ?? ""] ?? "No se pudo guardar. Inténtalo de nuevo."));
      }
      await reload();
      toast(list.length === 1 ? `${joinName(nameParts(list[0]))} quedó en la reserva ${r.code}` : `Se agregaron ${list.length} personas a ${r.code}`, "ok");
      onClose();
    } catch {
      setError("Sin conexión con el servidor. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  const row = (k: string, v: string, strong = false) => (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="text-[13.5px] text-ink-muted">{k}</dt>
      <dd className={`text-right text-[14px] text-ink tabular-nums ${strong ? "font-bold" : "font-semibold"}`}>{v}</dd>
    </div>
  );

  return (
    <Modal onClose={onClose} labelledBy="addg-title" className="m-auto w-[calc(100%-32px)] max-w-[560px] rounded-[26px] p-0">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="flex flex-col gap-4 p-5 sm:p-6">
          <div className="flex items-start gap-3.5">
            <span aria-hidden="true" className="grid size-10 flex-none place-items-center rounded-full bg-success-soft text-success">
              <UserPlusIcon size={18} />
            </span>
            <div className="min-w-0 pt-1">
              <h2 id="addg-title" className="text-[18px] font-bold tracking-[-0.02em] text-ink">
                {`Personas que vienen con ${r.guest.fullName}`}
              </h2>
              <p className="text-[13.5px] text-ink-muted">{`${r.code} · ${fmtDate(r.checkIn)} → ${fmtDate(r.checkOut)} · ${type?.nombre ?? "Cabaña"} (hasta ${people(capacity)})`}</p>
            </div>
          </div>

          {room === 0 ? (
            <Callout tone="info">{`La cabaña ya está llena: ${people(capacity)} con el titular y ${plural(existing.length, "acompañante registrado", "acompañantes registrados")}.`}</Callout>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <CompanionFields
                list={list}
                onChange={(l) => {
                  setList(l);
                  setServer({});
                  setError("");
                }}
                people={list.length + 1 + Math.max(0, room - list.length)}
                offset={existing.length}
                err={err}
                note={
                  list.length >= room
                    ? "Con estas personas la cabaña queda llena."
                    : `Caben ${plural(room - list.length, "persona más", "personas más")}. Primer nombre y primer apellido obligatorios; lo demás, opcional.`
                }
              />
            </div>
          )}

          {list.length > 0 && (
            <>
              {grew && (
                <Field
                  label={fromChannel ? "Cobro en la finca" : "Cobro adicional"}
                  hint={
                    typed !== null && typed !== suggested ? (
                      <button type="button" className="font-semibold underline" onClick={() => setTyped(null)}>
                        {`Usar el valor sugerido: ${cop(suggested)}`}
                      </button>
                    ) : (
                      `Sugerido con la tarifa por persona: ${cop(suggested)}`
                    )
                  }
                >
                  {(p) => <MoneyInput id={p.id} value={extra} onChange={setTyped} describedBy={p["aria-describedby"]} />}
                </Field>
              )}
              <dl className="flex flex-col rounded-[14px] bg-panel/60 px-3.5 py-2">
                {row("Personas en la reserva", grew ? `${people(before)} → ${people(after)}` : `${people(before)} (sin cambio)`)}
                {!grew && row("Cobro", "Ya estaban contadas: sin cobro")}
                {grew && fromChannel && row(`Valor de ${r.channel || "el canal"} (no cambia)`, cop(channelTotal(r.quote)))}
                {grew && fromChannel && row("Cobro en la finca", cop(quote.onSite ?? 0))}
                {grew && !fromChannel && row("Diferencia", `+${cop(extra)}`)}
                {row("Total", grew && extra ? `${cop(r.quote.total)} → ${cop(quote.total)}` : cop(r.quote.total), true)}
                {row("Queda por cobrar", cop(owed))}
              </dl>
              {grew && fromChannel && (
                <Callout tone="info">{`El valor de ${r.channel || "el canal"} no cambia y la sincronización con Booking no lo deshace. Lo adicional se cobra en la finca.`}</Callout>
              )}
            </>
          )}
          {error && <FieldError>{error}</FieldError>}
        </div>
        <div className="sticky bottom-0 z-10 flex flex-col-reverse gap-2 rounded-b-[26px] border-t border-line bg-[color-mix(in_srgb,var(--color-canvas)_70%,var(--color-paper))] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">
          <Button onClick={onClose}>{room === 0 ? "Cerrar" : "Cancelar"}</Button>
          {room > 0 && (
            <Button type="submit" variant="primary" loading={busy} disabled={!list.length} icon={<CheckIcon size={14} />}>
              {list.length > 1 ? `Agregar ${list.length} personas` : "Agregar persona"}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}
