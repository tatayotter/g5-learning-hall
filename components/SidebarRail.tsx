// components/SidebarRail.tsx
'use client';

import { useState, useEffect, useRef, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Nail, woodTextureStyle } from '@/components/battle/MonsterHpPanel';
import GameButton, { questButtonDropShadow, questButtonFontFamily, questButtonLetterSpacing, questTextShadowStyle, questTextStyle } from '@/components/GameButton';
import NotificationInbox from '@/components/NotificationInbox';
import type { PlayerNotification } from '@/lib/referral';
import { playPageFlip } from '@/lib/sounds';
import SoundSettings from '@/components/SoundSettings';
import { flyExp, flyGold } from '@/components/game/flyGold';
import CelebrationOverlay from '@/components/CelebrationOverlay';

export function useIsLandscape() {
  const [isLandscape, setIsLandscape] = useState(false);
  useEffect(() => {
    const check = () => setIsLandscape(window.innerWidth > window.innerHeight);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);
  return isLandscape;
}

export function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const check = () => setIsDesktop(window.innerWidth >= 1024);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);
  return isDesktop;
}

export type RailTabId = 'board' | 'monster' | 'guilds' | 'bonus_quests' | 'vault' | 'codex' | 'journal' | 'todo' | 'profile';

interface RailItem {
  icon: string;
  label: string;
  target: RailTabId;
}

const RAIL_ITEMS: RailItem[] = [
  { icon: '/main ui/mainquest.png',   label: 'Main Quest',   target: 'board' },
  { icon: '/main ui/todo.png',        label: 'To-Do',        target: 'todo' },
  { icon: '/main ui/curioarena.png',  label: 'Curio Arena',  target: 'monster' },
  { icon: '/main ui/journal.png',     label: 'Journal',      target: 'journal' },
  { icon: '/main ui/sidequest.png',   label: 'Side Quests',  target: 'guilds' },
  { icon: '/main ui/bonusquest.png',  label: 'Bonus Quests', target: 'bonus_quests' },
  { icon: '/main ui/rewardvault.png', label: 'Reward Vault', target: 'vault' },
  { icon: '/main ui/codex.png',       label: 'Codex',        target: 'codex' },
  { icon: '/main ui/profile.png',     label: 'Profile',      target: 'profile' },
];

interface SidebarRailProps {
  activeTab: string;
  onNavigate: (tab: RailTabId) => void;
  // May return a promise (Dashboard syncs the hero's offline play first); the dialog waits.
  onLogout: () => void | Promise<void>;
  // Logging out needs the server to log anyone back in, unless they can log in offline on
  // this device (lib/deviceHeroes.ts); the confirmation says so.
  online?: boolean;
  // Small notification dot on a rail icon — currently only used by Curio
  // Arena for an egg-ready-to-claim curio, a stalled egg, or an unrevealed
  // hatch (see docs/curio-egg-mechanism-design.md). Keyed by RailTabId so
  // other tabs could reuse it later without a new prop.
  railBadges?: Partial<Record<RailTabId, boolean>>;
  // HUD stat bar
  playerName?: string;
  playerGrade?: string;
  playerLevel?: number;
  playerXp?: number;      // XP within current level (remainder after level-up)
  playerGold?: number;
  playerStreak?: number;  // login streak days, from get_daily_checklist_streak (see Dashboard.tsx's loginStreak)
  weekLabel?: string;     // e.g. "Week 10"
  // Notification bell — now permanently docked in the HUD instead of a
  // separate floating button, so it's always reachable regardless of unread
  // count (2026-09-04 HUD restyle). Defaults to an empty inbox so the bell
  // still renders (just badge-less) if a caller doesn't wire it up.
  notifications?: PlayerNotification[];
  onMarkNotificationsRead?: () => void;
  // Offline play only (lib/offlineQuests.ts): how much is saved on the device and not yet on
  // the server, shown in the menu with a Sync now button, and on the logout confirmation.
  saveStatus?: SaveStatus;
  onSyncNow?: () => void;
}

