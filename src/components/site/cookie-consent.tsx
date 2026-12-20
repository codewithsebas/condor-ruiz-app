"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Marca } from "@/components/brand/marca";
import { PinIcon } from "@/components/brand/icons";
import { useSite } from "@/components/site/site-provider";
import { CONSENT_OPEN_EVENT, reopenConsent, saveConsent, useConsent, type ConsentChoice } from "@/lib/client/consent";

// Páginas del equipo y herramientas internas: no llevan el aviso (no son del sitio público).
const INTERNAL = /^\/(admin|login|correo|correos|vista-previa)(\/|$)/;

const GROUPS = [
  {
    id: "necessary",
    title: "Necesarias",
    text: "Mantienen tu reserva mientras la haces, protegen el formulario contra robots (hCaptcha), permiten pagar con tarjeta (Wompi) y recuerdan esta elección. Sin ellas el sitio no funciona.",
  },
  {
    id: "preferences",
    title: "Preferencias",
    text: "Recuerdan en este dispositivo las reservas que haces o consultas, para que «Mi reserva» complete el código y el correo sin volver a escribirlos.",
  },
  {
    id: "thirdParty",
    title: "Servicios de terceros",
    text: "Muestran el mapa de Google Maps con la ubicación de las cabañas. Google puede usar sus propias cookies.",
  },
] as const;

const ALL: ConsentChoice = { preferences: true, thirdParty: true };

