import type { ReactNode } from "react";
import { ClockIcon } from "@/components/ui/icons";

// Cuadro naranja con el tiempo que le queda al huésped (para pagar o para usar un enlace). El naranja es fijo: con los colores
// de la landing se confundiría con el resto de la página. Tinta oscura sobre él: más de 8:1.
export function DeadlineBox({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-md bg-[#ffb14a] px-4 py-3.5 text-[#33200a] ring-1 ring-[#e08a1e] ring-inset">
      <ClockIcon size={22} className="mt-0.5 flex-none" />
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-[1.1rem] leading-snug font-extrabold">{title}</p>
        <div className="text-[.95rem] leading-snug font-semibold">{children}</div>
      </div>
    </div>
  );
}
