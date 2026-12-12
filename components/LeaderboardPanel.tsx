'use client';
// components/LeaderboardPanel.tsx
// Three separate Monster Arena leaderboards, each ranking every known player
// by a different stat: composite Arena Score, monsters collected, and
// highest-level monster owned (see lib/leaderboard.ts). Each shows its #1
// prominently by default; "Show Full Leaderboard" expands that category's
// complete ranked list.
import { useEffect, useState, ReactNode } from 'react';
import { useClientValue } from '@/hooks/useClientValue';
import { fetchLeaderboard, fetchReactionCounts, sendReaction, LeaderboardEntry, ReactionCounts } from '@/lib/leaderboard';
import { fetchTopTraders, TopTrader } from '@/lib/trades';
import { USERS } from '@/lib/userSession';
import { ALL_MONSTERS } from '@/lib/monsterConfig';
import { MonsterImage } from '@/components/battle/shared';
import { GMBadge } from '@/components/battle/shared';
import InfoTag from '@/components/InfoTag';
import { playCheer, playPageFlip } from '@/lib/sounds';

function TeamStrip({ team }: { team: LeaderboardEntry['team'] }) {
  if (team.length === 0) {
    return <p className="text-xs text-gray-600">No curios yet</p>;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {team.map((m, i) => {
        const def = ALL_MONSTERS[m.monster_id];
        if (!def) return null;
        return (
          <div key={i} className="flex items-center gap-1.5 bg-amber-100 border border-amber-300 rounded-lg px-2 py-1">
            <div className="w-6 h-6 flex-shrink-0">
              <MonsterImage monster={def} className="w-full h-full" emojiClassName="text-sm" />
            </div>
            <span className="text-xs text-stone-700 font-semibold">{m.nickname || def.name} Lv.{m.monster_level}</span>
          </div>
        );
      })}
    </div>
  );
}

const REACTION_COOLDOWN_MS = 60 * 60 * 1000; // one cheer per target per hour, client-side only

function canReact(fromUserId: string, toUserId: string): boolean {
  if (typeof window === 'undefined') return false;
  const last = Number(localStorage.getItem(`cheer_cd_${fromUserId}_${toUserId}`) || 0);
  return Date.now() - last > REACTION_COOLDOWN_MS;
}

function markReacted(fromUserId: string, toUserId: string) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(`cheer_cd_${fromUserId}_${toUserId}`, String(Date.now()));
}

function CheerButton({ fromUserId, toUserId, count, onSent }: { fromUserId: string; toUserId: string; count: number; onSent: () => void }) {
  const [sending, setSending] = useState(false);
  // Cooldown lives in localStorage; sentFor covers the cheer just sent here.
  const storedCooldown = useClientValue(() => !canReact(fromUserId, toUserId), true);
  const [sentFor, setSentFor] = useState<string | null>(null);
  const onCooldown = storedCooldown || sentFor === `${fromUserId}|${toUserId}`;

  if (fromUserId === toUserId) return null;

  const handleClick = async () => {
    if (sending || onCooldown) return;
    setSending(true);
    const ok = await sendReaction(fromUserId, toUserId);
    setSending(false);
    if (ok) {
      markReacted(fromUserId, toUserId);
      setSentFor(`${fromUserId}|${toUserId}`);
      playCheer();
      onSent();
    }
  };

  return (
    <button
      onClick={handleClick}
      disabled={sending || onCooldown}
      title={onCooldown ? 'Already cheered — come back later' : 'Send a cheer!'}
      className={`flex items-center gap-1 text-xs font-bold rounded-full px-2 py-1 transition-colors flex-shrink-0 ${
        onCooldown ? 'bg-stone-200 text-stone-500 cursor-default' : 'bg-amber-200 text-amber-700 hover:bg-amber-300'
      }`}
    >
      👏 {count}
    </button>
  );
}

function StatChip({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="bg-white border border-amber-200 rounded-lg px-3 py-2 text-center shadow-sm">
      <p className="text-xl font-bold text-stone-900 font-mono">{value}</p>
      <p className="text-[10px] text-stone-500 font-semibold uppercase tracking-wide mt-0.5">{label}</p>
    </div>
  );
}

