"use client";

// Enlace de reserva: el equipo elige la cabaña y las fechas en el calendario y lo comparte por WhatsApp; el huésped completa
// sus datos en el formulario del sitio y paga como en cualquier reserva de la web.

import { useEffect, useState } from "react";
import { CopyIcon, LinkIcon, WhatsAppIcon } from "@/components/ui/icons";
import { busyBlocks, cabinName } from "@/lib/booking";
import { unitMarks } from "@/lib/admin-metrics";
import { MAX_NIGHTS, linkMessage } from "@/lib/booking-link";
import { api } from "@/lib/client/api";
import { config } from "@/lib/config";
import { addDays, fmtDate, nightsBetween, plural, wa } from "@/lib/format";
import { Combobox } from "@/components/ui/combobox";
import { useAdmin } from "@/components/admin/context";
import { DateRangePicker } from "@/components/admin/date-picker";
import { Button, Callout, Field, Modal, Spinner, buttonClass } from "@/components/admin/ui";

export type LinkDraft = { type: string; unit: number; from: string | null; to: string | null };

const ERRORS: Record<string, string> = {
  DATES_UNAVAILABLE: "Esa cabaña ya no está libre en esas fechas. Elige otras.",
  LINKS_DISABLED: "Los enlaces no están activos en este sitio: falta configurar su clave en el servidor.",
};

export function BookingLinkDialog({ initial, onClose }: { initial: LinkDraft; onClose: () => void }) {
  const { data, today, toast, cabinLabel, onAuthError } = useAdmin();
  const cabins = data.cabinTypes.filter((c) => c.activa && c.units > 0);
  const [d, setD] = useState<LinkDraft>(() => (cabins.some((c) => c.id === initial.type) ? initial : { ...initial, type: cabins[0]?.id ?? "", unit: 1 }));
  // Respuesta del servidor para una selección concreta: si la selección cambió, ya no vale.
  const [made, setMade] = useState<{ key: string; url?: string; error?: string } | null>(null);
  const [retry, setRetry] = useState(0);

  const { type, unit, from, to } = d;
  const cabin = cabins.find((c) => c.id === type);
  const marks = unitMarks(data.reservations, busyBlocks(data), type, unit, today, addDays(today, 400));
  const nights = from && to ? nightsBetween(from, to) : 0;
  let taken = false;
  for (let x = from; x && to && x < to; x = addDays(x, 1)) if (marks[x]) taken = true;
  const problem = !cabin
    ? "No hay cabañas activas para reservar."
    : !from || !to
      ? "Elige la llegada y la salida."
      : nights > MAX_NIGHTS
        ? `Máximo ${MAX_NIGHTS} noches por reserva.`
        : taken
          ? ERRORS.DATES_UNAVAILABLE
          : "";
  const key = problem ? "" : `${type}:${unit}:${from}:${to}:${retry}`;

  // El enlace se pide apenas hay una selección válida: así «Compartir por WhatsApp» abre de una vez.
  useEffect(() => {
    if (!key || !from || !to) return;
    let live = true;
    api.admin
      .bookingLink({ cabinTypeId: type, unit, checkIn: from, checkOut: to })
      .then((r) => {
        if (!live) return;
        if (r.status === 401 || r.status === 403) return onAuthError();
        const err = (r.data as unknown as { error?: string } | null)?.error ?? "";
        setMade(r.status === 200 && r.data?.url ? { key, url: r.data.url } : { key, error: ERRORS[err] ?? "No se pudo crear el enlace. Inténtalo de nuevo." });
      })
      .catch(() => live && setMade({ key, error: "Para crear el enlace necesitas conexión a internet." }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const now = made?.key === key ? made : null;
  const url = now?.url;
  const message = url && from && to ? linkMessage(config.name, cabinLabel(type, unit), { cabinTypeId: type, unit, checkIn: from, checkOut: to }, url) : "";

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
    <Modal onClose={onClose} labelledBy="bl-title" initialFocus="#bl-dates" className="m-auto w-[calc(100%-32px)] max-w-[540px] rounded-[26px] p-0">
      <div className="flex flex-col gap-4 p-5 sm:p-6">
        <div className="flex items-start gap-3.5">
          <span aria-hidden="true" className="grid size-10 flex-none place-items-center rounded-full bg-canvas text-ink">
            <LinkIcon size={18} />
          </span>
          <div className="pt-1">
            <h2 id="bl-title" className="text-[18px] font-bold tracking-[-0.02em] text-ink">
              Enlace de reserva
            </h2>
            <p className="text-[13.5px] text-ink-muted">Elige la cabaña y las fechas. El huésped completa sus datos y paga desde el enlace.</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Cabaña" className="col-span-2">
            {(p) => (
              <Combobox
                id={p.id}
                value={`${type}:${unit}`}
                onChange={(v) => {
                  const i = v.lastIndexOf(":");
                  setD((x) => ({ ...x, type: v.slice(0, i), unit: Number(v.slice(i + 1)) }));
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
                onChange={(a, b) => setD((x) => ({ ...x, from: a, to: b }))}
              />
            )}
          </Field>
        </div>

        <div aria-live="polite">
          {problem || now?.error ? (
            <Callout tone={problem && !taken ? "info" : "error"}>
              {problem || now?.error}
              {now?.error && (
                <Button size="sm" variant="ghost" onClick={() => setRetry((n) => n + 1)} className="mt-1.5">
                  Reintentar
                </Button>
              )}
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
                  <Spinner size={14} /> Creando el enlace…
                </span>
              )}
            </div>
          )}
        </div>
        {!problem && from && to && (
          <p className="text-[12.5px] text-ink-muted">
            {`${cabinLabel(type, unit)}, ${plural(nights, "noche", "noches")} del ${fmtDate(from, true)} al ${fmtDate(to, true)}. `}
            <strong className="font-semibold text-ink">El enlace no aparta las fechas:</strong> quedan retenidas cuando el huésped envía sus datos.
          </p>
        )}
      </div>
      <div className="sticky bottom-0 z-10 flex flex-col-reverse gap-2 rounded-b-[26px] border-t border-line bg-[color-mix(in_srgb,var(--color-canvas)_70%,var(--color-paper))] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end sm:px-6">
        <Button onClick={onClose}>Cerrar</Button>
        {url ? (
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
    </Modal>
  );
}
