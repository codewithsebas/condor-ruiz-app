import type { NextRequest } from "next/server";
import { unitFree } from "@/lib/booking";
import { linkUrl, validLink } from "@/lib/booking-link";
import { addDays, todayISO } from "@/lib/format";
import { signLink } from "@/lib/server/booking-link";
import { loadCabinTypes, loadOccupancy, runDeadlines } from "@/lib/server/db";
import { env } from "@/lib/server/env";
import { fail, json, requireStaff, route } from "@/lib/server/http";
import { originOf, siteUrl } from "@/lib/server/site";

// GET /api/admin/booking-link?cabinTypeId&unit&checkIn&checkOut → { url }: enlace para que el huésped complete la reserva de
// esa cabaña en esas fechas y la pague. No aparta nada: quien primero envíe el formulario se queda con la cabaña.
export const GET = route(async (req: NextRequest) => {
  const { sb, error } = await requireStaff();
  if (error) return error;
  const p = req.nextUrl.searchParams;
  const link = { cabinTypeId: p.get("cabinTypeId"), unit: Number(p.get("unit")), checkIn: p.get("checkIn"), checkOut: p.get("checkOut") };
  if (!validLink(link, todayISO())) return fail(400, "INVALID_BODY");
  const secret = env.payLinkSecret;
  if (!secret) return fail(503, "LINKS_DISABLED");

  await runDeadlines();
  const [{ types, units }, occ] = await Promise.all([
    loadCabinTypes(sb, { activeOnly: true }),
    loadOccupancy(sb, link.checkIn, addDays(link.checkOut, -1), link.cabinTypeId),
  ]);
  const type = types.find((t) => t.id === link.cabinTypeId);
  if (!type || link.unit > (units[type.id] ?? 0)) return fail(400, "INVALID_BODY");
  if (!unitFree(occ, units[type.id] ?? 0, type.id, link.unit, link.checkIn, link.checkOut)) return fail(409, "DATES_UNAVAILABLE");
  return json({ url: linkUrl(siteUrl(originOf(req)), { ...link, k: signLink(secret, link) }, Math.min(2, type.maxPersonas)) });
});