// Aviso de cookies del sitio público. Se muestra antes de usar la página: es una ventana modal que deja el resto del
// sitio inerte hasta elegir. «Aceptar todas», «Solo las necesarias» o elegir por grupo. Se vuelve a abrir desde el pie
// de página («Preferencias de cookies»).
export function CookieConsent() {
  const pathname = usePathname();
  const consent = useConsent();
  const { c } = useSite();
  const ref = useRef<HTMLDialogElement>(null);
  const [reopened, setReopened] = useState(false);
  const [custom, setCustom] = useState(false);
  const [choice, setChoice] = useState(ALL);

  const internal = INTERNAL.test(pathname ?? "");
  // undefined: aún en el servidor o hidratando (no se sabe si ya eligió).
  const open = !internal && consent !== undefined && (consent === null || reopened);

  useEffect(() => {
    const onOpen = () => {
      setChoice({ preferences: consent?.preferences ?? true, thirdParty: consent?.thirdParty ?? true });
      setCustom(true);
      setReopened(true);
    };
    window.addEventListener(CONSENT_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, onOpen);
  }, [consent]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const decide = (x: ConsentChoice) => {
    saveConsent(x);
    setReopened(false);
    setCustom(false);
  };

  if (internal) return null;

  return (
    <dialog
      ref={ref}
      aria-labelledby="ck-title"
      aria-describedby="ck-text"
      // Sin Esc la primera vez: la elección es necesaria para seguir. Al reabrirla, Esc la cierra sin cambios.
      onCancel={(e) => {
        if (!consent) e.preventDefault();
        else setReopened(false);
      }}
      className="m-auto w-[min(560px,calc(100vw-24px))] max-w-none overflow-hidden rounded-[22px] bg-card p-0 text-on-light shadow-[0_24px_60px_-20px_rgb(0_0_0/0.45)] backdrop:bg-night/70 backdrop:backdrop-blur-[2px] motion-safe:open:animate-[ec-fade-in_.3s_ease-out]"
    >
      <div className="flex max-h-[calc(100dvh-24px)] flex-col overflow-y-auto">
        <div className="flex items-center gap-3 border-b border-on-light/12 px-6 pt-5 pb-4">
          <Marca parte="condor" width={58} className="flex-none bg-accent" />
          <div className="min-w-0">
            <h2 id="ck-title" className="text-[1.15rem] leading-tight font-extrabold">
              Antes de empezar: cookies y privacidad
            </h2>
            <p className="text-[.84rem] text-on-light-muted">{c.name} · Murillo, Tolima</p>
          </div>
        </div>
        <div className="flex flex-col gap-3 px-6 py-5 text-[.93rem] leading-relaxed">
          <p id="ck-text">
            Usamos cookies y el almacenamiento de tu navegador para que puedas reservar tu cabaña, recordar tus reservas si así lo quieres y mostrarte cómo
            llegar. No usamos publicidad ni rastreadores. Tú decides qué aceptas, y puedes cambiarlo cuando quieras desde el pie de página.
          </p>
          {custom && (
            <ul className="flex flex-col gap-2">
              {GROUPS.map((g) => {
                const fixed = g.id === "necessary";
                const on = fixed || choice[g.id];
                return (
                  <li key={g.id} className="rounded-[14px] bg-card-muted/60 p-3.5">
                    <label className={`flex items-start justify-between gap-4 ${fixed ? "" : "cursor-pointer"}`}>
                      <span className="min-w-0">
                        <span className="block font-extrabold">{g.title}</span>
                        <span className="block text-[.86rem] text-on-light-muted">{g.text}</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={fixed}
                        onChange={(e) => !fixed && setChoice((x) => ({ ...x, [g.id]: e.target.checked }))}
                        className="mt-1 size-5 flex-none accent-(--color-cta)"
                        aria-label={fixed ? `${g.title} (siempre activas)` : g.title}
                      />
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-[.84rem] text-on-light-muted">
            Tratamos tus datos según la Ley 1581 de 2012. Lee la{" "}
            <Link href="/privacidad" className="font-bold text-accent underline underline-offset-2" onClick={() => setReopened(false)}>
              política de privacidad
            </Link>
            .
          </p>
        </div>
        <div className="flex flex-col-reverse gap-2 border-t border-on-light/12 bg-card-muted/40 px-6 py-4 sm:flex-row sm:items-center sm:justify-end">
          {custom ? (
            <button type="button" onClick={() => decide(choice)} className="btn btn-card min-h-11 px-5 text-[.92rem] ring-1 ring-on-light/15 ring-inset">
              Guardar mi elección
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setCustom(true)}
                className="btn btn-card min-h-11 px-5 text-[.92rem] ring-1 ring-on-light/15 ring-inset sm:mr-auto"
              >
                Elegir
              </button>
              <button
                type="button"
                onClick={() => decide({ preferences: false, thirdParty: false })}
                className="btn btn-card min-h-11 px-5 text-[.92rem] ring-1 ring-on-light/15 ring-inset"
              >
                Solo las necesarias
              </button>
            </>
          )}
          <button type="button" autoFocus onClick={() => decide(ALL)} className="btn btn-cta min-h-11 px-5 text-[.92rem]">
            Aceptar todas
          </button>
        </div>
      </div>
    </dialog>
  );
}

// Mapa de Google Maps solo con el permiso de «servicios de terceros». Sin él, un recuadro con el botón para mostrarlo,
// que guarda ese permiso.
export function ConsentMap({ src, title, className = "" }: { src: string; title: string; className?: string }) {
  const consent = useConsent();
  if (consent?.thirdParty)
    return <iframe title={title} src={src} loading="lazy" referrerPolicy="no-referrer-when-downgrade" className={`border-0 ${className}`} />;
  return (
    <div className={`grid place-items-center bg-card-muted p-6 text-center text-on-light ${className}`}>
      <div className="flex max-w-[380px] flex-col items-center gap-3">
        <PinIcon size={28} />
        <p className="text-[.92rem]">El mapa lo muestra Google Maps, que puede usar sus propias cookies.</p>
        {consent !== undefined && (
          <button
            type="button"
            onClick={() => saveConsent({ preferences: consent?.preferences ?? false, thirdParty: true })}
            className="btn btn-card min-h-11 px-5 text-[.92rem] ring-1 ring-on-light/15 ring-inset"
          >
            Mostrar el mapa
          </button>
        )}
      </div>
    </div>
  );
}

// Enlace del pie de página para volver a elegir.
export function CookieSettingsLink({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <button type="button" onClick={reopenConsent} className={`text-left ${className}`}>
      {children}
    </button>
  );
}
