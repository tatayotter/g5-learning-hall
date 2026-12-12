'use client';
// Full-screen "you got a new curio" reveal — fired the first time a species
// is ever added to a player's collection (wild catch, guild companion grant,
// event reward or the Term Boss reward), never for a duplicate/already-owned species.
// A face-down card lands and flips over to show the new curio's card
// (components/curio/NewCardReveal.tsx), then it's introduced.
//
// New curios land on the bench (user_caught_monsters). When the caller passes
// playerLevel, the reveal ends with "Put it on your team?": an open slot takes it
// straight away; a full team shows the team so the player picks one to swap out
// (that one goes to the bench, nothing is lost). "Keep on bench" skips it.
import { useEffect, useState } from 'react';
import { ALL_MONSTERS, MonsterDef, getUnlockedMonsterSlots } from '@/lib/monsterConfig';
import { QualityTier } from '@/lib/curioQuality';
import { playCurioCaught, playPageFlip } from '@/lib/sounds';
import { supabase } from '@/lib/supabase';
import { isOffline } from '@/lib/offlineSnapshot';
import { NEEDS_CONNECTION_MESSAGE } from '@/lib/offlineReads';
import { fetchSubclassProfile, SubclassProfile } from '@/lib/guildEngine';
import { getOwnedCurioDisplay } from '@/components/dashboard/board/CurioTrainingPicker';
import { promoteCaughtToTeam } from '@/lib/curioTeam';
import CelebrationOverlay from '@/components/CelebrationOverlay';
import GameButton from '@/components/GameButton';
import MiniCurioCard from '@/components/monster/MiniCurioCard';
import { getCurioPower } from '@/lib/curioPower';
import { CurioEventFrame, CurioIdentity, TEXT_SHADOW } from '@/components/curio/CurioEventKit';
import NewCardReveal from '@/components/curio/NewCardReveal';
import type { CaughtMonster } from '@/components/monster/types';

interface CurioRevealModalProps {
  monster: MonsterDef;
  userId: string;
  level?: number;           // a wild catch's level and quality, for its card
  quality?: QualityTier;
  playerLevel?: number;     // turns on the "Put it on your team?" step (slots unlock by level)
  onTeamChanged?: () => void; // after the new curio joins the team, so the caller can reload
  onClose: () => void;
}

interface TeamRow {
  id: string;
  monster_id: string;
  monster_level: number;
  quality: QualityTier;
  slot: number;
  graduation_tier: number | null;
  nickname: string | null;
}

interface TeamInfo {
  caught: CaughtMonster;
  team: TeamRow[];
  profile: SubclassProfile | null;
}

