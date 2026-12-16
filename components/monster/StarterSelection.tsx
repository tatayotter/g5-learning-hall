'use client';
import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { dropPrefetch } from '@/lib/tabPrefetch';
import { MONSTERS } from '@/lib/monsterConfig';
import { MonsterImage } from '@/components/battle/shared';
import StarterClaimModal from '@/components/monster/StarterClaimModal';
import GameButton, { CURIO_CARD_STYLES, questButtonDropShadow, questButtonFontFamily, questButtonLetterSpacing, questTextShadowStyle, questTextStyle } from '@/components/GameButton';
import { woodTextureStyle, Nail } from '@/components/battle/MonsterHpPanel';
import { WhiteNailBox } from '@/components/monster/CompendiumPanel';
import { MonsterDef } from '@/lib/monsterConfig';
import { playPageFlip } from '@/lib/sounds';

interface StarterSelectionProps {
  userId: string;
  onComplete: () => void;
}

export default function StarterSelection({ userId, onComplete }: StarterSelectionProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [claimed, setClaimed] = useState<string | null>(null);
  // Tapping a curio's portrait opens its lore here instead of the card
  // showing the full description inline — the 12-starter grid got too tall
  // with every card's full paragraph always visible.
  const [loreMonster, setLoreMonster] = useState<MonsterDef | null>(null);

  const starters = Object.values(MONSTERS);

  const handleConfirm = async () => {
    if (!selected) return;
    setSaving(true);
    const { error } = await supabase.from('user_monsters').insert({
      user_id: userId,
      monster_id: selected,
      monster_exp: 0,
      monster_level: 1,
      slot: 1,
      rest_used: 0,
    });
    await supabase.from('user_battle_state').upsert({
      user_id: userId,
      map_x: 1,
      map_y: 1,
      defeated_trainers: [],
      seen_monsters: [],
      active_monster_slot: 1,
    }, { onConflict: 'user_id' });
    // The login prefetch snapshotted user_monsters/battle state before this
    // claim — drop it so Curio Arena's first mount refetches.
    dropPrefetch(userId, 'monsterGuild');
    setSaving(false);
    if (!error) setClaimed(selected);
  };

  if (claimed) {
    return <StarterClaimModal monster={MONSTERS[claimed]} userId={userId} onComplete={onComplete} />;
  }

  return (
    <div className="max-w-4xl mx-auto">
      <style>{CURIO_CARD_STYLES}</style>
      <h2 className="text-3xl font-display font-bold text-[#7a4a0f] mb-2">Choose Your Starter</h2>
      <p className="text-[#6b4820] mb-8">Pick your first curio. Choose wisely — you&apos;ll unlock more as you level up!</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mb-8">
        {starters.map(monster => {
          const isSelected = selected === monster.id;
          return (
            <button
              key={monster.id}
              onClick={() => { playPageFlip(); setSelected(monster.id); }}
              className={`ccard ${isSelected ? 'ccard-selected' : ''}`}
            >
              <div
                role="button"
                aria-label={`View ${monster.name}'s lore`}
                onClick={e => { e.stopPropagation(); playPageFlip(); setLoreMonster(monster); }}
                className="relative"
              >
                <MonsterImage monster={monster} className="w-16 h-16" emojiClassName="text-4xl" />
                <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-white border border-[#8b5e2a] text-[#7a4a0f] text-[11px] font-extrabold flex items-center justify-center shadow-sm z-10">
                  i
                </span>
              </div>
              <span className="text-sm font-extrabold text-[#2a1505] truncate max-w-full">{monster.name}</span>
              <span className="text-[11px] text-[#6b4820] capitalize truncate max-w-full">{monster.element} · {monster.archetype.replace('_', ' ')}</span>
              <span className="text-[11px] text-[#6b4820] flex items-center gap-x-2 gap-y-0.5 flex-wrap justify-center leading-tight">
                <span className="flex items-center gap-0.5"><img src="/icons/stats/hp.svg" alt="" className="w-3 h-3 object-contain" />{monster.baseHp}</span>
                <span className="flex items-center gap-0.5"><img src="/icons/stats/atk.svg" alt="" className="w-3 h-3 object-contain" />{monster.baseAttack}</span>
                <span className="flex items-center gap-0.5"><img src="/icons/stats/def.svg" alt="" className="w-3 h-3 object-contain" />{monster.baseDefense}</span>
                <span className="flex items-center gap-0.5"><img src="/icons/stats/spd.svg" alt="" className="w-3 h-3 object-contain" />{monster.baseSpeed}</span>
              </span>
              {isSelected && <span className="ccard-check">✔</span>}
            </button>
          );
        })}
      </div>
      <div className="text-center">
        <GameButton
          variant="quest"
          color={selected ? undefined : '#57534e'}
          onClick={handleConfirm}
          disabled={!selected || saving}
          style={{ fontSize: 16 }}
        >
          {saving ? 'Saving...' : `Choose ${selected ? MONSTERS[selected].name : '...'}`}
        </GameButton>
      </div>

      {loreMonster && (
        <div
          className="fixed inset-0 bg-black/70 z-[70] flex items-center justify-center p-4"
          onClick={() => setLoreMonster(null)}
        >
          {/* Same wood-plank + gold trim + corner-nail frame as the other game popups. */}
          <div
            className="relative border-2 border-[#4a2f18] rounded-2xl p-6 max-w-sm w-full text-center battle-panel-in"
            style={{ boxShadow: `0 0 0 var(--px, 2px) #8e6a3a, 0 0 0 calc(var(--px, 2px) * 2) #3e1f1d, ${questButtonDropShadow}`, ...woodTextureStyle }}
            onClick={e => e.stopPropagation()}
          >
            <Nail className="top-2 left-2" />
            <Nail className="top-2 right-2" />
            <Nail className="bottom-2 left-2" />
            <Nail className="bottom-2 right-2" />
            <div className="w-24 h-24 mx-auto mb-3">
              <MonsterImage monster={loreMonster} className="w-full h-full" />
            </div>
            <p className="text-lg" style={{ fontFamily: questButtonFontFamily, letterSpacing: questButtonLetterSpacing }}>
              <span style={{ position: 'relative', display: 'inline-block' }}>
                <span aria-hidden style={questTextShadowStyle}>{loreMonster.name}</span>
                <span style={questTextStyle}>{loreMonster.name}</span>
              </span>
            </p>
            <p className="text-xs text-gray-200 capitalize mb-3" style={{ textShadow: '0 1px 2px rgba(0,0,0,0.9)' }}>{loreMonster.element} · {loreMonster.archetype.replace('_', ' ')}</p>
            <WhiteNailBox className="mb-5 text-left">
              <p className="text-sm text-[#3a2610] leading-relaxed">{loreMonster.description}</p>
            </WhiteNailBox>
            <div style={{ fontSize: 15 }}>
              <GameButton variant="quest" color="#57534e" className="w-full" onClick={() => setLoreMonster(null)}>
                Close
              </GameButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
