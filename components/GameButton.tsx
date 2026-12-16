// components/GameButton.tsx
import { motion, HTMLMotionProps } from 'framer-motion';
import { ReactNode } from 'react';
import { playPageFlip } from '@/lib/sounds';

interface GameButtonProps extends HTMLMotionProps<'button'> {
  // 'plain' (default): unstyled — caller supplies the full look via
  // className, same as this component always worked. Every existing call
  // site (Dashboard's ghost "back" links, QuestModule, the 5 guild
  // mini-games) relies on that — don't change the default.
  //
  // 'quest': the gold "START QUEST" pill design, built from the actual
  // Photoshop layer styles (Stroke, two Inner Shadows, Drop Shadow — both
  // the shape's and the text's) rather than eyeballed. Opt in per call site
  // instead of baking into the default, so it doesn't silently reskin every
  // existing GameButton usage above.
  variant?: 'plain' | 'quest';
  // Base fill color for the 'quest' variant — defaults to the reference's
  // gold. The white-top/black-bottom inner-shadow banding and drop shadow
  // work over any base hue unchanged, so e.g. a completed/disabled state
  // can reuse the exact same shape by passing a gray here instead of
  // needing a whole separate style.
  color?: string;
  // For compact icon+label tiles (e.g. battle action tiles) rather than a
  // single big centered CTA label: icon on the left, `children` as the bold
  // title (still gets the outline+shadow treatment) stacked over `sub`, a
  // plain small caption. Omit both to get the original centered-label quest
  // button.
  icon?: ReactNode;
  sub?: ReactNode;
}

// All measurements are em-relative to font-size (63px = the text layer's
// point size in the source PSD, on a 1920x1080 canvas) so the whole button
// scales as one unit at any font-size an instance sets:
//   Stroke (shape):  3px, Outside, black, 100%        -> 0.0476em border
//   Inner Shadow (white): 75%, distance 10px, hard edge -> inset 0 0.1587em 0 0 white/75%
//   Inner Shadow (black): 30%, distance 15px, hard edge -> inset 0 -0.2381em 0 0 black/30%
//   Drop Shadow (shape): 75%, distance 8px, size 3px, spread 100%
//     -> blur = size*(1-spread) = 0, css-spread = size*spread = 0.0476em
//   Stroke (text):   3px, Outside, black, 100% (doubled per request -> 0.0952em)
//   Drop Shadow (text): 100%, distance 4px, size 3px, spread 100% -> blur 0
// No separate "skirt" color exists in the source file — the darker band
// near the bottom is just the black Inner Shadow blending into the gold
// fill, not a distinct layer.
const QUEST_DEFAULT_COLOR = '#f5c542';

const questButtonStyle: React.CSSProperties = {
  fontFamily: "var(--font-bungee), sans-serif",
  letterSpacing: '0.016em',
  border: '0.0476em solid #000',
  borderRadius: '0.508em',
  padding: '0.317em 0.889em',
  position: 'relative',
  overflow: 'hidden',
  boxShadow:
    'inset 0 0.1587em 0 0 rgba(255,255,255,0.75), ' +
    'inset 0 -0.2381em 0 0 rgba(0,0,0,0.30), ' +
    '0 0.1270em 0 0.0476em rgba(0,0,0,0.75)',
};

const questTextShadowStyle: React.CSSProperties = {
  position: 'absolute',
  top: '0.09em',
  left: 0,
  right: 0,
  color: '#000',
  WebkitTextStroke: '0.0952em #000',
};

const questTextStyle: React.CSSProperties = {
  position: 'relative',
  color: '#fff',
  WebkitTextStroke: '0.0952em #000',
  paintOrder: 'stroke fill',
  textTransform: 'uppercase',
};

// Exported so any other Bungee-outlined-text spot (e.g. the battle HP card's
// curio name) can reuse the exact same stroke/shadow treatment as the quest
// button's label instead of re-deriving the em-ratios by eye.
export const questButtonFontFamily = questButtonStyle.fontFamily;
export const questButtonLetterSpacing = questButtonStyle.letterSpacing;
export const questButtonBoxShadow = questButtonStyle.boxShadow;
// Just the outer drop shadow layer, without the two inner-shadow banding
// layers — for spots (e.g. the battle HP card) that want the button's
// "sitting above the scene" lift but not its inner-glow/bevel look.
export const questButtonDropShadow = '0 0.1270em 0 0.0476em rgba(0,0,0,0.75)';
export { questTextShadowStyle, questTextStyle };

