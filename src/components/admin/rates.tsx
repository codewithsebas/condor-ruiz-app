"use client";

import { useSearchParams } from "next/navigation";
import { useMemo, useRef, useState, type ReactNode } from "react";
import {
  CalendarIcon,
  CheckIcon,
  CloseIcon,
  HomeIcon,
  MoonIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  TagIcon,
  TrashIcon,
  WalletIcon,
} from "@/components/ui/icons";
import {
  MAX_DAY_RATES,
  cleanPersonRates,
  computeQuote,
  dayRateLabel,
  invalidDayRates,
  invalidPersonRates,
  nightlyRate,
  personSteps,
  rateFrom,
  seasonsClash,
  tierPrice,
} from "@/lib/booking";
import { api } from "@/lib/client/api";
import { MONTHS, WD_FULL, WD_MIN, addDays, cop, fmtDate, nightsBetween, parseISO, plural } from "@/lib/format";
import { monthAfter, monthsRange, weeksRange, yearRange, type PeriodKind } from "@/lib/periods";
import type { PersonRates, RateSeason, SeasonDayRate, SeasonInput } from "@/lib/types";
import { Combobox } from "@/components/ui/combobox";
import { useAdmin, useParam, useSetParams } from "@/components/admin/context";
import { MODULES } from "@/components/admin/routes";
import { RatesTable } from "@/components/admin/rates-table";
import { Paginator, usePaged } from "@/components/admin/paginator";
import { DatePicker, DateRangePicker } from "@/components/admin/date-picker";
import { adminInput } from "@/components/admin/shared";
import { Panel } from "@/components/admin/board";
import { useTip } from "@/components/ui/floating";
import {
  Badge,
  Button,
  Callout,
  Card,
  EmptyState,
  Field,
  FieldError,
  IconButton,
  Modal,
  ModalPresence,
  MoneyInput,
  Segmented,
  Stepper,
  enter,
  Switch,
  type Tone,
} from "@/components/admin/ui";

const pct = (v: number, base: number) => (base ? Math.round(((v - base) / base) * 100) : 0);
const diff = (v: number, base: number) => {
  const p = pct(v, base);
  return p === 0 ? "igual a la base" : `${p > 0 ? "+" : ""}${p} % sobre la base`;
};

function seasonState(s: RateSeason, today: string): { label: string; tone: Tone; order: number } {
  if (!s.activa) return { label: "Pausada", tone: "neutral", order: 3 };
  if (s.to < today) return { label: "Finalizada", tone: "neutral", order: 2 };
  if (s.from <= today) return { label: "Vigente ahora", tone: "success", order: 0 };
  return { label: `Empieza el ${fmtDate(s.from)}`, tone: "info", order: 1 };
}

type RatesTab = "tarifas" | "temporadas" | "simulador";
const RATES_TABS: { value: RatesTab; label: string; icon: ReactNode }[] = [
  { value: "tarifas", label: "Tarifas", icon: <TagIcon size={14} /> },
  { value: "temporadas", label: "Temporadas", icon: <CalendarIcon size={14} /> },
  { value: "simulador", label: "Simulador", icon: <WalletIcon size={14} /> },
];

export function RatesView() {
  const { data, today } = useAdmin();
  const params = useSearchParams();
  const setParams = useSetParams();
  const [tabP, setTab] = useParam<RatesTab>("vista", "tarifas");
  // Un enlace directo a una temporada abre esa pestaña debajo de su editor.
  const tab: RatesTab = params.get("temporada") ? "temporadas" : RATES_TABS.some((t) => t.value === tabP) ? tabP : "tarifas";
  const [filter, setFilter] = useParam<"vigentes" | "finalizadas" | "todas">("mostrar", "vigentes");
  const seasons = [...data.seasons].sort((a, b) => seasonState(a, today).order - seasonState(b, today).order || (a.from < b.from ? -1 : 1));
  const [cabinId, setCabinId] = useParam("cabana", "");
  const shown = seasons.filter(
    (s) => (filter === "todas" || (filter === "finalizadas" ? s.to < today : s.to >= today)) && (!cabinId || s.cabinTypeId === cabinId),
  );

  // El editor de temporadas se abre desde la URL: ?temporada=nueva o ?temporada=<id>.
  const seasonId = params.get("temporada");
  const first = data.cabinTypes[0];
  const found = seasonId && seasonId !== "nueva" ? data.seasons.find((x) => x.id === seasonId) : undefined;
  const editing: SeasonInput | null =
    seasonId === "nueva"
      ? {
          cabinTypeId: first?.id ?? "",
          nombre: "",
          from: "",
          to: "",
          precioPareja: first?.precioPareja ?? 0,
          personaAdicional: first?.personaAdicional ?? 0,
          preciosPersonas: first?.preciosPersonas ?? {},
          activa: true,
          dayRates: [],
        }
      : found
        ? { ...found }
        : null;
  const edit = (id: string) => setParams({ temporada: id });
  const paged = usePaged(shown, "temporadas", `${filter}|${cabinId}`);

  const live = data.seasons.filter((s) => s.activa && s.from <= today && s.to >= today);
  const next = data.seasons.filter((s) => s.activa && s.from > today).sort((a, b) => (a.from < b.from ? -1 : 1))[0];
  const counts = {
    vigentes: data.seasons.filter((s) => s.to >= today).length,
    finalizadas: data.seasons.filter((s) => s.to < today).length,
    todas: data.seasons.length,
  };

  return (
    <>
      <header {...enter(0)} className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-ink-muted">El precio de cada noche; las temporadas lo reemplazan en sus fechas</p>
          <h1 className="mt-1 text-[clamp(1.5rem,2.4vw,2rem)] leading-tight font-semibold tracking-[-0.025em] text-ink">{MODULES.tarifas.label}</h1>
        </div>
        <div data-tour="rates-tabs" className="flex flex-wrap items-center gap-2 rounded-full">
          <Segmented
            label="Secciones de tarifas"
            value={tab}
            onChange={setTab}
            options={RATES_TABS.map((t) => ({ ...t, count: t.value === "temporadas" ? counts.vigentes : undefined }))}
          />
          {tab === "temporadas" && (
            <Button variant="primary" icon={<PlusIcon size={14} />} onClick={() => edit("nueva")}>
              Nueva temporada
            </Button>
          )}
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div {...enter(1)} className="min-w-0 xl:col-span-5">
          <Tonight />
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:col-span-7">
          <Tile
            order={1.5}
            icon={<CalendarIcon size={15} />}
            label="Temporadas vigentes"
            value={live.length}
            hint={live.length ? live.map((s) => s.nombre).join(", ") : "hoy rige la tarifa base"}
          />
          <Tile
            order={2}
            icon={<TagIcon size={15} />}
            label="Próxima temporada"
            value={next ? next.nombre : "—"}
            hint={next ? `empieza el ${fmtDate(next.from)}` : "no hay temporadas programadas"}
            small
          />
        </div>
      </div>

      {tab === "tarifas" && (
        <div {...enter(2.5)}>
          <NextTwoWeeks />
        </div>
      )}

      {/* Oculta, no desmontada: cambiar de pestaña no borra los cambios sin guardar. */}
      <div className={tab === "tarifas" ? "" : "hidden"}>
        <RatesTable />
      </div>

      {tab === "simulador" && <Simulator />}

      {tab === "temporadas" && (
        <section aria-label="Temporadas" className="flex flex-col gap-3">
          {data.seasons.length > 0 && (
            <div role="search" aria-label="Filtrar temporadas" className="flex flex-wrap items-center gap-2">
              <div className="w-full sm:w-[220px]">
                <Combobox
                  value={cabinId}
                  onChange={setCabinId}
                  options={[{ value: "", label: "Todas las cabañas" }, ...data.cabinTypes.map((c) => ({ value: c.id, label: c.nombre }))]}
                  icon={<HomeIcon size={14} className="text-ink-muted" />}
                />
              </div>
              <Segmented
                label="Mostrar"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "vigentes", label: "Vigentes", count: counts.vigentes },
                  { value: "finalizadas", label: "Finalizadas", count: counts.finalizadas },
                  { value: "todas", label: "Todas", count: counts.todas },
                ]}
              />
              <p className="text-[12.5px] text-ink-muted sm:ml-auto">Dos temporadas activas de la misma cabaña no pueden cruzarse.</p>
            </div>
          )}
          {shown.length ? (
            <>
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
                {paged.rows.map((s) => (
                  <SeasonCard key={s.id} s={s} onEdit={() => edit(s.id)} />
                ))}
              </ul>
              <Paginator p={paged} noun="temporadas" className="rounded-[18px] bg-paper px-4 py-3 ring-1 ring-line" />
            </>
          ) : (
            <Panel id="rt-empty" title="Temporadas">
              <EmptyState
                compact
                icon={<CalendarIcon size={18} />}
                title={data.seasons.length ? "No hay temporadas con esos filtros" : "Aún no hay temporadas"}
                text={
                  data.seasons.length
                    ? undefined
                    : "Crea una temporada para cobrar distinto en fechas de alta demanda. Se aplica automáticamente al cotizar en el sitio."
                }
              />
            </Panel>
          )}
        </section>
      )}

      <ModalPresence>{editing && <SeasonEditor key={seasonId} initial={editing} onClose={() => setParams({ temporada: null })} />}</ModalPresence>
    </>
  );
}

