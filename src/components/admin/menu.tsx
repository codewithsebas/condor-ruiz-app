"use client";

import { useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, CheckIcon, CoffeeIcon, EyeIcon, EyeOffIcon, PencilIcon, PlusIcon, TrashIcon } from "@/components/ui/icons";
import { api } from "@/lib/client/api";
import { isMockApi } from "@/lib/config";
import { cop } from "@/lib/format";
import { MENU_LIMITS } from "@/lib/meals";
import type { MenuItem } from "@/lib/types";
import { useAdmin } from "@/components/admin/context";
import { MODULES } from "@/components/admin/routes";
import { adminInput } from "@/components/admin/shared";
import {
  Badge,
  Button,
  Callout,
  Card,
  CardHeader,
  EmptyState,
  Field,
  IconButton,
  Modal,
  ModalPresence,
  MoneyInput,
  Switch,
  enter,
} from "@/components/admin/ui";

// Desayunos: lo que el equipo elige para cada persona, con su precio, en la ficha de una reserva. Cambiar o borrar uno no
// toca lo que ya se pidió.

type Draft = Omit<MenuItem, "id" | "sort"> & { id?: string; sort?: number };
// Con la lista vacía, ideas para empezar: abren el formulario con el nombre puesto.
const IDEAS = ["Huevos al gusto", "Calentado", "Caldo de costilla", "Arepa con queso", "Chocolate", "Café"];

