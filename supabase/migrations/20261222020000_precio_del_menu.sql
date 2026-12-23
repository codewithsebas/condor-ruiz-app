-- Precio de cada cosa del menú, en pesos: para saber cuánto cobrarle al huésped. Va después de
-- 20261222010000 (menu_items). 0: sin costo (incluido).
-- Lo que pide cada persona pasa a ser una lista: "picks": [{"who", "items": [{"id", "name", "price", "qty"}], "note"}], con el precio
-- copiado (si después cambia en el menú, la reserva conserva el suyo). Las restricciones de reservations ya lo admiten, y los
-- pedidos con la forma anterior ("itemId", "dish") se siguen leyendo.
-- Solo agrega una columna: los platos que ya existan quedan en 0.
-- Rollback: alter table public.menu_items drop column price; (se pierden los precios del menú).

alter table public.menu_items
  add column price integer not null default 0 constraint menu_items_price_valid check (price between 0 and 20000000);
