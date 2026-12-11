// A deterministic generator for property tests (mulberry32). A case is named
// by its seed, so a counterexample reruns exactly.
export type Seeded = ReturnType<typeof seeded>;

export function seeded(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  return {
    int,
    bool: () => next() < 0.5,
    pick: <T>(items: readonly T[]): T => items[int(0, items.length - 1)]!,
  };
}
