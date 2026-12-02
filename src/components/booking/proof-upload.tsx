"use client";

// El huésped sube desde «Mi reserva» la imagen del comprobante de su transferencia. Solo imágenes (JPG, PNG o WebP): en el
// navegador se vuelve a dibujar en un lienzo y se guarda como JPEG (sin metadatos, girada bien y de máximo 2000 px), y el
// servidor la vuelve a revisar por su contenido antes de guardarla en un bucket privado. El equipo la aprueba en el panel.
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { cop, fmtDateTime } from "@/lib/format";
import type { GuestAccess, PublicProof } from "@/lib/types";
import { CheckIcon } from "@/components/ui/icons";

const TYPES = ["image/jpeg", "image/png", "image/webp"];
const EXTS = /\.(jpe?g|png|webp)$/i;
const MAX_INPUT_BYTES = 20 * 1024 * 1024; // la foto original; la que se envía queda mucho más liviana
const MAX_SEND_BYTES = 6 * 1024 * 1024;
const MAX_SIDE = 2000;

const ERRORS: Record<string, string> = {
  FILE_TOO_LARGE: "La imagen es demasiado pesada. Prueba con una captura de pantalla.",
  INVALID_IMAGE: "Ese archivo no es una imagen válida. Sube una captura o foto en JPG, PNG o WebP.",
  TOO_MANY_PROOFS: "Ya enviaste el máximo de comprobantes para esta reserva. Escríbenos por WhatsApp.",
  PENDING_PROOFS: "Ya tenemos comprobantes por revisar. Espera a que los revisemos antes de enviar otro.",
  NOTHING_DUE: "Esta reserva no tiene pagos pendientes.",
  NOT_FOUND: "No pudimos verificar tu reserva. Vuelve a consultarla.",
};

const STATUS: Record<PublicProof["status"], { label: string; cls: string }> = {
  pending: { label: "En revisión", cls: "bg-[color-mix(in_srgb,var(--color-highlight)_45%,var(--color-card))]" },
  approved: { label: "Aprobado", cls: "bg-[color-mix(in_srgb,var(--color-accent)_45%,var(--color-card))]" },
  rejected: { label: "Rechazado", cls: "bg-[color-mix(in_srgb,var(--color-status-cancelled)_45%,var(--color-card))]" },
};

