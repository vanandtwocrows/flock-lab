export const BOUNDS = { x: 58, z: 34, ceiling: 34 };
export const WATER = -0.7;
export const LANDING_HEIGHT = 0.36;

export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function terrainHeight(x, z) {
  const hills = 0.48 + 0.6 * Math.sin(x * 0.057 + z * 0.044)
    + 0.5 * Math.cos(z * 0.11 - x * 0.025)
    + 0.22 * Math.sin(x * 0.18 - z * 0.16);
  const lake = Math.exp(-(((x + 25) / 41) ** 2 + ((z + 26) / 19) ** 2));
  return hills - 3.5 * lake;
}

export const SNAGS = [
  { x: -29, z: 8, height: 7.9, turn: 0.35 },
  { x: -8, z: 12, height: 8.9, turn: 2.8 },
  { x: 18, z: -3, height: 7.1, turn: 0.8 },
  { x: 32, z: 16, height: 8.2, turn: 3.7 },
  { x: 1, z: -11, height: 6.8, turn: 1.1 },
];

export function branchesFor(tree) {
  const y = terrainHeight(tree.x, tree.z);
  return [0, 1, 2].map((tier) => {
    const angle = tree.turn + tier * 2.39;
    const reach = 3.05 + (2 - tier) * 0.35;
    const base = y + tree.height * (0.46 + tier * 0.18);
    return {
      from: [tree.x, base, tree.z],
      elbow: [tree.x + Math.cos(angle) * reach * 0.48, base + 0.68, tree.z + Math.sin(angle) * reach * 0.48],
      tip: [tree.x + Math.cos(angle) * reach, base + 0.98, tree.z + Math.sin(angle) * reach],
    };
  });
}

export function createLandingSpots() {
  const spots = SNAGS.flatMap((tree) => branchesFor(tree).map(({ tip }) => ({
    kind: 'branch',
    position: [tip[0], tip[1] + LANDING_HEIGHT + 0.08, tip[2]],
  })));
  const random = seededRandom(852);
  for (let z = -17; z <= 23; z += 5) {
    for (let x = -45; x <= 45; x += 5) {
      const px = x + (random() - 0.5) * 1.25;
      const pz = z + (random() - 0.5) * 1.25;
      const y = terrainHeight(px, pz);
      if (y < WATER + 0.35 || SNAGS.some((tree) => Math.hypot(tree.x - px, tree.z - pz) < 4.8)) continue;
      spots.push({ kind: 'ground', position: [px, y + LANDING_HEIGHT, pz] });
    }
  }
  return spots;
}
