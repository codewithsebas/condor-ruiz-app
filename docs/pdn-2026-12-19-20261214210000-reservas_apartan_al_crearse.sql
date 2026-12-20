-- PDN (zkvyvhzyufvttttzkaks) · 20261214210000_reservas_apartan_al_crearse · ver docs/plan-pdn-2026-12-19.md
-- Pegar completo en el editor SQL de PDN: todo va en una transacción con su fila en el historial de migraciones.
begin;
-- Una reserva aparta su cabaña desde que se crea, con 24 horas para pagar el abono. Reemplaza la regla de 20261107000000
-- («sin abono no aparta»), que dejaba varias reservas pendientes en la misma cabaña y las mismas noches.
-- · La restricción de exclusión incluye pending_deposit: la base de datos impide dos reservas vigentes en la misma cabaña.
-- · Plazo: 24 horas desde que se crea (o se reactiva), sin pasar del final del día de llegada. Al vencer sin abono, la
--   reserva pasa a expired (cron plazos-de-pago) y la cabaña queda libre.
-- · Con un comprobante por revisar no vence: el plazo se extiende hasta el final del día de llegada. Si se rechaza, el
--   huésped tiene otras 24 horas.
-- · bump_unpaid queda solo para lo que el panel no controla (Booking vendió esas noches): cambia la pendiente a otra cabaña
--   libre o, si no hay, a las próximas fechas, y avisa, como antes.

-- 1. Primera cabaña libre: las pendientes de abono también ocupan. Lo demás es igual a 20261214200000.
create or replace function public.free_unit(
  p_type text,
  p_ci date,
  p_co date,
  p_ignore text default null,
  p_taken text[] default '{}',
  p_prefer integer default null
)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  n integer;
  u integer;
  closed integer[];
begin
  select c.units, c.units_off_web into n, closed from public.cabin_types c where c.id = p_type;
  if coalesce(n, 0) < 1 then return 0; end if;
  if not exists (select 1 from public.reservations r where r.code = p_ignore and r.source = 'web') then
    closed := '{}';
  end if;
  for u in
    select g from generate_series(1, n) g order by (g = p_prefer) desc nulls last, g
  loop
    continue when u = any (closed) and u is distinct from p_prefer;
    continue when (p_type || ':' || u) = any (p_taken);
    continue when exists (
      select 1 from public.reservations r
      where r.cabin_type_id = p_type and r.unit = u and r.code is distinct from p_ignore
        and r.status in ('pending_deposit', 'confirmed', 'rescheduled', 'checked_in') and r.check_in < p_co and r.check_out > p_ci);
    continue when exists (
      select 1 from public.blocks b
      where b.cabin_type_id = p_type and b.unit = u and b.from_date < p_co and b.to_date >= p_ci);
    continue when exists (
      select 1 from public.channel_stays s
      where s.cabin_type_id = p_type and s.unit = u and s.removed_at is null and not s.echo and s.reservation_code is null
        and s.check_in < p_co and s.check_out > p_ci);
    return u;
  end loop;
  return 0;
end;
$$;
revoke execute on function public.free_unit(text, date, date, text, text[], integer) from public, anon, authenticated;

-- 2. El plazo para pagar el abono. Una pendiente que ya lo era puede traer uno nuevo (renew_hold, un comprobante): solo se
--    recorta al final de su día de llegada (hora de Colombia).
create or replace function public.unpaid_until_arrival() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  arrival_end timestamptz := (new.check_in + 1)::timestamp at time zone 'America/Bogota';
begin
  if new.status = 'pending_deposit' then
    if tg_op = 'INSERT' or old.status <> 'pending_deposit' then
      new.deposit_due_at := least(now() + interval '24 hours', arrival_end);
    else
      new.deposit_due_at := least(coalesce(new.deposit_due_at, now() + interval '24 hours'), arrival_end);
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.unpaid_until_arrival() from public, anon, authenticated;

