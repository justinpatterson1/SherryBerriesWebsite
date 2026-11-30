"use client";

import { useEffect, useRef } from "react";

type Sprig = {
  x: number;
  y: number;
  size: number; // drawn width/height, px
  vy: number; // fall speed, px per frame at 60fps
  drift: number; // sideways sway amplitude
  phase: number; // where in the sway cycle it starts
  angle: number; // current rotation, radians
  spin: number; // rotation per frame
  alpha: number;
};

// Sprigs are much bigger than snowflakes, so far fewer fill the screen.
function sprigCount(width: number): number {
  if (width < 640) return 12;
  if (width < 1080) return 20;
  return 30;
}

function makeSprig(width: number, height: number, anywhere: boolean): Sprig {
  const size = 18 + Math.random() * 16;
  return {
    x: Math.random() * width,
    // New sprigs start just above the top; the first batch is scattered over
    // the whole screen so the effect doesn't begin with an empty band.
    y: anywhere ? Math.random() * height : -size,
    size,
    // Bigger sprigs fall faster, which reads as depth.
    vy: 0.3 + size * 0.02 + Math.random() * 0.3,
    drift: 0.4 + Math.random() * 0.8,
    phase: Math.random() * Math.PI * 2,
    angle: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 0.02,
    alpha: 0.75 + Math.random() * 0.25,
  };
}

const SPRITE = 64; // sprite drawn on a 64×64 grid, then scaled per sprig

/**
 * One mistletoe sprig, drawn once to an offscreen canvas and reused by every
 * sprig: painting paths 30 times a frame costs far more than one image copy.
 */
function drawSprite(scale: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = SPRITE * scale;
  const ctx = c.getContext("2d")!;
  ctx.scale(scale, scale);

  // Stem
  ctx.strokeStyle = "#5c7a3a";
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(32, 58);
  ctx.quadraticCurveTo(31, 44, 32, 34);
  ctx.stroke();

  // Two leaves, mirrored, fanning up and out from the top of the stem.
  const leaf = (angle: number) => {
    ctx.save();
    ctx.translate(32, 34);
    ctx.rotate(angle);
    const g = ctx.createLinearGradient(0, 0, 0, -26);
    g.addColorStop(0, "#4f7a2c");
    g.addColorStop(1, "#86b04a");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(9, -6, 8, -22, 0, -28);
    ctx.bezierCurveTo(-8, -22, -9, -6, 0, 0);
    ctx.fill();
    // Midrib
    ctx.strokeStyle = "rgba(40, 70, 20, 0.55)";
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(0, -2);
    ctx.lineTo(0, -24);
    ctx.stroke();
    ctx.restore();
  };
  leaf(-0.75);
  leaf(0.75);

  // Glossy red berries clustered where the leaves meet: a highlight up-left
  // fading to deep red, with a dark rim so they read on both themes.
  const berry = (x: number, y: number, r: number) => {
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
    g.addColorStop(0, "#ff6b6b");
    g.addColorStop(0.55, "#d81e2c");
    g.addColorStop(1, "#9e0f1c");
    ctx.fillStyle = g;
    ctx.strokeStyle = "rgba(110, 10, 20, 0.6)";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  };
  berry(28.5, 34, 4);
  berry(35.5, 34.5, 4);
  berry(32, 29.5, 4);

  return c;
}

/** Falling mistletoe over the page. Purely decorative: no pointer events, hidden from screen readers. */
export function MistletoeFall() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let width = 0;
    let height = 0;
    let sprigs: Sprig[] = [];
    let sprite: HTMLCanvasElement | null = null;
    let frame = 0;
    let last = performance.now();

    const resize = () => {
      // Capped at 2x: a 3x phone screen would triple the pixels for no
      // visible gain at this size.
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Sharp at the largest sprig size on this screen.
      sprite = drawSprite(dpr * 0.6);

      const target = sprigCount(width);
      if (sprigs.length === 0) {
        sprigs = Array.from({ length: target }, () => makeSprig(width, height, true));
      } else if (sprigs.length > target) {
        sprigs.length = target;
      } else {
        while (sprigs.length < target) sprigs.push(makeSprig(width, height, true));
      }
    };

    const draw = (now: number) => {
      // Scale movement by real elapsed time so sprigs fall at the same speed
      // on 60Hz and 120Hz screens. Clamped so a long stall (tab switch, slow
      // frame) doesn't teleport every sprig.
      const step = Math.min((now - last) / 16.67, 3);
      last = now;

      ctx.clearRect(0, 0, width, height);
      for (const s of sprigs) {
        s.y += s.vy * step;
        s.phase += 0.012 * step;
        s.angle += s.spin * step;
        const x = s.x + Math.sin(s.phase) * s.drift * 14;

        if (s.y - s.size > height) Object.assign(s, makeSprig(width, height, false));

        ctx.save();
        ctx.globalAlpha = s.alpha;
        ctx.translate(x, s.y);
        // A gentle rock on top of the slow spin, like a leaf on the wind.
        ctx.rotate(s.angle + Math.sin(s.phase * 1.7) * 0.25);
        ctx.drawImage(sprite!, -s.size / 2, -s.size / 2, s.size, s.size);
        ctx.restore();
      }
      frame = requestAnimationFrame(draw);
    };

    // Stop drawing while the tab is in the background; resume on return.
    const onVisibility = () => {
      cancelAnimationFrame(frame);
      if (!document.hidden) {
        last = performance.now();
        frame = requestAnimationFrame(draw);
      }
    };

    resize();
    frame = requestAnimationFrame(draw);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none z-40"
    />
  );
}