// Shared "quest card" quiz-option look, lifted verbatim from QuestModule.tsx
// (the reference implementation docs/STYLE_GUIDE.md points to) so every
// other multiple-choice surface — guild mini-games, MTAP quiz/trainer,
// battle's question modal, wild encounters — renders options identically
// instead of each keeping its own flat/stock-Tailwind approximation.
// Inject once per screen via `<style>{QUIZ_OPTION_STYLES}</style>`, then use
// `qopt qopt-${state}` on each option button with a `qopt-badge`/`qopt-text`
// child structure (see QuestModule.tsx for the reference markup). `state` is
// one of: '' (idle/default), 'selected' (picked, not yet resolved),
// 'correct', 'wrong', 'dim' (shown-but-not-picked once resolved).
export const QUIZ_OPTION_STYLES = `
  .qopt { display:flex; align-items:center; gap:12px; width:100%; text-align:left; padding:6px 10px;
    font-weight:700; font-size:15px; color:#2a1505; border-radius:0; border-style:solid; border-width:calc(var(--px,2px)*4);
    border-image:url('/ui/pixel/card.png') 30 fill / calc(var(--px,2px)*5) / 0 stretch; background:transparent;
    transition:transform .1s, filter .15s; cursor:pointer; position:relative; }
  .qopt:not(:disabled):hover { transform:translateY(calc(var(--px,2px) * -1)); filter:brightness(1.05); }
  .qopt:not(:disabled):active { transform:translateY(var(--px,2px)); }
  .qopt-badge { flex:none; width:32px; height:32px; display:flex; align-items:center; justify-content:center;
    font-weight:900; font-size:14px; color:#fff; background:#c9781a; border:var(--px,2px) solid #3e1f1d;
    box-shadow:inset 0 calc(var(--px,2px) * -2) 0 rgba(0,0,0,.25), inset 0 var(--px,2px) 0 rgba(255,255,255,.35); text-shadow:0 1px 0 rgba(0,0,0,.5); }
  .qopt-text { flex:1; min-width:0; }
  .qopt-mark { flex:none; font-size:20px; font-weight:900; }
  .qopt-selected { border-image-slice:30; background:#f5c95c; box-shadow:0 0 0 var(--px,2px) #c9781a; transform:translateY(calc(var(--px,2px) * -1)); }
  .qopt-correct { border-image-slice:30; background:#86efac; box-shadow:0 0 0 var(--px,2px) #15803d; animation:qopt-pop .35s ease-out; }
  .qopt-correct .qopt-badge { background:#22a04b; border-color:#14532d; }
  .qopt-correct .qopt-mark { color:#15803d; }
  .qopt-wrong { border-image-slice:30; background:#fca5a5; box-shadow:0 0 0 var(--px,2px) #b91c1c; animation:qopt-shake .35s ease-in-out; }
  .qopt-wrong .qopt-badge { background:#c8322b; border-color:#7f1d1d; }
  .qopt-wrong .qopt-mark { color:#b91c1c; }
  .qopt-dim { opacity:.55; cursor:default; }
  @keyframes qopt-pop { 0%{transform:scale(1)} 50%{transform:scale(1.04)} 100%{transform:scale(1)} }
  @keyframes qopt-shake { 0%,100%{transform:translateX(0)} 25%{transform:translateX(-6px)} 75%{transform:translateX(6px)} }
`;

// Shared "curio card" look, lifted verbatim from CurioTrainingPicker.tsx (the
// "which curio should train?" main-quest picker) — a parchment-gradient tile
// with a dashed inset border, distinct from the flatter QUIZ_OPTION_STYLES
// above since these are curio-picker cards, not answer options. Inject once
// per screen via `<style>{CURIO_CARD_STYLES}</style>`, then put
// `ccard ${selected ? 'ccard-selected' : ''}` on the card button and drop the
// sprite/avatar image straight in — no circular well around it, that's been
// tried and explicitly rejected twice (2026-09-23). Optionally add a
// `ccard-tag` (a pill flag pinned to the top edge, e.g. "Active") and/or a
// `ccard-check` (a green checkmark badge, top-right) for the selected state.
export const CURIO_CARD_STYLES = `
  .ccard { position:relative; display:flex; flex-direction:column; align-items:center; gap:4px; padding:16px 6px 8px; cursor:pointer;
    border-radius:0; border-style:solid; border-width:calc(var(--px,2px)*4); background:transparent;
    border-image:url('/ui/pixel/card.png') 30 fill / calc(var(--px,2px)*5) / 0 stretch; transition:transform .1s, filter .15s; }
  .ccard:hover { transform:translateY(calc(var(--px,2px) * -1)); filter:brightness(1.05); }
  .ccard:active { transform:translateY(var(--px,2px)); }
  .ccard-lv { font-size:12px; font-weight:800; color:#fbf5bd; background:#825c2f; border:var(--px,2px) solid #3e1f1d; padding:0 8px; }
  .ccard-selected { border-image-slice:30; background:#f5c95c; box-shadow:0 0 0 var(--px,2px) #c9781a; transform:translateY(calc(var(--px,2px) * -1)); }
  .ccard-tag { position:absolute; top:-12px; left:50%; transform:translateX(-50%); z-index:2; overflow:hidden; white-space:nowrap;
    border-style:solid; border-width:calc(var(--px,2px)*2) calc(var(--px,2px)*2) calc(var(--px,2px)*3);
    border-image:url('/ui/pixel/btn-gold.png') 18 18 24 fill / calc(var(--px,2px)*2) calc(var(--px,2px)*2) calc(var(--px,2px)*3) / 0 stretch; padding:.05em .5em; }
  .ccard-check { position:absolute; top:4px; right:4px; width:22px; height:22px; background:#22a04b; color:#fff;
    border:var(--px,2px) solid #14532d; font-size:12px; font-weight:900; display:flex; align-items:center; justify-content:center; z-index:2; }
`;

