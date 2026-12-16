'use client';
// The Kitchen's Ink Kettle (map combat step 3, preview only, ?blots): ink jars from the map brew
// here for 8 hours (one at a time, 3 a day, the server's clock), then a brewed jar is poured with
// one right answer for 100 curio EXP (lib/mapInk.ts, pour_ink_jar). A wrong answer keeps the jar.
import { useEffect, useRef, useState } from 'react';
import { BattleQuestionModal, type BattleQuestion, type GradeResult } from '@/components/battle/shared';
import GameButton from '@/components/GameButton';
import {
  BREWS_PER_DAY, BREW_HOURS, INK_BAG_MAX, POUR_EXP, collectInkBrew, getMapInk, pourInkJar, startInkBrew, type MapInk,
} from '@/lib/mapInk';

const pixel = { imageRendering: 'pixelated' as const };

function timeLeft(ms: number) {
  const m = Math.max(0, Math.ceil(ms / 60000));
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return `${m}m`;
}

export default function InkKettle({ userId, offline, questions, gradingUserId, onAnswered, pouring, setPouring, onPoured, onSay }: {
  userId: string;
  offline: boolean;
  questions: BattleQuestion[];
  gradingUserId: string;
  onAnswered: (answered: BattleQuestion[]) => void;
  pouring: boolean;
  setPouring: (on: boolean) => void;
  /** A jar was poured: give the team its EXP. */
  onPoured: (exp: number) => void;
  /** Close the Kitchen with a message over the map (and icons into the bag). */
  onSay: (say: string, fly?: string[]) => void;
}) {
  const [ink, setInk] = useState<MapInk | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const entryId = useRef<string>(crypto.randomUUID());
  const lastStatus = useRef<string | null>(null);

  useEffect(() => {
    if (offline) return;
    let gone = false;
    void getMapInk(userId).then(r => { if (r && !gone) setInk(r); });
    return () => { gone = true; };
  }, [userId, offline]);
  useEffect(() => {
    if (!ink?.brewing) return;
    const id = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [ink?.brewing]);

  if (offline || !ink) return null;

  if (pouring) {
    const grade = async (q: BattleQuestion, selected: string): Promise<GradeResult> => {
      const res = await pourInkJar(userId, q.id, selected, entryId.current);
      if (!res) return { correct: false, correctAnswer: null, failed: true };
      entryId.current = crypto.randomUUID();
      lastStatus.current = res.status;
      setInk(res);
      return { correct: !!res.correct, correctAnswer: res.correct_answer ?? null };
    };
    return (
      <BattleQuestionModal
        questions={questions}
        count={1}
        embedded={true}
        gradingUserId={gradingUserId}
        gradeOverride={grade}
        onComplete={(_n, answered) => {
          onAnswered(answered);
          setPouring(false);
          const st = lastStatus.current;
          lastStatus.current = null;
          if (st === 'poured') { onPoured(POUR_EXP); onSay(`The ink swirls into your team! +${POUR_EXP} EXP`); }
          else if (st === 'wrong') onSay('Not quite! Your ink jar is safe. Try again.');
          else onSay("That didn't work. Try again!");
        }}
      />
    );
  }

  const readyAt = ink.ready_at ? new Date(ink.ready_at).getTime() : 0;
  const ready = ink.brewing && readyAt <= now;
  const act = async (fn: () => Promise<(MapInk & { status: string }) | null>, done: (s: string) => void) => {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    if (r) { setInk(r); done(r.status); } else onSay("That didn't work. Try again!");
  };
  const brew = () => act(() => startInkBrew(userId), s => {
    if (s === 'brewing') onSay(`Your ink is brewing! Come back in ${BREW_HOURS} hours.`);
    else if (s === 'day_limit') onSay(`The kettle can brew ${BREWS_PER_DAY} jars a day. Come back tomorrow!`);
    else if (s === 'busy') onSay('The kettle is already brewing.');
    else if (s === 'no_jar') onSay('Pop Blots on the map to fill an ink jar first.');
  });
  const take = () => act(() => collectInkBrew(userId), s => {
    if (s === 'collected') onSay('Your brewed ink jar is ready to pour!', ['/items/ink_jar_brewed.png']);
    else if (s === 'not_ready') onSay('Still brewing. Come back soon!');
  });

  return (
    <div className="rounded-xl border-2 border-[#6a4aa0] bg-[#f3ecff] px-2.5 py-2 mb-2.5" data-testid="ink-kettle">
      <div className="flex items-center gap-2">
        <div className="relative w-10 h-10 flex-shrink-0">
          <img src={ink.brewing ? '/items/ink_jar_brewed.png' : '/items/ink_jar.png'} alt="" className={`w-10 h-10 ${ink.brewing && !ready ? 'animate-pulse' : ''}`} style={pixel} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-[#2a1505] leading-tight">Ink Kettle</p>
          <p className="text-[11px] text-[#4a3470] leading-tight">
            {ready ? 'A jar is done brewing!'
              : ink.brewing ? `Brewing… ready in ${timeLeft(readyAt - now)}`
              : `Brews an ink jar in ${BREW_HOURS} hours. ${ink.brews_left} of ${BREWS_PER_DAY} brews left today.`}
          </p>
          <p className="text-[11px] font-bold text-[#4a3470] leading-tight mt-0.5">
            Ink jars: {ink.unbrewed}/{INK_BAG_MAX} · Brewed: {ink.brewed}
          </p>
        </div>
      </div>
      <div className="flex gap-2 mt-2">
        {ready ? (
          <GameButton variant="quest" color="#7c3aed" disabled={busy} onClick={take} className="flex-1" style={{ fontSize: 12 }} data-testid="ink-take">
            Take it out
          </GameButton>
        ) : (
          <GameButton variant="quest" color={!ink.brewing && ink.unbrewed > 0 && ink.brews_left > 0 ? '#7c3aed' : '#57534e'}
            disabled={busy || ink.brewing || ink.unbrewed < 1 || ink.brews_left < 1} onClick={brew} className="flex-1" style={{ fontSize: 12 }} data-testid="ink-brew">
            Brew a jar
          </GameButton>
        )}
        <GameButton variant="quest" color={ink.brewed > 0 ? '#d97706' : '#57534e'} disabled={busy || ink.brewed < 1 || questions.length === 0}
          onClick={() => setPouring(true)} className="flex-1" style={{ fontSize: 12 }} data-testid="ink-pour">
          Pour (+{POUR_EXP} EXP)
        </GameButton>
      </div>
      {ink.unbrewed === 0 && ink.brewed === 0 && !ink.brewing && (
        <p className="text-[11px] text-[#4a3470] mt-1.5">Pop Blots on the map to fill an ink jar.</p>
      )}
    </div>
  );
}
