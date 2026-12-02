import { describe, it, expect } from "vitest";
import {
  selectVoiceSlot,
  activateVoiceSlot,
  releaseVoiceSlot,
  type ManagedVoiceSlot,
} from "../src/logic/audioMath.js";

interface MockNodes {
  id: number;
}

describe("Task A4 — H3 voice-pool generation counter prevents stale onended corruption", () => {
  it("ignores stale onended from an evicted voice and releases only when generation & nodes match", () => {
    const MAX_VOICES = 24;
    const pool: ManagedVoiceSlot<MockNodes>[] = [];
    const activeVoiceIds = new Set<number>();
    let birthSeq = 0;

    function spawn(id: number): () => void {
      const decision = selectVoiceSlot(pool, MAX_VOICES);
      let slot: ManagedVoiceSlot<MockNodes>;
      if (decision.kind === "reuse") {
        slot = pool[decision.index]!;
      } else if (decision.kind === "grow") {
        slot = { alive: false, bornAt: 0, generation: 0, nodes: null };
        pool.push(slot);
      } else {
        slot = pool[decision.index]!;
        if (slot.nodes) activeVoiceIds.delete(slot.nodes.id);
        slot.alive = false;
      }

      const nodes: MockNodes = { id };
      const gen = activateVoiceSlot(slot, nodes, ++birthSeq);
      activeVoiceIds.add(id);

      return () => {
        activeVoiceIds.delete(id);
        releaseVoiceSlot(slot, nodes, gen);
      };
    }

    // Fill 24 voices
    const end0 = spawn(0);
    for (let i = 1; i < MAX_VOICES; i++) {
      spawn(i);
    }
    expect(pool.filter((v) => v.alive).length).toBe(24);
    expect(activeVoiceIds.size).toBe(24);

    // 25th voice steals slot 0
    const end24 = spawn(24);
    expect(pool.filter((v) => v.alive).length).toBe(24);
    expect(pool[0]!.nodes?.id).toBe(24);
    expect(activeVoiceIds.size).toBe(24);

    // Stale onended from voice 0 fires 60ms later -> ignored!
    end0();
    expect(pool[0]!.alive).toBe(true);
    expect(pool[0]!.nodes?.id).toBe(24);
    expect(pool.filter((v) => v.alive).length).toBe(24);
    expect(activeVoiceIds.size).toBe(24);

    // Real onended from voice 24 fires -> clears slot cleanly
    end24();
    expect(pool[0]!.alive).toBe(false);
    expect(pool[0]!.nodes).toBeNull();
    expect(pool.filter((v) => v.alive).length).toBe(23);
    expect(activeVoiceIds.size).toBe(23);
  });

  it("keeps steady <= 24 live count across a simulated 10-second max-rate tap burst", () => {
    const MAX_VOICES = 24;
    const pool: ManagedVoiceSlot<MockNodes>[] = [];
    const scheduledEndEvents: Array<{ atMs: number; cb: () => void }> = [];
    const primarySounding = new Set<number>();
    let birthSeq = 0;

    for (let tMs = 0; tMs <= 10_000; tMs += 10) {
      // Flush any scheduled onended events due by tMs
      for (let i = scheduledEndEvents.length - 1; i >= 0; i--) {
        if (scheduledEndEvents[i]!.atMs <= tMs) {
          const ev = scheduledEndEvents.splice(i, 1)[0]!;
          ev.cb();
        }
      }

      const decision = selectVoiceSlot(pool, MAX_VOICES);
      let slot: ManagedVoiceSlot<MockNodes>;
      if (decision.kind === "reuse") {
        slot = pool[decision.index]!;
      } else if (decision.kind === "grow") {
        slot = { alive: false, bornAt: 0, generation: 0, nodes: null };
        pool.push(slot);
      } else {
        slot = pool[decision.index]!;
        if (slot.nodes) {
          primarySounding.delete(slot.nodes.id);
          // Steal fade stops old oscillator 60ms later (stale onended!)
          const oldNodes = slot.nodes;
          const oldGen = slot.generation;
          scheduledEndEvents.push({
            atMs: tMs + 60,
            cb: () => releaseVoiceSlot(slot, oldNodes, oldGen),
          });
        }
        slot.alive = false;
      }

      const id = ++birthSeq;
      const nodes: MockNodes = { id };
      const gen = activateVoiceSlot(slot, nodes, id);
      primarySounding.add(id);

      scheduledEndEvents.push({
        atMs: tMs + 1900,
        cb: () => {
          primarySounding.delete(id);
          releaseVoiceSlot(slot, nodes, gen);
        },
      });

      const liveCount = pool.filter((v) => v.alive).length;
      expect(liveCount).toBeLessThanOrEqual(MAX_VOICES);
      expect(liveCount).toBe(primarySounding.size);
    }

    // Drain remaining tails
    for (const ev of scheduledEndEvents) {
      ev.cb();
    }
    expect(pool.filter((v) => v.alive).length).toBe(0);
  });
});
