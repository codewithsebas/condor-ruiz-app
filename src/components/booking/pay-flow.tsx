"use client";

// Pagar desde «Mi reserva», en tres pasos fáciles de seguir:
//   1. ¿Cuánto vas a pagar?  El abono, el total (o el saldo) u otro valor que escribe el huésped.
//   2. ¿Cómo vas a pagar?    Tarjeta de crédito (por ahora deshabilitada) o llave Bre-B / código QR.
//   3. Paga y envía el comprobante: el valor elegido, la llave y el QR, y la imagen del comprobante (con ese valor).
import { useId, useState } from "react";
import { cop } from "@/lib/format";
import { depositPctOf, moneyOf } from "@/lib/payments";
import type { GuestAccess, PublicReservation } from "@/lib/types";
import { CheckIcon, CopyIcon, DownloadIcon } from "@/components/ui/icons";
import { ProofList, ProofUpload } from "@/components/booking/proof-upload";

/* ───────────── QR y llave ───────────── */

// Enlace para descargar el QR. Las fotos del sitio están en Supabase Storage (otro dominio), donde el atributo `download`
// no funciona: se pide con ?download=, que hace que Storage lo entregue como descarga con ese nombre.
export function qrDownloadUrl(qr: string, name = "QR-pago-El-Condor-del-Ruiz") {
  const ext =
    qr
      .split("?")[0]
      .match(/\.(png|jpe?g|webp)$/i)?.[1]
      ?.toLowerCase() ?? "png";
  if (!qr.includes("/storage/v1/object/public/")) return { href: qr, file: `${name}.${ext}` };
  const u = new URL(qr);
  u.searchParams.set("download", `${name}.${ext}`);
  return { href: u.toString(), file: `${name}.${ext}` };
}

// Descarga el QR como PNG (lo abren todas las galerías y apps de bancos, también si se subió en WebP). Si no se puede
// convertir, el enlace sigue su curso normal y descarga el archivo original.
async function downloadQrAsPng(e: React.MouseEvent<HTMLAnchorElement>, qr: string) {
  e.preventDefault();
  const link = e.currentTarget;
  try {
    const blob = await fetch(qr, { mode: "cors" }).then((r) => (r.ok ? r.blob() : Promise.reject()));
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, bmp.width, bmp.height);
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    const png = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
    if (!png) throw 0;
    const url = URL.createObjectURL(png);
    const a = document.createElement("a");
    a.href = url;
    a.download = "QR-pago-El-Condor-del-Ruiz.png";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } catch {
    window.location.href = link.href;
  }
}

// Datos para transferir: la cuenta, la llave Bre-B (con botón para copiarla) y el QR (grande y con botón para
// descargarlo), los que estén configurados en Condiciones de pago.
export function HowToPay({ transfer, payKey, qr }: { transfer: string; payKey: string; qr: string }) {
  const [copied, setCopied] = useState(false);
  if (!transfer && !payKey && !qr) return null;
  const copy = () =>
    navigator.clipboard
      ?.writeText(payKey)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => {});
  const dl = qr ? qrDownloadUrl(qr) : null;
  return (
    <div className="flex flex-col gap-4">
      {transfer && <p className="text-[.92rem] leading-relaxed font-semibold whitespace-pre-wrap">{transfer}</p>}
      {payKey && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[.9rem] font-semibold">Llave Bre-B:</span>
          <span className="rounded-md bg-card px-2.5 py-1 font-mono text-[.95rem] font-bold break-all">{payKey}</span>
          <button type="button" onClick={copy} className="btn btn-outline-light min-h-10 gap-1.5 px-3 text-[.85rem] whitespace-nowrap">
            {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
            {copied ? "Copiada" : "Copiar llave"}
          </button>
          <span aria-live="polite" className="sr-only">
            {copied ? "Llave copiada" : ""}
          </span>
        </div>
      )}
      {qr && dl && (
        <figure className="flex flex-col items-center gap-2.5">
          {payKey && <span className="self-stretch text-center text-[.85rem] font-bold opacity-80">— o escanea el código QR —</span>}
          {/* Clic en el QR: se abre en tamaño completo. */}
          <a href={qr} target="_blank" rel="noopener" aria-label="Ver el código QR en tamaño completo" className="w-full max-w-[340px]">
            {/* eslint-disable-next-line @next/next/no-img-element -- QR subido por el negocio, con su tamaño original */}
            <img src={qr} alt="Código QR para pagar" className="h-auto w-full rounded-md bg-white object-contain p-3" />
          </a>
          <figcaption className="text-center text-[.85rem] font-semibold">
            Escanéalo desde la app de tu banco o descárgalo para pagar desde tu celular
          </figcaption>
          <a href={dl.href} download={dl.file} onClick={(e) => downloadQrAsPng(e, qr)} className="btn btn-outline-light min-h-11 gap-2 px-4 text-[.9rem]">
            <DownloadIcon size={16} />
            Descargar QR
          </a>
        </figure>
      )}
    </div>
  );
}

