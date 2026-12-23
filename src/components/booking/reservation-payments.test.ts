import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PaymentStage } from "@/components/booking/reservation-payments";
import { PayFlow } from "@/components/booking/pay-flow";
import { SiteProvider } from "@/components/site/site-provider";
import { defaultContent, type SiteContent } from "@/lib/site";
import type { PublicReservation, Quote } from "@/lib/types";

// Reserva esperando el abono, con plazo en el futuro.
const r = {
  code: "ECR-AAAAA",
  status: "pending_deposit",
  checkIn: "2099-12-10",
  checkOut: "2099-12-12",
  cabinTypeId: "estandar",
  quote: { total: 500000, deposit: 150000, balance: 350000, depositPct: 30 } as unknown as Quote,
  depositDueAt: "2099-12-10T23:59:00Z",
  depositPaidAt: null,
  balancePaidAt: null,
  paid: 0,
  checkedInAt: null,
} as PublicReservation;

// SiteProvider con children opcional, para pasarlos como argumento de createElement.
const Provider = SiteProvider as ComponentType<{ content: SiteContent; cabins: never[]; children?: ReactNode }>;

const render = (payment: { instructions: string; key: string }, photos: Record<string, string> = {}) => {
  const content: SiteContent = { ...defaultContent, texts: { ...defaultContent.texts, payment }, photos };
  return renderToStaticMarkup(createElement(Provider, { content, cabins: [] }, createElement(PaymentStage, { r, onRefresh: () => {} })));
};

// Flujo con el valor y la forma de pago ya elegidos (en el navegador los elige el huésped).
const renderFlow = (amount: "deposit" | "total", qr = "https://x/qr.webp") =>
  renderToStaticMarkup(
    createElement(PayFlow, {
      r,
      access: { code: r.code, email: "a@b.co" },
      onSent: () => {},
      transfer: "Bancolombia · Ahorros 123",
      payKey: "@condordelruiz",
      qr,
      whatsappHref: "https://wa.me/1",
      defaults: { amount, method: "transfer" },
    }),
  );

describe("Mi reserva · cómo pagar", () => {
  it("avisa cuánto queda: 2 horas por la web; con más tiempo, solo la cuenta", () => {
    const stage = (hours: number) =>
      renderToStaticMarkup(
        createElement(
          Provider,
          { content: defaultContent, cabins: [] },
          createElement(PaymentStage, { r: { ...r, depositDueAt: new Date(Date.now() + hours * 36e5).toISOString() }, onRefresh: () => {} }),
        ),
      );
    expect(stage(1.5)).toContain("Tienes máximo 2 horas para pagar");
    expect(stage(1.5)).toMatch(/expira en .*1 h 30 min/);
    expect(stage(20)).not.toContain("máximo 2 horas");
    expect(stage(20)).toMatch(/expira en .*20 h 00 min/);
    expect(stage(-1)).toContain("El tiempo para pagar terminó");
  });

  it("primero pregunta cuánto pagar: abono, total u otro valor", () => {
    const html = render({ instructions: "Bancolombia · Ahorros 123", key: "@condordelruiz" });
    expect(html).toContain("¿Cuánto vas a pagar?");
    expect(html).toContain("Abono para confirmar (30 %)");
    expect(html).toContain("$150.000");
    expect(html).toContain("Pagar el total");
    expect(html).toContain("$500.000");
    expect(html).toContain("Otro valor");
    // Hasta elegir el valor no se muestran las formas de pago ni los datos.
    expect(html).not.toContain("¿Cómo vas a pagar?");
    expect(html).not.toContain("@condordelruiz");
  });

  it("con el valor y la transferencia elegidos muestra el valor, la llave, el QR y el comprobante; la tarjeta, deshabilitada", () => {
    const html = renderFlow("deposit");
    expect(html).toContain("Tarjeta de crédito");
    expect(html).toContain("Próximamente");
    expect(html).toMatch(/Valor a transferir \(abono\)/);
    expect(html).toContain("Bancolombia · Ahorros 123");
    expect(html).toContain("@condordelruiz");
    expect(html).toContain("Copiar llave");
    expect(html).toContain('src="https://x/qr.webp"');
    expect(html).toContain("Descargar QR");
    expect(html).toContain("Subir imagen del comprobante");
    expect(renderFlow("total")).toMatch(/Valor a transferir \(total\)/);
  });

  it("sin datos para pagar pide escribir por WhatsApp", () => {
    const html = render({ instructions: "", key: "" });
    expect(html).toContain("Escríbenos y te enviamos los datos para pagar");
  });
});
