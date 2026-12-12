// A curio's Power: one big number that sums up how strong it is in battle,
// shown at the top of every curio card (where HP used to be) and as a team
// total on My Team.
//
// It follows the battle math (lib/monsterConfig.ts calculateDamage):
//   staying power = HP × (1 + Defense / 100)   (Defense cuts damage by 100/(100+DEF))
//   hitting power = Attack                      (every move's damage is Attack × its multiplier)
// The two are multiplied and square-rooted, so a tough type, an all-rounder
// and a hard hitter of the same level land close together, and doubling every
// stat doubles Power. Speed (who moves first) adds a small bonus. × 10 so a
// fresh Lv.1 curio is about 500 and a Lv.100 one passes 10,000.
//
// Power is display only: battles never read it, so changing this formula
// needs no database change.
import { getScaledStats, MonsterDef } from '@/lib/monsterConfig';
import { QualityTier } from '@/lib/curioQuality';

export interface CurioPowerStats {
  hp: number;
  attack: number;
  defense: number;
  speed: number;
}

export function curioPower(stats: CurioPowerStats): number {
  const staying = Math.max(0, stats.hp) * (1 + Math.max(0, stats.defense) / 100);
  const hitting = Math.max(0, stats.attack);
  const speedBonus = 1 + Math.max(0, stats.speed) / 200;
  return Math.round(10 * Math.sqrt(staying * hitting) * speedBonus);
}

// Power of an owned curio (level + quality), or of a species' base form when
// level/quality are left out (the Compendium).
export function getCurioPower(def: MonsterDef, level = 1, quality: QualityTier = 'normal'): number {
  return curioPower(getScaledStats(def, level, quality));
}

export function formatPower(power: number): string {
  return power.toLocaleString('en-US');
}
