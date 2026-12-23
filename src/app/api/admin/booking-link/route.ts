import type { NextRequest } from "next/server";
import { unitFree } from "@/lib/booking";
import { type BookingLink, holdOf, linkUrl, validLink } from "@/lib/booking-link";
import { addDays, todayISO } from "@/lib/format";
import { signLink } from "@/lib/server/booking-link";
import { type Db, isExclusionViolation, loadCabinTypes, loadOccupancy, runDeadlines, toBlock } from "@/lib/server/db";
import { env } from "@/lib/server/env";
import { fail, json, readJson, requireStaff, route } from "@/lib/server/http";
import { originOf, siteUrl } from "@/lib/server/site";

type Input = { cabinTypeId?: unknown; unit?: unknown; checkIn?: unknown; checkOut?: unknown };

// Lo que ya apartó un enlace para esa cabaña y esas fechas, si sigue vigente.
async function findHold(sb: Db, link: BookingLink) {
  const h = holdOf(link);
  const { data } = await sb
    .from("blocks")
    .select("*")
    .match({ cabin_type_id: h.cabinTypeId, unit: h.unit, from_date: h.from, to_date: h.to, reason: h.reason })
    .maybeSingle()
    .throwOnError();
  return data;
}

async function handle(req: NextRequest, input: Input | null, create: boolean) {
  const { sb, error } = await requireStaff();
  if (error) return error;
  if (!input || !validLink(input, todayISO())) return fail(400, "INVALID_BODY");
  const link: BookingLink = { cabinTypeId: input.cabinTypeId, unit: input.unit, checkIn: input.checkIn, checkOut: input.checkOut };
  const secret = env.payLinkSecret;
  if (!secret) return fail(503, "LINKS_DISABLED");

  await runDeadlines();
  const { types, units } = await loadCabinTypes(sb, { activeOnly: true });
  const type = types.find((t) => t.id === link.cabinTypeId);
  const count = units[link.cabinTypeId] ?? 0;
  if (!type || link.unit > count) return fail(400, "INVALID_BODY");

  // Pedirlo otra vez (doble clic, o se perdió la respuesta) devuelve el mismo enlace sin apartar de nuevo.
  let hold = await findHold(sb, link);
  if (!hold && !create) return fail(404, "HOLD_NOT_FOUND");
  if (!hold) {
    const occ = await loadOccupancy(sb, link.checkIn, addDays(link.checkOut, -1), type.id);
    if (!unitFree(occ, count, type.id, link.unit, link.checkIn, link.checkOut)) return fail(409, "DATES_UNAVAILABLE");
    const h = holdOf(link);
    try {
      const { data } = await sb
        .from("blocks")
        .insert({ cabin_type_id: h.cabinTypeId, unit: h.unit, from_date: h.from, to_date: h.to, reason: h.reason })
        .select("*")
        .single()
        .throwOnError();
      hold = data;
    } catch (e) {
      if (!isExclusionViolation(e)) throw e;
      hold = await findHold(sb, link); // dos clics a la vez: vale el que entró
      if (!hold) return fail(409, "DATES_UNAVAILABLE");
    }
  }
  const url = linkUrl(siteUrl(originOf(req)), { ...link, k: signLink(secret, link) }, Math.min(2, type.maxPersonas));
  return json({ url, block: toBlock(hold) });
}

// POST /api/admin/booking-link { cabinTypeId, unit, checkIn, checkOut } → { url, block }: aparta esas fechas en esa cabaña
// (como una reserva sin abono) y devuelve el enlace para que el huésped la complete con sus datos y la pague.
export const POST = route(async (req: NextRequest) => handle(req, await readJson<Input>(req), true));

// GET /api/admin/booking-link?cabinTypeId&unit&checkIn&checkOut → { url, block } de algo ya apartado. No aparta nada.
export const GET = route(async (req: NextRequest) => {
  const p = req.nextUrl.searchParams;
  return handle(req, { cabinTypeId: p.get("cabinTypeId"), unit: Number(p.get("unit")), checkIn: p.get("checkIn"), checkOut: p.get("checkOut") }, false);
});