function topMonsterLabel(topMonster: LeaderboardEntry['topMonster']): string {
  if (!topMonster) return '—';
  const def = ALL_MONSTERS[topMonster.monster_id];
  const name = topMonster.nickname || def?.name || topMonster.monster_id;
  return `${name} Lv.${topMonster.monster_level}`;
}

function TopCurioChip({ topMonster }: { topMonster: LeaderboardEntry['topMonster'] }) {
  const def = topMonster ? ALL_MONSTERS[topMonster.monster_id] : null;
  const name = topMonster ? (topMonster.nickname || def?.name || topMonster.monster_id) : null;
  return (
    <div className="bg-white border border-amber-200 rounded-lg px-2 py-2 text-center overflow-hidden shadow-sm">
      {def && (
        <div className="w-8 h-8 mx-auto mb-1">
          <MonsterImage monster={def} className="w-full h-full" emojiClassName="text-xl" />
        </div>
      )}
      {topMonster ? (
        <p className="text-xs font-bold text-stone-800 font-mono leading-tight truncate" title={topMonsterLabel(topMonster)}>
          {name} <span className="text-stone-500">Lv.{topMonster.monster_level}</span>
        </p>
      ) : (
        <p className="text-sm font-bold text-stone-800 font-mono">—</p>
      )}
      <p className="text-[10px] text-stone-500 uppercase tracking-wide mt-0.5">Top Curio</p>
    </div>
  );
}

interface Highlight {
  emoji: string;
  value: string;
  label: string;
  info?: string;
}

function TopEntryCard({ entry, rank, badge, highlight, currentUserId, reactionCounts, onReactionSent }: { entry: LeaderboardEntry; rank: number; badge: ReactNode; highlight: Highlight; currentUserId: string; reactionCounts: ReactionCounts; onReactionSent: () => void }) {
  return (
    <div className="border-2 border-amber-500 bg-amber-50 rounded-2xl p-6 shadow-md">
      <p className="text-center text-xs font-bold text-amber-400 mb-3 flex items-center justify-center gap-1">
        {rank === 1 ? badge : `#${rank}`}
      </p>
      <div className="flex items-center gap-4 mb-4">
        <img
          src={entry.avatar}
          alt={entry.name}
          className="w-16 h-16 object-contain flex-shrink-0"
          onError={(e) => { (e.target as HTMLImageElement).src = '/userpics/userpics_premium/ssb3.png'; }}
        />
        <div className="flex-1">
          <p className="text-stone-900 font-bold text-lg flex items-center gap-1.5">
            {entry.name}
            {entry.showCrown && <GMBadge />}
          </p>
          <p className="text-xs text-stone-500">{entry.grade}{!entry.showCrown && ' · Classmate'}</p>
          <p className="text-sm text-amber-400 font-bold font-mono mt-1 flex items-center gap-1">
            {highlight.emoji} {highlight.value}{highlight.label && ` ${highlight.label}`}
            {highlight.info && <InfoTag text={highlight.info} />}
          </p>
        </div>
        <CheerButton
          fromUserId={currentUserId}
          toUserId={entry.userId}
          count={reactionCounts[entry.userId] || 0}
          onSent={onReactionSent}
        />
      </div>
      <div className="grid grid-cols-4 sm:grid-cols-7 gap-2 mb-4">
        <StatChip label="Level" value={entry.level} />
        <StatChip label="Trainer Wins" value={entry.trainerBattlesWon} />
        <StatChip label="🧠 Smart Wins" value={entry.liveBattleWins} />
        <StatChip label="⚔️ Pure Wins" value={entry.pureBattleWins} />
        <StatChip label="Questions" value={entry.questionsAnswered} />
        <StatChip label="Curios" value={entry.monstersCollected} />
        <TopCurioChip topMonster={entry.topMonster} />
      </div>
      <p className="text-xs text-gray-500 uppercase tracking-widest mb-2">Team</p>
      <TeamStrip team={entry.team} />
    </div>
  );
}