/* ───────────── Resumen ───────────── */

// Tarjeta oscura: lo que cuesta esta noche cada cabaña (con temporada o precio por día, si aplica) frente a su base.
function Tonight() {
  const { data, today } = useAdmin();
  const cabins = data.cabinTypes.filter((c) => c.activa).sort((a, b) => a.sort - b.sort);
  return (
    <section aria-labelledby="rt-tonight" className="flex h-full flex-col gap-4 rounded-[22px] bg-ink p-6 text-paper">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="rt-tonight" className="text-[13px] font-medium text-paper/70">
            Precio de esta noche
          </h2>
          <p className="mt-0.5 text-[12px] text-paper/50">{fmtDate(today, true)}</p>
        </div>
        <span aria-hidden="true" className="grid size-9 place-items-center rounded-full bg-paper/10">
          <MoonIcon size={16} />
        </span>
      </div>
      <ul className="flex flex-col gap-3">
        {cabins.map((c) => {
          const n = nightlyRate(c, data.seasons, today);
          const base = rateFrom(c).price;
          return (
            <li key={c.id} className="flex items-end justify-between gap-3 border-t border-paper/15 pt-3 first:border-t-0 first:pt-0">
              <span className="min-w-0">
                <span className="block truncate text-[13px] text-paper/80">{c.nombre}</span>
                <span className="block truncate text-[11.5px] text-paper/50">
                  {n.season ? `Temporada: ${n.season.nombre}` : n.dayRate ? "Precio del día" : "Tarifa base"} · {`para ${n.fromGuests}`}
                </span>
              </span>
              <span className="flex flex-none flex-col items-end">
                <span className="text-[26px] leading-none font-semibold tracking-[-0.03em]">{cop(n.couple)}</span>
                {n.couple !== base && <span className="mt-1 text-[11.5px] text-paper/60">{diff(n.couple, base)}</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Tile({
  order,
  icon,
  label,
  value,
  hint,
  small = false,
}: {
  order: number;
  icon: ReactNode;
  label: string;
  value: ReactNode;
  hint: string;
  small?: boolean;
}) {
  return (
    <section {...enter(order)} aria-label={label} className="flex min-w-0 flex-col gap-3 rounded-[22px] bg-paper p-5 ring-1 ring-line ring-inset">
      <span className="flex items-center gap-2 text-[12.5px] font-medium text-ink-muted">
        <span aria-hidden="true" className="grid size-7 flex-none place-items-center rounded-full bg-panel text-ink ring-1 ring-line">
          {icon}
        </span>
        {label}
      </span>
      <p className={`truncate leading-tight font-semibold tracking-[-0.03em] text-ink ${small ? "text-[20px]" : "text-[28px]"}`}>{value}</p>
      <p className="mt-auto line-clamp-2 text-[12px] text-ink-subtle">{hint}</p>
    </section>
  );
}

// Precio de cada noche en las próximas dos semanas, por cabaña. El tono marca cuánto sube sobre la base (más fuerte,
// más caro); el valor va escrito en cada celda.
function NextTwoWeeks() {
  const { data, today } = useAdmin();
  const tip = useTip();
  const cabins = data.cabinTypes.filter((c) => c.activa).sort((a, b) => a.sort - b.sort);
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i));
  const rows = cabins.map((c) => {
    const base = rateFrom(c).price;
    return { c, base, nights: days.map((d) => ({ d, ...nightlyRate(c, data.seasons, d) })) };
  });
  const maxUp = Math.max(1, ...rows.flatMap((r) => r.nights.map((n) => n.couple / r.base - 1)));
  return (
    <Panel id="rt-14" title="Las próximas dos semanas" subtitle="Precio por noche en pareja; más intenso, más alto que la tarifa base">
      <div className="-mx-5 overflow-x-auto px-5">
        <table className="w-full min-w-[820px] border-separate border-spacing-[3px] text-center text-[11.5px]">
          <thead>
            <tr>
              <th scope="col" className="w-[150px] text-left font-medium text-ink-muted">
                <span className="sr-only">Cabaña</span>
              </th>
              {days.map((d, i) => {
                const date = parseISO(d);
                return (
                  <th key={d} scope="col" className={`pb-1 font-medium ${i === 0 ? "text-ink" : "text-ink-muted"}`}>
                    <span className="block text-[10.5px]">{i === 0 ? "Hoy" : WD_MIN[date.getUTCDay()]}</span>
                    <span className="block tabular-nums">{date.getUTCDate()}</span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.c.id}>
                <th scope="row" className="pr-2 text-left text-[12.5px] font-medium text-ink">
                  <span className="block truncate">{r.c.nombre}</span>
                  <span className="block text-[11px] font-normal text-ink-muted">{`base ${short(r.base)}`}</span>
                </th>
                {r.nights.map((n) => {
                  const up = Math.max(0, n.couple / r.base - 1);
                  const strength = up > 0 ? 0.18 + (up / maxUp) * 0.6 : 0;
                  return (
                    <td
                      key={n.d}
                      {...tip(() => (
                        <span>
                          <strong>{fmtDate(n.d)}</strong> · {cop(n.couple)}
                          {n.season ? ` · ${n.season.nombre}` : n.dayRate ? " · precio del día" : ""}
                        </span>
                      ))}
                      className="h-11 rounded-[10px] font-semibold text-ink tabular-nums ring-1 ring-line ring-inset"
                      style={{
                        background: strength
                          ? `color-mix(in srgb, var(--color-chart-a) ${Math.round(strength * 100)}%, var(--color-paper))`
                          : "var(--color-panel)",
                      }}
                    >
                      {short(n.couple)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

// $390 mil · $1,2 M
const short = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1).replace(".", ",")} M` : `$${Math.round(n / 1e3)}k`);

/* ───────────── Precio por cantidad de personas ───────────── */

// Precio por noche según cuántas personas se alojan, cuando no sube parejo. Muestra una fila por cada cantidad posible en la
// cabaña, desde la que se elija hasta su capacidad. Lo usan la tarifa base, las temporadas y los precios por día.
function PersonRatesEditor({
  value,
  max,
  couple,
  extra,
  error,
  onChange,
}: {
  value: PersonRates;
  max: number;
  couple: number;
  extra: number;
  error?: string;
  onChange: (r: PersonRates) => void;
}) {
  const steps = personSteps(value);
  const on = steps.length > 0;
  const from = steps[0] ?? Math.min(2, max);
  const guess = (n: number) => couple + Math.max(0, n - 2) * extra;
  // Conserva lo escrito; las filas nuevas arrancan con lo que costaría hoy.
  const rebuild = (start: number) => {
    const next: PersonRates = {};
    for (let n = start; n <= max; n++) next[n] = value[n] ?? guess(n);
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-3">
      <Switch
        checked={on}
        onChange={(v) => (v ? rebuild(from) : onChange({}))}
        label="Cobrar según la cantidad de personas"
        description={`Un precio por noche para cada cantidad, hasta ${plural(max, "persona", "personas")}.`}
      />
      {on && (
        <div className="flex flex-col gap-3 rounded-[18px] bg-canvas/60 p-3.5">
          <Field label="Desde" hint="Con menos personas se cobra esta primera fila.">
            {(p) => <Stepper id={p.id} describedBy={p["aria-describedby"]} value={from} onChange={rebuild} min={1} max={max} unit="personas" />}
          </Field>
          <div className="flex flex-col gap-3">
            {Array.from({ length: max - from + 1 }, (_, i) => from + i).map((n) => (
              <Field key={n} label={`Noche para ${plural(n, "persona", "personas")}`}>
                {(p) => (
                  <MoneyInput
                    id={p.id}
                    describedBy={p["aria-describedby"]}
                    invalid={!(value[n] > 0)}
                    value={value[n] ?? 0}
                    onChange={(price) => {
                      const next: PersonRates = {};
                      for (let k = from; k <= max; k++) next[k] = k === n ? price : (value[k] ?? guess(k));
                      onChange(next);
                    }}
                  />
                )}
              </Field>
            ))}
          </div>
          {error && <FieldError>{error}</FieldError>}
        </div>
      )}
    </div>
  );
}

/* ───────────── Temporadas ───────────── */

// Editar, pausar o activar y eliminar: los clics no abren el editor dos veces (la fila entera también lo abre).
function SeasonActions({ s, onEdit }: { s: RateSeason; onEdit: () => void }) {
  const { ask } = useAdmin();
  const toggle = () =>
    ask({
      title: s.activa ? "Pausar temporada" : "Activar temporada",
      text: s.activa
        ? `«${s.nombre}» deja de aplicarse: esas fechas vuelven al precio base.`
        : `«${s.nombre}» vuelve a aplicarse a las cotizaciones de esas fechas.`,
      okLabel: s.activa ? "Pausar" : "Activar",
      done: s.activa ? "Temporada pausada" : "Temporada activada",
      run: () => api.admin.updateSeason({ ...s, activa: !s.activa }),
    });
  const remove = () =>
    ask({
      title: "Eliminar temporada",
      text: `«${s.nombre}» se elimina. Las reservas ya hechas conservan su valor.`,
      okLabel: "Eliminar",
      danger: true,
      done: "Temporada eliminada",
      run: () => api.admin.deleteSeason(s.id),
    });
  return (
    <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
      <IconButton label={`Editar ${s.nombre}`} size="sm" variant="secondary" data-gesture="cancel" onClick={onEdit}>
        <PencilIcon size={15} />
      </IconButton>
      <IconButton label={s.activa ? `Pausar ${s.nombre}` : `Activar ${s.nombre}`} size="sm" variant="secondary" data-gesture="pay" onClick={toggle}>
        {s.activa ? <PauseIcon size={14} /> : <PlayIcon size={14} />}
      </IconButton>
      <IconButton label={`Eliminar ${s.nombre}`} size="sm" variant="danger-ghost" data-gesture="cancel" onClick={remove}>
        <TrashIcon size={15} />
      </IconButton>
    </div>
  );
}

// Datos de una temporada para su tarjeta.
function useSeasonView(s: RateSeason) {
  const { today, cabin } = useAdmin();
  const c = cabin(s.cabinTypeId);
  const from = rateFrom(s);
  return {
    st: seasonState(s, today),
    cabinName: c?.nombre ?? s.cabinTypeId,
    nights: plural(nightsBetween(s.from, s.to) + 1, "noche", "noches"),
    dates: `${fmtDate(s.from)} → ${fmtDate(s.to)}`,
    price: cop(from.price),
    priceHint: `para ${from.guests}${c ? ` · ${diff(from.price, rateFrom(c).price)}` : ""}`,
    days: (s.dayRates ?? []).map((r) => (
      <Badge key={dayRateLabel(r)} tone="info">
        {dayRateLabel(r)} · {cop(rateFrom(r).price)}
      </Badge>
    )),
  };
}

function SeasonCard({ s, onEdit }: { s: RateSeason; onEdit: () => void }) {
  const v = useSeasonView(s);
  return (
    <li
      className={`flex min-w-0 flex-col rounded-[22px] bg-paper ring-1 ring-inset ${v.st.order === 0 ? "ring-success/40" : "ring-line"} ${v.st.order >= 2 ? "opacity-70" : ""}`}
    >
      <button type="button" onClick={onEdit} className="flex min-w-0 flex-col gap-3 rounded-t-[22px] p-5 text-left transition-colors hover:bg-panel/60">
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold text-ink">{s.nombre}</span>
            <span className="block truncate text-[12px] text-ink-muted">{v.cabinName}</span>
          </span>
          <Badge tone={v.st.tone}>{v.st.label}</Badge>
        </span>
        <span className="flex items-end justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-[26px] leading-none font-semibold tracking-[-0.03em] text-ink">{v.price}</span>
            <span className="mt-1 block truncate text-[12px] text-ink-muted">{v.priceHint}</span>
          </span>
        </span>
        <span className="flex items-center gap-2 rounded-[14px] bg-panel px-3.5 py-2.5 text-[12.5px] text-ink ring-1 ring-line ring-inset">
          <CalendarIcon size={14} className="flex-none text-ink-muted" />
          <span className="min-w-0 flex-1 truncate">{v.dates}</span>
          <span className="flex-none text-ink-muted">{v.nights}</span>
        </span>
        {v.days.length > 0 && <span className="flex flex-wrap gap-1.5">{v.days}</span>}
      </button>
      <div className="mt-auto border-t border-line px-3 py-2">
        <SeasonActions s={s} onEdit={onEdit} />
      </div>
    </li>
  );
}

function SeasonEditor({ initial, onClose }: { initial: SeasonInput; onClose: () => void }) {
  const { data, setData, toast, today, onAuthError } = useAdmin();
  const [s, setS] = useState<SeasonInput>(initial);
  const [rules, setRules] = useState<DraftRule[]>((initial.dayRates ?? []).map((r) => ({ ...r, kind: r.dates.length ? "dates" : "weekdays" })));
  const [cabins, setCabins] = useState<string[]>(
    initial.id
      ? [initial.cabinTypeId]
      : data.cabinTypes
          .filter((c) => c.activa)
          .map((c) => c.id)
          .slice(0, 1),
  );
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (p: Partial<SeasonInput>) => {
    setS((x) => ({ ...x, ...p }));
    setError("");
  };
  const ref = data.cabinTypes.find((c) => c.id === (initial.id ? s.cabinTypeId : cabins[0]));
  const chosen = data.cabinTypes.filter((c) => cabins.includes(c.id));
  // La capacidad manda en las filas de precio: con varias cabañas, la mayor; cada una guarda solo las que le caben.
  const capacity = Math.max(...chosen.map((c) => c.maxPersonas), 1);
  const capacityNote = chosen.length > 1 && new Set(chosen.map((c) => c.maxPersonas)).size > 1;
  const hasTiers = personSteps(s.preciosPersonas).length > 0;
  // Mientras no se toquen los precios, una temporada nueva arranca con los de la cabaña elegida.
  const pricesTouched = useRef(!!initial.id);
  const setPrice = (p: Partial<SeasonInput>) => {
    pricesTouched.current = true;
    set(p);
  };
  const pickCabins = (next: string[]) => {
    setCabins(next);
    const c = data.cabinTypes.find((x) => x.id === next[0]);
    if (c && !pricesTouched.current) set({ precioPareja: c.precioPareja, personaAdicional: c.personaAdicional, preciosPersonas: c.preciosPersonas ?? {} });
  };

  // Cruces con otras temporadas activas de las mismas cabañas.
  const clash = s.activa && s.from && s.to ? data.seasons.filter((x) => x.id !== s.id && x.activa && cabins.includes(x.cabinTypeId) && seasonsClash(x, s)) : [];
  // Temporadas que quedan dentro de esta o que la contienen: se permiten y manda la más corta en sus noches.
  const nested =
    s.activa && s.from && s.to && !clash.length
      ? data.seasons.filter((x) => x.id !== s.id && x.activa && cabins.includes(x.cabinTypeId) && x.from <= s.to && s.from <= x.to)
      : [];
  const errs = {
    nombre: !s.nombre.trim() ? "Escribe un nombre, por ejemplo «Temporada alta de diciembre»." : "",
    cabins: !cabins.length ? "Elige al menos una cabaña." : "",
    dates: !s.from || !s.to ? "Elige la primera y la última noche." : "",
    price: !hasTiers && s.precioPareja <= 0 ? "La tarifa debe ser mayor que cero." : "",
    tiers: invalidPersonRates(s.preciosPersonas) ?? "",
    dayRates: s.from && s.to ? (invalidDayRates(rules.map(ruleOf), s.from, s.to) ?? "") : "",
  };
  const invalid = Object.values(errs).some(Boolean) || clash.length > 0;

  async function save() {
    setTried(true);
    if (invalid || busy) return;
    setBusy(true);
    try {
      let last: RateSeason[] | null = null;
      for (const id of cabins) {
        const max = data.cabinTypes.find((c) => c.id === id)?.maxPersonas;
        const body = {
          ...s,
          nombre: s.nombre.trim(),
          cabinTypeId: id,
          preciosPersonas: cleanPersonRates(s.preciosPersonas, max),
          dayRates: rules.map(ruleOf).map((r) => ({ ...r, preciosPersonas: cleanPersonRates(r.preciosPersonas, max) })),
        };
        const r = s.id ? await api.admin.updateSeason(body) : await api.admin.createSeason(body);
        if (r.status === 401 || r.status === 403) return onAuthError();
        if (r.status !== 200 || !Array.isArray(r.data)) {
          const f = (r.data as { fields?: Record<string, string> } | null)?.fields;
          setError(f ? Object.values(f)[0] : "No se pudo guardar la temporada.");
          if (last) setData((d) => ({ ...d, seasons: last! }));
          return;
        }
        last = r.data;
      }
      if (last) setData((d) => ({ ...d, seasons: last! }));
      toast(s.id ? "Temporada actualizada" : cabins.length > 1 ? `Temporada creada para ${plural(cabins.length, "cabaña", "cabañas")}` : "Temporada creada");
      onClose();
    } catch {
      setError("Error de conexión. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  const nights = s.from && s.to ? nightsBetween(s.from, s.to) + 1 : 0;

  return (
    <Modal onClose={onClose} labelledBy="se-title" initialFocus="#se-name" className="m-auto w-[calc(100%-32px)] max-w-[560px] rounded-[26px] p-0">
      <div className="flex max-h-[calc(100dvh-140px)] flex-col gap-4 overflow-y-auto p-5 sm:p-6">
        <div>
          <h2 id="se-title" className="text-[18px] font-bold tracking-[-0.02em] text-ink">
            {s.id ? "Editar temporada" : "Nueva temporada"}
          </h2>
          <p className="text-[13.5px] text-ink-muted">En estas noches se cobra este precio en lugar de la tarifa base.</p>
        </div>
        <Field label="Nombre" error={tried ? errs.nombre : undefined}>
          {(p) => (
            <input
              {...p}
              id="se-name"
              type="text"
              maxLength={80}
              value={s.nombre}
              onChange={(e) => set({ nombre: e.target.value })}
              placeholder="Temporada alta de fin de año"
              className={adminInput}
            />
          )}
        </Field>
        {s.id ? (
          <Field label="Cabaña">
            {(p) => (
              <Combobox
                id={p.id}
                value={s.cabinTypeId}
                onChange={(v) => {
                  set({ cabinTypeId: v });
                  pickCabins([v]);
                }}
                options={data.cabinTypes.map((c) => ({ value: c.id, label: c.nombre }))}
              />
            )}
          </Field>
        ) : (
          <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className="mb-1.5 text-[13px] font-semibold text-ink">Aplica a</legend>
            <div className="flex flex-wrap gap-2">
              {data.cabinTypes.map((c) => {
                const on = cabins.includes(c.id);
                return (
                  <label
                    key={c.id}
                    className={`flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-2 text-[13.5px] font-semibold transition-colors ${on ? "border-ink bg-paper text-ink" : "border-dashed border-line-strong text-ink-muted hover:text-ink"}`}
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => pickCabins(on ? cabins.filter((x) => x !== c.id) : [...cabins, c.id])}
                      className="size-4 accent-[var(--color-ink)]"
                    />
                    {c.nombre}
                  </label>
                );
              })}
            </div>
            {tried && errs.cabins && <FieldError>{errs.cabins}</FieldError>}
          </fieldset>
        )}
        <PeriodPicker
          from={s.from}
          to={s.to}
          min={s.id ? undefined : today}
          error={tried ? errs.dates : undefined}
          onChange={(r, suggested) => set({ ...r, ...(suggested && !s.nombre.trim() && { nombre: suggested }) })}
        />
        {nights > 0 && (
          <p className="-mt-2 text-[12.5px] text-ink-muted">
            {`${fmtDate(s.from)} → ${fmtDate(s.to)} · ${plural(nights, "noche", "noches")}: se cobra este precio a quien duerma en cualquiera de ellas.`}
          </p>
        )}
        {!hasTiers && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field
              label="Noche para 2"
              error={tried ? errs.price : undefined}
              hint={ref ? `Base ${cop(ref.precioPareja)} · ${diff(s.precioPareja, ref.precioPareja)}` : undefined}
            >
              {(p) => (
                <MoneyInput
                  id={p.id}
                  describedBy={p["aria-describedby"]}
                  invalid={!!p["aria-invalid"]}
                  value={s.precioPareja}
                  onChange={(n) => setPrice({ precioPareja: n })}
                />
              )}
            </Field>
            <Field label="Persona adicional" hint={ref ? `Base ${cop(ref.personaAdicional)}` : undefined}>
              {(p) => (
                <MoneyInput id={p.id} describedBy={p["aria-describedby"]} value={s.personaAdicional} onChange={(n) => setPrice({ personaAdicional: n })} />
              )}
            </Field>
          </div>
        )}
        <PersonRatesEditor
          value={s.preciosPersonas ?? {}}
          max={capacity}
          couple={s.precioPareja}
          extra={s.personaAdicional}
          error={errs.tiers || undefined}
          onChange={(preciosPersonas) => setPrice({ preciosPersonas })}
        />
        {capacityNote && (
          <p className="-mt-1 text-[12.5px] text-ink-muted">
            Cada cabaña guarda solo las filas de su capacidad: {chosen.map((c) => `${c.nombre} hasta ${c.maxPersonas}`).join(", ")}.
          </p>
        )}
        <DayRatesEditor
          season={s}
          capacity={capacity}
          rules={rules}
          onChange={(r) => {
            setRules(r);
            setError("");
          }}
          error={tried ? errs.dayRates : undefined}
        />
        <Switch
          checked={s.activa}
          onChange={(v) => set({ activa: v })}
          label="Activa"
          description="Si la pausas, se guarda pero no se aplica a las cotizaciones."
        />
        {clash.length > 0 && (
          <Callout tone="error" role="alert">
            Se cruza a medias con {clash.map((x) => `«${x.nombre}» (${fmtDate(x.from)} → ${fmtDate(x.to)})`).join(", ")} de la misma cabaña. Puede ir completa
            dentro de ella o fuera de sus fechas; si no, ajusta las fechas o pausa una de las dos.
          </Callout>
        )}
        {nested.length > 0 && (
          <Callout>
            {nested.map((x) => `«${x.nombre}» (${fmtDate(x.from)} → ${fmtDate(x.to)})`).join(", ")} {nested.length === 1 ? "se cruza" : "se cruzan"} con estas
            fechas. En las noches que comparten se cobra la temporada más corta.
          </Callout>
        )}
        {s.from && s.to && !clash.length && ref && !hasTiers && !personSteps(ref.preciosPersonas).length && s.precioPareja > 0 && (
          <Callout>
            Ejemplo: 2 noches para 2 personas en {ref.nombre} durante esta temporada = <strong>{cop(s.precioPareja * 2)}</strong> (con la tarifa base serían{" "}
            {cop(ref.precioPareja * 2)}).
          </Callout>
        )}
        {error && <FieldError>{error}</FieldError>}
      </div>
      <div className="sticky bottom-0 z-10 flex flex-col-reverse gap-2 rounded-b-[26px] border-t border-line bg-[color-mix(in_srgb,var(--color-canvas)_70%,var(--color-paper))] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" loading={busy} disabled={tried && invalid} icon={<CheckIcon size={14} />} onClick={save}>
          {s.id ? "Guardar cambios" : "Crear temporada"}
        </Button>
      </div>
    </Modal>
  );
}

/* ───────────── Periodo de la temporada ───────────── */

const PERIODS: { value: PeriodKind; label: string }[] = [
  { value: "days", label: "Días" },
  { value: "weeks", label: "Semanas" },
  { value: "months", label: "Meses" },
  { value: "year", label: "Año" },
];
const monthLabel = (iso: string) => {
  const [y, m] = iso.split("-").map(Number);
  return `${MONTHS[m - 1][0].toUpperCase()}${MONTHS[m - 1].slice(1)} ${y}`;
};

// Las noches de la temporada por días (calendario), por semanas (desde una noche), por meses completos o por un año
// entero. Todas terminan en una primera y una última noche: el resto del editor no cambia. `suggested`: un nombre para
// la temporada cuando se elige un año o unos meses («Año 2027», «Enero a marzo 2027»).
function PeriodPicker({
  from,
  to,
  min,
  error,
  onChange,
}: {
  from: string;
  to: string;
  min?: string;
  error?: string;
  onChange: (r: { from: string; to: string }, suggested?: string) => void;
}) {
  const { today } = useAdmin();
  const [kind, setKind] = useState<PeriodKind>("days");
  const [weekFrom, setWeekFrom] = useState(from || min || today);
  const [weeks, setWeeks] = useState(from && to ? Math.max(1, Math.round((nightsBetween(from, to) + 1) / 7)) : 1);
  const [month, setMonth] = useState(monthAfter(from || min || today, 0));
  const [months, setMonths] = useState(1);
  const thisYear = Number((min || today).slice(0, 4));
  const [year, setYear] = useState(from ? Math.max(Number(from.slice(0, 4)), thisYear) : thisYear + 1);

  const firstMonth = monthAfter(min || today, 0);
  const monthOptions = Array.from({ length: 24 }, (_, i) => monthAfter(firstMonth, i)).map((m) => ({ value: m, label: monthLabel(m) }));
  const monthsName = (m: string, n: number) => {
    const last = monthAfter(m, n - 1);
    const name = (iso: string) => MONTHS[Number(iso.slice(5, 7)) - 1];
    const y = last.slice(0, 4);
    return n === 1 ? monthLabel(m) : `${monthLabel(m).replace(/ \d+$/, m.slice(0, 4) === y ? "" : ` ${m.slice(0, 4)}`)} a ${name(last)} ${y}`;
  };

  const apply = (k: PeriodKind, v: { weekFrom?: string; weeks?: number; month?: string; months?: number; year?: number } = {}) => {
    const wf = v.weekFrom ?? weekFrom;
    const wn = v.weeks ?? weeks;
    const mo = v.month ?? month;
    const mn = v.months ?? months;
    const yr = v.year ?? year;
    if (k === "weeks") onChange(weeksRange(wf, wn));
    if (k === "months") onChange(monthsRange(mo, mn), monthsName(mo, mn));
    if (k === "year") onChange(yearRange(yr, min), `Año ${yr}`);
  };

  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="mb-1.5 text-[13px] font-semibold text-ink">Noches que cubre</legend>
      <Segmented
        label="Elegir por"
        size="sm"
        value={kind}
        onChange={(k) => {
          setKind(k);
          apply(k);
        }}
        options={PERIODS}
        className="self-start"
      />
      {kind === "days" && (
        <Field label="Primera y última noche" error={error}>
          {(p) => (
            <DateRangePicker
              id={p.id}
              describedBy={p["aria-describedby"]}
              invalid={!!p["aria-invalid"]}
              mode="days"
              from={from || null}
              to={to || null}
              min={min}
              onChange={(f, t) => onChange({ from: f ?? "", to: t ?? "" })}
            />
          )}
        </Field>
      )}
      {kind === "weeks" && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Desde la noche del" error={error}>
            {(p) => (
              <DatePicker
                id={p.id}
                describedBy={p["aria-describedby"]}
                invalid={!!p["aria-invalid"]}
                value={weekFrom}
                min={min}
                clearable={false}
                onChange={(v) => {
                  if (!v) return;
                  setWeekFrom(v);
                  apply("weeks", { weekFrom: v });
                }}
              />
            )}
          </Field>
          <Field label="Semanas">
            {(p) => (
              <Stepper
                id={p.id}
                value={weeks}
                min={1}
                max={52}
                unit={weeks === 1 ? "semana" : "semanas"}
                onChange={(n) => {
                  setWeeks(n);
                  apply("weeks", { weeks: n });
                }}
              />
            )}
          </Field>
        </div>
      )}
      {kind === "months" && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Desde" error={error}>
            {(p) => (
              <Combobox
                id={p.id}
                value={month}
                options={monthOptions}
                onChange={(v) => {
                  setMonth(v);
                  apply("months", { month: v });
                }}
              />
            )}
          </Field>
          <Field label="Meses">
            {(p) => (
              <Stepper
                id={p.id}
                value={months}
                min={1}
                max={12}
                unit={months === 1 ? "mes" : "meses"}
                onChange={(n) => {
                  setMonths(n);
                  apply("months", { months: n });
                }}
              />
            )}
          </Field>
        </div>
      )}
      {kind === "year" && (
        <div className="flex flex-col gap-1.5">
          <Segmented
            label="Año completo"
            value={String(year)}
            onChange={(v) => {
              setYear(Number(v));
              apply("year", { year: Number(v) });
            }}
            options={[thisYear, thisYear + 1, thisYear + 2].map((y) => ({ value: String(y), label: String(y) }))}
            className="self-start"
          />
          {year === thisYear && min && <p className="text-[12.5px] text-ink-muted">El año ya empezó: va desde hoy hasta el 31 de diciembre.</p>}
          {error && <FieldError>{error}</FieldError>}
        </div>
      )}
    </fieldset>
  );
}

/* ───────────── Precios por día ───────────── */

// En el editor cada regla recuerda si es de días de la semana o de fechas (vacía, no se sabría).
type DraftRule = SeasonDayRate & { kind: "weekdays" | "dates" };
const ruleOf = ({ kind, ...r }: DraftRule): SeasonDayRate => (kind === "dates" ? { ...r, weekdays: [] } : { ...r, dates: [] });
const WEEK = [1, 2, 3, 4, 5, 6, 0]; // la semana empieza el lunes

// Dentro de la temporada, unas noches de la semana o unas fechas puntuales se cobran distinto. Una fecha puntual gana
// sobre un día de la semana; las demás noches se cobran con el precio de la temporada.
function DayRatesEditor({
  season,
  capacity,
  rules,
  onChange,
  error,
}: {
  season: Pick<SeasonInput, "precioPareja" | "personaAdicional" | "preciosPersonas" | "from" | "to">;
  capacity: number;
  rules: DraftRule[];
  onChange: (r: DraftRule[]) => void;
  error?: string;
}) {
  const update = (i: number, p: Partial<DraftRule>) => onChange(rules.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const add = (kind: DraftRule["kind"]) =>
    onChange([
      ...rules,
      {
        kind,
        weekdays: [],
        dates: [],
        precioPareja: season.precioPareja,
        personaAdicional: season.personaAdicional,
        preciosPersonas: season.preciosPersonas ?? {},
      },
    ]);
  const takenDays = (i: number) => new Set(rules.flatMap((r, j) => (j !== i && r.kind === "weekdays" ? r.weekdays : [])));
  const takenDates = (i: number) => new Set(rules.flatMap((r, j) => (j !== i && r.kind === "dates" ? r.dates : [])));
  const full = rules.length >= MAX_DAY_RATES;

  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <div>
        <legend className="text-[13px] font-semibold text-ink">Precios por día (opcional)</legend>
        <p className="text-[12.5px] text-ink-muted">
          Cobra distinto ciertas noches de la temporada: por ejemplo, viernes y sábado, o el 24 y el 31 de diciembre. Una fecha puntual gana sobre un día de la
          semana.
        </p>
      </div>
      {rules.map((r, i) => {
        const days = takenDays(i);
        const dates = takenDates(i);
        return (
          <div key={i} className="flex flex-col gap-3 rounded-[18px] bg-canvas/60 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-semibold text-ink">{r.kind === "weekdays" ? "Noches de la semana" : "Fechas puntuales"}</p>
              <IconButton label="Quitar este precio por día" size="sm" variant="danger-ghost" onClick={() => onChange(rules.filter((_, j) => j !== i))}>
                <TrashIcon size={14} />
              </IconButton>
            </div>
            {r.kind === "weekdays" ? (
              <div role="group" aria-label="Noches de la semana" className="flex flex-wrap gap-1.5">
                {WEEK.map((d) => {
                  const on = r.weekdays.includes(d);
                  const used = days.has(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={on}
                      aria-label={WD_FULL[d]}
                      title={used ? `${WD_FULL[d]} ya tiene otro precio` : WD_FULL[d]}
                      disabled={used}
                      onClick={() => update(i, { weekdays: on ? r.weekdays.filter((x) => x !== d) : [...r.weekdays, d] })}
                      className={`grid size-9 place-items-center rounded-full text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${on ? "bg-ink text-paper" : "border border-line-strong text-ink-muted hover:not-disabled:text-ink"}`}
                    >
                      {WD_MIN[d]}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {r.dates.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5">
                    {[...r.dates].sort().map((d) => (
                      <li key={d} className="flex items-center gap-1 rounded-full bg-paper py-1 pr-1 pl-3 text-[13px] font-semibold text-ink">
                        {fmtDate(d, true)}
                        <IconButton label={`Quitar ${fmtDate(d, true)}`} size="sm" onClick={() => update(i, { dates: r.dates.filter((x) => x !== d) })}>
                          <CloseIcon size={13} />
                        </IconButton>
                      </li>
                    ))}
                  </ul>
                )}
                {season.from && season.to ? (
                  <DatePicker
                    value={null}
                    min={season.from}
                    max={season.to}
                    disabled={(iso) => dates.has(iso) || r.dates.includes(iso)}
                    placeholder="Agregar una fecha"
                    onChange={(iso) => iso && update(i, { dates: [...r.dates, iso] })}
                  />
                ) : (
                  <p className="text-[12.5px] text-ink-muted">Elige primero las noches de la temporada.</p>
                )}
              </div>
            )}
            {!personSteps(r.preciosPersonas).length && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Noche para 2" hint={`Temporada ${cop(season.precioPareja)}`}>
                  {(p) => <MoneyInput id={p.id} describedBy={p["aria-describedby"]} value={r.precioPareja} onChange={(n) => update(i, { precioPareja: n })} />}
                </Field>
                {capacity > 2 && (
                  <Field label="Persona adicional" hint={`Temporada ${cop(season.personaAdicional)}`}>
                    {(p) => (
                      <MoneyInput
                        id={p.id}
                        describedBy={p["aria-describedby"]}
                        value={r.personaAdicional}
                        onChange={(n) => update(i, { personaAdicional: n })}
                      />
                    )}
                  </Field>
                )}
              </div>
            )}
            <PersonRatesEditor
              value={r.preciosPersonas ?? {}}
              max={capacity}
              couple={r.precioPareja}
              extra={r.personaAdicional}
              onChange={(preciosPersonas) => update(i, { preciosPersonas })}
            />
          </div>
        );
      })}
      {error && <FieldError>{error}</FieldError>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" icon={<PlusIcon size={13} />} disabled={full} onClick={() => add("weekdays")}>
          Días de la semana
        </Button>
        <Button size="sm" icon={<PlusIcon size={13} />} disabled={full} onClick={() => add("dates")}>
          Fechas puntuales
        </Button>
      </div>
    </fieldset>
  );
}

/* ───────────── Simulador ───────────── */

// Responde «¿cuánto pagaría un huésped?» con las tarifas y temporadas actuales, noche a noche.
function Simulator() {
  const { data, today } = useAdmin();
  const active = data.cabinTypes.filter((c) => c.activa);
  const [cabinId, setCabinId] = useState(active[0]?.id ?? "");
  const [range, setRange] = useState<{ from: string | null; to: string | null }>({ from: addDays(today, 7), to: addDays(today, 9) });
  const [wanted, setGuests] = useState(2);
  const c = data.cabinTypes.find((x) => x.id === cabinId);
  // Al pasar a una cabaña más pequeña no se cotiza por encima de su capacidad.
  const guests = Math.min(wanted, c?.maxPersonas ?? wanted);
  const pct = data.site.settings.depositPct;
  const minPeople = personSteps(c?.preciosPersonas)[0];

  // Cada renglón es lo que vale una noche para estos huéspedes y de dónde sale; la suma de los renglones es el total.
  const result = useMemo(() => {
    if (!c || !range.from || !range.to || range.to <= range.from) return null;
    const q = computeQuote(c, range.from, range.to, guests, data.seasons, pct);
    const weekend = (c.dayRates ?? []).find((r) => r.weekdays.length);
    const weekdaysLabel = weekend ? dayRateLabel({ ...weekend, weekdays: WEEK.filter((d) => !weekend.weekdays.includes(d)), dates: [] }) : "";
    const extra = Math.max(0, guests - 2);
    const groups = new Map<string, { label: string; nights: number; price: number; detail: string }>();
    for (let d = range.from; d < range.to; d = addDays(d, 1)) {
      const r = nightlyRate(c, data.seasons, d);
      const key = `${r.season?.id ?? "base"}|${r.dayRate ? dayRateLabel(r.dayRate) : ""}`;
      const label = r.season
        ? r.dayRate
          ? `${r.season.nombre} · ${dayRateLabel(r.dayRate)}`
          : r.season.nombre
        : r.dayRate
          ? `Tarifa base · ${dayRateLabel(r.dayRate)}`
          : weekdaysLabel
            ? `Tarifa base · ${weekdaysLabel}`
            : "Tarifa base";
      const step = r.tiers ? ([...personSteps(r.tiers)].reverse().find((n) => n <= guests) ?? personSteps(r.tiers)[0]) : 0;
      const price = r.tiers ? tierPrice(r.tiers, guests) : r.couple + extra * r.extra;
      const detail = r.tiers
        ? step === guests
          ? `para ${plural(guests, "persona", "personas")}`
          : `tarifa de ${plural(step, "persona", "personas")}`
        : extra && r.extra
          ? `pareja ${cop(r.couple)} + ${plural(extra, "adicional", "adicionales")} × ${cop(r.extra)}`
          : "para 2 personas";
      const g = groups.get(key) ?? { label, nights: 0, price, detail };
      g.nights++;
      groups.set(key, g);
    }
    return { q, groups: [...groups.values()] };
  }, [c, range, guests, data.seasons, pct]);

  if (!active.length) return null;
  return (
    <Card aria-label="Simulador de precio" className="flex flex-col gap-4 p-4 sm:p-5">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_1.4fr_auto]">
        <Field label="Cabaña">
          {(p) => <Combobox id={p.id} value={cabinId} onChange={setCabinId} options={active.map((x) => ({ value: x.id, label: x.nombre }))} />}
        </Field>
        <Field label="Fechas">
          {(p) => <DateRangePicker id={p.id} mode="nights" from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} clearable={false} />}
        </Field>
        <Field label="Huéspedes">{(p) => <Stepper id={p.id} value={guests} onChange={setGuests} min={1} max={c?.maxPersonas ?? 12} />}</Field>
        {minPeople && guests < minPeople && (
          <p className="-mt-1 text-[12.5px] text-ink-muted md:col-span-3">{`${c?.nombre} cobra desde ${plural(minPeople, "persona", "personas")}: con ${guests} se cobra la tarifa de ${minPeople}.`}</p>
        )}
      </div>
      {result ? (
        <div className="grid grid-cols-1 gap-4 rounded-[18px] bg-paper p-4 ring-1 ring-line md:grid-cols-[1fr_auto]">
          <ul className="flex flex-col gap-1.5 text-[13.5px]">
            {result.groups.map((g) => (
              <li key={g.label} data-sim-line className="flex flex-wrap justify-between gap-x-4">
                <span className="text-ink">
                  {plural(g.nights, "noche", "noches")} × {cop(g.price)}{" "}
                  <span className="text-ink-muted">
                    · {g.label} · {g.detail}
                  </span>
                </span>
                <span className="font-semibold text-ink tabular-nums">{cop(g.nights * g.price)}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-col items-start gap-0.5 border-t border-line pt-3 md:items-end md:border-t-0 md:border-l md:pt-0 md:pl-5">
            <span className="text-[12.5px] text-ink-muted">Total</span>
            <strong className="text-[24px] font-bold tracking-[-0.025em] text-ink tabular-nums">{cop(result.q.total)}</strong>
            <span className="text-[12.5px] text-ink-muted">
              Abono {data.site.settings.depositPct} %: {cop(result.q.deposit)}
            </span>
          </div>
        </div>
      ) : (
        <p className="text-[13px] text-ink-muted">Elige una cabaña y las fechas de llegada y salida.</p>
      )}
    </Card>
  );
}
