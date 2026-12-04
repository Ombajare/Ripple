// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { getCreaturesForEnvironment, validateCreatureDefinition } from "../src/logic/creatureTypes.js";
import { CREATURE_DEFINITIONS } from "../src/logic/creatureRegistry.js";
import { createSkyEnvironment } from "../src/logic/skyEnvironment.js";
import { createSkyWorld } from "../src/skyWorld.js";

describe("Phase 9 Part B — Sky World", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("defines 4 valid Sky creatures (bird, owl, parrot, butterfly)", () => {
    const sky = getCreaturesForEnvironment(CREATURE_DEFINITIONS, "sky");
    expect(sky.map((c) => c.id)).toEqual([
      "sky_bird",
      "sky_owl",
      "sky_parrot",
      "sky_butterfly",
    ]);
    for (const def of sky) {
      expect(validateCreatureDefinition(def)).toBe(true);
    }
  });

  it("drives clouds, perches, wind gusts, and Eco/Reduced Motion limits in skyEnvironment", () => {
    const env = createSkyEnvironment(() => 0.5);
    expect(env.clouds.length).toBeGreaterThan(0);
    expect(env.perches.length).toBeGreaterThan(0);
    expect(env.getMaxMotes(true)).toBe(6);

    env.triggerWindGust(1.0);
    expect(env.getWindGust()).toBeGreaterThan(0);

    env.notifyWingActivity(env.perches[0]!.xNorm, env.perches[0]!.yNorm);
    expect(env.perches[0]!.blossomBloom).toBeGreaterThan(0);

    // Reduced motion keeps clouds & motes stationary
    const cxBefore = env.clouds[0]!.xNorm;
    env.step(0.5, false, true);
    expect(env.clouds[0]!.xNorm).toBe(cxBefore);
  });

  it("mounts #sky-world, handles Sky creature taps, and cleans up on dispose", () => {
    const main = document.createElement("canvas");
    main.width = 800;
    main.height = 600;
    document.body.appendChild(main);

    const sky = createSkyWorld(main, () => 0.5);
    expect(document.getElementById("sky-world")).not.toBeNull();

    const alive = sky.population.getAliveInstances();
    expect(alive.length).toBe(3); // Bird, Owl, Butterfly on startup

    const bird = alive[0]!;
    const ping = sky.tryInteractAt(bird.xNorm, bird.yNorm, 800, 600, 1000, false);
    expect(ping).not.toBeNull();
    expect(bird.state === "interact" || bird.state === "react").toBe(true);

    sky.dispose();
    expect(document.getElementById("sky-world")).toBeNull();
  });
});
