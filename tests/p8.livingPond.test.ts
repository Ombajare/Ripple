// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { createPondEnvironment } from "../src/logic/pondEnvironment.js";
import { createLivingPond } from "../src/livingPond.js";

describe("Phase 8 — Living Pond World", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("reacts to water disturbances, butterfly flower blooms, and Eco/Reduced Motion limits", () => {
    const env = createPondEnvironment(() => 0.5);
    const pad1 = env.lilyPads[0]!;
    expect(pad1.bobEnergy).toBe(0);

    env.reactToDisturbance(pad1.xNorm, pad1.yNorm, 1.0);
    expect(pad1.bobEnergy).toBeGreaterThan(0);

    // Butterfly near flower blooms it
    env.notifyButterflyNear(pad1.xNorm, pad1.yNorm);
    expect(pad1.flowerBloom).toBeGreaterThan(0);

    // Eco mode caps active bubbles to 8
    env.spawnBubble(0.5, 0.5, 20, true, false);
    const aliveEco = env.bubbles.filter((b) => b.alive).length;
    expect(aliveEco).toBeLessThanOrEqual(8);

    // Reduced motion keeps floating leaves stationary
    const leafXBefore = env.leaves[0]!.xNorm;
    env.step(0.5, true);
    expect(env.leaves[0]!.xNorm).toBe(leafXBefore);
  });

  it("mounts #living-pond, handles creature tap interaction, water ripple notifications, and cleans up", () => {
    const main = document.createElement("canvas");
    main.width = 800;
    main.height = 600;
    document.body.appendChild(main);

    const pond = createLivingPond(main, () => 0.5);
    const overlay = document.getElementById("living-pond");
    expect(overlay).not.toBeNull();
    expect(overlay!.style.pointerEvents).toBe("none");

    const alive = pond.population.getAliveInstances();
    expect(alive.length).toBeGreaterThan(0);

    // Tap directly on the first living creature
    const c0 = alive[0]!;
    const hitPing = pond.tryInteractAt(c0.xNorm, c0.yNorm, 800, 600, 1000, false);
    expect(hitPing).not.toBeNull();
    expect(c0.state === "interact" || c0.state === "react" || c0.state === "leave").toBe(true);

    // Immediate repeat within cooldown returns null
    const cooldownPing = pond.tryInteractAt(c0.xNorm, c0.yNorm, 800, 600, 1050, false);
    expect(cooldownPing).toBeNull();

    // Open water notification nudges nearby lily pads & spawns bubbles
    pond.notifyWaterRipple(pond.env.lilyPads[0]!.xNorm, pond.env.lilyPads[0]!.yNorm, 1200);
    expect(pond.env.lilyPads[0]!.bobEnergy).toBeGreaterThan(0);

    pond.dispose();
    expect(document.getElementById("living-pond")).toBeNull();
  });
});
