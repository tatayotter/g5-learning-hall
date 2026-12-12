// lib/companions.ts
// A kid's team curios as they float around them on the map (lib/phaserMap/companionWisps.ts):
// one wisp per curio, in its element's colour, the active one first. Other kids learn it from the
// map's presence channel as a short string like "fire*,water!,leaf" (* the active one, ! a
// legendary, which gets a rainbow shimmer).
import type { Element } from '@/lib/monsterConfig';

export interface Companion { element: Element; active: boolean; legendary?: boolean }

const ELEMENTS: Element[] = ['fire', 'water', 'leaf', 'storm', 'shadow', 'light'];

export function encodeTeam(team: Companion[]): string {
  return team.map(c => c.element + (c.active ? '*' : '') + (c.legendary ? '!' : '')).join(',');
}

export function decodeTeam(s: string | undefined | null): Companion[] {
  if (!s) return [];
  return s.split(',').slice(0, 6).flatMap(part => {
    const element = part.replace(/[*!]/g, '') as Element;
    return ELEMENTS.includes(element) ? [{ element, active: part.includes('*'), legendary: part.includes('!') }] : [];
  });
}

/** A bot classmate's team: 2-4 curios, always the same for the same bot. */
export function botTeam(id: string): string {
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const n = 2 + (h % 3);
  return Array.from({ length: n }, (_, i) => ELEMENTS[(h >>> (3 + i * 5)) % ELEMENTS.length] + (i === 0 ? '*' : '')).join(',');
}
