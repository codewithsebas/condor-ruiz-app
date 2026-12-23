"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { BanIcon, BathIcon, BookingIcon, LinkIcon, PlusIcon } from "@/components/ui/icons";
import { channelStayIdOf, computeQuote, isChannelBlock, isClosureBlock, isFromBooking, nightlyRate } from "@/lib/booking";
import { isLinkHold } from "@/lib/booking-link";
import { addDays, cop, fmtDate, fmtFullDate, nightsBetween, parseISO, plural, statusOf } from "@/lib/format";
import type { Block, CabinType } from "@/lib/types";
import { useAdmin } from "@/components/admin/context";
import { Popover, useTip } from "@/components/ui/floating";
import { type BlockDraft, editBlockDraft, newBlockDraft } from "@/components/admin/block-editor";
import type { LinkDraft } from "@/components/admin/booking-link";
import { type NewReservationDraft } from "@/components/admin/new-reservation";
import { bathroomIssues } from "@/components/admin/bathrooms";
import { paths } from "@/components/admin/routes";
import { Button } from "@/components/admin/ui";
import {
  BlockTip,
  CalendarLegend,
  DayName,
  ReservationTip,
  type Unit,
  barStyle,
  blockHref,
  BOOKING_STYLE,
  blockStyle,
  blocks,
  dayBg,
  kfmt,
  occupies,
  openInModal,
  units,
  useCalBlocks,
} from "@/components/admin/calendar/shared";

type TimelineProps = {
  days: string[];
  rows: Unit[];
  today: string;
  width: number;
  onDay: (d: string) => void;
  onNew: (d: NewReservationDraft) => void;
  onLink: (d: LinkDraft) => void; // enlace para que el huésped complete la reserva
  onBlock: (d: BlockDraft) => void; // crear o editar un bloqueo
  onStay: (id: string) => void; // noche de Booking: completar los datos del huésped
  onOpen: (code: string) => void;
  footer?: boolean; // leyenda y ayuda al pie (la primera quincena del mes no la lleva)
  className?: string;
};
// Reservas, noches de Booking y bloqueos se ven igual: el cuadro completo de cada día, del primero al último (en una estadía,
// el de salida), con el mismo borde y las mismas esquinas. Si sigue antes o después del periodo visible, ese lado queda recto y sin margen.
const boxClass = (cut: { l: boolean; r: boolean }) =>
  `relative my-[3px] flex min-w-0 items-center justify-center overflow-hidden border-y border-ink-subtle transition-[filter,box-shadow] duration-150 hover:z-3 hover:shadow-panel hover:brightness-95 ${
    cut.l ? "" : "ml-[3px] rounded-l-[8px] border-l"
  } ${cut.r ? "" : "mr-[2px] rounded-r-[8px] border-r"}`;
type Line = { kind: "group"; cabin: CabinType; units: Unit[] } | { kind: "unit"; u: Unit };

