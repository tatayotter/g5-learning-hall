// components/Dashboard.tsx
'use client';

import { useState, useEffect, useRef, useMemo, useCallback, useEffectEvent } from 'react';
import type { RewardClaim } from '@/components/dashboard/VaultTab';
import { UserId, getActiveUser, clearActiveUser, loadAllUsersData, saveTheme, linkIdentity, recordLastLogin, restoreChildUser, USERS, gradeToNumber } from '@/lib/userSession';
import { THEME_CLASSES, getThemeItem } from '@/lib/themeShop';
import SplashScreen from '@/components/SplashScreen';
import LoadingScreen from '@/components/LoadingScreen';
import { useWeeklyData, CharacterStats } from '@/hooks/useWeeklyData';
import { isOffline, loadOfflineProfile, saveOfflineProfile } from '@/lib/offlineSnapshot';
import OfflineBanner from '@/components/OfflineBanner';
import NewVersionPrompt from '@/components/NewVersionPrompt';
import { useNewVersionReady } from '@/lib/appVersion';
import { flushQuestOutbox, offlinePlayEnabled, pendingQuestEntries } from '@/lib/offlineQuests';
import { flushGuildOutbox, pendingGuildEntries, playingGuildsOffline, queueGuildSession } from '@/lib/offlineGuilds';
import { flushMapOutbox, pendingMapEntries, playingMapOffline } from '@/lib/offlineMap';
import { flushTrainerOutbox, pendingTrainerBattles } from '@/lib/offlineTrainers';
import { countUnsynced } from '@/lib/offlineOutbox';
import { askToRelink, heroReadyOffline, offlineLoginSetupSnoozed, rememberHeroOnDevice } from '@/lib/deviceHeroes';
import OfflineLoginSetup from '@/components/OfflineLoginSetup';
import { GuildKey, fetchDailyChecklistStreak, isQuestDayDone } from '@/lib/dailyChecklist';
import type { TownPage } from '@/lib/townNpcs';
import { markGuildSessionToday, flushPendingGuildSessions, GuildSessionScore } from '@/lib/guildSessions';
import { buildWeeklyReviewDay } from '@/lib/weeklyReview';
import { useReadTimer } from '@/hooks/useReadTimer';
import { format } from 'date-fns';
import { supabase } from '@/lib/supabase';
import { logAction } from '@/lib/playerlog';
import { trackEvent } from '@/lib/analytics';
import { useScreenTime } from '@/hooks/useScreenTime';
import MonsterGuild from '@/components/MonsterGuild';
import CodexPanel from '@/components/CodexPanel';
import { playShopPurchase, playPageFlip, startMainTheme, stopMainTheme, startTermBossTheme, stopTermBossTheme } from '@/lib/sounds';
import Toast from '@/components/Toast';
import { motion, AnimatePresence } from 'framer-motion';
import AchievementToast from '@/components/AchievementToast';
import { useAchievementNotifier } from '@/hooks/useAchievementNotifier';
import { fetchSubclassProfile, SubclassProfile } from '@/lib/guildEngine';
import { prefetchAllTabs } from '@/lib/tabPrefetch';
import { claimRegistrantReward, fetchNotifications, markNotificationsRead, getMyReferralKey, PlayerNotification } from '@/lib/referral';
import { claimMarketingGoldBonus } from '@/lib/marketingBonus';
import { claimPushGoldBonusChild, claimPushGoldBonusParent } from '@/lib/pushBonus';
import PushOptInCard from '@/components/PushOptInCard';
import { initNativePush, recordPushOpenFromUrl } from '@/lib/push';
import type { GuildView } from '@/components/monster/types';

// Runtime mirror of the GuildView union — needed to validate a query-param
// value (`?view=`) at runtime, since a type alone can't check a string
// pulled from window.location at deep-link time.
const GUILD_VIEWS: readonly GuildView[] = ['map', 'team', 'trainers', 'compendium', 'battle', 'live_battle', 'leaderboard', 'trade', 'hatchery'];
import BoardMapView from '@/components/dashboard/board/BoardMapView';
import ActiveQuestView from '@/components/dashboard/board/ActiveQuestView';
import ActiveEventQuestView from '@/components/dashboard/board/ActiveEventQuestView';
import ActiveBossFightView from '@/components/dashboard/board/ActiveBossFightView';
import ActiveGauntletDayView from '@/components/dashboard/board/ActiveGauntletDayView';
import JournalTab from '@/components/dashboard/JournalTab';
import TodoTab from '@/components/dashboard/TodoTab';
import ProfileTab from '@/components/dashboard/ProfileTab';
import GuildsTab from '@/components/dashboard/GuildsTab';
import BonusQuestsTab from '@/components/dashboard/BonusQuestsTab';
import VaultTab from '@/components/dashboard/VaultTab';
import VaultKeeperNpc from '@/components/VaultKeeperNpc';
import ShopPopup from '@/components/game/ShopPopup';
import WardrobePopup from '@/components/game/WardrobePopup';
import CurioExpertNpc from '@/components/CurioExpertNpc';
import EventAnnouncementPopup from '@/components/EventAnnouncementPopup';
import CurioRevealModal from '@/components/CurioRevealModal';
import LinkParentBanner from '@/components/LinkParentBanner';
import InstallNudge from '@/components/InstallNudge';
import SidebarRail from '@/components/SidebarRail';
import GameNav, { NAV_PAGES, NavBackButton } from '@/components/nav/GameNav';
import BaylanQuestHeader from '@/components/nav/BaylanQuestHeader';
import DailyChecklist from '@/components/DailyChecklist';
import { useFeatureFlag } from '@/lib/featureFlags';
import TutorialSpotlight from '@/components/TutorialSpotlight';
import { TUTORIALS_ON } from '@/lib/tutorial';
import FirstCurioIntro, { isIntroTrainingPending, TRAINING_QUEST_LOG } from '@/components/intro/FirstCurioIntro';
import { prefetchOriginStoryStart } from '@/lib/intro/storyPrefetch';
import { useTutorialSequence, TutorialStep } from '@/hooks/useTutorialSequence';
import { useTabTutorialGate } from '@/hooks/useTabTutorialGate';
import { ALL_MONSTERS } from '@/lib/monsterConfig';
import { syncEggProgress, fetchUserEggs, HatchedEgg, type CurioEgg } from '@/lib/curioEggs';
import KeeperEggSequence, { KeeperEggReturn } from '@/components/intro/KeeperEggSequence';
import { hasSeenReturnToday, markReturnSeen } from '@/lib/intro/keeperEgg';
import EggHatchModal from '@/components/EggHatchModal';
import {
  CustomEvent,
  EventQuest,
  UserEventProgressRow,
  fetchActiveEvent,
  fetchEventQuests,
  fetchUserEventProgress,
  hasClaimedEventReward,
  fetchClaimedMonsterId,
} from '@/lib/customEvents';
import { mistFor, setBossMist } from '@/lib/bossMist';
import { TermBossIntroForUser } from '@/components/intro/TermBossIntro';
import { useBossFightProgress } from '@/hooks/useBossFightProgress';
import { isBossFightGrade, hasCutsceneBeenSeen, markCutsceneSeen } from '@/lib/bossPersonas';
import { BossQuestion } from '@/lib/bossFightEngine';
import {
  fetchGauntletQuestionPool,
  hydrateGauntletPool,
  fetchGauntletMistakes,
  buildMasteryGauntletPool,
  splitPoolIntoDays,
  fetchGauntletDaysDone,
} from '@/lib/masteryGauntletEngine';
import { CURRENT_TERM } from '@/lib/guildConfig';
import { WEEKDAYS } from '@/lib/weekdays';
import { MAIN_QUEST_DAILY_ATTEMPT_CAP } from '@/lib/mainQuestAttempts';
import { useBackButton, useBackHandler } from '@/lib/backButton';

// Swaps <html>'s theme class for the one tied to `themeKey` (default has
// none). Always removes every known theme class first so switching between
// two non-default themes doesn't leave the old one stacked on top.
function applyThemeClass(themeKey: string) {
  document.documentElement.classList.remove(...THEME_CLASSES);
  const cls = getThemeItem(themeKey)?.cssClass;
  if (cls) document.documentElement.classList.add(cls);
}

const NO_DAY_POOLS: Record<string, BossQuestion[]> = {};
const NO_DAYS_DONE: Set<string> = new Set();

// Read once as the page loads, before the dashboard (which can mount more than once while a hero
// logs in) remembers its tab for the session.
const PAGE_OPENED_ON_DEFAULT_TAB = typeof window !== 'undefined'
  && !new URLSearchParams(window.location.search).get('tab') && !sessionStorage.getItem('activeTab');

