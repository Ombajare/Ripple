/**
 * logic/creatureInteraction.ts — Pointer hit-testing, per-creature cooldowns,
 * and contextually appropriate nearby-creature reactions.
 */

import type { CreatureAnimState, CreatureDefinition } from "./creatureTypes.js";
import {
  PERSONALITY_PROFILES,
  transitionCreatureState,
  type CreatureInstance,
} from "./creatureState.js";

export interface CreatureInteractionResult {
  handled: boolean;
  target: CreatureInstance | null;
  targetDef: CreatureDefinition | null;
  newState: CreatureAnimState | null;
  mischievous: boolean;
  nearbyReactors: Array<{ instance: CreatureInstance; def: CreatureDefinition }>;
}

const MIN_TOUCH_RADIUS_PX = 22; // >= 44 px diameter touch target

/**
 * Finds the closest alive, non-leaving creature whose hit radius contains `(xNorm, yNorm)`.
 * Enforces a minimum 44 px touch target diameter on small screens and resolves overlaps
 * by choosing the creature whose center is nearest to the pointer.
 */
export function hitTestCreatures(
  instances: readonly CreatureInstance[],
  defs: ReadonlyMap<string, CreatureDefinition> | readonly CreatureDefinition[],
  xNorm: number,
  yNorm: number,
  canvasWidth: number,
  canvasHeight: number,
): CreatureInstance | null {
  const shortSide = Math.max(1, Math.min(canvasWidth, canvasHeight));
  const px = xNorm * canvasWidth;
  const py = yNorm * canvasHeight;

  const lookup = (id: string): CreatureDefinition | undefined =>
    Array.isArray(defs) ? defs.find((d) => d.id === id) : (defs as ReadonlyMap<string, CreatureDefinition>).get(id);

  let best: CreatureInstance | null = null;
  let bestDistSq = Infinity;

  for (const inst of instances) {
    if (!inst.alive || inst.state === "leave") continue;
    const def = lookup(inst.defId);
    if (!def) continue;

    const cx = inst.xNorm * canvasWidth;
    const cy = inst.yNorm * canvasHeight;
    const radiusPx = Math.max(
      MIN_TOUCH_RADIUS_PX,
      shortSide * def.sizeFactor * def.interaction.hitRadiusFactor,
    );
    const dx = px - cx;
    const dy = py - cy;
    const distSq = dx * dx + dy * dy;
    if (distSq <= radiusPx * radiusPx && distSq < bestDistSq) {
      bestDistSq = distSq;
      best = inst;
    }
  }

  return best;
}

/**
 * Triggers a personality-aware interaction on `targetId`, respecting cooldowns
 * and propagating optional contextual reactions to nearby creatures.
 */
export function interactWithCreature(
  instances: readonly CreatureInstance[],
  defs: ReadonlyMap<string, CreatureDefinition> | readonly CreatureDefinition[],
  targetId: string,
  nowMs: number,
  rng: () => number = Math.random,
): CreatureInteractionResult {
  const lookup = (id: string): CreatureDefinition | undefined =>
    Array.isArray(defs) ? defs.find((d) => d.id === id) : (defs as ReadonlyMap<string, CreatureDefinition>).get(id);

  const target = instances.find((i) => i.instanceId === targetId && i.alive) ?? null;
  const targetDef = target ? (lookup(target.defId) ?? null) : null;

  if (!target || !targetDef || target.state === "leave") {
    return {
      handled: false,
      target: null,
      targetDef: null,
      newState: null,
      mischievous: false,
      nearbyReactors: [],
    };
  }

  if (nowMs - target.lastInteractedAtMs < targetDef.interaction.cooldownMs) {
    return {
      handled: false,
      target,
      targetDef,
      newState: null,
      mischievous: false,
      nearbyReactors: [],
    };
  }

  target.lastInteractedAtMs = nowMs;
  const profile = PERSONALITY_PROFILES[targetDef.personality];
  const mischievous = rng() < profile.mischiefChance;

  let nextState: CreatureAnimState = targetDef.interaction.primaryResponse;
  if (targetDef.personality === "shy" && rng() < profile.shyRetreatChance) {
    nextState = targetDef.availableStates.includes("leave") ? "leave" : "react";
  }

  transitionCreatureState(target, targetDef, nextState, nowMs, rng);

  // Contextually appropriate nearby-creature reactions (never every creature blindly)
  const nearbyReactors: Array<{ instance: CreatureInstance; def: CreatureDefinition }> = [];
  const radius = targetDef.interaction.nearbyReactionRadiusNorm;
  for (const other of instances) {
    if (!other.alive || other.instanceId === target.instanceId || other.state === "leave") continue;
    const otherDef = lookup(other.defId);
    if (!otherDef) continue;
    const dist = Math.hypot(other.xNorm - target.xNorm, other.yNorm - target.yNorm);
    if (dist > radius) continue;

    const otherProfile = PERSONALITY_PROFILES[otherDef.personality];
    if (rng() < otherProfile.nearbyReactChance) {
      other.facing = target.xNorm >= other.xNorm ? 1 : -1;
      transitionCreatureState(other, otherDef, "look", nowMs, rng);
      nearbyReactors.push({ instance: other, def: otherDef });
    }
  }

  return {
    handled: true,
    target,
    targetDef,
    newState: nextState,
    mischievous,
    nearbyReactors,
  };
}
