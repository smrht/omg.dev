// Groene "digital rain" achter een chat waarin Daybreak aanstaat.
//
// Dit is een statussignaal, geen versiering: het canvas bestaat alleen zolang
// de sessierij zelf een niet-standaard cyber access program meldt. De regen
// staat achter de inhoud (pointer-events uit), tekent hooguit 20 keer per
// seconde, stopt als het tabblad verborgen is en blijft één stilstaand beeld
// bij prefers-reduced-motion.
import { useEffect, useRef } from "react";

const GLYPHS = "ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789<>/=*+";
const CELL = 16;
const FRAME_MS = 50;
const MAX_DPR = 1.5;

type Rain = { cols: number; rows: number; drops: Float32Array; speeds: Float32Array };

function seedRain(width: number, height: number, curtain: boolean): Rain {
  const cols = Math.max(1, Math.ceil(width / CELL));
  const rows = Math.max(1, Math.ceil(height / CELL));
  const drops = new Float32Array(cols);
  const speeds = new Float32Array(cols);
  for (let i = 0; i < cols; i++) {
    // Bij aanzetten vallen alle kolommen vanaf de bovenrand (het gordijn);
    // daarna verspreid, zodat een herstart na resize niet opnieuw "aangaat".
    drops[i] = curtain ? -Math.random() * 6 : Math.random() * rows;
    speeds[i] = 0.55 + Math.random() * 0.75;
  }
  return { cols, rows, drops, speeds };
}

function step(ctx: CanvasRenderingContext2D, rain: Rain, width: number, height: number) {
  // Het halfdoorzichtige vlak laat de staart van elke druppel uitdoven.
  ctx.fillStyle = "rgba(2, 10, 5, 0.085)";
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < rain.cols; i++) {
    const y = rain.drops[i] ?? 0;
    const row = Math.floor(y);
    if (row >= 0) {
      const glyph = GLYPHS[(Math.random() * GLYPHS.length) | 0] ?? "0";
      // Kop licht, de rij erboven terug naar het gewone groen.
      ctx.fillStyle = "#17c964";
      ctx.fillText(glyph, i * CELL, (row - 1) * CELL);
      ctx.fillStyle = "#a6f7c4";
      ctx.fillText(glyph, i * CELL, row * CELL);
    }
    const next = y + (rain.speeds[i] ?? 1);
    rain.drops[i] = next > rain.rows && Math.random() > 0.965 ? -Math.random() * 8 : next;
  }
}

export function DaybreakMatrix() {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !host || !ctx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let rain: Rain | null = null;
    let width = 0;
    let height = 0;
    let raf = 0;
    let last = 0;
    let first = true;

    const layout = () => {
      const box = host.getBoundingClientRect();
      const w = Math.round(box.width);
      const h = Math.round(box.height);
      if (w === width && h === height && rain) return;
      width = w;
      height = h;
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = `${CELL - 2}px ui-monospace, "SF Mono", Menlo, monospace`;
      ctx.textBaseline = "top";
      rain = seedRain(w, h, first && !reduce.matches);
      first = false;
      if (reduce.matches) still();
    };

    // Stilstaand beeld: reken een stuk regen vooruit en teken dat één keer.
    const still = () => {
      if (!rain) return;
      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < 90; i++) step(ctx, rain, width, height);
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < FRAME_MS || !rain) return;
      last = now;
      step(ctx, rain, width, height);
    };

    const start = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      if (reduce.matches) still();
      else if (!document.hidden) raf = requestAnimationFrame(tick);
    };

    layout();
    start();
    const observer = new ResizeObserver(layout);
    observer.observe(host);
    document.addEventListener("visibilitychange", start);
    reduce.addEventListener("change", start);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      document.removeEventListener("visibilitychange", start);
      reduce.removeEventListener("change", start);
    };
  }, []);

  return <canvas ref={ref} className="daybreak-matrix" aria-hidden="true" />;
}
