"use client";

// Reseñas en el sitio público (solo lectura y solo las publicadas): la calificación en la tarjeta de cada cabaña de la
// portada y la página de opiniones de cada alojamiento, con promedio, total, distribución por estrellas y la lista.
// Se leen en el navegador (/api/reviews, con caché corta): así la portada sigue siendo estática y funciona en modo simulado.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api, type PublicReviews } from "@/lib/client/api";
import { fmtAverage, type ReviewSummary } from "@/lib/reviews";
import { plural } from "@/lib/format";
import type { CabinType } from "@/lib/types";
import { SiteStars } from "@/components/reviews/stars";

// Una sola lectura de los resúmenes para todas las tarjetas de la portada.
let summariesOnce: Promise<Record<string, ReviewSummary>> | null = null;
const loadSummaries = () =>
  (summariesOnce ??= api.reviews
    .published()
    .then((r) => (r.status === 200 && r.data ? r.data.summaries : ({} as Record<string, ReviewSummary>)))
    .catch(() => {
      summariesOnce = null;
      return {} as Record<string, ReviewSummary>;
    }));

export function CabinRating({ cabinId, name }: { cabinId: string; name: string }) {
  const [s, setS] = useState<ReviewSummary | null>(null);
  useEffect(() => {
    let live = true;
    void loadSummaries().then((all) => live && setS(all[cabinId] ?? null));
    return () => {
      live = false;
    };
  }, [cabinId]);
  if (!s?.total) return null;
  return (
    <Link
      href={`/opiniones?cabana=${encodeURIComponent(cabinId)}`}
      aria-label={`${name}: ${fmtAverage(s.average)} de 5 con ${plural(s.total, "reseña", "reseñas")}. Ver opiniones`}
      className="inline-flex w-fit items-center gap-2 text-[.9rem] font-semibold underline-offset-4 hover:underline"
    >
      <SiteStars value={s.average} size={15} />
      <span className="tabular-nums">{fmtAverage(s.average)}</span>
      <span className="text-on-light-muted">· {plural(s.total, "reseña", "reseñas")}</span>
    </Link>
  );
}

function Distribution({ s }: { s: ReviewSummary }) {
  const max = Math.max(1, ...Object.values(s.distribution));
  return (
    <ul aria-label="Reseñas por número de estrellas" className="flex flex-col gap-2">
      {([5, 4, 3, 2, 1] as const).map((n) => (
        <li key={n} className="flex items-center gap-3 text-[.9rem]">
          <span className="w-[5.5ch] flex-none tabular-nums">{n} ★</span>
          <span aria-hidden="true" className="block h-2.5 flex-1 overflow-hidden rounded-full bg-card-muted">
            <span className="block h-full rounded-full bg-highlight" style={{ width: `${(s.distribution[n] / max) * 100}%` }} />
          </span>
          <span className="w-[3ch] flex-none text-right text-on-light-muted tabular-nums">
            {s.distribution[n]}
            <span className="sr-only"> {s.distribution[n] === 1 ? "reseña" : "reseñas"}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

const monthOf = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return y && m ? new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("es-CO", { month: "long", year: "numeric", timeZone: "UTC" }) : "";
};

export function CabinReviewsPage() {
  const params = useSearchParams();
  const [cabins, setCabins] = useState<CabinType[] | null>(null);
  const [data, setData] = useState<PublicReviews | null | "failed">(null);
  const asked = params.get("cabana") ?? "";
  const cabin = cabins?.find((c) => c.id === asked) ?? cabins?.[0];

  useEffect(() => {
    let live = true;
    api
      .cabinTypes()
      .then((r) => live && setCabins(r.status === 200 && r.data ? r.data : []))
      .catch(() => live && setCabins([]));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!cabin) return;
    let live = true;
    api.reviews
      .published(cabin.id)
      .then((r) => live && setData(r.status === 200 && r.data ? r.data : "failed"))
      .catch(() => live && setData("failed"));
    return () => {
      live = false;
    };
  }, [cabin]);

  if (!cabins || (cabin && !data))
    return (
      <div role="status" aria-label="Cargando opiniones" className="flex flex-col gap-3 rounded-lg bg-card p-7">
        <span className="skeleton h-[26px] w-2/5 rounded-sm" />
        <span className="skeleton h-[90px] rounded-md" />
        <span className="skeleton h-[160px] rounded-md" />
      </div>
    );
  if (!cabin) return <p className="rounded-lg bg-card p-7 text-on-light">No hay alojamientos para mostrar.</p>;

  const summary = data && data !== "failed" ? data.summaries[cabin.id] : undefined;
  const reviews = data && data !== "failed" ? data.reviews.filter((r) => r.cabinTypeId === cabin.id) : [];
  return (
    <div className="flex flex-col gap-5">
      {cabins.length > 1 && (
        <nav aria-label="Alojamientos" className="flex flex-wrap gap-2">
          {cabins.map((c) => (
            <Link
              key={c.id}
              href={`/opiniones?cabana=${encodeURIComponent(c.id)}`}
              replace
              scroll={false}
              aria-current={c.id === cabin.id ? "page" : undefined}
              className={`btn min-h-11 px-5 text-[.92rem] ${c.id === cabin.id ? "btn-cta" : "btn-card"}`}
            >
              {c.nombre}
            </Link>
          ))}
        </nav>
      )}

      <section aria-labelledby="op-title" className="grid gap-6 rounded-lg bg-card p-[clamp(20px,4vw,36px)] text-on-light md:grid-cols-[minmax(0,280px)_1fr]">
        <div className="flex flex-col gap-2">
          <h2 id="op-title" className="font-title text-[clamp(1.5rem,4vw,2rem)] leading-tight">
            {cabin.nombre}
          </h2>
          {summary?.total ? (
            <>
              <p className="flex items-end gap-2">
                <span className="font-title text-[3.4rem] leading-none tabular-nums">{fmtAverage(summary.average)}</span>
                <span className="pb-1.5 text-on-light-muted">de 5</span>
              </p>
              <SiteStars value={summary.average} size={20} />
              <p className="text-on-light-muted">{`Según ${plural(summary.total, "reseña verificada", "reseñas verificadas")} de huéspedes`}</p>
            </>
          ) : (
            <p className="text-on-light-muted">
              {data === "failed" ? "No pudimos cargar las opiniones." : "Aún no hay reseñas publicadas de este alojamiento."}
            </p>
          )}
        </div>
        {summary?.total ? <Distribution s={summary} /> : null}
      </section>

      {reviews.length > 0 && (
        <ul aria-label={`Reseñas de ${cabin.nombre}`} className="grid gap-4 md:grid-cols-2">
          {reviews.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 rounded-lg bg-card p-[clamp(18px,3vw,26px)] text-on-light">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold">{r.name}</p>
                <SiteStars value={r.rating} size={15} />
              </div>
              {r.comment && <p className="leading-relaxed text-pretty whitespace-pre-line">{r.comment}</p>}
              <p className="text-[.85rem] text-on-light-muted">Se hospedó en {monthOf(r.stayMonth)}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
