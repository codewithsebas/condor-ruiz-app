import { describe, expect, it } from "vitest";
import {
  arrivalReminderEmail,
  balancePaidEmail,
  previewEmailTheme,
  reservationEndedEmail,
  reservationReceivedEmail,
  reservationRescheduledEmail,
} from "@/lib/emails";
import { defaultContent, mergeSite } from "@/lib/site";

const c = mergeSite(defaultContent.settings, defaultContent.policies, defaultContent.texts);
const stay = {
  nombre: "Laura <b>Gómez</b>",
  codigo: "ECR-7W9DX",
  cabana: "Cabaña Doble",
  checkIn: "2026-12-10",
  checkOut: "2026-12-12",
  adultos: 2,
  ninos: 1,
  logoUrl: "https://x/logo.png",
};

describe("mapa de la dirección", () => {
  const reminder = { ...stay, saldo: 0, comoLlegarUrl: "https://maps/dir", miReservaUrl: "", whatsappUrl: "https://wa.me/1" };

  it("con imagen, el mapa enlaza a «Cómo llegar»; sin imagen, no hay mapa", () => {
    const withMap = arrivalReminderEmail(c, { ...reminder, mapaUrl: "cid:mapa" });
    expect(withMap.html).toMatch(/<a href="https:\/\/maps\/dir"[^>]*><img src="cid:mapa"/);
    expect(withMap.html).toContain("Mapa de ");
    expect(arrivalReminderEmail(c, reminder).html).not.toContain("cid:mapa");
  });

  it("saldo pagado ya en estadía: sin indicaciones de llegada ni mapa", () => {
    const base = { ...stay, total: 1, pagado: 1, comoLlegarUrl: "https://maps/dir", mapaUrl: "cid:mapa", miReservaUrl: "", whatsappUrl: "" };
    expect(balancePaidEmail(c, { ...base, enEstadia: false }).html).toContain("cid:mapa");
    expect(balancePaidEmail(c, { ...base, enEstadia: true }).html).not.toContain("cid:mapa");
  });
});

describe("correos automáticos de la reserva", () => {
  it("reserva recibida: código, abono y plazo", () => {
    const e = reservationReceivedEmail(c, {
      ...stay,
      mascota: false,
      total: 500000,
      abono: 150000,
      plazo: "2026-12-01T20:00:00Z",
      miReservaUrl: "https://x/mi-reserva?code=ECR-7W9DX",
      whatsappUrl: "https://wa.me/573000000000",
    });
    expect(e.subject).toContain("ECR-7W9DX");
    expect(e.html).toContain("$150.000");
    expect(e.html).toContain("Ver mi reserva");
    expect(e.text).toContain("$150.000");
  });

  it("reserva recibida: llave Bre-B y QR para pagar, si están configurados", () => {
    const data = {
      ...stay,
      mascota: false,
      total: 500000,
      abono: 150000,
      plazo: "2026-12-01T20:00:00Z",
      miReservaUrl: "",
      whatsappUrl: "https://wa.me/573000000000",
    };
    const texts = { ...defaultContent.texts, payment: { instructions: "", key: "@condor<x>" } };
    const withPay = mergeSite(defaultContent.settings, defaultContent.policies, texts, { "payment-qr": "https://x/qr.webp" });
    const e = reservationReceivedEmail(withPay, data);
    expect(e.html).toContain("Llave Bre-B");
    expect(e.html).toContain("@condor&lt;x&gt;");
    expect(e.html).toContain('src="https://x/qr.webp"');
    expect(e.text).toContain("Llave Bre-B: @condor<x>");
    // Sin datos: se pide escribir por WhatsApp y no hay QR.
    const none = reservationReceivedEmail(c, data);
    expect(none.html).not.toContain("Llave Bre-B");
    expect(none.html).not.toContain("Código QR");
  });

  it("sin el sitio público (solo panel) no enlaza «Mi reserva» ni «Reservar»", () => {
    const received = reservationReceivedEmail(c, {
      ...stay,
      mascota: false,
      total: 500000,
      abono: 150000,
      plazo: "2026-12-01T20:00:00Z",
      miReservaUrl: "",
      whatsappUrl: "https://wa.me/573000000000",
    });
    expect(received.html).not.toContain("Ver mi reserva");
    expect(received.text).not.toContain("Ver mi reserva");
    const expired = reservationEndedEmail(c, { ...stay, vencida: true, pagado: 0, reservarUrl: "", whatsappUrl: "https://wa.me/573000000000" });
    expect(expired.html).not.toContain("Reservar de nuevo");
    expect(expired.html).toContain("escríbenos por WhatsApp");
  });

  it("cancelada y vencida tienen asunto propio", () => {
    const base = { ...stay, pagado: 0, reservarUrl: "https://x/reservar", whatsappUrl: "https://wa.me/1" };
    expect(reservationEndedEmail(c, { ...base, vencida: false }).subject).toBe("Cancelaste tu reserva ECR-7W9DX en El Cóndor del Ruiz");
    expect(reservationEndedEmail(c, { ...base, vencida: true }).subject).toBe("Tu reserva ECR-7W9DX venció");
  });

  it("cancelada: dice que la canceló el huésped y solo menciona el abono si lo pagó", () => {
    const base = { ...stay, vencida: false, reservarUrl: "", whatsappUrl: "https://wa.me/1" };
    const withDeposit = reservationEndedEmail(c, { ...base, pagado: 150000 });
    expect(withDeposit.html).toContain("has cancelado tu reserva");
    expect(withDeposit.html).toContain("no es reembolsable");
    expect(reservationEndedEmail(c, { ...base, pagado: 0 }).html).not.toContain("no es reembolsable");
  });

  it("pago total: lo dice y omite la llegada si ya está hospedado", () => {
    const base = { ...stay, total: 500000, pagado: 500000, comoLlegarUrl: "https://maps", miReservaUrl: "", whatsappUrl: "https://wa.me/1" };
    const paid = balancePaidEmail(c, { ...base, enEstadia: false });
    expect(paid.subject).toBe("Ya hiciste tu pago total · ECR-7W9DX");
    expect(paid.html).toContain("disfrutar tu estadía en El Cóndor del Ruiz");
    expect(paid.html).toContain("Para tu llegada");
    expect(balancePaidEmail(c, { ...base, enEstadia: true }).html).not.toContain("Para tu llegada");
  });

  it("reprogramada: el mensaje cambia con lo pagado", () => {
    const base = {
      ...stay,
      checkInAnterior: "2026-11-20",
      checkOutAnterior: "2026-11-22",
      mascota: false,
      total: 500000,
      abono: 150000,
      plazo: "2026-12-01T20:00:00Z",
      miReservaUrl: "",
      whatsappUrl: "https://wa.me/1",
    };
    const deposit = reservationRescheduledEmail(c, { ...base, pagado: 150000 });
    expect(deposit.html).toContain("Lo que ya abonaste ($150.000) se mantiene");
    expect(deposit.text).toContain("Saldo pendiente: $350.000");
    const full = reservationRescheduledEmail(c, { ...base, pagado: 500000 });
    expect(full.html).toContain("Ya hiciste tu pago total");
    expect(full.html).not.toContain("Lo que ya abonaste");
    const pending = reservationRescheduledEmail(c, { ...base, pagado: 0 });
    expect(pending.html).toContain("paga el abono de $150.000");
    expect(pending.html).not.toContain("Ya hiciste tu pago total");
  });

  it("la vista previa fija el tema sin depender del dispositivo", () => {
    const { html } = reservationEndedEmail(c, { ...stay, vencida: false, pagado: 0, reservarUrl: "", whatsappUrl: "https://wa.me/1" });
    expect(html).toContain("@media (prefers-color-scheme:dark)");
    expect(previewEmailTheme(html, false)).not.toContain("@media (prefers-color-scheme:dark)");
    expect(previewEmailTheme(html, false)).not.toContain('<html class="dm"');
    expect(previewEmailTheme(html, true)).toContain('<html class="dm"');
  });

  it("recordatorio con su saldo y sin HTML del huésped", () => {
    const reminder = arrivalReminderEmail(c, { ...stay, saldo: 350000, comoLlegarUrl: "https://maps", miReservaUrl: "", whatsappUrl: "https://wa.me/1" });
    expect(reminder.html).toContain("$350.000");
    expect(reminder.html).not.toContain("Ver mi reserva");
    // Lo que escribe el huésped se escapa: nunca entra HTML suyo al correo.
    expect(reminder.html).not.toContain("<b>");
  });
});

