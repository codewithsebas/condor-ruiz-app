"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon, HomeIcon, PlusIcon } from "@/components/ui/icons";
import { BLOCKING_STATUSES, channelStayIdOf, isBookingStay, isChannelBlock } from "@/lib/booking";
import { isLinkHold } from "@/lib/booking-link";
import { MONTHS, MS, addDays, fmtDate, fmtFullDate, isISO, monthStart, parseISO, plural } from "@/lib/format";
import { Combobox } from "@/components/ui/combobox";
import { useAdmin, useParam } from "@/components/admin/context";
import { type BlockDraft, BlockEditor } from "@/components/admin/block-editor";
import { BookingLinkDialog, type LinkDraft, holdDraft } from "@/components/admin/booking-link";
import { BookingStayDialog } from "@/components/admin/booking-stay";
import { NewReservationDialog, type NewReservationDraft } from "@/components/admin/new-reservation";
import { ReservationModal } from "@/components/admin/reservation-detail";
import { PREF, usePref, writePref } from "@/components/admin/prefs";
import { paths } from "@/components/admin/routes";
import { ReloadButton } from "@/components/admin/sync";
import { Button, EmptyState, IconButton, ModalPresence, Segmented, buttonClass, enter } from "@/components/admin/ui";
import { CalendarGridSkeleton } from "@/components/admin/skeletons";
import {
  CALENDAR_VIEWS,
  type CalView,
  MONTH_TIMELINE_MIN,
  autoView,
  blocks,
  lastOfMonth,
  fridayOf,
  mondayOf,
  monthOptions,
  occupies,
  units,
  useCalBlocks,
  useWidth,
} from "@/components/admin/calendar/shared";
import { Timeline } from "@/components/admin/calendar/timeline";
import { MonthGrid } from "@/components/admin/calendar/month-grid";
import { DayAgenda } from "@/components/admin/calendar/day-agenda";