async function decode(file: File): Promise<CanvasImageSource & { width: number; height: number }> {
  if ("createImageBitmap" in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {}
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return Object.assign(img, { width: img.naturalWidth, height: img.naturalHeight });
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Imagen → JPEG limpio (sin metadatos ni datos extra), de máximo 2000 px por lado.
async function toCleanJpeg(file: File): Promise<Blob> {
  const src = await decode(file);
  if (!src.width || !src.height) throw new Error("empty");
  const k = Math.min(1, MAX_SIDE / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * k));
  const h = Math.max(1, Math.round(src.height * k));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.fillStyle = "#fff"; // PNG con transparencia: fondo blanco
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(src, 0, 0, w, h);
  if ("close" in src && typeof src.close === "function") src.close();
  for (const q of [0.85, 0.7, 0.55]) {
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", q));
    if (blob && blob.size <= MAX_SEND_BYTES) return blob;
  }
  throw new Error("too-large");
}

// Comprobantes que ya envió el huésped, con su estado (y el motivo si se rechazó).
export function ProofList({ proofs }: { proofs: PublicProof[] }) {
  return (
    <div className="flex flex-col gap-2 rounded-md bg-card px-4 py-3">
      <span className="text-[.74rem] font-extrabold tracking-[.08em] uppercase">Comprobantes enviados</span>
      <ul className="flex flex-col gap-1.5" aria-label="Comprobantes enviados">
        {proofs.map((p) => (
          <li key={p.createdAt} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[.88rem]">
            <span className={`rounded-full px-2.5 py-0.5 text-[.78rem] font-extrabold ${STATUS[p.status].cls}`}>{STATUS[p.status].label}</span>
            <span className="font-semibold">{fmtDateTime(p.createdAt)}</span>
            {p.reviewNote && <span className="basis-full text-[.84rem]">Motivo: {p.reviewNote}</span>}
          </li>
        ))}
      </ul>
      {proofs[0]?.status === "pending" && <p className="text-[.84rem] font-semibold">Lo estamos revisando. Te avisamos por correo cuando lo confirmemos.</p>}
    </div>
  );
}

// `amount`: el valor que el huésped eligió pagar; va con el comprobante para que el equipo lo compare.
export function ProofUpload({ access, amount, amountLabel, onSent }: { access: GuestAccess; amount: number; amountLabel: string; onSent: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState<"" | "reading" | "sending">("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => () => (preview ? URL.revokeObjectURL(preview) : undefined), [preview]);

  const reset = () => {
    setBlob(null);
    setPreview("");
    if (input.current) input.current.value = "";
  };

  async function pick(file: File | undefined) {
    setError("");
    setSent(false);
    reset();
    if (!file) return;
    if (!(TYPES.includes(file.type) || (!file.type && EXTS.test(file.name)))) {
      setError("Solo se aceptan imágenes JPG, PNG o WebP (una captura de pantalla o foto del comprobante).");
      return;
    }
    if (file.size > MAX_INPUT_BYTES) {
      setError("La imagen es demasiado pesada (máximo 20 MB). Prueba con una captura de pantalla.");
      return;
    }
    setBusy("reading");
    try {
      const clean = await toCleanJpeg(file);
      setBlob(clean);
      setPreview(URL.createObjectURL(clean));
    } catch {
      setError("No pudimos leer esa imagen. Prueba con una captura de pantalla en JPG o PNG.");
    } finally {
      setBusy("");
    }
  }

  async function send() {
    if (!blob || busy) return;
    setBusy("sending");
    setError("");
    try {
      const r = await api.uploadProof(access, blob, { amount, kind: amountLabel });
      if (r.status === 201) {
        reset();
        setSent(true);
        onSent();
        return;
      }
      setError(ERRORS[(r.data as { error?: string } | null)?.error ?? ""] ?? "No pudimos enviar el comprobante. Inténtalo de nuevo.");
    } catch {
      setError("Sin conexión. Revisa tu internet e inténtalo de nuevo.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-md bg-card p-4">
      <span className="text-[.74rem] font-extrabold tracking-[.08em] uppercase">Cuando hayas pagado</span>
      <p className="text-[.9rem] font-semibold">
        Sube una captura de pantalla o foto del comprobante de tu pago de {cop(amount)}. Lo revisamos y te confirmamos por correo.
      </p>

      <input
        ref={input}
        id="proof-file"
        type="file"
        accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(e) => pick(e.target.files?.[0])}
      />

      {preview ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:), no pasa por el optimizador */}
          <img src={preview} alt="Vista previa del comprobante" className="max-h-56 w-auto self-start rounded-md bg-white object-contain" />
          <div className="flex flex-wrap gap-2.5">
            <button type="button" onClick={send} disabled={!!busy} className="btn btn-cta min-h-12 px-5 disabled:opacity-60">
              {busy === "sending" ? "Enviando…" : "Enviar comprobante"}
            </button>
            <button type="button" onClick={reset} disabled={!!busy} className="btn btn-outline-light min-h-12 px-5">
              Cambiar imagen
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => input.current?.click()} disabled={!!busy} className="btn btn-outline-light min-h-12 self-start px-5">
          {busy === "reading" ? "Preparando imagen…" : "Subir imagen del comprobante"}
        </button>
      )}
      <p className="text-[.8rem] font-medium opacity-80">Solo imágenes JPG, PNG o WebP. Máximo 20 MB.</p>

      <div aria-live="polite">
        {sent && (
          <p className="flex items-center gap-1.5 font-bold">
            <CheckIcon size={15} />
            Recibimos tu comprobante. Te avisamos cuando lo revisemos.
          </p>
        )}
        {error && (
          <p role="alert" className="font-bold text-error">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
