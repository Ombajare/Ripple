import { describe, it, expect } from "vitest";
import { selectVoiceSlot, type VoiceSlotMeta } from "../src/logic/audioMath.js";

interface LegacySlot extends VoiceSlotMeta {
  nodes: { id: number } | null;
}

describe("Task A4 PIN — H3 stale onended marks newer voice dead", () => {
  it("reproduces H3: unconditional onended marks a stolen slot dead while the new voice is still sounding", () => {
    const MAX_VOICES = 24;
    const pool: LegacySlot[] = [];
    const soundingNodes = new Set<number>();

    function legacySpawn(id: number, bornAt: number): { slot: LegacySlot; onEnded: () => void } {
      const decision = selectVoiceSlot(pool, MAX_VOICES);
      let slot: LegacySlot;
      if (decision.kind === "reuse") {
        slot = pool[decision.index]!;
      } else if (decision.kind === "grow") {
        slot = { alive: false, bornAt: 0, nodes: null };
        pool.push(slot);
      } else {
        slot = pool[decision.index]!;
        slot.alive = false;
      }

      const nodes = { id };
      slot.nodes = nodes;
      slot.alive = true;
      slot.bornAt = bornAt;
      soundingNodes.add(id);

      // Legacy buggy onended: unconditionally clears slot.alive and slot.nodes
      const onEnded = () => {
        soundingNodes.delete(id);
        slot.alive = false;
        slot.nodes = null;
      };
      return { slot, onEnded };
    }

    // Fill all 24 slots
    const first = legacySpawn(0, 1);
    for (let i = 1; i < MAX_VOICES; i++) {
      legacySpawn(i, i + 1);
    }
    expect(pool.filter((v) => v.alive).length).toBe(24);

    // 25th voice steals slot 0 (replacing id=0 with id=24)
    legacySpawn(24, 25);
    expect(pool.filter((v) => v.alive).length).toBe(24);
    expect(pool[0]!.nodes?.id).toBe(24);

    // 60ms later, old voice id=0 finishes fade and fires stale onended
    first.onEnded();

    // Bug pinned: slot 0 is marked dead & nodes=null even though voice 24 is still sounding!
    expect(pool[0]!.alive).toBe(false);
    expect(pool[0]!.nodes).toBeNull();
    expect(pool.filter((v) => v.alive).length).toBe(23);
    expect(soundingNodes.size).toBe(24);
  });
});