describe("colores del sitio en los correos", async () => {
  const { reservationEndedEmail: ended, emailPalette } = await import("@/lib/emails");
  const { THEME_PRESETS } = await import("@/lib/theme");
  const d = { ...stay, vencida: false, pagado: 0, reservarUrl: "https://x/reservar", whatsappUrl: "https://wa.me/1" };
  const bosque = THEME_PRESETS.find((t) => t.id === "bosque")!.theme;

  it("el correo toma los colores del tema del sitio y no deja marcadores", () => {
    const html = ended({ ...c, theme: bosque }, d).html;
    expect(html).not.toMatch(/%%[a-zA-Z]+%%/);
    expect(html).toContain(`background:${bosque.bg}`); // fondo del sitio
    expect(html).toContain(`background:${bosque.cta}`); // botón del sitio
    expect(html).toContain(`color:${bosque.onLight}`); // texto de las tarjetas
    expect(html).toContain("Marcellus"); // letra de los títulos de la landing
  });
  it("sin tema usa la paleta del diseño, y cada paleta da hex válidos", () => {
    expect(ended(c, d).html).toContain(`background:${THEME_PRESETS[0].theme.card}`);
    for (const t of THEME_PRESETS) for (const v of Object.values(emailPalette(t.theme))) expect(v).toMatch(/^#[0-9a-f]{6}$/i);
  });
  it("un dato del huésped no puede formar un marcador de color", () => {
    const html = ended(c, { ...d, cabana: "Cabaña %%bg%%" }).html;
    expect(html).toContain("Cabaña &#37;&#37;bg&#37;&#37;");
    expect(html).not.toContain(`Cabaña ${THEME_PRESETS[0].theme.bg}`);
  });
  it("la vista previa clara quita el bloque oscuro aunque cambien los colores", () => {
    const html = ended({ ...c, theme: bosque }, d).html;
    expect(previewEmailTheme(html, false)).not.toContain("prefers-color-scheme:dark");
    expect(previewEmailTheme(html, true)).toContain('<html class="dm"');
  });
});