export default function Dashboard() {
  const [activeUserId, setActiveUserId] = useState<UserId | null>(null);
  const [hydrated, setHydrated] = useState(false);
  // Tracks the connection so the server-side startup work below can wait for
  // it instead of failing (and, for linkIdentity, signing the player out).
  const [online, setOnline] = useState(() => !isOffline());
  // The hero the server has linked this device to this session (linkIdentity below). Offline
  // play only syncs for them: the server turns away an account this device isn't linked to.
  const [linkedUserId, setLinkedUserId] = useState<UserId | null>(null);
  // The pixel RPG skin (app/pixel-ui.css) covers the whole player game, pop-ups included,
  // but not the admin or blog pages, so it hangs off <body> only while the game is mounted.
  useEffect(() => {
    document.body.classList.add('px-skin');
    return () => document.body.classList.remove('px-skin');
  }, []);
  useEffect(() => {
    const update = () => setOnline(!isOffline());
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  // Once per mount, including under StrictMode's double effect run: the login
  // screen puts heroes from this device into USERS (lib/deviceHeroes.ts), so a
  // second run finishing after the first had shown it would find a hero the
  // server just refused there and sign them in anyway.
  const hydrateStartedRef = useRef(false);
  useEffect(() => {
    if (hydrateStartedRef.current) return;
    hydrateStartedRef.current = true;
    async function hydrate() {
      // Classmates/children/etc. must be populated into USERS before
      // anything reads USERS[savedUserId] below.
      // Offline the roster can't load (and Supabase's retries would hold the
      // loading screen for several seconds trying), so the signed-in player's
      // profile comes from the copy saved on their last online visit instead
      // of treating them as a removed account and signing them out. The
      // roster loads once the connection is back.
      const startedOffline = isOffline();
      if (startedOffline) {
        window.addEventListener('online', () => { void loadAllUsersData(); }, { once: true });
      } else {
        await loadAllUsersData();
      }
      const saved = getActiveUser();
      if (saved && !USERS[saved]) {
        const cached = loadOfflineProfile(saved);
        if (cached && startedOffline) {
          USERS[saved] = cached;
        } else if (cached && await linkIdentity(saved)) {
          // Online but not on the roster: a child with no parent linked yet,
          // whom children_public never lists. linkIdentity (no PIN) only
          // succeeds if this browser is still signed in as them.
          restoreChildUser(cached);
          trackEvent('session_restored');
        }
      }
      if (saved && USERS[saved]) {
        if (!startedOffline) saveOfflineProfile(USERS[saved]);
        setActiveUserId(saved);
        applyThemeClass(USERS[saved].theme);
      } else if (saved) {
        // Stale/deactivated account — clear it so the splash screen shows.
        clearActiveUser();
      }
      setHydrated(true);
    }
    hydrate();
  }, []);

  // Retry any guild sessions that failed to record earlier (network drop, tab closed
  // mid-request). Idempotent server-side (see guild_session_idempotency), so flushing
  // repeatedly — on every load and whenever connectivity returns — is always safe.
  useEffect(() => {
    if (!activeUserId) return;
    void flushPendingGuildSessions(activeUserId);
    const onOnline = () => { void flushPendingGuildSessions(activeUserId); };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [activeUserId]);

  // Play app: open the screen a tapped notification points to, and keep this
  // device's push token fresh. No-op on the web.
  useEffect(() => {
    if (activeUserId) initNativePush({ kind: 'app_user', id: activeUserId });
  }, [activeUserId]);

  // Main theme plays for the whole logged-in session; BattleScreen and
  // LiveBattleScreen duck it (pauseMainTheme/resumeMainTheme) while their
  // own battle track plays instead of stopping/restarting it.
  useEffect(() => {
    if (!activeUserId) return;
    startMainTheme();
    return () => stopMainTheme();
  }, [activeUserId]);

  // Curio egg mechanism (see docs/curio-egg-mechanism-design.md). Hatches
  // reveal here (not scoped to MonsterGuild) so the ceremony still plays
  // even if the player never opens Curio Arena that session — the streak
  // itself already advanced in the sync_egg_progress call below regardless
  // of which tab is active, since "checking in" just means opening the app.
  const [pendingEggHatches, setPendingEggHatches] = useState<HatchedEgg[]>([]);
  // Bumped when a hatch reveal closes so MonsterGuild refetches userMonsters
  // — the new bench curio is inserted server-side by sync_egg_progress
  // (which resolves async, on its own timer relative to MonsterGuild's own
  // mount-time fetch), so without this the freshly hatched curio wouldn't
  // show up in My Team until an unrelated reload happened to refresh it.
  const [eggRefreshSignal, setEggRefreshSignal] = useState(0);
  const [hasStalledEgg, setHasStalledEgg] = useState(false);
  // Keeper's Egg (components/intro/KeeperEggSequence.tsx): undefined until
  // loaded, null when this player hasn't been given one yet.
  const [keeperEgg, setKeeperEgg] = useState<CurioEgg | null | undefined>(undefined);
  const [showKeeperEgg, setShowKeeperEgg] = useState(false);
  const [showKeeperEggReturn, setShowKeeperEggReturn] = useState(false);
  const keeperEggOfferedRef = useRef(false);
  // Set by MonsterGuild once it's loaded userMonsters + the egg chain map —
  // whether any owned curio has crossed its egg-ready threshold but hasn't
  // claimed yet. Combined with hasStalledEgg/pendingEggHatches below for the
  // sidebar's Curio Arena badge.
  const [hasEggReadyCurio, setHasEggReadyCurio] = useState(false);
  const eggBadge = hasEggReadyCurio || hasStalledEgg || pendingEggHatches.length > 0;

  const [toast, setToast] = useState({ show: false, message: '' });
  const [notifications, setNotifications] = useState<PlayerNotification[]>([]);
  const [dashReferralKey, setDashReferralKey] = useState<string | null>(null);

  // The player this startup work last ran for, so reconnecting doesn't
  // repeat it (the claims are idempotent, but the toasts and prefetch aren't
  // worth redoing).
  const startedForRef = useRef<UserId | null>(null);
  useEffect(() => {
    if (!hydrated) return;
    // Signed out (or switched): the next sign-in, even as the same player,
    // runs it again, as before.
    if (!activeUserId) startedForRef.current = null;
    if (activeUserId) {
      applyThemeClass(USERS[activeUserId].theme);
      // Everything below needs the server; it runs once the connection is back.
      if (!online || startedForRef.current === activeUserId) return;
      startedForRef.current = activeUserId;
      // linkIdentity must resolve first — analytics_events/player_log RLS now
      // requires the user_identity_map row it writes, so firing trackEvent
      // before it lands would silently drop the session_start event.
      (async () => {
        const linked = await linkIdentity(activeUserId);
        if (!linked) {
          // The anonymous Supabase session rotated since the last login (e.g.
          // a parent used the Parent Dashboard on this device, which signs out
          // the anonymous session and creates a new one with a different
          // auth.uid()). Without a credential we can't re-claim this account
          // for the new auth.uid(), so RLS would silently return empty rows for
          // everything (inventory, monsters, gold, etc.). Force back to the
          // splash screen so the user re-enters their password once and
          // linkIdentity re-runs with a credential — at which point it works.
          // Lost the connection mid-call: not a rotated session, so keep the
          // player signed in and try again when it's back.
          if (isOffline()) {
            startedForRef.current = null;
            return;
          }
          // A hero who logged in offline on a shared device (lib/deviceHeroes.ts) lands here
          // too: the login screen opens straight on their PIN prompt, and what they played
          // offline syncs once it's accepted.
          askToRelink(activeUserId);
          clearActiveUser();
          setActiveUserId(null);
          return;
        }
        setLinkedUserId(activeUserId);
        recordLastLogin(activeUserId);
        // Warms every guild tab's data (and the default Training Map's tile
        // art) in the background so switching tabs for the first time this
        // session finds it already loaded instead of showing each tab's own
        // plain "Loading..." placeholder — see lib/tabPrefetch.ts.
        prefetchAllTabs(activeUserId, USERS[activeUserId].grade);
        setKeeperEgg(undefined);
        keeperEggOfferedRef.current = false;
        syncEggProgress(activeUserId).then(result => {
          if (result?.hatched?.length) {
            setPendingEggHatches(prev => [...prev, ...result.hatched]);
            const today = format(new Date(), 'yyyy-MM-dd');
            result.hatched.forEach(h => {
              const speciesName = ALL_MONSTERS[h.species_id]?.name ?? h.species_id;
              logAction(activeUserId, today, 'egg', `🐣 An egg hatched into ${speciesName}!`, 0, 0);
            });
          }
          // Read eggs only after the sync has advanced/stalled them (these
          // used to race, so the badge could reflect yesterday's state).
          return fetchUserEggs(activeUserId);
        }).then(eggs => {
          setHasStalledEgg(eggs.some(e => e.status === 'stalled'));
          setKeeperEgg(eggs.find(e => e.kind === 'keeper') ?? null);
        });
        // Referral: claim registrant welcome reward (idempotent — no-ops if
        // already claimed or no referral was used). Show a reward toast if
        // something was actually credited this session.
        claimRegistrantReward(activeUserId).then(reward => {
          if (reward) {
            setToast({
              show: true,
              message: `🎁 Referral bonus! +${reward.growth_pills} Growth Pill & +${reward.gold} Gold added to your account!`,
            });
          }
        });

        // Marketing opt-in welcome bonus: claims once, whether the parent
        // checked the box at registration or opted in later from the
        // dashboard — idempotent, no-ops if already claimed or not opted in.
        claimMarketingGoldBonus(activeUserId).then(reward => {
          if (reward) {
            setToast({
              show: true,
              message: `🪙 Welcome bonus! +${reward.gold} Gold added to your account!`,
            });
          }
        });

        // Push self-opt-in bonus, for a subscription made on another device
        // or tab. The ask itself is PushOptInCard on the Board tab — the
        // native prompt only reliably shows from a tap, so it no longer
        // fires on page load.
        claimPushGoldBonusChild(activeUserId).then(reward => {
          if (reward) {
            setToast({
              show: true,
              message: `🔔 Notifications on! +${reward.gold} Gold added to your account!`,
            });
          }
        });
        // The parent-opt-in bonus doesn't depend on anything happening in
        // this page load (it's the parent's own subscription, from their own
        // device/session) — safe to check immediately, same as the other
        // idempotent bonus claims above.
        claimPushGoldBonusParent(activeUserId).then(reward => {
          if (reward) {
            setToast({
              show: true,
              message: `🔔 Your parent turned on notifications! +${reward.gold} Gold added to your account!`,
            });
          }
        });

        // Load inbox notifications (unread badge + persistent inbox).
        fetchNotifications(activeUserId).then(setNotifications);

        // Load referral key for the compact Dashboard display.
        getMyReferralKey().then(key => { if (key) setDashReferralKey(key); });

        // One-shot per browser session, regardless of which user ends up logged
        // in first — guards against firing again on every activeUserId change.
        if (typeof window !== 'undefined' && !sessionStorage.getItem('lh_session_started')) {
          sessionStorage.setItem('lh_session_started', '1');
          trackEvent('session_start');
        }
      })();
    }
  }, [activeUserId, hydrated, online]);

  // Reused by both demo and real accounts (user_last_login.onboarding_completed_at)
  // so the guided tour only auto-shows once per account, ever.
  const [showOnboarding, setShowOnboarding] = useState(false);
  // Any account without a curio gets the first-curio intro (origin story ->
  // starter pick -> training quest) before anything else, including the board
  // tutorial — see components/intro/FirstCurioIntro.tsx for the usage data
  // behind it. 'training' resumes a kid who picked a curio but reloaded
  // before finishing the training quest.
  const [introStart, setIntroStart] = useState<'story' | 'training' | null>(null);
  // Whether the account had a curio when it loaded (null until known) — the
  // Term Boss intro waits for this so it never plays over the first intro.
  const [hasCurio, setHasCurio] = useState<boolean | null>(null);

  // Offline both reads fail, which would look like a brand-new player and
  // start the tour, so this waits for a connection and runs once per player.
  const introCheckedForRef = useRef<UserId | null>(null);
  useEffect(() => {
    if (!activeUserId) introCheckedForRef.current = null;
    if (!activeUserId || !online || introCheckedForRef.current === activeUserId) return;
    introCheckedForRef.current = activeUserId;
    (async () => {
      const [{ data: row, error: rowErr }, { count: curioCount, error: curioErr }] = await Promise.all([
        supabase
          .from('user_last_login')
          .select('onboarding_completed_at')
          .eq('user_id', activeUserId)
          .maybeSingle(),
        supabase
          .from('user_monsters')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', activeUserId),
      ]);
      if (rowErr || curioErr) {
        // Retry on the next reconnect rather than guessing.
        if (isOffline()) introCheckedForRef.current = null;
        if (curioErr) return;
      }
      if (!rowErr && !row?.onboarding_completed_at) {
        setShowOnboarding(true);
      }
      setHasCurio((curioCount ?? 0) > 0);
      if (curioCount === 0) {
        // The intro also waits for the week's data — use that time to fetch
        // the story's opening art and voice.
        prefetchOriginStoryStart();
        setIntroStart('story');
        trackEvent('intro_started', { new_player: !row?.onboarding_completed_at });
      } else if (isIntroTrainingPending(activeUserId)) {
        setIntroStart('training');
      }
    })();
  }, [activeUserId, online]);

  const handleCompleteOnboarding = async () => {
    setShowOnboarding(false);
    if (!activeUserId) return;
    await supabase
      .from('user_last_login')
      .update({ onboarding_completed_at: new Date().toISOString() })
      .eq('user_id', activeUserId);
  };

  const handleUserSelect = (id: UserId, pin?: string) => {
    // Remembered for logging in on this device with no connection (lib/deviceHeroes.ts).
    if (!isOffline()) {
      saveOfflineProfile(USERS[id]);
      if (pin) void rememberHeroOnDevice(id, pin);
    }
    setLinkedUserId(null);
    setActiveUserId(id);
    applyThemeClass(USERS[id].theme);
    trackEvent('login');
  };

  const handleSwitchUser = () => {
    clearActiveUser();
    setIntroStart(null);
    setHasCurio(null);
    document.documentElement.classList.remove(...THEME_CLASSES);
    setLinkedUserId(null);
    setActiveUserId(null);
  };

  const handleThemeChange = async (themeKey: string) => {
    if (!activeUserId) return;
    applyThemeClass(themeKey);
    await saveTheme(activeUserId, themeKey);
  };

  // No more `?? 'damien'` fallback — that placeholder was the actual cause of
  // the HUD-flash bug (see useWeeklyData's own comment): any child logging in
  // would briefly see damien's real stats before their own resolved. Passing
  // activeUserId directly (null until hydration resolves it) means there's
  // nothing to fetch or flash during that window — the existing
  // !hydrated/loading/!data guards below already render a loading screen for it.
  const { data, loading, offline: showingOfflineCopy, refresh, applyOfflineQuestResult, applyOfflineGuildResult, updateStatsAndJournal, currentSunday, todayStr, contentWeekId, applyGoldDelta, bumpCounters, bumpDailyQuestAttempt, syncCharacterStats, setCharacterStatsDirect } = useWeeklyData(activeUserId);
  // Sticks to whichever top-level tab the player was on across a page refresh
  // instead of always dropping back to Main Quests. sessionStorage (not
  // localStorage) so a fresh browser session still starts clean.
  // A push deep link's `?tab=` wins over the tab remembered for this session.
  const [activeTab, setActiveTabState] = useState(() => {
    if (typeof window === 'undefined') return 'board';
    return new URLSearchParams(window.location.search).get('tab') || sessionStorage.getItem('activeTab') || 'board';
  });
  // No link or remembered tab picked it: with the map as home (new nav) the game opens on the map.
  const startedOnDefaultTab = useRef(PAGE_OPENED_ON_DEFAULT_TAB);
  useEffect(() => {
    sessionStorage.setItem('activeTab', activeTab);
  }, [activeTab]);
  useEffect(() => {
    trackEvent('tab_view', {}, activeTab);
  }, [activeTab]);
  // Retriggers the Vault Keeper's slide-in greeting each time the player
  // (re)enters the vault tab, rather than just once on mount.
  // HUD login streak — fetched once when the active user is known.
  const [loginStreak, setLoginStreak] = useState(0);
  const [checklistClaimedToday, setChecklistClaimedToday] = useState(false);
  const [todoCount, setTodoCount] = useState<{ done: number; total: number } | null>(null);
  // Stable identity across renders — DailyChecklist's own effect depends on
  // this callback, so an inline arrow here (a fresh function every render)
  // would re-fire that effect every render, which calls this, which
  // re-renders Dashboard, forever ("Maximum update depth exceeded").
  const handleTodoCountChange = useCallback((done: number, total: number) => {
    setTodoCount({ done, total });
  }, []);
  useEffect(() => {
    if (!activeUserId) return;
    const today = new Date().toISOString().slice(0, 10);
    fetchDailyChecklistStreak(activeUserId, today).then(info => {
      setLoginStreak(info.currentStreak);
      setChecklistClaimedToday(info.claimedToday);
    });
  }, [activeUserId]);

  const [vaultGreetKey, setVaultGreetKey] = useState(0);
  // Retriggers the Curio Expert's slide-in greeting each time the player
  // (re)enters the Curio Arena tab, rather than just once on mount.
  const [curioGreetKey, setCurioGreetKey] = useState(0);
  const prevTabRef = useRef(activeTab);
  useEffect(() => {
    if (activeTab === 'vault' && prevTabRef.current !== 'vault') {
      setVaultGreetKey((k) => k + 1);
    }
    if (activeTab === 'monster' && prevTabRef.current !== 'monster') {
      setCurioGreetKey((k) => k + 1);
    }
    prevTabRef.current = activeTab;
  }, [activeTab]);
  const [claimingKey, setClaimingKey] = useState<string | null>(null);
  const claimBusyRef = useRef(false);

  const [activeQuest, setActiveQuest] = useState<string | null>(null);
  const [activeGuild, setActiveGuild] = useState<GuildKey | null>(null);
  const [guildInitialView, setGuildInitialView] = useState<GuildView | undefined>(() => {
    if (typeof window === 'undefined') return undefined;
    const view = new URLSearchParams(window.location.search).get('view');
    return (GUILD_VIEWS as readonly string[]).includes(view ?? '') ? (view as GuildView) : undefined;
  });
  const [guildProfile, setGuildProfile] = useState<SubclassProfile | null>(null);

  // Push-notification deep links (see lib/push.ts / push_notification_queue
  // inserts) land on '/' with a `?tab=` (and optionally `?view=`, read into
  // guildInitialView above) query param. One-shot at mount, same lifecycle
  // as guildInitialView below — then strips the params so a later refresh
  // doesn't keep re-forcing the tab, and a manual tab switch isn't fighting
  // a URL that still says otherwise.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    recordPushOpenFromUrl();
    // The tab itself was already read by activeTab's initializer.
    if (new URLSearchParams(window.location.search).has('tab')) {
      window.history.replaceState(window.history.state, '', window.location.pathname);
    }
  }, []);

  useEffect(() => {
    if (activeTab !== 'guilds' || !activeUserId) return;
    fetchSubclassProfile(activeUserId).then(setGuildProfile);
  }, [activeTab, activeUserId]);

  // MonsterGuild reads guildInitialView only at mount, so it's cleared as the
  // player switches to any other tab — a later manual visit to the Arena then
  // defaults back to the map view.
  const setActiveTab = useCallback((tab: string) => {
    if (tab !== 'monster') setGuildInitialView(undefined);
    setActiveTabState(tab);
  }, []);
  // A town NPC on the map opens a page (lib/townNpcs.ts). The Shopkeeper opens the Shop as a
  // pop-up over the map (components/game/ShopPopup.tsx); the Vault tab keeps the full page.
  const [shopPopup, setShopPopup] = useState(false);
  const [wardrobePopup, setWardrobePopup] = useState(false);
  const openTownPage = useCallback((page: TownPage) => {
    if (page === 'quests') { setActiveTab('board'); return; }
    if (page === 'journal' || page === 'curios') { setActiveTab(page === 'curios' ? 'monster' : 'journal'); return; }
    if (page === 'shop') { setShopPopup(true); return; }
    if (page === 'wardrobe') { setWardrobePopup(true); return; }
    setActiveTab('vault');
  }, [setActiveTab]);
  // The five-tab navigation (components/nav/GameNav.tsx), per kid behind the
  // new_nav flag; everyone else keeps the compass drawer.
  const newNav = useFeatureFlag(activeUserId, 'new_nav');
  const newVersionReady = useNewVersionReady();
  // The map is the game's home (docs/map-home.md): the game opens on the map, Baylan in town gives
  // out the Main Quests, and the nav shows every button in town but only a few out on other maps.
  const [mapPlace, setMapPlace] = useState<'town' | 'wild' | null>(null);
  const [townRequest, setTownRequest] = useState(0);
  const [curiosRequest, setCuriosRequest] = useState(0);
  useEffect(() => {
    if (!newNav || !startedOnDefaultTab.current) return;
    startedOnDefaultTab.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the flag arrives after the first render
    if (activeTab === 'board') setActiveTab('monster');
  }, [newNav, activeTab, setActiveTab]);
  const mapPanelOpen = newNav && activeTab !== 'monster';
  useEffect(() => {
    document.body.classList.toggle('map-panel-open', mapPanelOpen);
    return () => document.body.classList.remove('map-panel-open');
  }, [mapPanelOpen]);
  const goHomeToTown = useCallback(() => { setActiveTab('monster'); setTownRequest(n => n + 1); }, [setActiveTab]);
  const openCurios = useCallback(() => { setActiveTab('monster'); setCuriosRequest(n => n + 1); }, [setActiveTab]);
  const isNavPage = (NAV_PAGES as readonly string[]).includes(activeTab);
  // Where a menu page's Back goes: the last of the five tabs the kid was on.
  const lastMainTabRef = useRef('board');
  useEffect(() => {
    if (!(NAV_PAGES as readonly string[]).includes(activeTab)) lastMainTabRef.current = activeTab;
    // A new tab starts at its top, not wherever the last one was scrolled to.
    if (newNav) document.querySelector('.app-main')?.scrollTo(0, 0);
  }, [activeTab, newNav]);
  const [quizPhase, setQuizPhase] = useState<'study' | 'ready' | 'quiz'>('study');
  // Active time per tab, with an open quest split out by phase so study-note
  // reading and quiz answering are measured separately from browsing the board.
  useScreenTime(
    activeUserId ? (activeQuest ? `quest_${quizPhase}` : activeTab) : null,
    (name, props, options) => trackEvent(name, props, activeTab, options)
  );
  const [myClaims, setMyClaims] = useState<RewardClaim[]>([]);

  // Main quests and guild sessions played offline (lib/offlineQuests.ts,
  // lib/offlineGuilds.ts) go to the server on load, on reconnect, when the app comes back to the
  // front, every few minutes, and when the player taps Sync now in the menu. The server
  // re-grades quests, clamps guild rewards and pays once; the refetch then replaces the phone's
  // copy with the server's.
  // Declared before the sync effect below, which sets them (see the achievement check further down).
  const achievementCheckAfterRef = useRef<typeof data | undefined>(undefined);
  const dataRef = useRef(data);
  const countWaiting = useCallback(() => activeUserId ? countUnsynced(activeUserId) : 0, [activeUserId]);
  const [saveStatus, setSaveStatus] = useState<{ waiting: number; syncing: boolean; failed: boolean; lastSyncedAt: number | null }>(
    { waiting: 0, syncing: false, failed: false, lastSyncedAt: null });
  // The run in flight, so a second caller (logout) can wait for it instead of starting another.
  const syncingRef = useRef<Promise<void> | null>(null);
  const syncNowRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    // Until this hero is linked, Save now and the logout save have nothing to run (never the
    // previous hero's sync).
    syncNowRef.current = async () => {};
    if (!activeUserId || linkedUserId !== activeUserId) return;
    const hasPending = () => pendingQuestEntries(activeUserId).length > 0 || pendingGuildEntries(activeUserId).length > 0
      || pendingMapEntries(activeUserId).length > 0 || pendingTrainerBattles(activeUserId).length > 0;
    const sync = (): Promise<void> => {
      // One run at a time: the reconnect, the timer, a tap and a logout can all land together.
      if (syncingRef.current) return syncingRef.current;
      if (isOffline()) return Promise.resolve();
      if (!hasPending()) {
        setSaveStatus(s => ({ ...s, waiting: 0, failed: false, lastSyncedAt: s.lastSyncedAt ?? Date.now() }));
        return Promise.resolve();
      }
      syncingRef.current = runSync().finally(() => { syncingRef.current = null; });
      return syncingRef.current;
    };
    const runSync = async () => {
      setSaveStatus(s => ({ ...s, syncing: true, failed: false }));
      try {
        const hadMapEntries = pendingMapEntries(activeUserId).length > 0 || pendingTrainerBattles(activeUserId).length > 0;
        const quests = await flushQuestOutbox(activeUserId);
        const guilds = await flushGuildOutbox(activeUserId);
        const map = await flushMapOutbox(activeUserId);
        // Battles after the map walks: a battle is checked against the curio's level there, so
        // the EXP walked before it goes in first.
        const trainers = pendingMapEntries(activeUserId).length === 0
          ? await flushTrainerOutbox(activeUserId) : { battles: 0, wins: 0, gold: 0 };
        // The Curio Arena reloads its curios so the server's EXP replaces the device's.
        if (hadMapEntries) setEggRefreshSignal(n => n + 1);
        if (quests.length === 0 && guilds.length === 0 && map.answers === 0 && map.gold === 0 && map.veggies === 0 && map.trees === 0 && trainers.battles === 0) return;
        achievementCheckAfterRef.current = dataRef.current;
        refresh();
        const gold = [...quests, ...guilds].reduce((sum, e) => sum + e.gold, 0) + map.gold + trainers.gold;
        const parts = [
          quests.length > 0 && `${quests.length} quest${quests.length === 1 ? '' : 's'}`,
          guilds.length > 0 && `${guilds.length} guild session${guilds.length === 1 ? '' : 's'}`,
          map.answers > 0 && `${map.answers} map scroll${map.answers === 1 ? '' : 's'}`,
          map.answers === 0 && map.gold > 0 && 'your trash trades',
          map.veggies > 0 && `${map.veggies} veggie${map.veggies === 1 ? '' : 's'} you picked`,
          map.trees > 0 && `${map.trees} tree${map.trees === 1 ? '' : 's'} you chopped`,
          trainers.battles > 0 && `${trainers.battles} trainer battle${trainers.battles === 1 ? '' : 's'}`,
        ].filter(Boolean).join(' and ');
        // A quest finished on two devices pays once; the one that synced second says why its
        // reward didn't come (the refetch may lower the gold this device showed).
        const doneBefore = quests.filter(q => q.alreadyDone).map(q => q.quest.replace('_', "'s "));
        const alreadyDone = doneBefore.length === 0 ? ''
          : ` · You already got the reward for ${doneBefore.join(' and ')}, so ${doneBefore.length === 1 ? 'it' : 'they'} didn't pay again.`;
        setToast({
          show: true,
          message: `✅ Saved to your account: ${parts}${gold > 0 ? ` · +${gold} Gold` : ''}${guilds.some(g => g.grantedMonster) ? ' · A guild companion joined you!' : ''}${alreadyDone}`,
        });
      } catch {
        // Whatever didn't go stays queued on the device for the next try.
      } finally {
        const waiting = countWaiting();
        // Anything still queued while online means the server didn't take it this time.
        setSaveStatus(s => ({ waiting, syncing: false, failed: waiting > 0 && !isOffline(), lastSyncedAt: waiting === 0 ? Date.now() : s.lastSyncedAt }));
      }
    };
    syncNowRef.current = sync;
    // Coming back to the app (the installed app reopened, or its tab shown again) syncs
    // straight away too, so what was played offline spends as little time on the device as
    // possible.
    const onVisible = () => { if (document.visibilityState === 'visible') void sync(); };
    const onOnline = () => { void sync(); };
    void sync();
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(() => void sync(), 3 * 60 * 1000);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [activeUserId, linkedUserId, refresh, countWaiting]);

  // A hero with offline play who has no PIN check saved here (logged in before offline logins
  // existed) is asked once to type their password, so they can log in here with no internet
  // (components/OfflineLoginSetup.tsx). Checked a few seconds after linking, once the remembered
  // feature flags have been refreshed.
  const [offlineSetupFor, setOfflineSetupFor] = useState<UserId | null>(null);
  useEffect(() => {
    if (!activeUserId || linkedUserId !== activeUserId) return;
    const t = setTimeout(() => {
      if (offlinePlayEnabled(activeUserId) && !heroReadyOffline(activeUserId) && !offlineLoginSetupSnoozed(activeUserId)) {
        setOfflineSetupFor(activeUserId);
      }
    }, 6000);
    return () => clearTimeout(t);
  }, [activeUserId, linkedUserId]);

  // The queues live in localStorage, outside React state, so the count is re-read every few
  // seconds for the menu's save status and the offline banner, linked to the server or not.
  useEffect(() => {
    if (!activeUserId) return;
    const update = () => setSaveStatus(s => {
      const waiting = countWaiting();
      return waiting === s.waiting ? s : { ...s, waiting, failed: s.failed && waiting > 0 };
    });
    update();
    const poll = setInterval(update, 2000);
    return () => clearInterval(poll);
  }, [activeUserId, countWaiting]);

  // The sync pays the quest reward but doesn't check achievements (those are worked out on the
  // device, in updateStatsAndJournal). Once the refetched data arrives, a zero-change save runs
  // that check, so e.g. a first mastery earned offline unlocks its achievement as it would have
  // online. Keyed on the data object from before the refetch, so it waits for the fresh copy.
  useEffect(() => {
    dataRef.current = data;
    if (achievementCheckAfterRef.current === undefined || !data || data === achievementCheckAfterRef.current || showingOfflineCopy) return;
    achievementCheckAfterRef.current = undefined;
    void bumpCounters({});
  }, [data, showingOfflineCopy, bumpCounters]);
  const { newlyUnlocked, clearNotifications } = useAchievementNotifier(data);

  // --- Custom Events ---
  const [activeEvent, setActiveEvent] = useState<CustomEvent | null>(null);
  const [eventQuests, setEventQuests] = useState<EventQuest[]>([]);
  const [eventProgress, setEventProgress] = useState<UserEventProgressRow[]>([]);
  const [eventClaimed, setEventClaimed] = useState(false);
  // What this student actually got, persisted on the claims row — needed
  // because a 'random_starter' event's activeEvent.reward_monster_id is
  // just a sentinel, not a real curio id.
  const [claimedMonsterId, setClaimedMonsterId] = useState<string | null>(null);
  const [revealEventMonster, setRevealEventMonster] = useState<string | null>(null);
  const [activeEventQuest, setActiveEventQuest] = useState<string | null>(null);
  const [eventQuizPhase, setEventQuizPhase] = useState<'study' | 'ready' | 'quiz'>('study');
  const [showEventPopup, setShowEventPopup] = useState(false);
  // 'gauntlet'-type events substitute the normal Mon-Fri quest board rather
  // than sitting alongside it — the full-week pool is built once and split
  // into 5 daily chunks so each weekday's card opens just its own slice.
  // See project_term_break_special_content_plan memory.
  // Built per user + gauntlet event; anything else (no event, an authored
  // event, a different user) reads as empty.
  const [gauntlet, setGauntlet] = useState<{ key: string; dayPools: Record<string, BossQuestion[]>; daysDone: Set<string> } | null>(null);
  const [activeGauntletDay, setActiveGauntletDay] = useState<string | null>(null);

  // --- Term Exam Boss Fight ---
  const [activeBossFight, setActiveBossFight] = useState<string | null>(null); // subject key
  const baylanBoard = newNav && activeTab === 'board' && activeQuest === null && activeEventQuest === null && activeBossFight === null && activeGauntletDay === null;
  // The phone's Back button (lib/backButton.ts): a menu page goes back to its
  // tab, any other tab goes to the map (home), and the map lets Back leave the game.
  // Quests, guild runs, boss fights and battles have their own way out, so
  // Back does nothing there rather than dropping the kid out mid-question.
  useBackButton(newNav);
  useBackHandler(newNav, 0, () => {
    if (activeQuest !== null || activeEventQuest !== null || activeBossFight !== null || activeGauntletDay !== null || activeGuild !== null) return true;
    if (document.body.classList.contains('battle-fullscreen-active')) return true;
    if ((NAV_PAGES as readonly string[]).includes(activeTab)) { setActiveTab(lastMainTabRef.current); return true; }
    // Home is the map.
    if (activeTab !== 'monster') { setActiveTab('monster'); return true; }
    return false;
  });
  const bossGradeLevel = gradeToNumber(USERS[activeUserId ?? 'damien']?.grade);
  const bossProgress = useBossFightProgress(activeUserId ?? 'damien', bossGradeLevel);
  // Term boss ambient overrides the main theme game-wide while the event is
  // active — same gate as the map mist. Falls back to whatever was
  // already playing (main theme) once the event ends or the player leaves.
  const bossEventActive = isBossFightGrade(bossGradeLevel) && bossProgress.bossFightsEnabled;
  useEffect(() => {
    if (bossEventActive) startTermBossTheme();
    else stopTermBossTheme();
    return () => { stopTermBossTheme(); };
  }, [bossEventActive]);
  // The mist drifts over the map itself (lib/phaserMap/ambience.ts), thinning with each shadow beaten.
  const bossMistLevel = bossEventActive ? mistFor(bossProgress.defeated.size, bossProgress.total) : 0;
  useEffect(() => {
    setBossMist(bossMistLevel);
    return () => setBossMist(0);
  }, [bossMistLevel]);

  // The Term Boss intro (components/intro/TermBossIntro.tsx) — plays once per
  // player per grade/term, the first time the event is seen active, for
  // accounts that already had a curio when they loaded (a brand-new kid gets
  // the first-curio intro and sees this one on a later visit). The event's
  // music is already playing via the effect above.
  // null = automatic (show while the event is active and the intro unseen);
  // true/false once the player replays or dismisses it.
  const [bossIntroOverride, setShowBossIntro] = useState<boolean | null>(null);
  const showBossIntro = bossIntroOverride ?? (bossEventActive && !hasCutsceneBeenSeen(bossGradeLevel, CURRENT_TERM));
  const dismissBossIntro = () => {
    markCutsceneSeen(bossGradeLevel, CURRENT_TERM);
    setShowBossIntro(false);
  };

  // Forced-read countdown for the pre-quiz "Study Session" screens, sized to
  // each quest's own notes. Computed here (before the loading/no-data early
  // returns below) so useReadTimer's internal hooks are called on every
  // render — hooks can't live behind a conditional return. `data` may still
  // be null/loading at this point, which the optional chaining below handles;
  // the Weekly Review quest's synthesized content isn't in raw package_data,
  // so it falls back to useReadTimer's minimum duration rather than a
  // length-aware one — an acceptable gap, not a broken gate.
  const [timerQuestDay, timerQuestSubject] = activeQuest ? activeQuest.split('_') : [undefined, undefined];
  const rawPackageDataForTimer = data && typeof data.package_data === 'string' && data.package_data.trim() !== ''
    ? JSON.parse(data.package_data)
    : (data?.package_data || {});
  const activeStudyContent = timerQuestDay && timerQuestSubject
    ? rawPackageDataForTimer?.[timerQuestDay]?.[timerQuestSubject]?.summary_markdown
    : undefined;
  const studyReadRemaining = useReadTimer(activeStudyContent, activeQuest || '');

  const activeEventQuestForTimer = eventQuests.find(q => q.id === activeEventQuest);
  const eventStudyReadRemaining = useReadTimer(activeEventQuestForTimer?.summary_markdown, activeEventQuest || '');

  const applyActiveEvent = async (userId: UserId, ev: Awaited<ReturnType<typeof fetchActiveEvent>>) => {
    setActiveEvent(ev);
    if (!ev) {
      setEventQuests([]);
      setEventProgress([]);
      setEventClaimed(false);
      setClaimedMonsterId(null);
      return;
    }
    const gradeLevel = gradeToNumber(USERS[userId]?.grade);
    const [quests, progress, claimed] = await Promise.all([
      fetchEventQuests(ev.id, gradeLevel),
      fetchUserEventProgress(userId, ev.id),
      hasClaimedEventReward(userId, ev.id),
    ]);
    setEventQuests(quests);
    setEventProgress(progress);
    setEventClaimed(claimed);
    setClaimedMonsterId(claimed ? await fetchClaimedMonsterId(userId, ev.id) : null);

    if (
      !claimed &&
      typeof window !== 'undefined' &&
      !sessionStorage.getItem(`event_popup_shown_${ev.id}`)
    ) {
      setShowEventPopup(true);
    }
  };

  const loadEventData = async (userId: UserId) => applyActiveEvent(userId, await fetchActiveEvent());
  const applyEventOnLoad = useEffectEvent(applyActiveEvent);
  useEffect(() => {
    if (!activeUserId) return;
    let cancelled = false;
    fetchActiveEvent().then(ev => { if (!cancelled) applyEventOnLoad(activeUserId, ev); });
    return () => { cancelled = true; };
  }, [activeUserId]);

  // Builds the gauntlet's full-week pool once per active event and splits
  // it into the 5 weekday chunks the board renders in place of the normal
  // per-subject cards. Re-runs if the event or grade changes; does nothing
  // for 'authored' events. Pulls from content_questions_public — every
  // grade's own weekly lessons from before the event started — rather than
  // a term-scoped authored bank, so this works for every grade, not just
  // the two that ever had draft_questions content.
  const gauntletKey = activeUserId && activeEvent?.content_source === 'gauntlet'
    ? `${activeUserId}|${activeEvent.id}|${activeEvent.start_date}`
    : null;
  const currentGauntlet = gauntletKey && gauntlet?.key === gauntletKey ? gauntlet : null;
  const gauntletDayPools = currentGauntlet?.dayPools ?? NO_DAY_POOLS;
  const gauntletDaysDone = currentGauntlet?.daysDone ?? NO_DAYS_DONE;
  const setGauntletDaysDone = useCallback<React.Dispatch<React.SetStateAction<Set<string>>>>(update => {
    setGauntlet(g => g && { ...g, daysDone: typeof update === 'function' ? update(g.daysDone) : update });
  }, []);
  useEffect(() => {
    if (!gauntletKey || !activeUserId || !activeEvent) return;
    let cancelled = false;
    const grade = gradeToNumber(USERS[activeUserId]?.grade);
    Promise.all([
      fetchGauntletQuestionPool(grade, activeEvent.start_date),
      fetchGauntletMistakes(activeUserId),
      fetchGauntletDaysDone(activeUserId, activeEvent.id),
    ]).then(async ([all, mistakes, daysDone]) => {
      const pool = await hydrateGauntletPool(buildMasteryGauntletPool(all, mistakes));
      if (!cancelled) setGauntlet({ key: gauntletKey, dayPools: splitPoolIntoDays(pool, WEEKDAYS), daysDone });
    });
    return () => { cancelled = true; };
  }, [gauntletKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleDismissEventPopup = () => {
    setShowEventPopup(false);
    if (activeEvent && typeof window !== 'undefined') {
      sessionStorage.setItem(`event_popup_shown_${activeEvent.id}`, '1');
    }
  };

  // Fetch claims filtered to the active user
  const fetchMyClaims = async () => {
    if (!activeUserId) return;
    const { data: claimsData } = await supabase
      .from('reward_claims')
      .select('*')
      .eq('app_user_id', activeUserId)
      .order('created_at', { ascending: false });
    if (claimsData) setMyClaims(claimsData);
  };

  const onClaimsChanged = useEffectEvent(() => { fetchMyClaims(); });
  useEffect(() => {
    if (!activeUserId) return;
    let cancelled = false;
    supabase
      .from('reward_claims')
      .select('*')
      .eq('app_user_id', activeUserId)
      .order('created_at', { ascending: false })
      .then(({ data }) => { if (!cancelled && data) setMyClaims(data); });
    return () => { cancelled = true; };
  }, [activeUserId]);

  // Live-refresh claimed rewards so the claimable-hours total updates as
  // soon as an admin marks a reward "supplied" from the Admin Dashboard,
  // without the kid needing to reload the page.
  useEffect(() => {
    if (!activeUserId) return;
    const channel = supabase
      .channel(`reward-claims-${activeUserId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reward_claims', filter: `app_user_id=eq.${activeUserId}` },
        () => onClaimsChanged()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeUserId]);

  const handleClaimReward = async (cost: number, itemName: string, itemKey: string) => {
    if (!data || !activeUserId) return;
    // Guards against a rapid double-click firing two claims before the gold
    // deduction above re-renders — without this, both clicks read the same
    // pre-deduction `data.character_stats.gold` and both pass the balance
    // check, charging gold once (stale-closure double-set) but inserting two
    // reward_claims rows.
    if (claimBusyRef.current) return;
    claimBusyRef.current = true;
    setClaimingKey(itemKey);

    try {
      if (data.character_stats.gold >= cost) {
        const newStats = {
          ...data.character_stats,
          gold: data.character_stats.gold - cost
        };

        const newPurchasedItems = (data.purchased_items || 0) + 1;
        updateStatsAndJournal(newStats, data.journal_logs, newPurchasedItems);
        logAction(activeUserId, data.week_starting_date, 'purchase', `Claimed reward: ${itemName}`, 0, -cost);

        // Insert with user_id so each user's claims are independent
        const { error } = await supabase.from('reward_claims').insert({
          app_user_id: activeUserId,
          item_key: itemKey,
          item_name: itemName,
          cost: cost,
          status: 'pending'
        });

        if (error) {
          console.error("Failed to queue reward:", error);
          alert("Error queuing reward, but gold was deducted. Please tell Tatay!");
        } else {
          playShopPurchase();
          setToast({ show: true, message: `Successfully claimed: ${itemName}!` });
          fetchMyClaims();
        }
      } else {
        const short = cost - data.character_stats.gold;
        alert(`❌ Not enough Gold! You need 🪙 ${short} more gold to claim this.`);
      }
    } finally {
      claimBusyRef.current = false;
      setClaimingKey(null);
    }
  };

  // These memos must sit above every early return so the hook call order
  // stays stable across renders (Rules of Hooks).
  const rawPackageData = data?.package_data;
  const packageData = useMemo(() => {
    return typeof rawPackageData === 'string' && rawPackageData.trim() !== ''
      ? JSON.parse(rawPackageData)
      : (rawPackageData || {});
  }, [rawPackageData]);
  // Main Quest board shows Friday as one auto-built "Weekly Review" quest
  // instead of whatever's stored under Friday — the Monster Arena question
  // pool (which reads `packageData` directly) is left untouched.
  const mainQuestPackageData = useMemo(
    () => ({ ...packageData, Friday: buildWeeklyReviewDay(packageData) }),
    [packageData]
  );
  // Today's Main Quest is done (or there's none today): Baylan's "!" and the guide arrow go away,
  // and the guild masters' "?" light up.
  const questDoneToday = !!data && isQuestDayDone(format(new Date(), 'EEEE'), mainQuestPackageData, data.mastered_quizzes ?? []);
  // With the map as home, finishing today's quest goes back to the map, next to Baylan, who cheers.
  const questDoneAtStart = useRef<boolean | null>(null);
  useEffect(() => {
    if (activeQuest !== null) {
      if (questDoneAtStart.current === null) questDoneAtStart.current = questDoneToday;
      return;
    }
    const wasDone = questDoneAtStart.current;
    questDoneAtStart.current = null;
    if (!newNav || wasDone !== false || !questDoneToday) return;
    goHomeToTown();
    setToast({ show: true, message: "Baylan: Great job! The guild masters have side quests for you now." });
  }, [activeQuest, questDoneToday, newNav, goHomeToTown]);
  const totalQuests = useMemo(
    () => Object.values(mainQuestPackageData).flatMap(subjects => Object.keys(subjects as object)).length,
    [mainQuestPackageData]
  );

  // The weekday whose quest section the board tutorial should spotlight:
  // the first one with quests that aren't all mastered yet. Deliberately NOT
  // "today" — a returning kid can easily have today's section already fully
  // cleared, which would point the spotlight at an empty "✅ Completed" box
  // instead of something actually tappable.
  const openTutorialDayName = useMemo(() => {
    const masteredQuizzes = data?.mastered_quizzes || [];
    for (const day of WEEKDAYS) {
      const daySubjects = mainQuestPackageData[day] || {};
      const subjectKeys = Object.keys(daySubjects);
      if (subjectKeys.length === 0) continue;
      const dayFullyMastered = subjectKeys.every((subjectName) => masteredQuizzes.includes(`${day}_${subjectName}`));
      if (!dayFullyMastered) return day;
    }
    return null;
  }, [mainQuestPackageData, data?.mastered_quizzes]);

  // Post-intro handoff (usage data 2026-10-02): kids finished the training
  // quest, landed on the Board via "Go to the Campaign Map", and 6 of 7
  // stopped there. Instead the training quest's victory button opens this
  // real quest's study notes directly — today's first open one, else the
  // earliest open one this week (weekends have no quests of their own).
  const introFirstQuestKey = useMemo(() => {
    const mastered = data?.mastered_quizzes || [];
    const attempts = (data?.daily_quest_attempts || {}) as Record<string, number>;
    const today = format(new Date(), 'EEEE');
    const days = [today, ...WEEKDAYS.filter(d => d !== today)];
    for (const day of days) {
      const subject = Object.keys(mainQuestPackageData[day] || {}).find(s =>
        !mastered.includes(`${day}_${s}`) && (attempts[`${day}_${s}`] || 0) < MAIN_QUEST_DAILY_ATTEMPT_CAP);
      if (subject) return `${day}_${subject}`;
    }
    return null;
  }, [mainQuestPackageData, data?.mastered_quizzes, data?.daily_quest_attempts]);
  // True while the handed-off quest is open, so the board tutorial doesn't
  // pop its "find an open quest" spotlight over the quest they're already in.
  // Cleared when they leave that quest (ActiveQuestView's setActiveQuest
  // below); the tutorial then runs as normal.
  const [introHandoffQuest, setIntroHandoffQuest] = useState(false);

  // Board-tab first-visit tutorial: real spotlight on real elements instead
  // of an upfront slideshow. Gated by the same server-tracked
  // showOnboarding/handleCompleteOnboarding flag the old OnboardingTour
  // modal used, so it still only auto-shows once per account, ever. The
  // second step only exists when there's an open quest section to point at
  // (openTutorialDayName), and completes itself once a real quest is opened.
  const boardTutorialSteps: TutorialStep[] = useMemo(() => {
    const steps: TutorialStep[] = [{
      id: 'board-welcome',
      title: 'Welcome to Home Base',
      body: "This is your Active Campaign Map — your weekly quests live here. Let's find an open one.",
    }];
    if (openTutorialDayName) {
      steps.push({
        id: 'board-today-quest',
        title: 'Open Quest',
        body: "This is an open quest card. Tap it to open your study notes, then take the quiz for XP and Gold.",
        waitFor: activeQuest !== null,
      });
    }
    return steps;
  }, [openTutorialDayName, activeQuest]);

  const boardTutorial = useTutorialSequence({
    tabKey: 'board',
    active: showOnboarding && activeTab === 'board' && introStart === null && !introHandoffQuest,
    steps: boardTutorialSteps,
    onDone: () => { handleCompleteOnboarding(); },
  });

  // Keeper's Egg: offered after the player's first win (any XP), at the next
  // calm moment on the Board, so it rides the win and lands before they leave
  // (most new kids stop on the Board right after their first win). "Calm" =
  // nothing else open: no quest, intro, tutorial, boss intro or hatch reveal.
  // On a later day, a short scene shows the egg growing (the hatch itself is
  // EggHatchModal). Both wait a moment so they don't pop the instant the
  // Board appears.
  const boardIsCalm = activeTab === 'board' && activeQuest === null && activeEventQuest === null
    && activeBossFight === null && activeGauntletDay === null && introStart === null && !introHandoffQuest
    && !(TUTORIALS_ON && showOnboarding) && !showBossIntro && pendingEggHatches.length === 0 && hasCurio !== null;
  const hasWon = (data?.character_stats?.xp ?? 0) > 0;
  useEffect(() => {
    if (!activeUserId || !boardIsCalm || showKeeperEgg || showKeeperEggReturn || keeperEgg === undefined) return;
    if (keeperEgg === null) {
      if (!hasWon || keeperEggOfferedRef.current) return;
      const t = setTimeout(() => { keeperEggOfferedRef.current = true; setShowKeeperEgg(true); }, 1200);
      return () => clearTimeout(t);
    }
    const utcToday = new Date().toISOString().slice(0, 10); // same day boundary as sync_egg_progress
    const grewToday = keeperEgg.kind === 'keeper' && keeperEgg.status === 'incubating'
      && keeperEgg.last_progress_date === utcToday && keeperEgg.streak_progress >= 2;
    if (!grewToday || hasSeenReturnToday(activeUserId, utcToday)) return;
    const t = setTimeout(() => { markReturnSeen(activeUserId, utcToday); setShowKeeperEggReturn(true); }, 1200);
    return () => clearTimeout(t);
  }, [activeUserId, boardIsCalm, hasWon, keeperEgg, showKeeperEgg, showKeeperEggReturn]);

  // Guilds-tab first-visit tutorial — same spotlight pattern as board's, but
  // gated by localStorage (lib/tutorial.ts) since this tab has no DB column
  // tracking it. Only shows on the guild-picker screen (activeGuild ===
  // null); the second step completes itself once a real guild is entered.
  const guildsTutorialGate = useTabTutorialGate('guilds', activeTab, activeUserId);
  const guildsTutorialSteps: TutorialStep[] = useMemo(() => [
    {
      id: 'guilds-welcome',
      title: 'Side Quest Guilds',
      body: 'Five guilds, five skills — reading, typing, math, logic, and spelling. Playing any of them earns extra XP and Gold.',
    },
    {
      id: 'guilds-first-tile',
      title: 'Pick a Guild',
      body: 'Tap a guild tile to jump in and start playing.',
      waitFor: activeGuild !== null,
    },
  ], [activeGuild]);

  const guildsTutorial = useTutorialSequence({
    tabKey: 'guilds',
    // NOT also gated on `activeGuild === null` — that's exactly the signal
    // step 2's waitFor watches for completion. Gating `active` on it too
    // would flip both `active` and `waitFor` false→derived-from-undefined
    // in the very same render as the real click, so the sequence would see
    // itself deactivate before ever observing waitFor turn true. The
    // picker-only target (guilds-first-tile) naturally vanishes from the
    // DOM once inside a guild anyway, so there's nothing left to spotlight.
    active: guildsTutorialGate.active,
    steps: guildsTutorialSteps,
    onDone: () => { guildsTutorialGate.markDone(); },
  });

  // Journal and To-Do tabs are low-stakes — a single non-blocking pointer,
  // no forced action. Both single-step, so isLast is true immediately and
  // the coachmark shows "Got it!" rather than a real-action gate.
  const journalTutorialGate = useTabTutorialGate('journal', activeTab, activeUserId);
  const journalTutorialSteps: TutorialStep[] = useMemo(() => [{
    id: 'journal-welcome',
    title: 'Guild Journal',
    body: "Reflect on today's run here, then check Player Log below for a full history of everything you've earned.",
  }], []);
  const journalTutorial = useTutorialSequence({
    tabKey: 'journal',
    active: journalTutorialGate.active,
    steps: journalTutorialSteps,
    onDone: () => { journalTutorialGate.markDone(); },
  });

  const todoTutorialGate = useTabTutorialGate('todo', activeTab, activeUserId);
  const todoTutorialSteps: TutorialStep[] = useMemo(() => [{
    id: 'todo-welcome',
    title: 'Daily To-Dos',
    body: 'Clear this checklist each day for bonus Gold — it tracks your journal, quest, guilds, and training map progress.',
  }], []);
  const todoTutorial = useTutorialSequence({
    tabKey: 'todo',
    active: todoTutorialGate.active,
    steps: todoTutorialSteps,
    onDone: () => { todoTutorialGate.markDone(); },
  });

  if (!hydrated) {
    return <LoadingScreen />;
  }

  if (!activeUserId) {
    return <SplashScreen onSelect={handleUserSelect} />;
  }

  if (loading) {
    return <LoadingScreen message="Loading realm..." />;
  }

  if (!data && showingOfflineCopy) {
    return (
      <div className="min-h-screen bg-[#ffffff] text-[#2a1505] flex items-center justify-center p-6">
        <div className="text-center max-w-sm">
          <h1 className="text-2xl font-bold mb-2">📡 You&apos;re offline</h1>
          <p className="text-[#6b4820]">This device hasn&apos;t loaded your progress yet. Connect to the internet once, and next time the realm will open even without a connection.</p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-[#ffffff] text-[#2a1505] flex items-center justify-center">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-2">✨ Great job checking in!</h1>
          <p className="text-[#6b4820]">Your study package for the week is currently being prepared.</p>
        </div>
      </div>
    );
  }

  // Shared by all 5 guild mini-games' onGoldEarned — each was an identical
  // ~15-line inline callback differing only by which guild rendered it, and
  // activeGuild already identifies that from closure.
  const handleGuildGoldEarned = (newStats: CharacterStats, score: GuildSessionScore) => {
    if (!activeGuild) return;
    // Offline: queue it for sync_offline_guild_session (which also records the session, so
    // markGuildSessionToday is skipped) and show the gold straight away.
    if (playingGuildsOffline(activeUserId)) {
      queueGuildSession(activeUserId, {
        guildKey: activeGuild,
        contentWeekId: contentWeekId ?? null,
        questionIds: score.completedIds ?? [],
        questionsAnswered: score.questionsAnswered,
        correctCount: score.correctCount,
        gold: newStats.gold - data.character_stats.gold,
        subclassXp: score.subclassXp ?? 0,
      });
      applyOfflineGuildResult(newStats);
      return;
    }
    void markGuildSessionToday(activeUserId, activeGuild, format(new Date(), 'yyyy-MM-dd'), score);
    updateStatsAndJournal(
      newStats, data.journal_logs,
      data.purchased_items, data.mastery_count, data.honor_grants,
      data.quiz_attempts || {}, data.mastered_quizzes || [],
      data.honor_grants,
      (data.guild_sessions_count || 0) + 1,
      data.monster_battles_won || 0,
      data.sibling_battles_won || 0,
      data.perfect_quizzes || 0
    );
  };

  const currentDayName = format(new Date(), 'EEEE');

  const navBadges = {
    monster: eggBadge,
    board: !!data && (() => {
      const allQuests = Object.entries(data.package_data ?? {}).flatMap(([day, subjects]) =>
        Object.keys(subjects as object).map(sub => `${day}_${sub}`)
      );
      const mastered = new Set(data.mastered_quizzes ?? []);
      return allQuests.some(q => !mastered.has(q));
    })(),
    todo: !checklistClaimedToday,
    journal: !!data && !data.journal_logs?.[new Date().toISOString().slice(0, 10)],
  };
  const navNavigate = (tab: string) => {
    playPageFlip();
    // Curio Arena defaults to the full-screen World Map stage; landing
    // on Team instead keeps the sidebar usable when arriving fresh
    // from the rail. Re-clicking while already there leaves the view alone.
    // The new nav stays beside the map, so Curios opens on the map itself.
    if (tab === 'monster' && activeTab !== 'monster' && !newNav) setGuildInitialView('team');
    setActiveTab(tab);
    setActiveQuest(null);
    setActiveEventQuest(null);
    setActiveBossFight(null);
  };
  const navLogout = async () => {
    // Send this hero's offline play first, so nothing is left waiting for them on a shared
    // device. If it doesn't go, the logout warning already said it stays here.
    if (!isOffline() && countWaiting() > 0) await syncNowRef.current();
    handleSwitchUser();
  };
  const weekLabel = (() => {
    if (!currentSunday) return undefined;
    // SY 2026-2027: continuous week numbers, Week 1 = Sunday June 14 2026.
    const SY_START = new Date('2026-06-14').getTime();
    const weekNum = Math.floor((new Date(currentSunday).getTime() - SY_START) / (7 * 24 * 60 * 60 * 1000)) + 1;
    return weekNum > 0 ? `Week ${weekNum}` : undefined;
  })();
  // Quests, guild runs and boss fights have their own way out; the new nav steps aside.
  const navHidden = activeQuest !== null || activeEventQuest !== null || activeBossFight !== null || activeGauntletDay !== null || activeGuild !== null;
  const markNotificationsReadNow = () => {
    if (!activeUserId) return;
    markNotificationsRead(activeUserId);
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
  };


  // The Curio Arena and its map. With the map as home (new nav) it stays loaded, paused, under the
  // page panels, so coming back to the map is instant and the kid is where they were.
  const monsterGuild = (
    <MonsterGuild
      userId={activeUserId}
      playerLevel={data.character_stats.level}
      currentGold={data.character_stats.gold}
      packageData={packageData}
      weekStartingDate={data.week_starting_date}
      initialView={guildInitialView}
      onBattleWon={(kind) => updateStatsAndJournal(
        data.character_stats, data.journal_logs,
        data.purchased_items, data.mastery_count, data.honor_grants,
        data.quiz_attempts || {}, data.mastered_quizzes || [],
        data.honor_grants,
        data.guild_sessions_count || 0,
        (data.monster_battles_won || 0) + (kind === 'trainer' ? 1 : 0),
        (data.sibling_battles_won || 0) + (kind === 'sibling' ? 1 : 0),
        data.perfect_quizzes || 0,
        (data.dummy_battles_won || 0) + (kind === 'dummy' ? 1 : 0)
      )}
      onGoldAwarded={(amount) => playingMapOffline(activeUserId)
        // Offline (recycler trades on the map): shown now, paid by sync_offline_map.
        ? setCharacterStatsDirect({ ...data.character_stats, gold: data.character_stats.gold + amount })
        : updateStatsAndJournal(
          { ...data.character_stats, gold: data.character_stats.gold + amount },
          data.journal_logs
        )}
      onGoldSynced={setCharacterStatsDirect}
      onProgressSynced={syncCharacterStats}
      onEggBadgeChange={setHasEggReadyCurio}
      eggRefreshSignal={eggRefreshSignal}
      onGraduated={() => bumpCounters({ curios_graduated: 1 })}
      onTutored={() => bumpCounters({ tutor_rerolls: 1 })}
      onTradeConfirmed={() => bumpCounters({ trades_completed: 1 })}
      onLegendaryCaught={() => bumpCounters({ legendaries_caught: 1 })}
      onTatayBattleResult={(won) => bumpCounters(won ? { tatay_battles_won: 1 } : { tatay_battles_lost: 1 })}
      onPlayGuild={(guildKey) => { setActiveTab('guilds'); setActiveGuild(guildKey); }}
      onOpenPage={openTownPage}
      mapHome={newNav ? { questDone: questDoneToday, townRequest, curiosRequest, onPlace: setMapPlace, paused: mapPanelOpen } : undefined}
    />
  );

  return (
    <>
      {showBossIntro && hasCurio && introStart === null && activeUserId && (
        <TermBossIntroForUser
          userId={activeUserId}
          personas={bossProgress.personas}
          // "Face the Forgetting" lands on the board, where the boss select is.
          onFinish={() => { dismissBossIntro(); setActiveTab('board'); setActiveQuest(null); }}
          onSkip={dismissBossIntro}
        />
      )}
      <div className="h-screen flex flex-col">
      {(showingOfflineCopy || !online) && (
        <OfflineBanner
          questsWork={offlinePlayEnabled(activeUserId)}
          waiting={saveStatus.waiting}
        />
      )}
      {offlineSetupFor === activeUserId && online && activeTab === 'board' && !activeQuest && !introStart && !showKeeperEgg && pendingEggHatches.length === 0 && (
        <OfflineLoginSetup userId={activeUserId} onClose={() => setOfflineSetupFor(null)} />
      )}
      {newVersionReady && online && !showingOfflineCopy && activeQuest === null && activeEventQuest === null && activeBossFight === null && activeGauntletDay === null && !introStart && (
        <NewVersionPrompt />
      )}
      <LinkParentBanner />
      <InstallNudge userId={activeUserId} />
      {introStart && data && (
        <FirstCurioIntro
          userId={activeUserId}
          playerName={USERS[activeUserId]?.name ?? ''}
          grade={gradeToNumber(USERS[activeUserId]?.grade)}
          startAt={introStart}
          currentStats={data.character_stats}
          weekStartingDate={data.week_starting_date ?? null}
          onRewards={async (newStats, xpEarned, goldEarned) => {
            // Paid once per account. The training-pending flag is per-device
            // localStorage, so a reload or a second tab could replay the quest
            // (4 accounts were paid twice by 2026-10-11); the log row is the
            // account-wide record. A failed lookup still pays, never blocks.
            const { count } = await supabase
              .from('player_log')
              .select('id', { count: 'exact', head: true })
              .eq('user_id', activeUserId)
              .eq('description', TRAINING_QUEST_LOG);
            if ((count ?? 0) > 0) return;
            // XP/Gold only: every other counter is passed through unchanged
            // (updateStatsAndJournal's defaults), so this is a pure xp/gold delta.
            updateStatsAndJournal(newStats, data.journal_logs);
            logAction(activeUserId, data.week_starting_date, 'quiz', TRAINING_QUEST_LOG, xpEarned, goldEarned);
          }}
          hasFirstQuest={introFirstQuestKey !== null}
          onFinish={(startFirstQuest) => {
            setIntroStart(null);
            if (startFirstQuest && introFirstQuestKey) {
              trackEvent('intro_first_quest_handoff', { quest: introFirstQuestKey });
              setIntroHandoffQuest(true);
              setActiveTab('board');
              setActiveQuest(introFirstQuestKey);
              setQuizPhase('study');
            }
          }}
        />
      )}
      {boardTutorial.step && (
        <TutorialSpotlight
          key={boardTutorial.step.id}
          step={boardTutorial.step}
          stepIndex={boardTutorial.stepIndex}
          totalSteps={boardTutorial.totalSteps}
          isLast={boardTutorial.isLast}
          onNext={boardTutorial.next}
          onSkip={boardTutorial.skip}
          // `waitFor` is the live truthiness of the step's completion
          // condition, which starts false and only flips true right as the
          // hook auto-advances away from this step — checking it directly
          // would always read false while the step is actually showing.
          // Whether the step *has* a waitFor mechanism at all (i.e. requires
          // a real action rather than a Next click) is a structural fact —
          // the key's presence, independent of its current value.
          waitingForAction={boardTutorial.step.waitFor !== undefined}
        />
      )}
      {guildsTutorial.step && (
        <TutorialSpotlight
          key={guildsTutorial.step.id}
          step={guildsTutorial.step}
          stepIndex={guildsTutorial.stepIndex}
          totalSteps={guildsTutorial.totalSteps}
          isLast={guildsTutorial.isLast}
          onNext={guildsTutorial.next}
          onSkip={guildsTutorial.skip}
          waitingForAction={guildsTutorial.step.waitFor !== undefined}
        />
      )}
      {journalTutorial.step && (
        <TutorialSpotlight
          key={journalTutorial.step.id}
          step={journalTutorial.step}
          stepIndex={journalTutorial.stepIndex}
          totalSteps={journalTutorial.totalSteps}
          isLast={journalTutorial.isLast}
          onNext={journalTutorial.next}
          onSkip={journalTutorial.skip}
          waitingForAction={journalTutorial.step.waitFor !== undefined}
        />
      )}
      {todoTutorial.step && (
        <TutorialSpotlight
          key={todoTutorial.step.id}
          step={todoTutorial.step}
          stepIndex={todoTutorial.stepIndex}
          totalSteps={todoTutorial.totalSteps}
          isLast={todoTutorial.isLast}
          onNext={todoTutorial.next}
          onSkip={todoTutorial.skip}
          waitingForAction={todoTutorial.step.waitFor !== undefined}
        />
      )}
      <div className="app-content flex-1 min-h-0 flex flex-col">
        <div className="h-full bg-[#ffffff] text-[#2a1505]">
      {/* Floating nav — fixed-position, no layout impact */}
      {showKeeperEgg && activeUserId && (
        <KeeperEggSequence
          userId={activeUserId}
          onRemindersOn={gold => {
            setToast({ show: true, message: gold ? `Reminders on! +${gold} Gold added to your account!` : 'Reminders on!' });
            if (gold) syncCharacterStats();
          }}
          onDone={openChecklist => {
            setShowKeeperEgg(false);
            if (activeUserId) fetchUserEggs(activeUserId).then(eggs => setKeeperEgg(eggs.find(e => e.kind === 'keeper') ?? null));
            if (openChecklist) setActiveTab('todo');
          }}
        />
      )}
      {showKeeperEggReturn && keeperEgg && (
        <KeeperEggReturn
          element={keeperEgg.element}
          progress={keeperEgg.streak_progress}
          hatchDays={keeperEgg.hatch_days}
          onClose={openChecklist => {
            setShowKeeperEggReturn(false);
            if (openChecklist) setActiveTab('todo');
          }}
        />
      )}
      {pendingEggHatches[0] && (
        <EggHatchModal
          speciesId={pendingEggHatches[0].species_id}
          element={ALL_MONSTERS[pendingEggHatches[0].species_id]?.element || 'fire'}
          quality={pendingEggHatches[0].quality}
          kind={pendingEggHatches[0].kind}
          userId={activeUserId}
          onClose={() => {
            setPendingEggHatches(prev => prev.slice(1));
            setEggRefreshSignal(n => n + 1);
            bumpCounters({ eggs_hatched: 1 });
          }}
          onViewTeam={() => { setGuildInitialView('team'); setActiveTab('monster'); }}
        />
      )}

      {newNav ? (
        <GameNav
          activeTab={activeTab}
          onNavigate={navNavigate}
          // Today's dot is the unclaimed daily bonus only: a dot for "quests left
          // this week" would never clear.
          badges={{ board: navBadges.todo, monster: navBadges.monster, journal: navBadges.journal }}
          hidden={navHidden}
          hud={{
            playerName: (activeUserId ? USERS[activeUserId]?.name : undefined) ?? 'Hero',
            playerGrade: activeUserId ? USERS[activeUserId]?.grade : undefined,
            playerLevel: data?.character_stats.level ?? 1,
            playerXp: data?.character_stats.xp ?? 0,
            playerGold: data?.character_stats.gold ?? 0,
            playerStreak: loginStreak,
            weekLabel,
            notifications,
            onMarkNotificationsRead: markNotificationsReadNow,
          }}
          online={online}
          saveStatus={offlinePlayEnabled(activeUserId) ? { ...saveStatus, online } : undefined}
          onSyncNow={() => void syncNowRef.current()}
          onLogout={navLogout}
          home={{
            place: activeTab === 'monster' && mapPlace ? mapPlace : 'page',
            questDone: questDoneToday,
            onGoTown: goHomeToTown,
            onOpenCurios: openCurios,
          }}
        />
      ) : (
      <SidebarRail
        activeTab={activeTab}
        railBadges={navBadges}
        onNavigate={navNavigate}
        onLogout={navLogout}
        playerName={activeUserId ? USERS[activeUserId]?.name : undefined}
        playerGrade={activeUserId ? USERS[activeUserId]?.grade : undefined}
        playerLevel={data?.character_stats.level}
        playerXp={data?.character_stats.xp}
        playerGold={data?.character_stats.gold}
        playerStreak={loginStreak}
        weekLabel={weekLabel}
        saveStatus={offlinePlayEnabled(activeUserId) ? { ...saveStatus, online } : undefined}
        online={online}
        onSyncNow={() => void syncNowRef.current()}
        notifications={notifications}
        onMarkNotificationsRead={markNotificationsReadNow}
      />
      )}

      {/* Main Content Area */}
      {/* min-w-0 overrides the flex default of min-width:auto — without it,
          this flex item refuses to shrink below its content's natural width,
          so anything inside wider than the available space (long unbroken
          text, etc.) stretches the whole row and forces the page into
          horizontal scroll, especially on narrower landscape viewports. */}
      {/* overflow-x-hidden: min-w-0 above stops this pane from *growing* to
          fit wide content, but doesn't stop that content from still
          visually spilling past this box's edge (overflow-x was left at
          its 'visible' default) — which was still widening the page's
          real scrollable area even though it looked fine. That phantom
          width is why the fixed-position audio rail's `right: 6` (further
          down this file) was resolving off-screen: fixed elements pin to
          the viewport, but only once nothing upstream is still stretching
          it. */}
      <main className="app-main h-full w-full pt-16 lg:pt-24 px-4 lg:px-8 pb-28 lg:pb-12 overflow-y-auto overflow-x-hidden relative bg-white">


        {/* Tab switches from the sidebar rail fade/slide the content area
            instead of snapping — keyed on activeTab only, so in-tab state
            (quest view, quiz phase) doesn't retrigger it. */}
        {newNav && monsterGuild}
        <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          // With the map as home, every page opens as a panel over the map.
          // Baylan's quest board wears the in-game pop-up look (wood header, parchment).
          className={mapPanelOpen ? (baylanBoard ? 'map-home-panel game-panel' : 'map-home-panel') : undefined}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
        >

        {newNav && isNavPage && <NavBackButton onBack={() => setActiveTab(lastMainTabRef.current)} />}

        {/* New nav: Today opens with the day's To-Do as a picture trail to
            the daily bonus chest, then the week's Main Quest board. */}
        {newNav && activeTab === 'board' && activeQuest === null && activeEventQuest === null && activeBossFight === null && activeGauntletDay === null && (
          <>
          <BaylanQuestHeader hasQuestToday={Object.keys(mainQuestPackageData[currentDayName] ?? {}).length > 0} questDone={questDoneToday} onClose={() => setActiveTab('monster')} />
          <div className="max-w-5xl mx-auto pt-3 pb-1">
            <DailyChecklist
              variant="journey"
              online={online}
              userId={activeUserId}
              grade={gradeToNumber(USERS[activeUserId]?.grade)}
              currentSunday={data.week_starting_date}
              currentDayName={currentDayName}
              packageData={mainQuestPackageData}
              journalLogs={data.journal_logs}
              masteredQuizzes={data.mastered_quizzes}
              onGoldAwarded={gold => { applyGoldDelta(gold); setChecklistClaimedToday(true); }}
              onPlayGuild={(guildKey) => { setActiveTab('guilds'); setActiveGuild(guildKey); }}
              onGoToJournal={() => setActiveTab('journal')}
              onGoToMainQuest={() => { setActiveQuest(null); document.querySelector('[data-board-start]')?.scrollIntoView({ behavior: 'smooth' }); }}
              onGoToTrainingMap={() => setActiveTab('monster')}
              onCountChange={handleTodoCountChange}
              activeEvent={activeEvent}
              eventClaimed={eventClaimed}
              eventQuests={eventQuests}
              eventProgress={eventProgress}
              gauntletDaysDone={gauntletDaysDone}
              onGoToEvent={() => { setActiveQuest(null); }}
            />
          </div>
          </>
        )}

        {/* --- TAB A: QUEST BOARD --- */}
        {newNav && <div data-board-start aria-hidden />}
        {/* Ask only after the kid has played once — a cold ask before
            they care about anything in the game is the one most likely
            to get a permanent "Block". */}
        {activeTab === 'board' && activeQuest === null && activeEventQuest === null && activeBossFight === null && activeGauntletDay === null
          && (data.character_stats?.xp ?? 0) > 0 && (
          <div className="px-3 pt-3">
            <PushOptInCard
              owner={{ kind: 'app_user', id: activeUserId }}
              onEnabled={gold => {
                setToast({
                  show: true,
                  message: gold ? `Alerts on! +${gold} Gold added to your account!` : 'Alerts on!',
                });
                // The bonus is granted server-side; refresh the cached gold.
                if (gold) syncCharacterStats();
              }}
            />
          </div>
        )}
        {activeTab === 'board' && activeQuest === null && activeEventQuest === null && activeBossFight === null && activeGauntletDay === null && (
          <BoardMapView
            activeUserId={activeUserId}
            loginStreak={loginStreak}
            totalQuests={totalQuests}
            masteredQuizzes={data.mastered_quizzes}
            dailyQuestAttempts={data.daily_quest_attempts}
            dashReferralKey={dashReferralKey}
            activeEvent={activeEvent}
            eventClaimed={eventClaimed}
            claimedMonsterId={claimedMonsterId}
            onViewClaimedInCompendium={() => { setGuildInitialView('compendium'); setActiveTab('monster'); }}
            eventQuests={eventQuests}
            eventProgress={eventProgress}
            onEnterEventQuest={(questId) => {
              setActiveEventQuest(questId);
              // Same fix as the board-quest entry point — show the notes
              // first, not the ready-confirm screen, so the read-timer
              // actually engages.
              setEventQuizPhase('study');
            }}
            bossEventActive={bossEventActive}
            bossGradeLevel={bossGradeLevel}
            bossTerm={CURRENT_TERM}
            bossPersonas={bossProgress.personas}
            bossDefeated={bossProgress.defeated}
            bossPoolCounts={bossProgress.poolCounts}
            bossSealedCurio={bossProgress.sealedCurio}
            bossSealedCurioClaimed={bossProgress.sealedCurioClaimed}
            bossEndsAt={bossProgress.endsAt}
            onChallengeBoss={(subject) => setActiveBossFight(subject)}
            onClaimSealedCurio={async () => {
              // The Term Boss reward gets the same new-curio reveal (and team offer) as any catch.
              const ok = await bossProgress.claimSealedCurio();
              if (ok && bossProgress.sealedCurio) setRevealEventMonster(bossProgress.sealedCurio.monsterId);
              return ok;
            }}
            onReplayBossStory={() => setShowBossIntro(true)}
            currentDayName={currentDayName}
            weekStartingDate={data.week_starting_date}
            mainQuestPackageData={mainQuestPackageData}
            gauntletDayPools={gauntletDayPools}
            gauntletDaysDone={gauntletDaysDone}
            onEnterGauntletDay={(day) => setActiveGauntletDay(day)}
            // Only while the board tutorial can actually run: openTutorialDayName is set on almost
            // every day (any unfinished quest), and the board keeps its classic look for it, which
            // hid the Term exam Trial board from everyone.
            openTutorialDayName={TUTORIALS_ON && showOnboarding ? openTutorialDayName : null}
            onEnterQuest={(questKey) => {
              setActiveQuest(questKey);
              // Land on the notes screen first, not the "ready" confirm
              // screen — that's what was letting kids skip straight past
              // the summary without the read-timer ever engaging.
              setQuizPhase('study');
            }}
          />
        )}

        {/* --- ACTIVE QUEST VIEW --- */}
        {activeTab === 'board' && activeQuest !== null && (
          <ActiveQuestView
            activeUserId={activeUserId}
            activeQuest={activeQuest}
            mainQuestPackageData={mainQuestPackageData}
            quizPhase={quizPhase}
            setQuizPhase={setQuizPhase}
            setActiveQuest={(quest) => {
              setActiveQuest(quest);
              if (quest === null) setIntroHandoffQuest(false);
            }}
            studyReadRemaining={studyReadRemaining}
            data={data}
            todayStr={todayStr}
            contentWeekId={contentWeekId}
            updateStatsAndJournal={updateStatsAndJournal}
            bumpDailyQuestAttempt={bumpDailyQuestAttempt}
            applyOfflineQuestResult={applyOfflineQuestResult}
          />
        )}

        {/* --- ACTIVE EVENT QUEST VIEW --- */}
        {activeTab === 'board' && activeEventQuest !== null && activeEvent && (
          <ActiveEventQuestView
            activeUserId={activeUserId}
            activeEvent={activeEvent}
            eventQuests={eventQuests}
            activeEventQuest={activeEventQuest}
            eventQuizPhase={eventQuizPhase}
            setEventQuizPhase={setEventQuizPhase}
            setActiveEventQuest={setActiveEventQuest}
            eventStudyReadRemaining={eventStudyReadRemaining}
            data={data}
            updateStatsAndJournal={updateStatsAndJournal}
            eventProgress={eventProgress}
            setEventProgress={setEventProgress}
            setEventClaimed={setEventClaimed}
            setRevealEventMonster={setRevealEventMonster}
          />
        )}

        {/* --- ACTIVE BOSS FIGHT VIEW --- */}
        {activeTab === 'board' && activeBossFight !== null && (
          <ActiveBossFightView
            activeUserId={activeUserId}
            bossGradeLevel={bossGradeLevel}
            activeBossFight={activeBossFight}
            bossDefeated={bossProgress.defeated}
            personas={bossProgress.personas}
            onExit={(defeated) => {
              setActiveBossFight(null);
              if (defeated) bossProgress.refresh();
            }}
          />
        )}

        {/* --- ACTIVE TOPIC MASTERY GAUNTLET VIEW --- */}
        {activeTab === 'board' && activeGauntletDay !== null && activeEvent && (
          <ActiveGauntletDayView
            activeUserId={activeUserId}
            activeEvent={activeEvent}
            activeGauntletDay={activeGauntletDay}
            gauntletDayPools={gauntletDayPools}
            weekStartingDate={data.week_starting_date}
            setActiveGauntletDay={setActiveGauntletDay}
            setGauntletDaysDone={setGauntletDaysDone}
            setRevealEventMonster={setRevealEventMonster}
            loadEventData={loadEventData}
          />
        )}

        {/* --- TAB B: REWARDS VAULT / SHOP --- */}
        {activeTab === 'vault' && (
          <VaultTab
            activeUserId={activeUserId}
            showCrown={USERS[activeUserId].showCrown}
            characterStats={data.character_stats}
            onSpendGold={setCharacterStatsDirect}
            onThemeChange={handleThemeChange}
            handleClaimReward={handleClaimReward}
            claimingKey={claimingKey}
            myClaims={myClaims}
          />
        )}

        {activeTab === 'vault' && <VaultKeeperNpc key={vaultGreetKey} />}
        {shopPopup && (
          <ShopPopup
            userId={activeUserId}
            currentStats={data.character_stats}
            onSpendGold={setCharacterStatsDirect}
            onThemeChange={handleThemeChange}
            onClose={() => setShopPopup(false)}
          />
        )}
        {wardrobePopup && (
          <WardrobePopup
            userId={activeUserId}
            currentStats={data.character_stats}
            onSpendGold={setCharacterStatsDirect}
            onClose={() => setWardrobePopup(false)}
          />
        )}

        {/* --- TAB: SIDE QUEST GUILDS --- */}
        {activeTab === 'guilds' && (
          <GuildsTab
            activeGuild={activeGuild}
            setActiveGuild={setActiveGuild}
            guildProfile={guildProfile}
            activeUserId={activeUserId}
            weekStartingDate={data.week_starting_date}
            characterStats={data.character_stats}
            onGuildGoldEarned={handleGuildGoldEarned}
          />
        )}

        {/* --- TAB: BONUS QUESTS (SEC packs) --- */}
        {activeTab === 'bonus_quests' && (
          <BonusQuestsTab
            userId={activeUserId}
            weekStartingDate={data.week_starting_date}
            onRewardEarned={() => syncCharacterStats()}
          />
        )}

        {/* --- TAB: JOURNAL --- */}
        {activeTab === 'journal' && (
          <JournalTab
            activeUserId={activeUserId}
            journalLogs={data.journal_logs}
            characterStats={data.character_stats}
            weekStartingDate={data.week_starting_date}
            onSave={updateStatsAndJournal}
          />
        )}

        {/* --- TAB: TO-DO --- */}
        {activeTab === 'todo' && (
          <TodoTab
            activeUserId={activeUserId}
            weekStartingDate={data.week_starting_date}
            currentDayName={currentDayName}
            mainQuestPackageData={mainQuestPackageData}
            journalLogs={data.journal_logs}
            masteredQuizzes={data.mastered_quizzes}
            applyGoldDelta={applyGoldDelta}
            todoCount={todoCount}
            onTodoCountChange={handleTodoCountChange}
            setActiveTab={setActiveTab}
            setActiveGuild={setActiveGuild}
            setActiveQuest={setActiveQuest}
            activeEvent={activeEvent}
            eventClaimed={eventClaimed}
            eventQuests={eventQuests}
            eventProgress={eventProgress}
            gauntletDaysDone={gauntletDaysDone}
          />
        )}

        {/* --- TAB: PROFILE --- */}
        {activeTab === 'profile' && (
          <ProfileTab
            activeUserId={activeUserId}
            data={data}
            currentDayName={currentDayName}
            onNavigateToProfile={() => setActiveTab('profile')}
          />
        )}

        {/* --- TAB: ADMIN --- */}

        {/* With the map as home the Curio Expert lives in town instead of greeting every visit. */}
        {activeTab === 'monster' && !newNav && <CurioExpertNpc key={curioGreetKey} />}

        {/* With the map as home it stays loaded under every page (monsterGuild above). */}
        {!newNav && activeTab === 'monster' && monsterGuild}

        {/* --- TAB: CODEX --- */}
        {activeTab === 'codex' && <CodexPanel />}

        </motion.div>
        </AnimatePresence>

        <AchievementToast
          userId={activeUserId}
          newlyUnlocked={newlyUnlocked}
          onDismissAll={clearNotifications}
        />
        <Toast
          message={toast.message}
          show={toast.show}
          onClose={() => setToast({ show: false, message: '' })}
        />
        {showEventPopup && activeEvent && (
          <EventAnnouncementPopup event={activeEvent} onDismiss={handleDismissEventPopup} />
        )}
        {revealEventMonster && ALL_MONSTERS[revealEventMonster] && activeUserId && (
          <CurioRevealModal
            monster={ALL_MONSTERS[revealEventMonster]}
            userId={activeUserId}
            playerLevel={data?.character_stats?.level}
            onClose={() => setRevealEventMonster(null)}
          />
        )}

        {/* Floating utility rail removed — music/sfx moved into nav drawer */}
      </main>
    </div>
      </div>
      </div>
    </>
  );
}
