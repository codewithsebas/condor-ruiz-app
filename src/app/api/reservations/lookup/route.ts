import type { NextRequest } from "next/server";
import { publicView, runDeadlines } from "@/lib/server/db";
import { fail, json, route } from "@/lib/server/http";
import { validPayLinkKey } from "@/lib/server/online-payments";
import { createServiceClient } from "@/lib/supabase/server";

// GET /api/reservations/lookup?code&email (o ?code&k, la firma del enlace de pago) → datos públicos de la reserva si coinciden: estado, montos,
// plazo del abono y sus pagos (nunca la valoración interna ni datos del equipo), con la clave de su canal
// en tiempo real (solo la recibe quien conoce el código y el correo) y la hora del servidor.
export const GET = route(async (req: NextRequest) => {
  const p = req.nextUrl.searchParams;
  const sb = createServiceClient();
  const code = (p.get("code") ?? "").trim().toUpperCase();
  const email = (p.get("email") ?? "").trim().toLowerCase();
  const k = (p.get("k") ?? "").trim();
  if (!/^[A-Z0-9]{2,5}-[A-Z0-9]{3,8}$/.test(code) || (!email && !k)) return fail(404, "NOT_FOUND");

  await runDeadlines();
  const { data: row } = await sb.from("reservations").select("*").eq("code", code).maybeSingle().throwOnError();
  // Mismo 404 si el código no existe o el correo (o la firma) no coincide: no revela qué códigos existen.
  if (!row || !(k ? validPayLinkKey(code, k) : row.guest_email.toLowerCase() === email)) return fail(404, "NOT_FOUND");
  return json(await publicView(sb, row));
});
