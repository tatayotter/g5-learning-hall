'use client';
import { useState, useEffect, useRef, useMemo, useEffectEvent, useLayoutEffect, useCallback } from 'react';
import type { GuildKey } from '@/lib/dailyChecklist';
import { TOWN_HOME_SPOT, type TownPage } from '@/lib/townNpcs';
import type { WeeklyPackageData } from '@/lib/weeklyPackage';
import { AnimatePresence, motion } from 'framer-motion';
import { hasSeenTabTutorial, markTabTutorialSeen } from '@/lib/tutorial';
import { useTutorialSequence, TutorialStep } from '@/hooks/useTutorialSequence';
import TutorialSpotlight from '@/components/TutorialSpotlight';
import { claimTrainerFirstWin } from '@/lib/trainerGold';
import { supabase } from '@/lib/supabase';
import { fetchCurioCollection } from '@/lib/curioCollection';
import { hasOfflineCopy, needsConnection, readingOffline } from '@/lib/offlineReads';
import { isOffline } from '@/lib/offlineSnapshot';
import { battlingTrainersOffline, offlineArenaQuestions, queueTrainerBattle, spendItemOffline, type OfflineBattleAnswer } from '@/lib/offlineTrainers';
import type { PoolQuestion } from '@/lib/offlineQuests';
import { gradeScrollOffline } from '@/lib/offlineMap';
import type { BattleLogEvent } from '@/lib/battleLog';
import { useIsOffline } from '@/hooks/useIsOffline';
import OfflineUnavailable from '@/components/OfflineUnavailable';
import { playCurioLevelUp, playPageFlip, playShopPurchase } from '@/lib/sounds';
import { logAction } from '@/lib/playerlog';
import { trackEvent } from '@/lib/analytics';
import { UserId, USERS, gradeToNumber } from '@/lib/userSession';
import { useMapPresence } from '@/hooks/useMapPresence';
import { encodeTeam } from '@/lib/companions';
import { useBotPresence } from '@/hooks/useBotPresence';
import { BOT_PROFILES, BOT_IDS, buildBotTeam, type BotProfile } from '@/lib/botProfiles';

// Local-only id for a bot battle; called from event handlers, never during render.
const newBotBattleId = (botId: string) => `${botId}_${Date.now()}`;
import { Nail } from '@/components/battle/MonsterHpPanel';
import { questButtonFontFamily, questButtonLetterSpacing, questButtonDropShadow, questTextShadowStyle, questTextStyle } from '@/components/GameButton';
import WildEncounterModal, { type WildEncounterQuestion } from '@/components/WildEncounterModal';
import CurioRevealModal from '@/components/CurioRevealModal';
import { promoteCaughtToTeam } from '@/lib/curioTeam';
import DuplicateCatchModal from '@/components/DuplicateCatchModal';
import {
  MONSTERS, WILD_MONSTERS, ALL_MONSTERS, GUILD_MONSTERS, BATTLE_CONSTANTS,
  getScaledStats, getMonsterLevel, getCounterElement,
  pickRandomWildMonsterId, getGuildMonsterDisplay, getGraduatedMonsterDisplay, getOwnedMonsterDisplay,
  NpcTrainer, MonsterDef, TrainerMonster,
} from '@/lib/monsterConfig';
import { fetchInventory, spendInventoryItem, spendGold, spendGoldAndGrantItem, InventoryMap } from '@/lib/inventory';
import { rollFreshQualityTier, QUALITY_STAT_MULTIPLIER, type QualityTier } from '@/lib/curioQuality';
import {
  fetchAnsweredArenaQuestionIds, markArenaQuestionsCompleted, resetArenaHistory,
  fetchQuestionPool, markQuestionsCompleted,
  fetchSubclassProfile, guildLevelForKey, SubclassProfile,
} from '@/lib/guildEngine';
import { UserMonster, ActiveBattleMonster, type BattleQuestion } from '@/components/battle/shared';
import LeaderboardPanel from '@/components/LeaderboardPanel';
import LinkParentGate from '@/components/LinkParentGate';
import { useLinkedStatus } from '@/hooks/useLinkedStatus';
import TradePanel from '@/components/trade/TradePanel';
import { PlayerSearchResult } from '@/lib/trades';
import { createInvite, respondToInvite, expireInvite } from '@/lib/liveBattle';
import { useLiveBattleInbox, type InviteResponse } from '@/hooks/useLiveBattleInbox';
import LiveBattleInviteToast from '@/components/LiveBattleInviteToast';
import { REGIONS } from '@/lib/regions';
import { FIRST_REGION, readLastPlace, rememberRegion } from '@/lib/lastPlace';
import { CaughtMonster, BattleState, GuildView, PendingWildCurio } from '@/components/monster/types';
import { logWildEncounterEvent } from '@/lib/wildEncounterLog';
import { trackingScrollKey, TRACKING_SCROLL_COST } from '@/lib/curioTracking';
import CompendiumPanel from '@/components/monster/CompendiumPanel';
import StarterSelection from '@/components/monster/StarterSelection';
import HatcheryPanel from '@/components/monster/HatcheryPanel';
import { EggChainMap, CurioEgg, fetchEggChainMap, fetchUserEggs, eggReadyLevel } from '@/lib/curioEggs';
import { takePrefetch, MonsterGuildPrefetch } from '@/lib/tabPrefetch';
import MapView from '@/components/monster/MapView';
import TeamView from '@/components/monster/TeamView';
import { recordCurioStory } from '@/lib/curioStory';
import BattleViews from '@/components/monster/BattleViews';
import TrainersView from '@/components/monster/TrainersView';
import BattleTraining from '@/components/monster/BattleTraining';
import BattleModePicker from '@/components/monster/BattleModePicker';
import { BATTLE_MODES, battleModeOf, type BattleMode } from '@/lib/battleMode';
import { prefetchBattleStage } from '@/lib/phaserBattle/prefetch';

// ─── TYPES ───────────────────────────────────────────────────────────────────

interface MonsterGuildProps {
  userId: string;
  playerLevel: number;
  currentGold: number;
  packageData: WeeklyPackageData;
  // Used by TeamPanel's Tutor-Curio gold sync, unrelated to question grading
  // (grading now just needs userId — see the gradeMonsterQuestion call sites below).
  weekStartingDate: string;
  onBattleWon: (kind: 'trainer' | 'sibling' | 'dummy') => void;
  onGoldAwarded: (amount: number) => void;
  // Syncs the locally cached gold balance after an RPC that ALREADY
  // performed its own atomic server-side deduction (tutor_curio) — unlike
  // onGoldAwarded, this must not trigger a second real deduction. Mirrors
  // MonsterShop's onSpendGold.
  onGoldSynced: (newStats: { gold: number; xp: number; level: number }) => void;
  // Same "sync, don't re-apply" idea as onGoldSynced, but for TradePanel:
  // respond_to_trade already wrote the real gold change straight to
  // player_progress server-side, so this just refetches and mirrors it
  // locally rather than taking a value to diff into another delta RPC call.
  onProgressSynced: () => void;
  initialView?: GuildView;
  // Whether Curio Arena's sidebar badge should light up for an egg-ready
  // curio — combined by the caller with its own hatched/stalled-egg checks
  // (see docs/curio-egg-mechanism-design.md).
  onEggBadgeChange?: (hasReadyCurio: boolean) => void;
  // Bumped by app/page.tsx after an egg-hatch reveal closes — forces a
  // reload so the freshly hatched curio (inserted server-side by
  // sync_egg_progress, independently of this component's own mount-time
  // fetch) actually shows up in My Team/bench without an unrelated reload.
  eggRefreshSignal?: number;
  // Achievement-counter bumps (see lib/achievements.ts and
  // useWeeklyData's bumpCounters) for mechanics added since the last
  // achievements pass — graduation, Tutor rerolls, confirmed trades, a
  // freshly-caught (not duplicate) legendary, and the Tatay joke fight.
  onGraduated?: () => void;
  onTutored?: () => void;
  onTradeConfirmed?: () => void;
  onLegendaryCaught?: () => void;
  onTatayBattleResult?: (won: boolean) => void;
  /** A guild master in town opens their guild's quests. */
  onPlayGuild?: (guild: GuildKey) => void;
  /** A town NPC opens a page outside the arena (the Shopkeeper's Shop); Curios opens here. */
  onOpenPage?: (page: TownPage) => void;
  /** The map is the game's home (new nav): see MapHome. */
  mapHome?: MapHome;
}

/** The map as the game's home (new nav, components/nav/GameNav.tsx). */
export interface MapHome {
  /** Today's Main Quest is done (Baylan's "!" and the guide arrow go away). */
  questDone: boolean;
  /** Goes up by one to send the kid home to the town's fountain square, next to Baylan. */
  townRequest: number;
  /** Goes up by one to open the Curio Arena menu (team, hatchery, compendium...). */
  curiosRequest: number;
  /** Where the kid is: in town, out on another map, or not on the map (an arena page, a battle). */
  onPlace: (place: 'town' | 'wild' | null) => void;
  /** A page is open over the map: the map sleeps and the kid can't walk. */
  paused?: boolean;
}

// Gold awarded when a wild encounter win would-be-catch a species already
// owned (active team or uncollected inbox) — converted instead of stacking.
const DUPLICATE_CATCH_GOLD = 100;

// Tries a found wild curio gives, shared by its questions and battles: a
// wrong answer uses one, and so does starting a battle (so reloading
// mid-battle can't dodge a loss). It flees when a miss or a lost battle
// leaves none.
const WILD_ENCOUNTER_TRIES = 3;

// ─── QUESTION HELPERS ─────────────────────────────────────────────────────────

// sq_wild_encounter rows carry the lorekeeper-style choice columns WildEncounterModal reads.
async function fetchWildPool(userId: string, gradeLevel?: number): Promise<WildEncounterQuestion[]> {
  return fetchQuestionPool<WildEncounterQuestion>(userId, 'sq_wild_encounter', 'wild_encounter', gradeLevel);
}

function extractQuestions(packageData: WeeklyPackageData | undefined): BattleQuestion[] {
  if (!packageData) return [];
  const questions: BattleQuestion[] = [];
  Object.values(packageData).forEach((day) => {
    if (typeof day === 'object' && day !== null) {
      // Object.entries (not values) so each question can be tagged with the
      // subject key it was nested under — the raw quiz/questions items carry
      // no subject field of their own, and BattleQuestionModal needs one to
      // show players which subject a battle question is testing.
      Object.entries(day).forEach(([subjectName, subject]) => {
        if (subject?.quiz) {
          questions.push(...subject.quiz.map((q) => ({ ...q, subject: subjectName })));
        } else if (subject?.questions) {
          questions.push(...subject.questions.map((q) => ({ ...q, subject: subjectName })));
        }
      });
    }
  });
  return questions;
}

// ─── MAIN MONSTER GUILD ───────────────────────────────────────────────────────

interface WildEncounterState {
  monsterId: string;
  level: number;
  question: WildEncounterQuestion;
  attemptsLeft: number;
  quality: QualityTier;
}

// "Known but not yet engaged" curio — MonsterGuild owns identity (species/
// level/question, all picked at roll-success time same as before), while
// TrainingMap.tsx owns WHERE it renders on the map (curioPos, picked
// adjacent to the player) and calls onEnterCurio when the player walks onto
// it. Walking in is what promotes this into a real WildEncounterState.
interface CurioState {
  id: number;
  monsterId: string;
  level: number;
  question: WildEncounterQuestion | null;
  attemptsLeft: number;
  // Rolled fresh at spawn time (see rollFreshQualityTier) — shown as the
  // map marker's ground-glow color before the player ever engages it, and
  // carried onto the caught monster's row if they win the catch.
  quality: QualityTier;
  region: string | null; // where it spawned; it follows the player between maps
  spawnedAt: string;
  // Summoned with a Tracking Scroll (lib/curioTracking.ts): never runs away.
  tracked?: boolean;
}

// Wild curios, plus starters a Tracking Scroll can summon.
const curioSpecies = (id: string) => WILD_MONSTERS[id] ?? ALL_MONSTERS[id];

