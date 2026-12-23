-- PDN (zkvyvhzyufvttttzkaks) · 20261222010000_menu_de_desayunos_y_cenas · ver docs/plan-pdn-2026-12-22.md
-- Va DESPUÉS de 20261222000000_desayuno_de_la_reserva. Pegar completo en el editor SQL de PDN: todo va en una transacción
-- con su fila en el historial de migraciones.
begin;
-- Si la tabla está ocupada más de 5 segundos, falla sin cambiar nada en vez de dejar el panel esperando.
set local lock_timeout = '5s';
-- Desayunos y cenas: el menú que crea el equipo (panel → Desayunos y cenas) y la cena de una reserva. Va después de
-- 20261222000000 (reservations.breakfast).
--
-- · menu_items: los platos, de desayuno o de cena, con su descripción, si se pueden elegir y su orden.
-- · reservations.dinner: como breakfast, {"people": 2, "time": "19:00"}; null: sin cena.
-- · En los dos, "picks" (opcional) es lo que pidió cada persona, en orden: [{"who", "itemId", "dish", "note"}]. El nombre del
--   plato va copiado: si después cambia o se borra del menú, la reserva conserva lo pedido.
-- Solo agrega: ninguna fila cambia. El menú empieza vacío.
-- Rollback: alter table public.reservations drop constraint reservations_breakfast_picks_valid, drop column dinner;
--   drop table public.menu_items; (se pierden el menú y las cenas registradas).

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('breakfast', 'dinner')),
  name text not null check (length(name) between 1 and 60),
  description text not null default '' check (length(description) <= 200),
  visible boolean not null default true,
  sort integer not null default 0,
  version bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index menu_items_kind_sort_idx on public.menu_items (kind, sort);

create trigger menu_items_updated_at before update on public.menu_items
  for each row execute function public.set_updated_at();
create trigger menu_items_version before update on public.menu_items
  for each row execute function public.bump_version();
create trigger menu_items_sync after insert or update or delete on public.menu_items
  for each row execute function public.log_sync_change('menu', 'id');
create trigger menu_items_activity after insert or update or delete on public.menu_items
  for each row execute function public.log_activity_change('id', 'name');

alter table public.menu_items enable row level security;
create policy "Equipo lee el menú" on public.menu_items for select to authenticated using ((select public.is_staff()));
create policy "Administradores gestionan el menú" on public.menu_items for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
revoke all on public.menu_items from anon;
grant select, insert, update, delete on public.menu_items to authenticated, service_role;

alter table public.reservations
  add column dinner jsonb,
  add constraint reservations_dinner_valid check (
    dinner is null
    or coalesce(
      jsonb_typeof(dinner) = 'object'
      and jsonb_typeof(dinner -> 'people') = 'number'
      and dinner ->> 'people' ~ '^[1-9][0-9]?$'
      and dinner ->> 'time' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      and case jsonb_typeof(dinner -> 'picks') when 'array' then jsonb_array_length(dinner -> 'picks') <= 99 else dinner -> 'picks' is null end,
      false
    )
  ),
  add constraint reservations_breakfast_picks_valid check (
    breakfast is null
    or case jsonb_typeof(breakfast -> 'picks') when 'array' then jsonb_array_length(breakfast -> 'picks') <= 99 else breakfast -> 'picks' is null end
  );

insert into supabase_migrations.schema_migrations (version, name, statements) values ('20261222010000', 'menu_de_desayunos_y_cenas', array['-- aplicada a mano en una transaccion: docs/plan-pdn-2026-12-22.md']);
notify pgrst, 'reload schema';
commit;
