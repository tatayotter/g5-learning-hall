// lib/curioMapSprites.ts
// Curios on the map (the Hideout, lib/phaserMap/islandCurios.ts) can have a tiny pixel-art
// sprite of their own, drawn at the map's real size like the shy creatures
// (lib/phaserMap/shadowPeekers.ts): public/monsters/map/<sprite>.png, facing right, 1 px dark
// outline. Battles keep the big painted art. Each one moves in its own way, all in code, so the
// art is a single still drawing:
//   trot    four legs: steady hops, leaning into the run
//   waddle  two legs: short hops, rocking side to side
//   bounce  round ground blobs: springy hops, squashing flat on landing and stretching tall in the air
//   drift   floaters: no steps, it glides and bobs over its shadow, tilting the way it goes
//   slither snakes: no hop, the body stretches and squashes as it slides
//   scuttle crabs: quick little hops, and it keeps facing the same way whichever way it runs
// Curios not listed here keep their painted art and the old hop.

export type MapMotion = 'trot' | 'waddle' | 'bounce' | 'drift' | 'slither' | 'scuttle';

export const CURIO_MAP_SPRITES: Record<string, MapMotion> = {
  aureon: 'trot',
  bukitok: 'waddle',
  bubbloon: 'bounce', // a ground blob (its battle data says it floats; on the map it bounces)
  sumray: 'drift',
  coralyss: 'slither',
  kasagbon: 'scuttle',
};

// Tiles per second for each way of moving (the old hop is 0.9).
export const MAP_MOTION_SPEED: Record<MapMotion, number> = {
  trot: 0.9,
  waddle: 0.7,
  bounce: 0.8,
  drift: 0.6,
  slither: 0.6,
  scuttle: 1.2,
};

export const curioMapSpriteUrl = (sprite: string) => `/monsters/map/${sprite}.png`;
