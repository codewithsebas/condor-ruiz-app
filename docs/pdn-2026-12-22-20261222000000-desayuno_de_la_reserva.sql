-- PDN (zkvyvhzyufvttttzkaks) · 20261222000000_desayuno_de_la_reserva · ver docs/plan-pdn-2026-12-22.md
-- Pegar completo en el editor SQL de PDN: todo va en una transacción con su fila en el historial de migraciones.
begin;
-- Si la tabla está ocupada más de 5 segundos, falla sin cambiar nada en vez de dejar el panel esperando.
set local lock_timeout = '5s';
-- Desayuno de una reserva: para cuántas personas y a qué hora lo quieren. Lo registra el equipo en el panel.
-- {"people": 2, "time": "08:00"}; null: sin desayuno. Las personas son libres (1 a 99), no tienen que ser las de la reserva.
-- Solo agrega una columna: ninguna fila cambia. Los triggers y permisos de reservations ya cubren las columnas nuevas.
-- Rollback: alter table public.reservations drop column breakfast; (se pierden los desayunos registrados).

alter table public.reservations
  add column breakfast jsonb,
  add constraint reservations_breakfast_valid check (
    breakfast is null
    or coalesce(
      jsonb_typeof(breakfast) = 'object'
      and jsonb_typeof(breakfast -> 'people') = 'number'
      and breakfast ->> 'people' ~ '^[1-9][0-9]?$'
      and breakfast ->> 'time' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$',
      false
    )
  );

insert into supabase_migrations.schema_migrations (version, name, statements) values ('20261222000000', 'desayuno_de_la_reserva', array['-- aplicada a mano en una transaccion: docs/plan-pdn-2026-12-22.md']);
notify pgrst, 'reload schema';
commit;
