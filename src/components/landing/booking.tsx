"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/client/api";
import { touches, useAvailabilitySync } from "@/lib/client/availability-sync";
import { personRatesText } from "@/lib/booking";
import { type Cabin, type CabinTypeId } from "@/lib/config";
import { addDays, cop, fmtDate, monthStart, nightsBetween, plural, todayISO } from "@/lib/format";
import { WEB_HOLD_HOURS } from "@/lib/payments";
import type { Availability } from "@/lib/types";
import { RangeCalendar } from "@/components/booking/range-calendar";
import { SwitchTrack } from "@/components/ui/choice";
import { useSite } from "@/components/site/site-provider";
import { ArrowRightIcon, CalendarIcon, ChevronDownIcon, HomeIcon, MinusIcon, PlusIcon, UsersIcon } from "@/components/brand/icons";

type Popover = "dates" | "type" | "guests" | null;

type BookingState = {
  open: Popover;
  pick: "in" | "out";
  checkIn: string | null;
  checkOut: string | null;
  view: string | null;
  type: CabinTypeId;
  guests: number;
  pet: boolean;
  deco: boolean;
  notice: string;
  error: string;
};

type Ctx = {
  s: BookingState;
  cabins: Cabin[];
  cabinOf: (id: CabinTypeId) => Cabin;
  set: (p: Partial<BookingState>) => void;
  selectCabin: (k: CabinTypeId) => void;
};

const BookingCtx = createContext<Ctx | null>(null);
const useBooking = () => useContext(BookingCtx)!;

// Estado compartido entre el formulario de reserva y los botones "Reservar" de las cabañas.
// `cabins` llega del servidor con las tarifas vigentes.
export function BookingProvider({ cabins, children }: { cabins: Cabin[]; children: ReactNode }) {
  const [s, setS] = useState<BookingState>({
    open: null,
    pick: "in",
    checkIn: null,
    checkOut: null,
    view: null,
    type: cabins[0]?.id ?? "",
    guests: 2,
    pet: false,
    deco: false,
    notice: "",
    error: "",
  });
  const cabinOf = (id: CabinTypeId) => cabins.find((c) => c.id === id) ?? cabins[0];
  const set = (p: Partial<BookingState>) => setS((prev) => ({ ...prev, ...p }));
  const selectCabin = (k: CabinTypeId) => {
    const c = cabinOf(k);
    setS((prev) =>
      prev.guests > c.max
        ? { ...prev, type: k, guests: c.max, open: null, notice: `La ${c.full} admite máximo ${c.max} personas. Ajustamos a ${c.max} huéspedes.` }
        : { ...prev, type: k, open: null, notice: "" },
    );
  };
  return <BookingCtx.Provider value={{ s, cabins, cabinOf, set, selectCabin }}>{children}</BookingCtx.Provider>;
}

export function CabinReserveButton({ cabin }: { cabin: CabinTypeId }) {
  const { cabinOf, selectCabin } = useBooking();
  return (
    <button
      type="button"
      aria-label={`Reservar ${cabinOf(cabin).full}`}
      onClick={() => {
        selectCabin(cabin);
        const el = document.getElementById("reserva");
        if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 96, behavior: "smooth" });
      }}
      className="btn btn-cta min-h-12 rounded-sm px-6 font-bold"
    >
      Reservar
      <ArrowRightIcon />
    </button>
  );
}

// Campo de la barra de búsqueda: ícono, rótulo y valor.
function BarField({
  label,
  value,
  focused,
  filled,
  icon,
  popup,
  onClick,
}: {
  label: string;
  value: string;
  focused: boolean;
  filled: boolean;
  icon: ReactNode;
  popup: "dialog" | "listbox";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-haspopup={popup}
      aria-expanded={focused}
      onClick={onClick}
      className={`flex min-h-[68px] w-full min-w-0 items-center gap-3 rounded-sm px-3.5 py-2 text-left transition-colors duration-200 hover:bg-card-muted/60 ${focused ? "bg-card-muted" : ""}`}
    >
      <span aria-hidden="true" className="flex-none text-[color-mix(in_srgb,var(--color-accent)_62%,var(--color-on-light))]">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[.8rem] font-semibold text-on-light-muted">{label}</span>
        <span className={`truncate text-[1rem] ${filled ? "font-bold" : "font-medium text-on-light-muted"}`}>{value}</span>
      </span>
      <ChevronDownIcon className={`flex-none transition-transform duration-200 ${focused ? "rotate-180" : ""}`} />
    </button>
  );
}

