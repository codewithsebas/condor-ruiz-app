"use client";

// Foto que va cambiando sola con un fundido suave y un acercamiento lento (experiencias de la portada). Recorre su propia
// foto y las de la galería que le tocan. Cada foto se monta cuando le llega el turno (no se descargan todas al cargar) y la
// siguiente se precarga un turno antes. Se detiene fuera de pantalla, con la pestaña oculta, con el mouse encima y con
// «reducir movimiento» (ahí queda la primera foto, quieta).
import Image from "next/image";
import { useEffect, useRef, useState } from "react";

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function RotatingPhoto({
  photos,
  alt,
  sizes,
  every = 6000,
  delay = 0,
}: {
  photos: string[];
  alt: string;
  sizes: string;
  every?: number; // ms que dura cada foto
  delay?: number; // espera antes del primer cambio, para que las fotos de una misma sección no cambien a la vez
}) {
  const root = useRef<HTMLDivElement>(null);
  // `isolate` en la raíz: las capas (z-0 a z-3) se ordenan solo aquí adentro y nunca tapan el título ni el degradado.
  // `at`: la foto que entra (arriba, con fundido); `prev`: la que sale, que se queda debajo opaca y sigue su acercamiento
  // hasta quedar tapada. Así nunca se ven dos fotos a medias con el fondo de color por detrás, ni un salto de tamaño.
  const [{ at, prev }, setShow] = useState({ at: 0, prev: -1 });
  const loaded = useRef(new Set<number>());
  // Fotos ya montadas: la actual, las anteriores (para el fundido y la caché) y la siguiente, precargada.
  const [mounted, setMounted] = useState(() => new Set([0, 1 % Math.max(photos.length, 1)]));
  const hover = useRef(false);
  const seen = useRef(false);

  useEffect(() => {
    const el = root.current;
    if (!el || photos.length < 2 || calm()) return;
    const io = new IntersectionObserver(([e]) => (seen.current = e.isIntersecting), { threshold: 0.25 });
    io.observe(el);
    let t: ReturnType<typeof setInterval> | undefined;
    const start = setTimeout(() => {
      t = setInterval(() => {
        if (hover.current || !seen.current || document.hidden) return;
        setShow((v) => {
          const next = (v.at + 1) % photos.length;
          // La siguiente aún no ha cargado: se espera al próximo turno en lugar de fundir hacia un recuadro vacío.
          if (!loaded.current.has(next)) return v;
          setMounted((m) => (m.has((next + 1) % photos.length) ? m : new Set([...m, (next + 1) % photos.length])));
          return { at: next, prev: v.at };
        });
      }, every);
    }, delay);
    return () => {
      clearTimeout(start);
      clearInterval(t);
      io.disconnect();
    };
  }, [photos.length, every, delay]);

  return (
    <div
      ref={root}
      className="absolute inset-0 isolate overflow-hidden"
      onPointerEnter={() => (hover.current = true)}
      onPointerLeave={() => (hover.current = false)}
    >
      {photos.map((src, i) =>
        mounted.has(i) ? (
          <div
            key={src}
            aria-hidden={i !== at}
            className={`absolute inset-0 ${
              i === at ? "z-2 opacity-100 transition-opacity duration-[1800ms] ease-in-out" : i === prev ? "z-1 opacity-100" : "z-0 opacity-0"
            }`}
          >
            <Image
              src={src}
              alt={i === at ? alt : ""}
              fill
              sizes={sizes}
              quality={85}
              onLoad={() => loaded.current.add(i)}
              className={`object-cover will-change-transform ${(i === at || i === prev) && photos.length > 1 ? "motion-safe:animate-[ec-ken-burns_10s_linear_both]" : ""}`}
            />
          </div>
        ) : null,
      )}
      {/* La galería escucha los clics en [data-gallery]: abre la foto que se ve ahora. */}
      <button
        type="button"
        data-gallery={photos[at]}
        aria-label="Abrir la galería de fotos"
        aria-haspopup="dialog"
        className="absolute inset-0 z-3 cursor-zoom-in outline-offset-[-4px]"
      />
    </div>
  );
}
