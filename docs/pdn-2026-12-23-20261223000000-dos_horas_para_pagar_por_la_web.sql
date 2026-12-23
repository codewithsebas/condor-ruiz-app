-- PDN (zkvyvhzyufvttttzkaks) · 20261223000000_dos_horas_para_pagar_por_la_web · ver docs/plan-pdn-2026-12-23.md
-- Pegar completo en el editor SQL de PDN: todo va en una transacción con su fila en el historial de migraciones.
begin;
-- Si algo la tiene ocupada más de 5 segundos, falla sin cambiar nada en vez de dejar el panel esperando.
set local lock_timeout = '5s';
-- Una reserva hecha por el huésped en la web tiene 2 horas para pagar el abono (antes 24); si no paga, vence y la cabaña
-- queda libre (cron plazos-de-pago, cada minuto). Reemplaza dos funciones de 20261214210000; no cambia tablas ni datos.
-- · Las que toma el equipo desde el panel siguen con 24 horas, y también cuando el equipo da más tiempo o reactiva una
--   vencida (renew_hold), sea cual sea su origen.
-- · Con un comprobante por revisar no vence. Si se rechaza, la de la web tiene otras 2 horas.
-- · Las pendientes que ya existen conservan el plazo que se les informó.

-- 1. Plazo al crearse.
create or replace function public.unpaid_until_arrival() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  arrival_end timestamptz := (new.check_in + 1)::timestamp at time zone 'America/Bogota';
begin
  if new.status = 'pending_deposit' then
    if tg_op = 'INSERT' or old.status <> 'pending_deposit' then
      new.deposit_due_at := least(now() + case when tg_op = 'INSERT' and new.source = 'web' then interval '2 hours' else interval '24 hours' end, arrival_end);
    else
      new.deposit_due_at := least(coalesce(new.deposit_due_at, now() + interval '24 hours'), arrival_end);
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.unpaid_until_arrival() from public, anon, authenticated;

-- 2. Plazo al rechazar o eliminar un comprobante.
create or replace function public.hold_while_proof_pending() returns trigger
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
    set deposit_due_at = case when waiting then 'infinity'::timestamptz else now() + case when r.source = 'web' then interval '2 hours' else interval '24 hours' end end
    where r.status = 'pending_deposit' and (r.code = target or (grp is not null and r.group_code = grp));
  return null;
end;
$$;
revoke execute on function public.hold_while_proof_pending() from public, anon, authenticated;

insert into supabase_migrations.schema_migrations (version, name, statements) values ('20261223000000', 'dos_horas_para_pagar_por_la_web', array['-- aplicada a mano en una transaccion: docs/plan-pdn-2026-12-23.md']);
commit;