// Opcionales de la estadía (mascota, decoración).
function Extra({ label, note, on, onToggle }: { label: string; note: string; on: boolean; onToggle: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={onToggle} className="flex min-h-11 items-center gap-2.5 text-left text-[.92rem]">
      <SwitchTrack on={on} />
      <span>
        <span className="font-bold">{label}</span> <span className="text-on-light-muted">({note})</span>
      </span>
    </button>
  );
}

// En pantallas angostas el desplegable ocupa todo el ancho de su fila; en la barra ancha, sale de su campo.
const popover = "absolute inset-x-0 top-[calc(100%+10px)] z-40 rounded-md bg-card text-on-light shadow-pop";

// Muestra el desplegable completo. Si no cabe en la pantalla, se ve desde su inicio. Al bajar, el encabezado se esconde;
// al subir vuelve, y por eso arriba se deja su alto libre.
const HEADER = 72;
const EDGE = 16;
function revealPanel(panel: HTMLElement) {
  const field = panel.parentElement!.getBoundingClientRect();
  const box = panel.getBoundingClientRect();
  const below = box.bottom - (window.innerHeight - EDGE);
  const above = Math.min(field.top, box.top) - (HEADER + EDGE);
  const by = below > 0 ? Math.min(below, box.top - EDGE) : above < 0 ? Math.max(above, below) : 0;
  if (Math.abs(by) < 1) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: window.scrollY + by, behavior: reduce ? "instant" : "smooth" });
}

