-- PDN (zkvyvhzyufvttttzkaks) · 20261219000000_temporadas_anidadas · ver docs/plan-pdn-2026-12-19.md
-- Pegar completo en el editor SQL de PDN: todo va en una transacción con su fila en el historial de migraciones.
begin;
-- Temporadas anidadas: una temporada activa puede ir dentro de otra de la misma cabaña (por ejemplo, «Diciembre alta»
-- dentro de «Año 2027») y en esas noches manda la más corta (seasonFor, src/lib/booking.ts). Sigue prohibido el cruce
-- a medias y que dos activas tengan exactamente las mismas fechas: ahí no habría un precio claro para la noche.
--
-- Reemplaza la restricción de exclusión rate_seasons_no_overlap (que prohibía cualquier cruce) por un disparador con la
-- regla nueva. No toca filas: todas las temporadas que hoy existen cumplen la regla anterior, más estricta, y por lo
-- tanto también la nueva. El error usa el mismo código de la exclusión (23P01) para que la API lo explique igual.
--
-- Orden de despliegue: primero el código que entiende temporadas anidadas, luego esta migración. Con el código anterior
-- y una temporada anidada guardada, el precio de esas noches podría salir de la temporada larga.

alter table public.rate_seasons drop constraint rate_seasons_no_overlap;

create or replace function public.rate_seasons_check_nesting()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  hit text;
begin
  if not new.activa then
    return new;
  end if;
  -- Dos guardados a la vez para la misma cabaña se revisan uno tras otro.
  perform pg_advisory_xact_lock(hashtext('rate_seasons:' || new.cabin_type_id));
  select s.nombre into hit
  from public.rate_seasons s
  where s.cabin_type_id = new.cabin_type_id
    and s.activa
    and s.id <> new.id
    and s.from_date <= new.to_date
    and new.from_date <= s.to_date
    and (
      (s.from_date = new.from_date and s.to_date = new.to_date)
      or not (
        (s.from_date <= new.from_date and new.to_date <= s.to_date)
        or (new.from_date <= s.from_date and s.to_date <= new.to_date)
      )
    )
  limit 1;
  if hit is not null then
    raise exception 'La temporada se cruza a medias con "%" de la misma cabaña', hit using errcode = '23P01';
  end if;
  return new;
end;
$$;

create trigger rate_seasons_nesting
  before insert or update of cabin_type_id, from_date, to_date, activa on public.rate_seasons
  for each row execute function public.rate_seasons_check_nesting();

insert into supabase_migrations.schema_migrations (version, name, statements) values ('20261219000000', 'temporadas_anidadas', array['-- aplicada a mano en una transaccion: docs/plan-pdn-2026-12-19.md']);
commit;
