"use client";

// Carrusel de la portada: desplazamiento nativo con ajuste (deslizar en el celular, rueda o teclado en el computador) y,
// encima, flechas y una barra de avance. Sin JavaScript se sigue pudiendo desplazar. Cada hijo directo es una diapositiva.
// `autoplay` (ms): avanza solo una diapositiva cada tanto y, al llegar al final, vuelve al principio. Se detiene mientras
// el visitante lo usa (mouse encima, dedo o foco adentro), cuando no está en pantalla o la pestaña está oculta, y nunca
// corre con «reducir movimiento». Un botón lo pausa y lo reanuda.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeftIcon, ChevronRightIcon, PauseIcon, PlayIcon } from "@/components/brand/icons";

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Carousel({ label, children, className = "", autoplay }: { label: string; children: ReactNode; className?: string; autoplay?: number }) {
  const track = useRef<HTMLUListElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false); // el visitante lo pausó con el botón
  const busy = useRef(false); // mouse encima, dedo o foco adentro
  const seen = useRef(false); // está en pantalla
  // Parte visible y posición, de 0 a 1; `fits`: todo cabe y no hacen falta los controles.
  const [view, setView] = useState({ size: 1, at: 0, fits: true });

  const measure = useCallback(() => {
    const el = track.current;
    if (!el) return;
    const room = el.scrollWidth - el.clientWidth;
    const next = { size: el.clientWidth / el.scrollWidth, at: room > 0 ? Math.min(1, Math.max(0, el.scrollLeft / room)) : 0, fits: room <= 4 };
    setView((v) => (Math.abs(v.at - next.at) < 0.002 && Math.abs(v.size - next.size) < 0.002 && v.fits === next.fits ? v : next));
  }, []);

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      el.removeEventListener("scroll", onScroll);
    };
  }, [measure, children]);

  const stepOf = (el: HTMLElement) => {
    const slide = el.firstElementChild as HTMLElement | null;
    return slide ? slide.offsetWidth + (parseFloat(getComputedStyle(el).columnGap) || 0) : 0;
  };

  // Avanza las diapositivas que se ven completas (al menos una).
  const go = (dir: 1 | -1) => {
    const el = track.current;
    const step = el ? stepOf(el) : 0;
    if (!el || !step) return;
    el.scrollBy({ left: dir * step * Math.max(1, Math.floor((el.clientWidth + 1) / step)), behavior: calm() ? "instant" : "smooth" });
  };

  // Una diapositiva hacia adelante; al final, de vuelta al principio.
  const advance = useCallback(() => {
    const el = track.current;
    const step = el ? stepOf(el) : 0;
    if (!el || !step) return;
    if (el.scrollLeft >= el.scrollWidth - el.clientWidth - 4) return el.scrollTo({ left: 0, behavior: "smooth" });
    el.scrollBy({ left: step, behavior: "smooth" });
  }, []);

  useEffect(() => {
    const el = root.current;
    if (!autoplay || !el || calm()) return;
    const io = new IntersectionObserver(([e]) => (seen.current = e.isIntersecting), { threshold: 0.4 });
    io.observe(el);
    const t = setInterval(() => {
      if (!paused && !busy.current && seen.current && !document.hidden && !view.fits) advance();
    }, autoplay);
    return () => {
      clearInterval(t);
      io.disconnect();
    };
  }, [autoplay, paused, advance, view.fits]);

  const arrow = "btn btn-card btn-icon size-11 ring-1 ring-on-light/12 ring-inset disabled:opacity-35";
  return (
    <div
      ref={root}
      role="group"
      aria-roledescription="carrusel"
      aria-label={label}
      className={className}
      onPointerEnter={() => (busy.current = true)}
      onPointerLeave={() => (busy.current = false)}
      onTouchStart={() => (busy.current = true)}
      onTouchEnd={() => (busy.current = false)}
      onFocus={() => (busy.current = true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) busy.current = false;
      }}
    >
      <ul
        ref={track}
        tabIndex={view.fits ? undefined : 0}
        aria-label={label}
        className="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto overscroll-x-contain px-4 pb-2 md:scroll-px-0 md:px-0"
      >
        {children}
      </ul>
      <div className={`mt-6 flex items-center gap-4 ${view.fits ? "hidden" : ""}`}>
        <span aria-hidden="true" className="relative h-1 flex-1 overflow-hidden rounded-full bg-on-light/10">
          <span
            className="absolute inset-y-0 left-0 w-full origin-left rounded-full bg-cta transition-transform duration-300 ease-out"
            style={{ transform: `translateX(${view.at * (1 - view.size) * 100}%) scaleX(${view.size})` }}
          />
        </span>
        <span className="flex gap-2">
          {autoplay && (
            <button
              type="button"
              aria-label={paused ? "Reanudar el avance automático" : "Pausar el avance automático"}
              aria-pressed={paused}
              onClick={() => setPaused((p) => !p)}
              className={`${arrow} motion-reduce:hidden`}
            >
              {paused ? <PlayIcon size={16} /> : <PauseIcon size={16} />}
            </button>
          )}
          <button type="button" aria-label="Ver anteriores" disabled={view.at <= 0.002} onClick={() => go(-1)} className={arrow}>
            <ChevronLeftIcon size={18} />
          </button>
          <button type="button" aria-label="Ver siguientes" disabled={view.at >= 0.998} onClick={() => go(1)} className={arrow}>
            <ChevronRightIcon size={18} />
          </button>
        </span>
      </div>
    </div>
  );
}