export function CalendarView() {
  const { data, today } = useAdmin();
  const calBlocks = useCalBlocks();
  const [wrap, width] = useWidth();
  const pref = usePref(PREF.calendarView, "auto");
  const [viewParam, setViewParam] = useParam<CalView | "">("vista", "");
  const [dateParam, setDateParam] = useParam("fecha", "");
  const [filter, setFilter] = useParam("cabana", "");
  // Reserva abierta en el modal (?reserva=CODIGO): se conserva al recargar y se puede compartir.
  const [openCode, setOpenCode] = useParam("reserva", "");
  const [draft, setDraft] = useState<NewReservationDraft | null>(null);
  const [linkDraft, setLinkDraft] = useState<LinkDraft | null>(null);
  // Bloqueo que se crea o se edita sin salir del calendario; si otra persona lo elimina entretanto, el modal se cierra.
  const [blockDraft, setBlockDraft] = useState<BlockDraft | null>(null);
  const blockOpen = blockDraft && (!blockDraft.id || data.blocks.some((b) => b.id === blockDraft.id)) ? blockDraft : null;
  // Lo que apartó un enlace de reserva se abre con su enlace, no como un bloqueo.
  const openBlock = (d: BlockDraft) => {
    const b = d.id ? data.blocks.find((x) => x.id === d.id) : undefined;
    if (b && isLinkHold(b)) setLinkDraft(holdDraft(b));
    else setBlockDraft(d);
  };
  const [stayId, setStayId] = useState<string | null>(null);
  const stay = (data.channelStays ?? []).find((s) => s.id === stayId);
  const rows = useMemo(() => units(data.cabinTypes, filter), [data.cabinTypes, filter]);

  const valid = (v: string): v is CalView => CALENDAR_VIEWS.some((x) => x.value === v);
  // La agenda de un día no se elige en el desplegable: se abre desde un día (cuadrícula del mes, día libre, dashboard).
  const view: CalView = viewParam === "dia" || valid(viewParam) ? viewParam : valid(pref) ? pref : autoView(width);
  // Elegir una vista la deja guardada en este navegador: el calendario vuelve a abrir en ella. En la URL solo quedan la
  // agenda de un día y los enlaces que ya traían una vista.
  const chooseView = (v: CalView) => {
    if (v === "dia") return;
    writePref(PREF.calendarView, v);
    setViewParam("");
  };
  const anchor = isISO(dateParam) ? dateParam : today;
  const setAnchor = (d: string) => setDateParam(d === today ? "" : d);
  const narrow = width < 560;
  const monthGrid = view === "mes" && width < MONTH_TIMELINE_MIN;
  const splitMonth = view === "mes" && !monthGrid && !!width;

  const from = view === "mes" ? monthStart(anchor) : view === "semana" ? mondayOf(anchor) : view === "finde" ? fridayOf(anchor) : anchor;
  const to = view === "mes" ? lastOfMonth(from) : addDays(from, { dia: 0, finde: 2, semana: 6 }[view]);
  const days = useMemo(() => {
    const out: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
    return out;
  }, [from, to]);
  // Quincena visible en el mes partido: la última que se abrió en esta fecha (guardada en este navegador) o, si no, la de la
  // fecha. Al cambiar de fecha o de mes, o al día siguiente, vuelve a la que toca, para que hoy siempre quede a la vista.
  const savedHalf = usePref(PREF.calendarHalf, "");
  const half = view !== "mes" ? 0 : savedHalf === `${anchor}:0` ? 0 : savedHalf === `${anchor}:1` ? 1 : halfOf(anchor);
  const setHalf = (k: number) => writePref(PREF.calendarHalf, `${anchor}:${k}`);
  // Ir a una fecha con su quincena a la vista, aunque antes se hubiera abierto la otra en esa misma fecha.
  const goTo = (d: string) => {
    writePref(PREF.calendarHalf, `${d}:${halfOf(d)}`);
    setAnchor(d);
  };

  const stepDays = { dia: 1, finde: 7, semana: 7, mes: 0 }[view];
  const step = (dir: number) => goTo(view === "mes" ? monthStart(addDays(monthStart(anchor), dir > 0 ? 32 : -1)) : addDays(anchor, dir * stepDays));
  // De quincena en quincena, también entre meses: del 16 al 31 sigue el 1 al 15 del mes siguiente, y al revés.
  const stepHalf = (dir: number) => {
    if (half + dir === 0 || half + dir === 1) setHalf(half + dir);
    else goTo(dir > 0 ? addDays(to, 1) : addDays(monthStart(addDays(from, -1)), 15));
  };
  const prevHalf = half ? days.slice(0, 15) : [addDays(monthStart(addDays(from, -1)), 15), addDays(from, -1)];
  const nextHalf = half ? [addDays(to, 1), addDays(to, 15)] : days.slice(15);
  const [prevLabel, nextLabel] = splitMonth
    ? [`Quincena anterior · ${spanLabel(prevHalf)}`, `Quincena siguiente · ${spanLabel(nextHalf)}`]
    : {
        dia: ["Día anterior", "Día siguiente"],
        finde: ["Fin de semana anterior", "Fin de semana siguiente"],
        semana: ["Semana anterior", "Semana siguiente"],
        mes: ["Mes anterior", "Mes siguiente"],
      }[view];
  const range = (a: string, b: string) => {
    const x = parseISO(a);
    const y = parseISO(b);
    return `${x.getUTCDate()} ${MS[x.getUTCMonth()]} – ${y.getUTCDate()} ${MS[y.getUTCMonth()]} ${y.getUTCFullYear()}`;
  };
  // El título es la fecha de hoy («23 de Diciembre 2026») mientras hoy esté en el periodo; si no, el periodo que se mira.
  const showsToday = today >= from && today <= to;
  const [year, month, dayNum] = today.split("-").map(Number);
  const title = showsToday
    ? `${dayNum} de ${MONTHS[month - 1][0].toUpperCase()}${MONTHS[month - 1].slice(1)} ${year}`
    : view === "mes"
      ? `${MONTHS[parseISO(from).getUTCMonth()]} ${parseISO(from).getUTCFullYear()}`
      : view === "dia"
        ? narrow
          ? fmtDate(anchor, true)
          : fmtFullDate(anchor)
        : range(from, to);

  // Resumen del periodo visible.
  const inView = data.reservations.filter((r) => rows.some((u) => occupies(r, u)) && r.checkIn <= to && r.checkOut > from);
  // Las noches de Booking sin los datos del huésped también son estadías: cuentan como ocupadas, con su llegada y su salida.
  // Los cierres largos del extranet siguen como bloqueo (isBookingStay).
  const stays = [
    ...data.reservations.filter((r) => rows.some((u) => occupies(r, u))),
    ...(data.channelStays ?? []).filter((s) => isBookingStay(s) && rows.some((u) => s.cabinTypeId === u.cabin.id && s.unit === u.unit)),
  ];
  const arrivals = stays.filter((s) => s.checkIn >= from && s.checkIn <= to).length;
  const departures = stays.filter((s) => s.checkOut >= from && s.checkOut <= to).length;
  const bookingIds = new Set((data.channelStays ?? []).filter(isBookingStay).map((s) => s.id));
  const unpaid = inView.filter((r) => r.status === "pending_deposit").length;
  let busyNights = 0;
  let blockedNights = 0;
  for (const d of days)
    for (const u of rows) {
      const b = calBlocks.find((x) => blocks(x, u) && x.from <= d && d <= x.to);
      if (data.reservations.some((r) => occupies(r, u) && BLOCKING_STATUSES.concat(["completed"]).includes(r.status) && r.checkIn <= d && d < r.checkOut))
        busyNights++;
      else if (b && isChannelBlock(b) && bookingIds.has(channelStayIdOf(b))) busyNights++;
      else if (b) blockedNights++;
    }
  const capacity = rows.length * days.length - blockedNights;
  const occupancy = capacity ? Math.round((busyNights / capacity) * 100) : 0;
  const freeNights = Math.max(0, capacity - busyNights);

  const cabinOptions = [
    { value: "", label: "Todas las cabañas" },
    ...data.cabinTypes.filter((c) => c.units > 0).map((c) => ({ value: c.id, label: c.nombre, description: plural(c.units, "unidad", "unidades") })),
  ];
  const months = useMemo(() => monthOptions(today, anchor), [today, anchor]);
  // En el celular el mes es una cuadrícula, sin quincenas: deslizar lleva al mes anterior o al siguiente.
  const gridTouch = useRef<{ x: number; y: number } | null>(null);
  const showDay = (d: string) => {
    setAnchor(d);
    setViewParam("dia");
  };

  // «Hoy» y, a su lado, el periodo visible con sus flechas: la quincena en el mes partido; si no, el día, el fin de semana,
  // la semana o el mes. Va en la fila del resumen; el periodo mide lo mismo que «Nueva reserva» y el filtro de cabañas (200 px).
  const move = splitMonth ? stepHalf : step;
  const periodNav = (
    <div className="flex items-center gap-2 max-sm:w-full">
      <Button variant="primary" onClick={() => goTo(today)} aria-current={showsToday ? "date" : undefined}>
        Hoy
      </Button>
      <div
        role="group"
        aria-label={splitMonth ? "Quincena" : "Periodo"}
        className="box-border flex h-9 min-w-0 items-center justify-between gap-0.5 rounded-full border border-line-strong bg-paper px-0.5 max-sm:flex-1 sm:w-[200px]"
      >
        <IconButton label={prevLabel} size="sm" onClick={() => move(-1)}>
          <ChevronLeftIcon size={16} />
        </IconButton>
        <span aria-live="polite" className="min-w-[96px] px-1 text-center text-[13px] font-semibold whitespace-nowrap text-ink tabular-nums">
          {splitMonth ? spanLabel(halvesOf(days)[half]) : view === "mes" ? `${MS[parseISO(from).getUTCMonth()]} ${from.slice(0, 4)}` : spanLabel(days)}
        </span>
        <IconButton label={nextLabel} size="sm" onClick={() => move(1)}>
          <ChevronRightIcon size={16} />
        </IconButton>
      </div>
    </div>
  );

  return (
    <div ref={wrap} className="flex flex-col gap-3">
      {/* Encabezado como en el resto del panel: qué es la página arriba y el periodo como título; «Nueva reserva» a la derecha. */}
      <header {...enter(0)} className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <p aria-live="polite" className="truncate font-title text-[clamp(1.7rem,2.7vw,2.3rem)] leading-tight text-ink first-letter:uppercase">
            {title}
          </p>
        </div>
        {/* «Nueva reserva»: mismo ancho y mismo borde derecho que el filtro de cabañas y la quincena, que van debajo. */}
        <div className="flex items-center gap-2 sm:mr-1.5">
          <ReloadButton place="page" />
          <Button variant="primary" icon={<PlusIcon size={15} />} onClick={() => setDraft({ cabinTypeId: filter || undefined })} className="sm:w-[200px]">
            Nueva reserva
          </Button>
        </div>
      </header>

      {/* Barra de controles en una sola píldora: el mes, la vista y las cabañas. */}
      <div
        {...enter(0.6)}
        data-tour="calendar-bar"
        className="flex flex-wrap items-center gap-2 rounded-[28px] bg-paper p-1.5 ring-1 ring-line ring-inset sm:rounded-full"
      >
        <div className="min-w-0 flex-1 sm:w-[184px] sm:flex-none">
          <label htmlFor="cal-mes" className="sr-only">
            Mes del calendario
          </label>
          {/* Lleva al mes elegido sin cambiar la vista; el mes actual vuelve a hoy. */}
          <Combobox
            id="cal-mes"
            value={monthStart(anchor)}
            onChange={(m) => goTo(m === monthStart(today) ? today : m)}
            options={months}
            searchable={false}
            selectedFirst
            icon={<CalendarIcon size={14} className="text-ink-muted" />}
          />
        </div>
        {/* En el celular, las vistas van en su propia fila, debajo de los dos filtros. */}
        <div className="min-w-0 max-sm:order-1 max-sm:w-full">
          <Segmented
            label="Vista del calendario"
            value={view}
            onChange={chooseView}
            options={(view === "dia" ? [{ value: "dia" as CalView, label: "Día" }, ...CALENDAR_VIEWS] : CALENDAR_VIEWS).map((v) => ({
              value: v.value,
              label: v.label,
            }))}
          />
        </div>
        <div className="min-w-0 flex-1 sm:ml-auto sm:w-[200px] sm:flex-none">
          <Combobox value={filter} onChange={setFilter} options={cabinOptions} icon={<HomeIcon size={14} className="text-ink-muted" />} />
        </div>
      </div>

      {!rows.length ? (
        <div className="rounded-[22px] bg-paper p-4 ring-1 ring-line ring-inset">
          <EmptyState
            icon={<HomeIcon size={18} />}
            title="No hay cabañas para mostrar"
            text="Crea una cabaña (o asígnale unidades) para ver su ocupación aquí."
            action={
              <Link href={paths.cabanas} className={buttonClass()}>
                Ir a Cabañas
              </Link>
            }
          />
        </div>
      ) : (
        <>
          {/* Resumen del periodo visible en una línea, sin caja: lo que está en cero y no pide nada (sin abono, bloqueadas) no
              se muestra. A la derecha, «Hoy» y el periodo. */}
          <div {...enter(1)} className="flex min-h-9 flex-wrap items-center justify-between gap-x-6 gap-y-2 px-1.5">
            <ul aria-label="Resumen del periodo" className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1">
              <Stat value={`${occupancy} %`} label="ocupación" />
              <Stat value={freeNights} label={freeNights === 1 ? "noche libre" : "noches libres"} />
              <Stat value={arrivals} label={arrivals === 1 ? "llegada" : "llegadas"} />
              <Stat value={departures} label={departures === 1 ? "salida" : "salidas"} />
              {blockedNights > 0 && <Stat value={blockedNights} label={blockedNights === 1 ? "bloqueada" : "bloqueadas"} />}
              {unpaid > 0 && <Stat value={unpaid} label="sin abono" warning />}
            </ul>
            {periodNav}
          </div>
          <div key={`${view}-${from}-${filter}-${monthGrid}`} className="motion-safe:animate-fade-in">
            {!width ? (
              <CalendarGridSkeleton />
            ) : view === "dia" ? (
              <DayAgenda day={anchor} rows={rows} onNew={setDraft} onLink={setLinkDraft} onBlock={openBlock} onStay={setStayId} onOpen={setOpenCode} />
            ) : monthGrid ? (
              <div
                className="touch-pan-y"
                onTouchStart={(e) => (gridTouch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
                onTouchEnd={(e) => {
                  const t = gridTouch.current;
                  gridTouch.current = null;
                  if (!t) return;
                  const dx = e.changedTouches[0].clientX - t.x;
                  if (Math.abs(dx) > SWIPE_MIN && Math.abs(dx) > Math.abs(e.changedTouches[0].clientY - t.y)) step(dx < 0 ? 1 : -1);
                }}
              >
                <MonthGrid month={from} rows={rows} today={today} onPick={showDay} />
              </div>
            ) : view === "mes" ? (
              <MonthHalves
                days={days}
                active={half}
                onStep={stepHalf}
                render={(part) => (
                  <Timeline
                    days={part}
                    rows={rows}
                    today={today}
                    width={width}
                    onDay={showDay}
                    onNew={setDraft}
                    onLink={setLinkDraft}
                    onBlock={openBlock}
                    onStay={setStayId}
                    onOpen={setOpenCode}
                  />
                )}
              />
            ) : (
              <Timeline
                days={days}
                rows={rows}
                today={today}
                width={width}
                onDay={showDay}
                onNew={setDraft}
                onLink={setLinkDraft}
                onBlock={openBlock}
                onStay={setStayId}
                onOpen={setOpenCode}
              />
            )}
          </div>
        </>
      )}
      <ModalPresence>{draft && <NewReservationDialog draft={draft} onClose={() => setDraft(null)} />}</ModalPresence>
      <ModalPresence>{linkDraft && <BookingLinkDialog initial={linkDraft} onClose={() => setLinkDraft(null)} />}</ModalPresence>
      <ModalPresence>{blockOpen && <BlockEditor key={blockOpen.id ?? "nuevo"} initial={blockOpen} onClose={() => setBlockDraft(null)} />}</ModalPresence>
      <ModalPresence>{stay && <BookingStayDialog stay={stay} onClose={() => setStayId(null)} />}</ModalPresence>
      <ModalPresence>{openCode && <ReservationModal key={openCode} code={openCode} onClose={() => setOpenCode("")} />}</ModalPresence>
    </div>
  );
}

// Una cifra del resumen: el valor y su rótulo en la misma línea. `warning`: pide atención.
function Stat({ label, value, warning = false }: { label: string; value: ReactNode; warning?: boolean }) {
  return (
    <li
      className={`flex items-baseline gap-1.5 text-[13px] whitespace-nowrap ${warning ? "rounded-full bg-(--bar-pending) px-2.5 py-0.5 text-ink" : "text-ink-muted"}`}
    >
      <strong className={`text-[15px] font-semibold tabular-nums ${warning ? "" : "text-ink"}`}>{value}</strong>
      {label}
    </li>
  );
}

/* ───────────── Línea de tiempo (fin de semana, semanas y mes en pantallas anchas) ───────────── */

/* ───────────── Mes en quincenas ───────────── */

// "1 – 15 nov" o, entre dos meses, "28 dic – 3 ene". Un solo día: "23 dic".
function spanLabel(p: string[]) {
  const a = parseISO(p[0]);
  const b = parseISO(p[p.length - 1]);
  const end = `${b.getUTCDate()} ${MS[b.getUTCMonth()]}`;
  if (p[0] === p[p.length - 1]) return end;
  return `${a.getUTCDate()}${a.getUTCMonth() === b.getUTCMonth() ? "" : ` ${MS[a.getUTCMonth()]}`} – ${end}`;
}
const halvesOf = (days: string[]) => [days.slice(0, 15), days.slice(15)];
// Quincena de una fecha: 0, del 1 al 15; 1, del 16 a fin de mes.
const halfOf = (d: string) => (parseISO(d).getUTCDate() > 15 ? 1 : 0);

// Separación entre las dos quincenas (px) y lo que hay que arrastrar para pasar a la otra.
const HALF_GAP = 12;
const SWIPE_MIN = 48;
// Hasta cuándo se ignora la rueda después de pasar de quincena. Fuera del componente: al cambiar de mes se monta de nuevo y
// la inercia del trackpad seguiría pasando quincenas.
let wheelLock = 0;

// El mes en dos quincenas lado a lado (1 al 15 y 16 a fin de mes), una a la vez y siempre a todo el ancho. Se pasa de una a
// otra con un desplazamiento suave: con las flechas de la fila de resumen, un gesto horizontal (trackpad,
// Shift + rueda) o deslizando el dedo, que la quincena sigue. Va con transform y no con desplazamiento nativo: un contenedor
// con scroll dejaría de seguir a la página y los días ya no quedarían fijos arriba.
// Más allá de la primera o la última quincena se pasa al mes de al lado (`onStep`).
function MonthHalves({
  days,
  active,
  onStep,
  render,
}: {
  days: string[];
  active: number;
  onStep: (dir: 1 | -1) => void;
  render: (part: string[]) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number; axis: "x" | "y" | null; dx: number } | null>(null);
  const parts = halvesOf(days);
  const at = (k: number, dx = 0) => `translateX(calc(${-k * 100}% - ${k * HALF_GAP}px + ${dx}px))`;

  const onStepRef = useRef(onStep);
  useEffect(() => {
    onStepRef.current = onStep;
  });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(e.shiftKey ? 0 : e.deltaY)) return;
      e.preventDefault();
      const now = Date.now();
      // Un gesto, una quincena: mientras sigan llegando eventos del mismo gesto, no cuenta otro.
      const same = now < wheelLock;
      wheelLock = Math.max(same ? wheelLock : now + 600, now + 180);
      if (!same) onStepRef.current(dx > 0 ? 1 : -1);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // El alto es el de la quincena visible: cada una mide lo que ocupan sus filas, y crece o se encoge con ellas.
  useLayoutEffect(() => {
    const el = track.current?.children[active] as HTMLElement | undefined;
    if (!el) return;
    const fit = () => {
      if (box.current) box.current.style.height = `${el.offsetHeight}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [active]);

  // Al soltar, la quincena vuelve a su sitio con la transición (y React ya no la toca si no cambió `active`).
  const release = () => {
    const t = touch.current;
    touch.current = null;
    const el = track.current;
    if (!t || !el) return;
    el.style.transition = "";
    el.style.transform = at(active);
    if (t.axis === "x" && Math.abs(t.dx) > SWIPE_MIN) onStep(t.dx < 0 ? 1 : -1);
  };

  return (
    <div
      ref={box}
      className="touch-pan-y overflow-clip motion-safe:transition-[height] motion-safe:duration-300 motion-safe:ease-out"
      onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, axis: null, dx: 0 })}
      onTouchMove={(e) => {
        const t = touch.current;
        const el = track.current;
        if (!t || !el) return;
        const dx = e.touches[0].clientX - t.x;
        const dy = e.touches[0].clientY - t.y;
        if (!t.axis && Math.abs(dx) + Math.abs(dy) > 8) t.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
        if (t.axis !== "x") return;
        t.dx = dx;
        // Hacia el mes de al lado, que no está dibujado, opone resistencia.
        const edge = (active === 0 && dx > 0) || (active === 1 && dx < 0);
        el.style.transition = "none";
        el.style.transform = at(active, edge ? dx / 4 : dx);
      }}
      onTouchEnd={release}
      onTouchCancel={release}
    >
      <div
        ref={track}
        className="flex items-start motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out"
        style={{ gap: HALF_GAP, transform: at(active) }}
      >
        {parts.map((p, k) => (
          <div key={p[0]} inert={k !== active} className="w-full min-w-0 flex-none">
            {render(p)}
          </div>
        ))}
      </div>
    </div>
  );
}
