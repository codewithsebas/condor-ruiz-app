import type { Metadata } from "next";
import { Suspense } from "react";
import { CabinReviewsPage } from "@/components/reviews/cabin-reviews";
import { config } from "@/lib/config";

export const metadata: Metadata = {
  alternates: { canonical: "/opiniones" },
  title: "Opiniones de los huéspedes",
  description: `Lo que opinan los huéspedes de cada cabaña de ${config.name}: calificación promedio y reseñas de estadías reales.`,
};

// Opiniones de cada alojamiento (/opiniones?cabana=ID): solo las reseñas que el equipo publicó.
export default function ReviewsRoute() {
  return (
    <main className="flex flex-col gap-5 gutter-1000 pt-6 pb-[72px]">
      <h1 className="page-title">
        <span>Opiniones</span> <span className="text-accent">de huéspedes</span>
      </h1>
      <Suspense>
        <CabinReviewsPage />
      </Suspense>
    </main>
  );
}
