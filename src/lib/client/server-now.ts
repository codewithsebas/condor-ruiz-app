"use client";

import { useEffect, useRef, useState } from "react";

// Hora del servidor: el reloj del dispositivo corregido con la diferencia que trajo la última respuesta (serverNow).
// Avanza cada segundo mientras `ticking`; si no, conserva la última lectura (quien la usa no depende de ella).
export function useServerNow(serverNow: string | undefined, ticking: boolean) {
  const offset = useRef(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (serverNow) offset.current = Date.parse(serverNow) - Date.now();
  }, [serverNow]);
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(() => setNow(Date.now() + offset.current), 1000);
    return () => clearInterval(t);
  }, [ticking]);
  return now;
}

// "29:41" o "1 h 05 min".
export function fmtLeft(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h} h ${String(m).padStart(2, "0")} min`;
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}
