"use client";

// Nueva reserva tomada por el equipo (WhatsApp, teléfono, en persona). Retiene la cabaña con las mismas reglas que la web
// hasta el plazo elegido para recibir el abono; si no se registra a tiempo, las fechas se liberan solas. Si el huésped ya
// pagó, se registra de una vez: son las mismas dos operaciones de siempre, crear y registrar el pago, una tras otra.
// Varias cabañas («Agregar otra cabaña»): mismas fechas y huésped, un solo pago y un solo correo (lib/groups).
import { useState } from "react";
import { CalendarIcon, CheckIcon, CloseIcon, HomeIcon, PlusIcon, UserIcon, UsersIcon, WalletIcon, WarningIcon } from "@/components/ui/icons";
import { api, type ApiError, type ValidationError } from "@/lib/client/api";
import {
  MAX_GROUP_CABINS,
  busyBlocks,
  cabinName,
  computeQuote,
  findUnit,
  freeCabins,
  joinName,
  nameErrors,
  normalizePhone,
  personSteps,
  rateFrom,
  splitTotal,
  unitFree,
  validateCompanions,
  unitLabel,
  withTotal,
  withAddons,
  addonsTotal,
  type Occupancy,
} from "@/lib/booking";
import { addDays, cop, fmtDate, nightsBetween, period, plural } from "@/lib/format";
import { AddonPicker, type CustomAddon } from "@/components/admin/addons";
import { CardSection, CompanionFields, NameGrid, Optional, PLACEHOLDER, PersonCard, docPlaceholder, initials } from "@/components/admin/companions";
import { depositPctOf } from "@/lib/payments";
import { groupMoney } from "@/lib/groups";
import type { Companion, DocType, ManualReservationInput, ManualReservationResult, PayMethod, Quote, Reservation } from "@/lib/types";
import { Combobox } from "@/components/ui/combobox";
import { typeMarks, unitMarks } from "@/lib/admin-metrics";
import { useAdmin } from "@/components/admin/context";
import { DateRangePicker } from "@/components/admin/date-picker";
import { PaymentFields, cashSplitError, type PayChoice, type PayOption } from "@/components/admin/payment-fields";
import { paths } from "@/components/admin/routes";
import { adminInput, fmtHold } from "@/components/admin/shared";
import { Button, Callout, Field, FieldError, IconButton, Modal, MoneyInput, Segmented, Stepper, Switch } from "@/components/admin/ui";

// Lo que llega ya elegido (desde el calendario: una cabaña y unas fechas).
export type NewReservationDraft = { cabinTypeId?: string; unit?: number | null; checkIn?: string | null; checkOut?: string | null };

type Form = {
  type: string;
  unit: string; // "" = la primera libre
  checkIn: string | null;
  checkOut: string | null;
  adults: number;
  children: number;
  pet: boolean;
  // Titular: nombre y apellidos por separado (se guarda el nombre completo armado con ellos).
  firstName: string;
  middleName: string;
  lastName: string;
  secondLastName: string;
  phone: string;
  email: string;
  docType: DocType;
  docNumber: string;
  city: string;
  companions: Companion[]; // los demás huéspedes
  notes: string;
  special: boolean;
  total: number;
  addons: string[]; // decoraciones con costo (ids del catálogo)
  customAddons: CustomAddon[]; // las que escribe el equipo con lo que pidió el huésped y su precio
  payNow: boolean;
  payChoice: PayChoice;
  payCustom: number;
  payCash: number; // parte en efectivo de un pago dividido
  payMethod: PayMethod | null;
  payNote: string;
};

// Otra cabaña de la misma reserva.
type Extra = { type: string; unit: string; adults: number; children: number };

const DOCS: { value: DocType; label: string }[] = [
  { value: "CC", label: "CC" },
  { value: "CE", label: "CE" },
  { value: "Pasaporte", label: "Pasaporte" },
  { value: "PPT", label: "PPT" },
];

// Valor del selector de cabaña: «tipo:unidad»; sin unidad, cualquiera libre de ese tipo.
const pickValue = (typeId: string, unit: string) => `${typeId}:${unit}`;

// "2 personas" · "2 a 4 personas" · "hasta 4 personas": para cuántos es una cabaña según su tabla de precios.
function peopleText(c: { maxPersonas: number; preciosPersonas?: Record<string, number> }) {
  const from = personSteps(c.preciosPersonas)[0];
  if (!from) return c.maxPersonas <= 2 ? plural(c.maxPersonas, "persona", "personas") : `hasta ${c.maxPersonas} personas`;
  return from >= c.maxPersonas ? plural(c.maxPersonas, "persona", "personas") : `${from} a ${c.maxPersonas} personas`;
}

const ERRORS: Record<string, string> = {
  DATES_UNAVAILABLE: "La cabaña se acaba de ocupar en esas fechas y no se creó la reserva. Elige una de las libres o cambia las fechas.",
  NEEDS_CONNECTION: "Una reserva con varias cabañas se crea con conexión. Vuelve a intentarlo cuando haya internet.",
};

