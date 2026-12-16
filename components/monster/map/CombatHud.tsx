'use client';
// components/monster/map/CombatHud.tsx
// Map combat, step 1 (preview only, ?blots): the kid's HP and MP bars, the team's faces (tap one
// to make it the leader wisp that fights), the attack on/off switch (off saves MP) and the
// "too tired" pop-up after a knock-out. The fights themselves run in lib/phaserMap/blots.ts.
// Hard-edged, flat pixel frames to match the sprites (Rowil: the smooth GUI didn't fit).
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MapHudContext } from '@/components/MapStage';
import { MonsterImage } from '@/components/battle/shared';
import GamePopup from '@/components/game/GamePopup';
import { ELEMENT_COLOR } from '@/lib/regions';
import { SPECIAL_MP, SPECIAL_CD, SPECIAL_NAME, SPECIAL_TIP } from '@/lib/mapCombat';
import type { CombatHud as HudState } from '@/lib/phaserMap/blots';
import type { MonsterDef, Element } from '@/lib/monsterConfig';
import { INK_PER_JAR, REWRITE_COST } from '@/lib/mapInk';

export interface CombatTeamFace {
  id: string;
  name: string;
  element: Element;
  level: number;
  monster?: MonsterDef;
}

/** How long a new leader has to wait before the next swap. */
export const SWAP_COOLDOWN_MS = 3000;
/** The knock-out pop-up picks "Wake up in Inkwell Town" by itself after this long. */
const KO_AUTO_S = 20;

const FRAME = '#120b05';
const PANEL = '#2a1d10';

function Bar({ value, max, fill, back, label }: { value: number; max: number; fill: string; back: string; label: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-6 text-[10px] font-bold text-[#ffe9b8] tracking-wide">{label}</span>
      <div className="relative h-3 w-28 sm:w-36" style={{ background: back, boxShadow: `0 0 0 2px ${FRAME}` }}>
        <div className="absolute inset-y-0 left-0 transition-[width] duration-150" style={{ width: `${pct}%`, background: fill }} />
        <div className="absolute inset-x-0 top-0 h-[3px]" style={{ background: 'rgba(255,255,255,.22)', width: `${pct}%` }} />
      </div>
      <span className="text-[10px] font-bold text-[#ffe9b8] tabular-nums w-14">{value}/{max}</span>
    </div>
  );
}

// A little pixel sword, drawn square by square (12 x 12).
const SWORD = ['..........WW', '.........WLW', '........WLW.', '.......WLW..', '......WLW...', '..G..WLW....', '..GG.LW.....', '...GGW......', '...BGG......', '..BB..GG....', '.BB.........', 'BB..........'];
const SWORD_COL: Record<string, string> = { W: '#e8eef6', L: '#9aa8bc', G: '#e0a030', B: '#7a4a20' };
// A little pixel ink jar (10 x 12): glass, cork, and ink up to `fill` (0-1).
const JAR = ['...CCCC...', '...CCCC...', '..GGGGGG..', '...G..G...', '..G....G..', '.G......G.', '.G......G.', '.G......G.', '.G......G.', '.G......G.', '..G....G..', '...GGGG...'];
export function InkJarIcon({ fill, size = 22, glow = false }: { fill: number; size?: number; glow?: boolean }) {
  const inside = [5, 6, 7, 8, 9, 10];
  const top = 11 - Math.round(Math.max(0, Math.min(1, fill)) * inside.length);
  return (
    <svg viewBox="0 0 10 12" width={size} height={size * 1.2} shapeRendering="crispEdges" aria-hidden style={glow ? { filter: 'drop-shadow(0 0 3px #b48cff)' } : undefined}>
      {JAR.flatMap((row, y) => [...row].map((ch, x) => {
        if (ch === 'C') return <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#a87a48" />;
        if (ch === 'G') return <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#cfe4ee" />;
        const wide = y >= 4 && y <= 10 && x > (y === 4 || y === 10 ? 2 : 1) && x < (y === 4 || y === 10 ? 7 : 8);
        if (wide && y > top) return <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={y === top + 1 ? '#8a5ae0' : '#4a2a8a'} />;
        if (wide) return <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="rgba(160,200,220,.18)" />;
        return null;
      }))}
    </svg>
  );
}

function SwordIcon({ off }: { off: boolean }) {
  return (
    <svg viewBox="0 0 12 12" width={24} height={24} shapeRendering="crispEdges" style={off ? { filter: 'grayscale(1) brightness(.6)' } : undefined} aria-hidden>
      {SWORD.flatMap((row, y) => [...row].map((ch, x) => (SWORD_COL[ch] ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={SWORD_COL[ch]} /> : null)))}
    </svg>
  );
}

function PixelButton({ onClick, children, title, className = '', style }: { onClick: () => void; children: ReactNode; title: string; className?: string; style?: React.CSSProperties }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      className={`pointer-events-auto select-none active:translate-y-px ${className}`}
      style={{ background: PANEL, boxShadow: `0 0 0 2px ${FRAME}, inset 0 -3px 0 rgba(0,0,0,.35)`, ...style }}
    >
      {children}
    </button>
  );
}