export default function CurioRevealModal({ monster, userId, level, quality, playerLevel, onTeamChanged, onClose }: CurioRevealModalProps) {
  const [burst, setBurst] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [info, setInfo] = useState<TeamInfo | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);

  const unlockedSlots = playerLevel === undefined ? 0 : getUnlockedMonsterSlots(playerLevel);

  useEffect(() => { playCurioCaught(); }, []);

  // Find the new curio's bench row and the current team. No row (offline, or it already
  // joined the team) just leaves the plain "Awesome!" ending.
  useEffect(() => {
    if (unlockedSlots === 0 || isOffline()) return;
    let cancelled = false;
    (async () => {
      const [caughtRes, teamRes, profile] = await Promise.all([
        supabase.from('user_caught_monsters').select('*')
          .eq('user_id', userId).eq('monster_id', monster.id)
          .order('caught_at', { ascending: false }).limit(1).maybeSingle(),
        supabase.from('user_monsters')
          .select('id, monster_id, monster_level, quality, slot, graduation_tier, nickname')
          .eq('user_id', userId).not('slot', 'is', null).order('slot'),
        fetchSubclassProfile(userId),
      ]);
      if (cancelled || caughtRes.error || !caughtRes.data || teamRes.error) return;
      setInfo({ caught: caughtRes.data as CaughtMonster, team: (teamRes.data ?? []) as TeamRow[], profile });
    })();
    return () => { cancelled = true; };
  }, [userId, monster.id, unlockedSlots]);

  const close = () => { playPageFlip(); onClose(); };

  const joinSlot = async (slot: number) => {
    if (!info || busy) return;
    if (isOffline()) { setMessage(NEEDS_CONNECTION_MESSAGE); return; }
    setBusy(true);
    setMessage(null);
    const ok = await promoteCaughtToTeam(userId, info.caught, slot);
    setBusy(false);
    if (!ok) { setMessage('That did not work. Try again in a moment.'); return; }
    setJoined(true);
    onTeamChanged?.();
  };

  const putOnTeam = () => {
    if (!info) return;
    const taken = new Set(info.team.map(t => t.slot));
    const open = Array.from({ length: unlockedSlots }, (_, i) => i + 1).find(s => !taken.has(s));
    if (open !== undefined) void joinSlot(open);
    else setPicking(true);
  };

  const teamDisplay = (row: TeamRow): MonsterDef | undefined =>
    getOwnedCurioDisplay(row.monster_id, row.graduation_tier, info?.profile ?? null) ?? ALL_MONSTERS[row.monster_id];

  return (
    <>
      <CelebrationOverlay userId={userId} trigger={burst} type="curio" />
      <CurioEventFrame title="New Curio!" zClass="z-[95]" onBackdropClick={busy ? undefined : close}>
        {/* Confetti as the card turns over, not before. */}
        <NewCardReveal def={monster} level={level} quality={quality} onFlip={() => { setBurst(true); setFlipped(true); }} />
        <div className={`space-y-3 mt-1 ${flipped ? 'ce-rise' : 'invisible'}`}>
          <CurioIdentity def={monster} lead="You found" quality={quality} />

          {joined ? (
            <>
              <p className="text-[#f5f0e8] text-sm font-bold leading-snug" style={TEXT_SHADOW}>
                {monster.name} joined your team!
              </p>
              <GameButton variant="quest" onClick={close} className="w-full" style={{ fontSize: 15 }}>
                Awesome!
              </GameButton>
            </>
          ) : picking && info ? (
            <>
              <p className="text-[#f5f0e8] text-xs leading-snug" style={TEXT_SHADOW}>
                Your team is full. Tap one to swap out. It goes to your bench, so you keep it.
              </p>
              <div className="grid grid-cols-3 gap-2">
                {info.team.filter(t => t.slot <= unlockedSlots).map(row => {
                  const def = teamDisplay(row);
                  if (!def) return null;
                  return (
                    <button
                      key={row.id}
                      onClick={() => joinSlot(row.slot)}
                      disabled={busy}
                      className="pt-2 text-left btn-tactile disabled:opacity-60"
                      aria-label={`Swap out ${row.nickname || def.name}`}
                    >
                      <MiniCurioCard
                        def={def}
                        name={row.nickname ?? undefined}
                        level={row.monster_level}
                        quality={row.quality}
                        power={getCurioPower(def, row.monster_level, row.quality)}
                        tag={`Slot ${row.slot}`}
                      />
                    </button>
                  );
                })}
              </div>
              {message && <p className="text-[11px] leading-snug text-[#fca5a5]">{message}</p>}
              <button onClick={close} disabled={busy} className="w-full text-[#f5f0e8] text-sm font-bold underline underline-offset-2 py-1" style={TEXT_SHADOW}>
                Keep it on my bench
              </button>
            </>
          ) : info ? (
            <>
              <p className="text-[#f5f0e8] text-xs leading-snug" style={TEXT_SHADOW}>
                Put it on your team to train it in battles?
              </p>
              {message && <p className="text-[11px] leading-snug text-[#fca5a5]">{message}</p>}
              <GameButton variant="quest" onClick={putOnTeam} disabled={busy} className="w-full" style={{ fontSize: 15 }}>
                {busy ? 'Adding...' : 'Put it on my team'}
              </GameButton>
              <button onClick={close} disabled={busy} className="w-full text-[#f5f0e8] text-sm font-bold underline underline-offset-2 py-1" style={TEXT_SHADOW}>
                Keep it on my bench
              </button>
            </>
          ) : (
            <>
              <p className="text-[#f5f0e8] text-xs leading-snug" style={TEXT_SHADOW}>
                It&apos;s in your collection now. Put it in your team to train it in battles.
              </p>
              <GameButton variant="quest" onClick={onClose} className="w-full" style={{ fontSize: 15 }}>
                Awesome!
              </GameButton>
            </>
          )}
        </div>
      </CurioEventFrame>
    </>
  );
}