/* ───────────── Pasos ───────────── */

function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 rounded-md bg-card-muted p-4">
      <h3 id={id} className="flex items-center gap-2.5 text-[1rem] leading-tight font-extrabold">
        <span
          aria-hidden="true"
          className={`grid size-7 flex-none place-items-center rounded-full text-[.85rem] font-extrabold ${done ? "bg-[color-mix(in_srgb,var(--color-accent)_70%,var(--color-on-light))] text-card" : "bg-on-light text-card"}`}
        >
          {done ? <CheckIcon size={14} /> : n}
        </span>
        {title}
      </h3>
      {children}
    </section>
  );
}

// Tarjeta de opción (radio): todo el recuadro se puede tocar.
function Option({
  name,
  checked,
  disabled,
  onSelect,
  title,
  detail,
  right,
  badge,
}: {
  name: string;
  checked: boolean;
  disabled?: boolean;
  onSelect: () => void;
  title: string;
  detail?: string;
  right?: React.ReactNode;
  badge?: string; // etiqueta junto al título («Próximamente»)
}) {
  return (
    <label
      className={`flex items-center gap-3 rounded-md border-2 bg-card px-3.5 py-3 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-on-light ${
        disabled
          ? "cursor-not-allowed border-transparent opacity-60"
          : checked
            ? "cursor-pointer border-on-light"
            : "cursor-pointer border-transparent hover:border-on-light/30"
      }`}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={onSelect}
        aria-label={typeof right === "string" ? `${title}, ${right}` : title}
        className="sr-only"
      />
      <span
        aria-hidden="true"
        className={`grid size-5 flex-none place-items-center rounded-full border-2 ${checked ? "border-on-light" : "border-on-light/40"}`}
      >
        {checked && <span className="size-2.5 rounded-full bg-on-light" />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-extrabold">
          {title}
          {badge && <span className="rounded-full bg-card-muted px-2 py-0.5 text-[.68rem] font-extrabold tracking-[.04em] uppercase">{badge}</span>}
        </span>
        {detail && <span className="text-[.84rem] font-medium opacity-85">{detail}</span>}
      </span>
      {right && <span className="flex-none text-right font-extrabold tabular-nums">{right}</span>}
    </label>
  );
}

type AmountChoice = "deposit" | "total" | "custom";
type Method = "card" | "transfer";

const digits = (v: string) => v.replace(/\D/g, "").slice(0, 9);
const MIN_CUSTOM = 10_000;

export function PayFlow({
  r,
  access,
  onSent,
  transfer,
  payKey,
  qr,
  whatsappHref,
  defaults,
}: {
  r: PublicReservation;
  access?: GuestAccess;
  onSent: () => void;
  transfer: string;
  payKey: string;
  qr: string;
  whatsappHref: string;
  defaults?: { amount?: AmountChoice; method?: Method }; // solo para pruebas
}) {
  const m = moneyOf(r);
  // Sin abono pagado, el abono confirma la reserva; después, lo que se paga es el saldo.
  const needsDeposit = r.status === "pending_deposit" && m.deposit < m.due;
  const min = needsDeposit ? m.deposit : Math.min(MIN_CUSTOM, m.due);
  const [choice, setChoice] = useState<AmountChoice | null>(defaults?.amount ?? null);
  const [custom, setCustom] = useState("");
  const [method, setMethod] = useState<Method | null>(defaults?.method ?? null);

  const customValue = Number(custom || 0);
  const customError =
    choice === "custom" && custom
      ? customValue < min
        ? needsDeposit
          ? `Para confirmar tu reserva, el mínimo es el abono: ${cop(min)}.`
          : `El valor mínimo es ${cop(min)}.`
        : customValue > m.due
          ? `No puede ser mayor a lo que debes: ${cop(m.due)}.`
          : ""
      : "";
  const amount = choice === "deposit" ? m.deposit : choice === "total" ? m.due : choice === "custom" && custom && !customError ? customValue : 0;
  const amountLabel = choice === "deposit" ? "abono" : choice === "total" ? (needsDeposit || !m.paid ? "total" : "saldo") : "otro valor";
  const hasTransferData = !!(transfer || payKey || qr);

  return (
    <div className="flex flex-col gap-3">
      {!!r.proofs?.length && <ProofList proofs={r.proofs} />}
      <Step n={1} title="¿Cuánto vas a pagar?" done={amount > 0}>
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">Valor a pagar</legend>
          {needsDeposit && (
            <Option
              name="pay-amount"
              checked={choice === "deposit"}
              onSelect={() => setChoice("deposit")}
              title={`Abono para confirmar (${depositPctOf(r.quote)} %)`}
              detail={`Aseguras tus fechas. El saldo de ${cop(m.due - m.deposit)} lo pagas después.`}
              right={cop(m.deposit)}
            />
          )}
          <Option
            name="pay-amount"
            checked={choice === "total"}
            onSelect={() => setChoice("total")}
            title={needsDeposit || !m.paid ? "Pagar el total" : "Pagar el saldo"}
            detail={needsDeposit || !m.paid ? "Confirmas tu reserva y quedas a paz y salvo." : "Quedas a paz y salvo."}
            right={cop(m.due)}
          />
          {m.due > min && (
            <Option
              name="pay-amount"
              checked={choice === "custom"}
              onSelect={() => setChoice("custom")}
              title="Otro valor"
              detail={`Entre ${cop(min)} y ${cop(m.due)}.`}
            />
          )}
        </fieldset>
        {choice === "custom" && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="pay-custom" className="text-[.85rem] font-bold">
              ¿Cuánto vas a pagar?
            </label>
            <div className="flex items-center gap-2 rounded-md border-2 border-on-light/20 bg-card px-3.5 focus-within:border-on-light">
              <span className="font-extrabold">$</span>
              <input
                id="pay-custom"
                inputMode="numeric"
                autoComplete="off"
                placeholder={new Intl.NumberFormat("es-CO").format(min)}
                value={custom ? new Intl.NumberFormat("es-CO").format(customValue) : ""}
                onChange={(e) => setCustom(digits(e.target.value))}
                aria-invalid={!!customError}
                aria-describedby={customError ? "pay-custom-err" : undefined}
                className="min-h-12 w-full min-w-0 bg-transparent font-extrabold tabular-nums outline-none focus-visible:outline-none"
              />
            </div>
            {customError && (
              <p id="pay-custom-err" role="alert" className="text-[.85rem] font-bold text-error">
                {customError}
              </p>
            )}
          </div>
        )}
        {needsDeposit && <p className="text-[.82rem] font-semibold opacity-85">Lo pagado para confirmar no es reembolsable.</p>}
      </Step>

      {amount > 0 && (
        <Step n={2} title="¿Cómo vas a pagar?" done={method === "transfer"}>
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">Forma de pago</legend>
            <Option
              name="pay-method"
              checked={method === "transfer"}
              onSelect={() => setMethod("transfer")}
              title="Llave Bre-B o código QR"
              detail="Transfiere desde la app de tu banco y envíanos el comprobante."
            />
            <Option
              name="pay-method"
              checked={false}
              disabled
              onSelect={() => {}}
              title="Tarjeta de crédito"
              detail="Muy pronto podrás pagar en línea con tarjeta."
              badge="Próximamente"
            />
          </fieldset>
        </Step>
      )}

      {amount > 0 && method === "transfer" && (
        <Step n={3} title="Paga y envía el comprobante">
          <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-md bg-card px-3.5 py-3">
            <span className="font-bold">Valor a transferir ({amountLabel})</span>
            <strong className="display text-[1.7rem] leading-none tabular-nums">{cop(amount)}</strong>
          </div>
          {hasTransferData ? (
            <HowToPay transfer={transfer} payKey={payKey} qr={qr} />
          ) : (
            <p className="font-semibold">
              Escríbenos por{" "}
              <a href={whatsappHref} target="_blank" rel="noopener" className="font-extrabold underline">
                WhatsApp
              </a>{" "}
              y te enviamos los datos para transferir.
            </p>
          )}
          {access ? (
            <ProofUpload access={access} amount={amount} amountLabel={amountLabel} onSent={onSent} />
          ) : (
            <p className="text-[.9rem] font-semibold">Para enviar el comprobante, consulta tu reserva con tu código y tu correo en «Mi reserva».</p>
          )}
        </Step>
      )}
    </div>
  );
}
