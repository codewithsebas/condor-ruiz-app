"use client";

import { type ReactNode } from "react";
import { LINK_HOLD_HOURS } from "@/lib/booking-link";
import { fmtLeft, useServerNow } from "@/lib/client/server-now";
import { dateOf, fmtClock, fmtDate, period } from "@/lib/format";
import { PhotoSlot } from "@/components/site/photo-slot";
import { ClockIcon, MinusIcon, PlusIcon } from "@/components/ui/icons";

export function Field({
  id,
  label,
  error,
  errId,
  wide,
  children,
}: {
  id: string;
  label: ReactNode;
  error?: string;
  errId: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`flex flex-col gap-1.5 ${wide ? "col-span-full" : ""}`}>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      {children}
      <p id={errId} aria-live="polite" className="field-error">
        {error}
      </p>
    </div>
  );
}

export function Counter({
  label,
  sub,
  count,
  decDisabled,
  incDisabled,
  onDec,
  onInc,
}: {
  label: string;
  sub: string;
  count: number;
  decDisabled: boolean;
  incDisabled: boolean;
  onDec: () => void;
  onInc: () => void;
}) {
  return (
    <div className="clear-both flex items-center justify-between gap-3 border-b border-on-light/12 py-3">
      <div className="flex flex-col">
        <strong className="text-[.95rem]">{label}</strong>
        <span className="text-[.86rem] text-on-light-muted">{sub}</span>
      </div>
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          aria-label={`Quitar ${label.toLowerCase()}`}
          disabled={decDisabled}
          onClick={onDec}
          className="btn-icon size-11 border border-on-light/45 hover:bg-card-muted disabled:opacity-35"
        >
          <MinusIcon />
        </button>
        <span aria-live="polite" className="min-w-[22px] text-center text-[1.1rem] font-extrabold">
          {count}
        </span>
        <button
          type="button"
          aria-label={`Añadir ${label.toLowerCase()}`}
          disabled={incDisabled}
          onClick={onInc}
          className="btn-icon size-11 border border-on-light/45 hover:bg-card-muted disabled:opacity-35"
        >
          <PlusIcon />
        </button>
      </div>
    </div>
  );
}

// Lo que el equipo ya eligió por el huésped (enlace de reserva): cabaña y fechas, sin nada que cambiar.
export function InviteCard({
  name,
  photo,
  checkIn,
  checkOut,
  nights,
  deadline,
}: {
  name: string;
  photo?: string;
  checkIn: string;
  checkOut: string;
  nights: string;
  deadline?: ReactNode;
}) {
  return (
    <section aria-label="Tu cabaña y tus fechas" className="flex flex-col overflow-hidden rounded-lg bg-card text-on-light sm:flex-row">
      <div className="relative aspect-5/2 flex-none overflow-hidden bg-card-muted sm:aspect-auto sm:w-[200px]">
        <PhotoSlot src={photo} alt={name} placeholder={name} sizes="(min-width: 640px) 200px, 100vw" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3.5 p-5">
        <h2 className="font-title text-[1.6rem] leading-tight break-words">{name}</h2>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          {[
            { k: "Llegada", v: fmtDate(checkIn, true) },
            { k: "Salida", v: fmtDate(checkOut, true) },
            { k: "Estadía", v: nights },
          ].map((x) => (
            <div key={x.k}>
              <dt className="text-[.84rem] text-on-light-muted">{x.k}</dt>
              <dd className="font-bold">{x.v}</dd>
            </div>
          ))}
        </dl>
        {deadline}
      </div>
    </section>
  );
}

// Cuánto le queda al enlace. Sin `until` (o al llegar a cero) ya venció: sirve mientras nadie más tome la cabaña.
export function LinkDeadline({ until, serverNow }: { until?: string; serverNow?: string }) {
  const now = useServerNow(serverNow, !!until);
  const left = until ? Date.parse(until) - now : 0;
  return (
    <div className="flex items-start gap-3 rounded-sm bg-[color-mix(in_srgb,var(--color-highlight)_32%,var(--color-card))] px-3.5 py-3">
      <ClockIcon size={20} className="mt-0.5 flex-none" />
      <div className="min-w-0">
        {until && left > 0 ? (
          <>
            <p className="text-[1.05rem] font-bold">
              Este enlace vence en <span className="whitespace-nowrap tabular-nums">{fmtLeft(left)}</span>
            </p>
            <p className="text-[.9rem]">
              {`Dura ${LINK_HOLD_HOURS} horas: la cabaña es tuya hasta el ${period(`${fmtDate(dateOf(until)).toLowerCase()}, ${fmtClock(until)}`)} Envía tus datos antes o las fechas quedan libres para otros huéspedes.`}
            </p>
          </>
        ) : (
          <>
            <p className="text-[1.05rem] font-bold">Este enlace ya venció</p>
            <p className="text-[.9rem]">La cabaña sigue libre por ahora. Envía tus datos cuanto antes: otra persona puede reservarla.</p>
          </>
        )}
      </div>
    </div>
  );
}