export type PixelButtonColor = 'green' | 'gold' | 'brown' | 'red' | 'blue' | 'purple' | 'gray';

// Pixel RPG skin (2026-12-16): the 'quest' button is now one of the kit's pixel buttons
// (app/pixel-ui.css .px-btn). Callers still pass any hex `color`; it picks the nearest kit
// colour by hue, so the ~200 existing call sites keep their meaning (gray = done/disabled,
// brown = back, blue = go...). The default (the old gold) is the kit's own green.
export function pixelButtonColor(hex?: string): PixelButtonColor {
  if (!hex || hex.toLowerCase() === QUEST_DEFAULT_COLOR) return 'green';
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return 'green';
  const [r, g, b] = [m[1], m[2], m[3]].map(h => parseInt(h, 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (sat < 0.2) return 'gray';
  let h = 0;
  if (max === r) h = ((g - b) / d) % 6; else if (max === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 15 || h >= 340) return 'red';
  if (h < 45) return l < 0.4 || sat < 0.6 ? 'brown' : 'gold';
  if (h < 66) return 'gold';
  if (h < 185) return 'green';
  if (h < 250) return 'blue';
  return 'purple';
}

export default function GameButton({ children, className, variant = 'plain', color, icon, sub, style, disabled, ...props }: GameButtonProps) {
  if (variant === 'quest') {
    const tileLayout = icon !== undefined || sub !== undefined;
    return (
      <motion.button
        disabled={disabled}
        whileHover={disabled ? undefined : { scale: 1.02 }}
        whileTap={disabled ? undefined : { scale: 0.97 }}
        onTapStart={disabled ? undefined : () => playPageFlip()}
        className={`px-btn px-btn-${pixelButtonColor(color)} ${className ?? ''}`}
        style={{
          fontFamily: questButtonStyle.fontFamily,
          letterSpacing: questButtonStyle.letterSpacing,
          position: 'relative',
          padding: '0.2em 0.75em 0.25em',
          ...(tileLayout
            ? { display: 'flex', alignItems: 'center', gap: '0.3em', textAlign: 'left', padding: '0.15em 0.4em 0.2em' }
            : null),
          ...(disabled ? { opacity: 0.6, cursor: 'not-allowed' } : { cursor: 'pointer' }),
          ...style,
        }}
        {...props}
      >
        {icon && <span style={{ position: 'relative', flexShrink: 0, width: '2.2em', height: '2.2em', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{icon}</span>}
        <span style={{ position: 'relative', minWidth: 0 }}>
          <span style={{ position: 'relative', display: 'inline-block' }}>
            <span aria-hidden style={questTextShadowStyle}>{children as React.ReactNode}</span>
            <span style={questTextStyle}>{children as React.ReactNode}</span>
          </span>
          {sub && (
            <span style={{ display: 'block', fontFamily: 'var(--font-inter), sans-serif', fontSize: '0.5em', color: 'rgba(0,0,0,0.6)', textTransform: 'none', letterSpacing: 'normal', fontWeight: 700 }}>
              {sub}
            </span>
          )}
        </span>
      </motion.button>
    );
  }

  return (
    <motion.button
      whileHover={disabled ? undefined : { scale: 1.02 }}
      whileTap={disabled ? undefined : { scale: 0.95 }}
      onTapStart={disabled ? undefined : () => playPageFlip()}
      disabled={disabled}
      className={className}
      style={style}
      {...props}
    >
      {children}
    </motion.button>
  );
}