export interface SaveStatus {
  waiting: number;
  syncing: boolean;
  online: boolean;
  // The last sync attempt left something queued while online.
  failed: boolean;
  lastSyncedAt: number | null;
}

// Written for Grade 5 players: "internet" and "your account" rather than online/offline/sync.
const waitingLabel = (n: number) => `${n} ${n === 1 ? 'thing' : 'things'}`;

// Everything is saved on the device as it happens, so there's nothing for a "save" to do; what
// can fail is getting it to the server. This row says where the player's progress is, and
// Sync now sends what's waiting straight away instead of on the next automatic try.
export function SaveStatusRow({ status, onSyncNow }: { status: SaveStatus; onSyncNow?: () => void }) {
  const { waiting, syncing, online, failed, lastSyncedAt } = status;
  // "Synced N min ago" moves on while the menu stays open.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);
  const syncedAgo = (() => {
    if (!lastSyncedAt) return null;
    const mins = Math.floor((Math.max(now, lastSyncedAt) - lastSyncedAt) / 60000);
    return mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : new Date(lastSyncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  })();

  let icon: string, title: string, detail: string, tone: string;
  if (syncing) {
    icon = '🔄'; title = 'Saving to your account…'; detail = 'Hang on a sec!'; tone = 'text-sky-700';
  } else if (!online && waiting > 0) {
    icon = '📱'; title = 'Saved here for now'; detail = `${waitingLabel(waiting)} will save to your account when the internet is back.`; tone = 'text-amber-700';
  } else if (!online) {
    icon = '📡'; title = 'No internet'; detail = "Keep playing! We'll keep it safe here."; tone = 'text-stone-600';
  } else if (waiting > 0) {
    icon = failed ? '⚠️' : '⏳'; title = failed ? 'Not saved yet' : `${waitingLabel(waiting)} waiting to save`;
    detail = failed ? 'Tap Save now to try again.' : 'Tap Save now!'; tone = failed ? 'text-red-700' : 'text-amber-700';
  } else {
    icon = '✅'; title = 'Everything is saved!'; detail = syncedAgo ? `Last saved ${syncedAgo}` : 'All up to date'; tone = 'text-emerald-700';
  }
  const canSync = online && !syncing;

  return (
    <div role="status" aria-live="polite" className="flex items-center gap-3 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2">
      <span aria-hidden className={`text-xl leading-none${syncing ? ' animate-spin' : ''}`}>{icon}</span>
      <div className="flex-1 min-w-0">
        <p className={`text-xs font-bold leading-tight ${tone}`}>{title}</p>
        <p className="text-[10px] text-stone-500 leading-tight mt-0.5">{detail}</p>
        {waiting > 0 && !syncing && (
          <p className="text-[10px] text-stone-500 leading-tight mt-0.5">Don&apos;t delete the app until this is saved!</p>
        )}
      </div>
      <button
        type="button"
        disabled={!canSync}
        onClick={() => { playPageFlip(); onSyncNow?.(); }}
        className="shrink-0 rounded-lg border-2 border-[#4a2f18] bg-[#f5c542] px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide text-[#2a1505] transition-all duration-150 ease-out hover:-translate-y-0.5 active:translate-y-0 active:scale-95 disabled:cursor-not-allowed disabled:border-stone-300 disabled:bg-stone-200 disabled:text-stone-400 disabled:hover:translate-y-0"
      >
        {syncing ? 'Saving…' : 'Save now'}
      </button>
    </div>
  );
}

// Player name label — reuses the GameButton quest variant's Bungee/stroke/
// shadow text treatment (same one used by the nav drawer's "Navigation"
// heading and the battle HP card's name label) instead of plain bold text,
// so the HUD's most personal element (the hero's own name) gets the game's
// signature outlined-title look (2026-09-04).
function HudName({ children, size }: { children: string; size: number }) {
  return (
    <span className="shrink-0" style={{ fontFamily: questButtonFontFamily, letterSpacing: questButtonLetterSpacing, fontSize: size }}>
      <span style={{ position: 'relative', display: 'inline-block' }}>
        <span aria-hidden style={questTextShadowStyle}>{children}</span>
        <span style={questTextStyle}>{children}</span>
      </span>
    </span>
  );
}

// Stat "chip" — a small pill with a colored ring, used for the HUD's gold
// and streak readouts so they read as distinct game stats (like a coin
// counter) instead of bare colored text floating on the bar. Kept as its
// own tiny component rather than a shared class string since the ring color
// varies per stat (gold vs. streak-orange).
function HudChip({ icon, iconSrc, value, ring, text, small, testId }: { icon?: string; iconSrc?: string; value: string; ring: string; text: string; small: boolean; testId?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 font-bold leading-none shrink-0 bg-[#2b1a10]/80 ${small ? 'text-xs px-1.5 py-1' : 'text-sm px-2 py-1'}`}
      style={{ border: 'var(--px, 2px) solid #3e1f1d', boxShadow: `inset 0 0 0 1px ${ring}` }}
      data-testid={testId}
    >
      {iconSrc
        ? <img src={iconSrc} alt="" className={small ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
        : <span aria-hidden>{icon}</span>}
      <span style={{ color: text, fontFamily: questButtonFontFamily, fontWeight: 400 }}>{value}</span>
    </span>
  );
}

// Compass icon — pixel-art compass with MENU label, supplied as a static
// asset at /compass-menu.png. Drop the file into public/ to activate it.
function CompassIcon({ large = false }: { large?: boolean }) {
  // 80px mobile / 96px desktop — industry standard for floating menu buttons.
  return (
    <img src="/compass-menu.png" alt="" aria-hidden="true" className={large ? 'w-24 h-24 object-contain' : 'w-20 h-20 object-contain'} />
  );
}


export interface TopHudProps {
  isDesktop: boolean;
  isLandscape: boolean;
  playerName: string;
  playerGrade?: string;
  playerLevel: number;
  playerXp: number;
  playerGold: number;
  playerStreak: number;
  weekLabel?: string;
  notifications: PlayerNotification[];
  onMarkNotificationsRead?: () => void;
  // The new navigation's desktop sidebar sits left of the bar, and its Menu
  // button sits first in it on phones and tablets.
  left?: number;
  leading?: ReactNode;
}

// The top stat bar, shared by this compass nav and the new five-tab nav
// (components/nav/GameNav.tsx).
export function TopHud({ isDesktop, isLandscape, playerName, playerGrade, playerLevel, playerXp, playerGold, playerStreak, weekLabel, notifications, onMarkNotificationsRead, left = 0, leading }: TopHudProps) {
  // Gold coming in flies into the counter (components/game/flyGold.ts). Not on the first load,
  // a change of player, or the first few seconds while the saved numbers catch up.
  const goldSeen = useRef<{ who: string; gold: number; since: number } | null>(null);
  useEffect(() => {
    const seen = goldSeen.current;
    const now = Date.now();
    if (!seen || seen.who !== playerName) { goldSeen.current = { who: playerName, gold: playerGold, since: now }; return; }
    if (playerGold > seen.gold && now - seen.since > 4000) flyGold(playerGold - seen.gold);
    seen.gold = playerGold;
  }, [playerGold, playerName]);
  // A level-up also gets a banner under the bar for a few seconds (it doesn't block play).
  const [levelUp, setLevelUp] = useState<{ level: number; key: number } | null>(null);
  useEffect(() => {
    if (!levelUp) return;
    const t = setTimeout(() => setLevelUp(null), 3200);
    return () => clearTimeout(t);
  }, [levelUp]);
  // EXP and level-ups the same way, as stars into the level badge.
  const expSeen = useRef<{ who: string; level: number; xp: number; since: number } | null>(null);
  useEffect(() => {
    const seen = expSeen.current;
    const now = Date.now();
    if (!seen || seen.who !== playerName) { expSeen.current = { who: playerName, level: playerLevel, xp: playerXp, since: now }; return; }
    if (now - seen.since > 4000) {
      if (playerLevel > seen.level) { flyExp(playerXp, true); setLevelUp({ level: playerLevel, key: now }); }
      else if (playerLevel === seen.level && playerXp > seen.xp) flyExp(playerXp - seen.xp);
    }
    seen.level = playerLevel; seen.xp = playerXp;
  }, [playerLevel, playerXp, playerName]);
  const xpCap = 500 + playerLevel * 100;
  const xpPct = Math.min(100, Math.round((playerXp / xpCap) * 100));
  return (
    <>
    {/* Full-width HUD stat bar — pinned to the top.
        Deliberately dark regardless of the shell's light/dark theme (a
        persistent overlay bar, same category as a modal scrim) — colors
        below are hardcoded to today's dark-shell values rather than the
        bg-black/text-white/bg-white/NN tokens, so this bar doesn't go
        illegible if the base theme ever flips again. See
        docs/STYLE_GUIDE.md. A thin gold edge + glow (2026-09-04 restyle)
        replaces the old plain white/10 border so it reads as a gilded
        banner rather than a flat translucent strip, and the fill now
        reuses the same wood-grain texture as MonsterHpPanel/the nav
        drawer frame instead of a flat dark tint — a dark scrim layer
        is mixed into the background on top of the grain so the white/
        amber stat text stays legible over the wood. The bar itself
        stays pointer-events-none (it's a display overlay, clicks pass
        through to the game underneath) — only the docked bell opts
        back into pointer-events-auto. */}
    <div className={`app-top-hud fixed top-0 right-0 z-[79] select-none pointer-events-none font-display
      flex items-center gap-3
      ${isDesktop ? 'px-8 pt-1.5 pb-2' : 'px-4 pt-1 pb-1.5'}`}
      style={{
        left,
        boxShadow: 'inset 0 calc(var(--px, 2px) * -1) 0 #8e6a3a, 0 2px 8px -1px rgba(0,0,0,0.5)',
        borderBottom: 'var(--px, 2px) solid #3e1f1d',
        backgroundImage: `linear-gradient(rgba(10,8,7,0.3), rgba(10,8,7,0.3)), ${woodTextureStyle.backgroundImage}`,
      }}>
      {leading && <div className="pointer-events-auto shrink-0 -my-1">{leading}</div>}
      <HudName size={isDesktop ? 16 : 13}>{playerName}</HudName>
      <div className={`w-px bg-[#ffffff]/20 shrink-0 ${isDesktop ? 'h-5' : 'h-4'}`} />
      <span data-testid="hud-level" className={`inline-block text-amber-400 leading-none shrink-0 ${isDesktop ? 'text-sm' : 'text-xs'}`} style={{ fontFamily: questButtonFontFamily, fontWeight: 400 }}>Lv.{playerLevel}</span>
      <HudChip testId="hud-gold" iconSrc="/icons/rewards/gold_coin.svg" value={playerGold.toLocaleString()} ring="#d4a017" text="#f5c542" small={!isDesktop} />
      <HudChip iconSrc="/icons/streakicon.png" value={String(playerStreak)} ring="#ea580c" text="#fb923c" small={!isDesktop} />
      {/* Grade/week only fit alongside everything else once there's
          real room to spare (desktop, or landscape phones/tablets) —
          dropped on narrow portrait so the bar stays one line
          (2026-09-04: was previously a second row on portrait). */}
      {(isDesktop || isLandscape) && (
        <>
          <div className={`w-px bg-[#ffffff]/20 shrink-0 ${isDesktop ? 'h-5' : 'h-4'}`} />
          {playerGrade && <span className={`text-[#8a7c66] font-bold leading-none tracking-wide uppercase shrink-0 ${isDesktop ? 'text-sm' : 'text-xs'}`}>{playerGrade}</span>}
          {weekLabel && <span className={`text-[#a89c86] font-bold leading-none tracking-wide uppercase shrink-0 ${isDesktop ? 'text-sm' : 'text-xs'}`}>{weekLabel}</span>}
        </>
      )}
      <div className="flex-1" />
      <div className="pointer-events-auto shrink-0">
        <NotificationInbox notifications={notifications} onMarkRead={() => onMarkNotificationsRead?.()} />
      </div>

      {/* XP bar — full-width, pinned to the HUD's own bottom edge
          (2026-09-05: was a small inline segment next to "Lv.N";
          moved here so it reads as the bar's own progress meter
          rather than a cramped stat). */}
      <div className="absolute bottom-0 left-0 right-0 h-1 bg-[#0a0807]/90 overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-amber-500 to-[#f5c542]"
          style={{ width: `${xpPct}%`, boxShadow: '0 0 6px 1px rgba(245,197,66,0.55)' }}
        />
      </div>
    </div>
    {/* Level up! A banner drops in under the bar, with the celebration sparks. */}
    <AnimatePresence>
      {levelUp && (
        <motion.div
          key={levelUp.key}
          className="fixed z-[121] pointer-events-none select-none"
          style={{ left: '50%', top: isDesktop ? 64 : 52 }}
          initial={{ opacity: 0, y: -24, x: '-50%', scale: 0.8 }}
          animate={{ opacity: 1, y: 0, x: '-50%', scale: 1 }}
          exit={{ opacity: 0, y: -16, x: '-50%' }}
          transition={{ type: 'spring', stiffness: 380, damping: 22 }}
          data-testid="level-up-banner"
        >
          <div className="relative flex items-center gap-3 rounded-2xl border-2 border-[#4a2f18] px-5 py-2.5" style={{ ...woodTextureStyle, boxShadow: '0 0 0 var(--px, 2px) #8e6a3a, 0 0 0 calc(var(--px, 2px) * 2) #3e1f1d, 0 8px 24px rgba(0,0,0,.5)' }}>
            <Nail className="top-1.5 left-1.5" />
            <Nail className="top-1.5 right-1.5" />
            <div className="text-center" style={{ fontFamily: questButtonFontFamily, letterSpacing: questButtonLetterSpacing }}>
              <span className="block text-[22px] leading-none" style={{ position: 'relative' }}>
                <span aria-hidden style={questTextShadowStyle}>Level up!</span>
                <span style={{ ...questTextStyle, color: '#f5c542' }}>Level up!</span>
              </span>
              <span className="block mt-1 text-[13px] text-[#fde68a] leading-none" style={{ fontFamily: 'var(--font-inter), sans-serif', fontWeight: 800, letterSpacing: 'normal' }}>
                You are now Level {levelUp.level}
              </span>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
    {levelUp && <CelebrationOverlay key={levelUp.key} userId={playerName} trigger type="levelup" />}
    </>
  );
}

// "Log out of this hero?" with the no-internet and unsaved-play warnings,
// shared with the new five-tab nav (components/nav/GameNav.tsx).
export function LogoutConfirmDialog({ open, online, saveStatus, onCancel, onLogout }: { open: boolean; online: boolean; saveStatus?: SaveStatus; onCancel: () => void; onLogout: () => void | Promise<void> }) {
  const [loggingOut, setLoggingOut] = useState(false);
  return (
    <>
    {/* ── Logout confirmation dialog ───────────────────────────────────── */}
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-[#0a0807]/70 z-[80] flex items-center justify-center p-6"
        >
          {/* Same wood-plank + gold trim + corner-nail frame as the other
              game popups (DuplicateCatchModal etc.). */}
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="relative border-2 border-[#4a2f18] rounded-2xl p-6 w-full max-w-xs text-center"
            style={{ boxShadow: `0 0 0 var(--px, 2px) #8e6a3a, 0 0 0 calc(var(--px, 2px) * 2) #3e1f1d, ${questButtonDropShadow}`, ...woodTextureStyle }}
          >
            <Nail className="top-2 left-2" />
            <Nail className="top-2 right-2" />
            <Nail className="bottom-2 left-2" />
            <Nail className="bottom-2 right-2" />
            <p className="text-[#ffffff] font-bold text-lg mb-1" style={{ textShadow: '0 1px 2px rgba(0,0,0,0.9)' }}>Log out of this hero?</p>
            <p className="text-[#e8d0a0] text-xs mb-5">You&apos;ll return to the hero select screen.</p>
            {!online && (
              <p role="alert" className="-mt-3 mb-5 rounded-lg bg-[#0a0807]/50 px-3 py-2 text-xs font-bold text-[#f5c542]">
                No internet! Until it&apos;s back, only heroes who&apos;ve played here before can log in.
              </p>
            )}
            {saveStatus && saveStatus.waiting > 0 && (
              <p role="alert" className="-mt-3 mb-5 rounded-lg bg-[#0a0807]/50 px-3 py-2 text-xs font-bold text-[#f5c542]">
                {waitingLabel(saveStatus.waiting)} you played {saveStatus.waiting === 1 ? "isn't" : "aren't"} saved to your account yet. Don&apos;t worry, {saveStatus.waiting === 1 ? "it's" : "they're"} safe here and will save the next time you log in on this device.
              </p>
            )}
            <div className="flex gap-3" style={{ fontSize: 14 }}>
              <GameButton variant="quest" color="#57534e" className="flex-1" disabled={loggingOut} onClick={onCancel}>
                Cancel
              </GameButton>
              <GameButton
                variant="quest"
                color="#dc2626"
                className="flex-1"
                disabled={loggingOut}
                onClick={async () => {
                  setLoggingOut(true);
                  try { await onLogout(); } finally { setLoggingOut(false); onCancel(); }
                }}
              >
                {loggingOut ? 'Saving…' : 'Logout'}
              </GameButton>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
    </>
  );
}

export default function SidebarRail({
  activeTab,
  onNavigate,
  onLogout,
  railBadges,
  playerName = 'Hero',
  playerGrade,
  playerLevel = 1,
  playerXp = 0,
  playerGold = 0,
  playerStreak = 0,
  weekLabel,
  notifications = [],
  onMarkNotificationsRead,
  saveStatus,
  onSyncNow,
  online = true,
}: SidebarRailProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const isLandscape = useIsLandscape();
  const isDesktop = useIsDesktop();

  return (
    <>
      {/* ── Floating nav trigger ─────────────────────────────────────────────
          Portrait: fixed bottom-center (thumb-friendly, both hands reach it).
          Landscape: shifts to left-middle via .nav-fab media query in
          globals.css — mirrors where the old sidebar rail lived so muscle
          memory transfers for existing users.                              */}
      {/* Hidden when menu is open — compass re-renders on the sheet edge */}
      {!isOpen && (
        <>
          {/* Floating compass trigger — sits above the stat bar */}
          <button
            onClick={() => { playPageFlip(); setIsOpen(true); }}
            className="nav-fab flex items-center justify-center
              hover:-translate-y-1 hover:drop-shadow-lg
              active:translate-y-0 active:scale-95
              transition-all duration-150 ease-out"
            title="Menu"
            aria-label="Open navigation menu"
          >
            <CompassIcon large={isDesktop} />
          </button>

          <TopHud
            isDesktop={isDesktop}
            isLandscape={isLandscape}
            playerName={playerName}
            playerGrade={playerGrade}
            playerLevel={playerLevel}
            playerXp={playerXp}
            playerGold={playerGold}
            playerStreak={playerStreak}
            weekLabel={weekLabel}
            notifications={notifications}
            onMarkNotificationsRead={onMarkNotificationsRead}
          />
        </>
      )}

      {/* ── Full-screen overlay nav menu ─────────────────────────────────── */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className={`fixed inset-0 bg-[#0a0807]/50 z-[90] flex ${isLandscape ? 'items-stretch justify-start' : 'items-end justify-center'}`}
            onClick={() => setIsOpen(false)}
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
              {/* Gold nails, top corners only — the bottom edge either runs
                  off the bottom sheet or sits under the compass trigger in
                  the landscape drawer, so nails there wouldn't read (2026-08-29). */}
              <Nail className="top-2 left-2" />
              <Nail className="top-2 right-2" />
              {/* Compass — bottom-sheet: top edge center / drawer: right edge middle */}
              <button
                onClick={() => { playPageFlip(); setIsOpen(false); }}
                className={`absolute z-10 active:scale-95 transition-all duration-150 ease-out
                  ${isLandscape
                    ? 'bottom-6 -right-10 hover:opacity-80'
                    : '-top-10 left-1/2 -translate-x-1/2 hover:-translate-y-1 hover:drop-shadow-lg'
                  }`}
                aria-label="Close menu"
              >
                <CompassIcon large={isDesktop} />
              </button>

              {/* "Navigation" label — same Bungee/stroke/shadow text treatment
                  as the quest GameButton's label (2026-08-29), in quest gold
                  instead of the button's white. */}
              <div className={`${isLandscape ? 'mb-3 text-left' : 'mb-5 text-center'}`}>
                <span className="text-xl" style={{ fontFamily: questButtonFontFamily, letterSpacing: questButtonLetterSpacing }}>
                  <span style={{ position: 'relative', display: 'inline-block' }}>
                    <span aria-hidden style={questTextShadowStyle}>Navigation</span>
                    <span style={{ ...questTextStyle, color: '#f5c542' }}>Navigation</span>
                  </span>
                </span>
              </div>

              {/* Nav grid — 3 cols portrait, 4 cols landscape (2 rows, no scroll) */}
              <div className={`grid gap-2 ${isLandscape ? 'grid-cols-4' : 'grid-cols-3'}`}>
                {RAIL_ITEMS.map((item) => {
                  const isActive = activeTab === item.target;
                  return (
                    <button
                      key={item.label}
                      onClick={() => { onNavigate(item.target); setIsOpen(false); }}
                      className={`relative flex flex-col items-center gap-1.5 ${isLandscape ? 'p-2' : 'p-4'} rounded-2xl border transition-all duration-150 ease-out
                        hover:-translate-y-1 hover:drop-shadow-md active:translate-y-0 active:scale-95
                        border-transparent`}
                    >
                      <span className="relative w-14 h-14 flex items-center justify-center shrink-0">
                        <img src={item.icon} alt="" className={`w-14 h-14 object-contain${isActive ? ' nav-icon-active' : ''}`} />
                        {railBadges?.[item.target] && (
                          <img src="/icons/red_alert.png" alt="" className="absolute -top-2 -right-2 w-6 h-6 object-contain animate-pulse pointer-events-none" />
                        )}
                      </span>
                      <span className="text-[9px] font-bold uppercase tracking-wide text-gray-500 text-center leading-tight">
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Save status, volume sliders, then logout */}
              <div className="mt-4 pt-4 border-t border-stone-200 flex flex-col gap-2">
                {saveStatus && <SaveStatusRow status={saveStatus} onSyncNow={onSyncNow} />}
                <SoundSettings />
                <button
                  onClick={() => { playPageFlip(); setIsOpen(false); setConfirmingLogout(true); }}
                  className="self-start flex items-center gap-2 py-2 px-2 rounded-xl transition-all duration-150 ease-out hover:-translate-y-1 hover:drop-shadow-md active:translate-y-0 active:scale-95"
                >
                  <img src="/main ui/logout.png" alt="" className="w-8 h-8 object-contain" />
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Logout</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <LogoutConfirmDialog
        open={confirmingLogout}
        online={online}
        saveStatus={saveStatus}
        onCancel={() => setConfirmingLogout(false)}
        onLogout={onLogout}
      />
    </>
  );
}
