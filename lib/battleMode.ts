// lib/battleMode.ts
// Live battle challenge types.
//
//  - Smart Battle: the classic live battle. Every attack asks questions; how
//    many you get right sets the damage (all right = full hit + the curio's
//    element effect, some right = half, none = miss). Earns Curio EXP and the
//    daily first-win gold.
//  - Pure Battle: no questions — just curios. Earns nothing (no EXP, no gold),
//    so it can't be farmed; wins are counted in their own "Pure" column.
//
// Pure Battles replace the answer-based damage roll with a POWER ROLL plus
// FOCUS:
//
//  Power Roll (every attack): Weak (half damage) / Solid (full damage) /
//  Critical (x1.25 damage + the element effect a perfect answer would give).
//  Bigger skills (the ones that ask more questions in a Smart Battle) are
//  stronger, so they crit less and land weak hits more often — the same
//  trade-off as "more questions = harder to get them all right":
//
//      skill asks   weak   solid   crit    average damage
//      1 question   10%    60%     30%     ~1.03x
//      2 questions  20%    60%     20%     ~0.95x
//      3 questions  30%    60%     10%     ~0.88x
//
//  Steady Aim-style accuracy boosts still help: they raise the weak-hit floor
//  exactly like they raise partial credit in a Smart Battle.
//
//  Focus: attacking with the same curio round after round builds Focus,
//  +10% damage per attack in a row, up to +30%. Resting, using an item,
//  switching, running out of time or being paralyzed breaks Focus, so a heal
//  or a swap has a real cost and pressing the attack is rewarded.
//
// Both players' screens resolve every round on their own, so the roll must
// come out the same on both: it's seeded from the battle id, round and side
// (bot battles are local and may just use Math.random).

export type BattleMode = 'smart' | 'pure';

export const BATTLE_MODES: Record<BattleMode, { name: string; icon: string; short: string; reward: string }> = {
  smart: {
    name: 'Smart Battle',
    icon: '🧠',
    short: 'Answer questions to power your attacks.',
    reward: 'Earns Curio EXP and gold.',
  },
  pure: {
    name: 'Pure Battle',
    icon: '⚔️',
    short: 'No questions. Just your curios, luck and smart moves.',
    reward: 'Just for fun: no EXP or gold.',
  },
};

export function battleModeOf(value: unknown): BattleMode {
  return value === 'pure' ? 'pure' : 'smart';
}

export type PowerTier = 'weak' | 'solid' | 'critical';

export const CRIT_DAMAGE_MULTIPLIER = 1.25;
export const FOCUS_STEP = 0.1;
export const FOCUS_MAX_STACKS = 3;

/** Odds for one Power Roll, by how many questions the skill would ask. */
export function powerOdds(questionCount: number): { weak: number; crit: number } {
  const q = Math.max(1, Math.min(3, Math.round(questionCount || 1)));
  return { weak: 0.1 * q, crit: 0.4 - 0.1 * q };
}

/** FNV-1a hash of a string to a number in [0, 1). Same on every device. */
export function seededUnit(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // One extra avalanche round so nearby seeds ("…|1|c" / "…|1|o") spread out.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 0x100000000;
}

export function rollPowerTier(questionCount: number, roll: number): PowerTier {
  const { weak, crit } = powerOdds(questionCount);
  if (roll < weak) return 'weak';
  if (roll >= 1 - crit) return 'critical';
  return 'solid';
}

/**
 * What a Power Roll means in Smart-Battle terms, so the shared damage formula
 * (calculateDamage) and the perfect-hit element effect work unchanged:
 * weak = "some answers right", solid = "all right" without the effect,
 * critical = a perfect hit (effect) plus the crit bonus on top.
 */
export function powerTierAsAnswers(tier: PowerTier): { correctCount: number; totalQuestions: number; isPerfect: boolean; bonus: number } {
  if (tier === 'weak') return { correctCount: 1, totalQuestions: 2, isPerfect: false, bonus: 1 };
  if (tier === 'critical') return { correctCount: 1, totalQuestions: 1, isPerfect: true, bonus: CRIT_DAMAGE_MULTIPLIER };
  return { correctCount: 1, totalQuestions: 1, isPerfect: false, bonus: 1 };
}

export function focusBonus(stacks: number): number {
  return 1 + FOCUS_STEP * Math.max(0, Math.min(FOCUS_MAX_STACKS, stacks));
}

/** Kid-friendly line for a Pure Battle hit, e.g. "💥 Critical hit! 🔥 Focus +20%". */
export function powerLabel(tier: PowerTier | null | undefined, focusStacks: number): string {
  const parts: string[] = [];
  if (tier === 'critical') parts.push('💥 Critical hit!');
  else if (tier === 'weak') parts.push('Weak hit');
  if (focusStacks > 0) parts.push(`🔥 Focus +${Math.round(FOCUS_STEP * Math.min(FOCUS_MAX_STACKS, focusStacks) * 100)}%`);
  return parts.join(' ');
}
