/**
 * logic/creatureTypes.ts — Typed, data-driven Creature Engine & World Environment
 * definitions for Ripple — A Living Musical World.
 *
 * Pure types and validation helpers; independent of Canvas, DOM, and Web Audio.
 */

import type { InstrumentId, SurpriseId } from "./instrumentMap.js";

export type WorldEnvironment = "pond" | "sky" | "underwater";

export type CreaturePersonality =
  | "curious"
  | "playful"
  | "shy"
  | "calm"
  | "mischievous";

export type CreatureAnimState =
  | "idle"
  | "look"
  | "move"
  | "react"
  | "interact"
  | "rest"
  | "enter"
  | "leave";

export interface CreatureAudioAssetRef {
  /** Logical key in AUDIO_ASSET_MANIFEST (never an unverified file claim). */
  assetKey: string;
  /** Expected relative path once recorded/licensed, or null if synth-only. */
  plannedPath: string | null;
  status: "available" | "missing";
}

export interface CreatureDefinition {
  id: string;
  displayName: string;
  environment: WorldEnvironment;
  artAsset: string;
  sizeFactor: number;
  personality: CreaturePersonality;
  availableStates: readonly CreatureAnimState[];
  idle: {
    minDurationMs: number;
    maxDurationMs: number;
    restWeight: number;
    lookWeight: number;
  };
  movement: {
    canMove: boolean;
    speedNormPerSec: number;
    wanderRadiusNorm: number;
  };
  interaction: {
    cooldownMs: number;
    hitRadiusFactor: number;
    primaryResponse: "react" | "interact";
    nearbyReactionRadiusNorm: number;
    visualEffect: "ripple" | "sparkle" | "splash" | "flutter";
  };
  audio: {
    naturalCall: CreatureAudioAssetRef;
    synthInstrument: InstrumentId;
    playfulVariations: readonly SurpriseId[];
    secondarySound: string | null;
    environmentalSound: string | null;
    minIntervalMs: number;
  };
  appearance: {
    onStartup: boolean;
    naturalEntryWeight: number;
    eventTriggeredOnly: boolean;
    minStayMs: number;
    maxStayMs: number;
    spawnZones: readonly { xMin: number; xMax: number; yMin: number; yMax: number }[];
  };
}

export interface WorldEnvironmentSpec {
  id: WorldEnvironment;
  displayName: string;
  backdropRgb: readonly [number, number, number];
  maxCreatures: number;
  ecoMaxCreatures: number;
  ambientEffect: "water_shimmer" | "cloud_drift" | "caustics";
}

export function validateCreatureDefinition(def: CreatureDefinition): boolean {
  if (!def.id || !def.displayName || !def.artAsset) return false;
  if (def.sizeFactor <= 0 || def.interaction.cooldownMs < 0) return false;
  if (def.availableStates.length === 0) return false;
  if (def.appearance.spawnZones.length === 0) return false;
  return true;
}

export function getCreaturesForEnvironment(
  defs: readonly CreatureDefinition[],
  env: WorldEnvironment,
): CreatureDefinition[] {
  return defs.filter((d) => d.environment === env && validateCreatureDefinition(d));
}
