import { after, type NextRequest } from "next/server";
import {
  TRANSITIONS,
  addedGuestsNote,
  adjustedQuote,
  cleanCompanions,
  computeQuote,
  findUnit,
  pickAddons,
  withAddons,
  checkAddGuests,
  normalizePhone,
  quoteWithAddedGuests,
  unitFree,
  validateCompanions,
  validateGuest,
} from "@/lib/booking";
import { addDays, isISO, nightsBetween } from "@/lib/format";
import { cleanMeal } from "@/lib/meals";
import { isExclusionViolation, loadCabinTypes, loadDecorations, loadDepositPct, loadOccupancy, loadSeasons, toReservation } from "@/lib/server/db";
import { baseVersionOf, businessError, fail, json, occurredAtOf, opIdOf, operationDay, readJson, requireStaff, syncRoute } from "@/lib/server/http";
import { processOutbox } from "@/lib/server/mailer";
import { dispatchPush } from "@/lib/server/push";
import { originOf, siteUrl } from "@/lib/server/site";
import { createActorClient } from "@/lib/supabase/server";
import { PAY_METHODS } from "@/lib/payments";
import { can } from "@/lib/permissions";
import type { AdminAction, Quote, ReservationAddon } from "@/lib/types";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// POST /api/admin/action { code, action, ... } → cambia el estado, registra un pago, reprograma o agrega una nota.
// confirm / balance: pago recibido en persona (efectivo o transferencia) registrado por el equipo, por el abono, por todo
// lo que falta (full) o por un valor a elección (amount). Cualquier pago confirma una reserva pendiente.
// extend_hold: otras 24 horas para pagar el abono (amplía la retención o, si venció, la reactiva si hay cabaña libre).
// checkout: solo con el saldo pagado (la base de datos lo exige).
export const POST = syncRoute(async (req: NextRequest) => {
  const { sb, me, error } = await requireStaff();
  if (error) return error;
  const b = await readJson<AdminAction>(req);
  const rule = b && TRANSITIONS[b.action];
  if (!b || !rule || typeof b.code !== "string") return fail(400, "INVALID_BODY");
  if (b.action === "cancel" && !can(me.role, "cancel")) return fail(403, "FORBIDDEN");

  const { data: current } = await sb.from("reservations").select("*").eq("code", b.code).maybeSingle().throwOnError();
  if (!current) return fail(404, "NOT_FOUND");
  // `status`: la aplicación reconoce así que otra persona ya hizo lo mismo.
  if (!rule.from.includes(current.status)) return fail(422, "INVALID_TRANSITION", { status: current.status });
  const opId = opIdOf(req);
  // Reserva con varias cabañas: el huésped, el plazo y los pagos son del grupo.
  const groupCode = current.group_code;
  const groupPaid = groupCode
    ? (await sb.from("reservations").select("paid_amount,status").eq("group_code", groupCode).throwOnError()).data
        .filter((m) => m.status !== "cancelled")
        .reduce((sum, m) => sum + m.paid_amount, 0)
    : current.paid_amount;

  try {
    if (b.action === "guest") {
      const g = b.guest ?? ({} as typeof b.guest);
      // Acompañantes (opcional: sin la lista, no se tocan). Caben las personas de la reserva (o del grupo) menos el titular.
      const people = groupCode
        ? (await sb.from("reservations").select("adults,children,status").eq("group_code", groupCode).throwOnError()).data
            .filter((m) => m.status !== "cancelled")
            .reduce((sum, m) => sum + m.adults + m.children, 0)
        : current.adults + current.children;
      const fields = {
        ...Object.fromEntries(Object.entries(validateGuest(g)).map(([k, v]) => [`guest.${k}`, v])),
        ...validateCompanions(b.companions, people),
      };
      if (Object.keys(fields).length) return fail(422, "VALIDATION_ERROR", { fields });
      const companions = b.companions === undefined ? {} : { companions: cleanCompanions(b.companions) };
      const phone = normalizePhone(g.phone);
      const base = baseVersionOf(req);
      let q = sb
        .from("reservations")
        .update({
          guest_full_name: g.fullName.trim(),
          guest_doc_type: g.docType,
          // Sin documento: el número es el teléfono, así el cliente sigue agrupado.
          guest_doc_number: g.docType === "SD" ? phone.replace(/\D/g, "").slice(0, 15) : g.docNumber.trim().toUpperCase(),
          guest_email: (g.email ?? "").trim(),
          guest_phone: phone,
          guest_city: (g.city ?? "").trim(),
          ...companions,
        })
        .eq("code", current.code);
      if (base !== null) q = q.eq("version", base);
      const { data: changed } = await q.select("code").throwOnError();
      if (!changed.length) return fail(409, "VERSION_CONFLICT");
      if (groupCode) {
        const { data: same } = await sb.from("reservations").select("*").eq("code", current.code).single().throwOnError();
        await sb
          .from("reservations")
          .update({
            guest_full_name: same.guest_full_name,
            guest_doc_type: same.guest_doc_type,
            guest_doc_number: same.guest_doc_number,
            guest_email: same.guest_email,
            guest_phone: same.guest_phone,
            guest_city: same.guest_city,
            companions: same.companions,
          })
          .eq("group_code", groupCode)
          .neq("code", current.code)
          .throwOnError();
      }
      // Dirección nueva: los correos que aún no salen (en cola o fallidos) van a ella; cada fila guarda la suya al encolarse.
      const email = (g.email ?? "").trim();
      if (email !== (current.guest_email ?? "") && EMAIL.test(email)) {
        const codes = groupCode
          ? (await sb.from("reservations").select("code").eq("group_code", groupCode).throwOnError()).data.map((m) => m.code)
          : [current.code];
        const service = await createActorClient(me.id);
        await service.from("email_outbox").update({ to_email: email }).in("reservation_code", codes).in("status", ["pending", "failed"]).throwOnError();
      }
    } else if (b.action === "note") {
      const text = String(b.text ?? "")
        .trim()
        .slice(0, 2000);
      if (!text) return fail(400, "INVALID_BODY");
      // Repetir la misma operación no agrega otra nota (client_op_id es único).
      const { error: noteErr } = await sb.from("reservation_notes").insert({ reservation_code: current.code, text, client_op_id: opId });
      if (noteErr && noteErr.code !== "23505") throw noteErr;
    } else if (b.action === "breakfast") {
      const meal = cleanMeal(b.meal);
      if (meal === undefined) return fail(400, "INVALID_BODY");
      const { error: saveErr } = await sb.from("reservations").update({ breakfast: meal }).eq("code", current.code);
      // La base de datos aún no tiene la columna (migraciones 20261222…): se dice claro y la cola no lo reintenta.
      if (saveErr?.code === "PGRST204") return fail(422, "MEAL_UNAVAILABLE");
      if (saveErr) throw saveErr;
    } else if (b.action === "extend_hold") {
      // Todo el grupo o nada: si alguna ya no tiene cabaña libre, NO_AVAILABILITY; si ya pasó el día de llegada, HOLD_TOO_SHORT.
      await sb.rpc("renew_hold", { p_code: current.code }).throwOnError();
    } else if (b.action === "confirm" || b.action === "balance") {
      // Valor recibido: todo lo que falta (full), uno a elección (amount) o, sin ninguno, el abono (o el saldo). La base de
      // datos rechaza un valor mayor a lo que falta.
      const amount = b.full || b.amount === undefined ? null : Number(b.amount);
      if (amount !== null && (!Number.isInteger(amount) || amount <= 0)) return fail(400, "INVALID_AMOUNT");
      if (b.method !== undefined && !PAY_METHODS.some((m) => m.value === b.method)) return fail(400, "INVALID_BODY");
      // Dividido: la parte en efectivo (el resto fue transferencia). La base de datos exige que sea menor al valor recibido.
      const cash = b.method === "both" ? Number(b.cash) : null;
      if (cash !== null && (!Number.isInteger(cash) || cash <= 0)) return fail(422, "INVALID_SPLIT");
      if (cash === null && b.cash !== undefined) return fail(400, "INVALID_BODY");
      const kind = b.full ? "full" : b.action === "balance" ? "balance" : "deposit";
      // Registrado sin conexión: si mientras tanto entró otro pago, podría ser el mismo dinero. Lo decide quien lo registró.
      if (b.basePaid !== undefined && !b.force && b.basePaid !== groupPaid) return fail(409, "PAID_CHANGED", { paid: groupPaid });
      const occurredAt = occurredAtOf(req);
      await sb
        .rpc("register_manual_payment", {
          p_code: current.code,
          p_kind: kind,
          // La base de datos antepone el medio a la nota de cada fila.
          p_note: String(b.note ?? "")
            .trim()
            .slice(0, 200),
          p_method: b.method ?? "",
          ...(cash !== null && { p_cash: cash }),
          ...(amount !== null && { p_amount: amount }),
          ...(opId && { p_op_id: opId }),
          ...(occurredAt && { p_occurred_at: occurredAt }),
        })
        .throwOnError();
      // Confirmar el abono o completar el saldo encola su correo: se envía después de responder.
      after(() => processOutbox(siteUrl(originOf(req))).then(() => dispatchPush()));
    } else if (b.action === "reschedule") {
      const { checkIn: ci, checkOut: co } = b;
      if (!isISO(ci) || !isISO(co) || co <= ci || ci < operationDay(req) || nightsBetween(ci, co) > 30) return fail(400, "INVALID_DATES");
      const [{ types, units }, seasons, depositPct] = await Promise.all([loadCabinTypes(sb), loadSeasons(sb, { activeOnly: true }), loadDepositPct(sb)]);
      const type = types.find((t) => t.id === current.cabin_type_id)!;
      const occ = await loadOccupancy(sb, ci, addDays(co, -1), type.id);
      const unit = findUnit(occ, units[type.id] ?? 0, type.id, ci, co, current.code);
      if (!unit) return fail(409, "DATES_UNAVAILABLE");
      // Las decoraciones se conservan con su precio acordado.
      const quote = withAddons(computeQuote(type, ci, co, current.adults + current.children, seasons, depositPct), current.addons as ReservationAddon[]);
      // Con el abono ya pagado, el abono es lo que se pagó y el saldo es el resto del nuevo total.
      // Si ya estaba todo pagado y el nuevo total es mayor, vuelve a quedar saldo pendiente.
      const reopensBalance = !!current.balance_paid_at && quote.total > current.paid_amount;
      if (current.deposit_paid_at) {
        quote.deposit = (current.quote as Quote).deposit;
        quote.balance = Math.max(0, quote.total - current.paid_amount);
      }
      await sb
        .from("reservations")
        .update({
          check_in: ci,
          check_out: co,
          unit,
          // Una retención sin abono sigue pendiente (y con su fecha límite) aunque cambie de fechas.
          status: current.status === "pending_deposit" ? "pending_deposit" : "rescheduled",
          quote,
          ...(reopensBalance && { balance_paid_at: null }),
        })
        .eq("code", current.code)
        .throwOnError();
      // Cambiar las fechas encola el correo al huésped (lo hace la base de datos): se envía después de responder.
      after(() => processOutbox(siteUrl(originOf(req))));
    } else if (b.action === "move") {
      // Otra cabaña, mismas fechas y mismo valor. Repetir la operación (cola sin conexión) no hace nada.
      const { types, units } = await loadCabinTypes(sb, { activeOnly: true });
      const type = types.find((t) => t.id === b.cabinTypeId);
      if (!type || !Number.isInteger(b.unit) || b.unit < 1 || b.unit > (units[type.id] ?? 0)) return fail(400, "INVALID_BODY");
      if (current.cabin_type_id !== type.id || current.unit !== b.unit) {
        if (current.adults + current.children > type.maxPersonas) return fail(422, "OVER_CAPACITY");
        const occ = await loadOccupancy(sb, current.check_in, addDays(current.check_out, -1), type.id);
        if (!unitFree(occ, units[type.id] ?? 0, type.id, b.unit, current.check_in, current.check_out, current.code)) return fail(409, "DATES_UNAVAILABLE");
        await sb.from("reservations").update({ cabin_type_id: type.id, unit: b.unit }).eq("code", current.code).throwOnError();
      }
    } else if (b.action === "adjust") {
      // Otras personas y otro valor. Repetir la operación (cola sin conexión) no hace nada.
      const { adults, children, total } = b;
      if (![adults, children, total].every((n) => Number.isInteger(n)) || adults < 1 || children < 0 || total <= 0) return fail(400, "INVALID_BODY");
      if (adults !== current.adults || children !== current.children || total !== (current.quote as Quote).total) {
        const [{ types }, seasons, depositPct] = await Promise.all([loadCabinTypes(sb), loadSeasons(sb, { activeOnly: true }), loadDepositPct(sb)]);
        const type = types.find((t) => t.id === current.cabin_type_id)!;
        if (adults + children > type.maxPersonas) return fail(422, "OVER_CAPACITY");
        await sb
          .from("reservations")
          .update({
            adults,
            children,
            quote: adjustedQuote(toReservation(current), type, adults + children, total, seasons, depositPct),
            // Si ya estaba todo pagado y el valor nuevo es mayor, vuelve a quedar saldo pendiente.
            ...(current.balance_paid_at && total > current.paid_amount && { balance_paid_at: null }),
          })
          .eq("code", current.code)
          .throwOnError();
      }
    } else if (b.action === "addons") {
      // Decoraciones de la reserva: reemplaza la lista. Las que ya tenía conservan su precio; las nuevas, el del catálogo.
      // En una reserva con varias cabañas van en la principal.
      if (groupCode && current.code !== groupCode) return fail(400, "INVALID_BODY");
      const had = (current.addons as ReservationAddon[]) ?? [];
      const addons = pickAddons(b.addons, await loadDecorations(sb), had, true);
      if (!addons) return fail(422, "VALIDATION_ERROR", { fields: { addons: "Alguna decoración ya no está disponible. Actualiza la página." } });
      const q = current.quote as Quote;
      const quote = withAddons(q, addons);
      if (current.deposit_paid_at) quote.balance = Math.max(0, quote.total - current.paid_amount);
      // Quitar una decoración ya pagada dejaría pagado más que el total: eso se resuelve con un reembolso, no aquí.
      if (quote.total < current.paid_amount)
        return fail(422, "VALIDATION_ERROR", { fields: { addons: "Ya se pagó más que el nuevo total: no se puede quitar esa decoración." } });
      await sb
        .from("reservations")
        .update({
          addons,
          quote,
          // Si ya estaba todo pagado y el valor nuevo es mayor, vuelve a quedar saldo pendiente.
          ...(current.balance_paid_at && quote.total > current.paid_amount && { balance_paid_at: null }),
        })
        .eq("code", current.code)
        .throwOnError();
    } else if (b.action === "add_guests") {
      // Registrar acompañantes (con sus datos) y, si no caben en las personas de la reserva, sumar las que falten: misma
      // cabaña y mismas fechas. Repetir la operación (cola sin conexión) no hace nada: esos acompañantes ya están.
      // Reserva con varias cabañas: los acompañantes son del grupo y caben las personas de todas sus cabañas.
      const others = groupCode
        ? (await sb.from("reservations").select("code,adults,children,status").eq("group_code", groupCode).throwOnError()).data
            .filter((m) => m.status !== "cancelled" && m.code !== current.code)
            .reduce((sum, m) => sum + m.adults + m.children, 0)
        : 0;
      const [{ types }, seasons, depositPct] = await Promise.all([loadCabinTypes(sb), loadSeasons(sb, { activeOnly: true }), loadDepositPct(sb)]);
      const type = types.find((t) => t.id === current.cabin_type_id);
      const before = toReservation(current);
      const problem = checkAddGuests(before, type, b, others);
      if (problem && problem !== "applied") {
        if (problem.error === "INVALID_BODY") return fail(400, problem.error);
        return fail(422, problem.error, problem.fields ? { fields: problem.fields } : undefined);
      }
      if (!problem) {
        const { adults, children } = b;
        const grew = adults + children > current.adults + current.children;
        const quote = grew ? quoteWithAddedGuests(before, type!, adults + children, b.extra, seasons, depositPct) : before.quote;
        const added = cleanCompanions(b.companions);
        const companions = [...(before.companions ?? []), ...added];
        // Solo si nadie cambió las personas ni los acompañantes mientras tanto.
        const { data: changed } = await sb
          .from("reservations")
          .update({
            adults,
            children,
            quote,
            companions,
            // Si ya estaba todo pagado y queda un cobro nuevo, vuelve a quedar saldo pendiente.
            ...(current.balance_paid_at && quote.total > current.paid_amount && { balance_paid_at: null }),
          })
          .eq("code", current.code)
          .eq("version", current.version)
          .select("code")
          .throwOnError();
        if (!changed.length) return fail(409, "VERSION_CONFLICT");
        if (groupCode) await sb.from("reservations").update({ companions }).eq("group_code", groupCode).neq("code", current.code).throwOnError();
        const note = addedGuestsNote(
          before,
          { adults, children, quote },
          added.map((c) => c.fullName),
          me.name || me.email,
        );
        const { error: noteErr } = await sb.from("reservation_notes").insert({ reservation_code: current.code, text: note, client_op_id: opId });
        if (noteErr && noteErr.code !== "23505") throw noteErr;
      }
    } else if (b.action === "cancel" && groupCode) {
      if (b.group) {
        // La principal al final: su aviso y su correo hablan por el grupo.
        await sb.from("reservations").update({ status: "cancelled" }).eq("group_code", groupCode).neq("code", groupCode).in("status", rule.from).throwOnError();
        await sb.from("reservations").update({ status: "cancelled" }).eq("code", groupCode).in("status", rule.from).throwOnError();
      } else {
        // Una sola cabaña sale del grupo y se avisa como reserva suelta. La principal se cancela con todo el grupo.
        if (current.code === groupCode) return fail(422, "GROUP_LEAD");
        await sb.from("reservations").update({ status: "cancelled", group_code: null }).eq("code", current.code).throwOnError();
      }
      after(() => processOutbox(siteUrl(originOf(req))));
    } else {
      await sb.from("reservations").update({ status: rule.to! }).eq("code", current.code).throwOnError();
      // Cancelar encola el correo al huésped (lo hace la base de datos): se envía después de responder.
      if (b.action === "cancel") after(() => processOutbox(siteUrl(originOf(req))));
    }
  } catch (e) {
    // Confirmar una retención vencida o reprogramar puede chocar con otra reserva activa.
    if (isExclusionViolation(e)) return fail(409, "DATES_UNAVAILABLE");
    const known = businessError(e);
    if (known) return fail(known.status, known.error);
    throw e;
  }

  const { data: updated } = await sb.from("reservations").select("*, reservation_notes(text, created_at)").eq("code", current.code).single().throwOnError();
  return json(toReservation(updated));
});
