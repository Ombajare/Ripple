// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { getCreaturesForEnvironment, validateCreatureDefinition } from "../src/logic/creatureTypes.js";
import { CREATURE_AUDIO_MANIFEST, CREATURE_DEFINITIONS, WORLD_ENVIRONMENTS } from "../src/logic/creatureRegistry.js";
import { createUnderwaterEnvironment } from "../src/logic/underwaterEnvironment.js";
import { createUnderwaterWorld } from "../src/underwaterWorld.js";
import { createCreatureAudioAdapter } from "../src/creatureAudio.js";
import { sanitizeKidsSettings } from "../src/kidsSettings.js";

describe("Phase 10 — Underwater Living World", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("configures Underwater environment spec and defines 5 valid Underwater creatures", () => {
    expect(WORLD_ENVIRONMENTS.underwater.id).toBe("underwater");
    expect(WORLD_ENVIRONMENTS.underwater.ambientEffect).toBe("caustics");

    const underwater = getCreaturesForEnvironment(CREATURE_DEFINITIONS, "underwater");
    expect(underwater.map((c) => c.id)).toEqual([
      "underwater_clownfish",
      "underwater_dolphin",
      "underwater_whale",
      "underwater_octopus",
      "underwater_seahorse",
    ]);
    for (const def of underwater) {
      expect(validateCreatureDefinition(def)).toBe(true);
    }
    expect(sanitizeKidsSettings({ world: "underwater" }).world).toBe("underwater");
  });

  it("drives coral, seaweed, particles, bubbles, and Eco / Reduced Motion limits", () => {
    const env = createUnderwaterEnvironment(() => 0.5);
    expect(env.corals.length).toBe(3);
    expect(env.seaweeds.length).toBe(4);
    expect(env.getMaxParticles(false)).toBe(18);
    expect(env.getMaxParticles(true)).toBe(6);
    expect(env.getMaxBubbles(false)).toBe(24);
    expect(env.getMaxBubbles(true)).toBe(8);

    // Disturbing water near first coral boosts sway & glow
    const c0 = env.corals[0]!;
    env.disturbWater(c0.xNorm, c0.yNorm, 1.0);
    expect(c0.swayEnergy).toBeGreaterThan(0);
    expect(c0.glowEnergy).toBeGreaterThan(0);
    expect(env.getCurrentPulse()).toBeGreaterThan(0);

    // Reduced motion keeps particles stationary
    const pxBefore = env.particles[0]!.xNorm;
    const pyBefore = env.particles[0]!.yNorm;
    env.step(0.5, false, true);
    expect(env.particles[0]!.xNorm).toBe(pxBefore);
    expect(env.particles[0]!.yNorm).toBe(pyBefore);
  });

  it("mounts #underwater-world, handles creature taps & Octopus sparkle, and disposes cleanly", () => {
    const main = document.createElement("canvas");
    main.width = 800;
    main.height = 600;
    document.body.appendChild(main);

    const uw = createUnderwaterWorld(main, () => 0.5);
    expect(document.getElementById("underwater-world")).not.toBeNull();

    const alive = uw.population.getAliveInstances();
    expect(alive.length).toBe(3); // Clownfish, Dolphin, Octopus on startup

    const octopus = alive.find((c) => c.defId === "underwater_octopus")!;
    expect(octopus).toBeDefined();
    const ping = uw.tryInteractAt(octopus.xNorm, octopus.yNorm, 800, 600, 1000, false);
    expect(ping).not.toBeNull();
    expect(octopus.state === "interact" || octopus.state === "react").toBe(true);
    expect(uw.env.bubbles.some((b) => b.alive && b.tint === "sparkle")).toBe(true);

    // Pause / resume (bedtime) and visibilitychange (hidden-tab)
    uw.setPaused(true);
    uw.setPaused(false);

    uw.dispose();
    expect(document.getElementById("underwater-world")).toBeNull();
  });

  it("maps available underwater recordings and falls back cleanly for missing seahorse_chime", () => {
    expect(CREATURE_AUDIO_MANIFEST.dolphin_call?.status).toBe("available");
    expect(CREATURE_AUDIO_MANIFEST.whale_song?.status).toBe("available");
    expect(CREATURE_AUDIO_MANIFEST.underwater_ambience?.status).toBe("available");
    expect(CREATURE_AUDIO_MANIFEST.seahorse_chime?.status).toBe("missing");

    const fetcher = vi.fn(async () => new Response(new ArrayBuffer(0), { status: 200 }));
    const adapter = createCreatureAudioAdapter({ fetcher });
    const seahorse = CREATURE_DEFINITIONS.find((d) => d.id === "underwater_seahorse")!;
    adapter.preload([seahorse]);
    expect(fetcher).not.toHaveBeenCalled();
    adapter.dispose();
  });

  it("switches cleanly between Pond, Sky, and Underwater without duplicate canvases", async () => {
    document.body.innerHTML = `
      <canvas id="canvas" width="800" height="600"></canvas>
      <div id="hud">
        <div id="group-world">
          <button type="button" data-world="pond"></button>
          <button type="button" data-world="sky"></button>
          <button type="button" data-world="underwater"></button>
        </div>
      </div>
    `;
    const main = document.getElementById("canvas") as HTMLCanvasElement;
    const { initKids } = await import("../src/kids.js");
    const ctrl = initKids(main);

    await vi.waitFor(() => expect(document.getElementById("living-pond")).not.toBeNull());

    (document.querySelector('[data-world="sky"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(document.getElementById("sky-world")).not.toBeNull());
    expect(document.getElementById("living-pond")).toBeNull();

    (document.querySelector('[data-world="underwater"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(document.getElementById("underwater-world")).not.toBeNull());
    expect(document.getElementById("sky-world")).toBeNull();

    (document.querySelector('[data-world="pond"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(document.getElementById("living-pond")).not.toBeNull());
    expect(document.getElementById("underwater-world")).toBeNull();

    ctrl.dispose();
    expect(document.getElementById("living-pond")).toBeNull();
  });
});
