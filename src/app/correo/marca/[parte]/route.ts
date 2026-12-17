import type { NextRequest } from "next/server";
import { brandPng, isBrandPart } from "@/lib/server/email-logo";

// GET /correo/marca/simbolo.png?c=2b5069 → la parte del logo de los correos en ese color, para sus vistas previas (los
// correos enviados la llevan incrustada).
export async function GET(req: NextRequest, ctx: RouteContext<"/correo/marca/[parte]">) {
  const parte = (await ctx.params).parte.replace(/\.png$/, "");
  const c = req.nextUrl.searchParams.get("c") ?? "";
  if (!isBrandPart(parte) || !/^[0-9a-f]{6}$/i.test(c)) return new Response("No encontrado", { status: 404 });
  return new Response(new Uint8Array(brandPng(parte, `#${c}`)), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400, immutable" },
  });
}
