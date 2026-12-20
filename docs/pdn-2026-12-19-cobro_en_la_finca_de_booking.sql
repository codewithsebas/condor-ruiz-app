-- PDN (zkvyvhzyufvttttzkaks) · 20261219010000_cobro_en_la_finca_de_booking · ver docs/plan-pdn-2026-12-19.md
-- Pegar completo en el editor SQL de PDN: todo va en una transacción con su fila en el historial de migraciones.
begin;
-- Cobro en la finca de las reservas de Booking.
--
-- · En el panel se pueden agregar personas a una reserva que ya existe. En las de Booking el valor lo puso Booking y no se
--   toca: lo que cuestan las personas agregadas queda aparte en quote.onSite («cobro en la finca») y se suma a quote.total,
--   para que el equipo pueda registrar su pago y el check-out lo exija como el resto del saldo.
-- · apply_booking_email() reemplazaba quote.total por el valor del correo de modificación de Ayenda: borraba ese cobro, y
--   además comparaba el total con el de Booking, así que cualquier reserva con cobro en la finca parecía modificada.
--   Ahora compara y reemplaza solo el valor de Booking (total - onSite) y deja total = valor de Booking + onSite.
-- · Solo cambia una función (misma firma y permisos); no toca datos ni tablas. Las reservas sin onSite se comportan igual.
-- · Rollback: volver a crear apply_booking_email como está en 20261104000000_reservas_de_booking_por_correo.sql.

create or replace function public.apply_booking_email(
  p_message_id text,
  p_received_at timestamptz,
  p_quiet boolean,
  p_kind text default null,
  p_ref text default null,
  p_guest text default null,
  p_email text default null,
  p_phone text default null,
  p_check_in date default null,
  p_check_out date default null,
  p_total integer default null,
  p_error text default null
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'America/Bogota')::date;
  item public.booking_inbox;
  res public.reservations;
  stay text := to_char(p_check_in, 'DD/MM') || ' → ' || to_char(p_check_out, 'DD/MM');
  money text := replace(to_char(coalesce(p_total, 0), 'FM999,999,999'), ',', '.');
  nights integer := p_check_out - p_check_in;
  deposit integer;
  on_site integer; -- cobro en la finca de la reserva (personas agregadas en el panel): se conserva
  outcome text := 'applied';
  v_detail text := '';