export function MenuView() {
  const { data, setData, ask, toast, onAuthError } = useAdmin();
  const menu = data.menu ?? [];
  const [editing, setEditing] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);

  const create = (name = "") => setEditing({ name, description: "", price: 0, visible: true });
  const apply = (next: MenuItem[]) => setData((d) => ({ ...d, menu: next }));
  // Ejecuta una operación y aplica el menú que devuelve el servidor (o deshace el cambio optimista si falla).
  async function run(call: () => Promise<{ status: number; data: MenuItem[] | object | null }>, ok: string, undo: MenuItem[]) {
    setBusy(true);
    try {
      const r = await call();
      if (r.status === 401 || r.status === 403) return onAuthError();
      if (r.status !== 200 || !Array.isArray(r.data)) throw new Error();
      apply(r.data);
      toast(ok);
    } catch {
      apply(undo);
      toast("No se pudo guardar el cambio. Inténtalo de nuevo.", "error");
    } finally {
      setBusy(false);
    }
  }

  const move = (i: number, dir: -1 | 1) => {
    const next = [...menu];
    [next[i], next[i + dir]] = [next[i + dir], next[i]];
    const order = next.map((m) => m.id);
    apply(next.map((m, sort) => ({ ...m, sort: sort + 1 })));
    void run(() => api.admin.menu.reorder(order), "Orden actualizado", menu);
  };
  const toggle = (m: MenuItem) => {
    const next = { ...m, visible: !m.visible };
    apply(menu.map((x) => (x.id === m.id ? next : x)));
    void run(() => api.admin.menu.update(next), m.visible ? `«${m.name}» quedó oculto` : `«${m.name}» ya se puede elegir`, menu);
  };
  const remove = (m: MenuItem) =>
    ask({
      title: "Eliminar del menú",
      text: `«${m.name}» dejará de ofrecerse. Las reservas que ya lo pidieron lo conservan. Si solo quieres quitarlo por un tiempo, mejor ocúltalo.`,
      okLabel: "Eliminar",
      danger: true,
      done: "Eliminado del menú",
      run: () => api.admin.menu.remove(m.id),
    });

  return (
    <>
      <header {...enter(0)} className="min-w-0">
        <p className="text-[13px] font-medium text-ink-muted">El menú para elegir en cada reserva</p>
        <h1 className="mt-1 text-[clamp(1.5rem,2.4vw,2rem)] leading-tight font-semibold tracking-[-0.025em] text-ink">{MODULES.menu.label}</h1>
      </header>

      <div {...enter(1)}>
        <Callout>
          Lo que crees aquí aparece en la ficha de cada reserva, en <strong>Registrar desayuno</strong>, para elegir qué quiere cada persona y ver cuánto
          cobrarle. No se muestra en el sitio web y el valor no se suma solo al total de la reserva.
          {isMockApi && <strong> En modo simulado se guarda solo en este navegador.</strong>}
        </Callout>
      </div>

      <div {...enter(1.6)}>
        <Card aria-labelledby="mn-list" className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
          <CardHeader
            id="mn-list"
            icon={<CoffeeIcon size={18} />}
            title="Menú"
            subtitle={`${menu.length} en total · ${menu.filter((m) => m.visible).length} disponibles`}
            actions={
              <Button variant="primary" size="sm" icon={<PlusIcon size={15} />} disabled={menu.length >= MENU_LIMITS.max} onClick={() => create()}>
                Nuevo desayuno
              </Button>
            }
          />
          {menu.length ? (
            <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-[18px] bg-canvas/60">
              {menu.map((m, i) => (
                <li key={m.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 sm:px-4 ${m.visible ? "" : "bg-ink/4"}`}>
                  <div className={`min-w-[140px] flex-1 ${m.visible ? "" : "opacity-60"}`}>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[14px] font-semibold break-words text-ink">
                      {m.name}
                      {!m.visible && <Badge>Oculto</Badge>}
                    </p>
                    {m.description && <p className="text-[12.5px] break-words text-ink-muted">{m.description}</p>}
                  </div>
                  <span className={`flex-none text-[13.5px] tabular-nums ${m.price ? "font-semibold text-ink" : "text-ink-subtle"}`}>
                    {m.price ? cop(m.price) : "Sin costo"}
                  </span>
                  <div className="ml-auto flex flex-none items-center gap-0.5">
                    <IconButton
                      label={m.visible ? `Ocultar «${m.name}»` : `Mostrar «${m.name}»`}
                      size="sm"
                      disabled={busy}
                      onClick={() => toggle(m)}
                      aria-pressed={!m.visible}
                    >
                      {m.visible ? <EyeIcon size={16} /> : <EyeOffIcon size={16} />}
                    </IconButton>
                    <IconButton label={`Subir «${m.name}»`} size="sm" disabled={busy || i === 0} onClick={() => move(i, -1)}>
                      <ArrowUpIcon size={15} />
                    </IconButton>
                    <IconButton label={`Bajar «${m.name}»`} size="sm" disabled={busy || i === menu.length - 1} onClick={() => move(i, 1)}>
                      <ArrowDownIcon size={15} />
                    </IconButton>
                    <IconButton label={`Editar «${m.name}»`} size="sm" disabled={busy} onClick={() => setEditing({ ...m, price: m.price ?? 0 })}>
                      <PencilIcon size={15} />
                    </IconButton>
                    <IconButton label={`Eliminar «${m.name}»`} size="sm" variant="danger-ghost" disabled={busy} onClick={() => remove(m)}>
                      <TrashIcon size={15} />
                    </IconButton>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<CoffeeIcon size={18} />}
              title="Aún no hay desayunos"
              text="Crea los que ofreces. Para empezar, toca una idea y ajústala:"
              action={
                <div className="flex flex-wrap justify-center gap-1.5">
                  {IDEAS.map((name) => (
                    <Button key={name} size="sm" variant="secondary" icon={<PlusIcon size={13} />} onClick={() => create(name)}>
                      {name}
                    </Button>
                  ))}
                </div>
              }
            />
          )}
        </Card>
      </div>

      <ModalPresence>
        {editing && (
          <MenuItemEditor
            draft={editing}
            onClose={() => setEditing(null)}
            onSaved={(next, name, isNew) => {
              apply(next);
              setEditing(null);
              toast(isNew ? `«${name}» agregado al menú` : "Cambios guardados");
            }}
            onAuthError={onAuthError}
          />
        )}
      </ModalPresence>
    </>
  );
}

function MenuItemEditor({
  draft,
  onClose,
  onSaved,
  onAuthError,
}: {
  draft: Draft;
  onClose: () => void;
  onSaved: (menu: MenuItem[], name: string, isNew: boolean) => void;
  onAuthError: () => void;
}) {
  const [d, setD] = useState<Draft>(draft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const isNew = !d.id;
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));

  async function save() {
    if (busy) return;
    if (!d.name.trim()) return setErrors({ name: "Escribe el nombre." });
    setBusy(true);
    setErrors({});
    try {
      const body = { name: d.name.trim(), description: d.description.trim(), price: d.price, visible: d.visible };
      const r = d.id ? await api.admin.menu.update({ ...body, id: d.id, sort: d.sort ?? 0, version: d.version }) : await api.admin.menu.create(body);
      if (r.status === 401 || r.status === 403) return onAuthError();
      if (r.status === 200 && Array.isArray(r.data)) return onSaved(r.data, body.name, isNew);
      const fields = (r.data as { fields?: Record<string, string> } | null)?.fields;
      setErrors(fields ?? { form: "No se pudo guardar. Inténtalo de nuevo." });
    } catch {
      setErrors({ form: "Error de conexión. Inténtalo de nuevo." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal onClose={onClose} labelledBy="mn-ed-title" initialFocus="[data-autofocus]" className="m-auto w-[calc(100%-32px)] max-w-[520px] rounded-[26px] p-0">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="flex flex-col gap-4 p-5 sm:p-6">
          <h2 id="mn-ed-title" className="text-[18px] font-bold tracking-[-0.02em] text-ink">
            {isNew ? "Nuevo desayuno" : "Editar desayuno"}
          </h2>
          <Field label="Nombre" error={errors.name} hint={`${d.name.length}/${MENU_LIMITS.name}`}>
            {(p) => (
              <input
                {...p}
                data-autofocus
                type="text"
                autoComplete="off"
                maxLength={MENU_LIMITS.name}
                value={d.name}
                onChange={(e) => set({ name: e.target.value })}
                className={adminInput}
                placeholder={`Ej.: ${IDEAS[0]}`}
              />
            )}
          </Field>
          <Field label="Descripción (opcional)" error={errors.description} hint={`Lo que incluye. ${d.description.length}/${MENU_LIMITS.description}`}>
            {(p) => (
              <textarea
                {...p}
                rows={2}
                maxLength={MENU_LIMITS.description}
                value={d.description}
                onChange={(e) => set({ description: e.target.value })}
                className={`${adminInput} resize-y leading-relaxed`}
              />
            )}
          </Field>
          <Field label="Precio por unidad" error={errors.price} hint="En $0 si va incluido. Cambiarlo no toca lo que ya se pidió.">
            {(p) => (
              <MoneyInput id={p.id} value={d.price} onChange={(v) => set({ price: v })} invalid={!!p["aria-invalid"]} describedBy={p["aria-describedby"]} />
            )}
          </Field>
          <Switch
            checked={d.visible}
            onChange={(v) => set({ visible: v })}
            label="Disponible"
            description="Si lo apagas, queda guardado pero no se puede elegir en las reservas."
          />
          {errors.form && (
            <Callout tone="error" role="alert">
              {errors.form}
            </Callout>
          )}
        </div>
        <div className="sticky bottom-0 z-10 flex flex-col-reverse gap-2 rounded-b-[26px] border-t border-line bg-[color-mix(in_srgb,var(--color-canvas)_70%,var(--color-paper))] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" loading={busy} icon={<CheckIcon size={14} />}>
            {isNew ? "Agregar al menú" : "Guardar cambios"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