// Agrupada por tipo de cabaña: cada tipo muestra por día cuántas unidades quedan libres y su tarifa (lo que se necesita
// para vender por WhatsApp); debajo, una fila por unidad con sus reservas, bloqueos y noches de Booking. Se ven siempre
// todas las unidades, también las que no tienen nada en el periodo.
// Arrastrar sobre noches libres de una unidad (con el mouse) abre «Nueva reserva» con esa cabaña y esas fechas.
export function Timeline({ days, rows, today, width, onDay, onNew, onLink, onBlock, onStay, onOpen, footer = true, className = "" }: TimelineProps) {
  const { data, cabinLabel } = useAdmin();
  const calBlocks = useCalBlocks();
  const tip = useTip();
  const scroller = useRef<HTMLDivElement>(null);
  const cellAnchor = useRef<HTMLElement | null>(null);
  const [cell, setCell] = useState<{ u: Unit; d: string } | null>(null);
  const [sel, setSel] = useState<{ u: Unit; a: string; b: string } | null>(null);
  const drag = useRef<{ u: Unit; a: string; b: string; el: HTMLElement; moved: boolean } | null>(null);
  const mouseClick = useRef(false);
  const n = days.length;
  const from = days[0];
  const to = days[n - 1];
  const idx = (d: string) => nightsBetween(from, d);
  const compact = width < 640;
  // Columna de nombres y ancho mínimo de media jornada según el espacio: sin desplazamiento horizontal salvo que no haya otra opción.
  const label = compact ? 112 : 184;
  // Ancho mínimo de media jornada según cuántos días se ven (las columnas crecen para llenar el ancho): pocos días, más
  // aire; un mes completo, apretado. Desde 22 px cabe la tarifa.
  const half = n <= 3 ? (compact ? 22 : 48) : n <= 7 ? (compact ? 14 : 30) : n <= 16 ? (compact ? 12 : width < 900 ? 14 : 22) : 10;
  const showRates = half >= 22;
  // Si el periodo no cabe (una pantalla muy angosta) la tabla se desplaza a lo ancho. La fila de los días no queda fija
  // al bajar: se desplaza con la página.
  const overflows = label + n * 2 * half > width;

  const visible = data.reservations.filter((r) => r.checkIn <= to && r.checkOut >= from && rows.some((u) => occupies(r, u)));
  const lines = useMemo<Line[]>(() => {
    const out: Line[] = [];
    for (const cabin of [...new Map(rows.map((u) => [u.cabin.id, u.cabin])).values()]) {
      const all = rows.filter((x) => x.cabin.id === cabin.id);
      out.push({ kind: "group", cabin, units: all }, ...all.map((u) => ({ kind: "unit" as const, u })));
    }
    return out;
  }, [rows]);

  // Abre desplazado hasta hoy si el periodo no cabe en pantalla.
  useEffect(() => {
    const el = scroller.current;
    if (!el || today < from || today > to) return;
    el.scrollLeft = Math.max(0, idx(today) * half * 2 - el.clientWidth / 3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from]);

  const free = (u: Unit, d: string) =>
    !data.reservations.some((r) => occupies(r, u) && r.checkIn <= d && d < r.checkOut) && !calBlocks.some((b) => blocks(b, u) && b.from <= d && d <= b.to);

  // Noches libres seguidas desde `a` hacia `target` (dentro del periodo y desde hoy): la selección no salta reservas.
  const reach = (u: Unit, a: string, target: string) => {
    const dir = target >= a ? 1 : -1;
    let b = a;
    while (b !== target) {
      const next = addDays(b, dir);
      if (next < today || next < from || next > to || !free(u, next)) break;
      b = next;
    }
    return b;
  };

  // Arrastre con el mouse: se sigue al puntero por toda la ventana hasta soltar.
  const startDrag = (e: ReactPointerEvent<HTMLButtonElement>, u: Unit, d: string) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    e.preventDefault();
    mouseClick.current = true;
    drag.current = { u, a: d, b: d, el: e.currentTarget, moved: false };
    setSel({ u, a: d, b: d });
    const move = (ev: PointerEvent) => {
      const g = drag.current;
      const hit = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-cell]");
      if (!g || !hit || hit.dataset.unit !== g.u.key || !hit.dataset.day) return;
      const b = reach(g.u, g.a, hit.dataset.day);
      if (b === g.b) return;
      g.b = b;
      g.moved ||= b !== g.a;
      setSel({ u: g.u, a: g.a, b });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      const g = drag.current;
      drag.current = null;
      setSel(null);
      // El clic que sigue a soltar el botón ya quedó resuelto aquí; después, los clics vuelven a contar.
      setTimeout(() => (mouseClick.current = false), 0);
      if (!g) return;
      if (g.moved) {
        const [lo, hi] = g.a < g.b ? [g.a, g.b] : [g.b, g.a];
        onNew({ cabinTypeId: g.u.cabin.id, unit: g.u.unit, checkIn: lo, checkOut: addDays(hi, 1) });
      } else {
        cellAnchor.current = g.el;
        setCell({ u: g.u, d: g.a });
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  const rowHeight = compact ? 48 : 56;
  // El mismo día puede salir alguien y empezar otra estadía o un bloqueo en esa unidad: comparten el cuadro, la mañana de
  // quien sale y la tarde de lo que empieza.
  // Con día de salida: las noches de Booking y lo que apartó un enlace de reserva.
  const isStay = (b: Block) => isLinkHold(b) || (isChannelBlock(b) && !isClosureBlock(b));
  const leaves = (u: Unit, d: string) =>
    data.reservations.some((r) => occupies(r, u) && r.checkOut === d) || calBlocks.some((b) => blocks(b, u) && isStay(b) && addDays(b.to, 1) === d);
  const starts = (u: Unit, d: string) =>
    data.reservations.some((r) => occupies(r, u) && r.checkIn === d) || calBlocks.some((b) => blocks(b, u) && b.from === d);
  // Columnas que ocupa algo del día `a` al día `z` (incluido); `stay`: una estadía, que sale el día `z`.
  const span = (u: Unit, a: string, z: string, stay: boolean) => {
    const cut = { l: a < from, r: z > to };
    const start = cut.l ? 2 : 2 + idx(a) * 2 + (leaves(u, a) ? 1 : 0);
    const end = cut.r ? 2 + n * 2 : 2 + (idx(z) + 1) * 2 - (stay && starts(u, z) ? 1 : 0);
    return { cut, gridColumn: `${start} / ${end}` };
  };
  const gridStyle: CSSProperties = {
    gridTemplateColumns: `${label}px repeat(${n * 2}, minmax(${half}px, 1fr))`,
    gridTemplateRows: `auto ${lines.map((l) => (l.kind === "group" ? "38px" : `${rowHeight}px`)).join(" ")}`,
    minWidth: label + n * 2 * half,
  };
  const rate = cell ? nightlyRate(cell.u.cabin, data.seasons, cell.d) : null;

  return (
    <div className={`isolate flex flex-col overflow-clip rounded-[22px] bg-panel ${className}`}>
      <div ref={scroller} className={`relative ${overflows ? "overflow-x-auto overscroll-x-contain" : ""} ${sel ? "cursor-col-resize select-none" : ""}`}>
        <div role="grid" aria-label="Ocupación por cabaña" aria-rowcount={lines.length + 1} className="grid" style={gridStyle}>
          {/* Encabezado de días */}
          <div role="row" className="contents">
            <div
              role="columnheader"
              className="sticky left-0 z-30 flex items-center border-r border-b border-(--cal-line) bg-panel px-3 text-[13px] font-semibold text-ink-muted"
            >
              Cabañas
            </div>
            {days.map((d, i) => {
              const dt = parseISO(d);
              const wd = dt.getUTCDay();
              const isToday = d === today;
              const firstOfMonth = dt.getUTCDate() === 1 && i > 0;
              return (
                <div
                  key={d}
                  role="columnheader"
                  aria-label={fmtDate(d, true)}
                  aria-current={isToday ? "date" : undefined}
                  className={`@container relative z-20 border-b border-(--cal-line) px-0.5 py-1.5 ${i ? (firstOfMonth ? "border-l-2 border-l-ink-subtle" : "border-l") : "border-l border-l-transparent"}`}
                  style={{ gridColumn: `${2 + i * 2} / span 2`, background: isToday ? "var(--cal-today-head)" : dayBg(d, today) }}
                >
                  {/* El número al lado del día; en columnas muy angostas no cabe y va debajo. */}
                  <div className="flex flex-col items-center justify-center gap-0.5 @min-[44px]:flex-row @min-[44px]:gap-1.5">
                    <DayName
                      inline
                      wd={wd}
                      className={`max-w-full truncate text-[11.5px] font-semibold tracking-[.04em] uppercase ${isToday ? "text-ink" : "text-ink-muted"}`}
                    />
                    <span
                      className={`grid h-6 min-w-6 place-items-center rounded-full px-1 text-[13.5px] font-bold tabular-nums ${isToday ? "bg-ink text-paper" : "text-ink"}`}
                    >
                      {dt.getUTCDate()}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {lines.map((line, li) => {
            const gridRow = 2 + li;
            if (line.kind === "group") {
              const total = line.cabin.units;
              const all = units([line.cabin], "");
              return (
                <div key={`g-${line.cabin.id}`} role="row" className="contents">
                  <div
                    role="rowheader"
                    className="sticky left-0 z-10 flex min-w-0 items-center gap-2 border-r border-b border-(--cal-line) bg-canvas px-3"
                    style={{ gridRow }}
                  >
                    <span className="truncate text-[13.5px] font-bold tracking-[.02em] text-ink">{line.cabin.nombre.replace(/^Cabaña\s+/i, "")}</span>
                    {!line.cabin.activa && <span className="flex-none rounded-full bg-ink/8 px-1.5 text-[10.5px] font-semibold text-ink-muted">Inactivo</span>}
                  </div>
                  {days.map((d, i) => {
                    const f = all.filter((u) => free(u, d)).length;
                    const r = nightlyRate(line.cabin, data.seasons, d);
                    const text = `${line.cabin.nombre} · ${fmtDate(d)}: ${f === 0 ? "sin unidades libres" : `${f} de ${total} libres`} · ${cop(r.couple)} la noche para ${r.fromGuests} personas${r.season ? ` (${r.season.nombre})` : ""}`;
                    const tone = d === today ? "text-ink" : f === 0 ? "text-error" : f < total ? "text-warning" : "text-ink-muted";
                    return (
                      <div
                        key={d}
                        role="gridcell"
                        aria-label={text}
                        {...tip(() => text)}
                        className={`@container flex items-center justify-center gap-1 border-b border-(--cal-line) px-0.5 ${i ? "border-l" : ""}`}
                        style={{ gridRow, gridColumn: `${2 + i * 2} / span 2`, background: dayBg(d, today, true) }}
                      >
                        <span className={`text-[13px] font-bold tabular-nums ${tone}`}>
                          {f === 0 ? (
                            <>
                              <span className="@min-[52px]:hidden">0</span>
                              <span className="hidden @min-[52px]:inline">Lleno</span>
                            </>
                          ) : (
                            f
                          )}
                        </span>
                        {showRates && f > 0 && (
                          <span
                            className={`hidden text-[11.5px] font-semibold tabular-nums @min-[72px]:inline ${r.season && d !== today ? "text-info" : d === today ? "text-ink" : "text-ink-muted"}`}
                          >
                            {kfmt(r.couple)}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            }

            const { u } = line;
            const bath = bathroomIssues(data, u.cabin.id, u.unit, from, to);
            return (
              <div key={u.key} role="row" className="contents">
                <div
                  role="rowheader"
                  className="sticky left-0 z-10 flex min-w-0 items-center gap-2 border-r border-b border-(--cal-line) bg-panel py-1 pr-2 pl-5 sm:pl-6"
                  style={{ gridRow }}
                >
                  <span aria-hidden="true" className="h-5 w-[3px] flex-none rounded-full bg-line-strong" />
                  <span className="truncate text-[13px] font-semibold text-ink sm:text-[14px]">{compact ? u.short : u.label}</span>
                  {bath.length > 0 && (
                    <span
                      tabIndex={0}
                      role="img"
                      aria-label={`Aviso de baño: ${bath.map((x) => x.text).join("; ")}`}
                      {...tip(() => (
                        <span className="flex flex-col gap-1">
                          <strong className="text-[13px]">Aviso de baño</strong>
                          {bath.map((x, k) => (
                            <span key={k}>{x.text}</span>
                          ))}
                          <span className="opacity-70">La cabaña sigue disponible.</span>
                        </span>
                      ))}
                      className="ml-auto grid size-6 flex-none place-items-center rounded-full bg-yellow text-ink ring-2 ring-panel"
                    >
                      <BathIcon size={13} />
                    </span>
                  )}
                </div>
                {days.map((d, i) => {
                  const isFree = free(u, d);
                  // Día de salida sin nada más: la noche se puede vender. Con el mouse, desde la mitad derecha del cuadro, encima
                  // de la reserva que sale; en el celular, desde la agenda del día.
                  const shared = isFree && leaves(u, d);
                  return (
                    <div
                      key={d}
                      role="gridcell"
                      aria-label={isFree ? `${fmtDate(d)} libre` : undefined}
                      className={`group relative border-b border-(--cal-line) ${i ? "border-l" : ""}`}
                      style={{ gridRow, gridColumn: `${2 + i * 2} / span 2`, background: dayBg(d, today) }}
                    >
                      {isFree && d >= today && (
                        <button
                          type="button"
                          tabIndex={-1}
                          data-cell
                          data-unit={u.key}
                          data-day={d}
                          aria-label={`${u.label}, ${fmtDate(d)}: libre. Reservar o bloquear`}
                          aria-haspopup="dialog"
                          {...tip(
                            () => `${fmtDate(d)} · ${cabinLabel(u.cabin.id, u.unit)} libre. Clic para reservar o bloquear; arrastra para elegir varias noches.`,
                          )}
                          onPointerDown={(e) => {
                            tip(() => null).onPointerDown?.();
                            startDrag(e, u, d);
                          }}
                          onClick={(e) => {
                            // Con el mouse, el clic ya lo resolvió el arrastre (al soltar).
                            if (mouseClick.current) {
                              mouseClick.current = false;
                              return;
                            }
                            cellAnchor.current = e.currentTarget;
                            setCell({ u, d });
                          }}
                          className={`absolute grid place-items-center text-ink-subtle opacity-0 transition-opacity duration-150 ${
                            shared
                              ? "inset-y-[7px] right-[6px] left-1/2 z-4 rounded-[6px] hover:opacity-100 pointer-coarse:hidden"
                              : "inset-1 rounded-[10px] group-hover:opacity-100"
                          } hover:bg-success-soft hover:text-success focus-visible:opacity-100 pointer-coarse:active:bg-ink/6 pointer-coarse:active:opacity-100`}
                        >
                          <PlusIcon size={13} />
                        </button>
                      )}
                    </div>
                  );
                })}

                {/* Bloqueos, cierres del extranet y noches de Booking */}
                {calBlocks
                  .filter((b) => blocks(b, u) && b.from <= to && (isStay(b) ? addDays(b.to, 1) : b.to) >= from)
                  .map((b) => {
                    const fromBooking = isChannelBlock(b);
                    const stay = isStay(b); // un cierre del extranet se ve como un bloqueo
                    const last = stay ? addDays(b.to, 1) : b.to;
                    const { cut, gridColumn } = span(u, b.from, last, stay);
                    return (
                      <Link
                        key={b.id}
                        href={blockHref(b)}
                        onClick={
                          fromBooking
                            ? (e) => {
                                e.preventDefault();
                                onStay(channelStayIdOf(b));
                              }
                            : openInModal(onBlock, editBlockDraft(b))
                        }
                        aria-label={`${fromBooking ? b.reason : isLinkHold(b) ? "Apartada con un enlace de reserva" : `Bloqueo ${b.reason}`}, ${fmtDate(b.from)} a ${fmtDate(last)}`}
                        {...tip(() => <BlockTip b={b} cabin={cabinLabel(b.cabinTypeId, b.unit)} />)}
                        className={`z-1 ${boxClass(cut)}`}
                        style={{ gridRow, gridColumn, ...blockStyle(b) }}
                      >
                        {/* Solo el logo de Booking, el de enlace o el de bloqueado; el motivo y las fechas, en el tooltip. */}
                        {isLinkHold(b) ? (
                          <LinkIcon size={18} className="flex-none" />
                        ) : stay ? (
                          <BookingIcon size={18} className="flex-none" />
                        ) : (
                          <BanIcon size={18} className="flex-none" />
                        )}
                      </Link>
                    );
                  })}

                {/* Bloqueos de los baños de esta unidad: franja al pie de la fila; la cabaña se sigue pudiendo reservar. */}
                {(data.bathroomBlocks ?? []).map((k) => {
                  const b = (data.bathrooms ?? []).find((x) => x.id === k.bathroomId);
                  if (!b || b.cabinTypeId !== u.cabin.id || (b.unit !== null && b.unit !== u.unit) || k.to < from || k.from > to) return null;
                  const start = k.from < from ? 2 : 2 + idx(k.from) * 2;
                  const end = k.to > to ? 2 + n * 2 : 2 + (idx(k.to) + 1) * 2;
                  const text = `${b.name}: bloqueado del ${fmtDate(k.from)} al ${fmtDate(k.to)} · ${k.notes ? `${k.reason}, ${k.notes}` : k.reason}`;
                  return (
                    <span
                      key={`bath-${k.id}`}
                      role="img"
                      aria-label={text}
                      {...tip(() => (
                        <span className="flex flex-col gap-1">
                          <strong className="text-[13px]">Aviso de baño</strong>
                          <span>{text}</span>
                          <span className="opacity-70">La cabaña sigue disponible.</span>
                        </span>
                      ))}
                      className="relative z-3 mx-1 mb-[3px] h-[5px] self-end rounded-full bg-[repeating-linear-gradient(90deg,var(--color-yellow-deep)_0_7px,transparent_7px_10px)]"
                      style={{ gridRow, gridColumn: `${start} / ${end}` }}
                    />
                  );
                })}

                {/* Reservas */}
                {visible
                  .filter((r) => occupies(r, u))
                  .map((r) => {
                    const { cut, gridColumn } = span(u, r.checkIn, r.checkOut, true);
                    return (
                      <Link
                        key={r.code}
                        href={paths.reserva(r.code)}
                        aria-label={`${r.guest.fullName}, ${r.code}, ${statusOf(r.status).label}, ${fmtDate(r.checkIn)} a ${fmtDate(r.checkOut)}`}
                        onClick={openInModal(onOpen, r.code)}
                        {...tip(() => <ReservationTip r={r} cabin={cabinLabel(r.cabinTypeId, r.unit)} />)}
                        className={`z-2 ${boxClass(cut)}`}
                        style={{ gridRow, gridColumn, ...barStyle(r), boxShadow: undefined }}
                      >
                        {/* Solo el color del estado (y el logo si es de Booking): el huésped y lo demás están en el tooltip. */}
                        {isFromBooking(r) && (
                          <span className="grid size-6 flex-none place-items-center rounded-full" style={BOOKING_STYLE}>
                            <BookingIcon size={14} />
                          </span>
                        )}
                      </Link>
                    );
                  })}

                {/* Selección al arrastrar: noches elegidas y lo que costarían (2 personas). */}
                {sel?.u.key === u.key &&
                  (() => {
                    const [lo, hi] = sel.a < sel.b ? [sel.a, sel.b] : [sel.b, sel.a];
                    const nights = nightsBetween(lo, hi) + 1;
                    const q = computeQuote(u.cabin, lo, addDays(hi, 1), 2, data.seasons, data.site.settings.depositPct);
                    return (
                      <div
                        aria-hidden="true"
                        className="@container pointer-events-none relative z-4 my-auto flex h-[calc(100%-12px)] min-w-0 items-center justify-center overflow-hidden rounded-[7px] border-2 border-dashed border-focus bg-success-soft/90 px-1.5 text-[11.5px] font-bold text-success"
                        style={{ gridRow, gridColumn: span(u, lo, hi, false).gridColumn }}
                      >
                        <span className="truncate">
                          {plural(nights, "noche", "noches")}
                          <span className="hidden @min-[150px]:inline">{` · ${cop(q.total)}`}</span>
                        </span>
                      </div>
                    );
                  })()}
              </div>
            );
          })}
        </div>
        {!visible.length && !calBlocks.some((b) => b.from <= to && b.to >= from) && (
          <p className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 translate-y-2 rounded-full bg-panel/95 px-4 py-2 text-[13px] font-medium whitespace-nowrap text-ink-muted shadow-panel">
            Sin reservas en este periodo
          </p>
        )}
      </div>
      {/* Leyenda y ayuda en una sola línea; si no caben, la ayuda se recorta (completa al pasar el mouse). */}
      {footer && (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 border-t border-line bg-canvas/50 px-4 py-2 xl:flex-nowrap">
          <div className="flex-none">
            <CalendarLegend />
          </div>
          <p
            title="Arrastra sobre los días libres de una cabaña para crear una reserva con esas fechas, o haz clic en un día libre para reservar o bloquear."
            className="hidden min-w-0 truncate text-[12px] text-ink-subtle pointer-fine:block"
          >
            Arrastra sobre días libres para crear una reserva · clic en un día libre para reservar o bloquear
          </p>
        </div>
      )}

      {/* Fecha libre: acciones al tocar o hacer clic (en móvil, hoja inferior) */}
      <Popover open={!!cell} onClose={() => setCell(null)} anchor={cellAnchor} label="Fecha libre">
        {cell && (
          <div className="flex w-[290px] flex-col gap-3 p-4 max-sm:w-full">
            <div>
              <p className="text-[12px] font-bold tracking-[.04em] text-success uppercase">Libre</p>
              <p className="mt-0.5 text-[15px] font-bold text-ink">{cabinLabel(cell.u.cabin.id, cell.u.unit)}</p>
              <p className="text-[13px] text-ink-muted">{fmtFullDate(cell.d)}</p>
              {rate && (
                <p className="mt-1 text-[13px] text-ink">{`Noche para ${rate.fromGuests}: ${cop(rate.couple)}${rate.season ? ` · ${rate.season.nombre}` : ""}`}</p>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <Button
                variant="primary"
                icon={<PlusIcon size={14} />}
                className="justify-start"
                onClick={() => {
                  const c = cell;
                  setCell(null);
                  onNew({ cabinTypeId: c.u.cabin.id, unit: c.u.unit, checkIn: c.d, checkOut: addDays(c.d, 1) });
                }}
              >
                Nueva reserva desde este día
              </Button>
              <Button
                icon={<LinkIcon size={15} />}
                className="justify-start"
                onClick={() => {
                  const c = cell;
                  setCell(null);
                  onLink({ type: c.u.cabin.id, unit: c.u.unit, from: c.d, to: addDays(c.d, 1) });
                }}
              >
                Enlace para el huésped
              </Button>
              <Button
                icon={<BanIcon size={15} />}
                className="justify-start"
                onClick={() => {
                  const c = cell;
                  setCell(null);
                  onBlock(newBlockDraft(c.u.cabin.id, c.u.unit, c.d));
                }}
              >
                Bloquear desde este día
              </Button>
              <Button
                variant="ghost"
                className="justify-start"
                onClick={() => {
                  setCell(null);
                  onDay(cell.d);
                }}
              >
                Ver la agenda del día
              </Button>
            </div>
          </div>
        )}
      </Popover>
    </div>
  );
}

/* ───────────── Mes en pantallas angostas: cuadrícula mensual ───────────── */
