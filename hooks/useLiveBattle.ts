// hooks/useLiveBattle.ts
// Per-battle realtime channel for a live 1v1 PVP match ("simultaneous racing
// rounds" — see plan). Modeled on hooks/useMapPresence.ts's presence+broadcast
// pattern, extended with join/leave handling for forfeit detection.
import { BATTLE_INTRO_PVP_GRACE_MS } from '@/lib/battleIntro';
import type { LiveBattleEndReason } from '@/lib/liveBattle';
import { seededCoinFlip, tossCoin } from '@/lib/coinToss';
import { useEffect, useRef, useState, useCallback } from 'react';
import { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { Skill, calculateDamage, getScaledStats, ELEMENT_STATUS, SELF_TARGETING_ELEMENT_STATUSES, StatusEffect, ActiveModifier, getModifierMultiplier, tickModifiers, applySkillEffects, BATTLE_CONSTANTS, statusDuration, tickStatus } from '@/lib/monsterConfig';
import { ActiveBattleMonster } from '@/components/battle/shared';
import { type BattleMode, type PowerTier, rollPowerTier, powerTierAsAnswers, focusBonus, seededUnit, FOCUS_MAX_STACKS } from '@/lib/battleMode';

export type BattlePhase = 'waiting_for_opponent' | 'select_skill' | 'awaiting_opponent' | 'round_resolved' | 'ended';

// Sentinel skillId LiveBattleScreen submits when a player lets the round
// timer run out without picking a skill — not a real SKILLS entry, so
// resolveRound's damage lookup naturally treats it as 0 damage, same as
// Rest/an item/a switch. Exported (rather than defined in LiveBattleScreen)
// so resolveRound here can specifically flag it as a timeout miss rather
// than a deliberate 0-damage action.
export const TIMEOUT_ACTION_ID = '__timeout__';

export interface RoundOutcome {
  round: number;
  myDamageDealt: number;
  opponentDamageDealt: number;
  // Debuffs (burn/paralyze/curse) landed on the opponent by this side's
  // perfect-hit ELEMENT_STATUS effect — null if the effect was a buff
  // instead (see mySelfStatus/oppSelfStatus below) or no perfect hit landed.
  myStatusInflicted: StatusEffect;
  opponentStatusInflicted: StatusEffect;
  // Buffs (currently only 'blessed') a side's own perfect hit earned for
  // its *own* next attack — applied to that side's own monster, never the
  // opponent's, unlike myStatusInflicted/opponentStatusInflicted above.
  mySelfStatus: StatusEffect;
  oppSelfStatus: StatusEffect;
  // True only when a real skill was picked (not Rest/an item) and every
  // question for it was answered wrong — distinct from a deliberate 0-damage
  // action, so the UI can say "your attack missed" rather than staying vague.
  myAttackMissed: boolean;
  opponentAttackMissed: boolean;
  // True when the side let the round timer expire without picking a skill —
  // logged with its own "took too long to decide" message, distinct from a
  // wrong-answer miss.
  myTimedOut: boolean;
  opponentTimedOut: boolean;
  // True when the side was paralyzed entering this round — its attack (and
  // any perfect-hit status/skill effects it would have caused) is skipped
  // entirely, matching the solo BattleScreen's doNpcTurn skip-turn handling
  // of the same status.
  myParalyzed: boolean;
  opponentParalyzed: boolean;
  // Burn damage (BATTLE_CONSTANTS.BURN_DAMAGE_PER_TURN) applied this round to
  // whichever side entered the round already burned — matches the solo
  // BattleScreen's applyStatusTick DoT, which the PVP path never ran.
  myBurnDamage: number;
  oppBurnDamage: number;
  // True when the side attacked (a real skill, not Rest/item/timeout) while
  // cursed — its own damage output was already halved into myDamageDealt/
  // opponentDamageDealt above, this just lets the UI note why.
  myCursed: boolean;
  opponentCursed: boolean;
  // True when the side attacked while blessed — blessed is a one-shot buff
  // (doubles that single attack) and must be cleared after use, mirroring
  // the solo BattleScreen's explicit `status = null` on the consuming turn.
  myBlessedConsumed: boolean;
  oppBlessedConsumed: boolean;
  // What each side's status field/remaining duration becomes going into the
  // next round, already fully resolved (inflicted/self-granted/cleansed/
  // consumed/ticked) — see resolveNextStatus in resolveRound. The UI should
  // set status/statusTurns to these directly rather than deriving them.
  myNextStatus: StatusEffect;
  myNextStatusTurns: number;
  oppNextStatus: StatusEffect;
  oppNextStatusTurns: number;
  // Full speed-based turn order (same rule as the solo BattleScreen): the
  // faster curio moves first. speedWinner is set when that first move KO'd
  // the slower curio — the named side knocked the other out before it could
  // act, so the other side's whole move (damage AND effects) is cancelled.
  speedWinner: 'me' | 'opponent' | null;
  // Who moved first this round (null = equal speed: simultaneous trade).
  // Only drives beat order on screen; the math is in resolveRound.
  firstMover: 'me' | 'opponent' | null;
  // Speed tie that met a finishing blow: who won the coin toss (and so moved
  // first). null otherwise — including ties where neither hit would KO,
  // which are a simultaneous trade (see lib/coinToss.ts).
  coinToss: 'me' | 'opponent' | null;
  // Alt/universal skills' secondary effects — the *resulting* modifier stack
  // for each side (already ticked + this round's effects folded in), plus any
  // self HP change (lifesteal/flat heal) and whether a cleanse fired. No-ops
  // (empty array / 0 / false) when neither side used an effect-bearing skill.
  myModifiers: ActiveModifier[];
  oppModifiers: ActiveModifier[];
  myHpDelta: number;
  oppHpDelta: number;
  myCleanse: boolean;
  oppCleanse: boolean;
  // The real skill id each side used this round, or null for a non-attack
  // action (Rest/item/switch/timeout) — lets the UI build a per-side attack
  // beat (name + element icon) without re-deriving it from the sentinel
  // action ids itself.
  mySkillId: string | null;
  oppSkillId: string | null;
  // Pure Battles only (lib/battleMode.ts): each side's Power Roll for this
  // round's attack (null = no attack, or a Smart Battle) and the Focus stacks
  // that boosted it (0 = none).
  myPowerTier: PowerTier | null;
  oppPowerTier: PowerTier | null;
  myFocus: number;
  oppFocus: number;
}

interface RoundAnswer {
  round: number;
  userId: string;
  skillId: string;
  correctCount: number;
  totalQuestions: number;
  isPerfect: boolean;
}

// Self-inflicted HP/status changes (Rest, self-buff/heal/cure/revive items)
// only ever happen on the acting client's own local monster state. Without
// this, the opponent's copy of that monster (rendered as their "oppMon")
// goes stale — its status badge and HP bar stop reflecting reality, and
// worse, each side's independent round-damage math (which reads local
// status like "blessed"/"def_boost") can silently diverge between screens.
export interface SelfStatePatch {
  currentHp?: number;
  status?: StatusEffect;
  statusTurns?: number;
  restUsed?: number;
}

const ROUND_DURATION_MS = 30_000;
// Pure Battles have no questions to answer, so a round is just a pick.
const PURE_ROUND_DURATION_MS = 20_000;
const FORFEIT_GRACE_MS = 20_000;

// Opponent-initiated changes the battle screen applies to its own view.
export interface LiveBattleEvents {
  statusEffect: { status: StatusEffect; statusTurns: number };
  selfSync: SelfStatePatch;
  monsterSwitch: { idx: number; forced: boolean };
  benchRevive: { idx: number; newHp: number };
}

export function useLiveBattle(
  battleId: string,
  userId: string,
  side: 'challenger' | 'opponent',
  skills: Record<string, Skill>,
  /** When defined the hook runs in local bot mode: no Supabase channel,
   *  opponent answers are auto-generated with this accuracy (0–1). A
   *  function gets the round number, so a scripted bot (battle training's
   *  Tatay) can change how well it plays as the fight goes on. */
  botAccuracy?: number | ((round: number) => number),
  /** Smart (questions) or Pure (no questions: Power Roll + Focus). */
  mode: BattleMode = 'smart',
) {
  const isBotMode = botAccuracy !== undefined;
  const isPure = mode === 'pure';
  const roundMs = isPure ? PURE_ROUND_DURATION_MS : ROUND_DURATION_MS;
  // Pure Battle Focus: attacks in a row by the same curio, per side. Both
  // screens update it from the same round results, so it stays in step.
  const focusRef = useRef<{ mine: { key: string; streak: number }; opp: { key: string; streak: number } }>({
    mine: { key: '', streak: 0 }, opp: { key: '', streak: 0 },
  });
  const [phase, setPhase] = useState<BattlePhase>('waiting_for_opponent');
  const [round, setRound] = useState(0);
  const [deadlineAt, setDeadlineAt] = useState<number | null>(null);
  const [lastOutcome, setLastOutcome] = useState<RoundOutcome | null>(null);
  const [forfeitedByOpponent, setForfeitedByOpponent] = useState(false);
  const [battleEnded, setBattleEnded] = useState<{ winnerId: string | null; reason: NonNullable<LiveBattleEndReason> } | null>(null);
  // Opponent-initiated changes, delivered straight from the realtime handlers
  // to whichever listener the battle screen registered (see onBattleEvent).
  const battleListenersRef = useRef<{ [K in keyof LiveBattleEvents]?: (payload: LiveBattleEvents[K]) => void }>({});

  const channelRef = useRef<RealtimeChannel | null>(null);
  const myAnswerRef = useRef<RoundAnswer | null>(null);
  const opponentAnswerRef = useRef<RoundAnswer | null>(null);
  const resolvedRoundsRef = useRef<Set<number>>(new Set());
  const monsterGettersRef = useRef<{
    getMine: () => ActiveBattleMonster | null;
    getOpponent: () => ActiveBattleMonster | null;
  } | null>(null);
  const forfeitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Pending bot-answer timer — cleared on unmount to avoid state updates after cleanup. */
  const botTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // LiveBattleScreen registers accessors here so round resolution always
  // reads the current (possibly just-switched-in) active monster on each side.
  const registerMonsterGetters = useCallback(
    (getMine: () => ActiveBattleMonster | null, getOpponent: () => ActiveBattleMonster | null) => {
      monsterGettersRef.current = { getMine, getOpponent };
    },
    [],
  );

  // Same curio as last round? (Focus only builds on one curio.)
  const monKey = (m: ActiveBattleMonster) => m.userMonster?.id ?? m.def.id;
  const advanceFocus = (myKey: string, oppKey: string, myAttacked: boolean, oppAttacked: boolean) => {
    const f = focusRef.current;
    f.mine = myAttacked ? { key: myKey, streak: f.mine.key === myKey ? f.mine.streak + 1 : 1 } : { key: myKey, streak: 0 };
    f.opp = oppAttacked ? { key: oppKey, streak: f.opp.key === oppKey ? f.opp.streak + 1 : 1 } : { key: oppKey, streak: 0 };
  };

  const resolveRound = useCallback((mine: RoundAnswer, theirs: RoundAnswer) => {
    if (resolvedRoundsRef.current.has(mine.round)) return;
    resolvedRoundsRef.current.add(mine.round);

    const getters = monsterGettersRef.current;
    const myMonster = getters?.getMine();
    const oppMonster = getters?.getOpponent();
    if (!myMonster || !oppMonster) return;

    const mySkill = skills[mine.skillId];
    const oppSkill = skills[theirs.skillId];

    // Pure Battle: no answers, so each attack gets a Power Roll instead,
    // seeded so both screens roll the same (lib/battleMode.ts).
    const myKey = monKey(myMonster);
    const oppKey = monKey(oppMonster);
    let myPowerTier: PowerTier | null = null;
    let oppPowerTier: PowerTier | null = null;
    let myFocus = 0;
    let oppFocus = 0;
    let myPowerBonus = 1;
    let oppPowerBonus = 1;
    if (isPure) {
      const mySideName = side;
      const oppSideName = side === 'challenger' ? 'opponent' : 'challenger';
      const roll = (who: string) => (isBotMode ? Math.random() : seededUnit(`${battleId}|${mine.round}|${who}|power`));
      if (mySkill) {
        myPowerTier = rollPowerTier(mySkill.questionCount, roll(mySideName));
        const a = powerTierAsAnswers(myPowerTier);
        mine = { ...mine, correctCount: a.correctCount, totalQuestions: a.totalQuestions, isPerfect: a.isPerfect };
        myFocus = focusRef.current.mine.key === myKey ? Math.min(FOCUS_MAX_STACKS, focusRef.current.mine.streak) : 0;
        myPowerBonus = a.bonus * focusBonus(myFocus);
      }
      if (oppSkill) {
        oppPowerTier = rollPowerTier(oppSkill.questionCount, roll(oppSideName));
        const a = powerTierAsAnswers(oppPowerTier);
        theirs = { ...theirs, correctCount: a.correctCount, totalQuestions: a.totalQuestions, isPerfect: a.isPerfect };
        oppFocus = focusRef.current.opp.key === oppKey ? Math.min(FOCUS_MAX_STACKS, focusRef.current.opp.streak) : 0;
        oppPowerBonus = a.bonus * focusBonus(oppFocus);
      }
    }

    const myAtkMult = getModifierMultiplier(myMonster.modifiers, 'atk');
    const oppDefMult = getModifierMultiplier(oppMonster.modifiers, 'def');
    const myAccuracyBonus = getModifierMultiplier(myMonster.modifiers, 'accuracy');
    const oppAtkMult = getModifierMultiplier(oppMonster.modifiers, 'atk');
    const myDefMult = getModifierMultiplier(myMonster.modifiers, 'def');
    const oppAccuracyBonus = getModifierMultiplier(oppMonster.modifiers, 'accuracy');

    const myQuality = myMonster.userMonster?.quality;
    const oppQuality = oppMonster.userMonster?.quality;

    let myDamageDealt = mySkill
      ? calculateDamage(mySkill, getScaledStats(myMonster.def, myMonster.level, myQuality).attack * myAtkMult, mine.correctCount, mine.totalQuestions, myMonster.def.element, oppMonster.def.element, myMonster.status === 'blessed', getScaledStats(oppMonster.def, oppMonster.level, oppQuality).defense * oppDefMult, myAccuracyBonus)
      : 0;
    let opponentDamageDealt = oppSkill
      ? calculateDamage(oppSkill, getScaledStats(oppMonster.def, oppMonster.level, oppQuality).attack * oppAtkMult, theirs.correctCount, theirs.totalQuestions, oppMonster.def.element, myMonster.def.element, oppMonster.status === 'blessed', getScaledStats(myMonster.def, myMonster.level, myQuality).defense * myDefMult, oppAccuracyBonus)
      : 0;
    if (myPowerBonus !== 1) myDamageDealt = Math.round(myDamageDealt * myPowerBonus);
    if (oppPowerBonus !== 1) opponentDamageDealt = Math.round(opponentDamageDealt * oppPowerBonus);

    // Attack Scroll's atk_boost multiplies damage dealt while active — matches
    // the solo BattleScreen's computeNpcDamage/handleQuestionsComplete handling
    // of the same status.
    if (myMonster.status === 'atk_boost') myDamageDealt = Math.round(myDamageDealt * BATTLE_CONSTANTS.ATK_BOOST_MULTIPLIER);
    if (oppMonster.status === 'atk_boost') opponentDamageDealt = Math.round(opponentDamageDealt * BATTLE_CONSTANTS.ATK_BOOST_MULTIPLIER);

    // Iron Shield's def_boost halves damage taken while active — matches the
    // solo BattleScreen's doNpcTurn handling of the same status.
    if (oppMonster.status === 'def_boost') myDamageDealt = Math.round(myDamageDealt / 2);
    if (myMonster.status === 'def_boost') opponentDamageDealt = Math.round(opponentDamageDealt / 2);

    // Curse halves the *cursed* side's own damage output — matches the solo
    // BattleScreen's handleQuestionsComplete handling of the same status,
    // which this PVP path never ported over.
    const myCursed = myMonster.status === 'curse';
    const opponentCursed = oppMonster.status === 'curse';
    if (myCursed) myDamageDealt = Math.round(myDamageDealt * (1 - BATTLE_CONSTANTS.CURSE_DAMAGE_REDUCTION));
    if (opponentCursed) opponentDamageDealt = Math.round(opponentDamageDealt * (1 - BATTLE_CONSTANTS.CURSE_DAMAGE_REDUCTION));

    // Paralyze skips the paralyzed side's attack entirely (0 damage, no
    // perfect-hit status/skill effects) — matches the solo BattleScreen's
    // doNpcTurn skip-turn handling of the same status, which was never
    // ported to this PVP resolution path.
    const myParalyzed = myMonster.status === 'paralyze';
    const oppParalyzed = oppMonster.status === 'paralyze';
    if (myParalyzed) myDamageDealt = 0;
    if (oppParalyzed) opponentDamageDealt = 0;

    // Full speed-based turn order: the faster curio moves first, and if that
    // move KOs the slower curio, the slower one never acts — its damage and
    // every effect of its move are cancelled below.
    //
    // Equal speed (lib/coinToss.ts): if neither hit would KO, it's a
    // simultaneous trade — both land. If either would be a finishing blow, a
    // coin toss picks who moves first. Both clients must agree without a
    // round trip, so the coin is seeded from the battle id, round, and the two
    // curios in challenger/opponent order (bot battles are local: random).
    const mySpeed = getScaledStats(myMonster.def, myMonster.level, myQuality).speed;
    const oppSpeed = getScaledStats(oppMonster.def, oppMonster.level, oppQuality).speed;
    let firstMover: 'me' | 'opponent' | null = mySpeed > oppSpeed ? 'me' : oppSpeed > mySpeed ? 'opponent' : null;
    let coinToss: 'me' | 'opponent' | null = null;
    if (firstMover === null
      && (myMonster.currentHp - opponentDamageDealt <= 0 || oppMonster.currentHp - myDamageDealt <= 0)) {
      const iAmChallenger = side === 'challenger';
      const challengerMon = iAmChallenger ? myMonster : oppMonster;
      const opponentSideMon = iAmChallenger ? oppMonster : myMonster;
      const bit = isBotMode
        ? (tossCoin() ? 0 : 1)
        : seededCoinFlip(`${battleId}|${mine.round}|${challengerMon.def.id}|${opponentSideMon.def.id}`);
      const challengerWins = bit === 0;
      coinToss = challengerWins === iAmChallenger ? 'me' : 'opponent';
      firstMover = coinToss;
    }
    let speedWinner: 'me' | 'opponent' | null = null;
    if (firstMover === 'me' && oppMonster.currentHp - myDamageDealt <= 0) {
      speedWinner = 'me';
      opponentDamageDealt = 0;
    } else if (firstMover === 'opponent' && myMonster.currentHp - opponentDamageDealt <= 0) {
      speedWinner = 'opponent';
      myDamageDealt = 0;
    }
    const myCancelled = speedWinner === 'opponent';
    const oppCancelled = speedWinner === 'me';

    const myEffect = mine.isPerfect && mySkill && !myParalyzed && !myCancelled ? ELEMENT_STATUS[myMonster.def.element] ?? null : null;
    const oppEffect = theirs.isPerfect && oppSkill && !oppParalyzed && !oppCancelled ? ELEMENT_STATUS[oppMonster.def.element] ?? null : null;
    const myIsSelfEffect = !!myEffect && SELF_TARGETING_ELEMENT_STATUSES.includes(myEffect);
    const oppIsSelfEffect = !!oppEffect && SELF_TARGETING_ELEMENT_STATUSES.includes(oppEffect);
    // A self-targeting effect (blessed) buffs the caster's own next attack;
    // every other effect (burn/paralyze/curse) debuffs whoever it hit.
    const myStatusInflicted = myEffect && !myIsSelfEffect ? myEffect : null;
    const opponentStatusInflicted = oppEffect && !oppIsSelfEffect ? oppEffect : null;
    const mySelfStatus = myIsSelfEffect ? myEffect : null;
    const oppSelfStatus = oppIsSelfEffect ? oppEffect : null;

    const myAttackMissed = !!mySkill && mine.correctCount === 0;
    const opponentAttackMissed = !!oppSkill && theirs.correctCount === 0;
    const myTimedOut = mine.skillId === TIMEOUT_ACTION_ID;
    const opponentTimedOut = theirs.skillId === TIMEOUT_ACTION_ID;

    // Burn DoT ticks every round for whoever entered it burned — matches the
    // solo BattleScreen's applyStatusTick, which this PVP path never ran.
    // (Not on a curio already knocked out before it could move.)
    const myBurnDamage = myMonster.status === 'burn' && !myCancelled ? BATTLE_CONSTANTS.BURN_DAMAGE_PER_TURN : 0;
    const oppBurnDamage = oppMonster.status === 'burn' && !oppCancelled ? BATTLE_CONSTANTS.BURN_DAMAGE_PER_TURN : 0;

    // Blessed is a one-shot buff — consumed the moment it powers an attack,
    // matching the solo BattleScreen's explicit status-clear on the same turn.
    const myBlessedConsumed = myMonster.status === 'blessed' && !!mySkill;
    const oppBlessedConsumed = oppMonster.status === 'blessed' && !!oppSkill;

    // Alt/universal skills' secondary effects — ticked once per round, then
    // each side's skill effects folded in in turn (mine first, then the
    // opponent's) so both clients derive the exact same resulting arrays
    // independently, without needing the effect details broadcast.
    let myModifiers = tickModifiers(myMonster.modifiers);
    let oppModifiers = tickModifiers(oppMonster.modifiers);
    let myHpDelta = 0;
    let oppHpDelta = 0;
    let myCleanse = false;
    let oppCleanse = false;
    if (mySkill && !myParalyzed && !myCancelled) {
      const res = applySkillEffects(mySkill, myDamageDealt, myMonster.maxHp, myModifiers, oppModifiers);
      myModifiers = res.casterModifiers;
      oppModifiers = res.targetModifiers;
      myHpDelta += res.casterHpDelta;
      myCleanse = myCleanse || res.cleanseCaster;
    }
    if (oppSkill && !oppParalyzed && !oppCancelled) {
      const res = applySkillEffects(oppSkill, opponentDamageDealt, oppMonster.maxHp, oppModifiers, myModifiers);
      oppModifiers = res.casterModifiers;
      myModifiers = res.targetModifiers;
      oppHpDelta += res.casterHpDelta;
      oppCleanse = oppCleanse || res.cleanseCaster;
    }

    // Resolves what a side's status field becomes going into the *next*
    // round: a status just inflicted/self-granted this round always wins
    // (with a fresh duration, ticked once — same "granted and ticked the
    // same round" behavior as the solo BattleScreen's NPC curse), a cleanse
    // clears it, a just-consumed blessed clears it, and otherwise whatever
    // was carried in just ticks down by one turn. Without this, status never
    // decayed in PVP at all — a burn/paralyze/curse (or an item buff like
    // atk_boost/def_boost) would stick around for the rest of the match,
    // which is what let a paralyzed curio stay paralyzed forever.
    const resolveNextStatus = (
      prevStatus: StatusEffect, prevTurns: number, cleansed: boolean,
      inflicted: StatusEffect, selfGranted: StatusEffect, blessedConsumed: boolean,
    ): { status: StatusEffect; statusTurns: number } => {
      if (cleansed) return { status: null, statusTurns: 0 };
      if (inflicted) return tickStatus(inflicted, statusDuration(inflicted));
      if (selfGranted) return tickStatus(selfGranted, statusDuration(selfGranted));
      if (blessedConsumed) return { status: null, statusTurns: 0 };
      return tickStatus(prevStatus, prevTurns);
    };
    const myNext = resolveNextStatus(myMonster.status, myMonster.statusTurns, myCleanse, opponentStatusInflicted, mySelfStatus, myBlessedConsumed);
    const oppNext = resolveNextStatus(oppMonster.status, oppMonster.statusTurns, oppCleanse, myStatusInflicted, oppSelfStatus, oppBlessedConsumed);

    const mySkillId = mySkill ? mine.skillId : null;
    const oppSkillId = oppSkill ? theirs.skillId : null;

    const myNextStatus = myNext.status;
    const myNextStatusTurns = myNext.statusTurns;
    const oppNextStatus = oppNext.status;
    const oppNextStatusTurns = oppNext.statusTurns;

    if (isPure) {
      advanceFocus(myKey, oppKey, !!mySkill && !myParalyzed && !myCancelled, !!oppSkill && !oppParalyzed && !oppCancelled);
    }

    setLastOutcome({ round: mine.round, myDamageDealt, opponentDamageDealt, myStatusInflicted, opponentStatusInflicted, mySelfStatus, oppSelfStatus, myAttackMissed, opponentAttackMissed, myTimedOut, opponentTimedOut, myParalyzed, opponentParalyzed: oppParalyzed, myBurnDamage, oppBurnDamage, myCursed, opponentCursed, myBlessedConsumed, oppBlessedConsumed, myNextStatus, myNextStatusTurns, oppNextStatus, oppNextStatusTurns, speedWinner, firstMover, coinToss, myModifiers, oppModifiers, myHpDelta, oppHpDelta, myCleanse, oppCleanse, mySkillId, oppSkillId, myPowerTier, oppPowerTier, myFocus, oppFocus });
    setPhase('round_resolved');

    channelRef.current?.send({
      type: 'broadcast',
      event: 'round_result',
      payload: { round: mine.round, myDamageDealt, opponentDamageDealt, myStatusInflicted, opponentStatusInflicted, mySelfStatus, oppSelfStatus, myAttackMissed, opponentAttackMissed, myTimedOut, opponentTimedOut, myParalyzed, opponentParalyzed: oppParalyzed, myBurnDamage, oppBurnDamage, myCursed, opponentCursed, myBlessedConsumed, oppBlessedConsumed, myNextStatus, myNextStatusTurns, oppNextStatus, oppNextStatusTurns, speedWinner, firstMover, coinToss, myModifiers, oppModifiers, myHpDelta, oppHpDelta, myCleanse, oppCleanse, mySkillId, oppSkillId, myPowerTier, oppPowerTier, myFocus, oppFocus, from: userId },
    });
  }, [skills, userId, side, battleId, isBotMode, isPure]);

  // extraMs: round 1 only — covers the battle intro screen (see the
  // round_start broadcast below and BATTLE_INTRO_PVP_GRACE_MS).
  const startNextRound = useCallback((nextRound: number, extraMs = 0) => {
    myAnswerRef.current = null;
    opponentAnswerRef.current = null;
    const deadline = Date.now() + roundMs + extraMs;
    setRound(nextRound);
    setDeadlineAt(deadline);
    setPhase('select_skill');
  }, [roundMs]);

  // Bot mode: simulate the opponent "joining" and kick off round 1 after a
  // short connecting delay, then clean up any pending bot answer on unmount.
  useEffect(() => {
    if (!isBotMode) return;
    // Round 1 gets the same intro grace as a real match — bot battles show
    // the battle intro too, and without it the intro ate round 1's clock.
    const t = setTimeout(() => startNextRound(1, BATTLE_INTRO_PVP_GRACE_MS), 1500);
    return () => {
      clearTimeout(t);
      if (botTimerRef.current) clearTimeout(botTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isBotMode]);

  useEffect(() => {
    if (!battleId || !userId || isBotMode) return;

    const channel = supabase.channel(`battle-${battleId}`, {
      config: { presence: { key: userId }, broadcast: { self: true } },
    });
    channelRef.current = channel;

    let opponentSeen = false;

    channel.on('presence', { event: 'sync' }, () => {
      const state = channel.presenceState();
      const keys = Object.keys(state);
      const bothPresent = keys.length >= 2;
      if (bothPresent && !opponentSeen) {
        opponentSeen = true;
        if (forfeitTimerRef.current) {
          clearTimeout(forfeitTimerRef.current);
          forfeitTimerRef.current = null;
        }
        // Challenger is the deterministic tie-breaker that kicks off round 1.
        if (side === 'challenger') {
          // Round 1 also covers the battle intro screen (BattleIntro): loading
          // plus its auto-starting Ready button can block input for up to
          // BATTLE_INTRO_PVP_GRACE_MS — added so nobody's first decision
          // window shrinks.
          channel.send({ type: 'broadcast', event: 'round_start', payload: { round: 1, deadlineAt: Date.now() + roundMs + BATTLE_INTRO_PVP_GRACE_MS } });
        }
      }
    });

    channel.on('presence', { event: 'leave' }, ({ key }) => {
      if (key === userId) return;
      forfeitTimerRef.current = setTimeout(() => {
        setForfeitedByOpponent(true);
        setBattleEnded({ winnerId: userId, reason: 'forfeit_disconnect' });
        setPhase('ended');
      }, FORFEIT_GRACE_MS);
    });

    channel.on('presence', { event: 'join' }, ({ key }) => {
      if (key === userId) return;
      if (forfeitTimerRef.current) {
        clearTimeout(forfeitTimerRef.current);
        forfeitTimerRef.current = null;
      }
    });

    channel.on('broadcast', { event: 'round_start' }, ({ payload }) => {
      if (!payload?.round) return;
      startNextRound(payload.round);
    });

    channel.on('broadcast', { event: 'round_answer_submitted' }, ({ payload }) => {
      if (!payload || payload.round == null) return;
      const answer: RoundAnswer = payload;
      if (answer.userId === userId) {
        myAnswerRef.current = answer;
      } else {
        // Just bookkeeping — must NOT touch phase here. This client may not
        // have picked a skill yet; flipping it to 'awaiting_opponent' before
        // that would hide the skill-select UI and strand this player unable
        // to ever submit, deadlocking both sides waiting on each other.
        opponentAnswerRef.current = answer;
      }
      if (myAnswerRef.current && opponentAnswerRef.current && myAnswerRef.current.round === opponentAnswerRef.current.round) {
        resolveRound(myAnswerRef.current, opponentAnswerRef.current);
      }
    });

    // Idempotent: whichever client's round_result arrives first is applied;
    // a duplicate for an already-resolved round is a no-op via resolvedRoundsRef.
    channel.on('broadcast', { event: 'round_result' }, ({ payload }) => {
      if (!payload || resolvedRoundsRef.current.has(payload.round)) return;
      if (payload.from === userId) return; // already applied locally in resolveRound
      resolvedRoundsRef.current.add(payload.round);
      // Mirror the damage from the opponent's perspective back to mine.
      setLastOutcome({
        round: payload.round,
        myDamageDealt: payload.opponentDamageDealt,
        opponentDamageDealt: payload.myDamageDealt,
        myStatusInflicted: payload.opponentStatusInflicted,
        opponentStatusInflicted: payload.myStatusInflicted,
        mySelfStatus: payload.oppSelfStatus,
        oppSelfStatus: payload.mySelfStatus,
        myAttackMissed: payload.opponentAttackMissed,
        opponentAttackMissed: payload.myAttackMissed,
        myTimedOut: payload.opponentTimedOut,
        opponentTimedOut: payload.myTimedOut,
        myParalyzed: payload.opponentParalyzed,
        opponentParalyzed: payload.myParalyzed,
        myBurnDamage: payload.oppBurnDamage ?? 0,
        oppBurnDamage: payload.myBurnDamage ?? 0,
        myCursed: payload.opponentCursed,
        opponentCursed: payload.myCursed,
        myBlessedConsumed: payload.oppBlessedConsumed,
        oppBlessedConsumed: payload.myBlessedConsumed,
        myNextStatus: payload.oppNextStatus ?? null,
        myNextStatusTurns: payload.oppNextStatusTurns ?? 0,
        oppNextStatus: payload.myNextStatus ?? null,
        oppNextStatusTurns: payload.myNextStatusTurns ?? 0,
        speedWinner: payload.speedWinner === 'me' ? 'opponent' : payload.speedWinner === 'opponent' ? 'me' : null,
        firstMover: payload.firstMover === 'me' ? 'opponent' : payload.firstMover === 'opponent' ? 'me' : null,
        coinToss: payload.coinToss === 'me' ? 'opponent' : payload.coinToss === 'opponent' ? 'me' : null,
        myModifiers: payload.oppModifiers ?? [],
        oppModifiers: payload.myModifiers ?? [],
        myHpDelta: payload.oppHpDelta ?? 0,
        oppHpDelta: payload.myHpDelta ?? 0,
        myCleanse: payload.oppCleanse ?? false,
        oppCleanse: payload.myCleanse ?? false,
        mySkillId: payload.oppSkillId ?? null,
        oppSkillId: payload.mySkillId ?? null,
        myPowerTier: payload.oppPowerTier ?? null,
        oppPowerTier: payload.myPowerTier ?? null,
        myFocus: payload.oppFocus ?? 0,
        oppFocus: payload.myFocus ?? 0,
      });
      if (isPure) {
        // Keep Focus in step when the other screen resolved this round first.
        const g = monsterGettersRef.current;
        const mine = g?.getMine();
        const theirs = g?.getOpponent();
        if (mine && theirs) {
          const myAttacked = !!payload.oppSkillId && !payload.opponentParalyzed && payload.speedWinner !== 'me';
          const oppAttacked = !!payload.mySkillId && !payload.myParalyzed && payload.speedWinner !== 'opponent';
          advanceFocus(monKey(mine), monKey(theirs), myAttacked, oppAttacked);
        }
      }
      setPhase('round_resolved');
    });

    // A cross-effect item (e.g. Poison Fang's inflict_curse) targets the
    // *opponent's* monster — the acting client can't mutate the other
    // client's local state directly, so it broadcasts the effect and the
    // receiving side applies it to its own monster.
    channel.on('broadcast', { event: 'status_effect' }, ({ payload }) => {
      if (!payload || payload.from === userId) return;
      battleListenersRef.current.statusEffect?.({ status: payload.status, statusTurns: payload.statusTurns });
    });

    // Mirrors a self-only HP/status change (Rest, self-buff/heal/cure/revive)
    // onto the other client's view of this player's monster.
    channel.on('broadcast', { event: 'self_state_sync' }, ({ payload }) => {
      if (!payload || payload.from === userId) return;
      const { from, ...patch } = payload;
      battleListenersRef.current.selfSync?.(patch);
    });

    // The opponent switched their active monster (manually or forced by a
    // faint) — mirrors the index onto our local copy of their team, which
    // already holds that monster's correct last-known HP/status since bench
    // members never change state while inactive.
    channel.on('broadcast', { event: 'monster_switch' }, ({ payload }) => {
      if (!payload || payload.from === userId) return;
      battleListenersRef.current.monsterSwitch?.({ idx: payload.idx, forced: !!payload.forced });
    });

    // A Revive Stone can target a benched (non-active) monster, which
    // self_state_sync can't express — that patch only ever applies to
    // whichever slot is currently active on the receiving side. This carries
    // an explicit roster index instead, so the opponent's mirror of that
    // specific bench slot gets the revive HP even though it never became active.
    channel.on('broadcast', { event: 'bench_revive' }, ({ payload }) => {
      if (!payload || payload.from === userId) return;
      battleListenersRef.current.benchRevive?.({ idx: payload.idx, newHp: payload.newHp });
    });

    channel.on('broadcast', { event: 'battle_end' }, ({ payload }) => {
      if (!payload) return;
      setBattleEnded({ winnerId: payload.winnerId ?? null, reason: payload.reason ?? 'ko' });
      setPhase('ended');
    });

    channel.subscribe(async status => {
      if (status === 'SUBSCRIBED') {
        await channel.track({ userId, ready: true });
      }
    });

    return () => {
      if (forfeitTimerRef.current) clearTimeout(forfeitTimerRef.current);
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battleId, userId, side]);

  const submitRoundAnswer = useCallback((skillId: string, correctCount: number, totalQuestions: number, isPerfect: boolean) => {
    const answer: RoundAnswer = { round, userId, skillId, correctCount, totalQuestions, isPerfect };
    myAnswerRef.current = answer;

    if (isBotMode) {
      // Don't immediately flip to awaiting_opponent — keep the normal flow so
      // LiveBattleScreen's UI can finish its own animation first, then the bot
      // "responds" after a randomised think delay (2–6 s).
      setPhase('awaiting_opponent');
      const thinkMs = 2000 + Math.random() * 4000;
      botTimerRef.current = setTimeout(() => {
        // Pick a skill from the bot's active monster's def.skills list, tiered
        // by level (same thresholds as LiveBattleScreen's skillUnlocks).
        const oppMon = monsterGettersRef.current?.getOpponent();
        const botSkillIds = oppMon?.def.skills ?? ['ember'];
        const oppLevel = oppMon?.level ?? 1;
        const tierIdx = oppLevel >= 30 ? 2 : oppLevel >= 18 ? 1 : 0;
        const botSkillId = botSkillIds[Math.min(tierIdx, botSkillIds.length - 1)];

        // Randomise correct count around the bot's accuracy — clamp to [0, total].
        const accuracy = typeof botAccuracy === 'function' ? botAccuracy(round) : (botAccuracy ?? 0.5);
        const raw = Math.round(accuracy * totalQuestions + (Math.random() - 0.5));
        const botCorrect = Math.max(0, Math.min(totalQuestions, raw));
        const botAnswer: RoundAnswer = {
          round,
          userId: 'bot_opponent',
          skillId: botSkillId,
          correctCount: botCorrect,
          totalQuestions,
          isPerfect: botCorrect === totalQuestions,
        };
        opponentAnswerRef.current = botAnswer;
        resolveRound(answer, botAnswer);
      }, thinkMs);
    } else {
      channelRef.current?.send({ type: 'broadcast', event: 'round_answer_submitted', payload: answer });
      setPhase(prev => (opponentAnswerRef.current ? prev : 'awaiting_opponent'));
      if (opponentAnswerRef.current && opponentAnswerRef.current.round === round) {
        resolveRound(answer, opponentAnswerRef.current);
      }
    }
  }, [round, userId, resolveRound, isBotMode, botAccuracy]);

  const advanceToNextRound = useCallback(() => {
    const next = round + 1;
    if (isBotMode) {
      // In bot mode both sides are local — just advance directly instead of
      // broadcasting a round_start that nobody would receive.
      startNextRound(next);
    } else if (side === 'challenger') {
      channelRef.current?.send({ type: 'broadcast', event: 'round_start', payload: { round: next, deadlineAt: Date.now() + roundMs } });
    }
  }, [round, side, isBotMode, startNextRound, roundMs]);

  const declareBattleEnd = useCallback((winnerId: string | null, reason: NonNullable<LiveBattleEndReason>) => {
    // In bot mode there's no channel — just update local state.
    if (!isBotMode) {
      channelRef.current?.send({ type: 'broadcast', event: 'battle_end', payload: { winnerId, reason } });
    }
    setBattleEnded({ winnerId, reason });
    setPhase('ended');
  }, [isBotMode]);

  const sendStatusEffectToOpponent = useCallback((status: StatusEffect, statusTurns: number) => {
    if (!isBotMode) channelRef.current?.send({ type: 'broadcast', event: 'status_effect', payload: { status, statusTurns, from: userId } });
  }, [userId, isBotMode]);

  const sendSelfStateSync = useCallback((patch: SelfStatePatch) => {
    if (!isBotMode) channelRef.current?.send({ type: 'broadcast', event: 'self_state_sync', payload: { ...patch, from: userId } });
  }, [userId, isBotMode]);

  const sendMonsterSwitch = useCallback((idx: number, forced: boolean) => {
    if (!isBotMode) channelRef.current?.send({ type: 'broadcast', event: 'monster_switch', payload: { idx, forced, from: userId } });
  }, [userId, isBotMode]);

  const sendBenchRevive = useCallback((idx: number, newHp: number) => {
    if (!isBotMode) channelRef.current?.send({ type: 'broadcast', event: 'bench_revive', payload: { idx, newHp, from: userId } });
  }, [userId, isBotMode]);

  // Registers the screen's handler for one kind of opponent event; returns an
  // unsubscribe function for use as an effect's cleanup.
  const onBattleEvent = useCallback(<K extends keyof LiveBattleEvents>(kind: K, listener: (payload: LiveBattleEvents[K]) => void) => {
    const listeners = battleListenersRef.current as { [P in keyof LiveBattleEvents]?: (payload: LiveBattleEvents[P]) => void };
    listeners[kind] = listener as never;
    return () => { if (listeners[kind] === (listener as never)) delete listeners[kind]; };
  }, []);

  return {
    phase, round, deadlineAt, lastOutcome, forfeitedByOpponent, battleEnded,
    submitRoundAnswer, advanceToNextRound, declareBattleEnd, registerMonsterGetters,
    sendStatusEffectToOpponent, sendSelfStateSync, sendMonsterSwitch, sendBenchRevive,
    onBattleEvent,
  };
}
