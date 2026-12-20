-- PDN (zkvyvhzyufvttttzkaks) · 20261215000000_resenas_de_huespedes · ver docs/plan-pdn-2026-12-19.md
-- Pegar completo en el editor SQL de PDN: todo va en una transacción con su fila en el historial de migraciones.
begin;
-- Reseñas y valoraciones de los huéspedes.
--
-- · review_settings: una sola fila con los tiempos de las invitaciones (horas después del check-in, horas después de la
--   salida y días de vigencia del enlace). La cambia el servidor con el permiso de contenido.
-- · review_invitations: una invitación por reserva y etapa ('during_stay': durante la estadía; 'after_checkout': después
--   de la salida). Ligada a la reserva y a su cabaña, con vencimiento y un `nonce` aleatorio con el que la app firma el
--   enlace del correo (HMAC con un secreto que solo tiene el servidor): sin el secreto, ni la base de datos sabe el enlace.
--   El equipo la lee sin el nonce (permiso por columnas).
-- · guest_reviews: la reseña (1 a 5 estrellas y comentario), una por reserva y etapa como máximo. Llega «pendiente» y
--   solo el equipo la publica, la oculta o la elimina desde el panel. Nada la oculta ni la borra solo: tampoco las
--   negativas. El sitio público solo lee las publicadas, desde el servidor (/api/reviews), sin datos de la reserva.
--
-- Invitaciones automáticas (pg_cron, cada 15 minutos, de 9:00 a 19:59 de Colombia):
-- · durante la estadía: reservas «En estadía» (checked_in) con el check-in hecho hace al menos stay_delay_hours y antes
--   de la hora de salida;
-- · después de la salida: reservas «Finalizadas» (completed) cuando pasan after_delay_hours desde la hora de salida, si
--   salieron hace 7 días o menos y el huésped no dejó ya su reseña durante la estadía.
-- Solo la reserva principal de un grupo, nunca las importadas ni las canceladas o vencidas, y solo con un correo válido.
-- Cada invitación encola su correo en email_outbox (kinds review_during_stay y review_after_checkout, con textos
-- editables y apagables en Correos). La clave «resena:<código>:<etapa>» y la unicidad (reserva, etapa) impiden duplicados.

/* ───────────── Ajustes ───────────── */

