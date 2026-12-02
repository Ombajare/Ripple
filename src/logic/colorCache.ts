export interface HslaColorCache {
  getHsla(hue: number, lightnessPct: number, alpha: number): string;
  readonly size: number;
  clear(): void;
}

/**
 * Quantizes (hue, lightness, alpha) into an integer-keyed cache so steady-state
 * ring rendering performs zero template-string allocations per frame.
 */
export function createHslaColorCache(): HslaColorCache {
  const table = new Map<number, string>();

  return {
    getHsla(hue: number, lightnessPct: number, alpha: number): string {
      const h = ((Math.round(hue) % 360) + 360) % 360;
      const l = Math.max(0, Math.min(100, Math.round(lightnessPct)));
      const aBucket = Math.max(0, Math.min(255, Math.round(alpha * 255)));
      const key = (l << 17) | (h << 8) | aBucket;

      let cached = table.get(key);
      if (cached === undefined) {
        cached = `hsla(${h}, 100%, ${l}%, ${(aBucket / 255).toFixed(3)})`;
        table.set(key, cached);
      }
      return cached;
    },
    get size(): number {
      return table.size;
    },
    clear(): void {
      table.clear();
    },
  };
}
