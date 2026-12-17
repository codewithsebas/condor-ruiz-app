"use client";

// Piezas de las listas del panel, con el formato de Reservas: buscador suelto, tabla en tarjeta de papel y encabezado.
// Teléfono y tablet: cada página muestra su lista de tarjetas (la tabla, con sus acciones, necesita el ancho de xl). Si aun
// así no cabe, por ejemplo con el menú lateral abierto, la tabla se desplaza dentro de su tarjeta.
import type { MouseEvent, ReactNode } from "react";
import { SearchIcon } from "@/components/ui/icons";
import { adminInput } from "@/components/admin/shared";

export const LIST_CARD_BASE = "overflow-x-auto bg-paper! shadow-[0_1px_2px_rgb(0_0_0/0.04)] ring-1 ring-line";
export const LIST_CARD = `hidden xl:block ${LIST_CARD_BASE}`;
export const LIST_ROW = "group cursor-pointer transition-colors";
export const LIST_ROW_HOVER = "hover:bg-canvas/70";
export const LIST_ROW_LATEST = "bg-yellow-soft/70 hover:bg-yellow-soft";
export const LIST_MOBILE_ROW = "flex w-full flex-col gap-1.5 rounded-[20px] p-4 text-left ring-1 ring-line transition-colors";

export function ListTableHead({ columns, right = [] }: { columns: string[]; right?: string[] }) {
  return (
    <thead className="border-b border-line bg-canvas/70 text-left text-[12px] font-semibold text-ink-muted">
      <tr>
        {columns.map((h) => (
          <th key={h} scope="col" className={`px-4 py-2.5 font-semibold ${right.includes(h) ? "text-right" : ""}`}>
            {h}
          </th>
        ))}
      </tr>
    </thead>
  );
}

export function ListSearch({
  id,
  label,
  value,
  onChange,
  placeholder,
  className = "",
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  className?: string;
}) {
  return (
    <div className={`relative min-w-0 ${className}`}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <SearchIcon size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted" />
      <input id={id} type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={`${adminInput} pl-8!`} />
    </div>
  );
}

// Columnas de las tablas de Reservas, Pagos y Clientes, compartidas con sus pantallas de carga. `show`: desde qué ancho se
// ve la columna; antes de eso, su dato va dentro de la primera.
export type Column = { label: string; show?: string; right?: boolean };
const SM = "hidden sm:table-cell";
const MD = "hidden md:table-cell";
const LG = "hidden lg:table-cell";
const ACTIONS: Column = { label: "Acciones", right: true };
export const RESERVATION_COLUMNS: Column[] = [
  { label: "Huésped" },
  { label: "Cabaña", show: LG },
  { label: "Estadía", show: MD },
  { label: "Estado" },
  { label: "Pago", show: SM },
  { label: "Total", show: SM, right: true },
  { label: "Creada", show: "hidden 2xl:table-cell" },
  ACTIONS,
];
export const RECEIVED_COLUMNS: Column[] = [
  { label: "Huésped" },
  { label: "Cabaña", show: LG },
  { label: "Fecha", show: MD },
  { label: "Concepto", show: SM },
  { label: "Valor", right: true },
];
export const DUE_COLUMNS: Column[] = [
  { label: "Huésped" },
  { label: "Cabaña", show: LG },
  { label: "Llegada", show: MD },
  { label: "Estado", show: SM },
  { label: "Por cobrar", right: true },
  ACTIONS,
];
export const PROOF_COLUMNS: Column[] = [
  { label: "Huésped" },
  { label: "Comprobante", show: MD },
  { label: "Abono", show: LG, right: true },
  { label: "Estado" },
  ACTIONS,
];
// Sin permiso de finanzas, la próxima llegada va en lugar del valor.
export const clientColumns = (money: boolean): Column[] => [
  { label: "Cliente" },
  { label: "Contacto", show: MD },
  { label: "Estadías", show: SM },
  money ? { label: "Valor", right: true } : { label: "Próxima" },
  { label: "Valoración", show: `${LG} lg:pl-8` },
  ACTIONS,
];

// Tabla en su tarjeta de papel; si no cabe, se desplaza dentro de ella.
export function ListTable({ columns, children }: { columns: Column[]; children: ReactNode }) {
  const last = columns.length - 1;
  return (
    <div className={`rounded-[20px] ring-inset ${LIST_CARD_BASE}`}>
      <table className="w-full text-[13.5px]">
        <thead className="border-b border-line bg-canvas/70 text-left text-[12px] text-ink-muted">
          <tr>
            {columns.map((c, i) => (
              <th
                key={c.label}
                scope="col"
                className={`py-2.5 font-semibold whitespace-nowrap ${i === 0 || i === last ? "px-4" : "px-2.5"} ${c.right ? "text-right" : ""} ${c.show ?? ""}`}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}

// Clases de una celda, según su lugar en la fila.
export const CELL_FIRST = "max-w-[300px] min-w-[170px] px-4 py-3";
export const CELL = "px-2.5 py-3";
export const CELL_LAST = "py-3 pr-4 pl-2";
export const CELL_SUB = "block truncate text-[12px] text-ink-muted";

// Clic en la fila: abre su ficha, salvo que el clic sea en un enlace o un botón de la fila.
export const rowClick = (open: () => void) => (e: MouseEvent<HTMLElement>) => {
  if (!(e.target as HTMLElement).closest("a, button, dialog")) open();
};
