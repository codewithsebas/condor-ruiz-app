-- PDN (zkvyvhzyufvttttzkaks) · 20261215010000_resena_desde_el_check_out_real · ver docs/plan-pdn-2026-12-19.md
-- Pegar completo en el editor SQL de PDN: todo va en una transacción con su fila en el historial de migraciones.
begin;
-- La invitación a reseñar «después de la salida» cuenta desde el check-out real.
--
-- Antes contaba desde la hora de salida del día de salida programado: si el huésped se iba antes (check-out anticipado),
-- la invitación esperaba hasta esa fecha. Ahora:
-- · reservations.checked_out_at: cuándo pasó la reserva a «Finalizada» (lo pone la base de datos, como checked_in_at al
--   hacer el check-in; vuelve a vacío si la reserva deja de estar finalizada). Las finalizadas de antes quedan vacías y
--   siguen contando desde la salida programada.
-- · enqueue_review_invitations: después de la salida = checked_out_at (o la hora de salida programada, sin él) + las
--   horas configuradas; y solo si salió hace 7 días o menos. Lo demás no cambia. Mismas reglas que reviewStageDue
--   (src/lib/reviews.ts), que usa el modo simulado.

alter table public.reservations add column checked_out_at timestamptz;

create or replace function public.reservation_checked_out_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    new.checked_out_at := coalesce(new.checked_out_at, now());
  elsif new.status <> 'completed' then
    new.checked_out_at := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.reservation_checked_out_at() from public, anon, authenticated;

create trigger reservations_checked_out_at before insert or update of status on public.reservations
  for each row execute function public.reservation_checked_out_at();

create or replace function public.enqueue_review_invitations() returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.review_settings;
  out_time time := coalesce((select st.check_out_time from public.site_settings st limit 1), '12:00'::time);
  local_now timestamp := now() at time zone 'America/Bogota';
  n integer := 0;
  k integer;
begin
  -- Horario de envío: nadie recibe una invitación de madrugada.
  if extract(hour from local_now) not between 9 and 19 then return 0; end if;
  select * into s from public.review_settings where id;
  if not found then return 0; end if;

  -- Durante la estadía.
  if not exists (select 1 from public.email_templates t where t.kind = 'review_during_stay' and not t.enabled) then
    with picked as (
      select r.code, r.cabin_type_id, r.guest_full_name, r.guest_email
      from public.reservations r
      where r.status = 'checked_in'
        and r.source <> 'import'
        and (r.group_code is null or r.group_code = r.code)
        and r.checked_in_at is not null
        and r.checked_in_at <= now() - make_interval(hours => s.stay_delay_hours)
        and local_now < r.check_out + out_time
        and position('@' in r.guest_email) > 1
    ), inv as (
      insert into public.review_invitations (reservation_code, cabin_type_id, stage, guest_name, email, expires_at)
      select p.code, p.cabin_type_id, 'during_stay', left(p.guest_full_name, 160), p.guest_email, now() + make_interval(days => s.link_valid_days)
      from picked p
      on conflict (reservation_code, stage) do nothing
      returning reservation_code, email
    )
    insert into public.email_outbox (dedupe_key, kind, reservation_code, to_email, payload)
    select 'resena:' || i.reservation_code || ':during_stay', 'review_during_stay', i.reservation_code, i.email, '{"stage":"during_stay"}'::jsonb
    from inv i
    on conflict (dedupe_key) do nothing;
    get diagnostics k = row_count;
    n := n + k;
  end if;

  -- Después de la salida.
  if not exists (select 1 from public.email_templates t where t.kind = 'review_after_checkout' and not t.enabled) then
    with picked as (
      select r.code, r.cabin_type_id, r.guest_full_name, r.guest_email
      from public.reservations r
      where r.status = 'completed'
        and r.source <> 'import'
        and (r.group_code is null or r.group_code = r.code)
        and local_now >= coalesce(r.checked_out_at at time zone 'America/Bogota', r.check_out + out_time) + make_interval(hours => s.after_delay_hours)
        and coalesce((r.checked_out_at at time zone 'America/Bogota')::date, r.check_out) >= local_now::date - 7
        and position('@' in r.guest_email) > 1
        and not exists (select 1 from public.guest_reviews g where g.reservation_code = r.code and g.stage = 'during_stay')
    ), inv as (
      insert into public.review_invitations (reservation_code, cabin_type_id, stage, guest_name, email, expires_at)
      select p.code, p.cabin_type_id, 'after_checkout', left(p.guest_full_name, 160), p.guest_email, now() + make_interval(days => s.link_valid_days)
      from picked p
      on conflict (reservation_code, stage) do nothing
      returning reservation_code, email
    )
    insert into public.email_outbox (dedupe_key, kind, reservation_code, to_email, payload)
    select 'resena:' || i.reservation_code || ':after_checkout', 'review_after_checkout', i.reservation_code, i.email, '{"stage":"after_checkout"}'::jsonb
    from inv i
    on conflict (dedupe_key) do nothing;
    get diagnostics k = row_count;
    n := n + k;
  end if;

  return n;
end;
$$;
revoke execute on function public.enqueue_review_invitations() from public, anon, authenticated;
grant execute on function public.enqueue_review_invitations() to service_role;

insert into supabase_migrations.schema_migrations (version, name, statements) values ('20261215010000', 'resena_desde_el_check_out_real', array['-- aplicada a mano en una transaccion: docs/plan-pdn-2026-12-19.md']);
commit;
