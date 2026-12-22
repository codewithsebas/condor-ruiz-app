import type { NextRequest } from "next/server";
import { channelStayOf } from "@/lib/server/db";
import { fail, json, readJson, requireStaff, route } from "@/lib/server/http";
import { createActorClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// PATCH /api/admin/channels/closure { stayId, closure } → 200 ChannelStay. Marca (o desmarca) unas noches de Booking como
// cierre del extranet. Siguen ocupando la cabaña; solo cambia cómo se ven y que no piden los datos del huésped.
export const PATCH = route(async (req: NextRequest) => {
  const { me, error } = await requireStaff();
  if (error) return error;
  const b = await readJson<{ stayId: string; closure: boolean }>(req);
  if (!b || typeof b.stayId !== "string" || !UUID.test(b.stayId) || typeof b.closure !== "boolean") return fail(400, "INVALID_BODY");

  const sb = await createActorClient(me.id);
  const { data } = await sb
    .from("channel_stays")
    .update({ closure: b.closure })
    .eq("id", b.stayId)
    .eq("echo", false)
    .is("removed_at", null)
    .is("reservation_code", null)
    .select("*")
    .maybeSingle()
    .throwOnError();
  return data ? json(channelStayOf(data)) : fail(409, "STAY_UNAVAILABLE");
});
