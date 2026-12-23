"use client";

// Enlace de reserva: el equipo elige la cabaña y las fechas en el calendario, el enlace las aparta y se comparte por WhatsApp;
// el huésped solo completa sus datos en el formulario del sitio y paga como en cualquier reserva de la web.

import { useEffect, useState } from "react";
import { CopyIcon, LinkIcon, TrashIcon, WhatsAppIcon } from "@/components/ui/icons";
import { busyBlocks, cabinName } from "@/lib/booking";
import { unitMarks } from "@/lib/admin-metrics";
import { type BookingLink, LINK_HOLD_HOURS, MAX_NIGHTS, linkHeldUntil, linkMessage, linkOfHold } from "@/lib/booking-link";
import { api } from "@/lib/client/api";
import { config } from "@/lib/config";
import { addDays, fmtDate, nightsBetween, plural, wa } from "@/lib/format";
import { can } from "@/lib/permissions";
import type { Block } from "@/lib/types";
import { Combobox } from "@/components/ui/combobox";
import { useRemoveBlock } from "@/components/admin/block-editor";
import { useAdmin } from "@/components/admin/context";
import { DateRangePicker } from "@/components/admin/date-picker";
import { fmtHold } from "@/components/admin/shared";
import { Button, Callout, Field, FieldError, Modal, Spinner, buttonClass } from "@/components/admin/ui";

// `hold`: fechas que un enlace ya apartó (se abre para volver a compartirlo o liberarlas).
export type LinkDraft = { type: string; unit: number; from: string | null; to: string | null; hold?: Block };
export const holdDraft = (b: Block): LinkDraft => ({ type: b.cabinTypeId, unit: b.unit, from: b.from, to: addDays(b.to, 1), hold: b });

const ERRORS: Record<string, string> = {
  DATES_UNAVAILABLE: "Esa cabaña ya no está libre en esas fechas. Elige otras.",
  LINKS_DISABLED: "Los enlaces no están activos en este sitio: falta configurar su clave en el servidor.",
  HOLD_NOT_FOUND: "Estas fechas ya no están apartadas: el huésped completó la reserva, se liberaron o venció el plazo.",
};
const errorOf = (data: unknown, fallback: string) => ERRORS[(data as { error?: string } | null)?.error ?? ""] ?? fallback;

const FOOTER =
  "sticky bottom-0 z-10 flex flex-col-reverse gap-2 rounded-b-[26px] border-t border-line bg-[color-mix(in_srgb,var(--color-canvas)_70%,var(--color-paper))] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end sm:px-6";

export function BookingLinkDialog({ initial, onClose }: { initial: LinkDraft; onClose: () => void }) {
  const [made, setMade] = useState<{ block: Block; url: string | null } | null>(initial.hold ? { block: initial.hold, url: null } : null);
  return (
    <Modal onClose={onClose} labelledBy="bl-title" initialFocus="#bl-dates" className="m-auto w-[calc(100%-32px)] max-w-[540px] rounded-[26px] p-0">
      {made ? <LinkReady {...made} onClose={onClose} /> : <LinkForm initial={initial} onClose={onClose} onMade={setMade} />}
    </Modal>
  );
}

function Heading({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex items-start gap-3.5">
      <span aria-hidden="true" className="grid size-10 flex-none place-items-center rounded-full bg-canvas text-ink">
        <LinkIcon size={18} />
      </span>
      <div className="min-w-0 pt-1">
        <h2 id="bl-title" className="text-[18px] font-bold tracking-[-0.02em] text-ink">
          {title}
        </h2>
        <p className="text-[13.5px] text-ink-muted">{text}</p>
      </div>
    </div>
  );
}

