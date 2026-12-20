"use client";

// Los demás huéspedes de una reserva (además del titular): primer nombre y primer apellido obligatorios; el documento,
// opcional; celular, correo y ciudad, opcionales y plegados para que el formulario no crezca. Caben las personas de la reserva menos el titular.
// Se usa en Nueva reserva y al editar los huéspedes desde la ficha de la reserva.
import { useState, type ReactNode } from "react";
import { MinusIcon, PlusIcon, TrashIcon, UsersIcon } from "@/components/ui/icons";
import { joinName, nameParts, type NameParts } from "@/lib/booking";
import { plural } from "@/lib/format";
import type { Companion, CompanionDocType } from "@/lib/types";
import { adminInput } from "@/components/admin/shared";
import { Button, Field, FieldError, IconButton, Segmented } from "@/components/admin/ui";

export const COMPANION_DOCS: { value: CompanionDocType; label: string }[] = [
  { value: "CC", label: "CC" },
  { value: "CE", label: "CE" },
  { value: "Pasaporte", label: "Pasaporte" },
  { value: "PPT", label: "PPT" },
  { value: "TI", label: "TI" },
  { value: "RC", label: "RC" },
];

// Nombre largo del tipo de documento (para leerlo en la ficha).
export const COMPANION_DOC_LABEL: Record<CompanionDocType, string> = {
  CC: "Cédula",
  CE: "Cédula de extranjería",
  Pasaporte: "Pasaporte",
  PPT: "PPT",
  TI: "Tarjeta de identidad",
  RC: "Registro civil",
};

export const emptyCompanion = (): Companion => ({
  fullName: "",
  firstName: "",
  middleName: "",
  lastName: "",
  secondLastName: "",
  docType: "CC",
  docNumber: "",
  phone: "",
  email: "",
  city: "",
});

// Textos de ejemplo de los campos de una persona (titular o acompañante). En los opcionales, la marca va dentro.
export const PLACEHOLDER = {
  firstName: "Ej.: María",
  middleName: "Ej.: José · opcional",
  lastName: "Ej.: Gómez",
  secondLastName: "Ej.: Ruiz · opcional",
  phone: "Ej.: 300 123 4567",
  city: "Ej.: Ibagué",
  email: "Ej.: ana@correo.com",
};
// El del número depende del tipo de documento: el pasaporte lleva letras.
export const docPlaceholder = (docType: string) => (docType === "Pasaporte" ? "Ej.: AB1234567" : docType === "SD" ? "Sin documento" : "Ej.: 1012345678");

// Nombre y apellidos por separado; el segundo de cada uno, opcional.
const NAME_FIELDS: { key: keyof NameParts; label: string; optional?: boolean }[] = [
  { key: "firstName", label: "Primer nombre" },
  { key: "middleName", label: "Segundo nombre", optional: true },
  { key: "lastName", label: "Primer apellido" },
  { key: "secondLastName", label: "Segundo apellido", optional: true },
];

// Etiqueta de un campo opcional: la marca va aparte y más suave, para que la etiqueta se lea corta.
export const Optional = ({ children }: { children: string }) => (
  <span className="inline-flex max-w-full items-baseline gap-1.5 whitespace-nowrap">
    <span className="truncate">{children}</span>
    <span className="flex-none text-[11.5px] font-medium text-ink-subtle">· opcional</span>
  </span>
);

// Iniciales del encabezado de la tarjeta: primer nombre y primer apellido.
export const initials = (p: Pick<NameParts, "firstName" | "lastName">) => (p.firstName.trim().charAt(0) + p.lastName.trim().charAt(0)).toUpperCase();

// Tarjeta de una persona (el titular o un acompañante): encabezado con sus iniciales, su nombre a medida que se escribe y,
// si se puede, el botón de quitarla; debajo, sus datos en secciones.
export function PersonCard({
  legend,
  badge,
  title,
  subtitle,
  tone = "green",
  onRemove,
  removeLabel,
  children,
}: {
  legend: string;
  badge: string;
  title: string;
  subtitle: string;
  tone?: "green" | "blue";
  onRemove?: () => void;
  removeLabel?: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="col-span-2 min-w-0 overflow-hidden rounded-[18px] border border-line bg-paper">
      <legend className="sr-only">{legend}</legend>
      <div className="flex items-center gap-3 border-b border-line bg-panel/50 px-4 py-3">
        <span
          aria-hidden="true"
          className={`grid size-9 flex-none place-items-center rounded-full text-[12.5px] font-bold tracking-[-0.01em] ${tone === "blue" ? "bg-blue text-ink" : "bg-success-soft text-success"}`}
        >
          {badge}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold text-ink">{title}</p>
          <p className="truncate text-[12px] text-ink-muted">{subtitle}</p>
        </div>
        {onRemove && (
          <IconButton label={removeLabel ?? "Quitar"} size="sm" onClick={onRemove} className="flex-none text-ink-muted hover:text-error">
            <TrashIcon size={15} />
          </IconButton>
        )}
      </div>
      <div className="flex flex-col gap-4 p-4">{children}</div>
    </fieldset>
  );
}

