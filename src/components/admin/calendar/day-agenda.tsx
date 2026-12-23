"use client";

import Link from "next/link";
import { BanIcon, BookingIcon, ClockIcon, LinkIcon, LogoutIcon, PlusIcon } from "@/components/ui/icons";
import { channelStayIdOf, isChannelBlock, isClosureBlock, isFromBooking, nightlyRate } from "@/lib/booking";
import { mealSummary } from "@/lib/meals";
import { isLinkHold } from "@/lib/booking-link";
import { addDays, cop, fmtDate, nightsBetween, plural, statusOf } from "@/lib/format";
import { pendingOf } from "@/lib/admin-metrics";
import { fmtTime } from "@/lib/site";
import type { Block } from "@/lib/types";
import { useAdmin } from "@/components/admin/context";
import { type BlockDraft, editBlockDraft, newBlockDraft } from "@/components/admin/block-editor";
import type { LinkDraft } from "@/components/admin/booking-link";
import { type NewReservationDraft } from "@/components/admin/new-reservation";
import { paths } from "@/components/admin/routes";
import { fmtHold } from "@/components/admin/shared";
import { Button } from "@/components/admin/ui";
import { type Unit, barStyle, blockHref, blockStyle, blocks, occupies, openInModal, useCalBlocks } from "@/components/admin/calendar/shared";

// Una noche de Booking que no es un cierre: tarjeta azul, con el texto en blanco.
const isBlue = (b: Block) => isChannelBlock(b) && !isClosureBlock(b);