export default function CombatHud({
  hud, team, leader, onPickLeader, swapAt, attacksOn, onToggleAttacks, onSpecial, knockedOut, onWake, onTestKnockOut,
  ink, inkNote, scrolls, onRewrite,
}: {
  hud: HudState | null;
  team: CombatTeamFace[];
  leader: number;
  onPickLeader: (i: number) => void;
  /** When the leader last changed (ms, Date.now()), for the cooldown sweep. */
  swapAt: number;
  attacksOn: boolean;
  onToggleAttacks: () => void;
  /** The leader's special (the button, or R on a keyboard). */
  onSpecial: () => void;
  knockedOut: boolean;
  onWake: () => void;
  /** Preview builds: fall down on purpose, to check the knock-out. */
  onTestKnockOut?: () => void;
  /** Ink in the map jar (0-30), and a short note under it ("Bag full!"). */
  ink: number;
  inkNote?: string | null;
  /** Rewrite Scrolls in the bag (null while it loads), and using one on the knock-out pop-up. */
  scrolls: number | null;
  onRewrite: () => void;
}) {
  const hudBottom = useContext(MapHudContext);

  // Q switches attacks on and off (desktop), like the playground.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === 'q' || e.key === 'Q') onToggleAttacks();
      if (e.key === 'r' || e.key === 'R') onSpecial();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onToggleAttacks, onSpecial]);

  // The leader-swap cooldown, ticking down on every face but the leader's.
  const [now, setNow] = useState(() => Date.now());
  const coolLeft = Math.min(SWAP_COOLDOWN_MS, Math.max(0, SWAP_COOLDOWN_MS - (now - swapAt)));
  useEffect(() => {
    if (coolLeft <= 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(id);
  }, [coolLeft, swapAt]);

  if (typeof document === 'undefined') return null;
  const lowHp = hud && hud.hp > 0 && hud.hp / hud.maxHp < 0.25;
  const lead = team[leader];

  return createPortal(
    <>
      {/* HP and MP, top left under the top bar. */}
      {hud && (
        <div className="fixed z-[80] left-[calc(env(safe-area-inset-left,0px)+8px)] pointer-events-none px-2 py-1.5 flex flex-col gap-1.5"
          style={{ top: (hudBottom || 64) + 8, background: 'rgba(18,11,5,.72)', boxShadow: `0 0 0 2px ${FRAME}` }}
          data-testid="combat-bars">
          <Bar label="HP" value={hud.hp} max={hud.maxHp} fill={lowHp ? '#e0442e' : '#5ec04a'} back="#3a1712" />
          <Bar label="MP" value={hud.mp} max={hud.maxMp} fill="#4a9ae8" back="#121f3a" />
          <div className="flex items-center gap-1.5" data-testid="combat-ink" title="Pop Blots to fill your ink jar. A full jar goes in your bag.">
            <span className="w-6 flex justify-center"><InkJarIcon fill={ink / INK_PER_JAR} size={12} glow={ink >= INK_PER_JAR} /></span>
            <div className="relative h-2 w-28 sm:w-36" style={{ background: '#1e1230', boxShadow: `0 0 0 2px ${FRAME}` }}>
              <div className="absolute inset-y-0 left-0 transition-[width] duration-300" style={{ width: `${(ink / INK_PER_JAR) * 100}%`, background: '#8a5ae0' }} />
            </div>
            <span className="text-[10px] font-bold text-[#e2d4ff] tabular-nums w-14">{Math.floor(ink)}/{INK_PER_JAR}</span>
          </div>
          {inkNote && <span className="text-[10px] font-bold text-[#e2d4ff]">{inkNote}</span>}
          {hud.sleeping && <span className="text-[10px] font-bold text-[#bcd4ff]">Your leader is sleepy. Zzz…</span>}
        </div>
      )}

      {/* The team's faces, just above the menu compass: tap one to make it the leader. */}
      {!knockedOut && team.length > 0 && (
        <div className="fixed z-[80] left-1/2 -translate-x-1/2 bottom-[calc(env(safe-area-inset-bottom,0px)+112px)] lg:bottom-[104px] [@media(max-height:500px)]:bottom-2 pointer-events-none flex items-end gap-2"
          data-testid="combat-team">
          {team.map((c, i) => {
            const isLead = i === leader;
            const col = ELEMENT_COLOR[c.element]?.text ?? '#ffe9b8';
            const cooling = !isLead && coolLeft > 0;
            return (
              <PixelButton
                key={c.id}
                title={isLead ? `${c.name} is leading` : `Make ${c.name} the leader`}
                onClick={() => { if (!isLead && !cooling) onPickLeader(i); }}
                className={`relative flex flex-col items-center ${isLead ? '-translate-y-2' : ''}`}
                style={{
                  width: isLead ? 50 : 42, height: isLead ? 50 : 42,
                  boxShadow: isLead
                    ? `0 0 0 2px ${FRAME}, 0 0 0 4px #ffd34a, 0 0 0 6px ${FRAME}`
                    : `0 0 0 2px ${FRAME}, inset 0 -3px 0 ${col}`,
                }}
              >
                <MonsterImage monster={c.monster} className="w-full h-full object-contain p-0.5" emojiClassName="text-xl" />
                <span className="absolute -bottom-1 right-0 text-[9px] font-bold px-0.5 leading-tight" style={{ background: FRAME, color: col }}>{c.level}</span>
                {isLead && (
                  <span className="absolute -top-3 left-1/2 -translate-x-1/2 text-[8px] font-bold px-1 leading-tight whitespace-nowrap" style={{ background: '#ffd34a', color: FRAME, boxShadow: `0 0 0 1px ${FRAME}` }}>
                    {hud?.sleeping ? 'Zzz' : 'Leader'}
                  </span>
                )}
                {cooling && (
                  <span className="absolute inset-0 pointer-events-none" style={{ background: 'rgba(10,8,7,.6)', clipPath: `inset(${100 - (coolLeft / SWAP_COOLDOWN_MS) * 100}% 0 0 0)` }} />
                )}
              </PixelButton>
            );
          })}
          <div className="flex flex-col gap-2 ml-1">
            {lead && <SpecialButton el={lead.element} hud={hud} onCast={onSpecial} />}
            <PixelButton
              title={attacksOn ? 'Attacks on (Q): tap to rest and save MP' : 'Attacks off (Q): tap to fight again'}
              onClick={onToggleAttacks}
              className="w-11 h-12 flex flex-col items-center justify-center gap-0.5"
              style={attacksOn ? undefined : { background: '#3a3430' }}
            >
              <SwordIcon off={!attacksOn} />
              <span className="text-[9px] font-bold px-1 leading-tight" style={attacksOn ? { background: '#3fae4a', color: '#0d2a10' } : { background: '#8a2a22', color: '#ffd9d2' }}>
                {attacksOn ? 'ON' : 'OFF'}
              </span>
            </PixelButton>
          </div>
          {onTestKnockOut && (
            <PixelButton title="Test knock-out (preview only)" onClick={onTestKnockOut} className="w-11 h-12 text-[9px] font-bold text-[#ffd9d2] leading-tight" style={{ background: '#5a1f1a' }}>
              Test<br />KO
            </PixelButton>
          )}
        </div>
      )}

      {/* Low HP: a red glow round the screen edge. */}
      {lowHp && <div className="fixed inset-0 z-[79] pointer-events-none" style={{ boxShadow: 'inset 0 0 60px 10px rgba(224,48,32,.45)' }} />}

      {knockedOut && <KnockOutPopup onWake={onWake} scrolls={scrolls} onRewrite={onRewrite} ink={ink} />}
    </>,
    document.body,
  );
}

