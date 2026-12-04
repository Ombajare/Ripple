/**
 * logic/creatureState.ts — Pure personality-driven state machine, movement,
 * and deterministic appearance/disappearance lifecycle for Living World creatures.
 */

import type {
  CreatureAnimState,
  CreatureDefinition,
  CreaturePersonality,
  WorldEnvironment,
} from "./creatureTypes.js";
import { getCreaturesForEnvironment } from "./creatureTypes.js";
import { WORLD_ENVIRONMENTS } from "./creatureRegistry.js";

export interface PersonalityProfile {
  lookBias: number;
  moveBias: number;
  restBias: number;
  speedMul: number;
  shyRetreatChance: number;
  mischiefChance: number;
  nearbyReactChance: number;
}

export const PERSONALITY_PROFILES: Readonly<Record<CreaturePersonality, PersonalityProfile>> = {
  curious: {
    lookBias: 0.45,
    moveBias: 0.35,
    restBias: 0.2,
    speedMul: 1.05,
    shyRetreatChance: 0,
    mischiefChance: 0.05,
    nearbyReactChance: 0.75,
  },
  playful: {
    lookBias: 0.25,
    moveBias: 0.55,
    restBias: 0.2,
    speedMul: 1.25,
    shyRetreatChance: 0,
    mischiefChance: 0.15,
    nearbyReactChance: 0.8,
  },
  shy: {
    lookBias: 0.35,
    moveBias: 0.15,
    restBias: 0.5,
    speedMul: 0.75,
    shyRetreatChance: 0.45,
    mischiefChance: 0,
    nearbyReactChance: 0.55,
  },
  calm: {
    lookBias: 0.25,
    moveBias: 0.25,
    restBias: 0.5,
    speedMul: 0.65,
    shyRetreatChance: 0,
    mischiefChance: 0,
    nearbyReactChance: 0.25,
  },
  mischievous: {
    lookBias: 0.3,
    moveBias: 0.5,
    restBias: 0.2,
    speedMul: 1.2,
    shyRetreatChance: 0,
    mischiefChance: 0.35,
    nearbyReactChance: 0.6,
  },
};

export interface CreatureInstance {
  instanceId: string;
  defId: string;
  xNorm: number;
  yNorm: number;
  targetXNorm: number;
  targetYNorm: number;
  state: CreatureAnimState;
  stateEnteredAtMs: number;
  nextDecisionAtMs: number;
  leaveAtMs: number;
  lastInteractedAtMs: number;
  facing: 1 | -1;
  alpha: number;
  scale: number;
  alive: boolean;
}

const REACTION_DURATION_MS = 900;
const ENTER_FADE_MS = 600;
const LEAVE_FADE_MS = 650;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

export function pickSpawnPoint(
  def: CreatureDefinition,
  rng: () => number,
): { xNorm: number; yNorm: number } {
  const zones = def.appearance.spawnZones;
  const zone = zones[Math.min(zones.length - 1, Math.floor(rng() * zones.length))]!;
  return {
    xNorm: zone.xMin + rng() * (zone.xMax - zone.xMin),
    yNorm: zone.yMin + rng() * (zone.yMax - zone.yMin),
  };
}

export function transitionCreatureState(
  inst: CreatureInstance,
  def: CreatureDefinition,
  nextState: CreatureAnimState,
  nowMs: number,
  rng: () => number = Math.random,
): boolean {
  if (!inst.alive) return false;
  if (!def.availableStates.includes(nextState)) return false;
  // Once leaving, do not interrupt fade-out with idle/react transitions.
  if (inst.state === "leave" && nextState !== "enter") return false;

  inst.state = nextState;
  inst.stateEnteredAtMs = nowMs;

  if (nextState === "react" || nextState === "interact") {
    inst.nextDecisionAtMs = nowMs + REACTION_DURATION_MS;
  } else if (nextState === "enter") {
    inst.nextDecisionAtMs = nowMs + ENTER_FADE_MS;
  } else if (nextState === "leave") {
    inst.nextDecisionAtMs = nowMs + LEAVE_FADE_MS;
  } else {
    const span = Math.max(100, def.idle.maxDurationMs - def.idle.minDurationMs);
    inst.nextDecisionAtMs = nowMs + def.idle.minDurationMs + rng() * span;
  }

  return true;
}