// Sección de la tarjeta, separada de la anterior por una línea.
export const CardSection = ({ children, grid = false }: { children: ReactNode; grid?: boolean }) => (
  <div
    className={`border-t border-dashed border-line pt-4 first:border-t-0 first:pt-0 ${grid ? "grid grid-cols-1 gap-x-3 gap-y-3 min-[420px]:grid-cols-2" : "flex flex-col gap-3"}`}
  >
    {children}
  </div>
);

// Nombre y apellidos en cuatro campos (2 × 2). `err(campo)`: el error de cada parte.
export function NameGrid({
  parts,
  onChange,
  err,
  autoFocus = false,
}: {
  parts: NameParts;
  onChange: (key: keyof NameParts, value: string) => void;
  err: (key: keyof NameParts) => string | undefined;
  autoFocus?: boolean;
}) {
  return (
    <CardSection grid>
      {NAME_FIELDS.map((f) => (
        // En los opcionales la marca va dentro del campo: así la etiqueta nunca se corta y los campos de la fila quedan alineados.
        <Field key={f.key} label={f.label} error={err(f.key)}>
          {(p) => (
            <input
              {...p}
              {...(autoFocus && f.key === "firstName" && { "data-autofocus": true })}
              type="text"
              autoComplete="off"
              autoCapitalize="words"
              maxLength={40}
              placeholder={PLACEHOLDER[f.key]}
              value={parts[f.key]}
              onChange={(e) => onChange(f.key, e.target.value)}
              className={adminInput}
            />
          )}
        </Field>
      ))}
    </CardSection>
  );
}

