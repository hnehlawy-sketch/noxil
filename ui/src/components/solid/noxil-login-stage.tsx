import { onCleanup } from "solid-js";
import type { JSX } from "@solidjs/web";

/**
 * Noxil login stage: the animated N with its cyan streak sheaf, drawn on a 2D
 * canvas. Ported from the design handoff login.html (odin-logo-motion-style
 * construction guides + draw-in, streak sheaf with pointer parallax). Honors
 * prefers-reduced-motion (static frame) and weak devices (lite mode: fewer
 * streaks, no glow, dpr 1).
 */
export function NoxilLoginStage(): JSX.Element {

  // No onMount in this runtime: the canvas ref callback is the mount hook.
  const start = (canvas: HTMLCanvasElement) => {
    const word = canvas.parentElement!.querySelector<HTMLDivElement>(
      ".login-gate__stage-word",
    )!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lite = (navigator.hardwareConcurrency || 8) <= 4;
    const cx = canvas.getContext("2d");
    if (!cx) {
      word.classList.add("on");
      return;
    }
    let w = 0;
    let h = 0;
    let raf = 0;
    let disposed = false;
    const dpr = Math.min(window.devicePixelRatio || 1, lite ? 1 : 2);

    const size = () => {
      const r = canvas.getBoundingClientRect();
      w = r.width;
      h = r.height;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    size();
    const observer = new ResizeObserver(size);
    observer.observe(canvas);

    const NS = lite ? 7 : 13;
    const state = { conv: 0.3, glow: 0, flash: 0, px: 0, py: 0 };
    let mx = 0;
    let my = 0;
    const onPointer = (e: PointerEvent) => {
      mx = (e.clientX / window.innerWidth - 0.5) * 2;
      my = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    if (!reduce) {
      window.addEventListener("pointermove", onPointer, { passive: true });
    }

    const B = (
      p0: readonly [number, number],
      c1: readonly [number, number],
      c2: readonly [number, number],
      p1: readonly [number, number],
      t: number,
    ): [number, number] => {
      const u = 1 - t;
      return [
        u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p1[0],
        u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p1[1],
      ];
    };
    const NP: ReadonlyArray<readonly [number, number]> = [
      [0, 110], [0, 0], [24, 0], [76, 70], [76, 0], [100, 0], [100, 110], [76, 110],
      [24, 40], [24, 110], [0, 110],
    ];
    let NL = 0;
    for (let i = 1; i < NP.length; i++) {
      NL += Math.hypot(NP[i]![0] - NP[i - 1]![0], NP[i]![1] - NP[i - 1]![1]);
    }
    const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
    const t0 = performance.now();
    let wordShown = false;

    const draw = (T: number) => {
      cx.clearRect(0, 0, w, h);
      const s = Math.min(w / 250, h / 150) * (w < 500 ? 1.1 : 1);
      const ox = w / 2 - 50 * s + state.px * 10;
      const oy = h * 0.46 - 55 * s + state.py * 8;
      const X = (p: readonly [number, number]): [number, number] => [ox + p[0] * s, oy + p[1] * s];
      const introG = ease(T / 0.8) * (1 - ease((T - 2.2) / 0.8));
      const introN = ease((T - 0.3) / 1.3);
      const introS = ease((T - 1.2) / 1.0);
      if (introG > 0.01) {
        cx.save();
        cx.globalAlpha = introG * 0.55;
        cx.strokeStyle = "#7aa7ff";
        cx.lineWidth = 1;
        cx.setLineDash([5, 5]);
        cx.strokeRect(ox - 8 * s, oy - 8 * s, 116 * s, 126 * s);
        cx.beginPath();
        cx.moveTo(ox - 8 * s, oy - 8 * s);
        cx.lineTo(ox + 108 * s, oy + 118 * s);
        cx.moveTo(ox + 108 * s, oy - 8 * s);
        cx.lineTo(ox - 8 * s, oy + 118 * s);
        cx.moveTo(ox + 50 * s, oy - 12 * s);
        cx.lineTo(ox + 50 * s, oy + 122 * s);
        cx.stroke();
        cx.restore();
      }
      const glowA = 0.35 + state.glow * 0.65 + state.flash * 0.6;
      const gcol = state.glow > 1.5 ? "16,185,129" : "25,194,240";
      cx.save();
      cx.lineJoin = "round";
      const g = cx.createLinearGradient(ox, oy, ox + 100 * s, oy + 110 * s);
      g.addColorStop(0, "#0e3fae");
      g.addColorStop(1, "#14a3e0");
      const len = NL * s;
      cx.setLineDash([len * introN, len * 2]);
      cx.beginPath();
      NP.forEach((p, i) => {
        const q = X(p);
        if (i) {
          cx.lineTo(q[0], q[1]);
        } else {
          cx.moveTo(q[0], q[1]);
        }
      });
      if (!lite) {
        cx.shadowColor = `rgba(${gcol},${glowA})`;
        cx.shadowBlur = 18 + state.flash * 30;
      }
      cx.strokeStyle = g;
      cx.lineWidth = 2.6 * s * 0.9;
      cx.stroke();
      cx.restore();

      const m = 1.15 - 0.95 * state.conv;
      cx.save();
      for (let i = 0; i < NS; i++) {
        const t = (i - (NS - 1) / 2) / ((NS - 1) / 2);
        const a = Math.abs(t);
        const rot = (mx * 3 + Math.sin(T * 0.8 + i * 0.5) * 1.2) * (1 - state.conv * 0.6);
        const p0 = X([-26 + 12 * a - rot * 2, 4 + 30 * t * m]);
        const p1 = X([112 - 6 * a + rot * 2, 94 - 30 * t * m]);
        const c1 = X([30, 40 + 8 * t * m]);
        const c2 = X([70, 70 + 8 * t * m]);
        const grow = ease(introS * 1.2 - a * 0.2);
        if (grow <= 0) {
          continue;
        }
        const gr = cx.createLinearGradient(p0[0], p0[1], p1[0], p1[1]);
        gr.addColorStop(0, "rgba(47,107,255,.15)");
        gr.addColorStop(0.4, "rgba(24,200,255,.95)");
        gr.addColorStop(0.5, "rgba(127,233,255,1)");
        gr.addColorStop(0.62, "rgba(24,182,255,.95)");
        gr.addColorStop(1, "rgba(47,107,255,.15)");
        cx.beginPath();
        cx.moveTo(p0[0], p0[1]);
        for (let k = 1; k <= 28; k++) {
          const q = B(p0, c1, c2, p1, (grow * k) / 28);
          cx.lineTo(q[0], q[1]);
        }
        cx.strokeStyle = gr;
        cx.globalAlpha = (0.5 + 0.5 * (1 - a)) * (0.8 + 0.2 * Math.sin(T * 2.2 - i * 0.4));
        cx.lineWidth = (0.8 + 1.1 * (1 - a)) * s * 0.8 * (1 + state.conv * 0.4);
        cx.stroke();
        if (!lite && !reduce) {
          const pp = ((T * 0.35 + i * 0.11) % 1) * grow;
          const q = B(p0, c1, c2, p1, pp);
          cx.globalAlpha = 0.9;
          const rg = cx.createRadialGradient(q[0], q[1], 0, q[0], q[1], 7 * s * 0.5);
          rg.addColorStop(0, "rgba(220,250,255,1)");
          rg.addColorStop(1, "rgba(25,194,240,0)");
          cx.fillStyle = rg;
          cx.fillRect(q[0] - 8 * s, q[1] - 8 * s, 16 * s, 16 * s);
        }
      }
      cx.restore();

      const c = X([50, 56]);
      const cr = (16 + state.conv * 16 + state.flash * 60) * s * 0.5;
      const rg = cx.createRadialGradient(c[0], c[1], 0, c[0], c[1], cr * 2.2);
      rg.addColorStop(0, `rgba(190,244,255,${0.7 * introS})`);
      rg.addColorStop(0.4, `rgba(${gcol},${0.35 * introS})`);
      rg.addColorStop(1, `rgba(${gcol},0)`);
      cx.fillStyle = rg;
      cx.fillRect(c[0] - cr * 2.3, c[1] - cr * 2.3, cr * 4.6, cr * 4.6);

      if (T > 1.7 && !wordShown) {
        wordShown = true;
        word.classList.add("on", "glitch");
        window.setTimeout(() => word.classList.remove("glitch"), 700);
      }
    };

    const frame = (now: number) => {
      if (disposed) {
        return;
      }
      const T = (now - t0) / 1000;
      state.px = mx;
      state.py = my;
      draw(T);
      if (!reduce) {
        raf = requestAnimationFrame(frame);
      }
    };
    raf = requestAnimationFrame(frame);
    if (reduce) {
      // One representative frame: construction done, streaks settled.
      draw(9);
      word.classList.add("on");
    }

    onCleanup(() => {
      disposed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener("pointermove", onPointer);
    });
  };

  return (
    <div class="login-gate__stage" aria-hidden="true">
      <canvas ref={start} class="login-gate__stage-canvas" />
      <div class="login-gate__stage-word">
        <b data-t="NOXIL">NOXIL</b>
        <i>ELITE AI</i>
      </div>
    </div>
  );
}