// Elegir cabaña y fechas: nada se aparta hasta tocar el botón.
function LinkForm({ initial, onClose, onMade }: { initial: LinkDraft; onClose: () => void; onMade: (m: { block: Block; url: string }) => void }) {
  const { data, setData, today, toast, cabinLabel, onAuthError } = useAdmin();
  const cabins = data.cabinTypes.filter((c) => c.activa && c.units > 0);
  const [d, setD] = useState<LinkDraft>(() => (cabins.some((c) => c.id === initial.type) ? initial : { ...initial, type: cabins[0]?.id ?? "", unit: 1 }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (p: Partial<LinkDraft>) => {
    setD((x) => ({ ...x, ...p }));
    setError("");
  };

  const { type, unit, from, to } = d;
  const cabin = cabins.find((c) => c.id === type);
  const marks = unitMarks(data.reservations, busyBlocks(data), type, unit, today, addDays(today, 400));
  const nights = from && to ? nightsBetween(from, to) : 0;
  let taken = false;
  // Mientras se guarda no se revisa: lo apartado llega en vivo antes de la respuesta y chocaría consigo mismo.
  if (!busy) for (let x = from; x && to && x < to; x = addDays(x, 1)) if (marks[x]) taken = true;
  const problem = !cabin
    ? "No hay cabañas activas para reservar."
    : !from || !to
      ? "Elige la llegada y la salida."
      : nights > MAX_NIGHTS
        ? `Máximo ${MAX_NIGHTS} noches por reserva.`
        : taken
          ? ERRORS.DATES_UNAVAILABLE
          : "";

  async function create() {
    if (problem || busy || !from || !to) return;
    setBusy(true);
    setError("");
    try {
      const r = await api.admin.createBookingLink({ cabinTypeId: type, unit, checkIn: from, checkOut: to });
      if (r.status === 401 || r.status === 403) return onAuthError();
      if (r.status !== 200 || !r.data?.url) return setError(errorOf(r.data, "No se pudo crear el enlace. Inténtalo de nuevo."));
      const { block, url } = r.data;
      setData((x) => (x.blocks.some((b) => b.id === block.id) ? x : { ...x, blocks: [...x.blocks, block] }));
      toast("Fechas apartadas: ya puedes compartir el enlace");
      onMade({ block, url });
    } catch {
      setError("Para crear el enlace necesitas conexión a internet.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="flex flex-col gap-4 p-5 sm:p-6">
        <Heading title="Enlace de reserva" text="Elige la cabaña y las fechas. El huésped solo completa sus datos y paga desde el enlace." />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Cabaña" className="col-span-2">
            {(p) => (
              <Combobox
                id={p.id}
                value={`${type}:${unit}`}
                onChange={(v) => {
                  const i = v.lastIndexOf(":");
                  set({ type: v.slice(0, i), unit: Number(v.slice(i + 1)) });
                }}
                options={cabins.flatMap((c) =>
                  Array.from({ length: c.units }, (_, i) => ({
                    value: `${c.id}:${i + 1}`,
                    label: cabinName(c, i + 1),
                    description: `${c.nombre} · hasta ${plural(c.maxPersonas, "persona", "personas")}`,
                  })),
                )}
              />
            )}
          </Field>
          <Field label="Llegada y salida" className="col-span-2">
            {(p) => (
              <DateRangePicker
                id="bl-dates"
                describedBy={p["aria-describedby"]}
                mode="nights"
                from={from}
                to={to}
                min={today}
                marks={marks}
                legend
                onChange={(a, b) => set({ from: a, to: b })}
              />
            )}
          </Field>
        </div>

        <div aria-live="polite">
          {problem ? (
            <Callout tone={taken ? "error" : "info"}>{problem}</Callout>
          ) : (
            from &&
            to && (
              <Callout tone="success">
                <span className="font-semibold">Las fechas quedan apartadas al crear el enlace.</span>{" "}
                {`${cabinLabel(type, unit)}, ${plural(nights, "noche", "noches")} del ${fmtDate(from, true)} al ${fmtDate(to, true)}. El huésped tiene ${LINK_HOLD_HOURS} horas para completar sus datos; si no lo hace, se liberan solas.`}
              </Callout>
            )
          )}
        </div>
        {error && <FieldError>{error}</FieldError>}
      </div>
      <div className={FOOTER}>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" loading={busy} disabled={!!problem} icon={<LinkIcon size={15} />} onClick={create}>
          Apartar y crear enlace
        </Button>
      </div>
    </>
  );
}

// Fechas ya apartadas: el enlace para compartir, hasta cuándo valen y cómo liberarlas.
function LinkReady({ block, url: given, onClose }: { block: Block; url: string | null; onClose: () => void }) {
  const { data, toast, cabinLabel, onAuthError } = useAdmin();
  const removeBlock = useRemoveBlock();
  const [url, setUrl] = useState(given);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const link: BookingLink = linkOfHold(block);
  const { cabinTypeId, unit, checkIn, checkOut } = link;
  const until = linkHeldUntil(block);
  const name = cabinLabel(cabinTypeId, unit);

  // Abierto desde el calendario: el enlace se vuelve a pedir (lo firma el servidor).
  useEffect(() => {
    if (given) return;
    let live = true;
    api.admin
      .bookingLink({ cabinTypeId, unit, checkIn, checkOut })
      .then((r) => {
        if (!live) return;
        if (r.status === 401 || r.status === 403) return onAuthError();
        if (r.status === 200 && r.data?.url) setUrl(r.data.url);
        else setError(errorOf(r.data, "No se pudo abrir el enlace. Inténtalo de nuevo."));
      })
      .catch(() => live && setError("Para ver el enlace necesitas conexión a internet."));
    return () => {
      live = false;
    };
  }, [given, cabinTypeId, unit, checkIn, checkOut, retry, onAuthError]);

  const message = url ? linkMessage(config.name, name, link, url, until && fmtHold(until)) : "";

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast("Enlace copiado: pégalo en el chat del huésped");
    } catch {
      toast("No se pudo copiar el enlace. Inténtalo de nuevo.", "error");
    }
  }

  return (
    <>
      <div className="flex flex-col gap-4 p-5 sm:p-6">
        <Heading title="Fechas apartadas" text="Comparte el enlace: el huésped solo completa sus datos y paga." />
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-[18px] bg-canvas p-4 text-[13.5px]">
          <div className="col-span-2 min-w-0">
            <dt className="text-[12px] text-ink-muted">Cabaña</dt>
            <dd className="font-semibold break-words text-ink">{name}</dd>
          </div>
          <div>
            <dt className="text-[12px] text-ink-muted">Llegada</dt>
            <dd className="font-semibold text-ink">{fmtDate(checkIn, true)}</dd>
          </div>
          <div>
            <dt className="text-[12px] text-ink-muted">Salida</dt>
            <dd className="font-semibold text-ink">{`${fmtDate(checkOut, true)} · ${plural(nightsBetween(checkIn, checkOut), "noche", "noches")}`}</dd>
          </div>
        </dl>
        <div aria-live="polite">
          {error ? (
            <Callout tone="error">
              {error}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setError("");
                  setRetry((n) => n + 1);
                }}
                className="mt-1.5"
              >
                Reintentar
              </Button>
            </Callout>
          ) : (
            <div className="flex min-h-11 items-center gap-2 rounded-[14px] bg-canvas px-3 py-1.5">
              {url ? (
                <>
                  <span className="min-w-0 flex-1 truncate text-[13px] text-ink-muted">{url}</span>
                  <Button size="sm" icon={<CopyIcon size={13} />} onClick={copy}>
                    Copiar
                  </Button>
                </>
              ) : (
                <span className="flex items-center gap-2 text-[13px] text-ink-muted">
                  <Spinner size={14} /> Abriendo el enlace…
                </span>
              )}
            </div>
          )}
        </div>
        {until && (
          <p className="text-[12.5px] text-ink-muted">
            <strong className="font-semibold text-ink">{`El enlace dura ${LINK_HOLD_HOURS} horas: vence el ${fmtHold(until)}`}</strong>
            <br />
            Si el huésped no completa sus datos antes, las fechas se liberan solas.
          </p>
        )}
      </div>
      <div className={FOOTER}>
        {can(data.me.role, "delete") && (
          <Button variant="danger-ghost" icon={<TrashIcon size={14} />} onClick={() => removeBlock(block, onClose)} className="sm:mr-auto">
            Liberar fechas
          </Button>
        )}
        <Button onClick={onClose}>Cerrar</Button>
        {url && !error ? (
          <a href={wa("", message)} target="_blank" rel="noopener" className={buttonClass("primary")}>
            <WhatsAppIcon size={16} />
            Compartir por WhatsApp
          </a>
        ) : (
          <Button variant="primary" disabled icon={<WhatsAppIcon size={16} />}>
            Compartir por WhatsApp
          </Button>
        )}
      </div>
    </>
  );
}