export function NewReservationDialog({ draft, onClose }: { draft: NewReservationDraft; onClose: () => void }) {
  const { data, setData, reload, today, cabinLabel, onAuthError, toast, go } = useAdmin();
  const myEmail = data.me.email?.trim() ?? "";
  const cabins = data.cabinTypes.filter((c) => c.activa && c.units > 0);
  const first = cabins.find((c) => c.id === draft.cabinTypeId) ?? cabins[0];
  const [f, setF] = useState<Form>({
    type: first?.id ?? "",
    unit: draft.unit ? String(draft.unit) : "",
    checkIn: draft.checkIn ?? null,
    checkOut: draft.checkOut ?? null,
    adults: 2,
    children: 0,
    pet: false,
    firstName: "",
    middleName: "",
    lastName: "",
    secondLastName: "",
    phone: "",
    email: "",
    docType: "CC",
    docNumber: "",
    city: "",
    companions: [],
    notes: "",
    special: false,
    total: 0,
    addons: [],
    customAddons: [],
    payNow: false,
    payChoice: "deposit",
    payCustom: 0,
    payCash: 0,
    payMethod: null,
    payNote: "",
  });
  const set = (p: Partial<Form>) => {
    setF((x) => ({ ...x, ...p }));
    setError("");
  };
  const [extra, setExtra] = useState<Extra[]>([]);
  const setX = (i: number, p: Partial<Extra>) => {
    setExtra((xs) => xs.map((x, j) => (j === i ? { ...x, ...p } : x)));
    setError("");
  };
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState<Occupancy | null>(null); // la ocupación al hacer clic en «Crear reserva»
  const busy = !!saving;
  const [error, setError] = useState("");
  const [server, setServer] = useState<Record<string, string>>({});
  const [done, setDone] = useState<ManualReservationResult | null>(null);
  const [payFailed, setPayFailed] = useState(false);

  const type = cabins.find((c) => c.id === f.type);
  const units = type?.units ?? 0;
  const unit = f.unit ? Number(f.unit) : null;
  // Mientras se crea, la ocupación es la del momento del clic: la reserva nueva llega en vivo al panel antes de que responda el
  // servidor y, sin esto, el formulario diría que la cabaña no está libre… por la misma reserva que se está creando.
  const occ: Occupancy = saving ?? { reservations: data.reservations, blocks: busyBlocks(data) };
  const range = f.checkIn && f.checkOut && f.checkOut > f.checkIn ? { ci: f.checkIn, co: f.checkOut } : null;
  // Sin useMemo a mano: el compilador de React lo memoriza (allocate recibe las mismas listas).
  const marks = type
    ? unit
      ? unitMarks(data.reservations, busyBlocks(data), type.id, unit, today, addDays(today, 400))
      : typeMarks(data.reservations, busyBlocks(data), type.id, units, today, addDays(today, 400))
    : {};
  // Todas las cabañas: la primera y las agregadas. Cada una toma su unidad (la elegida o la primera libre) y la siguiente
  // del mismo tipo ya no la ve, como lo hace el servidor.
  const all: Extra[] = [{ type: f.type, unit: f.unit, adults: f.adults, children: f.children }, ...extra];
  const typeOf = (id: string) => cabins.find((c) => c.id === id);
  const alloc = allocate(all, cabins, occ, range);
  const free = !type || !range ? true : alloc[0] > 0;
  // Las que no tienen cupo se avisan apenas se eligen (sin esperar al botón), con las cabañas libres que sí les sirven.
  const taken = all.map((c, i) => !!range && !!typeOf(c.type) && !alloc[i]);
  const conflict = taken.some(Boolean);
  const freeFor = (i: number) => {
    if (!range) return [];
    const others = all.flatMap((c, j) => (j !== i && alloc[j] ? [{ cabinTypeId: c.type, unit: alloc[j], from: range.ci, to: addDays(range.co, -1) }] : []));
    return freeCabins({ reservations: occ.reservations, blocks: [...occ.blocks, ...others] }, cabins, range.ci, range.co, all[i].adults + all[i].children);
  };
  const guests = f.adults + f.children;
  const pct = data.site.settings.depositPct;
  const rates = all.map((c) => {
    const t = typeOf(c.type);
    return t && range ? computeQuote(t, range.ci, range.co, c.adults + c.children, data.seasons, pct) : null;
  });
  const ready = rates.every((q): q is Quote => !!q);
  const rate: Quote | null = ready ? sumQuotes(rates as Quote[]) : null;
  // Precio especial: es del grupo; se reparte entre las cabañas en proporción a su tarifa.
  const quotes: Quote[] | null = ready
    ? f.special && f.total
      ? splitTotal(rates as Quote[], f.total).map((t, i) => withTotal((rates as Quote[])[i], t, pct))
      : (rates as Quote[])
    : null;
  // Decoraciones con costo: se suman al total (el precio especial es del alojamiento); el abono no cambia.
  const decoOptions = data.site.decorations.filter((d) => d.visible);
  const addons = [...decoOptions.filter((d) => f.addons.includes(d.id)), ...f.customAddons];
  const quote = quotes ? withAddons(sumQuotes(quotes), addons) : null;

  // Pago recibido al crear: el abono solo se ofrece si es menos que el total (con un abono del 100 %, es lo mismo).
  const offerDeposit = !!quote && quote.deposit > 0 && quote.deposit < quote.total;
  const payChoice: PayChoice = f.payChoice === "deposit" && !offerDeposit ? "full" : f.payChoice;
  const payAmount = !quote ? 0 : payChoice === "full" ? quote.total : payChoice === "deposit" ? quote.deposit : f.payCustom;
  const payOptions: PayOption[] = [
    { value: "full", label: "Pago completo", hint: quote ? cop(quote.total) : "Elige las fechas" },
    ...(offerDeposit ? [{ value: "deposit" as const, label: `Abono del ${depositPctOf(quote)} %`, hint: cop(quote.deposit) }] : []),
    { value: "custom", label: "Otro valor", hint: "El que recibiste" },
  ];
  const payAmountError =
    payChoice !== "custom"
      ? ""
      : f.payCustom <= 0
        ? "Escribe el valor que recibiste."
        : quote && f.payCustom > quote.total
          ? `No puede ser más que el total (${cop(quote.total)}).`
          : "";

  const errs: Record<string, string> = {};
  if (!type) errs.cabinTypeId = "Elige la cabaña.";
  if (!range) errs.checkIn = "Elige la llegada y la salida.";
  else if (!free) errs.checkIn = unit ? `${cabinLabel(type!.id, unit)} no está libre en esas fechas.` : "No hay unidades libres de esta cabaña en esas fechas.";
  else if (nightsBetween(range.ci, range.co) > 30) errs.checkIn = "La estadía máxima es de 30 noches.";
  if (type && guests > type.maxPersonas) errs.adults = `Máximo ${type.maxPersonas} personas en esta cabaña.`;
  extra.forEach((c, i) => {
    const t = typeOf(c.type);
    if (!t) errs[`more.${i}`] = "Elige la cabaña.";
    else if (c.adults + c.children > t.maxPersonas) errs[`more.${i}`] = `Máximo ${t.maxPersonas} personas en esta cabaña.`;
    else if (range && !alloc[i + 1])
      errs[`more.${i}`] = c.unit
        ? `${cabinLabel(t.id, Number(c.unit))} no está libre en esas fechas.`
        : "No quedan unidades libres de esta cabaña en esas fechas.";
  });
  for (const [k, v] of Object.entries(nameErrors(f))) errs[`guest.${k}`] = v;
  if (!/^\+\d{8,15}$/.test(normalizePhone(f.phone))) errs["guest.phone"] = "Escribe el celular con WhatsApp.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) errs["guest.email"] = "Escribe un correo válido: ahí le llega la confirmación.";
  if (!/^[A-Za-z0-9]{5,15}$/.test(f.docNumber.trim())) errs["guest.docNumber"] = "Escribe el número de documento (sin puntos).";
  // Todas las personas de la reserva (todas las cabañas): el titular y hasta ese total menos uno acompañantes.
  const people = all.reduce((s, c) => s + c.adults + c.children, 0);
  Object.assign(errs, validateCompanions(f.companions, people));
  if (f.special && (!f.total || f.total < 10_000)) errs.total = "Escribe el precio acordado.";
  if (f.payNow && payAmountError) errs.payAmount = payAmountError;
  if (f.payNow && !f.payMethod) errs.payMethod = "Elige si pagó en efectivo, por transferencia o con las dos.";
  const payCashError = cashSplitError(f.payMethod, f.payCash, payAmount);
  if (f.payNow && payCashError) errs.payCash = payCashError;
  const err = (k: string) => (tried ? (errs[k] ?? server[k]) : server[k]);
  const takenErr = (i: number) => (taken[i] ? errs[i ? `more.${i - 1}` : "checkIn"] : undefined);
  const blocked = Object.keys(errs).length > 0;

  // La reserva ya existe: si el pago no entra, no se pierde nada y se puede registrar desde su ficha.
  async function registerPayment(code: string) {
    try {
      const r = await api.admin.action({
        code,
        action: "confirm",
        method: f.payMethod!,
        ...(f.payMethod === "both" && { cash: f.payCash }),
        note: f.payNote.trim(),
        ...(payChoice === "full" ? { full: true } : { amount: payAmount }),
        ...(extra.length > 0 && { group: true }),
      });
      if (r.status !== 200) return false;
      await reload();
      return true;
    } catch {
      return false;
    }
  }

  async function save() {
    setTried(true);
    setError("");
    if (blocked || busy || !type || !range) return;
    setSaving(occ);
    const body: ManualReservationInput = {
      cabinTypeId: type.id,
      unit,
      checkIn: range.ci,
      checkOut: range.co,
      adults: f.adults,
      children: f.children,
      pet: { hasPet: f.pet, smallBreedConfirmed: f.pet },
      guest: { fullName: joinName(f), docType: f.docType, docNumber: f.docNumber.trim(), email: f.email.trim(), phone: f.phone, city: f.city.trim() },
      ...(f.companions.length > 0 && { companions: f.companions }),
      estimatedArrival: "",
      specialRequests: f.notes.trim(),
      total: f.special && f.total ? f.total : null,
      ...(addons.length > 0 && { addons: [...f.addons.filter((id) => decoOptions.some((d) => d.id === id)), ...f.customAddons] }),
      ...(extra.length > 0 && {
        more: extra.map((c) => ({ cabinTypeId: c.type, unit: c.unit ? Number(c.unit) : null, adults: c.adults, children: c.children })),
      }),
    };
    try {
      const r = await api.admin.createReservation(body);
      if (r.status === 401 || r.status === 403) return onAuthError();
      if (r.status === 201 && r.data && "reservation" in r.data) {
        const result = r.data;
        const created = result.group ?? [result.reservation];
        setData((d) => ({ ...d, reservations: [...created, ...d.reservations.filter((x) => !created.some((c) => c.code === x.code))] }));
        const paid = f.payNow ? await registerPayment(result.reservation.code) : false;
        if (f.payNow && !paid) setPayFailed(true);
        setDone(result);
        toast(paid ? `Reserva ${result.reservation.code} creada y pago de ${cop(payAmount)} registrado` : `Reserva ${result.reservation.code} creada`);
        return;
      }
      if (r.status === 422 && r.data && "fields" in r.data) {
        setServer((r.data as ValidationError).fields);
        setError("Revisa los campos marcados.");
        return;
      }
      // Alguien la ocupó primero: se trae la ocupación al día para proponer las que siguen libres.
      if (r.status === 409) await reload().catch(() => {});
      setError(ERRORS[(r.data as ApiError | null)?.error ?? ""] ?? "No se pudo crear la reserva. Inténtalo de nuevo.");
    } catch {
      setError("Error de conexión. Inténtalo de nuevo.");
    } finally {
      setSaving(null);
    }
  }

  if (done)
    return (
      <Created
        result={done}
        payFailed={payFailed}
        onClose={onClose}
        onOpen={() => {
          onClose();
          go(paths.reserva(done.reservation.code));
        }}
      />
    );

  // Una sola lista, por número de cabaña como se conocen en la finca: cada una con su tipo, personas, precio y si está libre.
  // Al final, «cualquiera libre» por tipo: al guardar se asigna la primera cabaña libre todas las noches (como en la web).
  const cabinOptions = [
    ...cabins
      .flatMap((c) =>
        Array.from({ length: c.units }, (_, i) => {
          const u = i + 1;
          const ok = !range || unitFree(occ, c.units, c.id, u, range.ci, range.co);
          return {
            n: unitLabel(c, u),
            value: pickValue(c.id, String(u)),
            label: cabinName(c, u),
            description: `${c.nombre} · ${peopleText(c)} · desde ${cop(rateFrom(c).price)}${range ? (ok ? " · Libre" : " · Ocupada en esas fechas") : ""}`,
            keywords: `${c.nombre} ${unitLabel(c, u)}`,
          };
        }),
      )
      .sort((x, y) => (Number(x.n) || Infinity) - (Number(y.n) || Infinity) || x.n.localeCompare(y.n))
      .map((o) => ({ value: o.value, label: o.label, description: o.description, keywords: o.keywords })),
    ...cabins
      .filter((c) => c.units > 1)
      .map((c) => ({
        value: pickValue(c.id, ""),
        label: `Cualquiera libre · ${c.nombre}`,
        description: `${peopleText(c)} · desde ${cop(rateFrom(c).price)} · se asigna la primera libre en esas fechas`,
        keywords: c.nombre,
      })),
  ];
  const picked = (typeId: string, u: string) => pickValue(typeId, u || (typeOf(typeId)?.units === 1 ? "1" : ""));
  const pick = (v: string) => {
    const [typeId, u] = v.split(":");
    return { type: typeId, unit: u ?? "" };
  };
  // Si cobra desde más personas de las que vienen, se avisa: se cobra la primera fila de su tabla.
  const minNote = (typeId: string, people: number) => {
    const t = typeOf(typeId);
    const from = personSteps(t?.preciosPersonas)[0];
    return t && from && people < from
      ? `Esta cabaña cobra desde ${plural(from, "persona", "personas")}: con ${people} se cobra la tarifa de ${from}.`
      : undefined;
  };

  // Si dos cabañas de distinto tipo se llaman igual, se agrega el tipo.
  const allNames = cabins.flatMap((c) => Array.from({ length: c.units }, (_, i) => cabinLabel(c.id, i + 1)));
  const nameOf = (typeId: string, u: number) => {
    const name = cabinLabel(typeId, u);
    return allNames.filter((n) => n === name).length > 1 ? `${name} (${typeOf(typeId)?.nombre.replace(/^Cabaña /, "")})` : name;
  };
  // Cabañas libres en esas fechas para la fila `i`, si la elegida no tiene cupo: un clic la cambia.
  const freeOptions = (i: number) => {
    if (!taken[i] || !range) return null;
    const people = all[i].adults + all[i].children;
    const list = freeFor(i);
    return (
      <div className="col-span-2 flex flex-col gap-2 rounded-[14px] bg-success-soft px-3 py-2.5 text-[12.5px] text-success">
        {list.length ? (
          <>
            <p className="font-semibold">{`Libres en esas fechas para ${plural(people, "persona", "personas")}. Elige una:`}</p>
            <div className="flex flex-wrap gap-1.5">
              {list.map((c) => (
                <Button
                  key={`${c.cabinTypeId}:${c.unit}`}
                  size="sm"
                  variant="secondary"
                  className="h-auto! min-h-9 max-w-full py-1.5 text-left whitespace-normal!"
                  onClick={() => (i ? setX(i - 1, { type: c.cabinTypeId, unit: String(c.unit) }) : set({ type: c.cabinTypeId, unit: String(c.unit) }))}
                >
                  {`${nameOf(c.cabinTypeId, c.unit)} · ${cop(computeQuote(typeOf(c.cabinTypeId)!, range.ci, range.co, people, data.seasons, pct).total)}`}
                </Button>
              ))}
            </div>
          </>
        ) : (
          <p className="font-semibold">{`Ninguna otra cabaña para ${plural(people, "persona", "personas")} está libre todas esas noches. Cambia las fechas.`}</p>
        )}
      </div>
    );
  };

  return (
    // Se cierra con la X, con Cancelar o con un clic afuera.
    <Modal
      onClose={onClose}
      labelledBy="nr-title"
      dismissOnBackdrop
      initialFocus="[data-autofocus] button, [data-autofocus] input"
      className="m-auto w-[calc(100%-32px)] max-w-[1400px] rounded-[26px] p-0"
    >
      <div className="flex flex-col gap-5 p-4 pb-0 sm:p-5 sm:pb-0">
        <div className="flex items-start gap-3.5">
          <span aria-hidden="true" className="grid size-10 flex-none place-items-center rounded-full bg-success-soft text-success">
            <CalendarIcon size={18} variant="plus" />
          </span>
          <div className="min-w-0 flex-1 pt-1">
            <h2 id="nr-title" className="text-[18px] font-bold tracking-[-0.02em] text-ink">
              Nueva reserva
            </h2>
            <p className="text-[13.5px] text-ink-muted">
              Si ya pagó, registra el pago aquí mismo. Si no, la cabaña queda apartada 24 horas mientras llega el abono.
            </p>
          </div>
          <IconButton label="Cerrar" onClick={onClose} className="flex-none">
            <CloseIcon size={18} />
          </IconButton>
        </div>

        {/* Tres columnas en pantallas anchas: estadía, huésped y pago (con el resumen). En el celular, una debajo de otra. */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)_minmax(0,1fr)] lg:gap-0">
          {/* Estadía */}
          {/* En pantallas anchas, la estadía y el pago quedan fijos mientras se baja por los huéspedes (la columna que crece). */}
          <section aria-labelledby="nr-stay" className="flex min-w-0 flex-col gap-3 pb-4 lg:pr-6">
            <div className="flex flex-col gap-3 lg:sticky lg:top-5">
              <h3 id="nr-stay" className="flex items-center gap-2 text-[12px] font-bold tracking-[.06em] text-ink-muted uppercase">
                <HomeIcon size={14} />
                Estadía
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Cabaña" className="col-span-2" error={err("cabinTypeId")} hint={minNote(f.type, guests)}>
                  {(p) => (
                    <div data-autofocus className="contents">
                      <Combobox
                        id={p.id}
                        describedBy={p["aria-describedby"]}
                        value={picked(f.type, f.unit)}
                        onChange={(v) => set(pick(v))}
                        options={cabinOptions}
                        searchPlaceholder="Número o tipo de cabaña…"
                      />
                    </div>
                  )}
                </Field>
                <Field label="Llegada y salida" className="col-span-2" error={takenErr(0) ?? err("checkIn")}>
                  {(p) => (
                    <div data-dates className="contents">
                      <DateRangePicker
                        id={p.id}
                        describedBy={p["aria-describedby"]}
                        invalid={!!p["aria-invalid"]}
                        mode="nights"
                        from={f.checkIn}
                        to={f.checkOut}
                        min={today}
                        marks={marks}
                        legend
                        onChange={(checkIn, checkOut) => set({ checkIn, checkOut })}
                        placeholder="Elegir fechas"
                      />
                    </div>
                  )}
                </Field>
                {freeOptions(0)}
                <div className="col-span-2 grid grid-cols-2 gap-3">
                  <Field label="Adultos" error={err("adults")}>
                    {(p) => <Stepper id={p.id} value={f.adults} onChange={(v) => set({ adults: v })} min={1} max={type?.maxPersonas ?? 20} />}
                  </Field>
                  <Field label="Niños">
                    {(p) => (
                      <Stepper id={p.id} value={f.children} onChange={(v) => set({ children: v })} min={0} max={Math.max(0, (type?.maxPersonas ?? 20) - 1)} />
                    )}
                  </Field>
                </div>
                {extra.map((c, i) => {
                  const t = typeOf(c.type);
                  return (
                    <fieldset key={i} className="col-span-2 grid grid-cols-2 gap-3 rounded-[18px] border border-line p-3">
                      <legend className="flex w-full items-center justify-between gap-2 px-1 text-[13px] font-semibold text-ink">{`Cabaña ${i + 2}`}</legend>
                      <div className="col-span-2 -mt-2 flex items-start justify-end">
                        <Button size="sm" variant="ghost" icon={<CloseIcon size={14} />} onClick={() => setExtra((xs) => xs.filter((_, j) => j !== i))}>
                          Quitar
                        </Button>
                      </div>
                      <Field label="Cabaña" className="col-span-2" error={takenErr(i + 1) ?? err(`more.${i}`)} hint={minNote(c.type, c.adults + c.children)}>
                        {(p) => (
                          <Combobox
                            id={p.id}
                            describedBy={p["aria-describedby"]}
                            value={picked(c.type, c.unit)}
                            onChange={(v) => setX(i, pick(v))}
                            options={cabinOptions}
                            searchPlaceholder="Número o tipo de cabaña…"
                          />
                        )}
                      </Field>
                      {freeOptions(i + 1)}
                      <Field label="Adultos">
                        {(p) => <Stepper id={p.id} value={c.adults} onChange={(v) => setX(i, { adults: v })} min={1} max={t?.maxPersonas ?? 20} />}
                      </Field>
                      <Field label="Niños">
                        {(p) => (
                          <Stepper
                            id={p.id}
                            value={c.children}
                            onChange={(v) => setX(i, { children: v })}
                            min={0}
                            max={Math.max(0, (t?.maxPersonas ?? 20) - 1)}
                          />
                        )}
                      </Field>
                    </fieldset>
                  );
                })}
                {all.length < MAX_GROUP_CABINS && (
                  <div className="col-span-2">
                    <Button
                      variant="secondary"
                      icon={<PlusIcon size={14} />}
                      onClick={() => setExtra((xs) => [...xs, { type: f.type, unit: "", adults: 2, children: 0 }])}
                    >
                      Agregar otra cabaña
                    </Button>
                    {extra.length > 0 && (
                      <p className="mt-1.5 text-[12.5px] text-ink-muted">Mismas fechas y huésped. Se crea con un solo código, un solo pago y un solo correo.</p>
                    )}
                  </div>
                )}
                <div className="col-span-2">
                  <Switch checked={f.pet} onChange={(v) => set({ pet: v })} label="Viene con mascota" description="Sin costo adicional, según las políticas." />
                </div>
              </div>
            </div>
          </section>

          {/* Huésped */}
          <section
            aria-labelledby="nr-guest"
            className="flex min-w-0 flex-col gap-3 border-t border-line pt-4 pb-3 lg:border-t-0 lg:border-r lg:border-l lg:px-6 lg:pt-0"
          >
            <div className="flex flex-col gap-3">
              <h3 id="nr-guest" className="flex items-center gap-2 text-[12px] font-bold tracking-[.06em] text-ink-muted uppercase">
                <UsersIcon size={14} />
                Huéspedes
              </h3>
              <div className="grid grid-cols-2 gap-3">
                {/* El titular, en la misma tarjeta que los acompañantes: nombre, contacto y documento. */}
                <PersonCard
                  legend="Titular de la reserva"
                  tone="blue"
                  badge={initials(f) || "1"}
                  title={joinName(f) || "Titular"}
                  subtitle={
                    joinName(f)
                      ? ["Titular", f.docNumber ? `${f.docType} ${f.docNumber.toUpperCase()}` : "Sin documento"].join(" · ")
                      : "A su nombre queda la reserva"
                  }
                >
                  <NameGrid
                    parts={f}
                    onChange={(key, value) => set({ [key]: value })}
                    err={(key) => err(`guest.${key}`) ?? (key === "firstName" ? err("guest.fullName") : undefined)}
                  />
                  <CardSection grid>
                    <Field label="Celular (WhatsApp)" error={err("guest.phone")}>
                      {(p) => (
                        <input
                          {...p}
                          type="tel"
                          inputMode="tel"
                          autoComplete="off"
                          maxLength={24}
                          value={f.phone}
                          onChange={(e) => set({ phone: e.target.value })}
                          placeholder={PLACEHOLDER.phone}
                          className={adminInput}
                        />
                      )}
                    </Field>
                    <Field label={<Optional>Ciudad</Optional>} error={err("guest.city")}>
                      {(p) => (
                        <input
                          {...p}
                          type="text"
                          autoComplete="off"
                          maxLength={80}
                          value={f.city}
                          placeholder={PLACEHOLDER.city}
                          onChange={(e) => set({ city: e.target.value })}
                          className={adminInput}
                        />
                      )}
                    </Field>
                    {/* Si no se sabe el correo del huésped, el equipo puede usar el suyo (el de su cuenta): la confirmación le llega a
                      quien tomó la reserva, que se la reenvía. */}
                    <Field
                      label="Correo"
                      hint={
                        myEmail && f.email.trim().toLowerCase() === myEmail.toLowerCase()
                          ? "Es tu correo: la confirmación te llega a ti para que se la reenvíes al huésped."
                          : "Ahí le llega la confirmación."
                      }
                      className="min-[420px]:col-span-2"
                      error={err("guest.email")}
                    >
                      {(p) => (
                        <div className="flex min-w-0 gap-2">
                          <input
                            {...p}
                            type="email"
                            inputMode="email"
                            autoComplete="off"
                            maxLength={160}
                            value={f.email}
                            placeholder={PLACEHOLDER.email}
                            onChange={(e) => set({ email: e.target.value })}
                            className={`${adminInput} min-w-0 flex-1`}
                          />
                          {myEmail && (
                            <Button
                              variant="secondary"
                              icon={<UserIcon size={14} />}
                              disabled={f.email.trim().toLowerCase() === myEmail.toLowerCase()}
                              onClick={() => set({ email: myEmail })}
                              className="flex-none"
                            >
                              Usar mi correo
                            </Button>
                          )}
                        </div>
                      )}
                    </Field>
                  </CardSection>
                  <CardSection>
                    <fieldset className="flex min-w-0 flex-col gap-1.5">
                      <legend className="mb-1.5 text-[13px] font-semibold text-ink">Tipo de documento</legend>
                      <Segmented label="Tipo de documento del titular" size="sm" value={f.docType} onChange={(v) => set({ docType: v })} options={DOCS} />
                    </fieldset>
                    <Field label="Número de documento" hint="Sin puntos ni espacios." error={err("guest.docNumber")}>
                      {(p) => (
                        <input
                          {...p}
                          type="text"
                          autoComplete="off"
                          inputMode={f.docType === "Pasaporte" ? "text" : "numeric"}
                          maxLength={15}
                          value={f.docNumber}
                          placeholder={docPlaceholder(f.docType)}
                          onChange={(e) => set({ docNumber: e.target.value.replace(/[^A-Za-z0-9]/g, "") })}
                          className={`${adminInput} tabular-nums`}
                        />
                      )}
                    </Field>
                  </CardSection>
                </PersonCard>
                <CompanionFields list={f.companions} onChange={(companions) => set({ companions })} people={people} err={err} />
                <Field label="Notas (opcional)" className="col-span-2" error={err("specialRequests")}>
                  {(p) => (
                    <textarea
                      {...p}
                      rows={2}
                      maxLength={1000}
                      value={f.notes}
                      onChange={(e) => set({ notes: e.target.value })}
                      className={`${adminInput} resize-y`}
                    />
                  )}
                </Field>
              </div>
            </div>
          </section>

          {/* Pago */}
          <section
            aria-labelledby="nr-pay"
            className="flex min-w-0 flex-col gap-3 border-t border-line pt-4 pb-4 lg:sticky lg:top-5 lg:self-start lg:border-t-0 lg:pt-0 lg:pl-6"
          >
            <h3 id="nr-pay" className="flex items-center gap-2 text-[12px] font-bold tracking-[.06em] text-ink-muted uppercase">
              <WalletIcon size={14} />
              Pago
            </h3>
            {/* El total siempre a la vista: alojamiento más decoraciones (sin fechas, solo las decoraciones elegidas). */}
            <div aria-live="polite" className="rounded-[16px] bg-panel px-4 py-3 ring-1 ring-line ring-inset">
              <p className="text-[12px] font-medium text-ink-muted">Total de la reserva</p>
              <p className="mt-0.5 text-[24px] leading-tight font-semibold tracking-[-0.02em] text-ink tabular-nums">{quote ? cop(quote.total) : "—"}</p>
              <p className="mt-0.5 text-[12px] text-ink-subtle">
                {quote
                  ? `${quote.addons ? `Alojamiento ${cop(quote.total - quote.addons)} + decoraciones ${cop(quote.addons)} · ` : ""}abono ${cop(quote.deposit)}`
                  : addons.length
                    ? `Elige las fechas para ver el alojamiento · decoraciones ${cop(addonsTotal(addons))}`
                    : "Elige las fechas para ver el valor."}
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <p className="text-[13px] font-semibold text-ink">Decoraciones</p>
              <AddonPicker
                options={decoOptions}
                value={f.addons}
                onChange={(ids) => set({ addons: ids })}
                custom={f.customAddons}
                onCustom={(customAddons) => set({ customAddons })}
              />
              {err("addons") && <FieldError>{err("addons")}</FieldError>}
              <p className="text-[12px] text-ink-muted">Se suman al total y se pagan con el saldo: el abono no cambia.</p>
            </div>
            <Switch
              checked={f.special}
              onChange={(v) => set({ special: v, total: v && !f.total && rate ? rate.total : f.total })}
              label="Precio especial"
              description={
                rate
                  ? `Tarifa vigente: ${cop(rate.total)}${addons.length ? " (alojamiento, sin decoraciones)" : ""}. Úsalo si acordaste otro valor con el huésped.`
                  : "Úsalo si acordaste otro valor con el huésped."
              }
            />
            {f.special && (
              <Field label={addons.length ? "Total acordado del alojamiento" : "Total acordado"} error={err("total")} className="max-w-[260px]">
                {(p) => (
                  <MoneyInput id={p.id} value={f.total} onChange={(v) => set({ total: v })} invalid={!!p["aria-invalid"]} describedBy={p["aria-describedby"]} />
                )}
              </Field>
            )}
            <Switch
              checked={f.payNow}
              onChange={(v) => set({ payNow: v })}
              label="El huésped ya pagó"
              description="Registra el pago completo, el abono u otro valor. La reserva queda confirmada al crearla."
            />
            {f.payNow ? (
              <PaymentFields
                options={payOptions}
                choice={payChoice}
                onChoice={(c) => set({ payChoice: c })}
                custom={f.payCustom}
                onCustom={(n) => set({ payCustom: n })}
                amountError={payAmountError}
                method={f.payMethod}
                onMethod={(m) => set({ payMethod: m })}
                amount={payAmount}
                cash={f.payCash}
                onCash={(n) => set({ payCash: n })}
                note={f.payNote}
                onNote={(s) => set({ payNote: s })}
                tried={tried}
              />
            ) : (
              <p className="rounded-[14px] bg-warning-soft px-3 py-2.5 text-[12.5px] leading-relaxed text-warning">
                Sin pago, la cabaña queda <strong>apartada 24 horas</strong> (como máximo, hasta el final del día de llegada). Si el abono no llega en ese
                plazo, la reserva vence, la cabaña queda libre y le avisamos al huésped. Desde su ficha puedes darle otras 24 horas.
              </p>
            )}
            {quote && quotes && range && alloc.every(Boolean) && (
              <Callout tone="success">
                {extra.length > 0 ? (
                  <>
                    <span className="font-semibold">{plural(all.length, "cabaña", "cabañas")}</span> · {fmtDate(range.ci)} → {fmtDate(range.co)} ·{" "}
                    {plural(nightsBetween(range.ci, range.co), "noche", "noches")}
                    <span className="mt-1 block">
                      {all.map((c, i) => (
                        <span key={i} className="block">
                          {`${cabinLabel(c.type, alloc[i])} · ${plural(c.adults + c.children, "persona", "personas")} · ${cop(quotes[i].total)}`}
                        </span>
                      ))}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="font-semibold">{cabinLabel(type!.id, unit ?? undefined)}</span>
                    {unit ? "" : " (la unidad se asigna al crear)"} · {fmtDate(range.ci)} → {fmtDate(range.co)} ·{" "}
                    {plural(nightsBetween(range.ci, range.co), "noche", "noches")} · {plural(guests, "persona", "personas")}
                  </>
                )}
                <span className="mt-1 block">
                  Total <strong>{cop(quote.total)}</strong>
                  {quote.adjustment ? ` (${quote.adjustment < 0 ? "descuento" : "recargo"} de ${cop(Math.abs(quote.adjustment))})` : ""}
                  {quote.addons ? ` · incluye decoraciones por ${cop(quote.addons)}` : ""} · abono para confirmar <strong>{cop(quote.deposit)}</strong>
                </span>
                {f.payNow && payAmount > 0 && !payAmountError && (
                  <span className="mt-1 block">
                    {`Se registra un pago de ${cop(payAmount)}: la reserva queda confirmada`}
                    {payAmount < quote.total ? ` y con un saldo de ${cop(quote.total - payAmount)} por cobrar.` : " y pagada por completo."}
                  </span>
                )}
              </Callout>
            )}
            {error && <FieldError>{error}</FieldError>}
          </section>
        </div>
      </div>
      <div className="sticky bottom-0 z-10 flex flex-col-reverse gap-2 rounded-b-[26px] border-t border-line bg-[color-mix(in_srgb,var(--color-canvas)_70%,var(--color-paper))] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end sm:px-6">
        {conflict && (
          <p className="text-[13px] font-semibold text-error max-sm:order-last sm:mr-auto">
            {taken.some((t, i) => t && freeFor(i).length > 0)
              ? "Elige una cabaña libre o cambia las fechas para crear la reserva."
              : "Cambia las fechas para crear la reserva."}
          </p>
        )}
        <Button onClick={onClose}>Cancelar</Button>
        <Button
          variant="primary"
          loading={busy}
          disabled={conflict || (tried && blocked)}
          icon={conflict || (blocked && tried) ? <WarningIcon size={14} /> : <CheckIcon size={14} />}
          onClick={save}
        >
          {f.payNow && payAmount > 0 && !payAmountError ? `Crear y registrar ${cop(payAmount)}` : "Crear reserva"}
        </Button>
      </div>
    </Modal>
  );
}