export default function MonsterGuild({ userId, playerLevel, currentGold, packageData, weekStartingDate, onBattleWon, onGoldAwarded, onGoldSynced, onProgressSynced, initialView, onEggBadgeChange, eggRefreshSignal, onGraduated, onTutored, onTradeConfirmed, onLegendaryCaught, onTatayBattleResult, onPlayGuild, onOpenPage, mapHome }: MonsterGuildProps) {
  // Mounted/unmounted with this component (i.e. with the Curio Arena tab),
  // not app-wide — a deliberate tradeoff made 2026-08-12 to cut concurrent
  // Realtime connections against the free-tier ceiling. This means a PvP
  // challenge sent to a player who isn't currently on this tab will never
  // reach them (no app-wide toast anymore); see the free-tier maximization
  // notes for the accepted cost of this change.
  const selfProfile = USERS[userId];
  const liveBattleInbox = useLiveBattleInbox(userId, selfProfile?.name || userId, selfProfile?.grade);
  // Arena sub-nav drawer + responsive state (mirrors SidebarRail hooks)
  const [arenaNavOpen, setArenaNavOpen] = useState(false);

  // Fetch the battle stage (Phaser + its scene) while the kid looks around,
  // so the first battle's intro isn't waiting on it. A moment after opening,
  // so the arena's own map and data load first.
  useEffect(() => {
    const t = setTimeout(prefetchBattleStage, 1500);
    return () => clearTimeout(t);
  }, []);

  // First-visit tutorial for this tab (see components/Dashboard.tsx for the
  // board/guilds equivalents). This component mounts fresh each time the
  // kid enters the Curio Arena tab (Dashboard conditionally renders it, it
  // doesn't stay mounted in the background) and unmounts on leaving, so
  // "mounted" already IS the "just switched to this tab" signal — no
  // separate tab-transition gate hook needed, just a lazy one-time check.
  // Single step, since the arena's own sub-nav (map/team/trainers/...) lives
  // behind this FAB+drawer rather than being always-visible tiles like
  // board/guilds — that's the one thing worth teaching up front.
  // Battle training (components/monster/BattleTraining.tsx): offered on each
  // Arena visit until finished, replayable from the Trainers list.
  // `immersive` = its story or a fight is on screen, so the arena steps aside.
  const [battleTraining, setBattleTraining] = useState<{ replay: boolean } | null>(null);
  const [trainingImmersive, setTrainingImmersive] = useState(false);
  const battleTrainingOpenRef = useRef(false);
  useLayoutEffect(() => { battleTrainingOpenRef.current = battleTraining !== null; });
  const trainingOfferedRef = useRef(false);
  const [monsterTutorialActive, setMonsterTutorialActive] = useState(() => !hasSeenTabTutorial('monster', userId));
  const monsterTutorialSteps: TutorialStep[] = useMemo(() => [{
    id: 'monster-open-menu',
    title: 'Curio Arena',
    body: 'Battle trainers and wild Curios to earn XP and Gold. Tap this compass to see your team, trainers, and more.',
    waitFor: arenaNavOpen,
  }], [arenaNavOpen]);
  const monsterTutorial = useTutorialSequence({
    tabKey: 'monster',
    active: monsterTutorialActive && !battleTraining,
    steps: monsterTutorialSteps,
    onDone: () => {
      markTabTutorialSeen('monster', userId);
      setMonsterTutorialActive(false);
    },
  });
  const [isLandscape, setIsLandscape] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const check = () => {
      setIsLandscape(window.innerWidth > window.innerHeight);
      setIsDesktop(window.innerWidth >= 1024);
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);
  const [loading, setLoading] = useState(true);
  // Offline, with offline play on, the team, Hatchery and Compendium open from the copy kept on
  // the device (lib/curioCollection.ts) and the Training Map can be walked alone, scrolls and
  // trash included (lib/offlineMap.ts), and trainers can be battled (lib/offlineTrainers.ts);
  // trade and the leaderboard need the server.
  const offline = useIsOffline();
  // The answers, items and hidden turn-by-turn log (lib/battleLog.ts) of an offline trainer
  // battle in progress, sent with it on reconnect.
  const offlineBattleAnswersRef = useRef<OfflineBattleAnswer[]>([]);
  const offlineBattleItemsRef = useRef<string[]>([]);
  const offlineBattleLogRef = useRef<BattleLogEvent[]>([]);
  // Whether the trainer battle in progress is an offline one, and its questions: decided once when
  // it starts, so a connection that comes or goes mid-battle doesn't switch how it's graded, how
  // items are taken or how it's saved.
  const [offlineBattle, setOfflineBattle] = useState<{ questions: PoolQuestion[] } | null>(null);
  const [userMonsters, setUserMonsters] = useState<UserMonster[]>([]);
  const [battleState, setBattleState] = useState<BattleState | null>(null);
  const [view, setView] = useState<GuildView>(initialView ?? 'map');
  // Gates the Leaderboard tab and PvP challenges for self-registered,
  // unlinked children — see docs/parent-child-linking-design.md and
  // components/LinkParentGate.tsx. `false` = unclaimed child (gate on);
  // `true`/`null`/`undefined` (linked / not a child account / still
  // loading) = don't gate.
  const linked = useLinkedStatus();
  const isGatedUnlinked = linked === false;
  // Shown instead of starting a real-student PvP challenge while unlinked.
  const [showPvpParentGate, setShowPvpParentGate] = useState(false);
  // Set by a map sprite's "Trade" button (handleTradePlayer below) so the
  // Trade tab it switches to can skip its own player search — see
  // TradePanel's presetTarget prop. Cleared on any manual nav-tab click.
  const [tradeTarget, setTradeTarget] = useState<PlayerSearchResult | null>(null);
  // World Map — null shows the region picker; a region id enters that
  // region's Training Map. 'ledgers_heart' behaves exactly like the original
  // single Training Map (unfiltered encounters, DB-persisted position).
  // A login starts where the kid last was (lib/lastPlace.ts); the very first one in Inkwell Town.
  const [startPlace] = useState(() => {
    const last = readLastPlace(userId);
    return last && REGIONS[last.region] ? last : null;
  });
  const [activeRegion, setActiveRegion] = useState<string>(() => startPlace?.region ?? FIRST_REGION);
  // The saved spot on that map, until the kid moves to another map.
  const [resumeSpot, setResumeSpot] = useState(() => (
    startPlace && startPlace.x !== undefined && startPlace.y !== undefined ? { x: startPlace.x, y: startPlace.y } : undefined
  ));
  // Coming home to town (first login, the Town button) lands next to Baylan; walking in
  // through the gate lands at the gate. townVisit remounts the map even when already in town.
  const [townHome, setTownHome] = useState(!startPlace);
  const [townVisit, setTownVisit] = useState(0);
  // `at`: where to arrive (back over the Hideout's bridge: next to its signpost in town).
  const enterRegion = useCallback((regionId: string, at?: { x: number; y: number }) => { setTownHome(false); setResumeSpot(at); setActiveRegion(regionId); }, []);
  const townRequest = mapHome?.townRequest ?? 0;
  const curiosRequest = mapHome?.curiosRequest ?? 0;
  const seenTownRequest = useRef(townRequest);
  const seenCuriosRequest = useRef(curiosRequest);
  useEffect(() => {
    if (townRequest === seenTownRequest.current) return;
    seenTownRequest.current = townRequest;
    setView('map');
    setTownHome(true);
    setResumeSpot(undefined);
    setActiveRegion('town');
    setTownVisit(n => n + 1);
  }, [townRequest]);
  useEffect(() => {
    if (curiosRequest === seenCuriosRequest.current) return;
    seenCuriosRequest.current = curiosRequest;
    setArenaNavOpen(true);
  }, [curiosRequest]);
  // Tells the nav where the kid is: the town shows every button, other maps only a few.
  const onPlace = mapHome?.onPlace;
  useEffect(() => { rememberRegion(userId, activeRegion); }, [userId, activeRegion]);
  const place = view === 'map' && !trainingImmersive ? (activeRegion === 'town' ? 'town' : 'wild') : null;
  useEffect(() => { onPlace?.(place); }, [onPlace, place]);
  useEffect(() => () => onPlace?.(null), [onPlace]);
  const [activeBattle, setActiveBattle] = useState<NpcTrainer | null>(null);
  const [isWildEncounterBattle, setIsWildEncounterBattle] = useState(false);
  const [isDummyBattle, setIsDummyBattle] = useState(false);
  const [wildEncounter, setWildEncounter] = useState<WildEncounterState | null>(null);
  // Set the moment a scroll-answer roll succeeds (species/question already
  // picked); promoted into wildEncounter (opening WildEncounterModal) only
  // once the player walks onto its map position — see handleEnterCurio.
  const [curio, setCurio] = useState<CurioState | null>(null);
  const curioIdRef = useRef(0);
  // The rolled quality of whichever wild curio battle is currently active —
  // wildEncounter/curio are both cleared the instant the battle starts (see
  // handleWildEncounterCorrect), so this is what handleBattleEnd's catch
  // insert reads to carry the roll onto the caught monster's row.
  const [activeWildQuality, setActiveWildQuality] = useState<QualityTier>('normal');
  const [walkLocked, setWalkLocked] = useState(false);
  const walkLockTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [caughtMonsters, setCaughtMonsters] = useState<CaughtMonster[]>([]);
  const [pvpOpponent, setPvpOpponent] = useState<{ id: UserId; name: string } | null>(null);
  const [pvpOpponentTeam, setPvpOpponentTeam] = useState<ActiveBattleMonster[] | null>(null);
  const [liveBattleId, setLiveBattleId] = useState<string | null>(null);
  const [liveBattleOpponent, setLiveBattleOpponent] = useState<{ id: UserId; name: string } | null>(null);
  const [liveBattleSide, setLiveBattleSide] = useState<'challenger' | 'opponent'>('challenger');
  const [liveBattleTeams, setLiveBattleTeams] = useState<{ mine: ActiveBattleMonster[]; opp: ActiveBattleMonster[] } | null>(null);
  /** Accuracy (0–1) for the current bot battle, undefined for real PvP. */
  const [liveBattleBotAccuracy, setLiveBattleBotAccuracy] = useState<number | undefined>(undefined);
  /** Smart (questions, earns EXP) or Pure (no questions, no rewards) — lib/battleMode.ts. */
  const [liveBattleMode, setLiveBattleMode] = useState<BattleMode>('smart');
  /** Classmate the kid tapped Challenge on, while they pick Smart or Pure. */
  const [challengePick, setChallengePick] = useState<{ id: UserId; name: string } | null>(null);
  /** Bot that has "challenged" the player — shown via LiveBattleInviteToast. */
  const [pendingBotChallenge, setPendingBotChallenge] = useState<BotProfile | null>(null);

  // Which Arena screen a kid opens: one arena_view per screen change
  // (docs/analytics/tracking-plan.md). `via` is 'enter' for the screen the
  // Arena opens on, 'menu' for an Arena menu tap, and 'flow' when the game
  // moved them (a battle starting or ending, a link from another screen).
  // `prev_ms` is the time on the screen they just left; the last screen's time
  // is in the tab's screen_time instead.
  const arenaViaRef = useRef<'enter' | 'menu' | 'flow'>('enter');
  const arenaLastViewRef = useRef<{ view: GuildView; at: number } | null>(null);
  const logArenaView = useEffectEvent((next: GuildView) => {
    const now = Date.now();
    const prev = arenaLastViewRef.current;
    arenaLastViewRef.current = { view: next, at: now };
    const via = arenaViaRef.current;
    arenaViaRef.current = 'flow';
    const detail =
      next === 'battle' ? {
        battle_kind: isWildEncounterBattle ? 'wild' : isDummyBattle ? 'dummy' : pvpOpponentTeam ? 'pvp' : 'trainer',
        offline: !!offlineBattle,
      }
      : next === 'live_battle' ? { opponent: liveBattleBotAccuracy !== undefined ? 'bot' : 'player' }
      : {};
    trackEvent('arena_view', { view: next, from: prev?.view ?? null, via, prev_ms: prev ? now - prev.at : null, ...detail }, 'monster');
  });
  useEffect(() => { logArenaView(view); }, [view]);
  // Challenger-side mirror of LiveBattleInviteToast's 15s countdown: covers
  // the case where the invitee's client never even receives/renders the
  // toast (they're offline, or not on this tab), so their own timer would
  // never fire. Set right after a real invite is sent, cleared the moment
  // an invite_response (accept/decline/expire) for that same battle arrives.
  // Holds the battle id rather than a boolean so a stale timeout firing
  // after the player has already moved on to a *different* challenge is a
  // no-op (id mismatch) instead of expiring the wrong battle.
  const pendingChallengeIdRef = useRef<string | null>(null);
  const [notification, setNotification] = useState<string | null>(null);
  const showNotification = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 3000);
  };
  const [revealMonster, setRevealMonster] = useState<{ def: MonsterDef; level?: number; quality?: QualityTier } | null>(null);
  const [pendingDuplicate, setPendingDuplicate] = useState<{ monsterId: string; level: number; name: string; quality: QualityTier } | null>(null);
  const [inventory, setInventory] = useState<InventoryMap>({});
  const [answeredArenaIds, setAnsweredArenaIds] = useState<Set<string>>(new Set());
  const [subclassProfile, setSubclassProfile] = useState<SubclassProfile | null>(null);
  // Curio egg mechanism (see docs/curio-egg-mechanism-design.md)
  const [eggChainMap, setEggChainMap] = useState<EggChainMap>({});
  const [userEggs, setUserEggs] = useState<CurioEgg[]>([]);
  const loadEggs = async () => {
    setUserEggs(await fetchUserEggs(userId));
  };

  // ALL_MONSTERS, but with each guild companion swapped for the display tier
  // the player's guild level currently allows — name/emoji/description/base
  // stats all come from that tier (skills/skillUnlocks never change).
  // Species-wide display only: guild companions swapped for the tier the
  // player's guild level currently allows. Graduation is deliberately NOT
  // baked in here — it's purchased per owned user_monsters instance, and
  // since the egg mechanism a player can hold more than one instance of the
  // same species at different graduation tiers (a graduated adult plus its
  // own freshly hatched, ungraduated egg-child). Baking graduation into this
  // species-keyed map made every instance of a species render as whichever
  // one happened to be processed last. Callers that need a specific owned
  // row's display must layer its own graduation_tier on via
  // getOwnedMonsterDisplay(displayMonsters[m.monster_id], m.graduation_tier).
  const displayMonsters: Record<string, MonsterDef> = { ...ALL_MONSTERS };
  for (const id of Object.keys(GUILD_MONSTERS)) {
    const def = GUILD_MONSTERS[id];
    const guildLevel = guildLevelForKey(subclassProfile, def.guildEvolution?.guildKey);
    displayMonsters[id] = getGuildMonsterDisplay(def, guildLevel);
  }

  const allQuestions = extractQuestions(packageData);
  // Questions this player hasn't been asked yet, so repeated grinding surfaces
  // new material instead of the same handful of questions. Once every question
  // in the pool has been seen, the history resets (below) and it starts over.
  const questions = allQuestions.length === 0
    ? allQuestions
    : (() => {
        const unseen = allQuestions.filter(q => !answeredArenaIds.has(q.id));
        return unseen.length > 0 ? unseen : allQuestions;
      })();

  // Once every arena question has been seen, the cycle starts over.
  const withCycleReset = (ids: Set<string>) => {
    if (allQuestions.length === 0 || ids.size === 0) return ids;
    if (allQuestions.some(q => !ids.has(q.id))) return ids;
    resetArenaHistory(userId);
    return new Set<string>();
  };

  // Offline trainer battles grade from the downloaded answer key, and keep each answer for the
  // server to re-grade on reconnect.
  const gradeTrainerAnswerOffline = (question: { id: string; options?: unknown }, selected: string) => {
    offlineBattleAnswersRef.current.push({ questionId: question.id, selected });
    return gradeScrollOffline(userId, question, selected);
  };

  const handleQuestionsAnswered = (usedQuestions: BattleQuestion[]) => {
    if (usedQuestions.length === 0) return;
    const next = new Set(answeredArenaIds);
    usedQuestions.forEach(q => next.add(q.id));
    setAnsweredArenaIds(withCycleReset(next));
    // Offline, the sync marks them (sync_offline_trainer_battle).
    if (!isOffline()) markArenaQuestionsCompleted(userId, usedQuestions);
  };

  const loadData = async (isBattleInProgress = false) => {
    // If in battle, we only want to update inventory, not reset monster/battle state
    if (isBattleInProgress) {
      const invData = await fetchInventory(userId);
      setInventory(invData || {});
      return;
    }

    setLoading(true);
    applyGuildData(await fetchGuildData());
  };

  // Everything the arena needs for this user.
  const fetchGuildData = async (): Promise<MonsterGuildPrefetch> => {
    // user_monsters is RLS-scoped to current_app_user_id(), which resolves
    // through the anon-auth identity link (see lib/userSession.ts's
    // linkIdentity) — without waiting for a session here, a query fired
    // right after login can race ahead of that link and get silently
    // filtered to zero rows (no error, just an empty result), exactly like
    // useWeeklyData.ts's fetchData already guards against for player_progress.
    //
    // A prefetch fired at login (see lib/tabPrefetch.ts) already awaited its
    // own ensureAnonymousSession() before running this exact set of queries —
    // reuse that resolved bundle whole on first mount instead of re-querying,
    // and only fall through to a fresh Promise.all when there's no prefetch
    // (later reloads, or a login that skipped prefetch).
    const prefetched = await takePrefetch<MonsterGuildPrefetch>(userId, 'monsterGuild');
    if (prefetched) return prefetched;
    {
      // Offline this is the copy kept on the device (lib/curioCollection.ts).
      const [collection, invData, answeredIds, subProfile] = await Promise.all([
        fetchCurioCollection(userId),
        fetchInventory(userId),
        fetchAnsweredArenaQuestionIds(userId),
        fetchSubclassProfile(userId),
      ]);
      return {
        userMonsters: collection.userMonsters,
        battleState: collection.battleState,
        inventory: invData || {},
        answeredArenaIds: answeredIds,
        caughtMonsters: collection.caughtMonsters,
        subclassProfile: subProfile,
      };
    }
  };

  const applyGuildData = (data: MonsterGuildPrefetch) => {
    setUserMonsters(data.userMonsters);
    setBattleState(data.battleState);
    setInventory(data.inventory);
    setAnsweredArenaIds(withCycleReset(data.answeredArenaIds));
    setCaughtMonsters(data.caughtMonsters);
    setSubclassProfile(data.subclassProfile);
    setLoading(false);
    loadEggs();
  };

  // Refreshes just userMonsters + inventory after a Compendium learn/unlearn
  // — unlike loadData()'s full reload, this never touches `loading`, so the
  // Compendium's local selectedKey/pendingSlot state survives the refresh
  // instead of the panel unmounting mid-interaction.
  const refreshMonsterLoadouts = async () => {
    const [monstersRes, invData] = await Promise.all([
      supabase.from('user_monsters').select('*').eq('user_id', userId).order('slot'),
      fetchInventory(userId),
    ]);
    setUserMonsters(monstersRes.data || []);
    setInventory(invData || {});
  };

  const fetchOnLoad = useEffectEvent(() => fetchGuildData());
  const applyOnLoad = useEffectEvent((data: MonsterGuildPrefetch) => applyGuildData(data));
  useEffect(() => {
    let cancelled = false;
    fetchOnLoad().then(data => { if (!cancelled) applyOnLoad(data); });
    return () => { cancelled = true; };
  }, [userId, eggRefreshSignal]);

  // Back online: swap the device copy for the server's.
  const wasOfflineRef = useRef(offline);
  useEffect(() => {
    if (wasOfflineRef.current && !offline) loadData();
    wasOfflineRef.current = offline;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline]);

  // Offer battle training once per Arena visit (BattleTraining checks whether
  // it's already finished and closes itself if so).
  // Battle training fights with the team, so wait until a curio is on it.
  const hasTeam = userMonsters.some(um => um.slot !== null);
  useEffect(() => {
    if (loading || offline || trainingOfferedRef.current || !hasTeam) return;
    trainingOfferedRef.current = true;
    setBattleTraining({ replay: false });
  }, [loading, offline, hasTeam]);

  // Chain map is admin-authored content, not per-user — fetch once.
  useEffect(() => { fetchEggChainMap(userId).then(setEggChainMap); }, [userId]);

  // Sidebar badge: any owned curio (team or bench) that's graduated,
  // crossed its egg-ready level threshold, has a defined chain, and hasn't
  // already laid its one egg.
  useEffect(() => {
    if (!onEggBadgeChange) return;
    const claimedParentIds = new Set(userEggs.map(e => e.parent_user_monster_id));
    const ready = userMonsters.some(m => {
      const tier = m.graduation_tier as 1 | 2;
      if (!tier || tier < 1) return false;
      if (m.monster_level < eggReadyLevel(tier)) return false;
      if (!eggChainMap[m.monster_id]) return false;
      if (claimedParentIds.has(m.id)) return false;
      return true;
    });
    onEggBadgeChange(ready);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userMonsters, eggChainMap, userEggs]);

  // Mounted here (not inside TrainingMap) so a player's presence on the
  // training-map channel survives switching to the live-battle view —
  // otherwise their sprite would vanish for everyone else the instant a
  // challenge is accepted, instead of staying visible with a battle badge.
  const selfProfileForMap = USERS[userId];
  // The team as other kids see it floating around this kid (lib/companions.ts).
  const activeSlotForMap = battleState?.active_monster_slot || 1;
  const teamForMap = encodeTeam(userMonsters
    .filter(m => m.slot !== null && displayMonsters[m.monster_id]?.element)
    .sort((a, b) => Number(b.slot === activeSlotForMap) - Number(a.slot === activeSlotForMap) || (a.slot ?? 0) - (b.slot ?? 0))
    .map(m => ({ element: displayMonsters[m.monster_id].element, active: m.slot === activeSlotForMap, legendary: !!displayMonsters[m.monster_id].isLegendary })));
  const mapPresence = useMapPresence(
    userId,
    selfProfileForMap?.name || userId,
    selfProfileForMap?.gender || 'boy',
    battleState?.map_x ?? 0,
    battleState?.map_y ?? 0,
    true,
    selfProfileForMap?.grade,
    teamForMap,
  );
  const botOnlinePlayers = useBotPresence();
  // Merge bots into onlinePlayers so TrainingMap's Online tab, sprite renderer,
  // and 🟢 count all include them automatically — no other changes needed.
  // Offline the player walks the map alone: no classmates, bots included.
  const mergedMapPresence = {
    ...mapPresence,
    onlinePlayers: offline ? {} : { ...mapPresence.onlinePlayers, ...botOnlinePlayers },
  };

  // The invitee accepts/declines from LiveBattleInviteToast, rendered below
  // — both are only reachable while this component is mounted (Curio Arena
  // tab open), since the invite itself can only have arrived over the inbox
  // channel this component now owns.
  const handleAcceptLiveBattleInvite = async () => {
    const invite = liveBattleInbox.incomingInvite;
    if (!invite) return;
    const battle = await respondToInvite(invite.battleId, true);
    await liveBattleInbox.sendInviteResponse(invite.fromId, invite.battleId, true);
    liveBattleInbox.clearIncomingInvite();
    if (!battle) return;
    const isChallenger = battle.challenger_id === userId;
    const opponentId = isChallenger ? battle.opponent_id : battle.challenger_id;
    setLiveBattleId(battle.id);
    setLiveBattleOpponent({ id: opponentId, name: USERS[opponentId]?.name ?? opponentId });
    setLiveBattleSide(isChallenger ? 'challenger' : 'opponent');
    setLiveBattleTeams({
      mine: isChallenger ? battle.challenger_team : battle.opponent_team,
      opp: isChallenger ? battle.opponent_team : battle.challenger_team,
    });
    setLiveBattleMode(battleModeOf(battle.mode ?? invite.mode));
    setView('live_battle');
  };

  const handleDeclineLiveBattleInvite = async () => {
    const invite = liveBattleInbox.incomingInvite;
    if (!invite) return;
    await respondToInvite(invite.battleId, false);
    await liveBattleInbox.sendInviteResponse(invite.fromId, invite.battleId, false);
    liveBattleInbox.clearIncomingInvite();
  };

  // Invitee's side of LiveBattleInviteToast's 15s auto-expiry — a distinct
  // status/response from a real decline (see lib/liveBattle.ts's
  // expireInvite) so the challenger's UI can say "expired" instead of
  // "declined".
  const handleExpireLiveBattleInvite = async () => {
    const invite = liveBattleInbox.incomingInvite;
    if (!invite) return;
    await expireInvite(invite.battleId);
    await liveBattleInbox.sendInviteResponse(invite.fromId, invite.battleId, false, true);
    liveBattleInbox.clearIncomingInvite();
  };

  // Lets other players' training maps show a blinking "in battle" badge over
  // this player's sprite, and blocks challenges aimed at them while it's set.
  useEffect(() => {
    liveBattleInbox.setInBattleStatus(view === 'live_battle');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  // Random bot challenge — fires once per time the player opens the Arena tab,
  // after a 20–60 s idle delay. Skipped when already in a battle.
  useEffect(() => {
    if (view === 'live_battle') return;
    const delay = 20_000 + Math.random() * 40_000;
    const timer = setTimeout(() => {
      // Don't interrupt an active battle, a real incoming invite, or battle training.
      if (liveBattleInbox.incomingInvite || battleTrainingOpenRef.current || isOffline()) return;
      const bot = BOT_PROFILES[Math.floor(Math.random() * BOT_PROFILES.length)];
      setPendingBotChallenge(bot);
    }, delay);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  // Challenger's side: if the invitee declines (or the invite times out),
  // back out of the waiting screen.
  const onInviteResponse = useEffectEvent((resp: InviteResponse) => {
    if (resp.battleId !== liveBattleId) return;
    if (pendingChallengeIdRef.current === resp.battleId) pendingChallengeIdRef.current = null;
    if (!resp.accepted) {
      showNotification(
        resp.expired
          ? `Challenge to ${liveBattleOpponent?.name ?? 'them'} expired — they didn't respond in time.`
          : `${liveBattleOpponent?.name ?? 'They'} declined the challenge.`
      );
      setLiveBattleId(null);
      setLiveBattleOpponent(null);
      setLiveBattleTeams(null);
      setLiveBattleBotAccuracy(undefined);
      setView('trainers');
    }
  });
  const { subscribeInviteResponse } = liveBattleInbox;
  useEffect(
    () => subscribeInviteResponse(resp => onInviteResponse(resp)),
    [subscribeInviteResponse],
  );

  // Claiming happens from inside TeamPanel's curio detail modal — jump the
  // player straight to the Hatchery so the new egg is immediately visible,
  // rather than leaving them on My Team to go find it themselves.
  const handleEggClaimed = () => {
    loadEggs();
    setView('hatchery');
    showNotification('Claimed 1 egg 🥚');
  };

  // Every battle fights with the curios on My Team. A kid can own curios with
  // none on the team (all benched), and an empty team crashed the battle
  // screens, so send them to My Team instead of starting the fight.
  const needsTeam = () => {
    if (hasTeam) return false;
    showNotification('Put a curio on your team first!');
    setView('team');
    window.scrollTo({ top: 0 });
    return true;
  };

  const handleTrainerBattle = (trainer: NpcTrainer) => {
    if (needsTeam()) return;
    const offlineQuestions = battlingTrainersOffline(userId) ? offlineArenaQuestions(userId, answeredArenaIds) : [];
    if (offlineQuestions.length === 0 && needsConnection()) return;
    setOfflineBattle(offlineQuestions.length > 0 ? { questions: offlineQuestions } : null);
    offlineBattleAnswersRef.current = [];
    offlineBattleItemsRef.current = [];
    offlineBattleLogRef.current = [];
    setActiveBattle(trainer);
    setView('battle');
  };

  // Free, always-available practice opponent: one monster per monster the
  // player currently fields, each at the player's matching level and built
  // from an element the player's monster is strong against — so it's always
  // a fair, easy fight regardless of team composition.
  const buildTrainingDummy = (): NpcTrainer => {
    const monsters: TrainerMonster[] = userMonsters.filter(um => um.slot !== null).map(um => {
      const def = ALL_MONSTERS[um.monster_id];
      const counterElement = getCounterElement(def.element);
      const counterMonster = Object.values(MONSTERS).find(m => m.element === counterElement);
      return { monsterId: counterMonster?.id || um.monster_id, level: um.monster_level };
    });
    return {
      id: 'training_tester',
      name: 'Training Dummy',
      element: 'mixed',
      levelRequirement: 0,
      monsters,
      reward: { exp: 10, gold: 0 },
      emoji: '🎯',
      intro: 'No hard feelings — just here to help you practice.',
    };
  };

  const handleDummyBattle = () => {
    if (needsTeam()) return;
    if (needsConnection()) return;
    setOfflineBattle(null);
    setIsDummyBattle(true);
    setActiveBattle(buildTrainingDummy());
    setView('battle');
  };

  const handleHeal = () => {
    showNotification('🏠 Your team has been healed!');
  };

  // Shared by all three battle screens (NPC, PvP, live PvP) — was three
  // identical inline closures. `true` skips loadData's full reset since a
  // full reload would unmount the in-progress battle screen mid-fight.
  const handleUseItem = async (key: string) => {
    // In an offline trainer battle the item comes off the device's copy, and off the real
    // inventory when the battle syncs (lib/offlineTrainers.ts).
    if (activeBattle && offlineBattle) {
      if (!spendItemOffline(userId, key)) return false;
      offlineBattleItemsRef.current.push(key);
      setInventory(prev => ({ ...prev, [key]: Math.max(0, (prev[key] ?? 0) - 1) }));
      return true;
    }
    if (needsConnection()) return false;
    const ok = await spendInventoryItem(userId, key);
    if (ok) await loadData(true);
    return ok;
  };

  // "Skip for gold" (see BattleQuestionModal in components/battle/shared.tsx) —
  // spendGold already performs the atomic server-side debit, so this just
  // mirrors the result into Dashboard's cached currentGold via onGoldSynced
  // (same "sync, don't re-apply" pattern as MonsterShop's onSpendGold /
  // TeamPanel's Tutor-Curio gold sync) rather than a full loadData() reload.
  const handleSpendGoldForSkip = async (amount: number): Promise<boolean> => {
    if (needsConnection()) return false;
    const result = await spendGold(userId, amount);
    if (!result) return false;
    onGoldSynced(result);
    return true;
  };

  const gradeLevel = gradeToNumber(USERS[userId]?.grade);

  // A found curio is saved on user_battle_state.pending_wild_curio until it's
  // caught or out of tries, so map switches, tab switches and reloads don't
  // lose it (they used to, after the guaranteed-spawn counter had already
  // reset). It follows the player between maps: TrainingMap re-places it
  // next to them on whichever map they're on.
  const savePendingCurio = async (next: CurioState | null) => {
    const pending: PendingWildCurio | null = next ? {
      monster_id: next.monsterId,
      level: next.level,
      quality: next.quality,
      attempts_left: next.attemptsLeft,
      question_id: next.question?.id ?? null,
      region: next.region,
      spawned_at: next.spawnedAt,
      ...(next.tracked ? { tracked: true } : {}),
    } : null;
    setBattleState(prev => prev ? { ...prev, pending_wild_curio: pending } : prev);
    await supabase.from('user_battle_state').update({ pending_wild_curio: pending }).eq('user_id', userId);
  };

  const pickWildQuestion = async (): Promise<WildEncounterQuestion | null> => {
    const pool = await fetchWildPool(userId, gradeLevel);
    return pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : null;
  };

  // Brings back a saved curio after a reload or a return to this tab. Its
  // question is reloaded by id when it's still unanswered; otherwise (none
  // saved, e.g. after a lost battle, or no longer active) a fresh one is drawn.
  const restoredSpawnRef = useRef<string | null>(null);
  const pendingCurio = battleState?.pending_wild_curio ?? null;
  useEffect(() => {
    // Offline the curio waits on its saved row; it comes back once the connection does.
    if (!pendingCurio || curio || wildEncounter || isWildEncounterBattle || offline) return;
    if (restoredSpawnRef.current === pendingCurio.spawned_at) return;
    restoredSpawnRef.current = pendingCurio.spawned_at;
    (async () => {
      if (!curioSpecies(pendingCurio.monster_id)) { await savePendingCurio(null); return; }
      // Its last try went on a battle that never finished (reload or leaving
      // mid-fight), which counts as the loss: it's gone, not a free retry.
      // A tracked curio never runs off; it gets fresh tries instead.
      if (pendingCurio.attempts_left <= 0 && !pendingCurio.tracked) {
        showNotification(`The wild ${curioSpecies(pendingCurio.monster_id).name} ran off...`);
        logWildEncounterEvent(userId, 'fled', { region: activeRegion, monsterId: pendingCurio.monster_id, quality: pendingCurio.quality, level: pendingCurio.level, attemptsLeft: 0 });
        await savePendingCurio(null);
        return;
      }
      let question: WildEncounterQuestion | null = null;
      if (pendingCurio.question_id) {
        const { data } = await supabase.from('sq_wild_encounter').select('*').eq('id', pendingCurio.question_id).eq('is_active', true).maybeSingle();
        question = data ?? null;
      }
      if (!question) question = await pickWildQuestion();
      if (!question) return; // no wild questions for this grade right now; keep it saved for later
      const restored: CurioState = {
        id: ++curioIdRef.current,
        monsterId: pendingCurio.monster_id,
        level: pendingCurio.level,
        question,
        attemptsLeft: pendingCurio.attempts_left > 0 ? pendingCurio.attempts_left : WILD_ENCOUNTER_TRIES,
        quality: pendingCurio.quality,
        region: pendingCurio.region,
        spawnedAt: pendingCurio.spawned_at,
        tracked: !!pendingCurio.tracked,
      };
      setCurio(restored);
      if (question.id !== pendingCurio.question_id || restored.attemptsLeft !== pendingCurio.attempts_left) savePendingCurio(restored);
      logWildEncounterEvent(userId, 'restored', { region: activeRegion, monsterId: restored.monsterId, quality: restored.quality, level: restored.level, attemptsLeft: restored.attemptsLeft });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingCurio?.spawned_at, curio, wildEncounter, isWildEncounterBattle, offline]);

  const handleWildEncounterRoll = async (pity = false) => {
    // Don't stack encounters (a saved curio still being restored counts too).
    if (curio || wildEncounter || battleState?.pending_wild_curio || view === 'battle' || battleTrainingOpenRef.current) return;
    const pool = await fetchWildPool(userId, gradeLevel);
    if (pool.length === 0) return; // admin hasn't added any wild-encounter questions yet
    // More legendary species already caught nudges the odds of finding
    // another legendary a bit further (see pickRandomWildMonsterId).
    const ownedSpeciesIds = new Set([
      ...userMonsters.map(m => m.monster_id),
      ...caughtMonsters.map(c => c.monster_id),
    ]);
    const ownedLegendaryCount = [...ownedSpeciesIds].filter(id => ALL_MONSTERS[id]?.isLegendary).length;
    // Elemental World Map regions restrict wild encounters to their own
    // element; 'ledgers_heart' (or no active region) stays fully unfiltered.
    const activeRegionDef = activeRegion ? REGIONS[activeRegion] : null;
    const allowedElements = activeRegionDef && activeRegionDef.element !== 'all' ? [activeRegionDef.element] : undefined;
    const monsterId = pickRandomWildMonsterId(ownedLegendaryCount, allowedElements);
    const activeMonster = userMonsters.find(m => m.slot === (battleState?.active_monster_slot || 1));
    const level = Math.max(1, (activeMonster?.monster_level || 1) + Math.floor(Math.random() * 3) - 1);
    const question = pool[Math.floor(Math.random() * pool.length)];
    // Rolled once, at spawn — a real rarity signal shown via the map
    // marker's ground-glow color before the player ever engages it (see
    // rollFreshQualityTier's header comment), not just decoration.
    const quality = rollFreshQualityTier();
    // Doesn't open WildEncounterModal directly anymore — spawns a curio on
    // the map instead (species art shown immediately via MonsterImage,
    // since it's already known here). handleEnterCurio is what actually
    // opens the modal, once the player walks onto the curio's tile.
    const spawned: CurioState = {
      id: ++curioIdRef.current, monsterId, level, question, attemptsLeft: WILD_ENCOUNTER_TRIES, quality,
      region: activeRegion ?? null, spawnedAt: new Date().toISOString(),
    };
    restoredSpawnRef.current = spawned.spawnedAt;
    setCurio(spawned);
    savePendingCurio(spawned);
    logWildEncounterEvent(userId, 'spawned', { region: activeRegion, monsterId, quality, level, attemptsLeft: WILD_ENCOUNTER_TRIES, pity });

    // The species is revealed to the player the moment the curio appears on
    // the map — regardless of catch outcome, so mark it seen here for the
    // Compendium (only if not already recorded).
    // Functional update: this closure's battleState predates the scroll answer
    // that spawned the curio, so spreading it would put back the old
    // questions_since_wild_encounter (forcing an early pity spawn on the next
    // answer) and drop the pending_wild_curio just saved above.
    if (battleState && !battleState.seen_monsters.includes(monsterId)) {
      const newSeen = [...battleState.seen_monsters, monsterId];
      setBattleState(prev => prev ? { ...prev, seen_monsters: newSeen } : prev);
      await supabase.from('user_battle_state').update({ seen_monsters: newSeen }).eq('user_id', userId);
    }
  };

  // Compendium's "Buy Tracking Scroll" (the Shop sells them too).
  const handleBuyTrackingScroll = async (monsterId: string) => {
    if (needsConnection()) return;
    const key = trackingScrollKey(monsterId);
    const stats = await spendGoldAndGrantItem(userId, key, 1);
    if (!stats) { showNotification('Not enough gold yet!'); return; }
    onGoldSynced(stats);
    setInventory(prev => ({ ...prev, [key]: (prev[key] ?? 0) + 1 }));
    const name = ALL_MONSTERS[monsterId]?.name ?? 'curio';
    logAction(userId, new Date().toISOString().split('T')[0], 'purchase', `Bought Tracking Scroll: ${name}`, 0, -TRACKING_SCROLL_COST);
    playShopPurchase();
    showNotification(`📜 Tracking Scroll for ${name} is in your bag! Put it in a map slot.`);
  };

  const patchBattleState = useCallback((patch: Partial<BattleState>) => {
    setBattleState(prev => (prev ? { ...prev, ...patch } : prev));
  }, []);

  // A full Tracking Scroll summoned its curio. The server already saved it as
  // the pending wild curio and used up the scroll; this puts it on the map
  // next to the player with a question ready, like a fresh wild spawn.
  const handleTrackedCurioSummoned = async (pending: PendingWildCurio) => {
    const key = trackingScrollKey(pending.monster_id);
    setInventory(prev => ({ ...prev, [key]: Math.max(0, (prev[key] ?? 0) - 1) }));
    restoredSpawnRef.current = pending.spawned_at;
    const question = await pickWildQuestion();
    const summoned: CurioState = {
      id: ++curioIdRef.current,
      monsterId: pending.monster_id,
      level: pending.level,
      question,
      attemptsLeft: pending.attempts_left,
      quality: pending.quality,
      region: pending.region,
      spawnedAt: pending.spawned_at,
      tracked: true,
    };
    setCurio(summoned);
    if (question) savePendingCurio(summoned);
    setBattleState(prev => prev && !prev.seen_monsters.includes(pending.monster_id)
      ? { ...prev, seen_monsters: [...prev.seen_monsters, pending.monster_id] }
      : prev);
  };

  // Fires when the player walks onto the curio's map tile (see
  // TrainingMap.tsx's handleTileEnter) — promotes the "known but not yet
  // engaged" curio into an actual open WildEncounterModal.
  const handleEnterCurio = async () => {
    if (!curio || wildEncounter) return;
    if (needsTeam()) return;
    if (needsConnection()) return;
    // Same rule as the restore above, for a curio still in memory: no tries
    // left (its last battle was abandoned) means it has run off.
    if (curio.attemptsLeft <= 0) { curioFled(curio.monsterId); return; }
    let question = curio.question;
    if (!question) {
      question = await pickWildQuestion();
      if (!question) { showNotification('No wild curio questions right now. Try again later!'); return; }
      const next = { ...curio, question };
      setCurio(next);
      savePendingCurio(next);
    }
    setWildEncounter({ monsterId: curio.monsterId, level: curio.level, question, attemptsLeft: curio.attemptsLeft, quality: curio.quality });
  };

  const handleWildEncounterCorrect = () => {
    if (!wildEncounter || !curio) return;
    markQuestionsCompleted(userId, 'wild_encounter', [wildEncounter.question.id]);
    const monster = curioSpecies(wildEncounter.monsterId);
    const quality = wildEncounter.quality;
    // Starting the battle uses a try up front, so reloading mid-battle can't
    // dodge a loss; winning catches it, so the try only matters on a loss.
    // The question is spent, so none is saved: a retry draws a fresh one.
    const attemptsLeft = wildEncounter.attemptsLeft - 1;
    const reserved: CurioState = { ...curio, attemptsLeft, question: null };
    setCurio(reserved);
    savePendingCurio(reserved);
    logWildEncounterEvent(userId, 'question_answered', { region: activeRegion, monsterId: monster.id, quality, level: wildEncounter.level, attemptsLeft: wildEncounter.attemptsLeft, correct: true });
    logWildEncounterEvent(userId, 'battle_started', { region: activeRegion, monsterId: monster.id, quality, level: wildEncounter.level, attemptsLeft });
    const trainer: NpcTrainer = {
      id: `wild-${wildEncounter.monsterId}-${Date.now()}`,
      name: monster.name,
      element: monster.element,
      levelRequirement: 0,
      // A wild curio fights with the quality it spawned with (more HP and
      // Attack for rarer tiers), and beating a tougher one is worth more EXP.
      monsters: [{ monsterId: wildEncounter.monsterId, level: wildEncounter.level, quality }],
      reward: { exp: Math.round(BATTLE_CONSTANTS.MONSTER_EXP_PER_BATTLE_WIN * QUALITY_STAT_MULTIPLIER[quality]), gold: 0 },
      emoji: monster.emoji,
      intro: `A wild ${monster.name} blocks your path!`,
    };
    setActiveWildQuality(quality);
    setWildEncounter(null);
    setIsWildEncounterBattle(true);
    setOfflineBattle(null);
    setActiveBattle(trainer);
    setView('battle');
  };

  // Gives the player a forced pause after a wrong answer so they actually read
  // the correct choice before rushing off, instead of instantly resuming.
  const lockWalkingFor10Seconds = () => {
    if (walkLockTimeoutRef.current) clearTimeout(walkLockTimeoutRef.current);
    setWalkLocked(true);
    walkLockTimeoutRef.current = setTimeout(() => {
      setWalkLocked(false);
      walkLockTimeoutRef.current = null;
    }, 10000);
  };

  useEffect(() => () => {
    if (walkLockTimeoutRef.current) clearTimeout(walkLockTimeoutRef.current);
  }, []);

  const handleWildEncounterWrong = async () => {
    if (!wildEncounter || !curio) return;
    lockWalkingFor10Seconds();
    markQuestionsCompleted(userId, 'wild_encounter', [wildEncounter.question.id]);
    const attemptsLeft = wildEncounter.attemptsLeft - 1;
    logWildEncounterEvent(userId, 'question_answered', { region: activeRegion, monsterId: wildEncounter.monsterId, quality: wildEncounter.quality, level: wildEncounter.level, attemptsLeft: wildEncounter.attemptsLeft, correct: false });
    if (attemptsLeft <= 0) {
      curioFled(wildEncounter.monsterId);
      return;
    }
    const question = await pickWildQuestion();
    const next: CurioState = { ...curio, attemptsLeft, question };
    setCurio(next);
    savePendingCurio(next);
    if (!question) {
      // No questions left for this grade right now: close the modal, the
      // curio stays saved with its remaining tries.
      setWildEncounter(null);
      return;
    }
    setWildEncounter(prev => prev ? { ...prev, question, attemptsLeft } : prev);
  };

  // Out of tries: the curio leaves for good. A tracked curio (it cost a
  // Tracking Scroll) stays instead, with fresh tries.
  const curioFled = (monsterId: string) => {
    const name = curioSpecies(monsterId)?.name ?? 'curio';
    if (curio?.tracked) {
      const refilled: CurioState = { ...curio, attemptsLeft: WILD_ENCOUNTER_TRIES, question: null };
      showNotification(`${name} is tired but didn't run away. Walk up to it to try again!`);
      setWildEncounter(null);
      setCurio(refilled);
      savePendingCurio(refilled);
      return;
    }
    showNotification(`The wild ${name} ran off...`);
    logWildEncounterEvent(userId, 'fled', { region: activeRegion, monsterId, quality: curio?.quality, level: curio?.level, attemptsLeft: 0 });
    setWildEncounter(null);
    setCurio(null);
    savePendingCurio(null);
  };

  const handlePromoteCaughtMonster = async (caught: CaughtMonster, slot: number) => {
    if (needsConnection()) return;
    if (!(await promoteCaughtToTeam(userId, caught, slot))) return;
    showNotification(`${displayMonsters[caught.monster_id]?.name} joined your team!`);
    loadData();
  };

  const handleDuplicateKeep = async () => {
    if (!pendingDuplicate) return;
    const { monsterId, level, name, quality } = pendingDuplicate;
    const today = new Date().toISOString().split('T')[0];
    // Same exp-seeding as a fresh wild catch (see handleBattleEnd above) —
    // monster_exp must stay consistent with monster_level under
    // getMonsterLevel's exp/100+1 formula. The spare keeps the quality the
    // player actually beat.
    await supabase.from('user_caught_monsters').insert({
      user_id: userId, monster_id: monsterId, monster_level: level,
      monster_exp: (level - 1) * BATTLE_CONSTANTS.MONSTER_EXP_PER_LEVEL,
      quality,
    });
    logWildEncounterEvent(userId, 'duplicate_kept', { region: activeRegion, monsterId, quality, level });
    showNotification(`📥 ${name} added to your Catch Inbox as a spare!`);
    logAction(userId, today, 'battle', `📥 Kept duplicate ${name} in the Catch Inbox`, 0, 0);
    setPendingDuplicate(null);
    loadData();
  };

  const handleDuplicateConvert = () => {
    if (!pendingDuplicate) return;
    const { name, monsterId, quality, level } = pendingDuplicate;
    const today = new Date().toISOString().split('T')[0];
    logWildEncounterEvent(userId, 'duplicate_gold', { region: activeRegion, monsterId, quality, level });
    onGoldAwarded(DUPLICATE_CATCH_GOLD);
    showNotification(`✨ Converted duplicate ${name} to ${DUPLICATE_CATCH_GOLD} gold!`);
    logAction(userId, today, 'battle', `✨ ${name} was a duplicate — converted to ${DUPLICATE_CATCH_GOLD} gold`, 0, DUPLICATE_CATCH_GOLD);
    setPendingDuplicate(null);
  };

  // "Trade" on a map sprite's Trainer Card popup — jump to the Trade tab
  // with that player pre-selected, same idea as handleChallengePlayer below
  // jumping straight into a battle. Bots never reach here: PlayerStatsPopup
  // hides the Trade button for BOT_IDS targets since they have no real
  // tradeable inventory (see lib/trades.ts).
  const handleTradePlayer = (opponentId: UserId, opponentName: string) => {
    setTradeTarget({ id: opponentId, display_name: opponentName, grade: '' });
    setView('trade');
  };

  // Challenge button (map trainer card, Trainers list): quick checks, then
  // the kid picks Smart or Pure (BattleModePicker) and startChallenge runs.
  const handleChallengePlayer = (opponentId: UserId, opponentName: string) => {
    if (isGatedUnlinked) {
      setShowPvpParentGate(true);
      return;
    }
    if (needsTeam()) return;
    if (needsConnection()) return;
    setChallengePick({ id: opponentId, name: opponentName });
  };

  const startChallenge = async (opponentId: UserId, opponentName: string, mode: BattleMode) => {
    // Battling anyone — real students AND bot classmates — requires a linked
    // parent. For real PvP, trg_pvp_requires_linked_parent on live_battles is
    // the actual enforcement (createInvite below hits the DB directly); bot
    // battles are purely client-side, so this check is their only gate.
    if (isGatedUnlinked) {
      setShowPvpParentGate(true);
      return;
    }
    if (needsTeam()) return;
    // Battles with classmates (bots included) are graded and saved by the server.
    if (needsConnection()) return;
    // Bot players are not in Supabase — bypass the real invite flow and launch
    // a local bot battle directly, the same way the challenge toast does.
    if (BOT_IDS.has(opponentId)) {
      const bot = BOT_PROFILES.find(b => b.id === opponentId);
      if (!bot) return;
      const myTeam = buildPlayerTeam();
      const oppTeam = buildBotTeam(bot);
      setLiveBattleId(newBotBattleId(bot.id));
      setLiveBattleOpponent({ id: bot.id as UserId, name: bot.fullName });
      setLiveBattleSide('challenger');
      setLiveBattleTeams({ mine: myTeam, opp: oppTeam });
      setLiveBattleBotAccuracy(bot.accuracy);
      setLiveBattleMode(mode);
      setView('live_battle');
      return;
    }
    if (!liveBattleInbox.onlinePlayerIds.has(opponentId)) {
      showNotification(`${opponentName} isn't online right now.`);
      return;
    }
    if (liveBattleInbox.playersInBattle.has(opponentId)) {
      showNotification(`${opponentName} is in a battle — try again once they're done.`);
      return;
    }

    const { data: opponentMonsters } = await supabase
      .from('user_monsters')
      .select('*')
      .eq('user_id', opponentId)
      .not('slot', 'is', null)
      .order('slot');

    if (!opponentMonsters || opponentMonsters.length === 0) {
      showNotification(`${opponentName} has no curios yet!`);
      return;
    }

    // Resolve the opponent's own guild-companion tier and graduation (name/
    // emoji/description/stats) so a fully-evolved/graduated curio fights as
    // strong as it looks, same as displayMonsters does for the local player
    // above (graduation and guildEvolution are mutually exclusive per
    // species, so applying both here is never a double-boost).
    const opponentSubclassProfile = await fetchSubclassProfile(opponentId);
    const opponentTeam: ActiveBattleMonster[] = opponentMonsters.map((um) => {
      const baseDef = ALL_MONSTERS[um.monster_id];
      const guildDef = baseDef.guildEvolution
        ? getGuildMonsterDisplay(baseDef, guildLevelForKey(opponentSubclassProfile, baseDef.guildEvolution.guildKey))
        : baseDef;
      const def = baseDef.graduation ? getGraduatedMonsterDisplay(guildDef, um.graduation_tier ?? 0) : guildDef;
      const hp = getScaledStats(def, um.monster_level, um.quality ?? 'normal').hp;
      return {
        def,
        level: um.monster_level,
        currentHp: hp,
        maxHp: hp,
        status: null,
        statusTurns: 0,
        restUsed: 0,
        userMonster: um,
      };
    });

    const myTeam = buildPlayerTeam();
    const battle = await createInvite(userId, opponentId, myTeam, opponentTeam, mode);
    if (!battle) {
      showNotification('Could not start a live battle right now — try again.');
      return;
    }

    await liveBattleInbox.sendInvite(opponentId, battle.id, mode);
    setLiveBattleId(battle.id);
    setLiveBattleOpponent({ id: opponentId, name: opponentName });
    setLiveBattleSide('challenger');
    setLiveBattleTeams({ mine: myTeam, opp: opponentTeam });
    setLiveBattleMode(mode);
    setView('live_battle');
    showNotification(`${BATTLE_MODES[mode].name} challenge sent to ${opponentName}. Waiting for them to accept...`);

    // Mirrors LiveBattleInviteToast's 15s countdown on the invitee's side.
    // Normally their response (accept/decline/expire) arrives via
    // inviteResponse well before this fires and clears the ref, making this
    // a no-op — it only actually acts when the invitee's own client never
    // got the chance to run that countdown itself (offline, or not on the
    // Arena tab), so the challenger would otherwise be stuck on the waiting
    // screen forever.
    pendingChallengeIdRef.current = battle.id;
    setTimeout(async () => {
      if (pendingChallengeIdRef.current !== battle.id) return;
      pendingChallengeIdRef.current = null;
      await expireInvite(battle.id);
      showNotification(`Challenge to ${opponentName} expired — they didn't respond in time.`);
      setLiveBattleId(null);
      setLiveBattleOpponent(null);
      setLiveBattleTeams(null);
      setLiveBattleBotAccuracy(undefined);
      setView('trainers');
    }, 15000);
  };

  const handleMonsterExpGained = async (monsterId: string, exp: number) => {
    setUserMonsters(prev => prev.map(m => {
      if (m.id !== monsterId) return m;
      const newExp = m.monster_exp + exp;
      const newLevel = getMonsterLevel(newExp);
      const leveledUp = newLevel > m.monster_level;
      if (leveledUp) playCurioLevelUp();
      const ownedDef = getOwnedMonsterDisplay(displayMonsters[m.monster_id], m.graduation_tier);
      showNotification(`+${exp} EXP for ${ownedDef?.name}!${leveledUp ? ` 🎉 Level Up! Now Lv.${newLevel}!` : ''}`);
      return { ...m, monster_exp: newExp, monster_level: newLevel };
    }));
  };

  // Grants battle EXP to the active curio (local state + its row).
  const awardActiveMonsterExp = async (expEarned: number) => {
    if (expEarned <= 0) return;
    const activeMonster = userMonsters.find(m => m.slot === (battleState?.active_monster_slot || 1));
    if (!activeMonster) return;
    await handleMonsterExpGained(activeMonster.id, expEarned);
    const newExp = activeMonster.monster_exp + expEarned;
    await supabase.from('user_monsters').update({ monster_exp: newExp, monster_level: getMonsterLevel(newExp) }).eq('id', activeMonster.id);
  };

  // Counts a battle on the active curio's trading card (lib/curioStory.ts).
  const recordActiveCurioBattle = (won: boolean) => {
    const activeMonster = userMonsters.find(m => m.slot === (battleState?.active_monster_slot || 1));
    recordCurioStory(userId, activeMonster?.id, { battleWon: won });
  };

  // Shared by the Trainers-list Dummy fight and battle training's Dummy fight.
  const recordDummyResult = async (won: boolean, expEarned: number) => {
    const today = new Date().toISOString().split('T')[0];
    recordActiveCurioBattle(won);
    if (won) {
      await awardActiveMonsterExp(expEarned);
      showNotification('🥊 You bullied the Training Dummy!');
      await supabase.from('monster_battle_log').insert({ user_id: userId, opponent: 'training_tester', result: 'win', monster_exp_earned: expEarned });
      logAction(userId, today, 'battle', `🥊 Beat the Training Dummy — +${expEarned} Curio EXP`, expEarned, 0);
      onBattleWon('dummy');
    } else {
      showNotification('💀 Even the dummy got you this time...');
      await supabase.from('monster_battle_log').insert({ user_id: userId, opponent: 'training_tester', result: 'loss', monster_exp_earned: 0 });
      logAction(userId, today, 'battle', '💀 Lost to the Training Dummy', 0, 0);
    }
  };

  // Battle training's Tatay fight: logged like a Tatay trainer battle, so it
  // counts toward the Tatay achievements, but never marks him defeated.
  const recordTrainingTatayResult = (won: boolean) => {
    const today = new Date().toISOString().split('T')[0];
    recordActiveCurioBattle(won);
    // .then() is what sends it: an un-awaited Supabase query never runs.
    supabase.from('monster_battle_log').insert({ user_id: userId, opponent: 'tatay', result: won ? 'win' : 'loss', monster_exp_earned: 0 })
      .then(({ error }) => { if (error) console.error('monster_battle_log insert error:', error); });
    logAction(userId, today, 'battle', won ? '🏆 Beat Tatay in battle training' : '💀 Lost to Tatay in battle training', 0, 0);
    onTatayBattleResult?.(won);
  };

  // One result per battle: a double tap on the results screen's Continue used
  // to run this twice (two catches and double EXP for one wild win, seen live
  // 2026-10-08). Re-armed whenever a new battle starts.
  const battleEndHandledRef = useRef(false);
  useEffect(() => {
    if (activeBattle) battleEndHandledRef.current = false;
  }, [activeBattle]);

  const handleBattleEnd = async (won: boolean, expEarned: number) => {
    if (battleEndHandledRef.current) return;
    battleEndHandledRef.current = true;
    const today = new Date().toISOString().split('T')[0];

    // Dummy fights count inside recordDummyResult; offline trainer battles aren't
    // counted (the server re-grades them on sync and decides the result).
    if (!(isDummyBattle && activeBattle) && !offlineBattle) recordActiveCurioBattle(won);

    if (isWildEncounterBattle && activeBattle) {
      const wildMonsterId = activeBattle.monsters[0].monsterId;
      const wildLevel = activeBattle.monsters[0].level;
      const wildQuality = activeWildQuality;
      const logFields = { region: activeRegion, monsterId: wildMonsterId, quality: wildQuality, level: wildLevel, attemptsLeft: curio?.attemptsLeft };
      if (won) {
        logWildEncounterEvent(userId, 'battle_won', logFields);
        // The results screen promised this EXP; wild wins used to skip it.
        await awardActiveMonsterExp(expEarned);
        const wasNew = !userMonsters.some(m => m.monster_id === wildMonsterId)
          && !caughtMonsters.some(m => m.monster_id === wildMonsterId);
        if (wasNew) {
          // monster_exp must stay consistent with monster_level under
          // getMonsterLevel's exp/100+1 formula — every later EXP gain
          // recomputes level purely from monster_exp, so seeding exp at 0
          // for a non-1 wildLevel would make the monster's level collapse
          // back to 1 the instant it earned any EXP after being promoted.
          await supabase.from('user_caught_monsters').insert({
            user_id: userId, monster_id: wildMonsterId, monster_level: wildLevel, monster_exp: (wildLevel - 1) * BATTLE_CONSTANTS.MONSTER_EXP_PER_LEVEL,
            quality: wildQuality,
          });
          logWildEncounterEvent(userId, 'caught', logFields);
          if (ALL_MONSTERS[wildMonsterId]?.isLegendary) onLegendaryCaught?.();
        }
        await supabase.from('user_battle_state').update({ last_wild_encounter_win: today }).eq('user_id', userId);
        setBattleState(prev => prev ? { ...prev, last_wild_encounter_win: today } : prev);
        setCurio(null);
        await savePendingCurio(null);
        if (wasNew) {
          setRevealMonster({ def: ALL_MONSTERS[wildMonsterId], level: wildLevel, quality: wildQuality });
          logAction(userId, today, 'battle', `🐉 Captured wild ${activeBattle.name}!`, 0, 0);
        } else {
          // Already own this species (active or in the catch inbox) — let
          // the player choose to keep it as a spare (see DuplicateCatchModal)
          // instead of always auto-converting to gold.
          setPendingDuplicate({ monsterId: wildMonsterId, level: wildLevel, name: activeBattle.name, quality: wildQuality });
        }
      } else {
        logWildEncounterEvent(userId, 'battle_lost', logFields);
        logAction(userId, today, 'battle', `💨 Failed to capture wild ${activeBattle.name}`, 0, 0);
        if (!curio || curio.attemptsLeft <= 0) {
          curioFled(wildMonsterId);
        } else {
          // The battle already used its try; the curio waits nearby with
          // the rest, and the next walk-up asks a fresh question.
          const question = await pickWildQuestion();
          const next: CurioState = { ...curio, question };
          setCurio(next);
          await savePendingCurio(next);
          showNotification(`${activeBattle.name} is still nearby. ${curio.attemptsLeft} ${curio.attemptsLeft === 1 ? 'try' : 'tries'} left!`);
        }
      }
      setIsWildEncounterBattle(false);
      setActiveBattle(null);
      setView('map');
      loadData();
      return;
    }

    if (isDummyBattle && activeBattle) {
      await recordDummyResult(won, expEarned);
      setIsDummyBattle(false);
      setActiveBattle(null);
      setView('map');
      loadData();
      return;
    }

    // Offline (lib/offlineTrainers.ts): the battle is saved on the device and synced on reconnect,
    // where the server re-grades it and decides the win and the EXP.
    if (activeBattle && offlineBattle) {
      setOfflineBattle(null);
      const activeMonster = userMonsters.find(m => m.slot === (battleState?.active_monster_slot || 1));
      queueTrainerBattle(userId, activeBattle.id, activeMonster?.id ?? null, offlineBattleAnswersRef.current,
        offlineBattleItemsRef.current, offlineBattleLogRef.current, won, won ? expEarned : 0);
      offlineBattleAnswersRef.current = [];
      offlineBattleItemsRef.current = [];
      offlineBattleLogRef.current = [];
      if (won) {
        const defeated = battleState?.defeated_trainers || [];
        if (!defeated.includes(activeBattle.id)) {
          setBattleState(prev => prev ? { ...prev, defeated_trainers: [...defeated, activeBattle.id] } : prev);
        }
        if (activeMonster && expEarned > 0) await handleMonsterExpGained(activeMonster.id, expEarned);
        showNotification(`🏆 You defeated ${activeBattle.name}! Saved here for now.`);
      } else {
        showNotification('💀 You lost the battle...');
      }
      setActiveBattle(null);
      setView('map');
      return;
    }

    if (won && activeBattle) {
      // Each trainer is listed once: a rematch win used to append it again,
      // which inflated the leaderboard's trainers-defeated count. Same rule as
      // the offline path above and sync_offline_trainer_battle.
      const defeated = battleState?.defeated_trainers || [];
      if (!defeated.includes(activeBattle.id)) {
        const newDefeated = [...defeated, activeBattle.id];
        await supabase.from('user_battle_state').update({ defeated_trainers: newDefeated }).eq('user_id', userId);
        setBattleState(prev => prev ? { ...prev, defeated_trainers: newDefeated } : prev);
      }

      await awardActiveMonsterExp(expEarned);
      await supabase.from('monster_battle_log').insert({ user_id: userId, opponent: activeBattle.id, result: 'win', monster_exp_earned: expEarned });
      // The trainer's gold, the first time they're beaten (the server pays it once, ever).
      const prize = await claimTrainerFirstWin(userId, activeBattle.id);
      if (prize.progress) onGoldSynced(prize.progress);
      showNotification(prize.gold > 0 ? `🏆 You defeated ${activeBattle.name}! +${prize.gold} Gold!` : `🏆 You defeated ${activeBattle.name}!`);
      logAction(userId, today, 'battle', `🏆 Defeated Trainer ${activeBattle.name} — +${expEarned} Curio EXP${prize.gold > 0 ? `, +${prize.gold} Gold` : ''}`, expEarned, prize.gold);
      onBattleWon('trainer');
      if (activeBattle.id === 'tatay') onTatayBattleResult?.(true);
    } else {
      showNotification('💀 You lost the battle...');
      await supabase.from('monster_battle_log').insert({ user_id: userId, opponent: activeBattle?.id || 'unknown', result: 'loss', monster_exp_earned: 0 });
      logAction(userId, today, 'battle', `💀 Lost battle against Trainer ${activeBattle?.name ?? 'Unknown'}`, 0, 0);
      if (activeBattle?.id === 'tatay') onTatayBattleResult?.(false);
    }
    setActiveBattle(null);
    setView('map');
    loadData();
  };

  const handlePvpBattleEnd = async (won: boolean, _expEarned: number) => {
    const today = new Date().toISOString().split('T')[0];
    recordActiveCurioBattle(won);
    const opponent = pvpOpponent!;
    if (won) {
      const alreadyWonToday = battleState?.last_pvp_win === today;
      const goldReward = alreadyWonToday ? 0 : 50;
      if (!alreadyWonToday) {
        await supabase.from('user_battle_state').update({ last_pvp_win: today }).eq('user_id', userId);
        setBattleState(prev => prev ? { ...prev, last_pvp_win: today } : prev);
      }
      await supabase.from('monster_battle_log').insert({ user_id: userId, opponent: opponent.id, result: 'win', monster_exp_earned: 0 });
      if (goldReward > 0) {
        // This used to only write a player_log entry claiming "+50 Gold" —
        // player_log is an append-only activity feed, not a mutable balance,
        // so the reward was never actually credited despite the toast/log
        // saying it was. onGoldAwarded is the real additive credit.
        onGoldAwarded(goldReward);
        showNotification(`🏆 Defeated ${opponent.name}! +50 Gold!`);
        logAction(userId, today, 'battle', `⚔️ Challenge vs ${opponent.name} — Victory! +50 Gold`, 0, 50);
      } else {
        showNotification(`🏆 Defeated ${opponent.name}! (First win gold already claimed today)`);
        logAction(userId, today, 'battle', `⚔️ Challenge vs ${opponent.name} — Victory!`, 0, 0);
      }
      onBattleWon('sibling');
    } else {
      showNotification(`💀 ${opponent.name}'s team was too strong!`);
      await supabase.from('monster_battle_log').insert({ user_id: userId, opponent: opponent.id, result: 'loss', monster_exp_earned: 0 });
      logAction(userId, today, 'battle', `💀 Challenge vs ${opponent.name} — Defeated`, 0, 0);
    }
    setPvpOpponent(null);
    setPvpOpponentTeam(null);
    setView('trainers');
    loadData();
  };

  const buildPlayerTeam = (): ActiveBattleMonster[] => {
    return userMonsters.filter(um => um.slot !== null).map(um => {
      const def = getOwnedMonsterDisplay(displayMonsters[um.monster_id], um.graduation_tier) as MonsterDef;
      const hp = getScaledStats(def, um.monster_level, um.quality).hp;
      return { def, level: um.monster_level, currentHp: hp, maxHp: hp, status: null, statusTurns: 0, restUsed: 0, userMonster: um } as ActiveBattleMonster;
    });
  };

  // Offline with nothing saved to show (offline play off, or never opened here while
  // connected): without this the empty list below would offer a starter pick.
  if (offline && !(readingOffline(userId) && hasOfflineCopy(userId, 'curioCollection'))) {
    return (
      <div className="py-10 max-w-xl mx-auto px-4">
        <OfflineUnavailable
          feature="The Curio Arena"
          reason={readingOffline(userId)
            ? "Your curios aren't saved here yet. Open the Curio Arena once with internet, and next time it will work without internet too."
            : undefined}
        />
      </div>
    );
  }

  if (loading) {
    return <div className="text-center py-20 text-gray-500 animate-pulse">Loading Curio Guild...</div>;
  }

  if (userMonsters.length === 0) {
    return (
      <div className="py-10">
        <StarterSelection userId={userId} onComplete={loadData} />
      </div>
    );
  }

  const ONLINE_ONLY_VIEWS: Partial<Record<GuildView, string>> = {
    trade: 'Trading', leaderboard: 'The leaderboard',
    // Trainers can be battled offline where offline play is on (lib/offlineTrainers.ts).
    ...(battlingTrainersOffline(userId) ? {} : { trainers: 'Battling trainers' }),
  };
  const offlineBlockedFeature = offline ? ONLINE_ONLY_VIEWS[view] : undefined;

  return (
    <div>
      {offlineBlockedFeature && (
        <div className="py-6 max-w-xl mx-auto px-4">
          <OfflineUnavailable
            feature={offlineBlockedFeature}
            reason={battlingTrainersOffline(userId)
              ? 'Your team, the Hatchery, the Compendium, the Training Map and trainer battles still work without internet.'
              : 'Your team, the Hatchery, the Compendium and the Training Map still work without internet.'}
            action={{ label: 'Open My Team', onClick: () => { playPageFlip(); setView('team'); } }}
          />
        </div>
      )}

      {/* PvP parent-link gate — z-[95] so it sits above the fullscreen map (z-[78]). */}
      {showPvpParentGate && (
        <div
          className="fixed inset-0 z-[95] bg-black/60 flex items-center justify-center p-4 overflow-y-auto"
          onClick={(e) => { if (e.target === e.currentTarget) setShowPvpParentGate(false); }}
        >
          <LinkParentGate feature="battles with other students" onClose={() => setShowPvpParentGate(false)} />
        </div>
      )}
      {/* Notification */}
      {notification && (
        <div className="fixed top-20 right-6 z-50 bg-amber-600 text-white px-6 py-3 rounded-xl font-bold shadow-lg">
          {notification}
        </div>
      )}

      {monsterTutorial.step && (
        <TutorialSpotlight
          key={monsterTutorial.step.id}
          step={monsterTutorial.step}
          stepIndex={monsterTutorial.stepIndex}
          totalSteps={monsterTutorial.totalSteps}
          isLast={monsterTutorial.isLast}
          onNext={monsterTutorial.next}
          onSkip={monsterTutorial.skip}
          waitingForAction={monsterTutorial.step.waitFor !== undefined}
        />
      )}

      {/* Arena sub-nav — floating Curio Arena icon FAB + drawer overlay */}
      {(() => {
        const ARENA_TABS = ([
          { id: 'map'         as GuildView, label: 'Training Map', icon: '/icons/mapicon.png' },
          { id: 'team'        as GuildView, label: 'My Team',      icon: '/icons/myteamicon.png' },
          { id: 'trainers'    as GuildView, label: 'Trainers',     icon: '/icons/trainericon.png' },
          { id: 'compendium'  as GuildView, label: `Compendium${caughtMonsters.length > 0 ? ` (${caughtMonsters.length})` : ''}`, icon: '/icons/compendiumicon.png' },
          { id: 'trade'       as GuildView, label: 'Trade',       icon: '/icons/tradeicon.png' },
          { id: 'leaderboard' as GuildView, label: 'Leaderboard',  icon: '/icons/leaderboardicon.png' },
          { id: 'hatchery'    as GuildView, label: 'Hatchery',    icon: '/icons/hatcheryicon.png' },
        ]);
        return (
          <>
            {/* Floating FAB — Curio Arena icon, sits above the main compass */}
            {!trainingImmersive && <button
              onClick={() => { playPageFlip(); setArenaNavOpen(true); }}
              className="arena-fab hover:-translate-y-1 hover:drop-shadow-lg active:translate-y-0 active:scale-95 transition-all duration-150 ease-out"
              aria-label="Open Curio Arena menu"
              title="Curio Arena"
              data-tutorial-id="monster-open-menu"
            >
              <img
                src="/main ui/curioarena.png"
                alt=""
                className={isDesktop ? 'w-24 h-24 object-contain' : 'w-20 h-20 object-contain'}
              />
            </button>}

            {/* Drawer overlay */}
            <AnimatePresence>
              {arenaNavOpen && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className={`fixed inset-0 bg-[#0a0807]/50 z-[85] flex ${isLandscape ? 'items-stretch justify-start' : 'items-end justify-center'}`}
                  onClick={() => setArenaNavOpen(false)}
                >
                  <motion.div
                    initial={isLandscape ? { x: '-100%' } : { y: '100%' }}
                    animate={isLandscape ? { x: 0 } : { y: 0 }}
                    exit={isLandscape ? { x: '-100%' } : { y: '100%' }}
                    transition={{ duration: 0.3, ease: [0.32, 0.72, 0, 1] }}
                    style={{
                      ...(isLandscape ? { position: 'absolute', top: 0, left: 0, bottom: 0, width: '24rem' } : {}),
                      boxShadow: `0 0 0 var(--px, 2px) #8e6a3a, 0 0 0 calc(var(--px, 2px) * 2) #3e1f1d, ${questButtonDropShadow}`,
                    }}
                    className={`relative bg-white border-2 border-[#4a2f18]
                      ${isLandscape
                        ? 'rounded-tr-3xl pt-4 pb-5 pl-6 pr-16 flex flex-col'
                        : 'border-b-0 rounded-t-3xl pt-10 pb-6 px-6 w-full'
                      }`}
                    onClick={e => e.stopPropagation()}
                  >
                    {/* Gold nails, top corners only — same treatment as the
                        nav drawer (SidebarRail.tsx). */}
                    <Nail className="top-2 left-2" />
                    <Nail className="top-2 right-2" />
                    {/* Curio Arena icon — sits on the drawer's edge and doubles
                        as the close button, mirroring the nav drawer's compass
                        trigger (SidebarRail.tsx): top-center on the bottom
                        sheet, right-edge-middle on the landscape side drawer. */}
                    <button
                      onClick={() => { playPageFlip(); setArenaNavOpen(false); }}
                      className={`absolute z-10 active:scale-95 transition-all duration-150 ease-out
                        ${isLandscape
                          ? 'bottom-6 -right-10 hover:opacity-80'
                          : '-top-10 left-1/2 -translate-x-1/2 hover:-translate-y-1 hover:drop-shadow-lg'
                        }`}
                      aria-label="Close Curio Arena menu"
                    >
                      <img
                        src="/main ui/curioarena.png"
                        alt=""
                        className={isDesktop ? 'w-24 h-24 object-contain' : 'w-20 h-20 object-contain'}
                      />
                    </button>

                    {/* "Curio Arena" label — same Bungee/stroke/shadow text
                        treatment as the nav drawer's "Navigation" heading. */}
                    <div className={`${isLandscape ? 'mb-3 text-left' : 'mb-5 text-center'}`}>
                      <span className="text-xl" style={{ fontFamily: questButtonFontFamily, letterSpacing: questButtonLetterSpacing }}>
                        <span style={{ position: 'relative', display: 'inline-block' }}>
                          <span aria-hidden style={questTextShadowStyle}>Curio Arena</span>
                          <span style={{ ...questTextStyle, color: '#f5c542' }}>Curio Arena</span>
                        </span>
                      </span>
                    </div>

                    {/* Tab grid */}
                    <div className={`grid gap-2 ${isLandscape ? 'grid-cols-2' : 'grid-cols-3'}`}>
                      {ARENA_TABS.map(tab => {
                        const isActive = view === tab.id;
                        return (
                          <button
                            key={tab.id}
                            onClick={() => { playPageFlip(); setTradeTarget(null); if (tab.id !== view) arenaViaRef.current = 'menu'; setView(tab.id); setArenaNavOpen(false); }}
                            className="relative flex flex-col items-center gap-1.5 p-4 rounded-2xl border transition-all duration-150 ease-out
                              hover:-translate-y-1 hover:drop-shadow-md active:translate-y-0 active:scale-95
                              border-transparent"
                          >
                            <span className="relative w-10 h-10 flex items-center justify-center shrink-0">
                              <img src={tab.icon} alt="" className={`w-10 h-10 object-contain${isActive ? ' nav-icon-active' : ''}`} />
                            </span>
                            <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500 text-center leading-tight">
                              {tab.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </>
        );
      })()}

      {/* Map view — World Map region picker, or the selected region's Training Map. */}
      {view === 'map' && battleState && !trainingImmersive && (
        <MapView
          // TrainingMap's map-loading effect runs once per mount (empty deps
          // — see its own comment) on the assumption that changing regions
          // remounts it; nothing previously gave it a key to force that, so
          // onEnterRegion (portal walk-ins, or a direct region-access button)
          // updated `regionId` but the old map/background silently stuck
          // around. Keying by region forces the intended clean remount.
          key={`${activeRegion}:${townVisit}`}
          userId={userId}
          battleState={battleState}
          userMonsters={userMonsters}
          caughtMonsters={caughtMonsters}
          questions={questions}
          onBattleStateChange={setBattleState}
          onMonsterExpGained={handleMonsterExpGained}
          onHeal={handleHeal}
          onQuestionsAnswered={handleQuestionsAnswered}
          onWildEncounterRoll={handleWildEncounterRoll}
          activeCurio={offline ? null : curio}
          onEnterCurio={handleEnterCurio}
          onTrainerEncounter={handleTrainerBattle}
          onTrashTraded={onGoldAwarded}
          onGoldSynced={onGoldSynced}
          onChallengePlayer={handleChallengePlayer}
          onGatedPlayerClick={isGatedUnlinked ? () => setShowPvpParentGate(true) : undefined}
          onTradePlayer={handleTradePlayer}
          liveBattleInbox={liveBattleInbox}
          mapPresence={mergedMapPresence}
          movementLocked={!!wildEncounter || walkLocked}
          walkLockActive={walkLocked}
          monsterDisplay={displayMonsters}
          regionId={activeRegion}
          playerLevel={playerLevel}
          onEnterRegion={enterRegion}
          spawnAt={activeRegion === 'town' && townHome ? TOWN_HOME_SPOT : resumeSpot}
          mapHome={mapHome ? { questDone: mapHome.questDone } : undefined}
          paused={mapHome?.paused}
          inventory={inventory}
          onBattleStatePatch={patchBattleState}
          onTrackedCurioSummoned={handleTrackedCurioSummoned}
          onPlayGuild={onPlayGuild}
          gold={currentGold}
          onLoadoutChange={refreshMonsterLoadouts}
          // The Curio Expert opens the Curio Arena menu (team, hatchery, compendium...).
          onOpenPage={page => { if (page === 'curios') setArenaNavOpen(true); else onOpenPage?.(page); }}
        />
      )}

      {/* Team view */}
      {view === 'team' && (
        <TeamView
          userMonsters={userMonsters}
          playerLevel={playerLevel}
          userId={userId}
          onTeamChange={loadData}
          onLoadoutChange={refreshMonsterLoadouts}
          monsterDisplay={displayMonsters}
          caughtMonsters={caughtMonsters}
          onPromote={handlePromoteCaughtMonster}
          inventory={inventory}
          currentGold={currentGold}
          weekStartingDate={weekStartingDate}
          onGoldSynced={onGoldSynced}
          eggChainMap={eggChainMap}
          claimedEggParentIds={new Set(userEggs.map(e => e.parent_user_monster_id))}
          onEggClaimed={handleEggClaimed}
          onGraduated={onGraduated}
          onTutored={onTutored}
        />
      )}

      {/* Hatchery view — claimed eggs, incubating/stalled, per docs/curio-egg-mechanism-design.md */}
      {view === 'hatchery' && (
        <HatcheryPanel userId={userId} eggs={userEggs} onEggsChanged={loadEggs} />
      )}

      {/* Compendium view — dex-style reference; wild-only species stay a silhouette
          until encountered, and rare wild catches surface here to promote into a team slot */}
      {view === 'compendium' && (
        <CompendiumPanel
          caughtMonsters={caughtMonsters}
          userMonsters={userMonsters}
          seenMonsterIds={battleState?.seen_monsters || []}
          monsterDisplay={displayMonsters}
          subclassProfile={subclassProfile}
          inventory={inventory}
          currentGold={currentGold}
          onBuyTrackingScroll={handleBuyTrackingScroll}
        />
      )}

      {view === 'trade' && !offlineBlockedFeature && (
        <TradePanel
          userId={userId as UserId}
          userMonsters={userMonsters}
          onTradeCompleted={refreshMonsterLoadouts}
          onTradeConfirmed={onTradeConfirmed}
          onGoldChanged={onProgressSynced}
          presetTarget={tradeTarget}
        />
      )}

      {view === 'leaderboard' && !offlineBlockedFeature && (
        isGatedUnlinked
          ? <LinkParentGate feature="the leaderboard" />
          : <LeaderboardPanel userId={userId} />
      )}

      {/* Trainers view */}
      {view === 'trainers' && !offlineBlockedFeature && battleState && (
        <TrainersView
          userId={userId}
          battleState={battleState}
          playerLevel={playerLevel}
          userMonsters={userMonsters}
          liveBattleInbox={liveBattleInbox}
          botOnlinePlayers={botOnlinePlayers}
          handleChallengePlayer={handleChallengePlayer}
          handleDummyBattle={handleDummyBattle}
          onReplayBattleTraining={() => { if (!needsTeam() && !needsConnection()) setBattleTraining({ replay: true }); }}
          handleTrainerBattle={handleTrainerBattle}
        />
      )}

      {/* Battle view — NPC */}
      <BattleViews
        view={view}
        userId={userId}
        questions={offlineBattle ? offlineBattle.questions : questions}
        npcGradeOverride={offlineBattle ? gradeTrainerAnswerOffline : undefined}
        onNpcBattleEvent={offlineBattle ? (e => { offlineBattleLogRef.current.push(e); }) : undefined}
        inventory={inventory}
        onUseItem={handleUseItem}
        handleQuestionsAnswered={handleQuestionsAnswered}
        buildPlayerTeam={buildPlayerTeam}
        gold={currentGold}
        onSpendGold={handleSpendGoldForSkip}
        activeBattle={activeBattle}
        handleBattleEnd={handleBattleEnd}
        pvpOpponentTeam={pvpOpponentTeam}
        pvpOpponent={pvpOpponent}
        handlePvpBattleEnd={handlePvpBattleEnd}
        liveBattleId={liveBattleId}
        liveBattleOpponent={liveBattleOpponent}
        liveBattleSide={liveBattleSide}
        liveBattleTeams={liveBattleTeams}
        liveBattleBotAccuracy={liveBattleBotAccuracy}
        liveBattleMode={liveBattleMode}
        liveBattleInbox={liveBattleInbox}
        showNotification={showNotification}
        onBattleWon={onBattleWon}
        onProgressSynced={onProgressSynced}
        setLiveBattleId={setLiveBattleId}
        setLiveBattleOpponent={setLiveBattleOpponent}
        setLiveBattleTeams={setLiveBattleTeams}
        setLiveBattleBotAccuracy={setLiveBattleBotAccuracy}
        setView={setView}
        loadData={loadData}
      />

      {pendingDuplicate && (
        <DuplicateCatchModal
          monster={ALL_MONSTERS[pendingDuplicate.monsterId]}
          quality={pendingDuplicate.quality}
          monsterName={pendingDuplicate.name}
          goldValue={DUPLICATE_CATCH_GOLD}
          userId={userId}
          onKeep={handleDuplicateKeep}
          onConvert={handleDuplicateConvert}
        />
      )}

      {wildEncounter && (
        <WildEncounterModal
          // Tries in the key too: a small question pool can hand out the same
          // question again, and without a fresh mount the screen stays stuck
          // on the last answer.
          key={`${wildEncounter.question.id}-${wildEncounter.attemptsLeft}`}
          monster={curioSpecies(wildEncounter.monsterId)}
          level={wildEncounter.level}
          quality={wildEncounter.quality}
          question={wildEncounter.question}
          attemptsLeft={wildEncounter.attemptsLeft}
          onCorrect={handleWildEncounterCorrect}
          onWrong={handleWildEncounterWrong}
        />
      )}

      {revealMonster && (
        <CurioRevealModal monster={revealMonster.def} level={revealMonster.level} quality={revealMonster.quality} userId={userId} playerLevel={playerLevel} onTeamChanged={() => loadData()} onClose={() => setRevealMonster(null)} />
      )}

      {challengePick && (
        <BattleModePicker
          opponentName={challengePick.name}
          onClose={() => setChallengePick(null)}
          onPick={mode => {
            const target = challengePick;
            setChallengePick(null);
            startChallenge(target.id, target.name, mode);
          }}
        />
      )}

      {liveBattleInbox.incomingInvite && (
        <LiveBattleInviteToast
          fromName={liveBattleInbox.incomingInvite.fromName}
          mode={battleModeOf(liveBattleInbox.incomingInvite.mode)}
          onAccept={handleAcceptLiveBattleInvite}
          onDecline={handleDeclineLiveBattleInvite}
          onExpire={handleExpireLiveBattleInvite}
        />
      )}

      {/* Bot challenge toast — shown when a simulated classmate sends a challenge */}
      {battleTraining && (
        <BattleTraining
          key={battleTraining.replay ? 'replay' : 'first'}
          userId={userId}
          replay={battleTraining.replay}
          buildPlayerTeam={buildPlayerTeam}
          buildTrainingDummy={buildTrainingDummy}
          questions={questions}
          inventory={inventory}
          onUseItem={handleUseItem}
          gold={currentGold}
          onSpendGold={handleSpendGoldForSkip}
          onTatayResult={recordTrainingTatayResult}
          onDummyResult={recordDummyResult}
          onBonusPaid={stats => {
            onGoldSynced(stats);
            showNotification('+100 Gold for finishing battle training!');
          }}
          onImmersiveChange={setTrainingImmersive}
          onClose={() => {
            setBattleTraining(null);
            setTrainingImmersive(false);
            loadData();
          }}
        />
      )}

      {pendingBotChallenge && !liveBattleInbox.incomingInvite && !battleTraining && (
        <LiveBattleInviteToast
          fromName={pendingBotChallenge.fullName}
          onAccept={() => {
            const bot = pendingBotChallenge;
            setPendingBotChallenge(null);
            if (isGatedUnlinked) {
              setShowPvpParentGate(true);
              return;
            }
            if (needsTeam()) return;
            const myTeam = buildPlayerTeam();
            const oppTeam = buildBotTeam(bot);
            const fakeId = `${bot.id}_${Date.now()}`;
            setLiveBattleId(fakeId);
            setLiveBattleOpponent({ id: bot.id as UserId, name: bot.fullName });
            setLiveBattleSide('challenger');
            setLiveBattleTeams({ mine: myTeam, opp: oppTeam });
            setLiveBattleBotAccuracy(bot.accuracy);
            setLiveBattleMode('smart');
            setView('live_battle');
          }}
          onDecline={() => setPendingBotChallenge(null)}
          onExpire={() => setPendingBotChallenge(null)}
        />
      )}
    </div>
  );
}