export function CompanionFields({
  list,
  onChange,
  people,
  err,
  offset = 0,
  note,
}: {
  list: Companion[];
  onChange: (list: Companion[]) => void;
  people: number; // personas de la reserva, con el titular
  err: (key: string) => string | undefined;
  offset?: number; // acompañantes que ya estaban (al agregar más): la numeración sigue desde ellos
  note?: string; // reemplaza la línea de ayuda bajo «Agregar huésped»
}) {
  // Con contacto desplegado: los que lo abrieron o ya traen alguno de esos datos.
  const [open, setOpen] = useState<Set<number>>(() => new Set(list.flatMap((c, i) => (c.phone || c.email || c.city ? [i] : []))));
  const cap = Math.max(0, people - 1);
  const set = (i: number, p: Partial<Companion>) => onChange(list.map((c, j) => (j === i ? { ...c, ...p } : c)));
  // Cambiar una parte del nombre guarda las cuatro (también en un acompañante de antes, que solo tenía el nombre completo).
  const setName = (i: number, key: keyof NameParts, value: string) => {
    const parts = { ...nameParts(list[i]), [key]: value };
    set(i, { ...parts, fullName: joinName(parts) });
  };
  // Ocultar celular, correo y ciudad de un acompañante: se vacían y la sección se cierra.
  const hideContact = (i: number) => {
    set(i, { phone: "", email: "", city: "" });
    setOpen((x) => new Set([...x].filter((j) => j !== i)));
  };
  const remove = (i: number) => {
    onChange(list.filter((_, j) => j !== i));
    setOpen((s) => new Set([...s].filter((j) => j !== i).map((j) => (j > i ? j - 1 : j))));
  };

  return (
    <div className="col-span-2 flex flex-col gap-3">
      {list.map((c, i) => {
        const n = offset + i + 2;
        const parts = nameParts(c);
        const name = joinName(parts);
        const doc = c.docNumber.trim() ? `${c.docType} ${c.docNumber.trim().toUpperCase()}` : "";
        return (
          <PersonCard
            key={i}
            legend={`Huésped ${n}`}
            badge={initials(parts) || String(n)}
            title={name || `Huésped ${n}`}
            subtitle={name ? [`Huésped ${n}`, doc || "Sin documento"].join(" · ") : "Nombre y apellido; el documento es opcional"}
            onRemove={() => remove(i)}
            removeLabel={`Quitar al huésped ${n}`}
          >
            <NameGrid
              parts={parts}
              onChange={(key, value) => setName(i, key, value)}
              err={(key) => err(`companions.${i}.${key}`) ?? (key === "firstName" ? err(`companions.${i}.fullName`) : undefined)}
            />
            <CardSection>
              <fieldset className="flex min-w-0 flex-col gap-1.5">
                <legend className="mb-1.5 text-[13px] font-semibold text-ink">
                  <Optional>Tipo de documento</Optional>
                </legend>
                <Segmented
                  label={`Tipo de documento del huésped ${n}`}
                  size="sm"
                  value={c.docType}
                  onChange={(v) => set(i, { docType: v })}
                  options={COMPANION_DOCS}
                />
              </fieldset>
              <Field
                label={<Optional>Número de documento</Optional>}
                hint={c.docNumber ? `${COMPANION_DOC_LABEL[c.docType]} · sin puntos ni espacios` : "Si lo tiene a mano. Sin puntos ni espacios."}
                error={err(`companions.${i}.docNumber`)}
              >
                {(p) => (
                  <input
                    {...p}
                    type="text"
                    autoComplete="off"
                    inputMode={c.docType === "Pasaporte" ? "text" : "numeric"}
                    maxLength={15}
                    value={c.docNumber}
                    placeholder={docPlaceholder(c.docType)}
                    onChange={(e) => set(i, { docNumber: e.target.value.replace(/[^A-Za-z0-9]/g, "") })}
                    className={`${adminInput} tabular-nums`}
                  />
                )}
              </Field>
            </CardSection>

            {open.has(i) ? (
              <CardSection grid>
                <Field label={<Optional>Celular</Optional>} error={err(`companions.${i}.phone`)}>
                  {(p) => (
                    <input
                      {...p}
                      type="tel"
                      inputMode="tel"
                      autoComplete="off"
                      maxLength={24}
                      value={c.phone}
                      onChange={(e) => set(i, { phone: e.target.value })}
                      placeholder={PLACEHOLDER.phone}
                      className={adminInput}
                    />
                  )}
                </Field>
                <Field label={<Optional>Ciudad</Optional>} error={err(`companions.${i}.city`)}>
                  {(p) => (
                    <input
                      {...p}
                      type="text"
                      autoComplete="off"
                      maxLength={80}
                      value={c.city}
                      placeholder={PLACEHOLDER.city}
                      onChange={(e) => set(i, { city: e.target.value })}
                      className={adminInput}
                    />
                  )}
                </Field>
                <Field label={<Optional>Correo</Optional>} className="min-[420px]:col-span-2" error={err(`companions.${i}.email`)}>
                  {(p) => (
                    <input
                      {...p}
                      type="email"
                      inputMode="email"
                      autoComplete="off"
                      maxLength={160}
                      value={c.email}
                      placeholder={PLACEHOLDER.email}
                      onChange={(e) => set(i, { email: e.target.value })}
                      className={adminInput}
                    />
                  )}
                </Field>
                {/* Cerrar la sección borra lo escrito: lo oculto nunca se guarda sin que se vea. */}
                <button
                  type="button"
                  onClick={() => hideContact(i)}
                  className="flex items-center justify-center gap-2 rounded-[14px] border border-dashed border-line-strong px-3 py-2.5 text-[13px] font-semibold text-ink-muted transition-colors hover:border-ink/40 hover:bg-panel/50 hover:text-ink min-[420px]:col-span-2"
                >
                  <MinusIcon size={14} />
                  No poner datos adicionales
                </button>
              </CardSection>
            ) : (
              <button
                type="button"
                onClick={() => setOpen((x) => new Set(x).add(i))}
                className="flex items-center justify-center gap-2 rounded-[14px] border border-dashed border-line-strong px-3 py-2.5 text-[13px] font-semibold text-ink-muted transition-colors hover:border-ink/40 hover:bg-panel/50 hover:text-ink"
              >
                <PlusIcon size={14} />
                Agregar celular, correo y ciudad
                <span className="font-normal">(opcional)</span>
              </button>
            )}
          </PersonCard>
        );
      })}
      <div>
        <Button variant="secondary" icon={<UsersIcon size={14} />} disabled={list.length >= cap} onClick={() => onChange([...list, emptyCompanion()])}>
          Agregar huésped
        </Button>
        <p className="mt-1.5 text-[12.5px] text-ink-muted">
          {note ??
            (cap === 0
              ? "Para agregar más huéspedes, sube el número de personas de la estadía."
              : list.length >= cap
                ? `Ya están todos: ${plural(people, "persona", "personas")} en la reserva.`
                : `Además del titular caben ${plural(cap - list.length, "huésped más", "huéspedes más")}. Primer nombre y primer apellido obligatorios.`)}
        </p>
        {err("companions") && <FieldError>{err("companions")}</FieldError>}
      </div>
    </div>
  );
}
