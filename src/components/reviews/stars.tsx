// Estrellas del sitio público, con los colores del tema (destacado para las llenas, el texto tenue para las vacías).
const STAR = "M12 2l3 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.3 5.8 20.6l1.4-6.8L2.1 9.1 9 8.3z";

export function SiteStars({ value, size = 16, className = "" }: { value: number; size?: number; className?: string }) {
  const full = Math.round(value);
  return (
    <span role="img" aria-label={`${value.toLocaleString("es-CO")} de 5 estrellas`} className={`inline-flex gap-0.5 ${className}`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <svg key={n} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={n <= full ? "fill-highlight" : "fill-on-light/15"}>
          <path d={STAR} />
        </svg>
      ))}
    </span>
  );
}

export const STAR_PATH = STAR;
