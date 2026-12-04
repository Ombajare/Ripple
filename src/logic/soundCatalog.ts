/**
 * logic/soundCatalog.ts — Organized, honest Sound Catalog for My Pond Orchestra.
 *
 * Aggregates all Pond, Sky, and Underwater creature/environmental sounds from
 * `CREATURE_DEFINITIONS`, preserving natural recording availability, licensing
 * attribution metadata, and synthesized musical alternatives.
 */

import { CREATURE_DEFINITIONS } from "./creatureRegistry.js";
import type { WorldEnvironment } from "./creatureTypes.js";
import type { InstrumentId, SurpriseId } from "./instrumentMap.js";

export type OrchestraSoundMode = "natural" | "musical";

export interface SoundAttribution {
  credit: string;
  license: string;
  sourceUrl: string;
}

export interface OrchestraSoundEntry {
  id: string;
  displayName: string;
  sourceKind: "creature" | "environment";
  creatureId: string;
  world: WorldEnvironment;
  naturalAvailable: boolean;
  musicalAvailable: boolean;
  naturalAudioPath: string | null;
  musicalInstrument: InstrumentId;
  playfulVariations: readonly SurpriseId[];
  attribution: SoundAttribution | null;
  visualAsset: string;
  defaultPitchNorm: number;
}

const ATTRIBUTION_BY_ASSET_KEY: Readonly<Record<string, SoundAttribution>> = {
  frog_call: {
    credit: "WrS.tm.pl",
    license: "Public Domain",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Edible_frogs,_sounds._May._The_Village_of_Krzemienica,_%C5%81%C3%B3d%C5%BA_Voivodeship,_Poland.ogg",
  },
  duck_call: {
    credit: "Jonathon Jongsma",
    license: "CC BY-SA 3.0",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Anas_platyrhynchos_-_Mallard_-_XC62258.ogg",
  },
  fish_bubble: {
    credit: "stephan (PDSounds #397)",
    license: "Public Domain",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Water_bubbles_chortling.ogg",
  },
  turtle_splash: {
    credit: "gradha (PDSounds #775)",
    license: "Public Domain",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Bathtub_water_splashes.ogg",
  },
  bird_chirp: {
    credit: "jc (PDSounds #604)",
    license: "Public Domain",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Bird_singing.ogg",
  },
  owl_hoot: {
    credit: "British Library (W1CDR0001427 BD9)",
    license: "CC BY-SA 4.0",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Tawny_Owl_(Strix_aluco)_(W1CDR0001427_BD9).ogg",
  },
  dolphin_call: {
    credit: "Felix Blume",
    license: "CC0 1.0",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:161691_felixblume_dolphin-screaming-underwater-in-caribbean-sea-mexico.wav",
  },
  whale_song: {
    credit: "Stimpert A, Peavey L, Friedlaender A, Nowacek D",
    license: "CC BY 2.5",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Humpback-Whale-Song-and-Foraging-Behavior-on-an-Antarctic-Feeding-Ground-pone.0051214.s001.oga",
  },
  underwater_ambience: {
    credit: "Ludwig Berger",
    license: "CC BY-SA 4.0",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Ludwig_Berger_-_sound_recording_of_Morteratsch_Glacier_%28forms_of_minutiae%29.wav",
  },
};

const PITCH_SPREAD = [0.22, 0.36, 0.5, 0.64, 0.78, 0.88] as const;

export const ORCHESTRA_SOUND_CATALOG: readonly OrchestraSoundEntry[] = CREATURE_DEFINITIONS.map(
  (def, idx) => {
    const ref = def.audio.naturalCall;
    const naturalAvailable = ref.status === "available" && ref.plannedPath !== null;
    const isEnvironmental =
      def.audio.environmentalSound !== null && def.audio.environmentalSound === ref.assetKey;
    return {
      id: def.id,
      displayName: def.displayName,
      sourceKind: isEnvironmental ? "environment" : "creature",
      creatureId: def.id,
      world: def.environment,
      naturalAvailable,
      musicalAvailable: true,
      naturalAudioPath: naturalAvailable ? ref.plannedPath : null,
      musicalInstrument: def.audio.synthInstrument,
      playfulVariations: def.audio.playfulVariations,
      attribution: naturalAvailable ? (ATTRIBUTION_BY_ASSET_KEY[ref.assetKey] ?? null) : null,
      visualAsset: def.artAsset,
      defaultPitchNorm: PITCH_SPREAD[idx % PITCH_SPREAD.length]!,
    };
  },
);

const CATALOG_BY_ID = new Map<string, OrchestraSoundEntry>(
  ORCHESTRA_SOUND_CATALOG.map((e) => [e.id, e]),
);

export function getOrchestraSound(id: string): OrchestraSoundEntry | undefined {
  return CATALOG_BY_ID.get(id);
}

export function getOrchestraSoundsForWorld(world: WorldEnvironment): OrchestraSoundEntry[] {
  return ORCHESTRA_SOUND_CATALOG.filter((e) => e.world === world);
}

/**
 * Resolves the effective playback source for a sound entry given the requested mode.
 * Never claims a synthesized fallback is a natural recording.
 */
export function resolvePlaybackMode(
  entry: OrchestraSoundEntry,
  requestedMode: OrchestraSoundMode,
): "natural" | "musical" {
  if (requestedMode === "natural" && entry.naturalAvailable && entry.naturalAudioPath) {
    return "natural";
  }
  return "musical";
}
