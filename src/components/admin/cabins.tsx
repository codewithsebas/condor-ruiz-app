"use client";

import {
  ACTIVE_STATUSES,
  BLOCKING_STATUSES,
  cleanUnitLabels,
  cleanUnitNames,
  cleanUnitsOffWeb,
  invalidUnitLabels,
  invalidUnitNames,
  personRatesText,
  personSteps,
  rateFrom,
  unitLabel,
  unitName,
} from "@/lib/booking";
import { paymentsOf, recordsByCode } from "@/lib/admin-metrics";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import {
  BathIcon,
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  CheckIcon,
  CloseIcon,
  HomeIcon,
  ImageIcon,
  PencilIcon,
  PlusIcon,
  StarOutlineIcon,
  TagIcon,
  TrashIcon,
  UploadIcon,
  UsersIcon,
} from "@/components/ui/icons";
import { api } from "@/lib/client/api";
import { isMockApi } from "@/lib/config";
import { addDays, cop, nightsBetween, plural } from "@/lib/format";
import { imageSize, resizeImage } from "@/lib/client/image-resize";
import { CABIN_PHOTO } from "@/lib/site";
import type { CabinInput, PersonRates, CabinType } from "@/lib/types";
import { useAdmin } from "@/components/admin/context";
import { CabinBathrooms, cabinBathroomAlerts } from "@/components/admin/bathrooms";
import { MODULES, paths } from "@/components/admin/routes";
import { useRouteParam } from "@/components/admin/route-param";
import { adminInput } from "@/components/admin/shared";
import { themeStyle } from "@/components/admin/theme";
import { Panel, money } from "@/components/admin/board";
import {
  Badge,
  Button,
  Callout,
  Card,
  CardHeader,
  EmptyState,
  Field,
  FieldError,
  IconButton,
  MoneyInput,
  PageHeader,
  SaveBar,
  Spinner,
  Stepper,
  Switch,
  SwitchButton,
  buttonClass,
  enter,
} from "@/components/admin/ui";

const SUGGESTED = [
  "Cama doble",
  "Dos camas dobles",
  "Cama doble y camarote",
  "Baño privado con agua caliente",
  "Balcón con vista a la montaña",
  "TV de pantalla plana",
  "Wifi",
  "Desayuno americano",
  "Vista al Nevado",
  "Cerca del parque infantil",
  "Pet friendly",
];

/* ───────────── Listado ───────────── */