function RankRow({ entry, rank, currentUserId, reactionCounts, onReactionSent }: { entry: LeaderboardEntry; rank: number; currentUserId: string; reactionCounts: ReactionCounts; onReactionSent: () => void }) {
  return (
    <div className="flex items-center gap-3 bg-stone-100 border border-stone-200 rounded-xl px-4 py-3">
      <p className="w-6 text-center text-sm font-bold text-stone-400 flex-shrink-0">#{rank}</p>
      <img
        src={entry.avatar}
        alt={entry.name}
        className="w-9 h-9 object-contain flex-shrink-0"
        onError={(e) => { (e.target as HTMLImageElement).src = '/userpics/userpics_premium/ssb3.png'; }}
      />
      <div className="flex-1 min-w-0">
        <p className="text-stone-800 text-sm font-bold flex items-center gap-1 truncate">
          {entry.name}
          {entry.showCrown && <GMBadge />}
        </p>
        <div className="mt-1">
          <TeamStrip team={entry.team} />
        </div>
      </div>
      <div className="flex gap-3 text-right flex-shrink-0">
        <div>
          <p className="text-xs text-stone-500">Lv</p>
          <p className="text-sm font-mono text-stone-800">{entry.level}</p>
        </div>
        <div>
          <p className="text-xs text-stone-500">🏆 Trainer</p>
          <p className="text-sm font-mono text-stone-800">{entry.trainerBattlesWon}</p>
        </div>
        <div>
          <p className="text-xs text-stone-500">🧠 Smart</p>
          <p className="text-sm font-mono text-stone-800">{entry.liveBattleWins}</p>
        </div>
        <div>
          <p className="text-xs text-stone-500">⚔️ Pure</p>
          <p className="text-sm font-mono text-stone-800">{entry.pureBattleWins}</p>
        </div>
        <div>
          <p className="text-xs text-stone-500">❓ Qs</p>
          <p className="text-sm font-mono text-stone-800">{entry.questionsAnswered}</p>
        </div>
        <div>
          <p className="text-xs text-stone-500">👾 Mons</p>
          <p className="text-sm font-mono text-stone-800">{entry.monstersCollected}</p>
        </div>
        <div className="flex items-center gap-1.5">
          {entry.topMonster && ALL_MONSTERS[entry.topMonster.monster_id] && (
            <div className="w-5 h-5 flex-shrink-0">
              <MonsterImage monster={ALL_MONSTERS[entry.topMonster.monster_id]} className="w-full h-full" emojiClassName="text-xs" />
            </div>
          )}
          <div>
            <p className="text-xs text-stone-500">Top Curio</p>
            <p className="text-sm font-mono text-stone-800 whitespace-nowrap">{topMonsterLabel(entry.topMonster)}</p>
          </div>
        </div>
        <div>
          <p className="text-xs text-amber-600">Score</p>
          <p className="text-sm font-mono font-bold text-amber-600">{entry.score}</p>
        </div>
      </div>
      <CheerButton
        fromUserId={currentUserId}
        toUserId={entry.userId}
        count={reactionCounts[entry.userId] || 0}
        onSent={onReactionSent}
      />
    </div>
  );
}

interface LeaderboardCategory {
  key: string;
  title: string;
  badge: ReactNode;
  ranked: LeaderboardEntry[];
  highlight: (entry: LeaderboardEntry) => Highlight;
}