// Reserva creada: confirmada si se registró un pago; si no, sin confirmar y con la cabaña apartada hasta su plazo.
function Created({ result, payFailed, onClose, onOpen }: { result: ManualReservationResult; payFailed: boolean; onClose: () => void; onOpen: () => void }) {
  const { data, cabinLabel } = useAdmin();
  // La reserva puede actualizarse en vivo (p. ej. otro miembro del equipo registró el abono): se muestra la versión más reciente.
  const lead: Reservation = data.reservations.find((x) => x.code === result.reservation.code) ?? result.reservation;
  // Varias cabañas: el estado es el de la principal y los valores, los del grupo.
  const group = (result.group ?? [result.reservation]).map((g) => data.reservations.find((x) => x.code === g.code) ?? g);
  const r = groupMoney(group.length ? group : [lead]);
  const paid = r.status !== "pending_deposit";
  return (
    <Modal onClose={onClose} labelledBy="nr-done" className="m-auto w-[calc(100%-32px)] max-w-[600px] rounded-[26px] p-0">
      <div className="flex flex-col gap-4 p-5 sm:p-6">
        <div className="flex items-start gap-3.5">
          <span aria-hidden="true" className="grid size-10 flex-none place-items-center rounded-full bg-success-soft text-success">
            <CheckIcon size={18} />
          </span>
          <div className="min-w-0 pt-1">
            <h2 id="nr-done" className="text-[18px] font-bold tracking-[-0.02em] text-ink">
              {`Reserva ${r.code} creada`}
            </h2>
            <p className="text-[13.5px] text-ink-muted">
              {r.guest.fullName} · {group.length > 1 ? group.map((g) => cabinLabel(g.cabinTypeId, g.unit)).join(", ") : cabinLabel(r.cabinTypeId, r.unit)} ·{" "}
              {fmtDate(r.checkIn)} → {fmtDate(r.checkOut)}
            </p>
          </div>
        </div>
        {payFailed && !paid && (
          <Callout tone="warning" role="alert">
            La reserva quedó creada, pero <strong>el pago no se pudo registrar</strong>. Ábrela y regístralo desde su ficha.
          </Callout>
        )}
        {paid ? (
          <Callout tone="success">
            {r.status === "confirmed"
              ? r.paid >= r.quote.total
                ? `Confirmada y pagada por completo (${cop(r.paid)}).`
                : `Confirmada. Pago de ${cop(r.paid)} registrado; queda un saldo de ${cop(r.quote.total - r.paid)}.`
              : "La reserva ya no está pendiente de pago."}
          </Callout>
        ) : (
          <p className="text-[14px] text-ink">
            Queda <strong>sin confirmar</strong> hasta que pague el abono de <strong>{cop(r.quote.deposit)}</strong> (o el total de{" "}
            <strong>{cop(r.quote.total)}</strong>). La cabaña está apartada hasta el <strong>{period(fmtHold(r.depositDueAt))}</strong> Cuando el huésped pague,
            regístralo en la reserva: se confirma y le llega el correo.
          </p>
        )}
      </div>
      <div className="sticky bottom-0 z-10 flex flex-col-reverse gap-2 rounded-b-[26px] border-t border-line bg-[color-mix(in_srgb,var(--color-canvas)_70%,var(--color-paper))] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end sm:px-6">
        <Button onClick={onClose}>Cerrar</Button>
        <Button variant="secondary" onClick={onOpen}>
          Ver la reserva
        </Button>
      </div>
    </Modal>
  );
}

