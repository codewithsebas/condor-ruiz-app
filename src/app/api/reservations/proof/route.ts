import { after, type NextRequest } from "next/server";
import { moneyOf, proofNote, stageOf } from "@/lib/payments";
import { publicView, runDeadlines } from "@/lib/server/db";
import { fail, json, route } from "@/lib/server/http";
import { MAX_PENDING_PROOFS, MAX_PROOF_BYTES, MAX_PROOFS_PER_RESERVATION, PROOF_BUCKET, inspectProofImage, safeFileName } from "@/lib/server/proofs";
import { validPayLinkKey } from "@/lib/server/online-payments";
import { dispatchPush } from "@/lib/server/push";
import { createServiceClient } from "@/lib/supabase/server";

// POST /api/reservations/proof (multipart: code, email o k, amount, kind, file) → 201 con la reserva pública actualizada.
// El huésped sube desde «Mi reserva» la imagen del comprobante de su transferencia; el equipo la revisa en el panel
// (Pagos → Comprobantes) y, al aprobarla, registra el pago. Medidas de seguridad:
//   · Solo quien conoce el código y el correo de la reserva, o tiene su enlace de pago firmado (mismo 404 si algo no
//     coincide: no revela códigos).
//   · Solo imágenes JPEG, PNG o WebP, reconocidas por su contenido y su estructura (no por la extensión ni el tipo que
//     declara el navegador), de hasta 6 MB. Cualquier otra cosa se rechaza.
//   · El archivo va a un bucket privado con un nombre aleatorio y su tipo real; solo el equipo lo ve, con URL firmada.
//   · Como mucho 5 comprobantes por reserva y 2 sin revisar a la vez, y solo mientras quede algo por pagar.
export const POST = route(async (req: NextRequest) => {
  // Cuerpo demasiado grande: se rechaza antes de leerlo.
  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > MAX_PROOF_BYTES + 64 * 1024) return fail(413, "FILE_TOO_LARGE");
  if (!(req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) return fail(400, "INVALID_BODY");

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail(400, "INVALID_BODY");
  }
  const code = String(form.get("code") ?? "")
    .trim()
    .toUpperCase();
  const email = String(form.get("email") ?? "")
    .trim()
    .toLowerCase();
  const k = String(form.get("k") ?? "").trim();
  const file = form.get("file");
  if (!/^[A-Z0-9]{2,5}-[A-Z0-9]{3,8}$/.test(code) || (!email && !k) || email.length > 160 || k.length > 64) return fail(404, "NOT_FOUND");
  if (!(file instanceof File)) return fail(400, "INVALID_BODY");
  if (file.size > MAX_PROOF_BYTES) return fail(413, "FILE_TOO_LARGE");

  const sb = createServiceClient();
  await runDeadlines();
  const { data: row } = await sb.from("reservations").select("*").eq("code", code).maybeSingle().throwOnError();
  if (!row || !(k ? validPayLinkKey(code, k) : row.guest_email.toLowerCase() === email)) return fail(404, "NOT_FOUND");

  // Solo mientras haya algo por pagar (abono pendiente, saldo antes de llegar o en la estadía).
  const view = await publicView(sb, row);
  const stage = stageOf(view);
  if (!["awaiting_deposit", "confirmed", "balance_due"].includes(stage) || moneyOf(view).due <= 0) return fail(409, "NOTHING_DUE");

  // Comprobantes de la reserva (o de todo el grupo).
  const codes = row.group_code
    ? (await sb.from("reservations").select("code").eq("group_code", row.group_code).throwOnError()).data.map((m) => m.code)
    : [row.code];
  const { data: sent } = await sb.from("payment_proofs").select("status").in("reservation_code", codes).throwOnError();
  if (sent.length >= MAX_PROOFS_PER_RESERVATION) return fail(429, "TOO_MANY_PROOFS");
  if (sent.filter((p) => p.status === "pending").length >= MAX_PENDING_PROOFS) return fail(429, "PENDING_PROOFS");

  // Valor que el huésped dice haber pagado (lo eligió en «Mi reserva»): va en la nota para que el equipo lo compare.
  const amount = Number(String(form.get("amount") ?? "").replace(/\D/g, "") || 0);
  if (!Number.isInteger(amount) || amount < 1000 || amount > moneyOf(view).due)
    return fail(422, "VALIDATION_ERROR", { fields: { amount: "Valor no válido." } });
  const kind =
    ({ abono: "el abono", total: "el total", saldo: "el saldo", "otro valor": "otro valor" } as Record<string, string>)[String(form.get("kind") ?? "")] ?? "";

  const bytes = new Uint8Array(await file.arrayBuffer());
  const img = inspectProofImage(bytes);
  if (!img) return fail(415, "INVALID_IMAGE");

  const target = row.group_code ?? row.code;
  const path = `${target}/${crypto.randomUUID()}.${img.ext}`;
  const { error: upErr } = await sb.storage.from(PROOF_BUCKET).upload(path, bytes, { contentType: img.mime, upsert: false, cacheControl: "0" });
  if (upErr) throw upErr;
  const { error: insErr } = await sb.from("payment_proofs").insert({
    reservation_code: target,
    path,
    file_name: safeFileName(`comprobante.${img.ext}`),
    mime: img.mime,
    size: bytes.length,
    note: proofNote(amount, kind),
  });
  if (insErr) {
    await sb.storage.from(PROOF_BUCKET).remove([path]);
    throw insErr;
  }
  // Aviso al equipo (notificación del panel y push).
  after(() => dispatchPush().catch(() => {}));
  return json(await publicView(sb, row), 201);
});