function CategorySection({ category, currentUserId, reactionCounts, onReactionSent }: { category: LeaderboardCategory; currentUserId: string; reactionCounts: ReactionCounts; onReactionSent: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const [top, ...rest] = category.ranked;
  if (!top) return null;

  return (
    <div className="space-y-4">
      <h3 className="text-lg font-bold text-stone-800 font-display">{category.title}</h3>
      <TopEntryCard
        entry={top}
        rank={1}
        badge={category.badge}
        highlight={category.highlight(top)}
        currentUserId={currentUserId}
        reactionCounts={reactionCounts}
        onReactionSent={onReactionSent}
      />

      {rest.length > 0 && (
        <button
          onClick={() => { playPageFlip(); setExpanded(v => !v); }}
          className="w-full text-center text-sm text-indigo-400 hover:text-indigo-300 font-bold py-2"
        >
          {expanded ? '▲ Hide Full Leaderboard' : `▼ Show Full Leaderboard (${category.ranked.length} players)`}
        </button>
      )}

      {expanded && (
        <div className="space-y-2">
          {rest.map((entry, i) => (
            <RankRow
              key={entry.userId}
              entry={entry}
              rank={i + 2}
              currentUserId={currentUserId}
              reactionCounts={reactionCounts}
              onReactionSent={onReactionSent}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// Ranked purely by total gold spent on trade fees (see get_top_traders) —
// doubles as a health metric for trading as a gold sink. Kept separate from
// CategorySection since a TopTrader row (user_id, total_fees) doesn't carry
// the full profile shape LeaderboardEntry/TopEntryCard expect.
function TopTraderSection({ traders }: { traders: TopTrader[] }) {
  if (traders.length === 0) return null;
  return (
    <div className="space-y-4">
      <h3 className="text-lg font-bold text-stone-800 font-display">🪙 Top Trader Leaderboard</h3>
      <div className="space-y-2">
        {traders.map((t, i) => {
          const profile = USERS[t.user_id];
          return (
            <div key={t.user_id} className="flex items-center gap-3 bg-stone-100 border border-stone-200 rounded-xl px-4 py-2.5">
              <span className="text-sm font-bold text-stone-400 w-6">#{i + 1}</span>
              <span className="flex-1 text-sm font-bold text-stone-800">{profile?.fullName ?? t.user_id}</span>
              <span className="text-sm text-amber-600 font-bold">{t.total_fees.toLocaleString()} gold</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function LeaderboardPanel({ userId }: { userId: string }) {
  const [entries, setEntries] = useState<LeaderboardEntry[] | null>(null);
  const [reactionCounts, setReactionCounts] = useState<ReactionCounts>({});
  const [topTraders, setTopTraders] = useState<TopTrader[]>([]);

  const loadReactionCounts = () => {
    fetchReactionCounts().then(setReactionCounts);
  };

  useEffect(() => {
    let cancelled = false;
    fetchLeaderboard().then(result => {
      if (!cancelled) setEntries(result);
    });
    fetchTopTraders().then(result => {
      if (!cancelled) setTopTraders(result);
    });
    loadReactionCounts();
    return () => { cancelled = true; };
  }, []);

  if (!entries) {
    return <p className="text-center py-10 text-gray-500 animate-pulse">Loading leaderboard...</p>;
  }

  if (entries.length === 0) {
    return <p className="text-center py-10 text-gray-500">No arena stats yet.</p>;
  }

  // entries arrives sorted by score (see fetchLeaderboard); the other two
  // categories need their own sort, each falling back to score to break ties.
  const arenaRanked = entries;
  const collectorRanked = [...entries].sort((a, b) => b.monstersCollected - a.monstersCollected || b.score - a.score);
  const tamerRanked = [...entries].sort((a, b) =>
    (b.topMonster?.monster_level ?? -1) - (a.topMonster?.monster_level ?? -1) || b.score - a.score
  );

  const categories: LeaderboardCategory[] = [
    {
      key: 'arena',
      title: '🏆 Arena Leaderboard',
      badge: '🏆 #1 ARENA CHAMPION',
      ranked: arenaRanked,
      highlight: entry => ({
        emoji: '⭐',
        value: String(entry.score),
        label: 'Arena Score',
        info: 'Score = Level×5 + Trainer Wins×10 + Smart Battle Wins×25 + Pure Battle Wins×10 + Questions Answered×1.',
      }),
    },
    {
      key: 'collector',
      title: '📚 Collector Leaderboard',
      badge: '📚 #1 TOP COLLECTOR',
      ranked: collectorRanked,
      highlight: entry => ({
        emoji: '👾',
        value: String(entry.monstersCollected),
        label: 'Curios Collected',
      }),
    },
    {
      key: 'tamer',
      title: '🐲 Curio Tamer Leaderboard',
      badge: '🐲 #1 TOP CURIO TAMER',
      ranked: tamerRanked,
      highlight: entry => ({
        emoji: '🌟',
        value: topMonsterLabel(entry.topMonster),
        label: '',
      }),
    },
  ];

  return (
    <div className="space-y-10">
      {categories.map(category => (
        <CategorySection
          key={category.key}
          category={category}
          currentUserId={userId}
          reactionCounts={reactionCounts}
          onReactionSent={loadReactionCounts}
        />
      ))}
      <TopTraderSection traders={topTraders} />
    </div>
  );
}
