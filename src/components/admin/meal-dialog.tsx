"use client";

// Desayuno de una reserva: para cuántas personas, a qué hora y qué quiere cada una (todo lo que quiera, cuántos y su precio). Por defecto, las personas de la
// reserva; se puede cambiar a las que sean (un invitado, o solo algunos). Lo que se ofrece es lo del módulo «Desayunos».
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Combobox } from "@/components/ui/combobox";
import { CheckIcon, ClockIcon, CoffeeIcon, MinusIcon, PlusIcon, SearchIcon, TrashIcon } from "@/components/ui/icons";
import { api } from "@/lib/client/api";
import { cop, fmtDate, nightsBetween, plural } from "@/lib/format";
import {
  MAX_MEAL_PEOPLE,
  MAX_MEAL_QTY,
  MEAL_NOTE,
  chargeText,
  cleanMeal,
  mealDay,
  mealPerson,
  mealPicks,
  mealText,
  personLabel,
  pickText,
  pickTotal,
} from "@/lib/meals";
import { can } from "@/lib/permissions";
import { fmtTime } from "@/lib/site";
import type { Meal, MealItem, MealPick, Reservation } from "@/lib/types";
import { useAdmin } from "@/components/admin/context";
import { paths } from "@/components/admin/routes";
import { adminInput, norm } from "@/components/admin/shared";
import { Button, Field, FieldError, Modal, Stepper } from "@/components/admin/ui";

