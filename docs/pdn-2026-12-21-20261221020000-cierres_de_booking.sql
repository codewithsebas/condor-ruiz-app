-- PDN (zkvyvhzyufvttttzkaks) · 20261221020000_cierres_de_booking · ver docs/plan-pdn-2026-12-21.md
-- Pegar completo en el editor SQL de PDN: todo va en una transacción con su fila en el historial de migraciones.
begin;
-- Si la tabla está ocupada más de 5 segundos, falla sin cambiar nada en vez de dejar el panel esperando.
set local lock_timeout = '5s';
-- Cierres hechos en el extranet de Booking.
-- El iCal manda igual un cierre y una reserva («CLOSED - Not available»): el equipo marca cuáles son cierres. Siguen ocupando
-- la cabaña, pero se ven como bloqueo y no piden los datos del huésped.

alter table public.channel_stays
  add column closure boolean not null default false;

-- La marca vale mientras Booking mantenga esas noches: si las quita (o ya son una reserva) se borra. Así, una reserva que
-- llegue después en las mismas fechas, que reutiliza la fila, nunca aparece como cierre.
create function public.clear_channel_closure() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.removed_at is not null or new.reservation_code is not null or new.echo then
    new.closure := false;
  end if;
  return new;
end;
$$;
revoke execute on function public.clear_channel_closure() from public, anon, authenticated;

create trigger channel_stays_clear_closure before insert or update on public.channel_stays
  for each row when (new.closure) execute function public.clear_channel_closure();

insert into supabase_migrations.schema_migrations (version, name, statements) values ('20261221020000', 'cierres_de_booking', array['-- aplicada a mano en una transaccion: docs/plan-pdn-2026-12-21.md']);
notify pgrst, 'reload schema';
commit;
