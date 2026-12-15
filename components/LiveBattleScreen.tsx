'use client';
// components/LiveBattleScreen.tsx
// Real-time 1v1 PVP battle screen — "simultaneous racing rounds": both sides
// pick a skill and answer their own questions each round at the same time,
// synced via hooks/useLiveBattle.ts. See the plan for why this is a sibling
// to BattleScreen (components/MonsterGuild.tsx) rather than a retrofit of it:
// BattleScreen's phase machine is sequential/alternating (doNpcTurn-driven),
// which doesn't fit two independently-timed live sides.
//
// Each side tracks its own full roster (myRoster/oppRoster) + an active index.
// A player only ever mutates their own roster's active slot directly; the
// opponent's mirror is kept in sync purely via broadcasts (round outcomes,
// self_state_sync, monster_switch) — never written to speculatively.
import { useEffect, useRef, useState, useLayoutEffect, useEffectEvent } from 'react';
import type { BattleQuestion } from '@/components/battle/shared';
import { useLiveBattle, TIMEOUT_ACTION_ID, type LiveBattleEvents } from '@/hooks/useLiveBattle';
import { resolveBattle } from '@/lib/liveBattle';
import { ActiveBattleMonster, BattleBeat, BattleQuestionModal, type BattleQuestionProps, runBattleBeats, resolveItemEffect, getSkillSlotLock, useSkipForGold } from '@/components/battle/shared';
import BattleStage, { ActionTile, PlaceholderTile, type BattleStageMonster, makeStageAction } from '@/components/battle/BattleStage';
import { attackClassHits } from '@/lib/attackClasses';
import { curioSpriteUrl, type PowerRollSignal } from '@/components/battle/BattleCanvas';
import type { CoinTossState } from '@/components/battle/CoinToss';
import { COIN_TOSS_BANNER, coinTossResultText } from '@/lib/coinToss';
import { BATTLE_INTRO_READY_AUTOSTART_MS } from '@/lib/battleIntro';
import { SKILLS, getAvailableSkillTiers, getEquippedSkills, getSkillIconSrc, REST_BY_ELEMENT } from '@/lib/monsterConfig';
import PostBattleSummary from '@/components/battle/PostBattleSummary';
import { InventoryMap } from '@/lib/inventory';
import { SHOP_CATALOG } from '@/lib/inventory';
import { USERS } from '@/lib/userSession';
import { playAttackWhoosh, playBattleSfx, playPageFlip, startBattleTheme, stopBattleTheme, pauseBattleTheme } from '@/lib/sounds';
import InfoTag from '@/components/InfoTag';
import { BATTLE_MODES, powerLabel, powerOdds, type BattleMode } from '@/lib/battleMode';

// Sentinel skillIds for non-skill round actions — not real SKILLS entries, so
// the round-resolution damage lookup in hooks/useLiveBattle.ts naturally
// treats them as dealing 0 damage (mirrors handleRest/handleItemUse in the
// solo BattleScreen).
const REST_ACTION_ID = '__rest__';
const ITEM_ACTION_ID = '__item__';
const SWITCH_ACTION_ID = '__switch__';

interface LiveBattleScreenProps {
  battleId: string;
  myUserId: string;
  opponentId: string;
  opponentName: string;
  side: 'challenger' | 'opponent';
  myTeam: ActiveBattleMonster[];
  opponentTeam: ActiveBattleMonster[];
  questions: BattleQuestion[];
  gradingUserId: string;
  inventory: InventoryMap;
  onUseItem: (key: string) => Promise<boolean>;
  onBattleEnd: (won: boolean) => void;
  onBattleResultKnown?: (won: boolean) => void;
  /** When defined, the battle runs in local bot mode (no Supabase channel).
   *  Value is the bot's answer accuracy (0–1), or a per-round function. */
  botAccuracy?: number | ((round: number) => number);
  // "Skip for gold" (see BattleQuestionModal in components/battle/shared.tsx) —
  // private to this player, never broadcast to the opponent.
  gold: number;
  onSpendGold: (amount: number) => Promise<boolean>;
  // Battle training (components/monster/BattleTraining.tsx): no round clock,
  // so a coaching tip can sit on screen without the round timing out.
  untimed?: boolean;
  // Battle training listens for these to time its coaching tips.
  onCoachMoment?: (moment: BattleCoachMoment) => void;
  // Opponents that aren't in USERS (Tatay, the Training Dummy) for the summary.
  opponentAvatarSrc?: string;
  // Dev previews only: see BattleQuestionModal's gradeOverride.
  gradeOverride?: BattleQuestionProps['gradeOverride'];
  // Smart Battle (questions, earns EXP) or Pure Battle (no questions, earns
  // nothing; Power Roll + Focus instead) — see lib/battleMode.ts.
  mode?: BattleMode;
}

// " 💥 Critical hit! 🔥 Focus +20%" after a Pure Battle hit ('' otherwise).
function powerSuffix(tier: Parameters<typeof powerLabel>[0], focus: number): string {
  const label = powerLabel(tier, focus);
  return label ? ` ${label}` : '';
}

export type BattleCoachMoment =
  // My turn to act: pick a skill, rest, item or switch.
  | { kind: 'select'; round: number; myHp: number; myMaxHp: number; oppHp: number; oppMaxHp: number }
  // A skill was picked and its questions are showing.
  | { kind: 'question'; round: number }
  // A round finished playing out.
  | { kind: 'resolved'; round: number; myDamageDealt: number; opponentDamageDealt: number; myAttackMissed: boolean }
  // The summary screen is up.
  | { kind: 'ended'; won: boolean };

