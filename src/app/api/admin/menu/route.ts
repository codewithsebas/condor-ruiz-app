import type { NextRequest } from "next/server";
import { MENU_LIMITS, cleanMenuItem, invalidMenuItem } from "@/lib/meals";
import { loadMenu } from "@/lib/server/db";
import { baseVersionOf, fail, json, opIdOf, readJson, requireAdmin, staleOrMissing, syncRoute } from "@/lib/server/http";

// Menú de desayunos (panel → Desayunos). Responde con el menú completo en orden, también lo oculto.
// Cambiar o borrar un plato no toca las reservas que ya lo pidieron: guardan su nombre y su precio.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Input = { id?: unknown; name?: unknown; description?: unknown; price?: unknown; visible?: unknown; order?: unknown };

// La base de datos aún no tiene la tabla (migración 20261222010000) o el precio (20261222020000): se dice claro en el formulario.
const missingTable = (e: { code?: string } | null) => ["PGRST205", "42P01"].includes(e?.code ?? "");
const unavailable = () =>
  fail(422, "VALIDATION_ERROR", {
    fields: { form: "Falta actualizar la base de datos para guardar el menú y sus precios (migraciones 20261222010000 y 20261222020000)." },
  });

// Sin la columna del precio, lo que no cuesta nada se guarda igual.
const NO_COLUMN = "PGRST204";
async function withoutPrice<T extends { price: number }, R extends { error: { code?: string } | null }>(row: T, save: (row: T) => PromiseLike<R>): Promise<R> {
  const res = await save(row);
  if (res.error?.code !== NO_COLUMN || row.price) return res;
  const rest: Partial<T> = { ...row };
  delete rest.price;
  return save(rest as T);
}

// POST /api/admin/menu { name, description, price, visible } → crea al final de la lista.
export const POST = syncRoute(async (req: NextRequest) => {
  const { sb, error } = await requireAdmin("rates");
  if (error) return error;
  const b = await readJson<Input>(req);
  if (!b) return fail(400, "INVALID_BODY");
  const item = cleanMenuItem(b);
  const errors = invalidMenuItem(item);
  if (Object.keys(errors).length) return fail(422, "VALIDATION_ERROR", { fields: errors });
  const { data: last, error: readErr } = await sb.from("menu_items").select("sort").eq("kind", "breakfast").order("sort", { ascending: false });
  if (missingTable(readErr)) return unavailable();
  if (readErr) throw readErr;
  if (last.length >= MENU_LIMITS.max) return fail(422, "VALIDATION_ERROR", { fields: { name: `Puedes tener hasta ${MENU_LIMITS.max} desayunos en el menú.` } });
  const row = { kind: "breakfast", ...item, sort: (last[0]?.sort ?? 0) + 1, ...(opIdOf(req) && typeof b.id === "string" && UUID.test(b.id) && { id: b.id }) };
  const { error: saveErr } = await withoutPrice(row, (x) => sb.from("menu_items").insert(x));
  if (saveErr?.code === NO_COLUMN) return unavailable();
  // El panel reenvía una creación que sí se guardó pero cuya respuesta no llegó: ya está hecha. Un error aquí detendría
  // para siempre lo que viene detrás en su cola (precio, orden, borrar).
  if (saveErr?.code === "23505" && "id" in row) return json(await loadMenu(sb));
  if (saveErr) throw saveErr;
  return json(await loadMenu(sb));
});

// PUT /api/admin/menu { id, name, description, price, visible } → edita (también mostrar u ocultar).
export const PUT = syncRoute(async (req: NextRequest) => {
  const { sb, error } = await requireAdmin("rates");
  if (error) return error;
  const b = await readJson<Input>(req);
  if (!b || typeof b.id !== "string" || !UUID.test(b.id)) return fail(400, "INVALID_BODY");
  const item = cleanMenuItem(b);
  const errors = invalidMenuItem(item);
  if (Object.keys(errors).length) return fail(422, "VALIDATION_ERROR", { fields: errors });
  const base = baseVersionOf(req);
  const id = b.id;
  const { data, error: saveErr } = await withoutPrice(item, (x) => {
    const q = sb.from("menu_items").update(x).eq("id", id);
    return (base === null ? q : q.eq("version", base)).select("id");
  });
  if (saveErr?.code === NO_COLUMN) return unavailable();
  if (saveErr) throw saveErr;
  if (!data?.length) return staleOrMissing(sb, "menu_items", "id", id, base);
  return json(await loadMenu(sb));
});

// PATCH /api/admin/menu { order: [id, …] } → nuevo orden.
export const PATCH = syncRoute(async (req: NextRequest) => {
  const { sb, error } = await requireAdmin("rates");
  if (error) return error;
  const b = await readJson<Input>(req);
  const order = Array.isArray(b?.order) ? b.order.filter((id): id is string => typeof id === "string" && UUID.test(id)) : [];
  if (!order.length || order.length > MENU_LIMITS.max) return fail(400, "INVALID_ORDER");
  await Promise.all(
    order.map((id, i) =>
      sb
        .from("menu_items")
        .update({ sort: i + 1 })
        .eq("id", id)
        .throwOnError(),
    ),
  );
  return json(await loadMenu(sb));
});

// DELETE /api/admin/menu?id=… → lo quita del menú (las reservas que lo pidieron lo conservan).
export const DELETE = syncRoute(async (req: NextRequest) => {
  const { sb, error } = await requireAdmin("rates");
  if (error) return error;
  const id = req.nextUrl.searchParams.get("id");
  if (!id || !UUID.test(id)) return fail(400, "INVALID_ID");
  await sb.from("menu_items").delete().eq("id", id).throwOnError();
  return json(await loadMenu(sb));
});