export function BookingWidget() {
  const { s, cabins, cabinOf, set, selectCabin } = useBooking();
  const { c } = useSite();
  const ref = useRef<HTMLDivElement>(null);
  const [quote, setQuote] = useState<{ key: string; avail: Availability | null } | null>(null);
  // Contadores que fuerzan una nueva consulta cuando llega un aviso de disponibilidad en tiempo real.
  const [quoteRev, setQuoteRev] = useState(0);
  const [marksRev, setMarksRev] = useState(0);
  const [marks, setMarks] = useState<{ key: string; days: Record<string, boolean> } | null>(null);

  const cab = cabinOf(s.type);
  const nights = s.checkIn && s.checkOut ? nightsBetween(s.checkIn, s.checkOut) : 0;
  const quoteKey = s.checkIn && s.checkOut ? `${s.checkIn}|${s.checkOut}|${s.guests}` : null;

  useEffect(() => {
    if (!quoteKey || !s.checkIn || !s.checkOut) return;
    let live = true;
    api
      .availability({ checkIn: s.checkIn, checkOut: s.checkOut, adults: s.guests, children: 0 })
      .then((r) => live && setQuote({ key: quoteKey, avail: r.status === 200 ? r.data : null }))
      .catch(() => live && setQuote({ key: quoteKey, avail: null }));
    return () => {
      live = false;
    };
  }, [quoteKey, s.checkIn, s.checkOut, s.guests, quoteRev]);

  // Noches sin cupo de la cabaña elegida en el mes visible del calendario (al abrirlo, al cambiar de mes o de cabaña).
  const monthEnd = (v: string) => addDays(monthStart(addDays(v, 32)), -1);
  const marksKey = s.open === "dates" && s.view ? `${s.type}|${s.view}` : null;
  useEffect(() => {
    if (!marksKey || !s.view) return;
    let live = true;
    api
      .calendar({ cabinTypeId: s.type, from: s.view, to: monthEnd(s.view) })
      .then(
        (r) => live && setMarks({ key: marksKey, days: Object.fromEntries((r.status === 200 ? (r.data?.unavailableDates ?? []) : []).map((d) => [d, true])) }),
      )
      .catch(() => live && setMarks({ key: marksKey, days: {} }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marksKey, marksRev]);
  const unavailable = marks && marks.key === marksKey ? marks.days : null;

  // Tiempo real: solo mientras el visitante elige fechas o ya las eligió (así no se abre una conexión por cada visita).
  useAvailabilitySync(
    (changes) => {
      if (marksKey && s.view && touches(changes, s.view, monthEnd(s.view), s.type)) setMarksRev((n) => n + 1);
      if (s.checkIn && s.checkOut && touches(changes, s.checkIn, addDays(s.checkOut, -1))) setQuoteRev((n) => n + 1);
    },
    s.open === "dates" || !!(s.checkIn && s.checkOut),
  );

  useEffect(() => {
    if (!s.open) return;
    // Un toque o clic en cualquier parte fuera del desplegable abierto y de su campo lo cierra (también dentro de la
    // tarjeta). Llegada y Salida comparten el calendario: tocar la otra fecha no lo cierra, cambia de fecha.
    const onDoc = (e: PointerEvent) => {
      const root = (e.target as Element | null)?.closest?.("[data-popover-root]");
      if (root?.getAttribute("data-popover-root") !== s.open) set({ open: null });
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && set({ open: null });
    document.addEventListener("pointerdown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.open]);

  // Al abrir un desplegable, la página se mueve lo justo para que se vea completo; también si después crece (un mes con
  // más semanas, un aviso).
  useEffect(() => {
    const panel = s.open && ref.current?.querySelector<HTMLElement>("[data-popover-root] > :is([role=dialog], [role=listbox])");
    if (!panel) return;
    const ro = new ResizeObserver(() => revealPanel(panel));
    ro.observe(panel); // avisa también al empezar a observar
    return () => ro.disconnect();
  }, [s.open]);

  if (!cab) return null; // sin cabañas activas no hay nada que cotizar

  const today = todayISO();
  const openDates = (pick: "in" | "out") => set({ open: "dates", pick, view: s.checkIn ? monthStart(s.checkIn) : (s.view ?? monthStart(today)) });
  // No se puede elegir un rango con noches sin cupo para la cabaña elegida (el servidor lo vuelve a validar al reservar).
  const pickDate = (iso: string) => {
    if (s.pick === "in" || !s.checkIn || iso <= s.checkIn) {
      if (unavailable?.[iso]) return;
      set({ checkIn: iso, checkOut: null, pick: "out", error: "" });
      return;
    }
    for (let x = s.checkIn; x < iso; x = addDays(x, 1))
      if (unavailable?.[x]) {
        set({ error: `La noche del ${fmtDate(x)} no tiene cupo en la ${cab.full}. Elige otra fecha de salida o cambia de cabaña.` });
        return;
      }
    set({ checkOut: iso, open: null, error: "" });
  };

  // Mientras la cotización no corresponda a las fechas actuales, está en curso.
  const live = quote && quote.key === quoteKey ? quote : null;
  const qOpt = nights && live?.avail ? live.avail.options.find((o) => o.cabinTypeId === s.type) : undefined;
  const qq = qOpt?.available ? qOpt.quote : null;
  const nightsTxt = nights ? plural(nights, "noche", "noches") : "";
  const guestsTxt = `${s.guests} huésped${s.guests > 1 ? "es" : ""}`;

  const summary = !nights
    ? `Apartamos tu cabaña ${WEB_HOLD_HOURS} horas; la confirmas con un abono del ${c.depositPct} % (no reembolsable).`
    : !live
      ? "Consultando disponibilidad…"
      : qq
        ? `por ${nightsTxt}${qq.extraGuests ? ` · incluye ${plural(qq.extraGuests, "persona adicional", "personas adicionales")}` : ""}`
        : qOpt
          ? `La ${cab.full} no tiene cupo en estas fechas. Mira las demás o cambia las fechas.`
          : "No pudimos calcular el total en este momento.";

  const rq = new URLSearchParams();
  if (s.checkIn) rq.set("checkIn", s.checkIn);
  if (s.checkOut) rq.set("checkOut", s.checkOut);
  rq.set("adults", String(s.guests));
  rq.set("children", "0");
  rq.set("type", s.type);
  if (s.pet) rq.set("pet", "1");
  if (s.deco) rq.set("deco", "1");

  // Sin fechas no se puede seguir: se abre el calendario y se explica por qué.
  const needDates = (e: { preventDefault: () => void }) => {
    if (s.checkIn && s.checkOut) return;
    e.preventDefault();
    openDates(s.checkIn ? "out" : "in");
    set({ error: "Elige las fechas de llegada y salida para continuar." });
  };

  const datesFocused = s.open === "dates";

  const ready = !!(s.checkIn && s.checkOut);
  const field = "min-w-0 lg:relative lg:flex-1";

  return (
    // Barra sobre el borde de la foto. #reserva: a donde llegan «Reservar» y los botones de las cabañas.
    <section id="reserva" aria-labelledby="reserva-title" className="relative z-20 -mt-[88px] scroll-mt-24 gutter-1180">
      <div ref={ref} className="rounded-md bg-card p-2.5 text-on-light shadow-card">
        <h2 id="reserva-title" className="sr-only">
          Reserva tu cabaña
        </h2>
        <div className="flex flex-col gap-1 lg:flex-row lg:items-center lg:gap-0 lg:divide-x lg:divide-on-light/12">
          {/* Dos filas de dos campos en el celular; en pantallas anchas, todos en una sola. */}
          <div className="relative grid grid-cols-2 gap-1 max-[430px]:grid-cols-1 lg:contents">
            <div data-popover-root="dates" className={field}>
              <BarField
                label="Llegada"
                value={s.checkIn ? fmtDate(s.checkIn) : "Elegir fecha"}
                focused={datesFocused && s.pick === "in"}
                filled={!!s.checkIn}
                popup="dialog"
                icon={<CalendarIcon />}
                onClick={() => (datesFocused && s.pick === "in" ? set({ open: null }) : openDates("in"))}
              />
              {datesFocused && s.view && (
                <div role="dialog" aria-label="Elegir fechas" className={`${popover} flex flex-col gap-2.5 p-4 lg:right-auto lg:w-[372px]`}>
                  <RangeCalendar
                    view={s.view}
                    today={today}
                    checkIn={s.checkIn}
                    checkOut={s.checkOut}
                    pick={s.pick}
                    unavailable={unavailable ?? {}}
                    loading={!unavailable}
                    hint={s.pick === "in" ? "Elige el día de llegada" : "Ahora elige el día de salida"}
                    onPick={pickDate}
                    onMonth={(view) => set({ view })}
                  />
                  <p className="flex items-center gap-1.5 text-[.78rem] font-semibold">
                    <span aria-hidden="true" className="font-extrabold line-through opacity-50">
                      12
                    </span>
                    {`Sin cupo en la ${cab.full}`}
                  </p>
                  {s.error && (
                    <p role="alert" className="text-[.86rem] font-bold text-error">
                      {s.error}
                    </p>
                  )}
                  <div className="dotted-top flex flex-wrap items-center justify-between gap-2 pt-2.5">
                    <span className="text-[.82rem] font-semibold">
                      {nights && s.checkIn && s.checkOut
                        ? `${nightsTxt} · ${fmtDate(s.checkIn)} → ${fmtDate(s.checkOut)}`
                        : s.checkIn
                          ? `Llegada: ${fmtDate(s.checkIn)}`
                          : `Check-in ${c.checkIn}`}
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => set({ checkIn: null, checkOut: null, pick: "in" })}
                        className="min-h-11 rounded-full px-4 font-bold underline"
                      >
                        Limpiar
                      </button>
                      <button type="button" onClick={() => set({ open: null })} className="btn btn-cta min-h-11 px-5 font-bold">
                        Listo
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
            <div data-popover-root="dates" className={field}>
              <BarField
                label="Salida"
                value={s.checkOut ? fmtDate(s.checkOut) : "Elegir fecha"}
                focused={datesFocused && s.pick === "out"}
                filled={!!s.checkOut}
                popup="dialog"
                icon={<CalendarIcon variant="check" />}
                onClick={() => (datesFocused && s.pick === "out" ? set({ open: null }) : openDates(s.checkIn ? "out" : "in"))}
              />
            </div>
          </div>
          <div className="relative grid grid-cols-2 gap-1 max-[430px]:grid-cols-1 lg:contents">
            <div data-popover-root="type" className={field}>
              <BarField
                label="Cabaña"
                value={cab.name}
                focused={s.open === "type"}
                filled
                popup="listbox"
                icon={<HomeIcon />}
                onClick={() => set({ open: s.open === "type" ? null : "type" })}
              />
              {s.open === "type" && (
                <div role="listbox" aria-label="Tipo de cabaña" className={`${popover} flex flex-col gap-1.5 p-2.5 lg:right-auto lg:min-w-[320px]`}>
                  {cabins.map((c) => {
                    const sel = s.type === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        role="option"
                        aria-selected={sel}
                        onClick={() => selectCabin(c.id)}
                        className={`flex min-h-[60px] items-center justify-between gap-3 rounded-sm border-2 px-4 py-2.5 text-left text-on-light hover:bg-card-muted ${sel ? "border-on-light bg-card-muted" : "border-transparent"}`}
                      >
                        <span className="flex flex-col">
                          <strong className="text-[.95rem]">{c.full}</strong>
                          <span className="text-[.8rem]">{`${cop(c.couple)} la noche para ${c.tiers ? (c.fromGuests ?? 2) : 2} · máx. ${c.max} personas`}</span>
                        </span>
                        <span aria-hidden="true" className={`font-extrabold ${sel ? "" : "opacity-0"}`}>
                          ✓
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div data-popover-root="guests" className={field}>
              <BarField
                label="Huéspedes"
                value={guestsTxt}
                focused={s.open === "guests"}
                filled
                popup="dialog"
                icon={<UsersIcon />}
                onClick={() => set({ open: s.open === "guests" ? null : "guests" })}
              />
              {s.open === "guests" && (
                <div role="dialog" aria-label="Número de huéspedes" className={`${popover} flex flex-col gap-3 p-4 lg:left-auto lg:w-[320px]`}>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex flex-col">
                      <strong className="text-[.95rem]">Huéspedes</strong>
                      <span className="text-[.8rem]">{`Máximo ${cab.max} en ${cab.full}`}</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        aria-label="Quitar un huésped"
                        disabled={s.guests <= 1}
                        onClick={() => set({ guests: Math.max(1, s.guests - 1), notice: "" })}
                        className="btn-icon size-11 border-2 border-on-light disabled:opacity-35"
                      >
                        <MinusIcon />
                      </button>
                      <span aria-live="polite" className="min-w-5 text-center text-[1.1rem] font-extrabold">
                        {s.guests}
                      </span>
                      <button
                        type="button"
                        aria-label="Añadir un huésped"
                        disabled={s.guests >= cab.max}
                        onClick={() => set({ guests: Math.min(cab.max, s.guests + 1), notice: "" })}
                        className="btn-icon size-11 border-2 border-on-light disabled:opacity-35"
                      >
                        <PlusIcon />
                      </button>
                    </div>
                  </div>
                  <p className="rounded-sm bg-card-muted px-3 py-2.5 text-[.8rem]">
                    {cab.tiers
                      ? `Precio por noche: ${personRatesText(cab.tiers)}.`
                      : `La tarifa incluye 2 personas. Desde la 3.ª persona se suman ${cop(cab.extra)} por persona, por noche.`}
                  </p>
                  <button type="button" onClick={() => set({ open: null })} className="btn btn-cta min-h-12 font-bold">
                    Listo
                  </button>
                </div>
              )}
            </div>
          </div>
          {/* Con cupo, directo a «Tus datos»; sin cupo, a comparar las demás cabañas en esas fechas. Sin fechas, abre el calendario. */}
          <div className="flex-none lg:pl-2.5">
            <Link
              href={`/reservar?${rq}${qq ? "&paso=datos" : ready ? "&paso=cabana" : ""}`}
              onClick={needDates}
              className="btn btn-cta min-h-[60px] w-full rounded-sm px-7 text-[1rem] font-bold whitespace-nowrap"
            >
              {qq ? "Continuar" : ready && live ? "Ver otras cabañas" : "Ver disponibilidad"}
              <ArrowRightIcon />
            </Link>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-8 gap-y-2 border-t border-on-light/12 px-3.5 pt-2.5 pb-1">
          <div className="flex flex-wrap gap-x-7">
            <Extra label="Mascota" note="razas pequeñas" on={s.pet} onToggle={() => set({ pet: !s.pet, open: null })} />
            <Extra label="Decoración" note="valor adicional" on={s.deco} onToggle={() => set({ deco: !s.deco, open: null })} />
          </div>
          <p aria-live="polite" className="text-[.9rem] text-on-light-muted">
            {qq && <strong className="mr-2 text-[1.15rem] text-on-light tabular-nums">{cop(qq.total)}</strong>}
            {summary}
            {qq && (
              <>
                {" "}
                <Link href={`/reservar?${rq}&paso=cabana`} className="font-bold text-on-light underline underline-offset-4">
                  Comparar cabañas
                </Link>
              </>
            )}
          </p>
        </div>
        {s.notice && (
          <p role="status" className="mx-1 mt-2 rounded-sm bg-card-muted px-4 py-3 text-[.9rem] font-bold">
            {s.notice}
          </p>
        )}
        {s.error && s.open !== "dates" && (
          <p role="alert" className="px-3.5 pt-2 pb-1 font-bold text-error">
            {s.error}
          </p>
        )}
      </div>
    </section>
  );
}
