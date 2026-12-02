import { EMPTY_FORM, type Form } from "@/components/booking/wizard/form";
import type { GroupRow } from "@/components/booking/wizard/group";

// Borrador de la reserva en esta pestaña: recargar la página no borra lo que el huésped ya escribió.
// sessionStorage (no localStorage): los datos personales no quedan guardados en el equipo al cerrar la pestaña.
export type Draft = {
  search: string; // parámetros de la URL con que se abrió el formulario
  step: number;
  ci: string | null;
  co: string | null;
  adults: number;
  children: number;
  type: string | null;
  rows: GroupRow[] | null;
  f: Form;
};

const KEY = "vf-reserva-borrador";

export function readDraft(): Draft | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(KEY) || "null") as Partial<Draft> | null;
    if (!d || typeof d !== "object" || typeof d.f !== "object" || !d.f) return null;
    const f = { ...EMPTY_FORM, ...d.f, website: "" };
    if (!Array.isArray(f.decoItems)) f.decoItems = [];
    const rows = Array.isArray(d.rows) && d.rows.every((r) => typeof r?.type === "string") ? d.rows : null;
    return {
      search: typeof d.search === "string" ? d.search : "",
      step: typeof d.step === "number" ? d.step : 1,
      ci: typeof d.ci === "string" ? d.ci : null,
      co: typeof d.co === "string" ? d.co : null,
      adults: typeof d.adults === "number" ? d.adults : 2,
      children: typeof d.children === "number" ? d.children : 0,
      type: typeof d.type === "string" ? d.type : null,
      rows,
      f,
    };
  } catch {
    return null;
  }
}

export function saveDraft(d: Draft) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...d, f: { ...d.f, website: "" } }));
  } catch {}
}

export function clearDraft() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {}
}