-- 3. Otras 24 horas para pagar: amplía una pendiente o reactiva una vencida (con todas las cabañas de su grupo). Cada una
--    vuelve a su cabaña si sigue libre o a la primera libre de su tipo; si alguna no cabe, NO_AVAILABILITY y nada cambia.
create function public.renew_hold(p_code text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  lead public.reservations;
  m public.reservations;
  u integer;
  arrival_end timestamptz;
begin
  if auth.uid() is not null and not public.is_staff() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select * into lead from public.reservations where code = p_code;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  for m in
    select * from public.reservations r
    where r.code = p_code or (lead.group_code is not null and r.group_code = lead.group_code)
    order by r.code
    for update
  loop
    continue when m.status = 'cancelled';
    if m.status not in ('pending_deposit', 'expired') then raise exception 'NOT_APPLICABLE' using errcode = 'P0001'; end if;
    arrival_end := (m.check_in + 1)::timestamp at time zone 'America/Bogota';
    if arrival_end <= now() then raise exception 'HOLD_TOO_SHORT' using errcode = 'P0001'; end if;
    u := m.unit;
    if m.status = 'expired' then
      u := public.free_unit(m.cabin_type_id, m.check_in, m.check_out, m.code, '{}', m.unit);
      if u = 0 then raise exception 'NO_AVAILABILITY' using errcode = 'P0001'; end if;
    end if;
    -- Nunca acorta uno más largo (por ejemplo, con un comprobante por revisar).
    update public.reservations
      set status = 'pending_deposit', unit = u,
          deposit_due_at = greatest(case when m.status = 'pending_deposit' then m.deposit_due_at end, now() + interval '24 hours')
      where code = m.code;
  end loop;
exception when exclusion_violation then
  raise exception 'NO_AVAILABILITY' using errcode = 'P0001';
end;
$$;
revoke execute on function public.renew_hold(text) from public, anon;
grant execute on function public.renew_hold(text) to authenticated, service_role;

-- 4. Comprobantes: mientras haya uno por revisar, la reserva (o su grupo) no vence antes de llegar; si se rechaza o se
--    elimina y no queda otro, vuelve a tener 24 horas.
create function public.hold_while_proof_pending() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target text := case when tg_op = 'DELETE' then old.reservation_code else new.reservation_code end;
  grp text;
  waiting boolean;
begin
  if tg_op = 'UPDATE' and (new.status is not distinct from old.status or new.status = 'approved') then return null; end if;
  select r.group_code into grp from public.reservations r where r.code = target;
  waiting := exists (
    select 1 from public.payment_proofs p
    where p.status = 'pending'
      and (p.reservation_code = target or p.reservation_code in (select r.code from public.reservations r where grp is not null and r.group_code = grp))
  );
  -- El trigger del plazo lo recorta al final del día de llegada de cada una.
  update public.reservations r
    set deposit_due_at = case when waiting then 'infinity'::timestamptz else now() + interval '24 hours' end
    where r.status = 'pending_deposit' and (r.code = target or (grp is not null and r.group_code = grp));
  return null;
end;
$$;
revoke execute on function public.hold_while_proof_pending() from public, anon, authenticated;

create trigger payment_proofs_hold after insert or update of status or delete on public.payment_proofs
  for each row execute function public.hold_while_proof_pending();

-- La misma bump_unpaid de 20261107000000: solo cambia el texto del aviso (ahora solo la mueve una venta de Booking).
create or replace function public.bump_unpaid(p_type text, p_from date, p_to date) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  k record;
  members public.reservations[];
  lead public.reservations;
  units_now integer[];
  units_new integer[];
  shift integer;
  moved_by integer;
  i integer;
  moved boolean;
  cabin text;
  old_stay text;
  new_stay text;
begin
  for k in
    select coalesce(r.group_code, r.code) as key, min(r.created_at) as at
    from public.reservations r
    where r.status = 'pending_deposit' and r.cabin_type_id = p_type and r.check_in < p_to and r.check_out > p_from
    group by 1
    order by 2
  loop
    members := array(
      select r from public.reservations r
      where (r.code = k.key or r.group_code = k.key) and r.status <> 'cancelled'
      order by (r.code = k.key) desc, r.code
    );
    continue when coalesce(array_length(members, 1), 0) = 0;
    continue when exists (select 1 from unnest(members) x where x.status <> 'pending_deposit');
    lead := members[1];

    -- Todavía cabe: solo se ajusta la cabaña tentativa si la suya quedó tomada.
    units_now := public.place_unpaid(members, 0);
    if units_now is not null then
      for i in 1..array_length(members, 1) loop
        if members[i].unit <> units_now[i] then
          update public.reservations set unit = units_now[i] where code = members[i].code;
        end if;
      end loop;
      continue;
    end if;

    moved := false;
    for shift in 1..365 loop
      units_new := public.place_unpaid(members, shift);
      continue when units_new is null;
      for i in 1..array_length(members, 1) loop
        update public.reservations
          set check_in = members[i].check_in + shift, check_out = members[i].check_out + shift, unit = units_new[i]
          where code = members[i].code;
      end loop;
      moved := true;
      moved_by := shift; -- la variable del for no existe fuera del ciclo
      exit;
    end loop;

    cabin := coalesce((select c.nombre from public.cabin_types c where c.id = lead.cabin_type_id), lead.cabin_type_id);
    old_stay := to_char(lead.check_in, 'DD/MM') || ' → ' || to_char(lead.check_out, 'DD/MM');
    if moved then
      new_stay := to_char(lead.check_in + moved_by, 'DD/MM') || ' → ' || to_char(lead.check_out + moved_by, 'DD/MM');
      insert into public.admin_notifications (kind, title, body, reservation_code)
      values ('reservation_moved', left('Reserva sin abono movida · ' || lead.guest_full_name, 160),
              left(cabin || ' · ' || old_stay || ' pasó a ' || new_stay || ' · ' || lead.code || '. Booking ocupó esas noches.', 400), lead.code);
      if lead.source <> 'import' and position('@' in coalesce(lead.guest_email, '')) > 1 then
        insert into public.email_outbox (dedupe_key, kind, reservation_code, to_email, payload)
        values (
          left('reserva-movida:' || lead.code || ':' || (lead.check_in + moved_by), 120), 'reservation_moved', lead.code, lead.guest_email,
          jsonb_build_object('checkInAnterior', lead.check_in, 'checkOutAnterior', lead.check_out,
                             'checkIn', lead.check_in + moved_by, 'checkOut', lead.check_out + moved_by)
        )
        on conflict (dedupe_key) do nothing;
      end if;
    else
      insert into public.admin_notifications (kind, title, body, reservation_code)
      values ('reservation_moved', left('Reserva sin abono sin fechas libres · ' || lead.guest_full_name, 160),
              left(cabin || ' · ' || old_stay || ' · ' || lead.code || '. Booking ocupó esas noches y no hay otras libres en el próximo año: acuerda con el huésped.', 400), lead.code);
    end if;
  end loop;
end;
$$;
revoke execute on function public.bump_unpaid(text, date, date) from public, anon, authenticated;

-- Aviso de disponibilidad al sitio: también al cambiar qué cabañas se reservan por la web (20261214200000).
create or replace function public.broadcast_availability() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  active text[] := array['pending_deposit', 'confirmed', 'rescheduled', 'checked_in'];
  cabin text;
  first_night date;
  last_night date;
begin
  if tg_table_name = 'reservations' then
    if tg_op = 'INSERT' then
      if not (new.status::text = any (active)) then return null; end if;
      cabin := new.cabin_type_id;
      first_night := new.check_in;
      last_night := new.check_out - 1;
    elsif tg_op = 'DELETE' then
      if not (old.status::text = any (active)) then return null; end if;
      cabin := old.cabin_type_id;
      first_night := old.check_in;
      last_night := old.check_out - 1;
    else
      -- Solo cambia la ocupación si la reserva entra o sale de los estados activos, o si cambian sus fechas, unidad o cabaña.
      if not (old.status::text = any (active)) and not (new.status::text = any (active)) then return null; end if;
      if (old.status::text = any (active)) and (new.status::text = any (active))
         and new.check_in = old.check_in and new.check_out = old.check_out and new.unit = old.unit and new.cabin_type_id = old.cabin_type_id then
        return null;
      end if;
      cabin := case when new.cabin_type_id = old.cabin_type_id then new.cabin_type_id end;
      first_night := least(old.check_in, new.check_in);
      last_night := greatest(old.check_out, new.check_out) - 1;
    end if;
  elsif tg_table_name = 'blocks' then
    if tg_op = 'INSERT' then
      cabin := new.cabin_type_id;
      first_night := new.from_date;
      last_night := new.to_date;
    elsif tg_op = 'DELETE' then
      cabin := old.cabin_type_id;
      first_night := old.from_date;
      last_night := old.to_date;
    else
      cabin := case when new.cabin_type_id = old.cabin_type_id then new.cabin_type_id end;
      first_night := least(old.from_date, new.from_date);
      last_night := greatest(old.to_date, new.to_date);
    end if;
  elsif tg_table_name = 'channel_stays' then
    if tg_op = 'DELETE' then
      cabin := old.cabin_type_id;
      first_night := old.check_in;
      last_night := old.check_out - 1;
    elsif tg_op = 'INSERT' then
      cabin := new.cabin_type_id;
      first_night := new.check_in;
      last_night := new.check_out - 1;
    else
      cabin := case when new.cabin_type_id = old.cabin_type_id then new.cabin_type_id end;
      first_night := least(old.check_in, new.check_in);
      last_night := greatest(old.check_out, new.check_out) - 1;
    end if;
  else
    -- cabin_types: nueva cabaña, eliminada, cambio de unidades, activada/desactivada o cabañas fuera de la web (todas sus fechas).
    if tg_op = 'UPDATE' and new.units = old.units and new.activa = old.activa and new.units_off_web = old.units_off_web then return null; end if;
    cabin := case when tg_op = 'DELETE' then old.id else new.id end;
  end if;
  perform realtime.send(
    jsonb_build_object('cabinTypeId', cabin, 'from', first_night, 'to', last_night),
    'availability_changed',
    'availability',
    false
  );
  return null;
end;
$$;
revoke execute on function public.broadcast_availability() from public, anon, authenticated;

-- 5. Las pendientes que ya existen: por orden de llegada, cada una en su cabaña o en otra libre de su tipo (aquí también
--    cuentan las que no se reservan por la web). Conservan el plazo que se les informó (hasta su día de llegada). Si alguna
--    no cabe en ninguna, vence y el equipo recibe el aviso para acordar con el huésped.
do $$
declare
  r record;
  u integer;
  placed text[] := '{}';
begin
  for r in
    select x.code, x.cabin_type_id, x.unit, x.check_in, x.check_out, x.guest_full_name
    from public.reservations x where x.status = 'pending_deposit' order by x.created_at, x.code
  loop
    select g into u
    from public.cabin_types c, generate_series(1, c.units) g
    where c.id = r.cabin_type_id
      and not exists (
        select 1 from public.reservations o
        where o.cabin_type_id = r.cabin_type_id and o.unit = g and o.check_in < r.check_out and o.check_out > r.check_in
          and (o.status in ('confirmed', 'rescheduled', 'checked_in') or (o.status = 'pending_deposit' and o.code = any (placed))))
      and not exists (
        select 1 from public.blocks b
        where b.cabin_type_id = r.cabin_type_id and b.unit = g and b.from_date < r.check_out and b.to_date >= r.check_in)
      and not exists (
        select 1 from public.channel_stays s
        where s.cabin_type_id = r.cabin_type_id and s.unit = g and s.removed_at is null and not s.echo and s.reservation_code is null
          and s.check_in < r.check_out and s.check_out > r.check_in)
    order by (g = r.unit) desc, g
    limit 1;
    if u is null then
      update public.reservations set status = 'expired' where code = r.code;
      insert into public.admin_notifications (kind, title, body, reservation_code)
      values ('reservation_expired', left('Reserva sin cabaña libre · ' || r.guest_full_name, 160),
              left(r.code || ' no tenía abono y sus noches (' || to_char(r.check_in, 'DD/MM') || ' → ' || to_char(r.check_out, 'DD/MM') || ') ya están ocupadas. Acuerda otras fechas con el huésped.', 400), r.code);
    else
      if u <> r.unit then update public.reservations set unit = u where code = r.code; end if;
      placed := placed || r.code;
    end if;
  end loop;
end;
$$;

-- Los triggers diferidos de los cambios de arriba deben terminar antes de cambiar la tabla.
set constraints all immediate;

-- 6. La regla, en la base de datos: dos reservas vigentes (con o sin abono) no pueden ocupar la misma cabaña a la vez.
alter table public.reservations drop constraint reservations_no_overlap;
alter table public.reservations add constraint reservations_no_overlap exclude using gist (
  cabin_type_id with =,
  unit with =,
  daterange(check_in, check_out) with &&
) where (status in ('pending_deposit', 'confirmed', 'rescheduled', 'checked_in'));

set constraints all deferred;

insert into supabase_migrations.schema_migrations (version, name, statements) values ('20261214210000', 'reservas_apartan_al_crearse', array['-- aplicada a mano en una transaccion: docs/plan-pdn-2026-12-19.md']);
commit;