export function CabinList() {
  const { data, ask, setData, toast, onAuthError, today } = useAdmin();
  const cabins = data.cabinTypes;
  const count = (id: string) => data.reservations.filter((r) => r.cabinTypeId === id).length;

  const toInput = (c: CabinType): CabinInput => ({
    nombre: c.nombre,
    descripcion: c.descripcion,
    caracteristicas: c.caracteristicas,
    badge: c.badge,
    maxPersonas: c.maxPersonas,
    units: c.units,
    precioPareja: c.precioPareja,
    personaAdicional: c.personaAdicional,
    activa: c.activa,
  });
  const toggle = (c: CabinType) =>
    ask({
      title: c.activa ? "Desactivar cabaña" : "Activar cabaña",
      text: c.activa
        ? `${c.nombre} deja de mostrarse en el sitio y no se puede reservar. Las reservas existentes no cambian.`
        : `${c.nombre} vuelve a mostrarse en el sitio y se puede reservar.`,
      okLabel: c.activa ? "Desactivar" : "Activar",
      danger: c.activa,
      done: c.activa ? "Cabaña desactivada" : "Cabaña activada",
      run: () => api.admin.updateCabin({ ...toInput(c), id: c.id, activa: !c.activa }),
    });
  const move = async (i: number, d: number) => {
    const order = cabins.map((c) => c.id);
    [order[i], order[i + d]] = [order[i + d], order[i]];
    setData((x) => ({ ...x, cabinTypes: order.map((id) => x.cabinTypes.find((c) => c.id === id)!) }));
    try {
      const r = await api.admin.reorderCabins(order);
      if (r.status === 401 || r.status === 403) return onAuthError();
      if (r.status !== 200 || !r.data) throw 0;
      setData((x) => ({ ...x, cabinTypes: r.data! }));
    } catch {
      toast("No se pudo cambiar el orden", "error");
    }
  };
  const remove = (c: CabinType) =>
    ask({
      title: "Eliminar cabaña",
      text: `${c.nombre} se elimina con sus fotos, temporadas y bloqueos. Esta acción no se puede deshacer.`,
      okLabel: "Eliminar cabaña",
      danger: true,
      done: "Cabaña eliminada",
      run: () => api.admin.deleteCabin(c.id),
    });

  // Cifras de cada cabaña: ocupación de los próximos 30 días, lo cobrado este mes y las próximas llegadas.
  const end = addDays(today, 30);
  const monthStart = today.slice(0, 8) + "01";
  const records = recordsByCode(data.payments);
  const statsOf = (c: CabinType) => {
    const own = data.reservations.filter((r) => r.cabinTypeId === c.id);
    let busy = 0;
    for (const r of own) {
      if (!BLOCKING_STATUSES.includes(r.status)) continue;
      const a = r.checkIn > today ? r.checkIn : today;
      const z = r.checkOut < end ? r.checkOut : end;
      if (z > a) busy += nightsBetween(a, z);
    }
    const occ = c.units ? Math.min(100, Math.round((busy / (c.units * 30)) * 100)) : 0;
    const month = own.flatMap((r) => paymentsOf(r, records.get(r.code))).reduce((s, p) => (p.date >= monthStart && p.date <= today ? s + p.amount : s), 0);
    const upcoming = own.filter((r) => r.checkIn >= today && ACTIVE_STATUSES.includes(r.status)).length;
    return { occ, month, upcoming };
  };
  const active = cabins.filter((c) => c.activa);
  const units = active.reduce((n, c) => n + c.units, 0);
  const beds = active.reduce((n, c) => n + c.units * c.maxPersonas, 0);
  const prices = active.map((c) => rateFrom(c).price);

  return (
    <>
      <header {...enter(0)} className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-ink-muted">Lo que ves aquí es lo que se ofrece en el sitio, en el mismo orden</p>
          <h1 className="mt-1 text-[clamp(1.5rem,2.4vw,2rem)] leading-tight font-semibold tracking-[-0.025em] text-ink">{MODULES.cabanas.label}</h1>
        </div>
        <Link href={paths.nuevaCabana} data-tour="new-cabin" className={buttonClass("primary")}>
          <PlusIcon size={14} />
          Nueva cabaña
        </Link>
      </header>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section {...enter(1)} aria-label="Inventario" className="flex flex-col gap-4 rounded-[22px] bg-ink p-6 text-paper xl:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-[13px] font-medium text-paper/70">Cabañas para reservar</h2>
            <span aria-hidden="true" className="grid size-9 place-items-center rounded-full bg-paper/10">
              <HomeIcon size={16} />
            </span>
          </div>
          <p className="flex items-baseline gap-2">
            <span className="text-[56px] leading-none font-semibold tracking-[-0.04em]">{units}</span>
            <span className="text-[15px] text-paper/60">{`en ${plural(active.length, "tipo", "tipos")}`}</span>
          </p>
          <dl className="mt-auto grid grid-cols-3 gap-3">
            {[
              { k: "Personas a la vez", v: String(beds) },
              { k: "Tipos inactivos", v: String(cabins.length - active.length) },
              { k: "Fotos", v: String(cabins.reduce((n, c) => n + c.fotos.length, 0)) },
            ].map((x) => (
              <div key={x.k} className="min-w-0 border-l border-paper/15 pl-3">
                <dt className="text-[12px] leading-tight text-paper/60">{x.k}</dt>
                <dd className="mt-1 text-[18px] font-semibold">{x.v}</dd>
              </div>
            ))}
          </dl>
        </section>
        <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:col-span-7">
          <Tile
            order={1.5}
            icon={<TagIcon size={15} />}
            label="Precio base por noche"
            value={
              prices.length
                ? Math.min(...prices) === Math.max(...prices)
                  ? cop(prices[0])
                  : `${money(Math.min(...prices))} a ${money(Math.max(...prices))}`
                : "—"
            }
            hint="de la más económica a la más cara"
          />
          <Tile
            order={2}
            icon={<UsersIcon size={15} />}
            label="Reservas en todas las cabañas"
            value={String(data.reservations.length)}
            hint={plural(
              data.reservations.filter((r) => r.checkIn >= today && ACTIVE_STATUSES.includes(r.status)).length,
              "llegada próxima",
              "llegadas próximas",
            )}
          />
        </div>
      </div>

      {cabins.length ? (
        <ol className="flex flex-col gap-3">
          {cabins.map((c, i) => {
            const n = count(c.id);
            const st = statsOf(c);
            const bathAlerts = cabinBathroomAlerts(data, c.id, today);
            return (
              <li
                key={c.id}
                {...enter(3 + i * 0.5)}
                className={`grid min-w-0 grid-cols-1 overflow-hidden rounded-[22px] bg-paper ring-1 ring-line ring-inset md:grid-cols-[280px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)_260px] ${c.activa ? "" : "opacity-75"}`}
              >
                {/* Foto con el orden en el sitio y el estado. */}
                <div className="relative aspect-[16/10] bg-panel md:aspect-auto md:min-h-[220px]">
                  {c.fotos[0] ? (
                    <Image src={c.fotos[0]} alt={c.nombre} fill sizes="(min-width: 768px) 320px, 100vw" className="object-cover" />
                  ) : (
                    <div className="absolute inset-0 grid place-items-center text-ink-muted">
                      <span className="flex flex-col items-center gap-1 text-[13px]">
                        <ImageIcon size={20} className="opacity-60" />
                        Sin fotos
                      </span>
                    </div>
                  )}
                  <span className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                    <span
                      className="grid size-7 place-items-center rounded-full bg-ink text-[12px] font-semibold text-paper shadow-panel"
                      title="Orden en el sitio"
                    >
                      {i + 1}
                    </span>
                    <Badge tone={c.activa ? "success" : "neutral"} className="shadow-panel">
                      {c.activa ? "Activa" : "Inactiva"}
                    </Badge>
                    {/* La etiqueta de la cabaña, como en el sitio. */}
                    {c.badge && (
                      <span className="inline-flex items-center rounded-full bg-paper px-2.5 py-0.5 text-[12px] leading-[1.5] font-semibold whitespace-nowrap text-ink shadow-panel">
                        {c.badge}
                      </span>
                    )}
                  </span>
                </div>

                <div className="flex min-w-0 flex-col gap-3 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-[17px] leading-tight font-semibold tracking-[-0.01em] text-ink">{c.nombre}</h2>
                      {c.descripcion && <p className="mt-1 line-clamp-2 text-[12.5px] text-ink-muted">{c.descripcion}</p>}
                    </div>
                    <span className="flex flex-none flex-col items-end">
                      <span className="text-[20px] leading-none font-semibold tracking-[-0.02em] text-ink">{cop(rateFrom(c).price)}</span>
                      <span className="mt-1 text-[11.5px] text-ink-muted">{`noche para ${rateFrom(c).guests}`}</span>
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[12px]">
                    <span className="rounded-full bg-panel px-2.5 py-1 text-ink ring-1 ring-line ring-inset">{`Hasta ${plural(c.maxPersonas, "persona", "personas")}`}</span>
                    <span className="rounded-full bg-panel px-2.5 py-1 text-ink ring-1 ring-line ring-inset">
                      {`${plural(c.units, "unidad", "unidades")}: ${Array.from({ length: c.units }, (_, k) => unitName(c, k + 1) || unitLabel(c, k + 1)).join(", ") || "ninguna"}`}
                    </span>
                    <span className="rounded-full bg-panel px-2.5 py-1 text-ink-muted ring-1 ring-line ring-inset">
                      {`${plural(c.fotos.length, "foto", "fotos")} · ${plural(c.caracteristicas.length, "característica", "características")}`}
                    </span>
                  </div>
                  {c.caracteristicas.length > 0 && <p className="line-clamp-1 text-[12px] text-ink-subtle">{c.caracteristicas.join(" · ")}</p>}
                  {bathAlerts.length > 0 && (
                    <p className="flex items-center gap-2 rounded-[14px] bg-warning-soft px-3 py-2 text-[12.5px] font-medium text-warning">
                      <BathIcon size={14} />
                      {bathAlerts.length === 1 ? `${bathAlerts[0].name}: fuera de servicio hoy` : `${bathAlerts.length} baños fuera de servicio hoy`}
                    </p>
                  )}
                  <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
                    <Link href={paths.cabana(c.id)} className={buttonClass("primary", "sm")}>
                      <PencilIcon size={13} />
                      Editar
                    </Link>
                    <Button size="sm" onClick={() => toggle(c)}>
                      {c.activa ? "Desactivar" : "Activar"}
                    </Button>
                    <span className="ml-auto flex gap-0.5">
                      <IconButton label="Subir en el orden" size="sm" disabled={i === 0} onClick={() => move(i, -1)}>
                        <ArrowUpIcon size={15} />
                      </IconButton>
                      <IconButton label="Bajar en el orden" size="sm" disabled={i === cabins.length - 1} onClick={() => move(i, 1)}>
                        <ArrowDownIcon size={15} />
                      </IconButton>
                      {/* Eliminar solo si se puede (sin reservas). */}
                      {!n && (
                        <IconButton label={`Eliminar ${c.nombre}`} size="sm" variant="danger-ghost" onClick={() => remove(c)}>
                          <TrashIcon size={15} />
                        </IconButton>
                      )}
                    </span>
                  </div>
                </div>

                {/* Cifras de la cabaña (nuevo): ocupación, lo cobrado este mes y las reservas. */}
                <dl className="grid grid-cols-3 gap-3 border-t border-line bg-panel/60 p-5 md:col-span-2 xl:col-span-1 xl:grid-cols-1 xl:border-t-0 xl:border-l">
                  <div className="min-w-0">
                    <dt className="text-[12px] text-ink-muted">Ocupación 30 días</dt>
                    <dd className="mt-1 text-[20px] leading-none font-semibold tracking-[-0.02em] text-ink">{`${st.occ} %`}</dd>
                    <dd
                      aria-hidden="true"
                      className="mt-2 h-1.5 overflow-hidden rounded-full"
                      style={{ background: "color-mix(in srgb, var(--color-chart-a) 18%, transparent)" }}
                    >
                      <span className="block h-full rounded-full" style={{ width: `${st.occ}%`, background: "var(--color-chart-a)" }} />
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[12px] text-ink-muted">Cobrado este mes</dt>
                    <dd className="mt-1 text-[20px] leading-none font-semibold tracking-[-0.02em] text-ink">{money(st.month)}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[12px] text-ink-muted">Reservas</dt>
                    <dd className="mt-1 text-[20px] leading-none font-semibold tracking-[-0.02em] text-ink">{n}</dd>
                    <dd className="mt-0.5 text-[11.5px] text-ink-subtle">{plural(st.upcoming, "próxima", "próximas")}</dd>
                  </div>
                </dl>
              </li>
            );
          })}
        </ol>
      ) : (
        <Panel id="cb-empty" title="Cabañas">
          <EmptyState
            icon={<HomeIcon size={18} />}
            title="Aún no hay cabañas"
            text="Crea la primera para que aparezca en el sitio y se pueda reservar."
            action={
              <Link href={paths.nuevaCabana} className={buttonClass()}>
                Nueva cabaña
              </Link>
            }
          />
        </Panel>
      )}
    </>
  );
}

