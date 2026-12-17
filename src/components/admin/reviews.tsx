"use client";

// Reseñas (panel): lo que opinan los huéspedes. Arriba, la franja de resumen; debajo, cuatro vistas: la tabla de reseñas
// con sus filtros (calificación, alojamiento, estado, etapa, fecha y búsqueda), el resumen de cada alojamiento, las
// invitaciones enviadas (con el enlace para compartirlo por WhatsApp) y los ajustes de las invitaciones.
// Ninguna reseña se publica, se oculta ni se elimina sola: lo decide el equipo desde aquí (las negativas también).
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertIcon,
  CheckIcon,
  ChevronRightIcon,
  CloseIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  MailIcon,
  SendIcon,
  SlidersIcon,
  StarOutlineIcon,
  TrashIcon,
  WhatsAppIcon,
} from "@/components/ui/icons";
import { Combobox } from "@/components/ui/combobox";
import { api } from "@/lib/client/api";
import { fmtDate, fmtDateTime, nightsBetween, plural, timeAgo, waTo } from "@/lib/format";
import { can } from "@/lib/permissions";
import {
  AFTER_CHECKOUT_MAX_DAYS,
  BAND_LABEL,
  COMMENT_MAX,
  SETTINGS_LIMITS,
  STAGE_EMAIL,
  STAGE_LABEL,
  STATUS_LABEL,
  bandOf,
  filterReviews,
  fmtAverage,
  invitationState,
  summarize,
  type AdminReviews,
  type GuestReview,
  type RatingBand,
  type ReviewInvitation,
  type ReviewSettings,
  type ReviewStage,
  type ReviewStatus,
} from "@/lib/reviews";
import type { ApiResult } from "@/lib/types";
import { useAdmin, useParam } from "@/components/admin/context";
import { Panel, SummaryStrip } from "@/components/admin/board";
import { DateRangePicker } from "@/components/admin/date-picker";
import { CELL, CELL_FIRST, CELL_LAST, CELL_SUB, LIST_ROW, LIST_ROW_HOVER, ListSearch, ListTable, rowClick, type Column } from "@/components/admin/list-table";
import { Paginator, usePaged } from "@/components/admin/paginator";
import { MODULES, paths } from "@/components/admin/routes";
import { EMAIL_STATUS } from "@/components/admin/shared";
import { newRequestId } from "@/components/admin/email-composer";
import {
  Badge,
  Button,
  Callout,
  EmptyState,
  ErrorState,
  IconButton,
  Modal,
  ModalPresence,
  Segmented,
  Skeleton,
  Stepper,
  buttonClass,
  enter,
  type Tone,
} from "@/components/admin/ui";

type View = "resenas" | "alojamientos" | "invitaciones" | "ajustes";
type Action = "publish" | "unpublish" | "hide";

const STATUS_TONE: Record<ReviewStatus, Tone> = { pending: "warning", published: "success", hidden: "neutral" };
const BAND_TONE: Record<RatingBand, Tone> = { buenas: "success", regulares: "warning", malas: "danger" };
const ACTION_DONE: Record<Action, string> = { publish: "Reseña publicada en el sitio", unpublish: "Reseña retirada del sitio", hide: "Reseña oculta" };

const STAR = "M12 2l3 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.3 5.8 20.6l1.4-6.8L2.1 9.1 9 8.3z";
// Estrellas con los colores del tema (amarillo del panel y la línea fuerte para las vacías).
export function ReviewStars({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <span role="img" aria-label={`${value} de 5 estrellas`} className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <svg key={n} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={n <= value ? "fill-warning" : "fill-line-strong"}>
          <path d={STAR} />
        </svg>
      ))}
    </span>
  );
}

const COLUMNS: Column[] = [
  { label: "Huésped" },
  { label: "Alojamiento", show: "hidden lg:table-cell" },
  { label: "Estadía", show: "hidden md:table-cell" },
  { label: "Reseña", show: "hidden 2xl:table-cell" },
  { label: "Estrellas" },
  { label: "Comentario", show: "hidden xl:table-cell" },
  { label: "Estado", show: "hidden sm:table-cell" },
  { label: "Acciones", right: true },
];
const INVITE_COLUMNS: Column[] = [
  { label: "Huésped" },
  { label: "Alojamiento", show: "hidden lg:table-cell" },
  { label: "Etapa", show: "hidden md:table-cell" },
  { label: "Correo", show: "hidden sm:table-cell" },
  { label: "Estado" },
  { label: "Acciones", right: true },
];

