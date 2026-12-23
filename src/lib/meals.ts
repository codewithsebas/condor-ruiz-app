// Desayunos: el menú que crea el equipo (panel → Desayunos) y lo que pide cada reserva (cuántas personas, a
// qué hora y lo que quiere cada una, con su precio). Lo comparten el servidor, el modo simulado y el panel.
import { cop, plural } from "@/lib/format";
import { fmtTime } from "@/lib/site";
import type { Companion, FieldErrors, Meal, MealItem, MealPick } from "@/lib/types";

export const MENU_LIMITS = { name: 60, description: 200, max: 40, maxPrice: 20_000_000 }; // `max`: cuántos hay en el menú
export const MAX_MEAL_PEOPLE = 99;
export const MAX_MEAL_QTY = 99; // de cada cosa, por persona
export const MEAL_NOTE = 120;
const WHO = 120;

const text = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");

// Algo del menú que llega de afuera, limpio (sin validar). Sin precio: 0.
export const cleanMenuItem = (b: { name?: unknown; description?: unknown; price?: unknown; visible?: unknown }) => ({
  name: text(b.name),
  description: text(b.description),
  price: Number(b.price ?? 0),
  visible: b.visible !== false,
});
const validPrice = (n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MENU_LIMITS.maxPrice;
// Errores por campo.
export function invalidMenuItem(d: { name: string; description: string; price: number }): FieldErrors {
  const f: FieldErrors = {};
  if (!d.name || d.name.length > MENU_LIMITS.name) f.name = `Escribe el nombre (máximo ${MENU_LIMITS.name} caracteres).`;
  if (d.description.length > MENU_LIMITS.description) f.description = `La descripción admite hasta ${MENU_LIMITS.description} caracteres.`;
  if (!validPrice(d.price)) f.price = "Escribe el precio en pesos, sin decimales.";
  return f;
}

// Un pedido guardado. Los primeros eran de un solo plato ({ itemId, dish }), sin precio ni cantidad: se leen como uno.
function readPick(v: unknown): MealPick {
  const p = (v ?? {}) as Partial<MealPick> & { itemId?: string | null; dish?: string };
  const items = Array.isArray(p.items) ? p.items : p.dish ? [{ id: p.itemId ?? null, name: p.dish, price: 0, qty: 1 }] : [];
  return { who: p.who ?? "", items, note: p.note ?? "" };
}
export const mealPicks = (m: Meal | null | undefined): MealPick[] => (m?.picks ?? []).map(readPick);

// Pedido que llega de afuera: limpio, null (quitarlo) o undefined si no es válido (de 1 a 99 personas y una hora real).
// `picks` va en el orden de las personas; si nadie eligió ni dejó una nota, no se guarda.
export function cleanMeal(v: unknown): Meal | null | undefined {
  if (v === null) return null;
  const { people, time, picks } = (v ?? {}) as Partial<Meal>;
  if (!Number.isInteger(people) || people! < 1 || people! > MAX_MEAL_PEOPLE) return undefined;
  if (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return undefined;
  if (picks !== undefined && (!Array.isArray(picks) || picks.length > people!)) return undefined;
  const clean: MealPick[] = [];
  for (const p of (picks ?? []).map(readPick)) {
    const items = p.items.map((x) => ({
      id: typeof x?.id === "string" ? x.id.slice(0, 40) : null,
      name: text(x?.name),
      price: x?.price ?? 0,
      qty: x?.qty ?? 1,
    }));
    const pick = { who: text(p.who), items, note: text(p.note) };
    if (pick.who.length > WHO || pick.note.length > MEAL_NOTE || items.length > MENU_LIMITS.max) return undefined;
    if (items.some((x) => !Number.isInteger(x.qty) || x.qty < 1 || x.qty > MAX_MEAL_QTY)) return undefined;
    if (items.some((x) => !x.name || x.name.length > MENU_LIMITS.name || !validPrice(x.price))) return undefined;
    clean.push(pick);
  }
  return { people: people!, time, ...(clean.some((p) => p.items.length || p.note) && { picks: clean }) };
}

// "2 personas · 8:00 a. m."
export const mealText = (m: Meal) => `${plural(m.people, "persona", "personas")} · ${fmtTime(m.time)}`;

// Lo que hay que preparar: "2 Huevos al gusto · 1 Café · 1 sin elegir". Vacío si nadie ha elegido.
export function mealDishes(m: Meal): string {
  const count = new Map<string, number>();
  const picks = mealPicks(m).filter((p) => p.items.length);
  for (const p of picks) for (const x of p.items) count.set(x.name, (count.get(x.name) ?? 0) + x.qty);
  if (!count.size) return "";
  const missing = m.people - picks.length;
  return [...[...count].map(([name, n]) => `${n} ${name}`), ...(missing > 0 ? [`${missing} sin elegir`] : [])].join(" · ");
}

// Cuánto cobrar: lo de una persona, y lo de todas en un día y en la estadía (el pedido vale para cada noche).
export const pickTotal = (p: { items: MealItem[] }) => p.items.reduce((sum, x) => sum + x.price * x.qty, 0);
// "3 Pan, Café": la cantidad, solo si es más de una.
export const pickText = (p: { items: MealItem[] }) => p.items.map((x) => (x.qty > 1 ? `${x.qty} ${x.name}` : x.name)).join(", ");
export const mealDay = (m: Meal) => mealPicks(m).reduce((sum, p) => sum + pickTotal(p), 0);
// "$45.000 por día · 2 noches: $90.000"; con una noche, solo el valor. Vacío si no cuesta nada.
export function chargeText(day: number, nights: number): string {
  if (!day) return "";
  return nights > 1 ? `${cop(day)} por día · ${plural(nights, "noche", "noches")}: ${cop(day * nights)}` : cop(day);
}
export const mealSummary = (m: Meal) => [mealText(m), mealDishes(m)].filter(Boolean).join(" · ");

// Quién es la persona `i` (desde 0): el titular y sus acompañantes. En una reserva con varias cabañas los acompañantes son
// de todo el grupo y no se sabe quién duerme en cuál: van sin nombre.
export function mealPerson(r: { guest: { fullName: string }; companions?: Companion[]; groupCode?: string | null }, i: number): string {
  if (r.groupCode) return "";
  return i === 0 ? r.guest.fullName : (r.companions?.[i - 1]?.fullName ?? "");
}
export const personLabel = (who: string, i: number) => who || `Persona ${i + 1}`;
