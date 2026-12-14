"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { useSite } from "@/components/site/site-provider";
import { dirHref, tel } from "@/lib/format";
import { Brand } from "@/components/brand/logo";
import { scrollToSection } from "@/components/landing/centered-anchors";
import { CloseIcon, LoginIcon, LogoMark, MenuIcon, PhoneIcon, PinIcon, SparkleIcon } from "@/components/brand/icons";

const SECTIONS = [
  ["cabanas", "Cabañas"],
  ["servicios", "Servicios"],
  ["experiencias", "Experiencias"],
  ["ubicacion", "Ubicación"],
  ["contacto", "Contacto"],
] as const;

// "closing": la animación de cierre corre antes de desmontar el menú.
type Menu = "closed" | "open" | "closing";

// Entrada en cascada de cada elemento del menú (después de que el círculo empieza a cubrir la pantalla).
const item = (i: number): CSSProperties => ({ animationDelay: `${180 + i * 55}ms` });

// Cuánto hay que desplazarse en un sentido para esconder o mostrar el encabezado (px): así no tiembla con movimientos mínimos.
const HIDE_AFTER = 12;
const SHOW_AFTER = 6;

// Sección que se está viendo (para marcarla en el menú), si la página ya bajó (el encabezado pasa de transparente a claro)
// y si se esconde: al bajar se va hacia arriba y al subir vuelve. Al comienzo de la página siempre está a la vista.
function useScrollState() {
  const [scrolled, setScrolled] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [active, setActive] = useState("");
  useEffect(() => {
    // `turn`: dónde cambió de sentido el desplazamiento. Se limita al alto de la página por el rebote de iOS.
    const position = () => Math.max(0, Math.min(window.scrollY, document.documentElement.scrollHeight - window.innerHeight));
    let last = position();
    let turn = last;
    let down = false;
    const onScroll = () => {
      const y = position();
      setScrolled(y > 40);
      if (y !== last && y > last !== down) {
        down = y > last;
        turn = last;
      }
      last = y;
      if (y < 120) setHidden(false);
      else if (down && y - turn > HIDE_AFTER) setHidden(true);
      else if (!down && turn - y > SHOW_AFTER) setHidden(false);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => setActive((cur) => (e.isIntersecting ? e.target.id : cur === e.target.id ? "" : cur))),
      { rootMargin: "-45% 0px -50% 0px" },
    );
    SECTIONS.forEach(([id]) => {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    });
    return () => {
      window.removeEventListener("scroll", onScroll);
      io.disconnect();
    };
  }, []);
  return { scrolled, hidden, active };
}