// Suma de las tarifas de varias cabañas (el abono, el ajuste y el total del grupo).
function sumQuotes(qs: Quote[]): Quote {
  if (qs.length === 1) return qs[0];
  const add = (f: (q: Quote) => number) => qs.reduce((s, q) => s + f(q), 0);
  const adjustment = add((q) => q.adjustment ?? 0);
  return {
    ...qs[0],
    base: add((q) => q.base),
    extraAmount: add((q) => q.extraAmount),
    total: add((q) => q.total),
    deposit: add((q) => q.deposit),
    balance: add((q) => q.balance),
    ...(adjustment ? { adjustment } : { adjustment: undefined }),
  };
}

// Unidad de cada cabaña (0 = sin cupo): la elegida si está libre o la primera libre; la siguiente del mismo tipo ya no ve
// las anteriores, como lo hace el servidor.
function allocate(all: Extra[], cabins: { id: string; units: number }[], occ: Occupancy, range: { ci: string; co: string } | null): number[] {
  let taken = occ.blocks;
  return all.map((c) => {
    const t = cabins.find((x) => x.id === c.type);
    if (!t || !range) return 0;
    const o = { reservations: occ.reservations, blocks: taken };
    const u = c.unit ? (unitFree(o, t.units, t.id, Number(c.unit), range.ci, range.co) ? Number(c.unit) : 0) : findUnit(o, t.units, t.id, range.ci, range.co);
    if (u) taken = [...taken, { cabinTypeId: t.id, unit: u, from: range.ci, to: addDays(range.co, -1) }];
    return u;
  });
}
