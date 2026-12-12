'use client';
// components/monster/BattleModePicker.tsx
// Shown after tapping Challenge on a classmate: pick Smart Battle (questions,
// earns EXP) or Pure Battle (no questions, just for fun). See lib/battleMode.ts.
import GamePopup from '@/components/game/GamePopup';
import { BATTLE_MODES, type BattleMode } from '@/lib/battleMode';
import { playPageFlip } from '@/lib/sounds';

interface BattleModePickerProps {
  opponentName: string;
  onPick: (mode: BattleMode) => void;
  onClose: () => void;
}

const CARD_STYLE: Record<BattleMode, { border: string; bg: string; tag: string; tagBg: string; extra: string }> = {
  smart: { border: '#2563eb', bg: '#eef4ff', tag: 'Earns rewards', tagBg: '#16a34a', extra: 'Right answers hit harder. All right = a super hit!' },
  pure: { border: '#b45309', bg: '#fff6e6', tag: 'Just for fun', tagBg: '#78716c', extra: 'Every attack rolls for power. Keep attacking to build Focus!' },
};

export default function BattleModePicker({ opponentName, onPick, onClose }: BattleModePickerProps) {
  return (
    <GamePopup
      title={`Battle ${opponentName}`}
      subtitle="Pick a battle type. Wins count in their own column."
      icon={<img src="/icons/encounter/atk.svg" alt="" className="w-9 h-9 object-contain" />}
      onClose={onClose}
      testId="battle-mode-picker"
    >
      <div className="flex flex-col gap-3">
        {(['smart', 'pure'] as const).map(mode => {
          const m = BATTLE_MODES[mode];
          const c = CARD_STYLE[mode];
          return (
            <button
              key={mode}
              type="button"
              data-testid={`battle-mode-${mode}`}
              onClick={() => { playPageFlip(); onPick(mode); }}
              className="w-full text-left rounded-2xl border-2 px-4 py-3 btn-tactile active:scale-[0.98] transition-transform"
              style={{ borderColor: c.border, background: c.bg, boxShadow: '0 3px 0 rgba(74,47,24,.35)' }}
            >
              <div className="flex items-center gap-3">
                <span className="text-3xl leading-none" aria-hidden>{m.icon}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-lg font-bold text-[#2a1505]">{m.name}</span>
                    <span className="text-[11px] font-bold text-white rounded-full px-2 py-0.5" style={{ background: c.tagBg }}>{c.tag}</span>
                  </div>
                  <p className="text-sm text-[#4a2f18] leading-snug">{m.short}</p>
                  <p className="text-xs text-[#6b4a2a] leading-snug mt-0.5">{c.extra}</p>
                  <p className="text-xs font-bold text-[#2a1505] mt-1">{m.reward}</p>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </GamePopup>
  );
}