export default function LiveBattleScreen({
  battleId, myUserId, opponentId, opponentName, side, myTeam, opponentTeam, questions, gradingUserId, inventory, onUseItem, onBattleEnd,
  onBattleResultKnown, botAccuracy, gold, onSpendGold, untimed, onCoachMoment, opponentAvatarSrc, gradeOverride, mode = 'smart',
}: LiveBattleScreenProps) {
  const isPure = mode === 'pure';
  const [myRoster, setMyRoster] = useState<ActiveBattleMonster[]>(myTeam);
  const [myActiveIdx, setMyActiveIdx] = useState(0);
  const [oppRoster, setOppRoster] = useState<ActiveBattleMonster[]>(opponentTeam);
  const [oppActiveIdx, setOppActiveIdx] = useState(0);
  const [log, setLog] = useState<string[]>([`${BATTLE_MODES[mode].icon} ${BATTLE_MODES[mode].name} started against ${opponentName}!`]);
  const [answering, setAnswering] = useState(false);
  const [pendingSkillId, setPendingSkillId] = useState<string | null>(null);
  const [showItemMenu, setShowItemMenu] = useState(false);
  const [showSwitchMenu, setShowSwitchMenu] = useState(false);
  const [showReviveMenu, setShowReviveMenu] = useState(false);
  const [confirmSurrender, setConfirmSurrender] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [itemBusy, setItemBusy] = useState(false);
  const itemBusyRef = useRef(false);
  // Private to this player: goldSpentThisBattle never travels over the
  // live-battle channel, so the opponent never learns gold was spent.
  const { skipCost, maxGoldPerBattle, goldSpentThisBattle, canSkip, trySkip } = useSkipForGold(gold, onSpendGold);
  const [myAnim, setMyAnim] = useState('');
  const [oppAnim, setOppAnim] = useState('');
  const [banner, setBanner] = useState<{ text: string; iconSrc: string | null } | null>(null);
  const [myDamagePopup, setMyDamagePopup] = useState<{ key: number; value: number; missed: boolean } | null>(null);
  const [oppDamagePopup, setOppDamagePopup] = useState<{ key: number; value: number; missed: boolean } | null>(null);
  // The move each side is performing right now (see BattleStageMonster.action).
  const [myAction, setMyAction] = useState<BattleStageMonster['action']>(null);
  const [oppAction, setOppAction] = useState<BattleStageMonster['action']>(null);
  const [coinToss, setCoinToss] = useState<CoinTossState | null>(null);
  const [powerRoll, setPowerRoll] = useState<PowerRollSignal | null>(null);
  // Set to the round number once that round's attack beats have finished
  // playing — gates auto-advance/KO handling so they don't fire mid-sequence
  // while a beat's 2s window is still on screen.
  const [beatsDoneForRound, setBeatsDoneForRound] = useState<number | null>(null);

  const myMon = myRoster[myActiveIdx];
  const oppMon = oppRoster[oppActiveIdx];

  const myMonRef = useRef(myMon);
  const oppMonRef = useRef(oppMon);
  useLayoutEffect(() => {
    myMonRef.current = myMon;
    oppMonRef.current = oppMon;
  });

  const {
    phase, round, deadlineAt, lastOutcome, forfeitedByOpponent, battleEnded,
    submitRoundAnswer, advanceToNextRound, declareBattleEnd, registerMonsterGetters,
    sendStatusEffectToOpponent, sendSelfStateSync, sendMonsterSwitch, sendBenchRevive,
    onBattleEvent,
  } = useLiveBattle(battleId, myUserId, side, SKILLS, botAccuracy, mode);
  const timedOutRoundRef = useRef<number | null>(null);

  const updateMyActive = (updater: (m: ActiveBattleMonster) => ActiveBattleMonster) => {
    setMyRoster(prev => prev.map((m, i) => (i === myActiveIdx ? updater(m) : m)));
  };
  const updateOppActive = (updater: (m: ActiveBattleMonster) => ActiveBattleMonster) => {
    setOppRoster(prev => prev.map((m, i) => (i === oppActiveIdx ? updater(m) : m)));
  };

  const addLog = (msg: string) => setLog(prev => [msg, ...prev.slice(0, 6)]);

  // Same reset-then-double-rAF pattern as the solo BattleScreen's triggerAnim
  // (components/MonsterGuild.tsx) — resetting to '' first forces the CSS
  // animation to restart even if the same class is applied on consecutive hits.
  const triggerAnim = (target: 'my' | 'opp', anim: string) => {
    const setter = target === 'my' ? setMyAnim : setOppAnim;
    setter('');
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setter(anim);
        setTimeout(() => setter(''), 600);
      });
    });
  };

  // The countdown display below reads `now` rather than calling Date.now()
  // directly at render time — without this tick, secondsLeft would only ever
  // recompute when some other state change happens to trigger a re-render,
  // making the timer look frozen between broadcasts.
  useEffect(() => {
    if (!deadlineAt) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [deadlineAt]);

  // If the round timer runs out before a skill is picked, auto-submit a miss
  // instead of leaving the round stuck waiting forever. Guarded by round so
  // it fires at most once per round even though `now` keeps ticking after.
  useEffect(() => {
    if (untimed || phase !== 'select_skill' || answering) return;
    if (!deadlineAt || now < deadlineAt) return;
    if (timedOutRoundRef.current === round) return;
    timedOutRoundRef.current = round;
    submitRoundAnswer(TIMEOUT_ACTION_ID, 0, 0, false);
  }, [untimed, now, deadlineAt, phase, answering, round, submitRoundAnswer]);

  // A cross-effect item the opponent used against me (currently only
  // Poison Fang's inflict_curse) arrives here instead of through the normal
  // round-resolution path, since it's not tied to either side's skill pick.
  const onStatusEffect = useEffectEvent((incoming: LiveBattleEvents['statusEffect']) => {
    updateMyActive(prev => ({ ...prev, status: incoming.status, statusTurns: incoming.statusTurns }));
    addLog(`${opponentName} inflicted ${incoming.status} on ${myMon.def.name}!`);
  });
  useEffect(() => onBattleEvent('statusEffect', e => onStatusEffect(e)), [onBattleEvent]);

  // Mirrors the opponent's self-only Rest/item changes onto my view of their
  // active monster — without this, their HP/status badge on my screen goes
  // stale and our two clients' independent round-damage math can diverge.
  const onSelfSync = useEffectEvent((patch: LiveBattleEvents['selfSync']) => {
    // Only Rest sends restUsed — play the opponent's Rest on my screen too.
    if (patch.restUsed !== undefined) setOppAction(makeStageAction({ animation: 'restore', element: oppMon.def.element }));
    updateOppActive(prev => ({ ...prev, ...patch }));
  });
  useEffect(() => onBattleEvent('selfSync', p => onSelfSync(p)), [onBattleEvent]);

  // The opponent switched their active monster (manually, or forced by a
  // faint) — mirror the index locally. oppRoster[idx] already holds that
  // monster's correct last-known HP/status since bench members never change
  // state while inactive, so no extra data needs to travel with the switch.
  const onMonsterSwitch = useEffectEvent((incomingSwitch: LiveBattleEvents['monsterSwitch']) => {
    const newMon = oppRoster[incomingSwitch.idx];
    setOppActiveIdx(incomingSwitch.idx);
    if (newMon) {
      addLog(incomingSwitch.forced
        ? `${oppMon.def.name} fainted! ${opponentName} sends out ${newMon.def.name}!`
        : `${opponentName} switched to ${newMon.def.name}!`);
    }
  });
  useEffect(() => onBattleEvent('monsterSwitch', s => onMonsterSwitch(s)), [onBattleEvent]);

  // The opponent revived a fainted bench monster — unlike self_state_sync,
  // this writes directly to that roster slot rather than whichever monster
  // is currently active, since the revived monster usually isn't.
  const onBenchRevive = useEffectEvent(({ idx, newHp }: LiveBattleEvents['benchRevive']) => {
    setOppRoster(prev => prev.map((m, i) => (i === idx ? { ...m, currentHp: newHp } : m)));
    const revived = oppRoster[idx];
    if (revived) addLog(`${opponentName} revived ${revived.def.name}!`);
  });
  useEffect(() => onBattleEvent('benchRevive', r => onBenchRevive(r)), [onBattleEvent]);

  useEffect(() => {
    registerMonsterGetters(() => myMonRef.current, () => oppMonRef.current);
  }, [registerMonsterGetters]);

  useEffect(() => {
    startBattleTheme();
    return () => stopBattleTheme();
  }, []);

  // Applies the round's resolved damage/status once, from whichever source
  // arrived first — my own resolveRound() call or the opponent's round_result.
  // Rather than applying both sides at once, this plays each side's attack as
  // its own ~2s beat (banner + damage number + shake), same pacing as the
  // solo BattleScreen, so a PvP hit is never just an instant, silent HP dip.
  useEffect(() => {
    if (!lastOutcome) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- starts the resolved round's timed attack beats; the outcome arrives from the battle engine
    setBanner(null);

    // A coin-toss round's speedWinner won the toss, not a speed race (the
    // coin beat below logs that instead).
    if (lastOutcome.coinToss) {
      // no speed log
    } else if (lastOutcome.speedWinner === 'me') {
      addLog(`⚡ You were faster — your hit landed first!`);
    } else if (lastOutcome.speedWinner === 'opponent') {
      addLog(`⚡ ${opponentName} was faster and struck first!`);
    }

    const mySkillDef = lastOutcome.mySkillId ? SKILLS[lastOutcome.mySkillId] : null;
    const oppSkillDef = lastOutcome.oppSkillId ? SKILLS[lastOutcome.oppSkillId] : null;
    // Knocked out by the faster curio before its own move came up — the move
    // is cancelled (resolveRound already zeroed its damage and effects). The
    // beat still runs, since each beat's apply also writes the OTHER side's
    // resolved state, but it plays no move.
    const myCancelled = lastOutcome.speedWinner === 'opponent';
    const oppCancelled = lastOutcome.speedWinner === 'me';

    const myBeat: BattleBeat | null = mySkillDef ? {
      actor: 'player',
      message: myCancelled
        ? `${myMon.def.name} fainted before it could move!`
        : lastOutcome.myParalyzed
        ? `⚡ You are paralyzed and can't move!`
        : lastOutcome.myTimedOut
          ? `⏰ Your attack missed! (took too long to decide)`
          : lastOutcome.myAttackMissed
            ? `❌ You used ${mySkillDef.name}, but it missed! (wrong answer)`
            : `You used ${mySkillDef.name}! → ${lastOutcome.myDamageDealt} damage!${powerSuffix(lastOutcome.myPowerTier, lastOutcome.myFocus)}`,
      iconSrc: getSkillIconSrc(mySkillDef),
      damage: lastOutcome.myDamageDealt,
      missed: lastOutcome.myDamageDealt === 0,
      apply: () => {
        updateOppActive(prev => {
          let newHp = Math.max(0, prev.currentHp - lastOutcome.myDamageDealt);
          if (lastOutcome.oppHpDelta !== 0) newHp = Math.max(0, Math.min(prev.maxHp, newHp + lastOutcome.oppHpDelta));
          return {
            ...prev,
            currentHp: newHp,
            // Fully resolved by resolveRound (inflicted-by-me/cleansed/carried
            // forward and ticked) — see myNextStatus/oppNextStatus on
            // RoundOutcome, which is what actually fixes status effects (e.g.
            // paralyze) sticking around forever in PVP.
            status: lastOutcome.oppNextStatus,
            statusTurns: lastOutcome.oppNextStatusTurns,
            modifiers: lastOutcome.oppModifiers,
          };
        });
        // A paralyzed or timed-out turn performs nothing; a non-hitting move
        // (buff/heal/curse) plays its own sequence without touching the foe.
        const myActed = !lastOutcome.myParalyzed && !lastOutcome.myTimedOut && !myCancelled;
        if (myActed) setMyAction(makeStageAction(mySkillDef));
        if (myActed && attackClassHits(mySkillDef.animation)) {
          setOppDamagePopup({ key: Date.now(), value: lastOutcome.myDamageDealt, missed: lastOutcome.myDamageDealt === 0 });
          if (lastOutcome.myDamageDealt > 0) triggerAnim('opp', 'battle-hit');
        }
        // A performed move gets its cast and impact sounds from the battle
        // stage; here only the turns where no move plays.
        if (lastOutcome.myParalyzed) playBattleSfx('paralyze');
        else if (lastOutcome.myTimedOut) playAttackWhoosh();
        if (lastOutcome.oppHpDelta > 0) addLog(`💚 ${opponentName}'s skill restored ${lastOutcome.oppHpDelta} HP!`);
        if (lastOutcome.oppCleanse) addLog(`🧼 ${opponentName}'s status conditions were cleansed!`);
        // Actual state write for my own status (self-granted blessed, or the
        // consumption of a blessed that just powered this attack) happens in
        // oppBeat's apply below via myNextStatus, which already folds both
        // cases in — this is just the feedback log, timed with this beat.
        if (lastOutcome.mySelfStatus) {
          addLog(`✨ You are ${lastOutcome.mySelfStatus}!`);
        }
      },
    } : null;

    const oppBeat: BattleBeat | null = oppSkillDef ? {
      actor: 'opponent',
      message: oppCancelled
        ? `${oppMon.def.name} fainted before it could move!`
        : lastOutcome.opponentParalyzed
        ? `⚡ ${opponentName} is paralyzed and can't move!`
        : lastOutcome.opponentTimedOut
          ? `⏰ ${opponentName}'s attack missed! (took too long to decide)`
          : lastOutcome.opponentAttackMissed
            ? `❌ ${opponentName} used ${oppSkillDef.name}, but it missed!`
            : `${opponentName} used ${oppSkillDef.name}! → ${lastOutcome.opponentDamageDealt} damage!${powerSuffix(lastOutcome.oppPowerTier, lastOutcome.oppFocus)}`,
      iconSrc: getSkillIconSrc(oppSkillDef),
      damage: lastOutcome.opponentDamageDealt,
      missed: lastOutcome.opponentDamageDealt === 0,
      apply: () => {
        updateMyActive(prev => {
          let newHp = Math.max(0, prev.currentHp - lastOutcome.opponentDamageDealt);
          if (lastOutcome.myHpDelta !== 0) newHp = Math.max(0, Math.min(prev.maxHp, newHp + lastOutcome.myHpDelta));
          return {
            ...prev,
            currentHp: newHp,
            // Fully resolved by resolveRound — see myNextStatus's doc comment
            // above (mirrored for "my" own monster here).
            status: lastOutcome.myNextStatus,
            statusTurns: lastOutcome.myNextStatusTurns,
            modifiers: lastOutcome.myModifiers,
          };
        });
        const oppActed = !lastOutcome.opponentParalyzed && !lastOutcome.opponentTimedOut && !oppCancelled;
        if (oppActed) setOppAction(makeStageAction(oppSkillDef));
        if (oppActed && attackClassHits(oppSkillDef.animation)) {
          setMyDamagePopup({ key: Date.now(), value: lastOutcome.opponentDamageDealt, missed: lastOutcome.opponentDamageDealt === 0 });
          if (lastOutcome.opponentDamageDealt > 0) triggerAnim('my', 'battle-hit');
        }
        if (lastOutcome.opponentParalyzed) playBattleSfx('paralyze');
        else if (lastOutcome.opponentTimedOut) playAttackWhoosh();
        if (lastOutcome.myHpDelta > 0) addLog(`💚 Your skill restored ${lastOutcome.myHpDelta} HP!`);
        if (lastOutcome.myCleanse) addLog(`🧼 Your status conditions were cleansed!`);
        // Actual state write for the opponent's own status is already applied
        // above via oppNextStatus (myBeat's apply) — this is just the
        // feedback log, timed with this beat.
        if (lastOutcome.oppSelfStatus) {
          addLog(`✨ ${opponentName} is ${lastOutcome.oppSelfStatus}!`);
        }
      },
    } : null;

    // Burn DoT — plays as its own beat after the round's attacks, same
    // ordering as the solo BattleScreen's end-of-turn applyStatusTick.
    const myBurnBeat: BattleBeat | null = lastOutcome.myBurnDamage > 0 ? {
      actor: 'player',
      message: `🔥 You take ${lastOutcome.myBurnDamage} burn damage!`,
      iconSrc: null,
      damage: lastOutcome.myBurnDamage,
      missed: false,
      apply: () => {
        updateMyActive(prev => ({ ...prev, currentHp: Math.max(0, prev.currentHp - lastOutcome.myBurnDamage) }));
        setMyDamagePopup({ key: Date.now(), value: lastOutcome.myBurnDamage, missed: false });
        triggerAnim('my', 'battle-hit');
        playBattleSfx('burn_tick');
      },
    } : null;

    const oppBurnBeat: BattleBeat | null = lastOutcome.oppBurnDamage > 0 ? {
      actor: 'opponent',
      message: `🔥 ${opponentName} takes ${lastOutcome.oppBurnDamage} burn damage!`,
      iconSrc: null,
      damage: lastOutcome.oppBurnDamage,
      missed: false,
      apply: () => {
        updateOppActive(prev => ({ ...prev, currentHp: Math.max(0, prev.currentHp - lastOutcome.oppBurnDamage) }));
        setOppDamagePopup({ key: Date.now(), value: lastOutcome.oppBurnDamage, missed: false });
        triggerAnim('opp', 'battle-hit');
        playBattleSfx('burn_tick');
      },
    } : null;

    // Faster curio's move plays first (equal speed: mine first). A cancelled
    // move always comes after the KO that cancelled it.
    let beats: BattleBeat[] = [myBeat, oppBeat].filter((b): b is BattleBeat => !!b);
    if ((lastOutcome.firstMover === 'opponent' || lastOutcome.speedWinner === 'opponent') && myBeat && oppBeat) beats = [oppBeat, myBeat];
    beats = [...beats, myBurnBeat, oppBurnBeat].filter((b): b is BattleBeat => !!b);

    // Speed tie that met a finishing blow (lib/coinToss.ts): the coin toss
    // plays over the stage as its own beat before the attacks.
    let coinBeat: BattleBeat | null = null;
    if (lastOutcome.coinToss) {
      const iWon = lastOutcome.coinToss === 'me';
      const resultText = coinTossResultText(iWon, (iWon ? myMon : oppMon).def.name, opponentName);
      coinBeat = {
        actor: iWon ? 'player' : 'opponent',
        message: COIN_TOSS_BANNER,
        iconSrc: null,
        damage: null,
        missed: false,
        apply: () => {
          setCoinToss({ leftSpriteUrl: curioSpriteUrl(myMon.def), rightSpriteUrl: curioSpriteUrl(oppMon.def), winner: iWon ? 'left' : 'right', resultText });
          addLog(resultText);
        },
      };
      beats = [coinBeat, ...beats];
    }

    // Pure Battle: both sides' Power Rolls play first, as one dramatic beat
    // (dice spin over each attacker and land on the result). Only for an
    // attack that actually happens.
    if (isPure) {
      const myRolls = lastOutcome.myPowerTier && !lastOutcome.myParalyzed && !myCancelled
        ? { tier: lastOutcome.myPowerTier, focus: lastOutcome.myFocus } : null;
      const oppRolls = lastOutcome.oppPowerTier && !lastOutcome.opponentParalyzed && !oppCancelled
        ? { tier: lastOutcome.oppPowerTier, focus: lastOutcome.oppFocus } : null;
      if (myRolls || oppRolls) {
        const rollBeat: BattleBeat = {
          actor: 'player',
          message: '🎲 Power Roll!',
          iconSrc: null,
          damage: null,
          missed: false,
          apply: () => setPowerRoll({ key: Date.now(), left: myRolls, right: oppRolls }),
        };
        beats = [rollBeat, ...beats];
      }
    }

    runBattleBeats(
      beats,
      (beat) => {
        if (beat !== coinBeat) setCoinToss(null);
        setBanner({ text: beat.message, iconSrc: beat.iconSrc });
        addLog(beat.message);
      },
      () => { setCoinToss(null); setBanner(null); setBeatsDoneForRound(lastOutcome.round); },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastOutcome]);

  // Once HP updates from the round above land: if my own active monster
  // fainted and I still have a live teammate, auto-switch (mirrors the solo
  // BattleScreen's auto-advance). The match only actually ends once one
  // side's whole roster is down — only one of the two racing clients' calls
  // actually writes the result (see lib/liveBattle.ts:resolveBattle).
  useEffect(() => {
    if (resolving || battleEnded) return;
    if (beatsDoneForRound !== round) return; // wait for this round's attack beats to finish playing
    const myFainted = myMon.currentHp <= 0;
    const oppFainted = oppMon.currentHp <= 0;
    if (!myFainted && !oppFainted) return;

    const myWiped = myRoster.every(m => m.currentHp <= 0);
    const oppWiped = oppRoster.every(m => m.currentHp <= 0);

    if (myFainted && !myWiped) {
      const nextIdx = myRoster.findIndex((m, i) => i !== myActiveIdx && m.currentHp > 0);
      if (nextIdx !== -1) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- auto-switch after a KO, once that round's beats have finished playing
        addLog(`${myMon.def.name} fainted! Go, ${myRoster[nextIdx].def.name}!`);
        setMyActiveIdx(nextIdx);
        sendMonsterSwitch(nextIdx, true);
      }
    }

    // In bot mode the opponent has no real client to send a monster_switch
    // broadcast — auto-switch the bot's active monster locally so the battle
    // can continue instead of hanging with oppMon.currentHp === 0 forever.
    if (oppFainted && !oppWiped && botAccuracy !== undefined) {
      const nextIdx = oppRoster.findIndex((m, i) => i !== oppActiveIdx && m.currentHp > 0);
      if (nextIdx !== -1) {
        addLog(`${oppMon.def.name} fainted! ${opponentName} sends out ${oppRoster[nextIdx].def.name}!`);
        setOppActiveIdx(nextIdx);
      }
    }

    if (myWiped || oppWiped) {
      setResolving(true);
      const won = oppWiped && !myWiped;
      const winnerId = myWiped && oppWiped ? null : (won ? myUserId : opponentId);
      addLog(won ? `${opponentName} was defeated!` : 'All your curios fainted!');
      // After the finishing blow's boom.
      playBattleSfx(won ? 'victory' : 'defeat', { delayMs: 900 });
      pauseBattleTheme();
      declareBattleEnd(winnerId, 'ko');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myMon.currentHp, oppMon.currentHp, beatsDoneForRound]);

  // Once a round resolves and nobody fainted (or the auto-switch above has
  // already replaced a fainted monster with a live one), kick off the next
  // round. Only the challenger's client sends round_start (stable
  // tie-breaker — see hooks/useLiveBattle.ts), so only it schedules the advance.
  // Gated on beatsDoneForRound so the round can't advance mid-sequence, while
  // this round's attack beats are still playing out.
  useEffect(() => {
    if (phase !== 'round_resolved') return;
    if (side !== 'challenger') return;
    if (beatsDoneForRound !== round) return;
    if (myMon.currentHp <= 0 || oppMon.currentHp <= 0) return; // KO effect above will end the battle instead
    const timer = setTimeout(() => advanceToNextRound(), 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, myMon.currentHp, oppMon.currentHp, side, beatsDoneForRound, round]);

  // Whichever client's battle_end fires first calls the Edge Function; the
  // second call is a harmless no-op read of the already-resolved row. The
  // player reviews the fight summary screen below and leaves via its own
  // button rather than being auto-navigated away.
  //
  // Bot battles (botAccuracy set) never get a real `live_battles` row —
  // their battleId is a client-only fake (`${bot.id}_${Date.now()}`, see
  // MonsterGuild.tsx's bot-challenge-accept handler), so resolve-live-battle
  // has nothing to resolve and errors every time. Gold/notification/log
  // handling for bot fights already happens entirely client-side via
  // onBattleEnd (see components/monster/BattleViews.tsx) — skip the
  // server-side resolve call for them instead of failing it silently.
  useEffect(() => {
    if (!battleEnded) return;
    if (botAccuracy !== undefined) return;
    const winnerMonsterId = battleEnded.winnerId === myUserId
      ? myRoster[myActiveIdx]?.userMonster?.id
      : battleEnded.winnerId === opponentId
        ? oppRoster[oppActiveIdx]?.userMonster?.id
        : undefined;
    resolveBattle(battleId, battleEnded.winnerId, battleEnded.reason, winnerMonsterId);
    // Fires the instant the result is known, rather than waiting for this
    // player to click "Continue" on the summary screen below — otherwise
    // onlookers' training maps keep showing a blinking "in battle" badge
    // (and never see the win/loss emoji) until both players click through.
    onBattleResultKnown?.(battleEnded.winnerId === myUserId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battleEnded]);

  // Coaching moments for battle training (onCoachMoment). The ref keeps each
  // one to a single report per round, however often the screen re-renders.
  const onCoachMomentRef = useRef(onCoachMoment);
  useLayoutEffect(() => { onCoachMomentRef.current = onCoachMoment; });
  const coachReportedRef = useRef(new Set<string>());
  // The first tip waits for the battle intro (VS screen) to lift.
  const [introDone, setIntroDone] = useState(false);
  const reportCoachMoment = (key: string, moment: BattleCoachMoment) => {
    if (!onCoachMomentRef.current || coachReportedRef.current.has(key)) return;
    coachReportedRef.current.add(key);
    onCoachMomentRef.current(moment);
  };
  useEffect(() => {
    if (introDone && phase === 'select_skill' && !answering && !showItemMenu && !showSwitchMenu) {
      reportCoachMoment(`select:${round}`, { kind: 'select', round, myHp: myMon.currentHp, myMaxHp: myMon.maxHp, oppHp: oppMon.currentHp, oppMaxHp: oppMon.maxHp });
    }
    if (answering) reportCoachMoment(`question:${round}`, { kind: 'question', round });
    if (phase === 'ended' && battleEnded) reportCoachMoment('ended', { kind: 'ended', won: battleEnded.winnerId === myUserId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, round, answering, battleEnded, introDone]);
  useEffect(() => {
    if (!lastOutcome || beatsDoneForRound !== lastOutcome.round) return;
    reportCoachMoment(`resolved:${lastOutcome.round}`, {
      kind: 'resolved', round: lastOutcome.round, myDamageDealt: lastOutcome.myDamageDealt,
      opponentDamageDealt: lastOutcome.opponentDamageDealt, myAttackMissed: lastOutcome.myAttackMissed,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beatsDoneForRound]);

  const handleSkillSelect = (skillId: string) => {
    if (isPure) {
      // No questions: the attack's power is rolled when the round resolves.
      addLog(`You picked ${SKILLS[skillId].name}!`);
      submitRoundAnswer(skillId, 1, 1, false);
      return;
    }
    setPendingSkillId(skillId);
    setAnswering(true);
  };

  const handleSkipQuestion = async (): Promise<boolean> => {
    const { ok, message } = await trySkip();
    if (message) addLog(message);
    return ok;
  };

  const handleQuestionsComplete = (correctCount: number, answeredQuestions: BattleQuestion[]) => {
    setAnswering(false);
    if (!pendingSkillId) return;
    const skill = SKILLS[pendingSkillId];
    // Falls back to skill.questionCount when the modal wasn't able to ask
    // that many questions (e.g. a tier-3 skill wants 3 but the unseen-
    // question pool for that subject only had 2 left) — scoring against
    // however many were actually asked, so a capped-down round can still
    // register as a perfect hit instead of being permanently unreachable.
    const askedCount = answeredQuestions.length || skill.questionCount;
    const isPerfect = correctCount === askedCount;
    addLog(`You used ${skill.name}! (${correctCount}/${askedCount} correct)`);
    submitRoundAnswer(pendingSkillId, correctCount, askedCount, isPerfect);
    setPendingSkillId(null);
  };

  // Rest heals immediately (no questions) and still counts as this round's
  // action — the opponent's attack this round still lands normally, same as
  // the solo BattleScreen's handleRest.
  const restConfig = REST_BY_ELEMENT[myMon.def.element];
  const handleRest = () => {
    if (myMon.restUsed >= restConfig.maxUsesPerBattle) return;
    const healAmount = Math.round(myMon.maxHp * restConfig.hpRestorePercent);
    const newHp = Math.min(myMon.maxHp, myMon.currentHp + healAmount);
    const newRestUsed = myMon.restUsed + 1;
    updateMyActive(prev => ({ ...prev, currentHp: newHp, restUsed: newRestUsed }));
    sendSelfStateSync({ currentHp: newHp, restUsed: newRestUsed });
    addLog(`${myMon.def.name} used Rest and restored ${healAmount} HP!`);
    setMyAction(makeStageAction({ animation: 'restore', element: myMon.def.element }));
    submitRoundAnswer(REST_ACTION_ID, 0, 0, false);
  };

  // Using an item consumes this round's action, same as Rest — the opponent's
  // pick still resolves against me normally. Self-targeting effects (heal,
  // buffs, cure, revive) apply directly to local state; the one
  // opponent-targeting effect (inflict_curse) is broadcast so their client
  // applies it to their own monster (see incomingStatusEffect above).
  const handleUseItem = async (key: string) => {
    // onUseItem is an async DB round-trip — without this guard, clicking the
    // same (or another) item several times before it resolves fires the item
    // multiple times in a single turn instead of once. The ref (not just
    // itemBusy state) makes the guard effective immediately, since a state
    // update isn't guaranteed to have committed before the next click event.
    if (itemBusyRef.current) return;
    const item = SHOP_CATALOG.find(i => i.key === key);
    if (!item) return;

    // Revive Stone can target any fainted teammate, not just the active
    // curio, so it needs a target picker before the item is actually
    // consumed — bail out here (no DB round-trip yet) if there's nothing
    // to revive.
    if (item.effect === 'revive') {
      if (!faintedMyMonsters.length) {
        addLog('❌ No fainted curios to revive!');
        return;
      }
      setShowItemMenu(false);
      setShowReviveMenu(true);
      return;
    }

    itemBusyRef.current = true;
    setItemBusy(true);

    const used = await onUseItem(key);
    if (!used) {
      itemBusyRef.current = false;
      setItemBusy(false);
      return;
    }

    setShowItemMenu(false);

    {
      const result = resolveItemEffect(item, `${opponentName}'s curio`);
      if (result.healAmount !== undefined) {
        const newHp = Math.min(myMon.maxHp, myMon.currentHp + result.healAmount);
        updateMyActive(prev => ({ ...prev, currentHp: newHp }));
        sendSelfStateSync({ currentHp: newHp });
      } else if (result.selfStatus) {
        const { status, statusTurns } = result.selfStatus;
        updateMyActive(prev => ({ ...prev, status, statusTurns }));
        sendSelfStateSync({ status, statusTurns });
      } else if (result.opponentStatus) {
        sendStatusEffectToOpponent(result.opponentStatus.status, result.opponentStatus.statusTurns);
      }
      addLog(result.logMessage);
    }

    submitRoundAnswer(ITEM_ACTION_ID, 0, 0, false);
    itemBusyRef.current = false;
    setItemBusy(false);
  };

  const handleReviveTarget = async (idx: number) => {
    if (itemBusyRef.current) return;
    const target = myRoster[idx];
    if (!target || target.currentHp > 0) return;

    itemBusyRef.current = true;
    setItemBusy(true);

    const used = await onUseItem('revive_stone');
    if (!used) {
      itemBusyRef.current = false;
      setItemBusy(false);
      setShowReviveMenu(false);
      setShowItemMenu(true);
      return;
    }

    setShowReviveMenu(false);
    const newHp = Math.round(target.maxHp * 0.75);
    setMyRoster(prev => prev.map((m, i) => (i === idx ? { ...m, currentHp: newHp } : m)));
    sendBenchRevive(idx, newHp);
    addLog(`🔄 Used Revive Stone: ${target.def.name} revived!`);

    submitRoundAnswer(ITEM_ACTION_ID, 0, 0, false);
    itemBusyRef.current = false;
    setItemBusy(false);
  };

  const otherAliveMonsters = myRoster
    .map((m, i) => ({ m, i }))
    .filter(({ m, i }) => i !== myActiveIdx && m.currentHp > 0);

  const faintedMyMonsters = myRoster
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => m.currentHp <= 0);

  const handleSwitchMonster = (idx: number) => {
    const newMon = myRoster[idx];
    if (!newMon || newMon.currentHp <= 0) return;
    addLog(`You switched to ${newMon.def.name}!`);
    setMyActiveIdx(idx);
    sendMonsterSwitch(idx, false);
    setShowSwitchMenu(false);
    submitRoundAnswer(SWITCH_ACTION_ID, 0, 0, false);
  };

  const handleSurrender = () => {
    setConfirmSurrender(false);
    addLog('You surrendered the battle.');
    pauseBattleTheme();
    playBattleSfx('defeat');
    declareBattleEnd(opponentId, 'surrender');
  };

  if (forfeitedByOpponent && !battleEnded) {
    addLog(`${opponentName} disconnected — you win!`);
  }

  const availableTiers = getAvailableSkillTiers(myMon.level, myMon.def);
  const equippedSkills = getEquippedSkills(myMon.userMonster?.equipped_skills, myMon.def);
  const secondsLeft = deadlineAt && !untimed ? Math.max(0, Math.ceil((deadlineAt - now) / 1000)) : null;

  if (phase === 'ended' && battleEnded) {
    const iWon = battleEnded.winnerId === myUserId;
    const isDraw = !battleEnded.winnerId;
    const me = USERS[myUserId];
    const opponent = USERS[opponentId];

    const reasonLabel =
      battleEnded.reason === 'forfeit_disconnect' ? `${opponentName} disconnected`
      : battleEnded.reason === 'surrender' ? (iWon ? `${opponentName} surrendered` : 'You surrendered')
      : 'Fight complete';
    const modeLabel = `${BATTLE_MODES[mode].icon} ${BATTLE_MODES[mode].name}${isPure ? ' · just for fun' : ''}`;

    return (
      <PostBattleSummary
        outcome={isDraw ? 'draw' : iWon ? 'win' : 'loss'}
        reasonLabel={`${modeLabel} · ${reasonLabel}`}
        left={{ avatarSrc: me?.avatar || '/userpics/userpics_premium/ssb3.png', name: me?.fullName ?? myUserId, mon: myMon, team: myRoster, isWinner: iWon }}
        right={{ avatarSrc: opponentAvatarSrc || opponent?.avatar || '/userpics/userpics_premium/ssb3.png', name: opponent?.fullName ?? opponentName, mon: oppMon, team: oppRoster, isWinner: !iWon && !isDraw }}
        log={log}
        onContinue={() => onBattleEnd(iWon)}
      />
    );
  }

  const myDisplayName = USERS[myUserId]?.fullName ?? 'You';

  const overlay = answering && pendingSkillId ? (
    <div data-tutorial-id="battle-question" className="w-full max-w-xl bg-white border border-[#8b5e2a] rounded-2xl p-4 max-h-full overflow-y-auto battle-panel-in">
      <BattleQuestionModal
        questions={questions}
        count={SKILLS[pendingSkillId].questionCount}
        embedded
        gradingUserId={gradingUserId}
        gradeOverride={gradeOverride}
        onComplete={handleQuestionsComplete}
        canSkip={canSkip}
        skipCost={skipCost}
        onSkip={handleSkipQuestion}
        goldSpentThisBattle={goldSpentThisBattle}
        maxGoldPerBattle={maxGoldPerBattle}
      />
    </div>
  ) : showItemMenu ? (
    <div className="w-full max-w-sm bg-neutral-950 border border-neutral-700 rounded-2xl p-4 space-y-2 max-h-full overflow-y-auto battle-panel-in">
      <p className="text-white font-bold text-center mb-2 flex items-center justify-center gap-1">
        <img src="/icons/stats/items.svg" alt="" className="w-4 h-4 object-contain" /> Select an Item
      </p>
      {Object.entries(inventory).filter(([, qty]) => !!qty && qty > 0).length === 0 ? (
        <p className="text-gray-500 text-sm text-center">No items in inventory.</p>
      ) : (
        Object.entries(inventory).map(([key, qty]) => {
          if (!qty || qty <= 0) return null;
          const itemData = SHOP_CATALOG.find(i => i.key === key);
          if (!itemData) return null;
          const noReviveTargets = itemData.effect === 'revive' && faintedMyMonsters.length === 0;
          return (
            <button
              key={key}
              // eslint-disable-next-line react-hooks/refs -- click handler; its double-use ref guard is only read on click
              onClick={() => { playPageFlip(); handleUseItem(key); }}
              disabled={itemBusy || noReviveTargets}
              className="w-full flex items-center justify-between bg-black/30 hover:bg-black/50 rounded-lg px-4 py-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed btn-tactile"
            >
              <span className="text-left flex items-center gap-2">
                <img src={itemData.icon} alt={itemData.name} className="w-6 h-6 object-contain flex-shrink-0" />
                <span>
                  <span className="text-sm font-bold text-white">{itemData.name}</span>
                  <span className="block text-xs text-gray-400">{noReviveTargets ? 'No fainted curios to revive' : itemData.desc}</span>
                </span>
              </span>
              <span className="text-xs text-amber-400 font-mono">x{qty}</span>
            </button>
          );
        })
      )}
      <button
        onClick={() => { playPageFlip(); setShowItemMenu(false); }}
        className="w-full text-center text-xs text-gray-500 hover:text-gray-300 pt-1 btn-tactile"
      >
        Cancel
      </button>
    </div>
  ) : showSwitchMenu ? (
    <div className="w-full max-w-sm bg-neutral-950 border border-neutral-700 rounded-2xl p-4 space-y-2 max-h-full overflow-y-auto battle-panel-in">
      <p className="text-white font-bold text-center mb-2 flex items-center justify-center gap-1">
        <img src="/icons/stats/switch.svg" alt="" className="w-4 h-4 object-contain" /> Switch Curio
      </p>
      {otherAliveMonsters.length === 0 ? (
        <p className="text-gray-500 text-sm text-center">No other curios available.</p>
      ) : (
        otherAliveMonsters.map(({ m, i }) => (
          <button
            key={i}
            onClick={() => { playPageFlip(); handleSwitchMonster(i); }}
            className="w-full flex items-center justify-between bg-black/30 hover:bg-black/50 rounded-lg px-4 py-2 transition-colors btn-tactile"
          >
            <span className="text-left">
              <span className="text-sm font-bold text-white">{m.def.name} Lv.{m.level}</span>
              <span className="block text-xs text-gray-400">{m.currentHp}/{m.maxHp} HP</span>
            </span>
          </button>
        ))
      )}
      <button
        onClick={() => { playPageFlip(); setShowSwitchMenu(false); }}
        className="w-full text-center text-xs text-gray-500 hover:text-gray-300 pt-1 btn-tactile"
      >
        Cancel
      </button>
    </div>
  ) : showReviveMenu ? (
    <div className="w-full max-w-sm bg-neutral-950 border border-neutral-700 rounded-2xl p-4 space-y-2 max-h-full overflow-y-auto battle-panel-in">
      <p className="text-white font-bold text-center mb-2 flex items-center justify-center gap-1">
        <img src="/icons/rewards/gift.svg" alt="" className="w-4 h-4 object-contain" /> Revive Which Curio?
      </p>
      {faintedMyMonsters.length === 0 ? (
        <p className="text-gray-500 text-sm text-center">No fainted curios available.</p>
      ) : (
        faintedMyMonsters.map(({ m, i }) => (
          <button
            key={i}
            onClick={() => { playPageFlip(); handleReviveTarget(i); }}
            disabled={itemBusy}
            className="w-full flex items-center justify-between bg-black/30 hover:bg-black/50 rounded-lg px-4 py-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed btn-tactile"
          >
            <span className="text-left">
              <span className="text-sm font-bold text-white">{m.def.name} Lv.{m.level}</span>
              <span className="block text-xs text-gray-400">0/{m.maxHp} HP — Fainted</span>
            </span>
          </button>
        ))
      )}
      <button
        onClick={() => { playPageFlip(); setShowReviveMenu(false); setShowItemMenu(true); }}
        className="w-full text-center text-xs text-gray-500 hover:text-gray-300 pt-1 btn-tactile"
      >
        Cancel
      </button>
    </div>
  ) : confirmSurrender ? (
    <div className="w-full max-w-sm bg-neutral-950 border border-red-900 rounded-2xl p-4 text-center space-y-3 battle-panel-in">
      <p className="text-white font-bold">Surrender the battle?</p>
      <p className="text-xs text-gray-400">
        {isPure
          ? <>{opponentName} will get the win.</>
          : <>You&apos;ll earn no Curio EXP or Gold. {opponentName} will win with half EXP and no Gold.</>}
      </p>
      <div className="flex gap-2">
        <button
          onClick={() => { playPageFlip(); setConfirmSurrender(false); }}
          className="flex-1 bg-neutral-800 hover:bg-neutral-700 text-white py-2 rounded-lg btn-tactile"
        >
          Cancel
        </button>
        <button
          onClick={() => { playPageFlip(); handleSurrender(); }}
          className="flex-1 bg-red-700 hover:bg-red-600 text-white py-2 rounded-lg font-bold btn-tactile"
        >
          Surrender
        </button>
      </div>
    </div>
  ) : null;

  const actionPanel = phase === 'select_skill' ? (
    <div>
      <div className="bstage-moves" data-tutorial-id="battle-moves">
        {([1, 2, 3] as const).map(tier => {
          const equippedSkill = equippedSkills[tier - 1];
          const { isLocked, requiredLevel } = getSkillSlotLock(myMon.userMonster?.equipped_skills, myMon.def, tier, availableTiers);
          if (isLocked) {
            return <PlaceholderTile key={tier} title={`🔒 ${SKILLS[myMon.def.skills[tier - 1]]?.name}`} sub={`Unlocks at Lv.${requiredLevel}`} />;
          }
          if (!equippedSkill) {
            return <PlaceholderTile key={tier} title="Empty slot" sub="Teach a skill from the Compendium" />;
          }
          return (
            <ActionTile
              key={tier}
              variant="quest"
              onClick={() => handleSkillSelect(equippedSkill.id)}
              icon={<img src={getSkillIconSrc(equippedSkill)} alt="" className="w-full h-full object-contain" />}
              title={equippedSkill.name}
              sub={isPure
                ? `💥 ${Math.round(powerOdds(equippedSkill.questionCount).crit * 100)}% critical`
                : `${equippedSkill.questionCount} question${equippedSkill.questionCount > 1 ? 's' : ''}`}
              element={equippedSkill.element}
            />
          );
        })}
      </div>

      <div className="bstage-utils mt-[7px]" data-tutorial-id="battle-utils">
        <ActionTile
          variant="quest"
          onClick={handleRest}
          disabled={myMon.restUsed >= restConfig.maxUsesPerBattle}
          icon={<img src="/icons/stats/rest.svg" alt="" className="w-full h-full object-contain" />}
          title={<>Rest <InfoTag text="Heals your monster and uses up this round's turn — the opponent still attacks normally. Limited uses per battle." /></>}
          sub={`Restore ${Math.round(restConfig.hpRestorePercent * 100)}% HP`}
        />
        <ActionTile
          variant="quest"
          color="#4f46e5"
          onClick={() => { setShowItemMenu(true); setShowSwitchMenu(false); setConfirmSurrender(false); }}
          icon={<img src="/icons/stats/items.svg" alt="" className="w-full h-full object-contain" />}
          title={<>Items <InfoTag text="Using an item also uses up this round's turn — the opponent still attacks normally." /></>}
          sub="Use an item"
        />
        <ActionTile
          variant="quest"
          color="#0d9488"
          onClick={() => { setShowSwitchMenu(true); setShowItemMenu(false); setConfirmSurrender(false); }}
          disabled={otherAliveMonsters.length === 0}
          icon={<img src="/icons/stats/switch.svg" alt="" className="w-full h-full object-contain" />}
          title={<>Switch <InfoTag text="Swap to another curio on your team — also uses up this round's turn." /></>}
          sub={otherAliveMonsters.length > 0 ? 'Change your curio' : 'No other curios'}
        />
        <ActionTile
          variant="quest"
          onClick={() => { setConfirmSurrender(true); setShowItemMenu(false); setShowSwitchMenu(false); }}
          danger
          icon={<img src="/icons/stats/surrender.svg" alt="" className="w-full h-full object-contain" />}
          title={<>Surrender <InfoTag text={isPure ? 'Ends the match right away. Your opponent gets the win.' : 'Ends the match immediately. You earn no EXP or Gold; your opponent wins with half EXP and no Gold.'} /></>}
          sub="Forfeit the match"
        />
      </div>
    </div>
  ) : null;

  const statusBanner =
    phase === 'waiting_for_opponent' ? <p className="text-sm text-gray-300 bg-black/50 inline-block px-3 py-1 rounded-full">Waiting for {opponentName} to join the battle channel...</p>
    : phase === 'awaiting_opponent' && !answering ? <p className="text-sm text-gray-300 bg-black/50 inline-block px-3 py-1 rounded-full">Waiting for {opponentName} to finish their round...</p>
    : phase === 'round_resolved' && myMon.currentHp > 0 && oppMon.currentHp > 0 ? <p className="text-sm text-gray-300 bg-black/50 inline-block px-3 py-1 rounded-full">Round resolved — next round starting...</p>
    : null;

  return (
    <BattleStage
      leftName={myDisplayName}
      rightName={opponentName}
      coinToss={coinToss}
      powerRoll={powerRoll}
      // Round clock is shared — the intro's Ready button counts down and
      // starts on its own (round 1 is extended to cover it).
      // Untimed (battle training): no clock, so the kid taps Ready themselves.
      introAutoStartMs={untimed ? undefined : BATTLE_INTRO_READY_AUTOSTART_MS}
      onIntroDone={() => setIntroDone(true)}
      leftTeam={myRoster.map((m, i) => ({ fainted: m.currentHp <= 0, active: i === myActiveIdx, spriteUrl: curioSpriteUrl(m.def) }))}
      rightTeam={oppRoster.map((m, i) => ({ fainted: m.currentHp <= 0, active: i === oppActiveIdx, spriteUrl: curioSpriteUrl(m.def) }))}
      leftMon={{ name: myMon.def.name, level: myMon.level, def: myMon.def, currentHp: myMon.currentHp, maxHp: myMon.maxHp, status: myMon.status, animClassName: myAnim, action: myAction, damagePopup: myDamagePopup, quality: myMon.userMonster?.quality }}
      rightMon={{ name: oppMon.def.name, level: oppMon.level, def: oppMon.def, currentHp: oppMon.currentHp, maxHp: oppMon.maxHp, status: oppMon.status, animClassName: oppAnim, action: oppAction, damagePopup: oppDamagePopup, quality: oppMon.userMonster?.quality }}
      roundBadge={secondsLeft !== null ? `${isPure ? '⚔️ Pure · ' : ''}⏱ ${secondsLeft}s` : (isPure ? '⚔️ Pure' : null)}
      log={log}
      banner={banner}
      statusBanner={statusBanner}
      actionPanel={actionPanel}
      overlay={overlay}
    />
  );
}
