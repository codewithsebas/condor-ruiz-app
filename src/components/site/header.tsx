import Link from "next/link";
import { config } from "@/lib/config";
import { wa } from "@/lib/format";
import { getSite } from "@/lib/server/site";
import { Brand } from "@/components/brand/logo";
import { WhatsAppIcon } from "@/components/brand/icons";

export async function SiteHeader() {
  const { c } = await getSite();
  return (
    // El mismo aspecto del encabezado de la portada cuando la página ya bajó. En celulares angostos queda solo el nombre.
    <header className="border-b border-on-light/10 text-on-light">
      <div className="flex min-h-[72px] items-center gap-4 gutter-1180">
        <Link
          href="/"
          aria-label={`${config.name}, inicio`}
          className="flex min-h-11 flex-none items-center gap-3 no-underline max-[479px]:[&>:first-child]:hidden"
        >
          <Brand circle={46} />
        </Link>
        <nav aria-label="Secundaria" className="ml-auto flex items-center gap-1">
          {[
            ["/", "Inicio"],
            ["/mi-reserva", "Mi reserva"],
          ].map(([href, label]) => (
            <Link
              key={href}
              href={href}
              className={`relative min-h-11 items-center px-3.5 text-[.94rem] font-semibold whitespace-nowrap no-underline after:absolute after:inset-x-3.5 after:bottom-1.5 after:h-0.5 after:origin-left after:scale-x-0 after:bg-highlight after:transition-transform after:duration-300 hover:after:scale-x-100 ${href === "/" ? "hidden sm:inline-flex" : "inline-flex"}`}
            >
              {label}
            </Link>
          ))}
          <a
            href={wa(c.whatsapp)}
            target="_blank"
            rel="noopener"
            aria-label="Escribir por WhatsApp"
            className="btn btn-cta ml-1.5 min-h-11 gap-2 rounded-sm px-3.5 text-[.94rem] font-bold sm:px-5"
          >
            <WhatsAppIcon size={18} />
            <span className="max-sm:hidden">WhatsApp</span>
          </a>
        </nav>
      </div>
    </header>
  );
}
