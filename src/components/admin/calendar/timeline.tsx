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
// Reservas, noches de Booking y bloqueos se ven igual: el cuadro completo de cada noche ocupada, con el mismo borde y las
// mismas esquinas. El día de salida queda sin pintar: esa noche ya está libre. Si sigue antes o después del periodo visible,
// ese lado queda recto y sin margen.
const boxClass = (cut: { l: boolean; r: boolean }) =>
  `relative my-[3px] flex min-w-0 items-center justify-center overflow-hidden border-y border-ink-subtle transition-[filter,box-shadow] duration-150 hover:z-3 hover:shadow-panel hover:brightness-95 ${
    cut.l ? "" : "ml-[3px] rounded-l-[8px] border-l"
  } ${cut.r ? "" : "mr-[2px] rounded-r-[8px] border-r"}`;
// Lo que se mueve el dedo hacia un lado (px) antes de contar como arrastre y no como un toque.
const TOUCH_SLOP = 8;
type Line = { kind: "group"; cabin: CabinType; units: Unit[] } | { kind: "unit"; u: Unit };

// Agrupada por tipo de cabaña: cada tipo muestra por día cuántas unidades quedan libres y su tarifa (lo que se necesita
// para vender por WhatsApp); debajo, una fila por unidad con sus reservas, bloqueos y noches de Booking. Se ven siempre
// todas las unidades, también las que no tienen nada en el periodo.
// Arrastrar sobre noches libres de una unidad (con el mouse o con el dedo) abre las mismas opciones que tocar un día, con esas
// fechas: reservar, enviar el enlace, bloquear o ver la agenda.
export function Timeline({ days, rows, today, width, onDay, onNew, onLink, onBlock, onStay, onOpen, footer = true, className = "" }: TimelineProps) {
  const { data, cabinLabel } = useAdmin();
  const calBlocks = useCalBlocks();
  const tip = useTip();
  const scroller = useRef<HTMLDivElement>(null);
  const cellAnchor = useRef<HTMLElement | null>(null);
  // Noches elegidas con las opciones abiertas: de la primera (`a`) a la última (`b`), la misma si se tocó un solo día.
  const [cell, setCell] = useState<{ u: Unit; a: string; b: string } | null>(null);
  const [sel, setSel] = useState<{ u: Unit; a: string; b: string } | null>(null);
  const mouseClick = useRef(false);
  const n = days.length;
  const from = days[0];
  const to = days[n - 1];
  const idx = (d: string) => nightsBetween(from, d);
  const compact = width < 640;
  // Columna de nombres y ancho mínimo de cada día según el espacio: sin desplazamiento horizontal salvo que no haya otra opción.
  const label = compact ? 112 : 184;
  // Ancho mínimo de cada día según cuántos se ven (las columnas crecen para llenar el ancho): pocos días, más aire; un mes
  // completo, apretado. Desde 44 px cabe la tarifa.
  const dayMin = n <= 3 ? (compact ? 44 : 96) : n <= 7 ? (compact ? 28 : 60) : n <= 16 ? (compact ? 24 : width < 900 ? 28 : 44) : 20;
  const showRates = dayMin >= 44;
  // Si el periodo no cabe (una pantalla muy angosta) la tabla se desplaza a lo ancho. La fila de los días no queda fija
  // al bajar: se desplaza con la página.
  const overflows = label + n * dayMin > width;

  const visible = data.reservations.filter((r) => r.checkIn <= to && r.checkOut > from && rows.some((u) => occupies(r, u)));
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
    el.scrollLeft = Math.max(0, idx(today) * dayMin - el.clientWidth / 3);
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

  // Arrastre: se sigue al puntero por toda la ventana hasta soltar. Con el dedo empieza al moverlo hacia un lado: hacia arriba
  // o abajo la página se desplaza (touch-pan-y en cada día; el navegador cancela el puntero) y un toque abre las acciones del
  // día. Si la tabla se desplaza a lo ancho, el dedo la desplaza y no elige noches.
  const startDrag = (e: ReactPointerEvent<HTMLButtonElement>, u: Unit, d: string) => {
    const mouse = e.pointerType === "mouse";
    if (mouse ? e.button !== 0 : overflows || !e.isPrimary) return;
    const el = e.currentTarget;
    // El tooltip de los días que se van recorriendo taparía la selección y el menú.
    const hideTip = () => tip(() => null).onPointerLeave?.();
    const { pointerId, clientX: x0, clientY: y0 } = e;
    const g = { b: d, active: mouse };
    if (mouse) {
      e.preventDefault();
      mouseClick.current = true;
      setCell(null);
      setSel({ u, a: d, b: d });
    }
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (!g.active) {
        const dx = Math.abs(ev.clientX - x0);
        if (dx < TOUCH_SLOP || dx < Math.abs(ev.clientY - y0)) return;
        g.active = true;
        setCell(null);
        setSel({ u, a: d, b: d });
      }
      // El día sale de la posición a lo ancho: todas las columnas miden lo mismo, y el dedo puede salirse de la fila.
      const col = el.parentElement!.getBoundingClientRect();
      const day = addDays(d, Math.floor((ev.clientX - col.left) / col.width));
      const b = reach(u, d, day < from ? from : day > to ? to : day);
      if (b === g.b) return;
      hideTip();
      g.b = b;
      setSel({ u, a: d, b });
    };
    // Con el dedo, el gesto es del día donde empezó: ni pasa de quincena ni mueve la página mientras se eligen noches.
    const touchMove = (ev: TouchEvent) => {
      ev.stopPropagation();
      if (g.active && ev.cancelable) ev.preventDefault();
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      el.removeEventListener("touchmove", touchMove);
      setSel(null);
      // El clic que sigue a soltar el botón ya quedó resuelto aquí; después, los clics vuelven a contar.
      setTimeout(() => (mouseClick.current = false), 0);
      if (!g.active || ev.type === "pointercancel") return;
      hideTip();
      // El menú se abre junto al día donde se soltó.
      const last = scroller.current?.querySelector<HTMLElement>(`[data-cell][data-unit="${CSS.escape(u.key)}"][data-day="${g.b}"]`);
      cellAnchor.current = last ?? el;
      setCell(d < g.b ? { u, a: d, b: g.b } : { u, a: g.b, b: d });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    if (!mouse) el.addEventListener("touchmove", touchMove, { passive: false });
  };

  const rowHeight = compact ? 48 : 56;
  // Con día de salida: las noches de Booking y lo que apartó un enlace de reserva.
  const isStay = (b: Block) => isLinkHold(b) || (isChannelBlock(b) && !isClosureBlock(b));
  // Columnas que ocupa algo del día `a` al día `z`, los dos incluidos (en una estadía, `z` es la última noche).
  const span = (a: string, z: string) => {
    const cut = { l: a < from, r: z > to };
    return { cut, gridColumn: `${cut.l ? 2 : 2 + idx(a)} / ${cut.r ? 2 + n : 3 + idx(z)}` };
  };
  const gridStyle: CSSProperties = {
    gridTemplateColumns: `${label}px repeat(${n}, minmax(${dayMin}px, 1fr))`,
    gridTemplateRows: `auto ${lines.map((l) => (l.kind === "group" ? "38px" : `${rowHeight}px`)).join(" ")}`,
    minWidth: label + n * dayMin,
  };
  const rate = cell ? nightlyRate(cell.u.cabin, data.seasons, cell.a) : null;
  const cellNights = cell ? nightsBetween(cell.a, cell.b) + 1 : 0;
  // Las noches arrastradas siguen marcadas mientras se elige qué hacer con ellas.
  const picked = sel ?? (cellNights > 1 ? cell : null);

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
                  style={{ gridColumn: 2 + i, background: isToday ? "var(--cal-today-head)" : dayBg(d, today) }}
                >
                  {/* El número al lado del día; en columnas muy angostas no cabe y va debajo. */}
                  <div className="flex flex-col items-center justify-center gap-0.5 @min-[44px]:flex-row @min-[44px]:gap-1.5">
                    <DayName
                      inline
                      wd={wd}
                      className={`max-w-full truncate text-[11.5px] font-semibold tracking-[.04em] uppercase ${isToday ? "text-ink" : "text-ink-muted"}`}
                    />
                    <span
                      className={`grid h-6 min-w-6 place-items-center rounded-full px-1 text-[13.5px] font-bold tabular-nums ${isToday ? "bg-brand text-on-brand" : "text-ink"}`}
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
                        style={{ gridRow, gridColumn: 2 + i, background: dayBg(d, today, true) }}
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
                  return (
                    <div
                      key={d}
                      role="gridcell"
                      aria-label={isFree ? `${fmtDate(d)} libre` : undefined}
                      className={`group relative border-b border-(--cal-line) ${i ? "border-l" : ""}`}
                      style={{ gridRow, gridColumn: 2 + i, background: dayBg(d, today) }}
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
                            setCell({ u, a: d, b: d });
                          }}
                          className={`absolute inset-1 grid place-items-center rounded-[10px] text-ink-subtle opacity-0 transition-opacity duration-150 group-hover:opacity-100 hover:bg-success-soft hover:text-success focus-visible:opacity-100 pointer-coarse:active:bg-ink/6 pointer-coarse:active:opacity-100 ${overflows ? "" : "touch-pan-y select-none"}`}
                        >
                          <PlusIcon size={13} />
                        </button>
                      )}
                    </div>
                  );
                })}

                {/* Bloqueos, cierres del extranet y noches de Booking */}
                {calBlocks
                  .filter((b) => blocks(b, u) && b.from <= to && b.to >= from)
                  .map((b) => {
                    const fromBooking = isChannelBlock(b);
                    const stay = isStay(b); // un cierre del extranet se ve como un bloqueo
                    const last = stay ? addDays(b.to, 1) : b.to; // en los textos, el día de salida
                    const { cut, gridColumn } = span(b.from, b.to);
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
                      style={{ gridRow, gridColumn: span(k.from, k.to).gridColumn }}
                    />
                  );
                })}

                {/* Reservas */}
                {visible
                  .filter((r) => occupies(r, u))
                  .map((r) => {
                    const { cut, gridColumn } = span(r.checkIn, addDays(r.checkOut, -1));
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
                {picked?.u.key === u.key &&
                  (() => {
                    const [lo, hi] = picked.a < picked.b ? [picked.a, picked.b] : [picked.b, picked.a];
                    const nights = nightsBetween(lo, hi) + 1;
                    const q = computeQuote(u.cabin, lo, addDays(hi, 1), 2, data.seasons, data.site.settings.depositPct);
                    return (
                      <div
                        aria-hidden="true"
                        className="@container pointer-events-none relative z-4 my-auto flex h-[calc(100%-12px)] min-w-0 items-center justify-center overflow-hidden rounded-[7px] border-2 border-dashed border-focus bg-success-soft/90 px-1.5 text-[11.5px] font-bold text-success"
                        style={{ gridRow, gridColumn: span(lo, hi).gridColumn }}
                      >
                        <span className="truncate">
                          <span className="@min-[58px]:hidden">{nights}</span>
                          <span className="hidden @min-[58px]:inline">{plural(nights, "noche", "noches")}</span>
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
            title="Arrastra sobre los días libres de una cabaña, o haz clic en uno, para reservar, enviar el enlace al huésped o bloquear esas fechas."
            className="hidden min-w-0 truncate text-[12px] text-ink-subtle pointer-fine:block"
          >
            Arrastra sobre días libres, o haz clic en uno, para reservar o bloquear
          </p>
          {!overflows && (
            <p className="text-[12px] text-ink-subtle pointer-fine:hidden">
              Desliza el dedo sobre los días libres de una cabaña, o toca uno, para reservar o bloquear.
            </p>
          )}
        </div>
      )}

      {/* Fecha libre: acciones al tocar o hacer clic (en móvil, hoja inferior) */}
      <Popover open={!!cell} onClose={() => setCell(null)} anchor={cellAnchor} label="Fecha libre">
        {cell && (
          <div className="flex w-[290px] flex-col gap-3 p-4 max-sm:w-full">
            <div>
              <p className="text-[12px] font-bold tracking-[.04em] text-success uppercase">Libre</p>
              <p className="mt-0.5 text-[15px] font-bold text-ink">{cabinLabel(cell.u.cabin.id, cell.u.unit)}</p>
              {cellNights > 1 ? (
                <>
                  <p className="text-[13px] text-ink-muted">{`Llega el ${fmtDate(cell.a).toLowerCase()} · sale el ${fmtDate(addDays(cell.b, 1)).toLowerCase()}`}</p>
                  <p className="mt-1 text-[13px] text-ink">
                    {`${plural(cellNights, "noche", "noches")} para 2: ${cop(computeQuote(cell.u.cabin, cell.a, addDays(cell.b, 1), 2, data.seasons, data.site.settings.depositPct).total)}`}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-[13px] text-ink-muted">{fmtFullDate(cell.a)}</p>
                  {rate && (
                    <p className="mt-1 text-[13px] text-ink">{`Noche para ${rate.fromGuests}: ${cop(rate.couple)}${rate.season ? ` · ${rate.season.nombre}` : ""}`}</p>
                  )}
                </>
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
                  onNew({ cabinTypeId: c.u.cabin.id, unit: c.u.unit, checkIn: c.a, checkOut: addDays(c.b, 1) });
                }}
              >
                {cellNights > 1 ? "Nueva reserva en estas fechas" : "Nueva reserva desde este día"}
              </Button>
              <Button
                icon={<LinkIcon size={15} />}
                className="justify-start"
                onClick={() => {
                  const c = cell;
                  setCell(null);
                  onLink({ type: c.u.cabin.id, unit: c.u.unit, from: c.a, to: addDays(c.b, 1) });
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
                  onBlock({ ...newBlockDraft(c.u.cabin.id, c.u.unit, c.a), to: c.b });
                }}
              >
                {cellNights > 1 ? `Bloquear estos ${cellNights} días` : "Bloquear desde este día"}
              </Button>
              <Button
                variant="ghost"
                className="justify-start"
                onClick={() => {
                  setCell(null);
                  onDay(cell.a);
                }}
              >
                {cellNights > 1 ? `Ver la agenda del ${fmtDate(cell.a).toLowerCase()}` : "Ver la agenda del día"}
              </Button>
            </div>
          </div>
        )}
      </Popover>
    </div>
  );
}

/* ───────────── Mes en pantallas angostas: cuadrícula mensual ───────────── */