export function stepCreatureBehaviour(
  inst: CreatureInstance,
  def: CreatureDefinition,
  nowMs: number,
  dtS: number,
  rng: () => number = Math.random,
): void {
  if (!inst.alive) return;
  const elapsed = Math.max(0, nowMs - inst.stateEnteredAtMs);
  const profile = PERSONALITY_PROFILES[def.personality];

  if (inst.state === "enter") {
    inst.alpha = clamp01(elapsed / ENTER_FADE_MS);
    if (elapsed >= ENTER_FADE_MS) {
      inst.alpha = 1;
      transitionCreatureState(inst, def, "idle", nowMs, rng);
    }
    return;
  }

  if (inst.state === "leave") {
    inst.alpha = clamp01(1 - elapsed / LEAVE_FADE_MS);
    if (elapsed >= LEAVE_FADE_MS) {
      inst.alpha = 0;
      inst.alive = false;
    }
    return;
  }

  // Natural departure once stay duration expires
  if (nowMs >= inst.leaveAtMs && inst.state !== "react" && inst.state !== "interact") {
    transitionCreatureState(inst, def, "leave", nowMs, rng);
    return;
  }

  if (inst.state === "move" && def.movement.canMove) {
    const dx = inst.targetXNorm - inst.xNorm;
    const dy = inst.targetYNorm - inst.yNorm;
    const dist = Math.hypot(dx, dy);
    const stepDist = def.movement.speedNormPerSec * profile.speedMul * dtS;
    if (dist <= stepDist || dist < 0.005) {
      inst.xNorm = inst.targetXNorm;
      inst.yNorm = inst.targetYNorm;
      transitionCreatureState(inst, def, "idle", nowMs, rng);
    } else {
      inst.xNorm = clamp01(inst.xNorm + (dx / dist) * stepDist);
      inst.yNorm = clamp01(inst.yNorm + (dy / dist) * stepDist);
      if (Math.abs(dx) > 0.002) inst.facing = dx >= 0 ? 1 : -1;
    }
  }

  if (nowMs < inst.nextDecisionAtMs) return;

  // Pick next calm/idle/look/move/rest state driven by personality weights
  if (inst.state === "react" || inst.state === "interact") {
    transitionCreatureState(inst, def, "idle", nowMs, rng);
    return;
  }

  const r = rng();
  if (r < profile.restBias && def.availableStates.includes("rest")) {
    transitionCreatureState(inst, def, "rest", nowMs, rng);
  } else if (r < profile.restBias + profile.lookBias && def.availableStates.includes("look")) {
    inst.facing = rng() < 0.5 ? 1 : -1;
    transitionCreatureState(inst, def, "look", nowMs, rng);
  } else if (def.movement.canMove && def.availableStates.includes("move")) {
    const angle = rng() * Math.PI * 2;
    const rad = def.movement.wanderRadiusNorm * (0.4 + rng() * 0.6);
    const zone = def.appearance.spawnZones[0]!;
    inst.targetXNorm = Math.max(zone.xMin, Math.min(zone.xMax, inst.xNorm + Math.cos(angle) * rad));
    inst.targetYNorm = Math.max(zone.yMin, Math.min(zone.yMax, inst.yNorm + Math.sin(angle) * rad));
    transitionCreatureState(inst, def, "move", nowMs, rng);
  } else {
    transitionCreatureState(inst, def, "idle", nowMs, rng);
  }
}

export function createWorldPopulationManager(
  environment: WorldEnvironment,
  definitions: readonly CreatureDefinition[],
  rng: () => number = Math.random,
) {
  const envDefs = getCreaturesForEnvironment(definitions, environment);
  const envSpec = WORLD_ENVIRONMENTS[environment];
  const instances: CreatureInstance[] = [];
  let seq = 0;
  let ecoMode = false;
  let nextNaturalEntryAtMs = 0;

  function cap(): number {
    return ecoMode ? envSpec.ecoMaxCreatures : envSpec.maxCreatures;
  }

  function spawnDefinition(def: CreatureDefinition, nowMs: number, immediate: boolean): CreatureInstance | null {
    if (instances.filter((i) => i.alive).length >= cap()) return null;
    const pt = pickSpawnPoint(def, rng);
    const staySpan = Math.max(1000, def.appearance.maxStayMs - def.appearance.minStayMs);
    const stayMs = def.appearance.minStayMs + rng() * staySpan;
    const inst: CreatureInstance = {
      instanceId: `${def.id}_${++seq}`,
      defId: def.id,
      xNorm: pt.xNorm,
      yNorm: pt.yNorm,
      targetXNorm: pt.xNorm,
      targetYNorm: pt.yNorm,
      state: immediate ? "idle" : "enter",
      stateEnteredAtMs: nowMs,
      nextDecisionAtMs: nowMs + (immediate ? def.idle.minDurationMs : ENTER_FADE_MS),
      leaveAtMs: nowMs + stayMs,
      lastInteractedAtMs: -Infinity,
      facing: rng() < 0.5 ? 1 : -1,
      alpha: immediate ? 1 : 0,
      scale: 1,
      alive: true,
    };
    instances.push(inst);
    return inst;
  }

  return {
    initStartup(nowMs: number): CreatureInstance[] {
      instances.length = 0;
      for (const def of envDefs) {
        if (def.appearance.onStartup) {
          spawnDefinition(def, nowMs, true);
        }
      }
      nextNaturalEntryAtMs = nowMs + 4500 + rng() * 4500;
      return instances.slice();
    },

    setEcoMode(isEco: boolean): void {
      ecoMode = isEco;
    },

    getMaxSimultaneous(): number {
      return cap();
    },

    getAliveInstances(): CreatureInstance[] {
      return instances.filter((i) => i.alive);
    },

    getDefinition(defId: string): CreatureDefinition | undefined {
      return envDefs.find((d) => d.id === defId);
    },

    triggerEventAppearance(defId: string, nowMs: number): CreatureInstance | null {
      const def = envDefs.find((d) => d.id === defId);
      if (!def) return null;
      return spawnDefinition(def, nowMs, false);
    },

    step(nowMs: number, dtS: number): void {
      for (let i = instances.length - 1; i >= 0; i--) {
        const inst = instances[i]!;
        const def = envDefs.find((d) => d.id === inst.defId);
        if (!def) {
          instances.splice(i, 1);
          continue;
        }
        stepCreatureBehaviour(inst, def, nowMs, dtS, rng);
        if (!inst.alive) {
          instances.splice(i, 1);
        }
      }

      // Occasional believable natural entry when below capacity
      if (nowMs >= nextNaturalEntryAtMs) {
        nextNaturalEntryAtMs = nowMs + 6000 + rng() * 8000;
        if (instances.length < cap()) {
          const activeDefIds = new Set(instances.map((i) => i.defId));
          const candidates = envDefs.filter(
            (d) => !d.appearance.eventTriggeredOnly && !activeDefIds.has(d.id),
          );
          if (candidates.length > 0) {
            const chosen = candidates[Math.min(candidates.length - 1, Math.floor(rng() * candidates.length))]!;
            spawnDefinition(chosen, nowMs, false);
          }
        }
      }
    },
  };
}
