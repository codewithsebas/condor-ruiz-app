-- PDN (zkvyvhzyufvttttzkaks) · 20261214200000_cabanas_fuera_de_la_web · ver docs/plan-pdn-2026-12-19.md
-- Pegar completo en el editor SQL de PDN: todo va en una transacción con su fila en el historial de migraciones.
begin;
-- Cabañas físicas que no se reservan por la web, solo desde el panel, por posición como unit_labels: {3,4} = las unidades 3 y
-- 4. La API del sitio las cuenta como ocupadas (offWebBlocks); el panel y Booking no cambian.
-- Aditiva: el código anterior ignora esta columna, y vacía todo sigue igual. Posiciones validadas en la API (cleanUnitsOffWeb).
alter table public.cabin_types
  add column units_off_web integer[] not null default '{}'
  constraint cabin_types_units_off_web_check check (cardinality(units_off_web) <= 20);

-- Al confirmarse o correrse, una reserva de la web tampoco puede terminar en una de esas cabañas, salvo que ya esté en ella
-- (p_prefer: el equipo la movió ahí). Las del panel sí. Lo demás es igual a 20261108010000.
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
        and r.status in ('confirmed', 'rescheduled', 'checked_in') and r.check_in < p_co and r.check_out > p_ci);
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

insert into supabase_migrations.schema_migrations (version, name, statements) values ('20261214200000', 'cabanas_fuera_de_la_web', array['-- aplicada a mano en una transaccion: docs/plan-pdn-2026-12-19.md']);
commit;