begin
  -- Cada correo una sola vez (también si QA y producción leen el mismo buzón a la vez: cada base tiene su registro).
  insert into public.booking_emails (message_id, ref, kind, received_at, result)
  values (p_message_id, p_ref, p_kind, p_received_at, 'applied')
  on conflict (message_id) do nothing;
  if not found then return 'duplicate'; end if;

  if p_error is not null then
    update public.booking_emails set result = 'unreadable', detail = left(p_error, 400) where message_id = p_message_id;
    insert into public.admin_notifications (kind, title, body)
    values ('booking_failed', 'Correo de Booking sin leer', left('Llegó un correo de Ayenda que el panel no entendió (' || p_error || '). Revísalo en el correo y regístralo a mano.', 400));
    outcome := 'unreadable';
  else
    select * into item from public.booking_inbox where ref = p_ref for update;
    if item.ref is not null and p_received_at < item.last_email_at then
      outcome := 'stale';
    elsif item.ref is null and p_check_out < today then
      outcome := 'past';
    elsif p_kind = 'cancelled' then
      if item.ref is null then
        insert into public.booking_inbox (ref, status, guest_full_name, guest_email, guest_phone, check_in, check_out, total, last_email_at)
        values (p_ref, 'cancelled', p_guest, p_email, p_phone, p_check_in, p_check_out, p_total, p_received_at);
      else
        update public.booking_inbox set status = case when status = 'assigned' then status else 'cancelled' end, last_email_at = p_received_at
        where ref = p_ref;
        if item.status = 'pending' then
          insert into public.admin_notifications (kind, title, body)
          values ('booking_cancelled', left('Booking canceló · ' || p_guest, 160), left(stay || ' · sin cabaña asignada, no hay nada que liberar', 400));
        end if;
        if item.status = 'assigned' and item.reservation_code is not null then
          -- El aviso de la cancelación lo crea notify_reservation_change.
          update public.reservations set status = 'cancelled'
          where code = item.reservation_code and status in ('pending_deposit', 'confirmed', 'rescheduled');
        end if;
      end if;
    elsif item.ref is null then
      -- Nueva, o una modificación de una reserva cuyo correo de «nueva» no se leyó: entra por asignar.
      insert into public.booking_inbox (ref, guest_full_name, guest_email, guest_phone, check_in, check_out, total, last_email_at)
      values (p_ref, p_guest, p_email, p_phone, p_check_in, p_check_out, p_total, p_received_at);
      insert into public.admin_notifications (kind, title, body)
      values ('booking_pending', left('Reserva de Booking por asignar · ' || p_guest, 160), left(stay || ' · $' || money || ' · elige la cabaña en Booking', 400));
    elsif p_kind = 'new' then
      -- Un «nueva» repetido: solo se actualizan los datos.
      update public.booking_inbox set guest_full_name = p_guest, guest_email = p_email, guest_phone = p_phone,
        check_in = p_check_in, check_out = p_check_out, total = p_total, last_email_at = p_received_at
      where ref = p_ref;
    else
      -- Modificación.
      update public.booking_inbox set guest_full_name = p_guest, guest_email = p_email, guest_phone = p_phone,
        check_in = p_check_in, check_out = p_check_out, total = p_total, last_email_at = p_received_at,
        status = case when status in ('cancelled', 'dismissed') then 'pending' else status end
      where ref = p_ref;
      if item.status = 'assigned' and item.reservation_code is not null then
        select * into res from public.reservations where code = item.reservation_code;
        on_site := greatest(coalesce((res.quote ->> 'onSite')::integer, 0), 0);
        -- El valor de Booking es el total sin el cobro en la finca: solo ese se compara y se reemplaza.
        if res.status in ('pending_deposit', 'confirmed', 'rescheduled')
           and (res.check_in, res.check_out, (res.quote ->> 'total')::integer - on_site) is distinct from (p_check_in, p_check_out, p_total) then
          select round(p_total * s.deposit_pct / 100.0)::integer into deposit from public.site_settings s limit 1;
          deposit := coalesce(deposit, round(p_total * 0.3)::integer);
          begin
            update public.reservations set
              check_in = p_check_in,
              check_out = p_check_out,
              quote = res.quote || jsonb_build_object('base', p_total, 'total', p_total + on_site, 'deposit', deposit, 'balance', p_total + on_site - deposit,
                                                      'pricePerNight', round(p_total::numeric / nights)::integer, 'nights', nights)
            where code = res.code;
            insert into public.admin_notifications (kind, title, body, reservation_code)
            values ('booking_modified', left('Booking modificó · ' || p_guest, 160), left(stay || ' · $' || money || ' · ' || res.code, 400), res.code);
          exception when exclusion_violation then
            outcome := 'failed';
            v_detail := 'Las fechas nuevas chocan con otra reserva en esa cabaña.';
            insert into public.admin_notifications (kind, title, body, reservation_code)
            values ('booking_failed', left('Booking cambió fechas que están ocupadas · ' || p_guest, 160),
                    left('Las fechas nuevas (' || stay || ') chocan con otra reserva en esa cabaña. Cámbiala de cabaña o de fechas en ' || res.code || '.', 400), res.code);
          end;
        end if;
      else
        insert into public.admin_notifications (kind, title, body)
        values ('booking_modified', left('Booking modificó · ' || p_guest, 160),
                left(stay || ' · $' || money || case when item.status = 'pending' then ' · sigue por asignar' else ' · vuelve a estar por asignar' end, 400));
      end if;
    end if;

    update public.booking_emails set result = outcome, detail = v_detail where message_id = p_message_id;
  end if;

  -- now() es el mismo en toda la transacción: son exactamente los avisos de este correo.
  if p_quiet then
    update public.admin_notifications set pushed_at = now() where created_at = now() and pushed_at is null;
  end if;
  return outcome;
end;
$$;
revoke execute on function public.apply_booking_email(text, timestamptz, boolean, text, text, text, text, text, date, date, integer, text) from public, anon, authenticated;
grant execute on function public.apply_booking_email(text, timestamptz, boolean, text, text, text, text, text, date, date, integer, text) to service_role;

insert into supabase_migrations.schema_migrations (version, name, statements) values ('20261219010000', 'cobro_en_la_finca_de_booking', array['-- aplicada a mano en una transaccion: docs/plan-pdn-2026-12-19.md']);
commit;
