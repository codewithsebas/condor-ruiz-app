import type { Metadata } from "next";
import { Suspense } from "react";
import { ReviewForm } from "@/components/reviews/review-form";

export const metadata: Metadata = { title: "Califica tu estadía", robots: { index: false, follow: false } };

// Enlace personal del correo de invitación (/resena?t=…): dejar una reseña sin crear cuenta.
export default function ReviewRoute() {
  return (
    <main className="flex flex-col gap-5 gutter-1000 pt-6 pb-[72px]">
      <h1 className="page-title">
        <span>Califica</span> <span className="text-accent">tu estadía</span>
      </h1>
      <Suspense>
        <ReviewForm />
      </Suspense>
    </main>
  );
}