// «Cabaña Estándar · Cabaña 1»: el tipo de cabaña reservado y, si la unidad tiene su propio nombre o número, la unidad.
function useWhere() {
  const { cabin, cabinLabel } = useAdmin();
  return (id: string, unit?: number | null) => {
    const type = cabin(id)?.nombre ?? id;
    const own = unit ? cabinLabel(id, unit) : "";
    return own && own !== type ? `${type} · ${own}` : type;
  };
}

const stayText = (r: Pick<GuestReview, "checkIn" | "checkOut">) =>
  r.checkIn ? `${fmtDate(r.checkIn)} → ${fmtDate(r.checkOut)} · ${plural(nightsBetween(r.checkIn, r.checkOut), "noche", "noches")}` : "—";

export function ReviewsView() {
  const { data, toast, onAuthError, ask, now } = useAdmin();
  const where = useWhere();
  const [state, setState] = useState<AdminReviews | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [view, setView] = useParam<View>("vista", "resenas");
  const [q, setQ] = useParam("q", "");
  const [band, setBand] = useParam<RatingBand | "todas">("calificacion", "todas");
  const [cabin, setCabin] = useParam("cabana", "");
  const [status, setStatus] = useParam<ReviewStatus | "todos">("estado", "todos");
  const [stage, setStage] = useParam<ReviewStage | "todas">("etapa", "todas");
  const [from, setFrom] = useParam("desde", "");
  const [to, setTo] = useParam("hasta", "");
  const [openId, setOpenId] = useParam("ver", "");
  const canModerate = can(data.me.role, "content");
  const canDelete = can(data.me.role, "delete");

  // Lectura de la lista; `attempt` la repite (botón «Reintentar»).
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    api.admin.reviews
      .list()
      .then((r) => {
        if (!live) return;
        if (r.status === 401) return onAuthError();
        if (r.status !== 200 || !r.data) throw 0;
        setState(r.data);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [attempt, onAuthError]);
  const retry = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };

  // Respuesta de una escritura: la lista nueva o el motivo del rechazo.
  const settle = (r: ApiResult<unknown>) => {
    if (r.status === 401) return void onAuthError();
    const d = r.data as (AdminReviews & { error?: string }) | null;
    if (r.status === 200 && d && "reviews" in d) return void setState(d);
    toast(
      r.status === 403
        ? "Tu rol no permite hacer esto."
        : r.status === 503
          ? "Necesitas conexión para moderar reseñas."
          : r.status === 404
            ? "La reseña ya no existe."
            : "No se pudo guardar el cambio.",
      "error",
    );
    throw 0;
  };

  const moderate = async (rv: GuestReview, action: Action) => {
    setBusy(rv.id);
    try {
      settle(await api.admin.reviews.moderate(rv.id, action));
      toast(ACTION_DONE[action], "ok");
    } catch {
      // el aviso ya salió
    } finally {
      setBusy(null);
    }
  };

  const remove = (rv: GuestReview) =>
    ask({
      title: "Eliminar reseña",
      text: `La reseña de ${rv.guestName} (${rv.rating} de 5) se borrará para siempre y no se puede deshacer. Si solo no quieres mostrarla en el sitio, ocúltala.`,
      okLabel: "Eliminar",
      done: "Reseña eliminada",
      danger: true,
      run: async () => {
        const r = await api.admin.reviews.remove(rv.id);
        if (r.status === 200 && r.data && "reviews" in r.data) {
          setState(r.data);
          setOpenId("");
        }
        return r;
      },
    });

  const reviews = useMemo(() => state?.reviews ?? [], [state]);
  const list = filterReviews(reviews, { q, band, cabin, status, stage, from: from || null, to: to || null });
  const paged = usePaged(list, "resenas", [q, band, cabin, status, stage, from, to].join("|"));
  const published = summarize(reviews);
  const pending = reviews.filter((r) => r.status === "pending").length;
  const negative = reviews.filter((r) => r.rating <= 2);
  const filtered = !!(q || band !== "todas" || cabin || status !== "todos" || stage !== "todas" || from || to);
  const clear = () => {
    setQ("");
    setBand("todas");
    setCabin("");
    setStatus("todos");
    setStage("todas");
    setFrom("");
    setTo("");
  };
  const open = reviews.find((r) => r.id === openId) ?? null;
  const cabins = [...data.cabinTypes].sort((a, b) => a.sort - b.sort);
  const showCabin = (id: string) => {
    clear();
    setCabin(id);
    setView("resenas");
  };

  return (
    <>
      <header {...enter(0)} className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-ink-muted">Las reseñas llegan pendientes; solo las que publiques se ven en el sitio</p>
          <h1 className="mt-1 text-[clamp(1.5rem,2.4vw,2rem)] leading-tight font-semibold tracking-[-0.025em] text-ink">{MODULES.resenas.label}</h1>
        </div>
        <Segmented
          label="Vista"
          value={view}
          onChange={setView}
          options={[
            { value: "resenas", label: "Reseñas", count: pending || undefined },
            { value: "alojamientos", label: "Por alojamiento" },
            { value: "invitaciones", label: "Invitaciones" },
            { value: "ajustes", label: "Ajustes" },
          ]}
        />
      </header>

      {failed && !state ? (
        <ErrorState title="No se pudieron cargar las reseñas" onRetry={retry} />
      ) : !state ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Cargando reseñas">
          <Skeleton className="h-[108px]" />
          <Skeleton className="h-[52px]" />
          <Skeleton className="h-[360px]" />
        </div>
      ) : (
        <>
          <div {...enter(1)}>
            <SummaryStrip
              label="Resumen de las reseñas"
              cells={[
                {
                  label: "Promedio en el sitio",
                  value: published.total ? `${fmtAverage(published.average)} / 5` : "—",
                  hint: published.total ? `Con ${plural(published.total, "reseña publicada", "reseñas publicadas")}` : "Aún no hay publicadas",
                  icon: <StarOutlineIcon size={16} />,
                  meter: published.total ? Math.round((published.average / 5) * 100) : undefined,
                },
                {
                  label: "Reseñas",
                  value: reviews.length,
                  hint: `${reviews.filter((r) => r.status === "published").length} publicadas · ${reviews.filter((r) => r.status === "hidden").length} ocultas`,
                  icon: <MailIcon size={16} />,
                },
                {
                  label: "Por revisar",
                  value: pending,
                  hint: pending ? "Publícalas u ocúltalas" : "Nada pendiente",
                  icon: <EyeIcon size={16} />,
                  action: pending ? (
                    <button
                      type="button"
                      onClick={() => {
                        clear();
                        setStatus("pending");
                        setView("resenas");
                      }}
                      className="text-left text-[12.5px] font-semibold text-ink underline underline-offset-2"
                    >
                      Ver pendientes
                    </button>
                  ) : undefined,
                },
                {
                  label: "Negativas (1–2)",
                  value: negative.length,
                  hint: negative.length ? `${negative.filter((r) => r.status === "pending").length} sin revisar` : "Ninguna",
                  icon: <AlertIcon size={16} />,
                },
              ]}
            />
          </div>

          {view === "resenas" && (
            <>
              <div role="search" aria-label="Filtrar reseñas" className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-full 2xl:w-[340px]">
                    <ListSearch id="rv-q" label="Buscar reseñas" value={q} onChange={setQ} placeholder="Nombre, comentario o código" />
                  </div>
                  <Segmented
                    label="Calificación"
                    value={band}
                    onChange={setBand}
                    options={[
                      { value: "todas", label: "Todas", count: reviews.length },
                      ...(["buenas", "regulares", "malas"] as RatingBand[]).map((b) => ({
                        value: b,
                        label: BAND_LABEL[b],
                        count: reviews.filter((r) => bandOf(r.rating) === b).length,
                      })),
                    ]}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Combobox
                    id="rv-cabin"
                    value={cabin}
                    onChange={setCabin}
                    searchable={false}
                    className="w-full sm:w-[220px]"
                    options={[{ value: "", label: "Todos los alojamientos" }, ...cabins.map((c) => ({ value: c.id, label: c.nombre }))]}
                  />
                  <Combobox
                    id="rv-status"
                    value={status}
                    onChange={(v) => setStatus(v as ReviewStatus | "todos")}
                    searchable={false}
                    className="w-full sm:w-[190px]"
                    options={[
                      { value: "todos", label: "Todos los estados" },
                      ...(["pending", "published", "hidden"] as ReviewStatus[]).map((s) => ({ value: s, label: `${STATUS_LABEL[s]}s` })),
                    ]}
                  />
                  <Combobox
                    id="rv-stage"
                    value={stage}
                    onChange={(v) => setStage(v as ReviewStage | "todas")}
                    searchable={false}
                    className="w-full sm:w-[210px]"
                    options={[
                      { value: "todas", label: "Cualquier momento" },
                      ...(["during_stay", "after_checkout"] as ReviewStage[]).map((s) => ({ value: s, label: STAGE_LABEL[s] })),
                    ]}
                  />
                  <div className="w-full sm:w-[250px]">
                    <DateRangePicker
                      mode="days"
                      from={from || null}
                      to={to || null}
                      placeholder="Fecha de la reseña"
                      onChange={(f, t) => {
                        setFrom(f ?? "");
                        setTo(t ?? "");
                      }}
                    />
                  </div>
                  {filtered && (
                    <Button size="sm" variant="ghost" icon={<CloseIcon size={14} />} onClick={clear} className="sm:ml-auto">
                      Limpiar filtros
                    </Button>
                  )}
                </div>
              </div>

              {list.length ? (
                <>
                  <ListTable columns={COLUMNS}>
                    {paged.rows.map((rv) => (
                      <tr key={rv.id} onClick={rowClick(() => setOpenId(rv.id))} className={`${LIST_ROW} ${LIST_ROW_HOVER}`}>
                        <td className={CELL_FIRST}>
                          <button
                            type="button"
                            onClick={() => setOpenId(rv.id)}
                            className="max-w-full truncate text-left text-[14px] font-semibold text-ink hover:underline"
                          >
                            {rv.guestName}
                          </button>
                          <span className={CELL_SUB}>{`${rv.reservationCode} · ${STAGE_LABEL[rv.stage].toLowerCase()}`}</span>
                          <span className={`${CELL_SUB} lg:hidden`}>{where(rv.cabinTypeId, rv.unit)}</span>
                        </td>
                        <td className={`${CELL} hidden max-w-[200px] lg:table-cell`}>
                          <span className="block truncate text-ink">{where(rv.cabinTypeId, rv.unit)}</span>
                        </td>
                        <td className={`${CELL} hidden whitespace-nowrap md:table-cell`}>
                          <span className="block text-ink">{rv.checkIn ? `${fmtDate(rv.checkIn)} → ${fmtDate(rv.checkOut)}` : "—"}</span>
                        </td>
                        <td className={`${CELL} hidden whitespace-nowrap 2xl:table-cell`}>
                          <span className="block text-ink">{fmtDate(rv.createdAt.slice(0, 10))}</span>
                          <span className={CELL_SUB}>{timeAgo(rv.createdAt, now)}</span>
                        </td>
                        <td className={`${CELL} whitespace-nowrap`}>
                          <ReviewStars value={rv.rating} size={13} />
                          <span className={`${CELL_SUB} sm:hidden`}>{STATUS_LABEL[rv.status]}</span>
                        </td>
                        <td className={`${CELL} hidden max-w-[320px] xl:table-cell`}>
                          <span className={`line-clamp-2 text-[13px] ${rv.comment ? "text-ink" : "text-ink-muted italic"}`}>
                            {rv.comment || "Sin comentario"}
                          </span>
                        </td>
                        <td className={`${CELL} hidden sm:table-cell`}>
                          <Badge tone={STATUS_TONE[rv.status]}>{STATUS_LABEL[rv.status]}</Badge>
                        </td>
                        <td className={CELL_LAST}>
                          <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                            {canModerate &&
                              (rv.status === "published" ? (
                                <IconButton label="Retirar del sitio" variant="secondary" size="sm" disabled={!!busy} onClick={() => moderate(rv, "unpublish")}>
                                  <EyeOffIcon size={15} />
                                </IconButton>
                              ) : (
                                <IconButton
                                  label="Publicar en el sitio"
                                  variant="secondary"
                                  size="sm"
                                  disabled={!!busy}
                                  onClick={() => moderate(rv, "publish")}
                                >
                                  <CheckIcon size={15} />
                                </IconButton>
                              ))}
                            <IconButton label="Ver reseña" variant="secondary" size="sm" onClick={() => setOpenId(rv.id)}>
                              <ChevronRightIcon size={15} />
                            </IconButton>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </ListTable>
                  <Paginator p={paged} noun="reseñas" className="rounded-[18px] bg-paper px-4 py-3 ring-1 ring-line" />
                </>
              ) : (
                <Panel id="rv-empty" title="Reseñas">
                  <EmptyState
                    icon={<StarOutlineIcon size={18} />}
                    title={reviews.length ? "Ninguna reseña coincide" : "Aún no hay reseñas"}
                    text={
                      reviews.length
                        ? "Prueba con otro filtro o búsqueda."
                        : "Los huéspedes reciben la invitación por correo durante su estadía y después de salir; sus reseñas aparecen aquí."
                    }
                    action={filtered ? <Button onClick={clear}>Limpiar filtros</Button> : undefined}
                  />
                </Panel>
              )}
            </>
          )}

          {view === "alojamientos" && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {cabins.map((c, i) => {
                const mine = reviews.filter((r) => r.cabinTypeId === c.id);
                const s = summarize(mine);
                const max = Math.max(1, ...Object.values(s.distribution));
                return (
                  <div key={c.id} {...enter(1 + i * 0.3)} className="min-w-0">
                    <Panel
                      id={`rv-cabin-${c.id}`}
                      title={c.nombre}
                      subtitle={`${plural(mine.length, "reseña", "reseñas")} · ${mine.filter((r) => r.status === "pending").length} por revisar${c.activa ? "" : " · cabaña inactiva"}`}
                      action={
                        <Button size="sm" onClick={() => showCabin(c.id)} disabled={!mine.length}>
                          Ver reseñas
                        </Button>
                      }
                    >
                      <div className="flex items-center gap-4">
                        <p className="text-[44px] leading-none font-semibold tracking-[-0.04em] text-ink tabular-nums">
                          {s.total ? fmtAverage(s.average) : "—"}
                        </p>
                        <div className="flex flex-col gap-1">
                          <ReviewStars value={Math.round(s.average)} size={16} />
                          <span className="text-[12px] text-ink-muted">
                            {s.total ? `${plural(s.total, "publicada", "publicadas")} en el sitio` : "Sin reseñas publicadas"}
                          </span>
                        </div>
                      </div>
                      <ul aria-label={`Distribución por estrellas de ${c.nombre}`} className="flex flex-col gap-1.5">
                        {([5, 4, 3, 2, 1] as const).map((n) => (
                          <li key={n} className="flex items-center gap-2 text-[12px] text-ink-muted">
                            <span className="w-14 flex-none tabular-nums">{plural(n, "estrella", "estrellas")}</span>
                            <span aria-hidden="true" className="block h-2 flex-1 rounded-full bg-panel">
                              <span className="block h-full rounded-full bg-yellow-deep" style={{ width: `${(s.distribution[n] / max) * 100}%` }} />
                            </span>
                            <span className="w-6 flex-none text-right text-ink tabular-nums">{s.distribution[n]}</span>
                          </li>
                        ))}
                      </ul>
                    </Panel>
                  </div>
                );
              })}
            </div>
          )}

          {view === "invitaciones" && <Invitations invitations={state.invitations} reviews={reviews} onSaved={setState} />}

          {view === "ajustes" && <Settings settings={state.settings} canEdit={canModerate} onSaved={setState} />}

          <ModalPresence>
            {open && (
              <ReviewDetail
                key={open.id}
                review={open}
                busy={busy === open.id}
                canModerate={canModerate}
                canDelete={canDelete}
                onClose={() => setOpenId("")}
                onModerate={(a) => moderate(open, a)}
                onDelete={() => remove(open)}
              />
            )}
          </ModalPresence>
        </>
      )}
    </>
  );
}

/* ───────────── Detalle ───────────── */

function ReviewDetail({
  review: rv,
  busy,
  canModerate,
  canDelete,
  onClose,
  onModerate,
  onDelete,
}: {
  review: GuestReview;
  busy: boolean;
  canModerate: boolean;
  canDelete: boolean;
  onClose: () => void;
  onModerate: (a: Action) => void;
  onDelete: () => void;
}) {
  const { data } = useAdmin();
  const where = useWhere();
  const res = data.reservations.find((r) => r.code === rv.reservationCode);
  const band = bandOf(rv.rating);
  const rows: [string, ReactNode][] = [
    ["Alojamiento", where(rv.cabinTypeId, rv.unit)],
    [
      "Reserva",
      <Link key="r" href={paths.reserva(rv.reservationCode)} className="font-semibold text-ink underline underline-offset-2">
        {rv.reservationCode}
      </Link>,
    ],
    ["Estadía", stayText(rv)],
    ["Momento", STAGE_LABEL[rv.stage]],
    ["Recibida", fmtDateTime(rv.createdAt)],
    ...(rv.publishedAt && rv.status === "published" ? ([["Publicada", fmtDateTime(rv.publishedAt)]] as [string, string][]) : []),
    ...(rv.moderatedAt && rv.status === "hidden" ? ([["Oculta", fmtDateTime(rv.moderatedAt)]] as [string, string][]) : []),
  ];
  return (
    <Modal onClose={onClose} labelledBy="rv-title" className="m-auto w-[calc(100%-32px)] max-w-[600px] rounded-[26px] p-0">
      <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <h2 id="rv-title" className="text-[18px] font-bold tracking-[-0.02em] text-ink">
            Reseña de {rv.guestName}
          </h2>
          <p className="mt-1.5 flex flex-wrap items-center gap-2">
            <ReviewStars value={rv.rating} size={16} />
            <Badge tone={BAND_TONE[band]}>{BAND_LABEL[band]}</Badge>
            <Badge tone={STATUS_TONE[rv.status]}>{STATUS_LABEL[rv.status]}</Badge>
          </p>
        </div>
        <IconButton label="Cerrar" onClick={onClose}>
          <CloseIcon size={19} />
        </IconButton>
      </div>
      <div className="flex max-h-[min(70vh,640px)] flex-col gap-4 overflow-y-auto px-5 py-4">
        <blockquote className="rounded-[16px] bg-panel px-4 py-3 text-[14px] leading-relaxed whitespace-pre-line text-ink">
          {rv.comment || <span className="text-ink-muted italic">El huésped no dejó comentario.</span>}
        </blockquote>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[13px]">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-ink-muted">{k}</dt>
              <dd className="min-w-0 text-ink">{v}</dd>
            </div>
          ))}
        </dl>
        {band === "malas" && (
          <Callout tone="warning">
            Las reseñas negativas nunca se ocultan ni se eliminan solas: decide tú. Si algo salió mal, escríbele al huésped antes de responder en público.
            {res?.guest.phone && (
              <a
                href={waTo(res.guest.phone, `Hola ${rv.guestName.split(" ")[0]}, gracias por tu reseña. Queremos saber más sobre lo que pasó.`)}
                target="_blank"
                rel="noopener"
                className="mt-2 flex w-fit items-center gap-1.5 font-semibold underline underline-offset-2"
              >
                <WhatsAppIcon size={14} /> Escribir por WhatsApp
              </a>
            )}
          </Callout>
        )}
        {!canModerate && <p className="text-[12.5px] text-ink-muted">Publicar u ocultar reseñas lo hace quien administra el contenido del sitio.</p>}
      </div>
      {(canModerate || canDelete) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-4">
          {canDelete && (
            <Button variant="danger-ghost" icon={<TrashIcon size={15} />} onClick={onDelete} disabled={busy}>
              Eliminar
            </Button>
          )}
          <div className="ml-auto flex flex-wrap gap-2">
            {canModerate && rv.status !== "hidden" && (
              <Button icon={<EyeOffIcon size={15} />} onClick={() => onModerate("hide")} disabled={busy}>
                Ocultar
              </Button>
            )}
            {canModerate &&
              (rv.status === "published" ? (
                <Button icon={<EyeOffIcon size={15} />} loading={busy} onClick={() => onModerate("unpublish")}>
                  Despublicar
                </Button>
              ) : (
                <Button variant="primary" icon={<CheckIcon size={15} />} loading={busy} onClick={() => onModerate("publish")}>
                  Publicar en el sitio
                </Button>
              ))}
          </div>
        </div>
      )}
    </Modal>
  );
}