create table public.review_settings (
  id boolean primary key default true check (id),
  stay_delay_hours integer not null default 20 check (stay_delay_hours between 1 and 96),
  after_delay_hours integer not null default 3 check (after_delay_hours between 0 and 168),
  link_valid_days integer not null default 30 check (link_valid_days between 3 and 120),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

insert into public.review_settings default values;

create index review_settings_updated_by_idx on public.review_settings (updated_by);
create trigger review_settings_updated_at before update on public.review_settings
  for each row execute function public.set_updated_at();

alter table public.review_settings enable row level security;
create policy "Equipo lee ajustes de reseñas" on public.review_settings for select to authenticated using ((select public.is_staff()));
revoke insert, update, delete on public.review_settings from anon, authenticated;
grant select on public.review_settings to authenticated;
grant select, insert, update, delete on public.review_settings to service_role;

create trigger review_settings_activity after insert or update or delete on public.review_settings
  for each row execute function public.log_activity_change('id');

/* ───────────── Invitaciones ───────────── */

create table public.review_invitations (
  id uuid primary key default gen_random_uuid(),
  reservation_code text not null references public.reservations (code) on delete cascade,
  cabin_type_id text not null references public.cabin_types (id),
  stage text not null check (stage in ('during_stay', 'after_checkout')),
  nonce text not null default encode(extensions.gen_random_bytes(24), 'hex') check (length(nonce) >= 32),
  guest_name text not null check (length(guest_name) between 1 and 160),
  email text not null check (length(email) between 3 and 160),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  constraint review_invitations_once unique (reservation_code, stage),
  constraint review_invitations_expiry check (expires_at > created_at)
);

create index review_invitations_cabin_idx on public.review_invitations (cabin_type_id);
create index review_invitations_created_idx on public.review_invitations (created_at desc);

alter table public.review_invitations enable row level security;
create policy "Equipo lee invitaciones de reseña" on public.review_invitations for select to authenticated using ((select public.is_staff()));
revoke all on public.review_invitations from anon, authenticated;
-- El nonce no se expone al equipo: solo el servidor (clave secreta) lo lee para firmar el enlace.
grant select (id, reservation_code, cabin_type_id, stage, guest_name, email, expires_at, used_at, created_at)
  on public.review_invitations to authenticated;
grant select, insert, update, delete on public.review_invitations to service_role;

/* ───────────── Reseñas ───────────── */

create table public.guest_reviews (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null unique references public.review_invitations (id) on delete cascade,
  reservation_code text not null references public.reservations (code) on delete cascade,
  cabin_type_id text not null references public.cabin_types (id),
  stage text not null check (stage in ('during_stay', 'after_checkout')),
  guest_name text not null check (length(btrim(guest_name)) between 2 and 80),
  rating smallint not null check (rating between 1 and 5),
  comment text not null default '' check (length(comment) <= 1500),
  status text not null default 'pending' check (status in ('pending', 'published', 'hidden')),
  published_at timestamptz,
  moderated_at timestamptz,
  moderated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint guest_reviews_once unique (reservation_code, stage),
  -- Publicada u oculta solo por alguien del equipo (moderated_at lo pone el servidor al moderar).
  constraint guest_reviews_moderated check (status = 'pending' or moderated_at is not null),
  constraint guest_reviews_published check (status <> 'published' or published_at is not null)
);

create index guest_reviews_public_idx on public.guest_reviews (cabin_type_id, created_at desc) where status = 'published';
create index guest_reviews_created_idx on public.guest_reviews (created_at desc);
create index guest_reviews_moderated_by_idx on public.guest_reviews (moderated_by);

create trigger guest_reviews_updated_at before update on public.guest_reviews
  for each row execute function public.set_updated_at();

alter table public.guest_reviews enable row level security;
create policy "Equipo lee reseñas" on public.guest_reviews for select to authenticated using ((select public.is_staff()));
revoke all on public.guest_reviews from anon, authenticated;
grant select on public.guest_reviews to authenticated;
grant select, insert, update, delete on public.guest_reviews to service_role;

-- Registro de actividad: quién publicó, ocultó o eliminó una reseña (el envío del huésped no tiene actor y no se registra).
create trigger guest_reviews_activity after insert or update or delete on public.guest_reviews
  for each row execute function public.log_activity_change('id', 'guest_name', 'reservation_code');

/* ───────────── Envío del huésped ───────────── */

-- Guarda la reseña de una invitación válida y la marca como usada, en una sola transacción. La app ya validó el enlace
-- firmado; aquí se vuelve a comprobar todo con la invitación bloqueada (dos envíos a la vez: el segundo es DUPLICATE).
create or replace function public.submit_guest_review(p_invitation uuid, p_name text, p_rating integer, p_comment text)
returns public.guest_reviews
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv public.review_invitations;
  res_status public.reservation_status;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_body text := btrim(coalesce(p_comment, ''));
  saved public.guest_reviews;
begin
  select * into inv from public.review_invitations where id = p_invitation for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if inv.used_at is not null then raise exception 'DUPLICATE'; end if;
  if inv.expires_at <= now() then raise exception 'EXPIRED'; end if;
  select r.status into res_status from public.reservations r where r.code = inv.reservation_code;
  if res_status is null or res_status in ('cancelled', 'expired', 'pending_deposit') then raise exception 'NOT_APPLICABLE'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'INVALID_RATING'; end if;
  if length(v_name) not between 2 and 80 then raise exception 'INVALID_NAME'; end if;
  if length(v_body) > 1500 then raise exception 'INVALID_COMMENT'; end if;

  insert into public.guest_reviews (invitation_id, reservation_code, cabin_type_id, stage, guest_name, rating, comment)
  values (inv.id, inv.reservation_code, inv.cabin_type_id, inv.stage, v_name, p_rating, v_body)
  returning * into saved;
  update public.review_invitations set used_at = now() where id = inv.id;
  return saved;
exception
  when unique_violation then raise exception 'DUPLICATE';
end;
$$;
revoke execute on function public.submit_guest_review(uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.submit_guest_review(uuid, text, integer, text) to service_role;

/* ───────────── Correos de invitación ───────────── */

alter table public.email_outbox drop constraint email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check check (kind in (
  'reservation_confirmed', 'team_message', 'reservation_received', 'new_reservation',
  'reservation_cancelled', 'reservation_expired', 'arrival_reminder',
  'balance_paid', 'reservation_rescheduled', 'reservation_moved',
  'review_during_stay', 'review_after_checkout'
));

alter table public.email_templates drop constraint email_templates_kind_check;
alter table public.email_templates add constraint email_templates_kind_check check (kind in (
  'reservation_received', 'reservation_confirmed', 'balance_paid', 'reservation_rescheduled', 'reservation_moved',
  'reservation_cancelled', 'reservation_expired', 'arrival_reminder',
  'review_during_stay', 'review_after_checkout'
));

-- Crea las invitaciones que tocan y encola su correo. Devuelve cuántos correos encoló. Mismas reglas que
-- reviewStagesDue (src/lib/reviews.ts), que usa el modo simulado.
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
        and local_now >= r.check_out + out_time + make_interval(hours => s.after_delay_hours)
        and r.check_out >= local_now::date - 7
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

select cron.schedule('invitaciones-de-resena', '*/15 * * * *', $$select public.enqueue_review_invitations()$$);

insert into supabase_migrations.schema_migrations (version, name, statements) values ('20261215000000', 'resenas_de_huespedes', array['-- aplicada a mano en una transaccion: docs/plan-pdn-2026-12-19.md']);
commit;
