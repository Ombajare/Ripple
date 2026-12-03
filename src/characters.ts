/**
 * characters.ts — Cartoon character layer for the Kids Edition.
 *
 * Characters are drawn on their own transparent overlay canvas (cleared every frame),
 * because the main canvas never fully clears (its trail-fade would smear sprites).
 * The overlay ignores pointer events, so taps always reach the pond underneath.
 * The animation loop only runs while something is on screen.
 */

import { CONFIG } from "./config.js";
import { getPerformanceState, isReducedMotionActive } from "./renderer.js";
import {
  characterPose,
  createCharacterPool,
  type CharacterAnim,
  type CharacterSprite,
} from "./logic/characterPool.js";
import { CHARACTER_IDS, type CharacterId } from "./logic/instrumentMap.js";

/** Pixel size each SVG is rasterised to once at load. */
const SPRITE_PX = 384;

const FALLBACK_COLORS: Readonly<Record<CharacterId, string>> = {
  frog: "#5CCB6A",
  duck: "#FFD93B",
  fish: "#FF8A4C",
  turtle: "#E8A23A",
  ladybug: "#FF4D4D",
  butterfly: "#FF6FB5",
};

export interface CharacterLayer {
  spawn(kind: CharacterId, x: number, y: number, anim: CharacterAnim): void;
  dispose(): void;
}

interface Critter {
  /** Normalised position 0..1 */
  nx: number;
  ny: number;
  heading: number;
  speed: number;
  phase: number;
}

function loadSprite(id: CharacterId): Promise<HTMLCanvasElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = SPRITE_PX;
        c.height = SPRITE_PX;
        const cx = c.getContext("2d");
        if (!cx) {
          resolve(null);
          return;
        }
        cx.drawImage(img, 0, 0, SPRITE_PX, SPRITE_PX);
        resolve(c);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = `/characters/${id}.svg`;
  });
}

export function createCharacterLayer(main: HTMLCanvasElement): CharacterLayer {
  const layer = document.createElement("canvas");
  layer.id = "characters";
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText =
    "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;";
  main.after(layer);
  const ctx = layer.getContext("2d");

  const pool = createCharacterPool(CONFIG.kids.maxCharacters);
  const sprites = new Map<CharacterId, HTMLCanvasElement>();
  for (const id of CHARACTER_IDS) {
    void loadSprite(id).then((c) => {
      if (c) sprites.set(id, c);
    });
  }

  const critters: Critter[] = Array.from({ length: CONFIG.kids.ambientButterflies }, () => ({
    nx: Math.random(),
    ny: Math.random(),
    heading: Math.random() * Math.PI * 2,
    speed: 0.025 + Math.random() * 0.02,
    phase: Math.random() * Math.PI * 2,
  }));

  let rafId = 0;
  let running = false;
  let lastFrame = 0;
  let disposed = false;

  const ambientWanted = (): boolean =>
    critters.length > 0 &&
    sprites.has("butterfly") &&
    !isReducedMotionActive() &&
    !getPerformanceState().isLowDetail;

  function drawSprite(c: CanvasRenderingContext2D, s: CharacterSprite, now: number, short: number): void {
    const reduced = isReducedMotionActive();
    const pose = characterPose(now - s.bornAt, s.lifetimeMs, s.anim, reduced);
    if (pose.alpha <= 0.01) return;
    const base = short * CONFIG.kids.characterSizeFactor * s.scale;
    const size = base * pose.scale;
    const half = base * 0.55;
    const x = Math.max(half, Math.min(layer.width - half, s.x));
    const y = Math.max(half, Math.min(layer.height - half, s.y)) + pose.dy * base;

    c.save();
    c.globalAlpha = pose.alpha;
    c.translate(x, y);
    c.rotate(pose.rotation);
    c.scale(s.flip, 1);
    const img = sprites.get(s.kind);
    if (img) {
      c.drawImage(img, -size / 2, -size / 2, size, size);
    } else {
      // Simple friendly stand-in while (or if) the artwork can't load.
      c.fillStyle = FALLBACK_COLORS[s.kind];
      c.beginPath();
      c.arc(0, 0, size * 0.38, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#fff";
      c.beginPath();
      c.arc(-size * 0.13, -size * 0.08, size * 0.09, 0, Math.PI * 2);
      c.arc(size * 0.13, -size * 0.08, size * 0.09, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#24243A";
      c.beginPath();
      c.arc(-size * 0.12, -size * 0.07, size * 0.045, 0, Math.PI * 2);
      c.arc(size * 0.14, -size * 0.07, size * 0.045, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }

  function drawCritters(c: CanvasRenderingContext2D, now: number, dtS: number, short: number): void {
    const img = sprites.get("butterfly");
    if (!img) return;
    const size = short * 0.075;
    for (const k of critters) {
      k.heading += (Math.random() - 0.5) * 1.6 * dtS;
      k.nx += Math.cos(k.heading) * k.speed * dtS;
      k.ny += Math.sin(k.heading) * k.speed * dtS;
      if (k.nx < -0.05) k.nx = 1.05;
      else if (k.nx > 1.05) k.nx = -0.05;
      if (k.ny < -0.05) k.ny = 1.05;
      else if (k.ny > 1.05) k.ny = -0.05;

      const flutter = 0.55 + 0.45 * Math.abs(Math.sin(now * 0.011 + k.phase));
      c.save();
      c.globalAlpha = 0.9;
      c.translate(k.nx * layer.width, k.ny * layer.height);
      c.rotate(k.heading + Math.PI / 2);
      c.scale(flutter, 1);
      c.drawImage(img, -size / 2, -size / 2, size, size);
      c.restore();
    }
  }

  function frame(now: number): void {
    rafId = 0;
    if (disposed || !ctx) return;
    if (layer.width !== main.width || layer.height !== main.height) {
      layer.width = main.width;
      layer.height = main.height;
    }
    const dtS = lastFrame === 0 ? 0.016 : Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;

    pool.setCapacity(
      getPerformanceState().isLowDetail ? CONFIG.kids.ecoMaxCharacters : CONFIG.kids.maxCharacters,
    );
    pool.update(now);

    ctx.clearRect(0, 0, layer.width, layer.height);
    const short = Math.min(layer.width, layer.height);
    const ambient = ambientWanted();
    if (ambient) drawCritters(ctx, now, dtS, short);
    pool.forEachAlive((s) => drawSprite(ctx, s, now, short));

    if (pool.liveCount() > 0 || ambient) {
      rafId = requestAnimationFrame(frame);
    } else {
      running = false;
      lastFrame = 0;
    }
  }

  function start(): void {
    if (running || disposed) return;
    running = true;
    rafId = requestAnimationFrame(frame);
  }

  // Ambient butterflies may become wanted later (artwork finished loading, motion setting changed).
  const watchdog = window.setInterval(() => {
    if (!running && ambientWanted()) start();
  }, 1500);

  return {
    spawn(kind: CharacterId, x: number, y: number, anim: CharacterAnim): void {
      pool.spawn(
        { kind, anim, x, y, scale: anim === "peek" ? 0.85 : 1, flip: Math.random() < 0.5 ? 1 : -1 },
        performance.now(),
      );
      start();
    },
    dispose(): void {
      disposed = true;
      window.clearInterval(watchdog);
      if (rafId) cancelAnimationFrame(rafId);
      pool.clear();
      layer.remove();
    },
  };
}
