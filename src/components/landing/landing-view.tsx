import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { personRatesText } from "@/lib/booking";
import { BookingProvider, BookingWidget, CabinReserveButton } from "@/components/landing/booking";
import { CenteredAnchors } from "@/components/landing/centered-anchors";
import { CopyButton } from "@/components/landing/copy-button";
import { HeroParallax, RotatingWords } from "@/components/landing/hero-motion";
import { LandingHeader } from "@/components/landing/landing-header";
import { Accordion } from "@/components/landing/accordion";
import { SoaringCondor } from "@/components/landing/soaring-condor";
import { PhotoLightbox } from "@/components/landing/photo-lightbox";
import { Carousel } from "@/components/landing/carousel";
import { RotatingPhoto } from "@/components/landing/rotating-photo";
import { PhotoSlot } from "@/components/site/photo-slot";
import { CabinRating } from "@/components/reviews/cabin-reviews";
import { SiteFooterView } from "@/components/site/footer-view";
import { ConsentMap } from "@/components/site/cookie-consent";
import { ArrowRightIcon, LoginIcon, LogoutIcon, PhoneIcon, PinIcon, UsersIcon, WhatsAppFabIcon, WhatsAppIcon } from "@/components/brand/icons";
import { config, type Cabin } from "@/lib/config";
import { lines, type SiteConfig, type SiteService, type SiteTexts } from "@/lib/site";
import { EXPERIENCES } from "@/lib/content";
import { faqOf } from "@/lib/faq";
import { serviceIconPath } from "@/lib/service-icons";
import { cop, dirHref, tel, wa } from "@/lib/format";

// La página de inicio, sin leer datos: la pinta app/page.tsx con lo publicado y app/vista-previa con el borrador del panel.
// Cada zona editable lleva data-zone (lib/site-preview.ts): la vista previa la usa para ir a ella y para abrir su editor.

// Todas las fotos del sitio para la galería, en el orden en que aparecen en la portada (sin repetir ni marcadores vacíos).
function galleryOf(photos: Record<string, string>, cabins: Cabin[]): string[] {
  const all = [
    ...["hero-main", "hero-thumb-1", "hero-thumb-2", "hero-thumb-3", "hero-thumb-4"].map((id) => photos[id]),
    ...cabins.flatMap((c) => c.photos),
    ...EXPERIENCES.map((e) => photos[`exp-${e.id}`]),
    photos.contact,
  ];
  return [...new Set(all.filter(Boolean))];
}

// Waze (trazo simple, mismo estilo de los demás íconos).
function WazeIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M7 17.2c-1.8-.2-3.4-.9-4.4-2.2 1.4-.7 2-1.9 2-3.5a7.5 7.5 0 0 1 15 0c0 3.4-3 5.5-6 6h-3.4" />
      <circle cx="8.6" cy="19" r="1.6" />
      <circle cx="15.6" cy="19" r="1.6" />
      <path d="M9.5 10h.01M14.5 10h.01M10 13c1 .8 3 .8 4 0" />
    </svg>
  );
}

// Los íconos de los servicios (Contenido del sitio → Servicios), en trazo fino.
// `animated`: el trazo se dibuja al entrar en pantalla y otra vez al pasar el mouse (globals.css, .service-icon).
function ServiceIcon({ icon, size = 26, animated = false }: { icon: string; size?: number; animated?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`flex-none ${animated ? "service-icon" : ""}`}
    >
      <path d={serviceIconPath(icon)} pathLength={animated ? 1 : undefined} />
    </svg>
  );
}

// Encabezado centrado de cada sección: rótulo, título con serifa, una línea dorada y, si hace falta, una frase.
function Heading({ id, label, title, children }: { id: string; label: string; title: string; children?: ReactNode }) {
  return (
    <header className="reveal-on-scroll mx-auto mb-[clamp(28px,4vw,48px)] flex max-w-[680px] flex-col items-center gap-3 text-center">
      <p className="overline-label">{label}</p>
      <h2 id={id} className="section-title">
        {title}
      </h2>
      <span aria-hidden="true" className="h-0.5 w-14 bg-highlight" />
      {children && <p className="mt-1 text-[1.02rem] leading-relaxed text-pretty text-on-light-muted">{children}</p>}
    </header>
  );
}

