// lib/companions.ts
// A kid's team curios as they float around them on the map (lib/phaserMap/companionWisps.ts):
// one wisp per curio, in its element's colour, the active one first. Other kids learn it from the
// map's presence channel as a short string like "fire*,water!,leaf" (* the active one, ! a
// legendary, which gets a rainbow shimmer).
import { ALL_MONSTERS, type Element } from '@/lib/monsterConfig';
import { botAllMonsterIds, getBotProgress, teamSizeForLevel, type BotProfile } from '@/lib/botProfiles';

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

/** A bot classmate's team as it floats around them: their own fixed battle team (starter first,
 *  then the wilds they've caught by their level; lib/botProfiles.ts). */
export function botTeam(bot: BotProfile, now: Date = new Date()): string {
  const size = teamSizeForLevel(getBotProgress(bot, now).level);
  return encodeTeam(botAllMonsterIds(bot).slice(0, size).flatMap((id, i) => {
    const def = ALL_MONSTERS[id];
    return def ? [{ element: def.element, active: i === 0, legendary: !!def.isLegendary }] : [];
  }));
}
