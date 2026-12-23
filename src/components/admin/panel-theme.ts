// Tema del panel, fijo. Va en una hoja aparte (no en app/globals.css) porque solo aplica mientras el panel está abierto:
// el sitio público tiene sus propios colores.
//
// La paleta es la de la landing publicada: azul vivo (#007aff) para las acciones, celeste (#8ac2ff) y azul noche (#213a50) sobre
// fondos hielo (#eef2f3, #dbe4e8). El azul vivo va un punto más oscuro (--color-brand) para que el texto blanco pase 4.5:1.
// · --color-ink: textos, tarjetas grandes y tooltips. · --color-brand: botones, pestañas, casillas e interruptores activos;
//   --color-brand-text es el mismo azul para textos e iconos.
// Los pasteles cálidos (salmón, durazno, menta) quedan para estados e indicadores. Los textos sobre los pasteles van en
// tinta: todos pasan 4.5:1. Gráficas de dos partes (dashboard): azul y verde (--color-chart-a/-b), validadas para
// daltonismo en claro y oscuro; van siempre con leyenda y valores.
export const PANEL_THEME_CSS = `
:root:not([data-admin-theme="dark"]) {
  --color-canvas:#e6eef2;
  --color-panel:#f2f6f8;
  --color-paper:#ffffff;
  --color-line:#e1e9ee;
  --color-line-strong:#c9d6de;
  --color-ink:#1f3a52;
  --color-ink-muted:#4f6b7e;
  --color-ink-subtle:#768d9c;
  --color-sidebar:transparent;
  --color-booking:#003b95;
  --color-booking-ink:#ffffff;
  --color-focus:#0a6be0;
  --color-brand:#0a6be0;
  --color-brand-text:#0a5fcb;
  --color-on-brand:#ffffff;
  --cal-day:#e2f0fd;
  --cal-day-alt:#ffffff;
  --cal-line:#b9c4d1;
  --cal-today:#f9c4b6;
  --cal-today-head:#ef8f78;
  --color-chart:#0a6be0;
  --color-series-1:#0a6be0;
  --color-series-2:#8ac2ff;
  --color-chart-a:#0a6be0;
  --color-chart-b:#17a673;
  --color-pink:#fbd6cd;
  --color-pink-soft:#fdeae5;
  --color-pink-deep:#f4b3a4;
  --color-yellow:#fde8c6;
  --color-yellow-soft:#fef4e3;
  --color-yellow-deep:#f7d197;
  --color-green:#d3f3e0;
  --color-green-soft:#e9f9ef;
  --color-green-deep:#a6e3c0;
  --color-blue:#cfe4ff;
  --color-blue-soft:#e8f2ff;
  --color-blue-deep:#8ac2ff;
  --color-lilac:#dfe6fb;
  --color-sky:#d9edfb;
  --color-success:#1f7a4d;
  --color-success-soft:#e3f6ea;
  --color-warning:#8a5600;
  --color-warning-soft:#fdf0d8;
  --color-error:#c2352b;
  --color-error-soft:#fde8e5;
  --color-info:#1557b0;
  --color-info-soft:#e3effe;
  --shadow-panel:0 1px 2px rgb(31 58 82 / 0.05);
  --shadow-overlay:0 24px 56px -20px rgb(31 58 82 / 0.22), 0 0 0 1px rgb(31 58 82 / 0.06);
}
:root[data-admin-theme="dark"] {
  --color-canvas:#0b141b;
  --color-panel:#18252f;
  --color-paper:#111c25;
  --color-line:#22323e;
  --color-line-strong:#344958;
  --color-ink:#e8f1f6;
  --color-ink-muted:#9fb4c2;
  --color-ink-subtle:#7b92a1;
  --color-sidebar:transparent;
  --color-booking:#2a5cc0;
  --color-booking-ink:#ffffff;
  --color-focus:#8ac2ff;
  --color-brand:#1c72e0;
  --color-brand-text:#8ac2ff;
  --color-on-brand:#ffffff;
  --cal-day:#1d3348;
  --cal-day-alt:#18252f;
  --cal-line:#405466;
  --cal-today:#6d372c;
  --cal-today-head:#a94f3b;
  --color-chart:#4d9bf5;
  --color-series-1:#4d9bf5;
  --color-series-2:#8ac2ff;
  --color-chart-a:#4d9bf5;
  --color-chart-b:#199e70;
  --color-pink:#5b3029;
  --color-pink-soft:#2c1d1a;
  --color-pink-deep:#7a4136;
  --color-yellow:#57411d;
  --color-yellow-soft:#2a2218;
  --color-yellow-deep:#76592a;
  --color-green:#1f4a35;
  --color-green-soft:#16261e;
  --color-green-deep:#2c6449;
  --color-blue:#1e4470;
  --color-blue-soft:#14283c;
  --color-blue-deep:#2c62a0;
  --color-lilac:#2c3a66;
  --color-sky:#1a4258;
  --color-success:#7fd6a5;
  --color-success-soft:#16261e;
  --color-warning:#f1c27a;
  --color-warning-soft:#2a2218;
  --color-error:#f3897d;
  --color-error-soft:#2f1a18;
  --color-info:#a5cdfc;
  --color-info-soft:#172c44;
  --shadow-panel:0 1px 2px rgb(0 0 0 / 0.5);
  --shadow-overlay:0 24px 56px -20px rgb(0 0 0 / 0.8), 0 0 0 1px rgb(255 255 255 / 0.07);
}
`;