// Los servicios que resume la portada, por orden de interés; si el equipo los oculta, se completa con los demás.
const HERO_ICONS = ["montana", "desayuno", "fogata", "mascota"];
function heroServices(services: SiteService[]) {
  const included = services.filter((s) => !s.note);
  const first = HERO_ICONS.flatMap((icon) => included.filter((s) => s.icon === icon).slice(0, 1));
  return [...first, ...included.filter((s) => !first.includes(s))].slice(0, 4);
}

const SPACE = "scroll-mt-20 py-[clamp(56px,7vw,104px)]";

export function LandingView({
  cabins,
  site,
  photos,
  texts,
  services: allServices,
}: {
  cabins: Cabin[];
  site: SiteConfig;
  photos: Record<string, string>;
  texts: SiteTexts;
  services: SiteService[];
}) {
  const services = allServices.filter((s) => s.visible);
  // La frase resaltada del título y las que la reemplazan una tras otra (Contenido del sitio → Portada).
  const phrases = [texts.hero.highlight, ...lines(texts.hero.words)].filter(Boolean);
  const experience = (id: string) => ({ ...EXPERIENCES.find((e) => e.id === id)!, src: photos[`exp-${id}`] });
  // Galería: las fotos pequeñas de la portada y las demás de cada cabaña (su foto principal ya está en la tarjeta).
  const glimpse = [...new Set([...[1, 2, 3, 4].map((n) => photos[`hero-thumb-${n}`]), ...cabins.flatMap((c) => c.photos.slice(1))].filter(Boolean))].slice(
    0,
    14,
  );
  // Experiencias: cada una muestra su foto y, una tras otra, las de la galería que le tocan (repartidas para que dos
  // recuadros no muestren la misma foto a la vez).
  const EXP_IDS = ["fogata", "malla", "vista", "aves", "sendero"];
  const expPhotos = new Set(EXP_IDS.map((id) => photos[`exp-${id}`]).filter(Boolean));
  const pool = galleryOf(photos, cabins).filter((src) => !expPhotos.has(src));
  const rotation = (i: number, own?: string) => [...new Set([own, ...pool.filter((_, k) => k % EXP_IDS.length === i)].filter((x): x is string => !!x))];

  return (
    <div id="top" className="@container relative overflow-x-clip bg-card text-on-light">
      <LandingHeader />
      <CenteredAnchors />

      <main>
        <BookingProvider cabins={cabins}>
          {/* Portada: la foto a todo el ancho, el título a la izquierda y la barra de reserva montada en el borde. */}
          <HeroParallax
            data-zone="hero"
            aria-label="Presentación"
            className="relative isolate flex min-h-[clamp(600px,calc(100svh-76px),900px)] items-center overflow-hidden bg-cta text-white"
          >
            <div className="absolute inset-0 -z-20 transition-[translate] duration-1000 ease-out" style={{ translate: "calc(var(--hx, 0) * 8px) 0" }}>
              <div className="absolute -inset-x-3 inset-y-0 [&_img]:object-[50%_12%]">
                <PhotoSlot id="hero-main" src={photos["hero-main"]} sizes="(min-aspect-ratio: 1/1) 100vw, 160vw" preload />
              </div>
            </div>
            {/* Velos: oscurecen el menú, el lado del texto y el borde de la barra; la montaña queda limpia. */}
            <div
              aria-hidden="true"
              className="absolute inset-0 -z-10 bg-[linear-gradient(to_bottom,rgb(20_14_8/0.62),transparent_26%,transparent_62%,rgb(20_14_8/0.5)),linear-gradient(to_right,rgb(20_14_8/0.74),rgb(20_14_8/0.42)_45%,rgb(20_14_8/0.06)_78%)]"
            />
            <SoaringCondor
              id="condor-portada"
              arrive
              fill="fill-white"
              className="absolute top-[20%] right-[12%] -z-10 w-[clamp(80px,11cqi,160px)]"
              opacity={0.6}
              depth={0.6}
            />
            <div className="w-full gutter-1180 pt-[104px] pb-[136px]">
              {texts.hero.badge && <p className="text-[.82rem] font-bold tracking-[.2em] uppercase motion-safe:animate-rise">{texts.hero.badge}</p>}
              <h1 className="mt-4 max-w-[13ch] font-title text-[clamp(2.9rem,7.4cqi,6rem)] leading-[1.02]">
                <span className="block [animation-delay:100ms] motion-safe:animate-rise">{texts.hero.title}</span>
                {texts.hero.highlight && (
                  <span className="block whitespace-nowrap text-highlight [text-shadow:0_2px_24px_rgb(20_14_8/0.55)]">
                    {/* Los lectores de pantalla leen siempre la frase del panel; las que se alternan son decorativas. */}
                    <span className="sr-only">{texts.hero.highlight}</span>
                    <span aria-hidden="true">
                      <RotatingWords phrases={phrases} delay={420} />
                    </span>
                  </span>
                )}
              </h1>
              <p className="mt-5 max-w-[46ch] text-[clamp(1rem,1.5cqi,1.15rem)] leading-relaxed text-pretty [animation-delay:300ms] motion-safe:animate-rise">
                {texts.hero.description}
              </p>
              <ul
                aria-label="Incluido en tu estadía"
                className="mt-9 hidden flex-wrap gap-x-10 gap-y-5 [animation-delay:450ms] motion-safe:animate-rise sm:flex"
              >
                {heroServices(services).map((s) => (
                  <li key={s.id} className="flex max-w-[15ch] flex-col gap-2.5 text-[.9rem] leading-snug font-semibold">
                    <span className="text-highlight">
                      <ServiceIcon icon={s.icon} size={30} />
                    </span>
                    {s.title}
                  </li>
                ))}
              </ul>
            </div>
          </HeroParallax>

          <BookingWidget />

          {/* Cabañas */}
          <section id="cabanas" data-zone="cabanas" aria-labelledby="cabanas-title" className={`${SPACE} gutter-1180`}>
            <Heading id="cabanas-title" label="Elige la tuya" title="Nuestras cabañas tipo chalet">
              Compara y elige la que mejor se ajusta a tu grupo: el precio se calcula al instante con tus fechas.
            </Heading>
            <ul className={`grid gap-6 ${cabins.length > 2 ? "md:grid-cols-2 lg:grid-cols-3" : "md:grid-cols-2"}`}>
              {cabins.map((c, i) => (
                <li
                  key={c.id}
                  className={`reveal-on-scroll reveal-tall group flex min-w-0 flex-col overflow-hidden rounded-md bg-white text-on-light shadow-[0_1px_2px_rgb(0_0_0/0.06),0_24px_44px_-34px_rgb(0_0_0/0.5)] ring-1 ring-on-light/8 ${i % 2 ? "[--reveal-after:64px]" : ""}`}
                >
                  <div className="relative aspect-4/3 overflow-hidden bg-card-muted">
                    <div className="absolute inset-0 transition-transform duration-[1.4s] ease-out group-hover:scale-[1.04]">
                      <PhotoSlot
                        src={c.photos[0]}
                        alt={c.full}
                        placeholder={`Foto real: ${c.full.toLowerCase()}`}
                        sizes={
                          cabins.length > 2
                            ? "(min-width: 1024px) 380px, (min-width: 768px) 50vw, 100vw"
                            : "(min-width: 1180px) 580px, (min-width: 768px) 50vw, 100vw"
                        }
                        zoom
                      />
                    </div>
                    <span className="pointer-events-none absolute top-4 left-4 rounded-sm bg-cta px-3.5 py-2 text-[.95rem] font-bold text-cta-text tabular-nums">
                      {cop(c.couple)} <span className="text-[.82rem] font-medium">/ noche</span>
                    </span>
                    <span className="pointer-events-none absolute top-4 right-4 flex items-center gap-1.5 rounded-sm bg-black/55 px-3 py-2 text-[.88rem] font-bold text-white backdrop-blur-sm">
                      <UsersIcon size={16} />
                      <span className="sr-only">Máximo </span>
                      {c.max}
                      <span className="sr-only"> personas</span>
                    </span>
                    {c.badge && (
                      <span className="pointer-events-none absolute bottom-4 left-4 rounded-sm bg-highlight px-3 py-1.5 text-[.82rem] font-bold text-on-light">
                        {c.badge}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col gap-4 p-[clamp(20px,2.4cqi,28px)]">
                    <div>
                      <h3 className="font-title text-[clamp(1.5rem,2.4cqi,1.9rem)] leading-tight">{c.full}</h3>
                      <CabinRating cabinId={c.id} name={c.full} />
                      {c.description && <p className="mt-2 text-[.98rem] leading-relaxed text-pretty text-on-light-muted">{c.description}</p>}
                    </div>
                    {c.features.length > 0 && (
                      <ul aria-label={`Características de ${c.full}`} className="flex flex-wrap gap-1.5">
                        {c.features.map((f) => (
                          <li key={f} className="rounded-sm bg-card-muted px-2.5 py-1 text-[.84rem] font-medium">
                            {f}
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-4 border-t border-on-light/10 pt-4">
                      <p className="max-w-[34ch] text-[.9rem] leading-snug text-on-light-muted">
                        {c.tiers
                          ? `Precio por noche: ${personRatesText(c.tiers)}.`
                          : `Precio en pareja. Persona adicional: ${cop(c.extra)} por noche, hasta ${c.max}.`}
                      </p>
                      <CabinReserveButton cabin={c.id} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </BookingProvider>

        {/* Servicios: íconos en círculos, sin tarjetas. Los de valor adicional llevan su etiqueta. */}
        <section id="servicios" data-zone="servicios" aria-labelledby="servicios-title" className={`${SPACE} bg-card-muted/55`}>
          <div className="gutter-1180">
            <Heading id="servicios-title" label="Incluido en tu estadía" title="Todo listo para cuando llegues">
              Lo que encuentras en El Cóndor. Lo marcado como adicional se cotiza aparte.
            </Heading>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-9 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {services.map((s, i) => (
                <li
                  key={s.id}
                  className="group reveal-on-scroll reveal-pop flex flex-col items-center gap-3 text-center"
                  style={{ "--reveal-after": `${(i % 6) * 22}px` } as CSSProperties}
                >
                  <span className="service-badge grid size-[72px] place-items-center rounded-full border border-highlight bg-card text-[color-mix(in_srgb,var(--color-accent)_62%,var(--color-on-light))] transition-[transform,background-color,box-shadow] duration-300 ease-out group-hover:-translate-y-1 group-hover:bg-highlight/25 group-hover:shadow-[0_14px_24px_-16px_rgb(0_0_0/0.45)]">
                    <ServiceIcon icon={s.icon} size={30} animated />
                  </span>
                  <h3 className="max-w-[18ch] text-[.96rem] leading-snug font-semibold text-balance">{s.title}</h3>
                  {s.description && <p className="max-w-[24ch] text-[.88rem] leading-snug text-on-light-muted">{s.description}</p>}
                  {s.note && <span className="rounded-sm bg-highlight px-2.5 py-0.5 text-[.78rem] font-bold text-on-light">{s.note}</span>}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Experiencias: dos fotos grandes de lado a lado y tres más abajo. */}
        <section id="experiencias" data-zone="experiencias" aria-labelledby="experiencias-title" className={SPACE}>
          <div className="gutter-1180">
            <Heading id="experiencias-title" label="Lo que te espera" title="Alta montaña frente al nevado">
              Naturaleza alrededor de tu cabaña: el nevado, la cascada, las aves y el fuego de la noche.
            </Heading>
          </div>
          <ul className="grid gap-1.5 md:grid-cols-6">
            {EXP_IDS.map(experience).map((e, i) => (
              <li
                key={e.id}
                className={`group reveal-on-scroll reveal-zoom relative isolate overflow-hidden bg-cta text-white ${i < 2 ? "md:col-span-3" : "md:col-span-2"}`}
                style={{ "--reveal-after": `${(i < 2 ? i : i - 2) * 40}px` } as CSSProperties}
              >
                <div className={`relative ${i < 2 ? "aspect-[4/3] md:aspect-[16/10]" : "aspect-[4/3]"}`}>
                  <div className="absolute inset-0 transition-transform duration-[1.4s] ease-out group-hover:scale-[1.04]">
                    {e.src ? (
                      <RotatingPhoto
                        photos={rotation(i, e.src)}
                        alt={e.label}
                        sizes={i < 2 ? "(min-width: 768px) 50vw, 100vw" : "(min-width: 768px) 34vw, 100vw"}
                        every={6500}
                        delay={i * 1300}
                      />
                    ) : (
                      <PhotoSlot id={`exp-${e.id}`} sizes="50vw" />
                    )}
                  </div>
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-linear-to-t from-[rgb(20_14_8/0.82)] via-[rgb(20_14_8/0.2)] to-transparent"
                  />
                  <div
                    className={`pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-1.5 ${i < 2 ? "p-[clamp(22px,3.4cqi,44px)]" : "p-[clamp(20px,2.2cqi,30px)]"}`}
                  >
                    <h3 className={`font-title leading-tight ${i < 2 ? "text-[clamp(1.6rem,3cqi,2.5rem)]" : "text-[clamp(1.35rem,1.9cqi,1.6rem)]"}`}>
                      {e.label}
                    </h3>
                    <p className="max-w-[40ch] text-[.98rem] leading-snug text-white/88">{e.text}</p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>

        {/* Galería */}
        {glimpse.length > 2 && (
          <section aria-labelledby="galeria-title" className="pb-[clamp(56px,7vw,104px)]">
            <div className="gutter-1180">
              <Heading id="galeria-title" label="Galería" title="Un vistazo a El Cóndor" />
            </div>
            <Carousel label="Fotos de las cabañas" autoplay={3800} className="reveal-on-scroll gutter-1180">
              {glimpse.map((src, i) => (
                <li
                  key={src}
                  className="group relative aspect-[4/5] w-[min(70vw,280px)] flex-none snap-start overflow-hidden rounded-sm bg-card-muted md:w-[calc((100%-36px)/4)]"
                >
                  <div className="absolute inset-0 transition-transform duration-[1.4s] ease-out group-hover:scale-[1.05]">
                    <PhotoSlot src={src} alt={`Foto ${i + 1} de las cabañas`} sizes="(min-width: 768px) 25vw, 70vw" zoom />
                  </div>
                </li>
              ))}
            </Carousel>
          </section>
        )}

        {/* Ocasiones especiales: la decoración se pide al reservar (valor adicional). */}
        <section aria-labelledby="ocasion-title" className="gutter-1280">
          <div className="reveal-on-scroll reveal-tall reveal-zoom relative isolate overflow-hidden rounded-md bg-cta text-cta-text">
            <div aria-hidden="true" className="absolute inset-y-0 right-0 -z-10 w-full md:w-3/5 [&_img]:object-[50%_30%]">
              {photos["hero-main"] && <PhotoSlot src={photos["hero-main"]} alt="" sizes="(min-width: 768px) 60vw, 100vw" />}
              <span className="absolute inset-0 bg-linear-to-r from-cta via-cta/80 to-cta/25 max-md:bg-cta/80" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-10 gap-y-6 px-[clamp(22px,4.5cqi,60px)] py-[clamp(32px,4.5cqi,56px)]">
              <div className="max-w-[46ch]">
                <h2 id="ocasion-title" className="font-title text-[clamp(1.7rem,3cqi,2.4rem)] leading-tight">
                  ¿Vienes a celebrar algo?
                </h2>
                <p className="mt-2 leading-relaxed">
                  Decoramos tu cabaña para aniversarios, cumpleaños o pedidas de mano. Es un servicio de valor adicional que eliges al reservar.
                </p>
              </div>
              <Link href="/reservar?deco=1" className="btn btn-card min-h-[54px] rounded-sm px-7 font-bold">
                Reservar con decoración
                <ArrowRightIcon />
              </Link>
            </div>
          </div>
        </section>

        {/* Antes de venir: horarios y políticas */}
        <section
          id="antes-de-venir"
          aria-labelledby="pol-title"
          className={`${SPACE} grid items-start gap-x-16 gap-y-10 gutter-1180 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]`}
        >
          <div data-zone="horarios" className="flex flex-col gap-6 lg:sticky lg:top-28">
            <header className="flex flex-col items-start gap-3">
              <p className="overline-label">Antes de venir</p>
              <h2 id="pol-title" className="section-title">
                Horarios y políticas
              </h2>
              <span aria-hidden="true" className="h-0.5 w-14 bg-highlight" />
              <p className="mt-1 max-w-[44ch] leading-relaxed text-on-light-muted">Lo que conviene saber para que tu llegada sea tranquila.</p>
            </header>
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
              {[
                ["Check-in", site.checkIn, <LoginIcon key="i" size={22} />],
                ["Check-out", site.checkOut, <LogoutIcon key="o" size={22} />],
              ].map(([label, value, icon]) => (
                <div key={label as string} className="reveal-on-scroll flex items-center gap-4 rounded-sm bg-card-muted/70 px-5 py-4">
                  <span aria-hidden="true" className="text-[color-mix(in_srgb,var(--color-accent)_62%,var(--color-on-light))]">
                    {icon}
                  </span>
                  <div>
                    <dt className="text-[.86rem] font-semibold text-on-light-muted">{label}</dt>
                    <dd className="text-[1.08rem] font-bold">{value}</dd>
                  </div>
                </div>
              ))}
            </dl>
          </div>
          <div data-zone="politicas">
            <Accordion id="pol" items={site.policies} auto />
          </div>
        </section>

        {/* Preguntas frecuentes */}
        <section
          id="preguntas"
          aria-labelledby="faq-title"
          className="grid scroll-mt-20 items-start gap-x-16 gap-y-8 gutter-1180 pb-[clamp(56px,7vw,104px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]"
        >
          <header className="flex flex-col items-start gap-3 lg:sticky lg:top-28">
            <p className="overline-label">Resolvemos tus dudas</p>
            <h2 id="faq-title" className="section-title">
              Preguntas frecuentes
            </h2>
            <span aria-hidden="true" className="h-0.5 w-14 bg-highlight" />
            <p className="mt-1 leading-relaxed text-on-light-muted">Lo que más nos preguntan antes de venir.</p>
            <a
              href={wa(site.whatsapp, "Hola, tengo una pregunta sobre las cabañas.")}
              target="_blank"
              rel="noopener"
              className="group inline-flex min-h-11 items-center gap-2.5 font-bold underline decoration-highlight decoration-2 underline-offset-6"
            >
              ¿Otra duda? Escríbenos
              <ArrowRightIcon className="transition-transform duration-200 group-hover:translate-x-1" />
            </a>
          </header>
          <Accordion id="faq" items={faqOf({ site, texts, services, cabins })} />
        </section>

        {/* Contacto y ubicación en una sola tarjeta (como la de celebraciones): datos, foto y mapa. */}
        <div className="gutter-1280 pb-[clamp(56px,7vw,104px)]">
          <div className="reveal-on-scroll reveal-tall grid overflow-hidden rounded-md bg-card-muted/55 ring-1 ring-on-light/8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,.85fr)_minmax(0,1.3fr)]">
            <section
              id="contacto"
              data-zone="contacto"
              aria-labelledby="contact-title"
              className="scroll-mt-24 px-[clamp(22px,4cqi,52px)] py-[clamp(36px,4.4cqi,60px)] lg:pr-8"
            >
              <p className="overline-label">Atención familiar</p>
              <h2 id="contact-title" className="section-title mt-3">
                Hablemos de tu viaje
              </h2>
              <p className="mt-3 max-w-[44ch] leading-relaxed text-on-light-muted">Resolvemos contigo fechas, cabañas, mascotas o una ocasión especial.</p>
              <ul className="mt-6 flex flex-col">
                {site.phones.map((p) => (
                  <li key={p}>
                    <a
                      href={tel(p)}
                      className="flex min-h-12 items-center gap-3.5 text-[1.05rem] font-semibold tabular-nums underline-offset-4 hover:underline"
                    >
                      <PhoneIcon size={18} />
                      {p}
                    </a>
                  </li>
                ))}
              </ul>
              <a
                href={wa(site.whatsapp, "Hola, quiero información para reservar.")}
                target="_blank"
                rel="noopener"
                className="btn btn-cta mt-5 min-h-[52px] gap-2.5 rounded-sm px-6 font-bold"
              >
                <WhatsAppIcon size={20} />
                Escribir por WhatsApp
              </a>
            </section>
            <div className="relative min-h-[260px] overflow-hidden">
              <PhotoSlot id="contact" src={photos.contact} sizes="(min-width: 1024px) 25vw, 100vw" zoom />
            </div>
            <section id="ubicacion" data-zone="ubicacion" aria-labelledby="ubicacion-title" className="relative flex scroll-mt-20 flex-col">
              <ConsentMap
                title={`Mapa de ubicación de ${config.name}`}
                src={`https://maps.google.com/maps?q=${config.lat},${config.lng}&z=15&output=embed`}
                className="block min-h-[300px] w-full flex-1"
              />
              <div className="flex flex-col gap-4 bg-white p-[clamp(20px,2.4cqi,30px)]">
                <div>
                  <h2 id="ubicacion-title" className="font-title text-[1.55rem] leading-tight">
                    En Murillo, el pueblo más alto del Tolima
                  </h2>
                  <p className="mt-2 flex items-start gap-2 font-semibold">
                    <PinIcon size={18} className="mt-0.5 flex-none" />
                    {config.address}
                  </p>
                  {texts.location.note && <p className="mt-1 text-[.95rem] text-on-light-muted">{texts.location.note}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a href={dirHref()} target="_blank" rel="noopener" className="btn btn-cta min-h-12 gap-2 rounded-sm px-5 font-bold">
                    Google Maps
                    <ArrowRightIcon />
                  </a>
                  <a
                    href={`https://waze.com/ul?ll=${config.lat},${config.lng}&navigate=yes`}
                    target="_blank"
                    rel="noopener"
                    className="btn btn-cta min-h-12 gap-2 rounded-sm px-5 font-bold"
                  >
                    <WazeIcon />
                    Waze
                  </a>
                  <CopyButton
                    text={config.address}
                    label="Copiar dirección"
                    className="btn min-h-12 gap-2 px-3 font-bold text-on-light underline-offset-4 hover:underline"
                  />
                </div>
              </div>
            </section>
          </div>
        </div>
      </main>
      <PhotoLightbox photos={galleryOf(photos, cabins)} />

      {/* El pie de página, como un panel propio: esquinas redondeadas. */}
      <div className="overflow-hidden rounded-t-lg text-on-dark">
        <SiteFooterView c={site} texts={texts} />
      </div>

      <a
        href={wa(site.whatsapp)}
        target="_blank"
        rel="noopener"
        aria-label="Escribir por WhatsApp"
        className="fixed right-5 bottom-5 z-40 grid size-[60px] place-items-center rounded-full bg-cta text-cta-text shadow-card transition-transform hover:scale-106"
      >
        <WhatsAppFabIcon size={26} />
      </a>
    </div>
  );
}