// "Too tired!": wake up in Inkwell Town (free, picked by itself after 20 seconds; the map jar's
// ink spills) or use a Rewrite Scroll to get up right here with the ink kept.
function KnockOutPopup({ onWake, scrolls, onRewrite, ink }: { onWake: () => void; scrolls: number | null; onRewrite: () => void; ink: number }) {
  const [left, setLeft] = useState(KO_AUTO_S);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  useEffect(() => {
    const started = Date.now();
    let done = false;
    const id = window.setInterval(() => {
      const l = Math.max(0, KO_AUTO_S - Math.floor((Date.now() - started) / 1000));
      setLeft(l);
      if (l <= 0 && !done && !busyRef.current) { done = true; window.clearInterval(id); onWake(); }
    }, 250);
    return () => window.clearInterval(id);
  }, [onWake]);
  const have = scrolls ?? 0;
  return (
    <GamePopup
      title="Too tired!"
      subtitle="The Blots got you this time."
      onClose={onWake}
      testId="combat-ko"
      footer={
        <div className="flex flex-col gap-2.5">
          <button type="button" disabled={have < 1 || busy}
            onClick={() => { busyRef.current = true; setBusy(true); onRewrite(); }}
            className="w-full py-2.5 font-bold flex items-center justify-center gap-2 disabled:opacity-60"
            style={{ background: have > 0 ? '#e8c45a' : '#b8a890', color: '#2a1505', boxShadow: `0 0 0 2px ${FRAME}, inset 0 -3px 0 rgba(0,0,0,.25)` }}
            data-testid="combat-rewrite">
            <img src="/items/rewrite_scroll.png" alt="" className="w-6 h-6" style={{ imageRendering: 'pixelated' }} />
            {have > 0 ? `Use a Rewrite Scroll (you have ${have})` : 'No Rewrite Scrolls'}
          </button>
          <button type="button" onClick={onWake} className="w-full py-2.5 font-bold text-[#0d2a10]" style={{ background: '#5ec04a', boxShadow: `0 0 0 2px ${FRAME}, inset 0 -3px 0 rgba(0,0,0,.25)` }}>
            Wake up in Inkwell Town ({left})
          </button>
        </div>
      }
    >
      <p className="text-sm text-[#3a2a18]">
        A Rewrite Scroll gets you up right here with full HP.
        {have < 1 && <> Buy one in the Shop for {REWRITE_COST} gold.</>}
      </p>
      <p className="text-sm text-[#3a2a18] mt-1.5">
        Waking in Inkwell Town is free{ink > 0 ? ', but your ink jar spills' : ''}. You keep everything in your bag.
      </p>
    </GamePopup>
  );
}

