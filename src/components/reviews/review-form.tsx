"use client";

// Formulario público de reseña (/resena?t=…): lo abre el enlace personal del correo de invitación, sin cuenta. Muestra el
// alojamiento y las fechas, precarga el nombre y pide de 1 a 5 estrellas y un comentario opcional. Una reseña por
// invitación; al enviarla, una confirmación clara. Si el enlace venció, ya se usó o no es válido, lo dice.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { api } from "@/lib/client/api";
import { fmtDate, nightsBetween, plural } from "@/lib/format";
import { COMMENT_MAX, NAME_MAX, STAGE_LABEL, validateReview, type InvitationView } from "@/lib/reviews";
import type { FieldErrors } from "@/lib/types";
import { STAR_PATH } from "@/components/reviews/stars";

const WORDS = ["", "Muy mala", "Mala", "Regular", "Buena", "Excelente"];

function StarPicker({ value, onChange, invalid }: { value: number; onChange: (n: number) => void; invalid: boolean }) {
  const move = (e: KeyboardEvent<HTMLButtonElement>) => {
    const d = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = Math.min(5, Math.max(1, (value || 0) + d));
    onChange(next);
    (e.currentTarget.parentElement?.children[next - 1] as HTMLElement | undefined)?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-labelledby="rs-rating-label"
      aria-describedby="rs-rating-e"
      aria-invalid={invalid || undefined}
      className="flex flex-wrap items-center gap-1"
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} de 5: ${WORDS[n]}`}
          tabIndex={value === n || (!value && n === 1) ? 0 : -1}
          onClick={() => onChange(n)}
          onKeyDown={move}
          className="grid size-12 place-items-center rounded-full transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-safe:active:scale-90 sm:size-14"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" className={`size-10 transition-colors sm:size-11 ${n <= value ? "fill-highlight" : "fill-on-light/15"}`}>
            <path d={STAR_PATH} />
          </svg>
        </button>
      ))}
      <span aria-hidden="true" className="ml-2 min-w-[8ch] font-bold">
        {WORDS[value] ?? ""}
      </span>
    </div>
  );
}

export function ReviewForm() {
  const params = useSearchParams();
  const token = params.get("t") ?? "";
  const preset = Number(params.get("r"));
  const [view, setView] = useState<InvitationView | "loading" | "failed">(token ? "loading" : { state: "invalid" });
  const [name, setName] = useState("");
  const [rating, setRating] = useState(Number.isInteger(preset) && preset >= 1 && preset <= 5 ? preset : 0);
  const [comment, setComment] = useState("");
  const [errs, setErrs] = useState<FieldErrors>({});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState("");
  const done = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!token) return;
    let live = true;
    api.reviews
      .invitation(token)
      .then((r) => {
        if (!live) return;
        if (r.status !== 200 || !r.data) return setView("failed");
        setView(r.data);
        setName(r.data.guestName ?? "");
      })
      .catch(() => live && setView("failed"));
    return () => {
      live = false;
    };
  }, [token]);

  useEffect(() => {
    if (sent) done.current?.focus();
  }, [sent]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (sending) return;
    const f = validateReview({ name, rating, comment });
    setErrs(f);
    setProblem("");
    if (Object.keys(f).length) {
      document.getElementById(f.rating ? "rs-rating-label" : f.name ? "rs-name" : "rs-comment")?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    setSending(true);
    try {
      const r = await api.reviews.submit({ t: token, name, rating, comment });
      if (r.status === 201) return setSent(true);
      const d = r.data as { error?: string; fields?: FieldErrors } | null;
      if (r.status === 422 && d?.fields) return setErrs(d.fields);
      setProblem(
        r.status === 409
          ? "Ya recibimos tu reseña para esta estadía. ¡Gracias!"
          : r.status === 410
            ? "El enlace venció. Escríbenos por WhatsApp si quieres contarnos cómo te fue."
            : r.status === 404
              ? "Este enlace no es válido."
              : "No pudimos enviar tu reseña. Inténtalo de nuevo en un momento.",
      );
    } catch {
      setProblem("No pudimos conectar. Revisa tu conexión e inténtalo de nuevo; lo que escribiste sigue aquí.");
    } finally {
      setSending(false);
    }
  };

  if (view === "loading")
    return (
      <div role="status" aria-label="Cargando la invitación" className="flex flex-col gap-3 rounded-lg bg-card p-7">
        <span className="skeleton h-[26px] w-2/5 rounded-sm" />
        <span className="skeleton h-[56px] w-[70%] rounded-sm" />
        <span className="skeleton h-[120px] rounded-md" />
      </div>
    );

  if (view === "failed" || view.state !== "open") {
    const msg =
      view === "failed"
        ? { title: "No pudimos abrir tu invitación", text: "Revisa tu conexión e inténtalo de nuevo en un momento." }
        : view.state === "used"
          ? { title: "Ya recibimos tu reseña", text: "Gracias por contarnos cómo fue tu estadía. Solo se puede enviar una por invitación." }
          : view.state === "expired"
            ? { title: "Este enlace venció", text: "La invitación para reseñar ya no está vigente. Si quieres contarnos algo, escríbenos por WhatsApp." }
            : { title: "Este enlace no es válido", text: "Abre el enlace completo del correo que te enviamos. Si el problema sigue, escríbenos por WhatsApp." };
    return (
      <section role="alert" className="flex flex-col gap-3 rounded-lg bg-card p-[clamp(22px,4vw,36px)] text-on-light">
        <h2 className="font-title text-[clamp(1.5rem,4vw,2rem)] leading-tight">{msg.title}</h2>
        <p className="text-on-light-muted">{msg.text}</p>
        <Link href="/" className="btn btn-cta mt-2 min-h-[52px] w-fit px-[26px]">
          Volver al inicio
        </Link>
      </section>
    );
  }

  if (sent)
    return (
      <div ref={done} tabIndex={-1} role="status" className="flex flex-col gap-3 rounded-lg bg-card p-[clamp(22px,4vw,36px)] text-on-light focus:outline-none">
        <p className="eyebrow text-accent">Reseña enviada</p>
        <h2 className="font-title text-[clamp(1.6rem,4.5vw,2.2rem)] leading-tight">¡Gracias, {name.split(" ")[0]}!</h2>
        <p className="text-on-light-muted">
          Recibimos tu calificación de {plural(rating, "estrella", "estrellas")}. El equipo la revisa antes de publicarla en el sitio
          {rating <= 3 ? " y, si algo no salió bien, te escribiremos para saber más" : ""}.
        </p>
        <Link href="/" className="btn btn-cta mt-2 min-h-[52px] w-fit px-[26px]">
          Volver al inicio
        </Link>
      </div>
    );

  const nights = view.checkIn && view.checkOut ? nightsBetween(view.checkIn, view.checkOut) : 0;
  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5 rounded-lg bg-card p-[clamp(20px,4vw,36px)] text-on-light">
      <div className="flex flex-col gap-1">
        <p className="eyebrow text-accent">{view.stage ? STAGE_LABEL[view.stage] : "Tu estadía"}</p>
        <h2 className="font-title text-[clamp(1.6rem,4.5vw,2.2rem)] leading-tight">{view.cabinName}</h2>
        {view.checkIn && view.checkOut && (
          <p className="text-on-light-muted">
            {fmtDate(view.checkIn, true)} → {fmtDate(view.checkOut, true)} · {plural(nights, "noche", "noches")}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <p id="rs-rating-label" className="field-label">
          ¿Cómo calificas tu estadía?
        </p>
        <StarPicker
          value={rating}
          onChange={(n) => {
            setRating(n);
            setErrs((x) => ({ ...x, rating: "" }));
          }}
          invalid={!!errs.rating}
        />
        <p id="rs-rating-e" aria-live="polite" className="field-error min-h-[1em]">
          {errs.rating}
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="rs-name" className="field-label">
          Tu nombre
        </label>
        <input
          id="rs-name"
          autoComplete="name"
          maxLength={NAME_MAX}
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={!!errs.name}
          aria-describedby="rs-name-h rs-name-e"
          className="field-input"
        />
        <p id="rs-name-h" className="text-[.85rem] text-on-light-muted">
          En el sitio se verá solo tu nombre y la inicial del apellido.
        </p>
        <p id="rs-name-e" aria-live="polite" className="field-error min-h-[1em]">
          {errs.name}
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="rs-comment" className="field-label">
          Cuéntanos más <span className="font-semibold tracking-normal normal-case opacity-70">(opcional)</span>
        </label>
        <textarea
          id="rs-comment"
          rows={5}
          maxLength={COMMENT_MAX}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Lo que más te gustó, lo que podemos mejorar…"
          aria-invalid={!!errs.comment}
          aria-describedby="rs-comment-c rs-comment-e"
          className="field-input min-h-[140px] resize-y"
        />
        <p id="rs-comment-c" className="text-right text-[.82rem] text-on-light-muted tabular-nums">
          {comment.length} / {COMMENT_MAX}
        </p>
        <p id="rs-comment-e" aria-live="polite" className="field-error min-h-[1em]">
          {errs.comment}
        </p>
      </div>

      {problem && (
        <p role="alert" className="rounded-md bg-surface px-4 py-3 font-bold">
          {problem}
        </p>
      )}

      <button type="submit" disabled={sending} className="btn btn-cta min-h-[52px] w-full px-[26px] sm:w-fit">
        {sending ? "Enviando…" : "Enviar mi reseña"}
      </button>
      {view.expiresAt && (
        <p className="text-[.85rem] text-on-light-muted">Este enlace es personal y sirve hasta el {fmtDate(view.expiresAt.slice(0, 10), true)}.</p>
      )}
    </form>
  );
}