function Tile({ order, icon, label, value, hint }: { order: number; icon: ReactNode; label: string; value: ReactNode; hint: string }) {
  return (
    <section {...enter(order)} aria-label={label} className="flex min-w-0 flex-col gap-3 rounded-[22px] bg-paper p-5 ring-1 ring-line ring-inset">
      <span className="flex items-center gap-2 text-[12.5px] font-medium text-ink-muted">
        <span aria-hidden="true" className="grid size-7 flex-none place-items-center rounded-full bg-panel text-ink ring-1 ring-line">
          {icon}
        </span>
        {label}
      </span>
      <p className="text-[24px] leading-tight font-semibold tracking-[-0.03em] text-ink">{value}</p>
      <p className="mt-auto text-[12px] text-ink-subtle">{hint}</p>
    </section>
  );
}

/* ───────────── Editor ───────────── */

const EMPTY: CabinInput = {
  nombre: "",
  descripcion: "",
  caracteristicas: [],
  badge: "",
  maxPersonas: 2,
  units: 1,
  precioPareja: 0,
  personaAdicional: 0,
  activa: true,
  unitsOffWeb: [],
};

// Crear (sin id) o editar una cabaña.
export function CabinRoute() {
  return <CabinEditor id={useRouteParam()} />;
}

export function CabinEditor({ id }: { id?: string }) {
  const { data, setData, toast, go, onAuthError } = useAdmin();
  const current = id ? data.cabinTypes.find((c) => c.id === id) : null;
  const base: CabinInput = current
    ? {
        nombre: current.nombre,
        descripcion: current.descripcion,
        caracteristicas: current.caracteristicas,
        badge: current.badge,
        maxPersonas: current.maxPersonas,
        units: current.units,
        unitLabels: cleanUnitLabels(current.unitLabels, current.units),
        unitNames: cleanUnitNames(current.unitNames, current.units),
        unitsOffWeb: cleanUnitsOffWeb(current.unitsOffWeb, current.units),
        precioPareja: current.precioPareja,
        personaAdicional: current.personaAdicional,
        activa: current.activa,
      }
    : EMPTY;
  const [v, setV] = useState<CabinInput>(base);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [feature, setFeature] = useState("");
  // Fotos elegidas al crear: se quedan en este dispositivo y se suben apenas la cabaña existe.
  const draft = useDraftPhotos();
  const [uploading, setUploading] = useState(0);
  const sendPhotos = useSendPhotos();
  const dirty = JSON.stringify(v) !== JSON.stringify(base);
  // Un número puesto a mano no debería estar también en otra cabaña: es la misma puerta. Se avisa, no se bloquea.
  const repeatedElsewhere = cleanUnitLabels(v.unitLabels, v.units)
    .filter(Boolean)
    .flatMap((label) => {
      const other = data.cabinTypes.find((c) => c.id !== current?.id && cleanUnitLabels(c.unitLabels, c.units).includes(label));
      return other ? [{ label, cabin: other.nombre }] : [];
    });
  const offWeb = cleanUnitsOffWeb(v.unitsOffWeb, v.units); // cabañas que no se reservan por la web
  const set = (p: Partial<CabinInput>) => setV((x) => ({ ...x, ...p }));

  if (id && !current)
    return (
      <>
        <PageHeader title="Cabaña no encontrada" />
        <Card className="p-4">
          <EmptyState
            icon={<HomeIcon size={18} />}
            title="Esta cabaña ya no existe"
            action={
              <Link href={paths.cabanas} className={buttonClass("primary")}>
                Ir a Cabañas
              </Link>
            }
          />
        </Card>
      </>
    );

  const addFeature = (f: string) => {
    const t = f.trim();
    if (!t || v.caracteristicas.some((x) => x.toLowerCase() === t.toLowerCase()) || v.caracteristicas.length >= 20) return;
    set({ caracteristicas: [...v.caracteristicas, t.slice(0, 60)] });
    setFeature("");
  };

  async function save() {
    if (busy) return;
    const e: Record<string, string> = {};
    if (v.nombre.trim().length < 3) e.nombre = "El nombre debe tener al menos 3 caracteres.";
    if (v.precioPareja <= 0) e.precioPareja = "Escribe la tarifa por noche para 2 personas.";
    const badLabels = invalidUnitLabels(v.unitLabels, v.units);
    if (badLabels) e.unitLabels = badLabels;
    const badNames = invalidUnitNames(v.unitNames, v.units);
    if (badNames) e.unitNames = badNames;
    setErrors(e);
    if (Object.keys(e).length) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>('main [aria-invalid="true"]')?.focus());
      return;
    }
    setBusy(true);
    try {
      const body = {
        ...v,
        unitLabels: cleanUnitLabels(v.unitLabels, v.units),
        unitNames: cleanUnitNames(v.unitNames, v.units),
        // Solo si cambió: sin el campo, el servidor conserva las guardadas.
        unitsOffWeb: String(offWeb) === String(base.unitsOffWeb ?? []) ? undefined : offWeb,
        nombre: v.nombre.trim(),
        descripcion: v.descripcion.trim(),
        badge: v.badge.trim(),
      };
      const r = current ? await api.admin.updateCabin({ ...body, id: current.id }) : await api.admin.createCabin(body);
      if (r.status === 401 || r.status === 403) return onAuthError();
      if (r.status === 422) return setErrors((r.data as { fields?: Record<string, string> }).fields ?? {});
      if (r.status !== 200 || !Array.isArray(r.data)) throw 0;
      const list = r.data;
      setData((d) => ({ ...d, cabinTypes: list }));
      if (current) return toast("Cambios guardados");
      const created = list.find((c) => !data.cabinTypes.some((x) => x.id === c.id));
      if (!created) return toast("Cabaña creada");
      if (!draft.photos.length) toast("Cabaña creada. Puedes agregarle fotos cuando quieras.");
      else {
        // La cabaña ya existe: si alguna foto falla, se avisa y se abre su ficha para volver a subirla.
        const sent = await sendPhotos(
          created.id,
          draft.photos.map((x) => x.file),
          setUploading,
        );
        if (sent.auth) return;
        if (sent.unavailable) toast("Cabaña creada. La subida de fotos no está disponible en modo simulado.", "error");
        else if (sent.failed.length)
          toast(
            `Cabaña creada, pero no se ${sent.failed.length === 1 ? "pudo subir" : "pudieron subir"}: ${sent.failed.join(", ")}. Vuelve a subirlas aquí.`,
            "error",
          );
        else toast(`Cabaña creada con ${plural(sent.done, "foto", "fotos")}.${lowText(sent.low)}`, sent.low ? "error" : "ok");
      }
      go(paths.cabana(created.id));
    } catch {
      toast("No se pudo guardar la cabaña. Inténtalo de nuevo.", "error");
    } finally {
      setBusy(false);
      setUploading(0);
    }
  }

  return (
    <>
      <PageHeader
        title={current ? current.nombre : "Nueva cabaña"}
        description={current ? "Los cambios se publican en el sitio al guardar." : "Completa la información y elige las fotos. Se publican al crear la cabaña."}
        actions={
          <Link href={paths.cabanas} className={buttonClass("ghost")}>
            <ArrowLeftIcon size={15} />
            Volver a Cabañas
          </Link>
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card aria-labelledby="cb-info" className="flex flex-col gap-4 p-4 sm:p-5">
            <CardHeader id="cb-info" icon={<HomeIcon size={18} />} title="Información" subtitle="Nombre, etiqueta y descripción que ven los huéspedes." />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_220px]">
              <Field label="Nombre" error={errors.nombre}>
                {(p) => (
                  <input
                    {...p}
                    type="text"
                    maxLength={60}
                    value={v.nombre}
                    onChange={(e) => set({ nombre: e.target.value })}
                    placeholder="Cabaña Familiar"
                    className={adminInput}
                  />
                )}
              </Field>
              <Field label="Etiqueta (opcional)" hint="Se muestra sobre la foto." error={errors.badge}>
                {(p) => (
                  <input
                    {...p}
                    type="text"
                    maxLength={30}
                    value={v.badge}
                    onChange={(e) => set({ badge: e.target.value })}
                    placeholder="Desayuno incluido"
                    className={adminInput}
                  />
                )}
              </Field>
            </div>
            <Field label="Descripción" hint={`${v.descripcion.length}/1200`} error={errors.descripcion}>
              {(p) => (
                <textarea
                  {...p}
                  rows={4}
                  maxLength={1200}
                  value={v.descripcion}
                  onChange={(e) => set({ descripcion: e.target.value })}
                  placeholder="Cabaña con cama doble, baño privado con agua caliente y balcón con vista a la montaña."
                  className={`${adminInput} resize-y leading-relaxed`}
                />
              )}
            </Field>
          </Card>

          <Card aria-labelledby="cb-cap" data-tour="cabin-capacity" className="flex flex-col gap-4 p-4 sm:p-5">
            <CardHeader
              id="cb-cap"
              icon={<UsersIcon size={18} />}
              title="Capacidad y precio base"
              subtitle="Las temporadas con precio especial se configuran en Tarifas."
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Capacidad máxima" hint="Personas por cabaña, incluidos niños." error={errors.maxPersonas}>
                {(p) => (
                  <Stepper
                    id={p.id}
                    describedBy={p["aria-describedby"]}
                    value={v.maxPersonas}
                    onChange={(n) => set({ maxPersonas: n })}
                    min={1}
                    max={12}
                    unit="personas"
                  />
                )}
              </Field>
              <Field label="Cabañas de este tipo" hint="Cuántas cabañas físicas son de este tipo." error={errors.units}>
                {(p) => (
                  <Stepper id={p.id} describedBy={p["aria-describedby"]} value={v.units} onChange={(n) => set({ units: n })} min={0} max={20} unit="cabañas" />
                )}
              </Field>
              {v.units > 0 && (
                <fieldset className="flex min-w-0 flex-col gap-2 sm:col-span-2">
                  <legend className="text-[13px] font-semibold text-ink">Cada cabaña de este tipo</legend>
                  <p className="text-[12.5px] text-ink-muted">
                    El número es el de la finca y de Booking (en blanco, el orden 1, 2, 3…). El nombre es opcional: si lo pones, se muestra en lugar de «Cabaña
                    N» en el calendario, las reservas, los bloqueos y los correos. Apaga «En la web» para que una cabaña solo se reserve desde el panel.
                  </p>
                  <div className="flex flex-col gap-2">
                    <div
                      aria-hidden="true"
                      className="grid grid-cols-[64px_1fr_68px] gap-2 text-[12px] font-semibold text-ink-muted sm:grid-cols-[84px_1fr_84px]"
                    >
                      <span>Número</span>
                      <span>Nombre (opcional)</span>
                      <span className="text-center">En la web</span>
                    </div>
                    {cleanUnitLabels(v.unitLabels, v.units).map((label, i) => {
                      const raw = v.unitNames?.[i] ?? "";
                      return (
                        <div key={i} className="grid grid-cols-[64px_1fr_68px] items-center gap-2 sm:grid-cols-[84px_1fr_84px]">
                          <input
                            aria-label={`Número de la cabaña ${i + 1} de este tipo`}
                            type="text"
                            autoComplete="off"
                            maxLength={6}
                            value={label}
                            placeholder={String(i + 1)}
                            aria-invalid={!!errors.unitLabels || undefined}
                            onChange={(e) => {
                              const next = cleanUnitLabels(v.unitLabels, v.units);
                              next[i] = e.target.value;
                              set({ unitLabels: next });
                            }}
                            className={`${adminInput} text-center`}
                          />
                          <input
                            aria-label={`Nombre de la cabaña ${label.trim() || i + 1}`}
                            type="text"
                            autoComplete="off"
                            maxLength={40}
                            value={raw}
                            placeholder={`Cabaña ${label.trim() || i + 1}`}
                            aria-invalid={!!errors.unitNames || undefined}
                            onChange={(e) => {
                              const next = Array.from({ length: v.units }, (_, j) => v.unitNames?.[j] ?? "");
                              next[i] = e.target.value;
                              set({ unitNames: next });
                            }}
                            className={adminInput}
                          />
                          <span className="flex justify-center">
                            <SwitchButton
                              checked={!offWeb.includes(i + 1)}
                              label={`${raw.trim() || `Cabaña ${label.trim() || i + 1}`}: se puede reservar por la web`}
                              onChange={(on) => set({ unitsOffWeb: cleanUnitsOffWeb(on ? offWeb.filter((u) => u !== i + 1) : [...offWeb, i + 1], v.units) })}
                            />
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  {offWeb.length > 0 && (
                    <Callout tone={offWeb.length === v.units ? "warning" : "info"}>
                      {offWeb.length === v.units
                        ? "Ninguna cabaña de este tipo se puede reservar por la web: en el sitio saldrá sin disponibilidad. El equipo sí puede reservarlas desde el panel."
                        : `${plural(v.units - offWeb.length, "cabaña se puede", "cabañas se pueden")} reservar por la web y ${plural(offWeb.length, "cabaña solo", "cabañas solo")} desde el panel. Las reservas que ya existen no cambian.`}
                    </Callout>
                  )}
                  {errors.unitLabels && <FieldError>{errors.unitLabels}</FieldError>}
                  {errors.unitNames && <FieldError>{errors.unitNames}</FieldError>}
                  {repeatedElsewhere.length > 0 && (
                    <Callout tone="warning">
                      {`${repeatedElsewhere.map((x) => `El ${x.label} también está en ${x.cabin}`).join(". ")}. Revisa si es la misma cabaña física.`}
                    </Callout>
                  )}
                </fieldset>
              )}
              {personSteps(current?.preciosPersonas).length > 0 ? (
                <Callout className="sm:col-span-2">
                  Esta cabaña cobra según la cantidad de personas ({personRatesText(current!.preciosPersonas!)}). Se cambia en <strong>Tarifas</strong>.
                </Callout>
              ) : (
                <>
                  <Field label="Noche para 2" error={errors.precioPareja}>
                    {(p) => (
                      <MoneyInput
                        id={p.id}
                        describedBy={p["aria-describedby"]}
                        invalid={!!p["aria-invalid"]}
                        value={v.precioPareja}
                        onChange={(n) => set({ precioPareja: n })}
                      />
                    )}
                  </Field>
                  <Field label="Persona adicional por noche" hint="Desde la 3.ª persona." error={errors.personaAdicional}>
                    {(p) => (
                      <MoneyInput id={p.id} describedBy={p["aria-describedby"]} value={v.personaAdicional} onChange={(n) => set({ personaAdicional: n })} />
                    )}
                  </Field>
                </>
              )}
            </div>
          </Card>

          <Card aria-labelledby="cb-feat" className="flex flex-col gap-4 p-4 sm:p-5">
            <CardHeader id="cb-feat" icon={<TagIcon size={18} />} title="Características" subtitle="Aparecen como etiquetas en la tarjeta de la cabaña." />
            {v.caracteristicas.length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {v.caracteristicas.map((f) => (
                  <li key={f} className="inline-flex items-center gap-1 rounded-full bg-canvas py-1 pr-1 pl-3 text-[13px] font-semibold text-ink">
                    {f}
                    <button
                      type="button"
                      aria-label={`Quitar ${f}`}
                      onClick={() => set({ caracteristicas: v.caracteristicas.filter((x) => x !== f) })}
                      className="btn-icon size-6 text-ink-muted transition-colors hover:bg-ink/8 hover:text-ink"
                    >
                      <CloseIcon size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex gap-2">
              <input
                type="text"
                aria-label="Nueva característica"
                maxLength={60}
                value={feature}
                onChange={(e) => setFeature(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addFeature(feature);
                  }
                }}
                placeholder="Escribe una característica y pulsa Enter"
                className={`${adminInput} min-w-0 flex-1`}
              />
              <Button icon={<PlusIcon size={14} />} disabled={!feature.trim()} onClick={() => addFeature(feature)}>
                Agregar
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12.5px] text-ink-muted">Sugerencias:</span>
              {SUGGESTED.filter((s) => !v.caracteristicas.some((x) => x.toLowerCase() === s.toLowerCase())).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => addFeature(s)}
                  className="rounded-full border border-dashed border-line-strong px-2.5 py-0.5 text-[12.5px] text-ink-muted transition-colors hover:border-ink hover:text-ink"
                >
                  + {s}
                </button>
              ))}
            </div>
          </Card>

          <Card className="p-4 sm:p-5">
            <Switch
              checked={v.activa}
              onChange={(a) => set({ activa: a })}
              label="Activo"
              description="Se muestra en el sitio y se puede reservar. Si lo desactivas, las reservas existentes no cambian."
            />
          </Card>

          <SaveBar
            dirty={dirty || !current}
            onDiscard={() => (current ? setV(base) : go(paths.cabanas))}
            onSave={save}
            saveLabel={uploading ? `Subiendo fotos (${uploading})…` : busy ? "Guardando…" : current ? "Guardar cambios" : "Crear cabaña"}
          />
        </div>

        <div className="flex flex-col gap-4 xl:sticky xl:top-20">
          {current ? <PhotoManager c={current} /> : <DraftPhotos draft={draft} busy={busy} />}
          {current && <CabinBathrooms cabinTypeId={current.id} />}
          <Preview tiers={current?.preciosPersonas} v={v} photo={current ? current.fotos[0] : draft.photos[0]?.url} />
        </div>
      </div>
    </>
  );
}

/* ───────────── Fotos de la cabaña ───────────── */

const MAX_PHOTOS = 12;
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];
const lowText = (low: number) => (low ? ` ${plural(low, "tiene", "tienen")} poca resolución y puede verse borrosa.` : "");

// Prepara y sube las fotos de una en una, en orden (la primera queda de portada). `onLeft`: cuántas faltan.
function useSendPhotos() {
  const { setData, onAuthError } = useAdmin();
  return async (cabinId: string, files: File[], onLeft: (n: number) => void) => {
    const out = { done: 0, low: 0, failed: [] as string[], auth: false, unavailable: false };
    onLeft(files.length);
    for (const [i, f] of files.entries()) {
      try {
        const size = await imageSize(f);
        const blob = await resizeImage(f, { min: CABIN_PHOTO.min });
        const r = await api.admin.uploadCabinPhoto(cabinId, blob, `${cabinId}.${blob.type === "image/webp" ? "webp" : "jpg"}`);
        if (r.status === 401 || r.status === 403) {
          onAuthError();
          out.auth = true;
          break;
        }
        if (r.status === 501) {
          out.unavailable = true;
          break;
        }
        if (r.status !== 200 || !r.data) throw 0;
        const types = r.data;
        setData((d) => ({ ...d, cabinTypes: types }));
        out.done++;
        if (size.width < CABIN_PHOTO.min[0] || size.height < CABIN_PHOTO.min[1]) out.low++;
      } catch {
        out.failed.push(f.name);
      }
      onLeft(files.length - i - 1);
    }
    onLeft(0);
    return out;
  };
}

type DraftPhoto = { file: File; url: string };

// Fotos elegidas antes de que la cabaña exista, con una vista previa local de cada una.
function useDraftPhotos() {
  const [photos, setPhotos] = useState<DraftPhoto[]>([]);
  const urls = useRef(new Set<string>());
  useEffect(() => {
    const all = urls.current;
    return () => all.forEach((u) => URL.revokeObjectURL(u));
  }, []);
  return {
    photos,
    add: (files: File[]) => {
      const next = files.map((file) => ({ file, url: URL.createObjectURL(file) }));
      next.forEach((x) => urls.current.add(x.url));
      setPhotos((p) => [...p, ...next]);
    },
    reorder: (order: string[]) => setPhotos((p) => order.flatMap((u) => p.filter((x) => x.url === u))),
    remove: (url: string) => {
      setPhotos((p) => p.filter((x) => x.url !== url));
      URL.revokeObjectURL(url);
      urls.current.delete(url);
    },
  };
}

function DraftPhotos({ draft, busy }: { draft: ReturnType<typeof useDraftPhotos>; busy: boolean }) {
  const n = draft.photos.length;
  return (
    <PhotoCard
      photos={draft.photos.map((x) => x.url)}
      name="la cabaña nueva"
      subtitle={n ? `${plural(n, "foto", "fotos")} de ${MAX_PHOTOS} · se suben al crear la cabaña` : "Se suben al crear la cabaña · la primera es la portada"}
      action="Elegir"
      disabled={busy}
      onFiles={draft.add}
      onReorder={draft.reorder}
      onRemove={draft.remove}
    />
  );
}

function PhotoManager({ c }: { c: CabinType }) {
  const { setData, ask, toast } = useAdmin();
  const [queue, setQueue] = useState(0);
  const sendPhotos = useSendPhotos();

  async function upload(files: File[]) {
    const r = await sendPhotos(c.id, files, setQueue);
    if (r.auth) return;
    if (r.unavailable) return toast("La subida de fotos no está disponible en modo simulado.", "error");
    if (r.failed.length) toast(`No se ${r.failed.length === 1 ? "pudo" : "pudieron"} subir ${r.failed.join(", ")}.`, "error");
    if (r.done) toast(`${plural(r.done, "foto publicada", "fotos publicadas")}.${lowText(r.low)}`, r.low ? "error" : "ok");
  }

  const reorder = async (fotos: string[]) => {
    setData((d) => ({ ...d, cabinTypes: d.cabinTypes.map((x) => (x.id === c.id ? { ...x, fotos } : x)) }));
    const r = await api.admin.reorderCabinPhotos(c.id, fotos).catch(() => null);
    if (!r || r.status !== 200 || !r.data) return toast("No se pudo cambiar el orden de las fotos", "error");
    const types = r.data;
    setData((d) => ({ ...d, cabinTypes: types }));
  };

  return (
    <PhotoCard
      photos={c.fotos}
      name={c.nombre}
      subtitle={`${plural(c.fotos.length, "foto", "fotos")} de ${MAX_PHOTOS} · la primera es la portada`}
      action="Subir"
      queue={queue}
      onFiles={upload}
      onReorder={reorder}
      onRemove={(url) =>
        ask({
          title: "Quitar foto",
          text: `Se quita de ${c.nombre} y del sitio.`,
          okLabel: "Quitar",
          danger: true,
          done: "Foto quitada",
          run: () => api.admin.deleteCabinPhoto(c.id, url),
        })
      }
    />
  );
}

// Galería con sus controles: la misma para las fotos publicadas y para las elegidas antes de crear la cabaña.
function PhotoCard({
  photos,
  name,
  subtitle,
  action,
  queue = 0,
  disabled = false,
  onFiles,
  onReorder,
  onRemove,
}: {
  photos: string[];
  name: string;
  subtitle: string;
  action: string;
  queue?: number; // fotos que faltan por subir
  disabled?: boolean;
  onFiles: (files: File[]) => void;
  onReorder: (photos: string[]) => void;
  onRemove: (url: string) => void;
}) {
  const { toast } = useAdmin();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const locked = disabled || queue > 0;

  const add = (files: File[]) => {
    if (locked || !files.length) return;
    const ok = files.filter((f) => ACCEPTED.includes(f.type));
    const list = ok.slice(0, MAX_PHOTOS - photos.length);
    if (ok.length < files.length) toast("Solo se admiten fotos JPG, PNG o WebP.", "error");
    else if (list.length < ok.length) toast(`Cada cabaña admite hasta ${MAX_PHOTOS} fotos: las demás no se agregaron.`, "error");
    if (list.length) onFiles(list);
  };
  const move = (i: number, d: number) => {
    const f = [...photos];
    [f[i], f[i + d]] = [f[i + d], f[i]];
    onReorder(f);
  };

  const drop = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(false);
      add([...e.dataTransfer.files]);
    },
  };

  return (
    <Card aria-labelledby="cb-photos" className="flex flex-col gap-3 p-4 sm:p-5" {...drop}>
      <CardHeader
        id="cb-photos"
        icon={<ImageIcon size={18} />}
        title="Fotos"
        subtitle={subtitle}
        actions={
          <Button
            size="sm"
            variant="primary"
            icon={queue || disabled ? <Spinner size={13} /> : <UploadIcon size={14} />}
            disabled={photos.length >= MAX_PHOTOS || locked}
            onClick={() => input.current?.click()}
          >
            {queue ? `Subiendo ${queue}…` : action}
          </Button>
        }
      />
      <input
        ref={input}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          add([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      {photos.length ? (
        <ul className={`grid grid-cols-2 gap-2 rounded-[16px] transition-shadow ${over ? "ring-4 ring-focus/15" : ""}`}>
          {photos.map((url, i) => (
            <li key={url} className="group relative aspect-4/3 overflow-hidden rounded-[16px] bg-canvas">
              <Image src={url} alt={`Foto ${i + 1} de ${name}`} fill sizes="200px" className="object-cover" />
              {i === 0 && (
                <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-panel px-2 py-0.5 text-[12px] leading-[1.5] font-semibold whitespace-nowrap text-ink shadow-panel">
                  <StarOutlineIcon size={11} />
                  Portada
                </span>
              )}
              <div className="absolute inset-x-1.5 bottom-1.5 flex justify-between gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                <span className="flex gap-1 rounded-full bg-paper/95 p-0.5 shadow-panel">
                  <IconButton label="Mover a la izquierda" size="sm" disabled={locked || i === 0} onClick={() => move(i, -1)}>
                    <ArrowLeftIcon size={14} />
                  </IconButton>
                  <IconButton label="Mover a la derecha" size="sm" disabled={locked || i === photos.length - 1} onClick={() => move(i, 1)}>
                    <ArrowRightIcon size={14} />
                  </IconButton>
                  {i > 0 && (
                    <IconButton label="Usar como portada" size="sm" disabled={locked} onClick={() => onReorder([url, ...photos.filter((x) => x !== url)])}>
                      <StarOutlineIcon size={14} />
                    </IconButton>
                  )}
                </span>
                <span className="rounded-full bg-paper/95 p-0.5 shadow-panel">
                  <IconButton label={`Quitar foto ${i + 1}`} size="sm" variant="danger-ghost" disabled={locked} onClick={() => onRemove(url)}>
                    <TrashIcon size={14} />
                  </IconButton>
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <button
          type="button"
          disabled={locked}
          onClick={() => input.current?.click()}
          className={`flex flex-col items-center gap-2 rounded-[18px] border-2 border-dashed px-4 py-8 text-center transition-colors ${over ? "border-focus bg-green-soft" : "border-line-strong hover:bg-canvas/60"}`}
        >
          <UploadIcon size={22} className="text-ink-muted" />
          <span className="text-[14px] font-semibold text-ink">Arrastra fotos aquí o haz clic para elegirlas</span>
          <span className="text-[12.5px] text-ink-muted">{`${CABIN_PHOTO.hint}, mínimo ${CABIN_PHOTO.min[0]} × ${CABIN_PHOTO.min[1]} px. Puedes subir varias a la vez.`}</span>
        </button>
      )}
      {isMockApi && <p className="text-[12.5px] text-ink-muted">En modo simulado la subida de fotos no está disponible.</p>}
    </Card>
  );
}

/* ───────────── Vista previa ───────────── */

// Réplica de la tarjeta de la portada (mismos estilos del sitio) para ver el resultado antes de guardar.
function Preview({ v, photo, tiers }: { v: CabinInput; photo?: string; tiers?: PersonRates }) {
  const { data } = useAdmin();
  const steps = personSteps(tiers);
  return (
    <section aria-labelledby="cb-prev" className="flex flex-col gap-2">
      <h2 id="cb-prev" className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-muted">
        <CheckIcon size={14} />
        Así se verá en el sitio
      </h2>
      <article
        aria-hidden="true"
        style={themeStyle(data.site.theme)}
        className="pointer-events-none flex flex-col overflow-hidden rounded-md bg-white text-on-light ring-1 ring-on-light/10"
      >
        <div className="relative aspect-4/3 overflow-hidden bg-card-muted">
          {photo ? (
            <Image src={photo} alt="" fill sizes="400px" className="object-cover" />
          ) : (
            <div className="absolute inset-0 grid place-items-center text-[12px] opacity-60">Sin foto de portada</div>
          )}
          <span className="absolute top-3 left-3 rounded-sm bg-cta px-3 py-1.5 text-[.88rem] font-bold text-cta-text tabular-nums">
            {cop(steps.length ? tiers![steps[0]] : v.precioPareja)} <span className="text-[.78rem] font-medium">/ noche</span>
          </span>
          <span className="absolute top-3 right-3 flex items-center gap-1.5 rounded-sm bg-black/55 px-2.5 py-1.5 text-[.82rem] font-bold text-white">
            <UsersIcon size={15} />
            {v.maxPersonas}
          </span>
          {v.badge && <span className="absolute bottom-3 left-3 rounded-sm bg-highlight px-2.5 py-1 text-[.78rem] font-bold">{v.badge}</span>}
        </div>
        <div className="flex flex-col gap-3 p-5">
          <h3 className="font-title text-[1.5rem] leading-tight">{v.nombre || "Nombre de la cabaña"}</h3>
          {v.descripcion && <p className="line-clamp-3 text-[.86rem] text-on-light-muted">{v.descripcion}</p>}
          {v.caracteristicas.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {v.caracteristicas.map((f) => (
                <li key={f} className="rounded-sm bg-card-muted px-2 py-0.5 text-[.78rem] font-medium">
                  {f}
                </li>
              ))}
            </ul>
          )}
          <p className="border-t border-on-light/10 pt-3 text-[.82rem] text-on-light-muted">
            {steps.length
              ? `Precio por noche: ${personRatesText(tiers!)}.`
              : `Precio en pareja. Persona adicional: ${cop(v.personaAdicional)} por noche, hasta ${v.maxPersonas}.`}
          </p>
        </div>
      </article>
    </section>
  );
}