// The leader's special: its skill icon, the MP it costs, and the rest time after use.
function SpecialButton({ el, hud, onCast }: { el: Element; hud: HudState | null; onCast: () => void }) {
  const cool = hud?.specialCool ?? 0;
  const noMp = !hud || hud.mp < SPECIAL_MP;
  const off = cool > 0 || noMp || !!hud?.specialBusy;
  const col = ELEMENT_COLOR[el]?.text ?? '#ffe9b8';
  return (
    <PixelButton
      title={`${SPECIAL_NAME[el]} (R): ${SPECIAL_TIP[el]}. Costs ${SPECIAL_MP} MP.`}
      onClick={onCast}
      className="relative w-12 h-12"
      style={{ background: '#1c140c', boxShadow: `0 0 0 2px ${FRAME}, 0 0 0 4px ${off ? '#5a4a3a' : col}, 0 0 0 6px ${FRAME}`, filter: noMp && !cool ? 'saturate(.35) brightness(.7)' : undefined }}
    >
      <img src={`/skills/${el}.png`} alt="" className="absolute inset-0.5 w-[calc(100%-4px)] h-[calc(100%-4px)]" style={{ imageRendering: 'pixelated' }} />
      {cool > 0 && (
        <span className="absolute inset-0 flex items-center justify-center text-base font-bold text-white"
          style={{ background: `linear-gradient(to top, rgba(14,9,4,.72) ${(cool / SPECIAL_CD) * 100}%, transparent 0)`, textShadow: '2px 2px 0 #000' }}>
          {Math.ceil(cool / 1000)}
        </span>
      )}
      <span className="absolute -right-1.5 -bottom-1.5 text-[10px] font-bold px-0.5 leading-tight" style={{ background: '#2a1505', color: '#9ad8ff', boxShadow: `0 0 0 2px ${FRAME}` }}>
        {SPECIAL_MP}<span className="text-[8px]"> MP</span>
      </span>
    </PixelButton>
  );
}
