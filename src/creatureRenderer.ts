/**
 * creatureRenderer.ts — Canvas 2D layered rendering interfaces for Living World:
 * separates environment backdrop, creature animation poses, creature sprite rendering,
 * and interaction/environmental effects.
 */

import type { CreatureAnimState, CreatureDefinition, WorldEnvironmentSpec } from "./logic/creatureTypes.js";
import type { CreatureInstance } from "./logic/creatureState.js";

export interface CreatureVisualPose {
  dyFactor: number;
  scaleMul: number;
  rotationRad: number;
  shadowScale: number;
}

export interface WorldLayerRenderer {
  renderEnvironment(
    ctx: CanvasRenderingContext2D,
    spec: WorldEnvironmentSpec,
    width: number,
    height: number,
    nowMs: number,
    isEco: boolean,
  ): void;
  renderCreatures(
    ctx: CanvasRenderingContext2D,
    instances: readonly CreatureInstance[],
    defs: ReadonlyMap<string, CreatureDefinition>,
    width: number,
    height: number,
    nowMs: number,
    reducedMotion: boolean,
    isEco: boolean,
  ): void;
  preloadAssets(defs: readonly CreatureDefinition[]): void;
  dispose(): void;
}

/**
 * Pure state-to-pose mapping for Canvas 2D creature animation.
 */
export function computeCreaturePose(
  state: CreatureAnimState,
  elapsedMs: number,
  reducedMotion: boolean,
): CreatureVisualPose {
  if (reducedMotion) {
    const gentleScale = state === "react" || state === "interact" ? 1.06 : 1.0;
    return { dyFactor: 0, scaleMul: gentleScale, rotationRad: 0, shadowScale: 1 };
  }

  switch (state) {
    case "react":
    case "interact": {
      const hop = Math.sin(Math.min(1, elapsedMs / 450) * Math.PI);
      return {
        dyFactor: -0.18 * hop,
        scaleMul: 1 + 0.14 * hop,
        rotationRad: Math.sin(elapsedMs * 0.014) * 0.12 * (1 - Math.min(1, elapsedMs / 900)),
        shadowScale: 1 - 0.25 * hop,
      };
    }
    case "move": {
      const bob = Math.sin(elapsedMs * 0.01);
      return {
        dyFactor: -0.04 * Math.abs(bob),
        scaleMul: 1 + 0.02 * bob,
        rotationRad: bob * 0.05,
        shadowScale: 0.95,
      };
    }
    case "look":
      return {
        dyFactor: 0,
        scaleMul: 1.02,
        rotationRad: Math.sin(elapsedMs * 0.004) * 0.08,
        shadowScale: 1,
      };
    case "rest":
      return {
        dyFactor: 0.03,
        scaleMul: 0.97 + 0.02 * Math.sin(elapsedMs * 0.002),
        rotationRad: 0,
        shadowScale: 1.05,
      };
    default:
      return {
        dyFactor: 0,
        scaleMul: 1 + 0.025 * Math.sin(elapsedMs * 0.003),
        rotationRad: 0,
        shadowScale: 1,
      };
  }
}

export function createWorldLayerRenderer(): WorldLayerRenderer {
  const sprites = new Map<string, HTMLCanvasElement>();
  let disposed = false;

  function loadSvg(assetPath: string): void {
    if (sprites.has(assetPath) || typeof Image === "undefined") return;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (disposed) return;
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 256;
      const cx = c.getContext("2d");
      if (cx) {
        cx.drawImage(img, 0, 0, 256, 256);
        sprites.set(assetPath, c);
      }
    };
    img.src = assetPath;
  }

  return {
    preloadAssets(defs: readonly CreatureDefinition[]): void {
      for (const d of defs) loadSvg(d.artAsset);
    },

    renderEnvironment(ctx, spec, width, height, nowMs, isEco): void {
      const [r, g, b] = spec.backdropRgb;
      ctx.save();
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(0, 0, width, height);

      if (!isEco) {
        const pulse = 0.04 + 0.02 * Math.sin(nowMs * 0.001);
        ctx.fillStyle = `rgba(255,255,255,${pulse})`;
        ctx.beginPath();
        ctx.ellipse(width * 0.5, height * 0.35, width * 0.35, height * 0.22, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    },

    renderCreatures(ctx, instances, defs, width, height, nowMs, reducedMotion, isEco): void {
      const shortSide = Math.max(1, Math.min(width, height));
      for (const inst of instances) {
        if (!inst.alive || inst.alpha <= 0.01) continue;
        const def = defs.get(inst.defId);
        if (!def) continue;

        const pose = computeCreaturePose(inst.state, nowMs - inst.stateEnteredAtMs, reducedMotion);
        const baseSize = shortSide * def.sizeFactor * inst.scale;
        const size = baseSize * pose.scaleMul;
        const cx = inst.xNorm * width;
        const cy = inst.yNorm * height + pose.dyFactor * baseSize;

        ctx.save();
        ctx.globalAlpha = inst.alpha;

        // Soft ground/water contact shadow for dimensional depth (skipped in Eco Mode)
        if (!isEco) {
          ctx.fillStyle = "rgba(0,0,0,0.22)";
          ctx.beginPath();
          ctx.ellipse(
            cx,
            inst.yNorm * height + baseSize * 0.36,
            size * 0.32 * pose.shadowScale,
            size * 0.1 * pose.shadowScale,
            0,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }

        ctx.translate(cx, cy);
        ctx.rotate(pose.rotationRad);
        ctx.scale(inst.facing, 1);

        const sprite = sprites.get(def.artAsset);
        if (sprite) {
          ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
        } else {
          ctx.fillStyle = "rgba(125,211,252,0.75)";
          ctx.beginPath();
          ctx.arc(0, 0, size * 0.32, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    },

    dispose(): void {
      disposed = true;
      sprites.clear();
    },
  };
}
