// lib/mapCombat.ts
// Map combat (Blots) numbers: the kid's map stats from their team, Blot strength tiers and levels
// by place, the level-gap damage rule and the element wheel. Shared by the Phaser layer that runs
// the fights (lib/phaserMap/blots.ts) and the HUD (components/monster/map/CombatHud.tsx).
// Numbers follow the "Wisp combat and map stats" doc and the Blots playground Rowil played with.
import { getElementMultiplier, type Element } from '@/lib/monsterConfig';

export const ELEMENTS: Element[] = ['fire', 'water', 'leaf', 'storm', 'shadow', 'light'];

/** One team curio as map combat sees it. */
export interface CombatCurio {
  element: Element;
  level: number;
  legendary?: boolean;
  /** Face picture for the team bar (public/monsters/<spriteId>.webp). */
  face?: string;
  name?: string;
}

export interface MapStats {
  maxHp: number;
  /** % of max HP a second, after 5 s without a hit. */
  heal: number;
  maxMp: number;
  /** MP a second. */
  mpRate: number;
  /** Extra damage (0.1 = +10%). */
  power: number;
  /** Extra attack speed. */
  speed: number;
  /** Lucky Hit chance. */
  crit: number;
}

// The best curio of an element counts fully, each extra one half.
function best(team: CombatCurio[], el: Element): number {
  return team.filter(c => c.element === el).map(c => c.level).sort((a, b) => b - a)
    .reduce((t, lv, i) => t + lv * (i ? 0.5 : 1), 0);
}

export function mapStats(kidLevel: number, team: CombatCurio[]): MapStats {
  return {
    maxHp: Math.round(100 + 10 * kidLevel + 4 * best(team, 'leaf')),
    heal: Math.min(5, 1 + 0.04 * best(team, 'light')),
    maxMp: Math.round(100 + 2 * kidLevel),
    mpRate: Math.min(4.5, 1.5 * (1 + 0.01 * best(team, 'water'))),
    power: Math.min(0.6, 0.005 * best(team, 'fire')),
    speed: Math.min(0.5, 0.004 * best(team, 'storm')),
    crit: Math.min(0.3, 0.05 + 0.002 * best(team, 'shadow')),
  };
}

/** A normal wisp hit costs this much MP; the leader dozes at 0 until MP is back to WAKE_MP. */
export const SHOT_MP = 2;
export const WAKE_MP = 10;
export const BLOT_HP = 60;
export const BASE_HIT = 10;

/** Blot strength tiers: the body colour shows the Blot's own level. */
export interface Tier {
  name: string; top: number;
  b: string; l: string; h: string; d: string; o: string; c: string; k?: string; eye: string;
  /** Sight distance, tiles. */
  view: number;
  glow?: string; glow2?: string; glowA?: number; elite?: boolean;
}
export const TIERS: Tier[] = [
  { name: 'Green', top: 5, b: '#72c94a', l: '#a6e878', h: '#efffdc', d: '#47a03c', o: '#2b6a2e', c: '#3d8a37', eye: '#1a2410', view: 3.2 },
  { name: 'Blue', top: 10, b: '#4ea8ea', l: '#8fd2ff', h: '#effaff', d: '#2f72d2', o: '#1b4290', c: '#2c62b8', eye: '#0e1a33', view: 3.6 },
  { name: 'Yellow', top: 15, b: '#f2c232', l: '#ffe383', h: '#fffbea', d: '#d68c1e', o: '#8a5512', c: '#c4801c', eye: '#2a1808', view: 4.0 },
  { name: 'Red', top: 20, b: '#e4533c', l: '#ff8f72', h: '#ffe8de', d: '#ab2f2a', o: '#6a1a1c', c: '#98282a', eye: '#2a0808', view: 4.4 },
  { name: 'Purple', top: 25, b: '#9c5ce2', l: '#caa0ff', h: '#f6ecff', d: '#6b37c6', o: '#3b1c7c', c: '#5a2cb0', eye: '#1a0b33', view: 4.8, glow: '#b37bff', glowA: 0.5 },
  { name: 'Shadow', top: 999, b: '#3c3058', l: '#5e4b8a', h: '#cdbaff', d: '#261c3c', o: '#120c20', c: '#6a3e8e', k: '#ffcf4a', eye: '#ffd24a', view: 5.2, glow: '#ff5ad2', glow2: '#ffd24a', glowA: 0.75, elite: true },
];
export const tierFor = (lv: number) => Math.max(0, TIERS.findIndex(T => lv <= T.top));

/** Leader level minus the Blot's -> damage multiplier, and whether it runs away (15+ below the
 *  leader: no ink) or wears a red warning mark (15+ above). */
export function levelGap(leaderLv: number, blotLv: number) {
  const g = leaderLv - blotLv;
  const mult = g >= 15 ? 2 : g >= 5 ? 1.5 : g >= -4 ? 1 : g >= -14 ? 0.6 : 0.3;
  return { mult, flee: g >= 15, warn: g <= -15 };
}

/** The wheel (lib/monsterConfig.ts): 1.5 when the attacker's element beats the Blot's. */
export const elementBonus = (attacker: Element, blot: Element) => getElementMultiplier(attacker, blot);

/** Blot levels by place: Ledger's Heart 1-10, the wild regions 10-30; Ink Brutes and night +5. */
export function blotLevelRange(regionId: string): [number, number] {
  return regionId === 'ledgers_heart' ? [1, 10] : [10, 30];
}

/** Where Blots can appear: wild maps and Ledger's Heart, never town or the Hideout. */
export const hasBlots = (regionId: string) => regionId !== 'town' && regionId !== 'hideout';

export type BlotKind = 'plain' | 'spitter' | 'splitter' | 'sneaky' | 'brute';
export const KIND_NAME: Record<BlotKind, string> = { plain: 'Blot', spitter: 'Spitter', splitter: 'Splitter', sneaky: 'Sneaky Blot', brute: 'Ink Brute' };

export const EL_NAME: Record<Element, string> = { fire: 'Fire', water: 'Water', leaf: 'Leaf', storm: 'Storm', shadow: 'Shadow', light: 'Light' };

/** What each special costs and how long it rests (combat doc + Rowil, 2026-12-15). */
export const SPECIAL_MP = 40;
export const SPECIAL_CD = 12_000;
export const SPECIAL_NAME: Record<Element, string> = { fire: 'Fire Ring', water: 'Tidal Wave', leaf: 'Thorn Wall', storm: 'Thunder', shadow: 'Lucky Three', light: 'Sunburst' };
export const SPECIAL_TIP: Record<Element, string> = {
  fire: 'A ring of flames burns every Blot around you',
  water: 'Pushes Blots back, slows them and heals you 20%',
  leaf: "Blots can't get through for 5 seconds",
  storm: 'Zaps every Blot near you and stuns them for 2 seconds',
  shadow: 'Your next 3 hits are Lucky Hits',
  light: 'A burst of light heals you 40%',
};