/* ───────────── Invitaciones ───────────── */

const INVITE_STATE: Record<"open" | "used" | "expired", { label: string; tone: Tone }> = {
  open: { label: "Esperando reseña", tone: "info" },
  used: { label: "Respondida", tone: "success" },
  expired: { label: "Vencida", tone: "neutral" },
};

function Invitations({ invitations, reviews, onSaved }: { invitations: ReviewInvitation[]; reviews: GuestReview[]; onSaved: (d: AdminReviews) => void }) {
  const { data, now, toast, onAuthError, reload } = useAdmin();
  const where = useWhere();
  const [busy, setBusy] = useState<string | null>(null);
  const paged = usePaged(invitations, "resenas-invitaciones");
  const answered = invitations.filter((i) => i.usedAt).length;
  const emailOf = (i: ReviewInvitation) => data.emails.find((e) => e.reservationCode === i.reservationCode && e.kind === STAGE_EMAIL[i.stage]);

  // Reenvía ya el correo de después de la salida (renueva el enlace si venció).
  const resend = async (i: ReviewInvitation) => {
    setBusy(i.id);
    try {
      const r = await api.admin.reviews.invite(i.reservationCode, newRequestId());
      if (r.status === 401) return onAuthError();
      const d = r.data as { email?: { status: string; lastError: string }; reviews?: AdminReviews; fields?: Record<string, string> } | null;
      if (r.status === 200 && d?.reviews) {
        onSaved(d.reviews);
        toast(
          d.email?.status === "sent" ? "Invitación reenviada" : `No se pudo enviar: ${d.email?.lastError ?? ""}`,
          d.email?.status === "sent" ? "ok" : "error",
        );
        await reload();
      } else toast(d?.fields ? Object.values(d.fields)[0] : r.status === 503 ? "Necesitas conexión." : "No se pudo reenviar.", "error");
    } catch {
      toast("Error de conexión. Inténtalo de nuevo.", "error");
    } finally {
      setBusy(null);
    }
  };

  const copy = async (i: ReviewInvitation) => {
    setBusy(i.id);
    try {
      const r = await api.admin.reviews.link(i.id);
      if (r.status === 401) return onAuthError();
      const url = (r.data as { url?: string } | null)?.url;
      if (r.status !== 200 || !url) {
        toast(
          r.status === 409 ? "Esta invitación ya se respondió o venció." : r.status === 503 ? "Necesitas conexión." : "No se pudo obtener el enlace.",
          "error",
        );
        return;
      }
      await navigator.clipboard.writeText(url);
      toast("Enlace copiado: compártelo por WhatsApp", "ok");
    } catch {
      toast("No se pudo copiar el enlace", "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Panel
      id="rv-invites"
      title="Invitaciones enviadas"
      subtitle={`Salen solas por correo. ${invitations.length ? `${answered} de ${invitations.length} respondidas (${Math.round((answered / invitations.length) * 100)} %).` : ""}`}
    >
      {invitations.length ? (
        <>
          <ListTable columns={INVITE_COLUMNS}>
            {paged.rows.map((i) => {
              const st = invitationState(i, now);
              const mail = emailOf(i);
              const review = reviews.find((r) => r.reservationCode === i.reservationCode && r.stage === i.stage);
              return (
                <tr key={i.id} className={LIST_ROW_HOVER}>
                  <td className={CELL_FIRST}>
                    <Link href={paths.reserva(i.reservationCode)} className="block truncate text-[14px] font-semibold text-ink hover:underline">
                      {i.guestName}
                    </Link>
                    <span className={CELL_SUB}>{`${i.reservationCode} · ${timeAgo(i.createdAt, now)}`}</span>
                  </td>
                  <td className={`${CELL} hidden lg:table-cell`}>{where(i.cabinTypeId, data.reservations.find((r) => r.code === i.reservationCode)?.unit)}</td>
                  <td className={`${CELL} hidden whitespace-nowrap md:table-cell`}>{STAGE_LABEL[i.stage]}</td>
                  <td className={`${CELL} hidden sm:table-cell`}>
                    {mail ? <Badge tone={EMAIL_STATUS[mail.status].tone}>{EMAIL_STATUS[mail.status].label}</Badge> : <span className="text-ink-muted">—</span>}
                    <span className={CELL_SUB}>{i.email}</span>
                  </td>
                  <td className={`${CELL} whitespace-nowrap`}>
                    <Badge tone={INVITE_STATE[st].tone}>{INVITE_STATE[st].label}</Badge>
                    <span className={CELL_SUB}>{st === "open" ? `Vence ${fmtDate(i.expiresAt.slice(0, 10))}` : review ? `${review.rating} de 5` : ""}</span>
                  </td>
                  <td className={CELL_LAST}>
                    <div className="flex items-center justify-end gap-1">
                      {i.stage === "after_checkout" && st !== "used" && (
                        <IconButton label="Reenviar el correo de la reseña" variant="secondary" size="sm" disabled={!!busy} onClick={() => resend(i)}>
                          <SendIcon size={15} />
                        </IconButton>
                      )}
                      {st === "open" && (
                        <IconButton label="Copiar enlace de la reseña" variant="secondary" size="sm" disabled={!!busy} onClick={() => copy(i)}>
                          <CopyIcon size={15} />
                        </IconButton>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </ListTable>
          <Paginator p={paged} noun="invitaciones" />
        </>
      ) : (
        <EmptyState
          compact
          icon={<MailIcon size={18} />}
          title="Aún no se ha enviado ninguna invitación"
          text="Salen solas durante la estadía y después de la salida, según los ajustes. Puedes cambiar sus textos o apagarlas en Correos."
          action={
            <Link href={paths.correos} className={buttonClass("secondary", "sm")}>
              Ir a Correos
            </Link>
          }
        />
      )}
    </Panel>
  );
}

/* ───────────── Ajustes ───────────── */

const SETTING_TEXT: Record<keyof ReviewSettings, { label: string; hint: string; unit: string }> = {
  stayDelayHours: {
    label: "Durante la estadía",
    hint: "Horas después del check-in para enviar la primera invitación (solo si sigue en estadía y antes de la hora de salida).",
    unit: "h",
  },
  afterDelayHours: { label: "Después de la salida", hint: "Horas después de la hora de salida, si no calificó durante la estadía.", unit: "h" },
  linkValidDays: { label: "Vigencia del enlace", hint: "Días que sirve el enlace personal de cada invitación.", unit: "días" },
};

function Settings({ settings, canEdit, onSaved }: { settings: ReviewSettings; canEdit: boolean; onSaved: (d: AdminReviews) => void }) {
  const { toast, onAuthError } = useAdmin();
  const [draft, setDraft] = useState(settings);
  const [saving, setSaving] = useState(false);
  const dirty = (Object.keys(draft) as (keyof ReviewSettings)[]).some((k) => draft[k] !== settings[k]);

  const save = async () => {
    setSaving(true);
    try {
      const r = await api.admin.reviews.saveSettings(draft);
      if (r.status === 401) return onAuthError();
      if (r.status === 200 && r.data && "reviews" in r.data) {
        onSaved(r.data);
        toast("Ajustes guardados", "ok");
      } else toast(r.status === 403 ? "Tu rol no permite cambiar los ajustes." : r.status === 503 ? "Necesitas conexión." : "Revisa los valores.", "error");
    } catch {
      toast("Error de conexión. Inténtalo de nuevo.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel id="rv-settings" title="Cuándo se invita a reseñar" subtitle="Las invitaciones salen de 9:00 a 20:00, una por reserva y momento, nunca repetidas.">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {(Object.keys(SETTING_TEXT) as (keyof ReviewSettings)[]).map((k) => (
          <div key={k} className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor={`rv-set-${k}`} className="text-[13px] font-semibold text-ink">
              {SETTING_TEXT[k].label}
            </label>
            {canEdit ? (
              <Stepper
                id={`rv-set-${k}`}
                value={draft[k]}
                min={SETTINGS_LIMITS[k][0]}
                max={SETTINGS_LIMITS[k][1]}
                unit={SETTING_TEXT[k].unit}
                describedBy={`rv-set-${k}-hint`}
                onChange={(v) => setDraft((d) => ({ ...d, [k]: v }))}
              />
            ) : (
              <p id={`rv-set-${k}`} className="text-[15px] font-semibold text-ink">{`${settings[k]} ${SETTING_TEXT[k].unit}`}</p>
            )}
            <p id={`rv-set-${k}-hint`} className="text-[12.5px] leading-snug text-ink-muted">
              {SETTING_TEXT[k].hint}
            </p>
          </div>
        ))}
      </div>
      <Callout tone="info">
        Solo reciben invitación las reservas en estadía o finalizadas (nunca las canceladas, vencidas ni importadas), con un correo válido y, en un grupo, solo
        la principal. Después de la salida, solo si salió hace {AFTER_CHECKOUT_MAX_DAYS} días o menos. Los textos y el encendido de cada correo están en{" "}
        <Link href={paths.correos} className="font-semibold underline underline-offset-2">
          Correos
        </Link>
        . El comentario admite hasta {COMMENT_MAX} caracteres.
      </Callout>
      {canEdit && (
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={!dirty || saving} onClick={() => setDraft(settings)}>
            Descartar
          </Button>
          <Button variant="primary" icon={<SlidersIcon size={15} />} loading={saving} disabled={!dirty} onClick={save}>
            Guardar ajustes
          </Button>
        </div>
      )}
    </Panel>
  );
}