export function LandingHeader() {
  const { scrolled, hidden, active } = useScrollState();
  const [menu, setMenu] = useState<Menu>("closed");
  const [origin, setOrigin] = useState<CSSProperties>({});
  const opener = useRef<HTMLButtonElement>(null);
  const shown = menu !== "closed";

  const open = () => {
    // El círculo nace en el centro del botón que abrió el menú.
    const r = opener.current?.getBoundingClientRect();
    if (r) setOrigin({ "--menu-x": `${r.left + r.width / 2}px`, "--menu-y": `${r.top + r.height / 2}px` } as CSSProperties);
    setMenu("open");
  };
  const finish = () => {
    setMenu("closed");
    opener.current?.focus({ preventScroll: true });
  };
  // Con movimiento reducido no hay animación de cierre que esperar.
  const close = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? finish() : setMenu("closing"));
  // Enlace a una sección: se libera el desplazamiento de inmediato (flushSync) y la página baja a la sección mientras
  // el círculo se cierra. Sin esto el navegador seguiría el enlace con la página todavía bloqueada.
  const goTo = (e: MouseEvent<HTMLAnchorElement>, id: string) => {
    e.preventDefault();
    flushSync(close);
    const el = document.getElementById(id);
    if (el) scrollToSection(el);
    history.pushState(null, "", `#${id}`);
  };
  const closeRef = useRef(close);
  const finishRef = useRef(finish);
  useEffect(() => {
    closeRef.current = close;
    finishRef.current = finish;
  });
  // Respaldo: si el navegador no avisa el fin de la animación (pestaña en segundo plano), el menú se desmonta igual
  // y la página vuelve a desplazarse.
  useEffect(() => {
    if (menu !== "closing") return;
    const t = setTimeout(() => finishRef.current(), 700);
    return () => clearTimeout(t);
  }, [menu]);

  // Mientras el menú está abierto, la página de fondo no se desplaza. Se libera apenas empieza a cerrarse (antes de
  // que el navegador siga el enlace a la sección), para que la página llegue a la sección mientras el círculo se cierra.
  const isOpen = menu === "open";
  useLayoutEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    document.addEventListener("keydown", onKey);
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      html.style.overflow = prev;
    };
  }, [isOpen]);

  const { c } = useSite();
  const phone1 = c.phones[0];

  return (
    <>
      {/* Fijo: transparente sobre la foto de la portada y claro al bajar. Se esconde al bajar y vuelve al subir; con el teclado
          dentro (focus-visible) siempre se ve. */}
      <header
        className={`fixed inset-x-0 top-0 z-50 transition-[translate,background-color,box-shadow,color] duration-[450ms,300ms,300ms,300ms] ease-[cubic-bezier(.22,.8,.24,1)] will-change-[translate] has-[:focus-visible]:translate-y-0 motion-reduce:transition-none ${hidden ? "-translate-y-[calc(100%+8px)]" : "translate-y-0"} ${
          scrolled
            ? `bg-card/95 text-on-light backdrop-blur ${hidden ? "" : "shadow-[0_1px_0_rgb(0_0_0/0.08),0_12px_30px_-22px_rgb(0_0_0/0.5)]"}`
            : "text-white"
        }`}
      >
        <div className={`flex items-center gap-5 gutter-1280 transition-[height] duration-300 ${scrolled ? "h-[68px]" : "h-[68px] min-[1100px]:h-[88px]"}`}>
          <a href="#top" aria-label={`${c.name}, inicio`} className="flex min-h-11 min-w-0 items-center gap-3 no-underline">
            <Brand circle={46} />
          </a>
          <nav aria-label="Principal" className="mx-auto hidden gap-1 min-[1100px]:flex">
            {SECTIONS.map(([id, label]) => (
              <a
                key={id}
                href={`#${id}`}
                aria-current={active === id ? "location" : undefined}
                className={`relative inline-flex min-h-11 items-center px-3.5 text-[.94rem] font-semibold no-underline after:absolute after:inset-x-3.5 after:bottom-1.5 after:h-0.5 after:origin-left after:bg-highlight after:transition-transform after:duration-300 hover:after:scale-x-100 ${active === id ? "after:scale-x-100" : "after:scale-x-0"}`}
              >
                {label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2 min-[1100px]:ml-0">
            <Link
              href="/mi-reserva"
              className="hidden min-h-11 items-center px-3 text-[.94rem] font-semibold no-underline hover:underline min-[1100px]:inline-flex"
            >
              Mi reserva
            </Link>
            <a href="#reserva" className="btn btn-highlight hidden min-h-11 rounded-md px-6 text-[.94rem] font-bold min-[560px]:inline-flex">
              Reservar
            </a>
            <a href={tel(phone1)} aria-label={`Llamar al ${phone1}`} className="btn-icon size-11 border border-current/40 min-[860px]:hidden">
              <PhoneIcon />
            </a>
            <button
              ref={opener}
              type="button"
              aria-label="Abrir menú"
              aria-expanded={menu === "open"}
              onClick={open}
              className="btn-icon size-11 border border-current/40 bg-transparent min-[1100px]:border-transparent"
            >
              <MenuIcon />
            </button>
          </div>
        </div>
      </header>

      {shown && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Menú"
          style={origin}
          onAnimationEnd={(e) => e.target === e.currentTarget && menu === "closing" && finish()}
          className={`fixed inset-0 z-100 flex flex-col gap-8 overflow-auto bg-bg px-6 pt-4 pb-8 text-on-dark ${menu === "closing" ? "pointer-events-none motion-safe:animate-menu-close" : "motion-safe:animate-menu-open"}`}
        >
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2.5 motion-safe:animate-menu-item" style={item(0)}>
              <LogoMark size={64} />
              <span className="display text-[1.5rem] tracking-[.03em] whitespace-nowrap">El Cóndor del Ruiz</span>
            </span>
            <button
              type="button"
              aria-label="Cerrar menú"
              onClick={close}
              autoFocus
              className="btn-icon btn-card size-12 border-0 transition-transform duration-300 motion-safe:hover:rotate-90"
            >
              <CloseIcon />
            </button>
          </div>
          <nav aria-label="Menú principal" className="flex flex-col">
            {SECTIONS.map(([id, label], i) => (
              <a
                key={id}
                href={`#${id}`}
                onClick={(e) => goTo(e, id)}
                style={item(i + 1)}
                className={`display flex min-h-16 items-center text-[3.4rem] leading-none no-underline transition-[color,padding] duration-200 hover:pl-2 hover:text-highlight motion-safe:animate-menu-item ${i < SECTIONS.length - 1 ? "border-b-2 border-dotted border-on-dark/30" : ""}`}
              >
                {label}
              </a>
            ))}
          </nav>
          <p className="kicker motion-safe:animate-menu-item" style={item(SECTIONS.length + 1)}>
            <SparkleIcon />
            {c.tagline}
          </p>
          <div className="mt-auto flex flex-col gap-2.5 motion-safe:animate-menu-item" style={item(SECTIONS.length + 2)}>
            <a href="#reserva" onClick={(e) => goTo(e, "reserva")} className="btn btn-card min-h-14">
              Reservar ahora
            </a>
            <div className="grid grid-cols-2 gap-2.5">
              <Link href="/mi-reserva" className="btn min-h-14 border-2 border-on-dark/35 font-bold text-on-dark transition-colors hover:border-on-dark">
                Mi reserva
              </Link>
              <a
                href={dirHref()}
                target="_blank"
                rel="noopener"
                className="btn min-h-14 gap-2 border-2 border-on-dark/35 font-bold text-on-dark transition-colors hover:border-on-dark"
              >
                <PinIcon />
                Cómo llegar
              </a>
            </div>
            {/* Acceso del equipo: el panel pide iniciar sesión. */}
            <Link href="/admin" className="btn min-h-14 gap-2 border-2 border-on-dark/35 font-bold text-on-dark transition-colors hover:border-on-dark">
              <LoginIcon size={18} />
              Acceso al panel
            </Link>
          </div>
        </div>
      )}
    </>
  );
}