export function DayAgenda({
  day,
  rows,
  onNew,
  onLink,
  onBlock,
  onStay,
  onOpen,
}: {
  day: string;
  rows: Unit[];
  onNew: (d: NewReservationDraft) => void;
  onLink: (d: LinkDraft) => void; // enlace para que el huésped complete la reserva
  onBlock: (d: BlockDraft) => void; // crear o editar un bloqueo
  onStay: (id: string) => void; // noche de Booking: completar los datos del huésped
  onOpen: (code: string) => void;
}) {
  const { data, cabinLabel, today } = useAdmin();
  const calBlocks = useCalBlocks();
  return (
    <div className="grid grid-cols-1 content-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map((u) => {
        const stay = data.reservations.find((r) => occupies(r, u) && r.checkIn <= day && day < r.checkOut);
        const leaving = data.reservations.find((r) => occupies(r, u) && r.checkOut === day);
        const block = calBlocks.find((b) => blocks(b, u) && b.from <= day && day <= b.to);
        const arriving = stay && stay.checkIn === day;
        const state = block
          ? { label: "Bloqueada", tone: "bg-ink/8 text-ink-muted" }
          : arriving
            ? { label: "Llega hoy", tone: "bg-success-soft text-success" }
            : stay
              ? { label: "Ocupada", tone: "bg-info-soft text-info" }
              : { label: "Libre", tone: "bg-success-soft text-success" };
        const night = stay ? nightsBetween(stay.checkIn, day) + 1 : 0;
        const total = stay ? nightsBetween(stay.checkIn, stay.checkOut) : 0;
        const rate = nightlyRate(u.cabin, data.seasons, day);
        return (
          <article key={u.key} className="flex flex-col gap-3 rounded-[22px] bg-panel p-4">
            <header className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold text-ink">{cabinLabel(u.cabin.id, u.unit)}</h2>
              <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${state.tone}`}>{state.label}</span>
            </header>
            {leaving && (
              <Link
                href={paths.reserva(leaving.code)}
                onClick={openInModal(onOpen, leaving.code)}
                className="flex items-center gap-2.5 rounded-[14px] bg-canvas/70 px-3 py-2 text-left text-[13px] transition-colors hover:bg-canvas"
              >
                <LogoutIcon size={15} className="text-ink-muted" />
                <span className="min-w-0 flex-1 truncate">
                  Sale <strong>{leaving.guest.fullName}</strong> · check-out {fmtTime(data.site.settings.checkOutTime)}
                  {leaving.breakfast && <span className="block truncate text-ink-muted">{`Desayuno: ${mealSummary(leaving.breakfast)}`}</span>}
                </span>
              </Link>
            )}
            {stay ? (
              <Link
                href={paths.reserva(stay.code)}
                onClick={openInModal(onOpen, stay.code)}
                className="flex flex-col gap-2 rounded-[16px] p-3 text-left transition-[filter] hover:brightness-[.97]"
                style={barStyle(stay)}
              >
                <span className="flex items-center justify-between gap-2">
                  <strong className="flex min-w-0 items-center gap-1.5 text-[14px] text-ink">
                    {isFromBooking(stay) && <BookingIcon size={14} className="flex-none" />}
                    <span className="truncate">{stay.guest.fullName}</span>
                  </strong>
                  <span className="flex-none rounded-full bg-paper px-2.5 py-0.5 text-[12px] font-bold text-ink">{statusOf(stay.status).label}</span>
                </span>
                <span className="text-[12.5px] font-medium text-ink">
                  {stay.code} · {plural(stay.adults + stay.children, "huésped", "huéspedes")}
                  {arriving && stay.estimatedArrival ? ` · llega ${stay.estimatedArrival}` : ""}
                </span>
                {stay.breakfast && <span className="text-[12.5px] font-medium text-ink">{`Desayuno: ${mealSummary(stay.breakfast)}`}</span>}
                <span className="flex items-center gap-2">
                  <span aria-hidden="true" className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/20">
                    <span className="block h-full rounded-full bg-ink" style={{ width: `${(night / total) * 100}%` }} />
                  </span>
                  <span className="text-[12px] font-semibold text-ink tabular-nums">
                    Noche {night} de {total}
                  </span>
                </span>
                {stay.status === "pending_deposit" ? (
                  <span className="flex w-fit items-center gap-1 rounded-[12px] bg-paper px-2.5 py-1 text-[12.5px] font-bold text-ink">
                    <ClockIcon size={13} />
                    {`Sin confirmar · apartada hasta el ${fmtHold(stay.depositDueAt)}`}
                  </span>
                ) : (
                  pendingOf(stay).total > 0 && (
                    <span className="w-fit rounded-full bg-paper px-2.5 py-1 text-[12.5px] font-bold text-ink tabular-nums">
                      Pendiente por cobrar {cop(pendingOf(stay).total)}
                    </span>
                  )
                )}
              </Link>
            ) : block ? (
              <Link
                href={blockHref(block)}
                onClick={
                  isChannelBlock(block)
                    ? (e) => {
                        e.preventDefault();
                        onStay(channelStayIdOf(block));
                      }
                    : openInModal(onBlock, editBlockDraft(block))
                }
                className="flex flex-col gap-1 rounded-[16px] p-3 text-left"
                style={blockStyle(block)}
              >
                <strong className={`text-[14px] ${isBlue(block) ? "" : "text-ink"}`}>{isLinkHold(block) ? "Apartada con enlace" : block.reason}</strong>
                <span className={`text-[12.5px] ${isBlue(block) ? "opacity-85" : "text-ink-muted"}`}>
                  {`${fmtDate(block.from)} → ${fmtDate(isLinkHold(block) ? addDays(block.to, 1) : block.to)}`}
                  {block.notes && !isClosureBlock(block) ? ` · ${block.notes}` : ""}
                </span>
              </Link>
            ) : (
              <div className="flex flex-col gap-2 rounded-[16px] border border-dashed border-line-strong px-3 py-3 text-[13px] text-ink-muted">
                <span>{`Disponible esta noche · ${cop(rate.couple)} para ${rate.fromGuests}${rate.season ? ` (${rate.season.nombre})` : ""}`}</span>
                {day >= today && (
                  <span className="flex flex-wrap gap-1.5">
                    <Button
                      size="sm"
                      variant="primary"
                      icon={<PlusIcon size={13} />}
                      onClick={() => onNew({ cabinTypeId: u.cabin.id, unit: u.unit, checkIn: day, checkOut: addDays(day, 1) })}
                    >
                      Reservar
                    </Button>
                    <Button size="sm" icon={<LinkIcon size={13} />} onClick={() => onLink({ type: u.cabin.id, unit: u.unit, from: day, to: addDays(day, 1) })}>
                      Enlace
                    </Button>
                    <Button size="sm" variant="ghost" icon={<BanIcon size={14} />} onClick={() => onBlock(newBlockDraft(u.cabin.id, u.unit, day))}>
                      Bloquear
                    </Button>
                  </span>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
