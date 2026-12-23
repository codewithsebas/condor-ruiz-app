-- PDN (zkvyvhzyufvttttzkaks) · 20261222020000_precio_del_menu · ver docs/plan-pdn-2026-12-22.md
-- Va DESPUÉS de 20261222010000_menu_de_desayunos_y_cenas. Pegar completo en el editor SQL de PDN: todo va en una transacción
-- con su fila en el historial de migraciones.
begin;
-- Si la tabla está ocupada más de 5 segundos, falla sin cambiar nada en vez de dejar el panel esperando.
set local lock_timeout = '5s';
-- Precio de cada cosa del menú, en pesos: para saber cuánto cobrarle al huésped. Va después de
-- 20261222010000 (menu_items). 0: sin costo (incluido).
-- Lo que pide cada persona pasa a ser una lista: "picks": [{"who", "items": [{"id", "name", "price", "qty"}], "note"}], con el precio
-- copiado (si después cambia en el menú, la reserva conserva el suyo). Las restricciones de reservations ya lo admiten, y los
-- pedidos con la forma anterior ("itemId", "dish") se siguen leyendo.
-- Solo agrega una columna: los platos que ya existan quedan en 0.
-- Rollback: alter table public.menu_items drop column price; (se pierden los precios del menú).

alter table public.menu_items
  add column price integer not null default 0 constraint menu_items_price_valid check (price between 0 and 20000000);

insert into supabase_migrations.schema_migrations (version, name, statements) values ('20261222020000', 'precio_del_menu', array['-- aplicada a mano en una transaccion: docs/plan-pdn-2026-12-22.md']);
notify pgrst, 'reload schema';
commit;