// Horas para elegir: todo el día, cada 15 minutos.
const TIMES = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`);
const ERRORS: Record<string, string> = {
  INVALID_TRANSITION: "Esta reserva ya no se puede editar.",
  MEAL_UNAVAILABLE: "Falta actualizar la base de datos para guardar desayunos (migración 20261222000000).",
};
const EMPTY: MealPick = { who: "", items: [], note: "" };
const keyOf = (x: MealItem) => x.id ?? x.name;
type Option = { item: MealItem; description: string }; // `qty` 0: no se ha pedido
const SEARCH_FROM = 8; // con más cosas que estas, sale el buscador

export function MealDialog({ r, onClose }: { r: Reservation; onClose: () => void }) {
  const { data, reload, toast, cabinLabel, onAuthError } = useAdmin();
  const saved = r.breakfast;
  const booked = r.adults + r.children;
  const [people, setPeople] = useState(saved?.people ?? booked);
  const [time, setTime] = useState(saved?.time ?? "08:00");
  // Una hora guardada que no esté en la lista (p. ej. 7:20) se conserva.
  const times = TIMES.includes(time) ? TIMES : [...TIMES, time].sort();
  // Por posición. Al bajar las personas y volver a subirlas, lo elegido sigue ahí; solo se guardan las que cuentan.
  // Lo ya pedido conserva su precio; si se pidió cuando aún no tenía, toma el del menú.
  const [picks, setPicks] = useState<MealPick[]>(() =>
    mealPicks(saved).map((p) => ({ ...p, items: p.items.map((x) => ({ ...x, price: x.price || (data.menu?.find((m) => m.id === x.id)?.price ?? 0) })) })),
  );
  const pickOf = (i: number): MealPick => {
    const p = picks[i] ?? EMPTY;
    return { ...p, who: p.who || mealPerson(r, i) };
  };
  const setPick = (i: number, p: Partial<MealPick>) => {
    setPicks((list) => Array.from({ length: Math.max(list.length, i + 1) }, (_, j) => ({ ...(list[j] ?? EMPTY), ...(j === i && p) })));
    setError("");
  };
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [error, setError] = useState("");

  const menu = (data.menu ?? []).filter((m) => m.visible);
  // Lo que ya no está en el menú (oculto o borrado) sigue en la lista de quien lo pidió.
  const optionsFor = (p: MealPick): Option[] => [
    ...p.items.filter((x) => !menu.some((m) => m.id === x.id)).map((item) => ({ item, description: "Ya no está en el menú" })),
    ...menu.map((m) => ({ item: p.items.find((x) => x.id === m.id) ?? { id: m.id, name: m.name, price: m.price ?? 0, qty: 0 }, description: m.description })),
  ];
  // Cuántos quiere de algo: el primero lo agrega y 0 lo quita.
  const setQty = (i: number, item: MealItem, qty: number) => {
    const { items } = pickOf(i);
    const next = { ...item, qty: Math.min(qty, MAX_MEAL_QTY) };
    const has = items.some((x) => keyOf(x) === keyOf(item));
    setPick(i, {
      items: qty < 1 ? items.filter((x) => keyOf(x) !== keyOf(item)) : has ? items.map((x) => (keyOf(x) === keyOf(item) ? next : x)) : [...items, next],
    });
  };
  // La persona con el menú abierto, una a la vez. Al registrar, la primera.
  const [choosing, setChoosing] = useState<number | null>(saved?.picks || !menu.length ? null : 0);
  const draft: Meal = { people, time, picks: Array.from({ length: people }, (_, i) => pickOf(i)) };
  const day = mealDay(draft);
  const nights = nightsBetween(r.checkIn, r.checkOut);

  async function send(meal: Meal | null) {
    if (busy) return;
    setBusy(meal ? "save" : "remove");
    setError("");
    try {
      const res = await api.admin.action({ code: r.code, action: "breakfast", meal });
      if (res.status === 401 || res.status === 403) return onAuthError();
      if (res.status !== 200)
        return setError(ERRORS[(res.data as { error?: string } | null)?.error ?? ""] ?? "No se pudo guardar el pedido. Inténtalo de nuevo.");
      await reload();
      toast(meal ? `Desayuno: ${mealText(meal)}` : "Desayuno quitado");
      onClose();
    } catch {
      setError("Sin conexión con el servidor. Inténtalo de nuevo.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Modal onClose={onClose} labelledBy="ml-title" className="m-auto w-[calc(100%-32px)] max-w-[600px] rounded-[26px] p-0">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const meal = cleanMeal(draft);
          if (meal) send(meal);
          else setError("Revisa las personas y la hora.");
        }}
      >
        <div className="flex flex-col gap-4 p-5 sm:p-6">
          <div className="flex items-start gap-3.5">
            <span aria-hidden="true" className="grid size-10 flex-none place-items-center rounded-full bg-canvas text-ink">
              <CoffeeIcon size={18} />
            </span>
            <div className="min-w-0 pt-1">
              <h2 id="ml-title" className="text-[18px] font-bold tracking-[-0.02em] text-ink">
                {`${saved ? "Editar" : "Registrar"} desayuno`}
              </h2>
              <p className="text-[13.5px] text-ink-muted">
                {`${r.guest.fullName} · ${cabinLabel(r.cabinTypeId, r.unit)} · ${fmtDate(r.checkIn)} → ${fmtDate(r.checkOut)}`}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Personas" hint={`La reserva es de ${plural(booked, "persona", "personas")}`}>
              {(p) => <Stepper id={p.id} describedBy={p["aria-describedby"]} value={people} onChange={setPeople} min={1} max={MAX_MEAL_PEOPLE} />}
            </Field>
            <Field label="Hora">
              {(p) => (
                <Combobox
                  id={p.id}
                  value={time}
                  onChange={(v) => {
                    setTime(v);
                    setError("");
                  }}
                  options={times.map((t) => ({ value: t, label: fmtTime(t) }))}
                  icon={<ClockIcon size={15} className="flex-none text-ink-muted" />}
                  searchable={false}
                  selectedFirst
                  // El mismo alto que el contador de personas.
                  className="h-[42px] pointer-coarse:h-11"
                />
              )}
            </Field>
          </div>

          <section aria-labelledby="ml-picks" className="flex flex-col gap-2">
            <h3 id="ml-picks" className="text-[13px] font-semibold text-ink">
              Qué quiere cada persona
            </h3>
            {!menu.length && (
              <p className="rounded-[14px] bg-warning-soft px-3 py-2.5 text-[12.5px] leading-relaxed text-warning">
                {"Aún no hay nada en el menú. "}
                {can(data.me.role, "rates") ? (
                  <Link href={paths.menu} onClick={onClose} className="font-semibold underline underline-offset-2">
                    Créalo en Desayunos
                  </Link>
                ) : (
                  "Lo crea un administrador en «Desayunos»."
                )}
                {" Mientras tanto, puedes escribir una nota."}
              </p>
            )}
            <ul className="flex flex-col gap-2">
              {Array.from({ length: people }, (_, i) => {
                const p = pickOf(i);
                return (
                  <PersonPick
                    key={i}
                    index={i}
                    pick={p}
                    options={optionsFor(p)}
                    open={choosing === i}
                    onOpen={(open) => setChoosing(open ? i : null)}
                    onQty={(item, qty) => setQty(i, item, qty)}
                    onNote={(note) => setPick(i, { note })}
                  />
                );
              })}
            </ul>
          </section>

          {day > 0 && (
            <div aria-live="polite" className="flex flex-col gap-1 rounded-[16px] bg-success-soft px-4 py-3 text-success">
              <p className="flex items-baseline justify-between gap-3 text-[14px] font-semibold">
                Para cobrarle al huésped
                <span className="text-[20px] tracking-[-0.02em] tabular-nums">{cop(day * nights)}</span>
              </p>
              {nights > 1 && <p className="text-[12.5px]">{`${cop(day)} por día × ${plural(nights, "noche", "noches")}`}</p>}
            </div>
          )}
          <p className="text-[13px] text-ink-muted">
            {`Vale para todos los días de la estadía. ${day > 0 ? "Este valor se cobra aparte: no se suma al total de la reserva" : "No cambia el valor de la reserva"} ni le llega un correo al huésped.`}
          </p>
          {error && <FieldError>{error}</FieldError>}
        </div>
        <div className="sticky bottom-0 z-10 flex flex-col-reverse gap-2 rounded-b-[26px] border-t border-line bg-[color-mix(in_srgb,var(--color-canvas)_70%,var(--color-paper))] px-5 py-3.5 sm:flex-row sm:items-center sm:px-6">
          {saved && (
            <Button
              variant="danger-ghost"
              icon={<TrashIcon size={14} />}
              loading={busy === "remove"}
              disabled={!!busy}
              onClick={() => send(null)}
              className="sm:mr-auto"
            >
              Quitar
            </Button>
          )}
          <Button onClick={onClose} className="sm:ml-auto">
            Cancelar
          </Button>
          <Button type="submit" variant="primary" loading={busy === "save"} disabled={!!busy} icon={<CheckIcon size={14} />}>
            Guardar desayuno
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// Una persona: lo que lleva pedido y su nota. Con «Elegir del menú» se abre aquí mismo el menú completo, a todo el ancho.
function PersonPick({
  index,
  pick,
  options,
  open,
  onOpen,
  onQty,
  onNote,
}: {
  index: number;
  pick: MealPick;
  options: Option[];
  open: boolean;
  onOpen: (open: boolean) => void;
  onQty: (item: MealItem, qty: number) => void;
  onNote: (note: string) => void;
}) {
  const who = personLabel(pick.who, index);
  const total = pickTotal(pick);
  const card = useRef<HTMLLIElement>(null);
  const [q, setQ] = useState("");
  const wasOpen = useRef(open);
  // Al abrir o cerrar el menú, el recuadro queda a la vista (abrir el de una persona cierra el de otra y mueve todo).
  useEffect(() => {
    if (wasOpen.current !== open) card.current?.scrollIntoView({ block: "nearest" });
    wasOpen.current = open;
  }, [open]);
  const toggle = () => {
    setQ("");
    onOpen(!open);
  };
  const shown = open
    ? options.filter((o) => norm(`${o.item.name} ${o.description}`).includes(norm(q.trim())))
    : pick.items.map((item) => ({ item, description: "" }));
  return (
    <li ref={card} className="flex scroll-mt-4 scroll-mb-24 flex-col gap-2.5 rounded-[18px] bg-canvas/70 p-3">
      <p className="flex min-w-0 items-center gap-2 text-[14px] font-semibold text-ink">
        <span aria-hidden="true" className="grid size-6 flex-none place-items-center rounded-full bg-ink/8 text-[12px] tabular-nums">
          {index + 1}
        </span>
        <span className="min-w-0 flex-1 truncate">{who}</span>
        {total > 0 && <span className="flex-none tabular-nums">{cop(total)}</span>}
      </p>
      {open && options.length > SEARCH_FROM && (
        <div className="relative">
          <SearchIcon size={15} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-muted" />
          <input
            type="search"
            aria-label={`Buscar en el menú para ${who}`}
            autoComplete="off"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            // Enter no guarda el desayuno.
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
            placeholder="Buscar en el menú…"
            className={`${adminInput} h-[42px] pl-10 pointer-coarse:h-11`}
          />
        </div>
      )}
      {shown.length > 0 && (
        <ul
          aria-label={open ? `Menú para ${who}` : `Lo que pidió ${who}`}
          className="flex flex-col divide-y divide-line overflow-hidden rounded-[14px] bg-paper ring-1 ring-line"
        >
          {shown.map(({ item, description }) => (
            <MenuRow key={keyOf(item)} item={item} description={description} who={who} onQty={(qty) => onQty(item, qty)} />
          ))}
        </ul>
      )}
      {open && !shown.length && <p className="px-1 py-3 text-center text-[13px] text-ink-muted">{`No hay nada con «${q.trim()}» en el menú.`}</p>}
      {options.length > 0 && (
        <Button
          size="sm"
          variant={open ? "primary" : "secondary"}
          aria-expanded={open}
          icon={open ? <CheckIcon size={14} /> : <PlusIcon size={14} />}
          onClick={toggle}
          className="w-full"
        >
          {open ? "Listo" : pick.items.length ? "Agregar más" : "Elegir del menú"}
        </Button>
      )}
      <input
        type="text"
        aria-label={`Nota de ${who}`}
        autoComplete="off"
        maxLength={MEAL_NOTE}
        value={pick.note}
        onChange={(e) => onNote(e.target.value)}
        placeholder="Nota: sin sal, alergias…"
        className={`${adminInput} h-[42px] pointer-coarse:h-11`}
      />
    </li>
  );
}

// Una cosa del menú con su cantidad. Mientras no se ha pedido, toda la fila es el botón de agregar.
function MenuRow({ item, description, who, onQty }: { item: MealItem; description: string; who: string; onQty: (qty: number) => void }) {
  const { name, price, qty } = item;
  const round = "grid size-9 flex-none place-items-center rounded-full transition-colors pointer-coarse:size-10";
  return (
    <li className={`relative flex items-center gap-3 py-2.5 pr-2.5 pl-3.5 transition-colors ${qty ? "bg-success-soft/50" : "hover:bg-ink/4"}`}>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold break-words text-ink">{name}</p>
        {description && <p className="text-[12.5px] leading-snug break-words text-ink-muted">{description}</p>}
        <p className="mt-0.5 text-[13px] text-ink-muted tabular-nums">
          {!price ? (
            "Sin costo"
          ) : qty > 1 ? (
            <>
              {`${qty} × ${cop(price)} = `}
              <span className="font-semibold text-ink">{cop(price * qty)}</span>
            </>
          ) : (
            cop(price)
          )}
        </p>
      </div>
      <div role="group" aria-label={`Cantidad de ${name} para ${who}`} className="flex flex-none items-center">
        {qty > 0 && (
          <>
            <button
              type="button"
              aria-label={qty > 1 ? `Un ${name} menos` : `Quitar ${name}`}
              onClick={() => onQty(qty - 1)}
              className={`${round} bg-paper ring-1 ring-line ring-inset hover:bg-ink/6 ${qty > 1 ? "text-ink" : "text-error"}`}
            >
              {qty > 1 ? <MinusIcon size={14} /> : <TrashIcon size={14} />}
            </button>
            <span aria-live="polite" className="min-w-9 text-center text-[15px] font-bold text-ink tabular-nums">
              {qty}
            </span>
          </>
        )}
        <button
          type="button"
          aria-label={qty ? `Un ${name} más` : `Agregar ${name}`}
          disabled={qty >= MAX_MEAL_QTY}
          onClick={() => onQty(qty + 1)}
          className={`${round} disabled:opacity-40 ${qty ? "bg-ink text-paper hover:bg-ink/85" : "bg-paper text-ink ring-1 ring-line ring-inset after:absolute after:inset-0"}`}
        >
          <PlusIcon size={14} />
        </button>
      </div>
    </li>
  );
}

// En la ficha: personas, hora, lo que pidió cada una y cuánto cobrar.
export function MealFact({ meal, nights }: { meal: Meal | null | undefined; nights: number }) {
  if (!meal) return <>No</>;
  const picks = mealPicks(meal);
  const charge = chargeText(mealDay(meal), nights);
  return (
    <>
      {mealText(meal)}
      {picks.length > 0 && (
        <ul className="mt-1 flex flex-col gap-0.5 text-[13px] font-medium">
          {picks.map((p, i) => (
            <li key={i}>
              <span className="text-ink/65">{`${personLabel(p.who, i)}: `}</span>
              {pickText(p) || "Sin elegir"}
              {pickTotal(p) > 0 && <span className="tabular-nums">{` · ${cop(pickTotal(p))}`}</span>}
              {p.note && <span className="text-ink/65">{` (${p.note})`}</span>}
            </li>
          ))}
        </ul>
      )}
      {charge && <span className="mt-1 block text-[13px] text-success tabular-nums">{`Por cobrar aparte: ${charge}`}</span>}
    </>
  );
}
