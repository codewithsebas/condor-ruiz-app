"use client";

import { useEffect, useRef, useState } from "react";
import type { Policy } from "@/lib/config";
import { ChevronDownIcon } from "@/components/brand/icons";

// Tarjeta de preguntas que se despliegan (políticas y preguntas frecuentes). La abierta entra con animación. Con `auto`,
// cada 7 s (lo que tarda su barra) pasa sola a la siguiente. Se pausa con el mouse encima, al navegar con el teclado dentro o fuera de pantalla; si se
// cierran todas, deja de avanzar hasta que se abra otra. Con movimiento reducido no avanza sola.
const STEP_MS = 7000;

export function Accordion({ id, items, auto = false }: { id: string; items: Policy[]; auto?: boolean }) {
  const [openIdx, setOpenIdx] = useState(0);
  const [inView, setInView] = useState(false);
  const [focused, setFocused] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const paused = !inView || focused;

  return (
    <div
      ref={ref}
      // Solo el foco del teclado pausa (con un clic el foco se queda en el botón y la pausa no terminaría nunca).
      onFocus={(e) => setFocused(e.target.matches(":focus-visible"))}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocused(false)}
      className="group/acc flex min-w-0 flex-col divide-y divide-on-light/12 overflow-hidden rounded-md bg-white shadow-[0_24px_44px_-34px_rgb(0_0_0/0.5)] ring-1 ring-on-light/12"
    >
      {items.map((f, i) => {
        const open = openIdx === i;
        return (
          <div key={i} className="relative overflow-hidden">
            <h3>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={`${id}-${i}`}
                onClick={() => setOpenIdx(open ? -1 : i)}
                className="flex min-h-[68px] w-full items-center justify-between gap-4 px-[clamp(18px,2.4cqi,28px)] py-3 text-left text-[1.05rem] font-bold text-on-light transition-colors duration-200 hover:bg-card-muted/35"
              >
                <span>{f.q}</span>
                <span aria-hidden="true" className={`flex-none transition-transform duration-500 ${open ? "rotate-180" : ""}`}>
                  <ChevronDownIcon />
                </span>
              </button>
            </h3>
            {/* Se despliega animando la altura (filas de grid de 0fr a 1fr) y el texto entra deslizándose. */}
            <div
              id={`${id}-${i}`}
              inert={!open}
              className={`grid transition-[grid-template-rows] duration-500 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
            >
              <div className="overflow-hidden">
                <p
                  className={`max-w-[72ch] px-[clamp(18px,2.4cqi,28px)] pb-6 leading-[1.6] whitespace-pre-line text-on-light-muted transition-[opacity,transform] duration-500 motion-reduce:transition-none ${open ? "translate-y-0 opacity-100 delay-150" : "-translate-y-2 opacity-0"}`}
                >
                  {f.a}
                </p>
              </div>
            </div>
            {/* Barra de avance: al terminar abre la siguiente pregunta. */}
            {auto && open && (
              <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[2px] bg-transparent">
                <span
                  key={`p-${openIdx}`}
                  onAnimationEnd={() => setOpenIdx((x) => (x + 1) % items.length)}
                  style={{ animationDuration: `${STEP_MS}ms`, animationPlayState: paused ? "paused" : undefined }}
                  className="absolute inset-0 origin-left bg-highlight group-hover/acc:[animation-play-state:paused] motion-safe:animate-progress"
                />
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
