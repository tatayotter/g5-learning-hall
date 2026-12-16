'use client';
// The Stylist's outfit shop (talk to Stylist Mira in Inkwell Town). Phone first, in the game's
// pop-up frame: the kid sees themselves walk in what they're trying on, taps clothes to try them
// on for free, picks a colour, then buys what they don't own yet and wears it on the map.
// Art: LPC (lib/lpc/look.ts), credited on the Art Credits page here.
import { useEffect, useMemo, useRef, useState } from 'react';
import GamePopup from '@/components/game/GamePopup';
import {
  WARDROBE, ITEMS, SKINS, EYES, FACES, coloursOf, startColour, swatch, slotOf, starterLook, outfitKey,
  composeLook, decodeLook, encodeLook, FRAME_W, FRAME_H, SHEET_COLS, WALK_RIGHT,
  type Look, type WardrobeItem, type WardrobeGroup,
} from '@/lib/lpc/look';
import { fetchInventory, spendGoldAndGrantItem, type InventoryMap } from '@/lib/inventory';
import { USERS, saveLook, type UserId } from '@/lib/userSession';
import type { CharacterStats } from '@/hooks/useWeeklyData';
import { playPageFlip, playShopPurchase } from '@/lib/sounds';
import { logAction } from '@/lib/playerlog';
import { HERO_SETS, ownedSets, itemsFromSets, lookFromPicture, type HeroSet } from '@/lib/lpc/sets';

const LINES = [
  'Try on anything you like. Trying is free!',
  'Every hero needs a look. What is yours?',
  'Pink hair? Blue hair? Why not both!',
  'Ooh, that color is so you.',
  'A new outfit feels like a new adventure.',
];

type Tab = 'me' | 'set' | Exclude<WardrobeGroup, 'base'>;
const TABS: { id: Tab; label: string }[] = [
  { id: 'me', label: '🙂 Me' },
  { id: 'set', label: '⭐ Sets' },
  { id: 'hair', label: '💇 Hair' },
  { id: 'top', label: '👕 Tops' },
  { id: 'bottom', label: '👖 Bottoms' },
  { id: 'shoes', label: '👟 Shoes' },
  { id: 'hat', label: '🎩 Hats' },
  { id: 'extra', label: '✨ Extras' },
];
const SKIN_SWATCH = (s: string) => swatch(ITEMS.body, s);
const EYE_SWATCH: Record<string, string> = { brown: '#6b3f1f', gray: '#7d8a91', blue: '#3a7cc4', green: '#3f8f4a' };

// The Stylist's idle frame from her map sheet (lib/townNpcs.ts: 32 x 52 frames, 8 walk, then idle).
export function StylistPortrait({ size = 56 }: { size?: number }) {
  const k = size / 26;
  return (
    <div
      aria-hidden
      className="flex-shrink-0"
      style={{
        width: 32 * k, height: 52 * k, marginTop: 2, imageRendering: 'pixelated',
        backgroundImage: 'url(/npcs/walk/stylist_right.webp)', backgroundRepeat: 'no-repeat',
        backgroundSize: `${32 * 9 * k}px ${52 * k}px`, backgroundPosition: `${-8 * 32 * k}px 0`,
      }}
    />
  );
}

function Icon({ item, size = 44 }: { item: WardrobeItem; size?: number }) {
  const s = WARDROBE.iconSize, cols = WARDROBE.iconCols, k = size / s;
  const rows = Math.ceil(WARDROBE.items.length / cols);
  return (
    <div
      aria-hidden
      style={{
        width: size, height: size, imageRendering: 'pixelated',
        backgroundImage: 'url(/lpc/icons.webp)', backgroundRepeat: 'no-repeat',
        backgroundSize: `${cols * s * k}px ${rows * s * k}px`,
        backgroundPosition: `${-(item.icon % cols) * s * k}px ${-Math.floor(item.icon / cols) * s * k}px`,
      }}
    />
  );
}

/** The look, drawn big: front standing and walking to the side. */
function Preview({ look }: { look: Look }) {
  const front = useRef<HTMLCanvasElement>(null);
  const side = useRef<HTMLCanvasElement>(null);
  const key = encodeLook(look);
  useEffect(() => {
    let alive = true;
    let raf = 0;
    composeLook(look).then(sheet => {
      if (!alive) return;
      const draw = (c: HTMLCanvasElement | null, frame: number) => {
        const ctx = c?.getContext('2d');
        if (!c || !ctx) return;
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, c.width, c.height);
        const sx = (frame % SHEET_COLS) * FRAME_W, sy = Math.floor(frame / SHEET_COLS) * FRAME_H;
        ctx.drawImage(sheet, sx, sy, FRAME_W, FRAME_H, 0, 0, c.width, c.height);
      };
      draw(front.current, 0);
      const start = performance.now();
      const tick = (t: number) => {
        const n = WALK_RIGHT.last - WALK_RIGHT.first + 1;
        draw(side.current, WALK_RIGHT.first + (Math.floor((t - start) / 100) % n));
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }).catch(() => {});
    return () => { alive = false; cancelAnimationFrame(raf); };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- redraw when the look changes (its key)
  }, [key]);
  const w = FRAME_W * 2, h = FRAME_H * 2;
  return (
    <div className="flex items-end justify-center gap-2 rounded-xl border-2 border-[#8b5e2a] bg-[radial-gradient(circle_at_50%_70%,#cfe3a8_0%,#9cbf6e_70%)] px-3 pt-1" data-testid="wardrobe-preview">
      <canvas ref={front} width={w} height={h} style={{ width: w, height: h, imageRendering: 'pixelated' }} />
      <canvas ref={side} width={w} height={h} style={{ width: w, height: h, imageRendering: 'pixelated' }} />
    </div>
  );
}

function Swatches({ colours, value, onPick, colour }: { colours: string[]; value: string; onPick: (c: string) => void; colour: (c: string) => string }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {colours.map(c => (
        <button
          key={c}
          type="button"
          aria-label={c.replace('_', ' ')}
          onClick={() => onPick(c)}
          className={`h-8 w-8 rounded-full border-2 ${c === value ? 'border-[#2a1505] ring-2 ring-[#d4a017]' : 'border-[#8b5e2a]'}`}
          style={{ background: colour(c) }}
          data-testid={`wardrobe-colour-${c}`}
        />
      ))}
    </div>
  );
}

interface Props {
  userId: UserId;
  currentStats: CharacterStats;
  onSpendGold: (stats: CharacterStats) => void;
  onClose: () => void;
}

export default function WardrobePopup({ userId, currentStats, onSpendGold, onClose }: Props) {
  const [line] = useState(() => LINES[Math.floor(Math.random() * LINES.length)]);
  const profile = USERS[userId];
  const saved = useMemo(() => decodeLook(profile?.look), [profile?.look]);
  const [look, setLook] = useState<Look>(() => saved ?? lookFromPicture(profile?.avatar) ?? starterLook(profile?.gender ?? 'boy'));
  const [tab, setTab] = useState<Tab>('hair');
  const [owned, setOwned] = useState<InventoryMap>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [credits, setCredits] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchInventory(userId).then(inv => { if (alive) setOwned(inv); });
    return () => { alive = false; };
  }, [userId]);

  // Sets: the old pictures remade as looks. A bought picture's pieces are the kid's for free.
  const mySets = useMemo(() => ownedSets(owned, profile?.avatar), [owned, profile?.avatar]);
  const fromSets = useMemo(() => itemsFromSets(mySets), [mySets]);
  const ownsItem = (inv: InventoryMap, item: WardrobeItem) =>
    item.price === 0 || fromSets.has(item.id) || (inv[outfitKey(item.id)] ?? 0) > 0;
  const isOwned = (item: WardrobeItem) => ownsItem(owned, item);
  const worn = Object.values(look.wear).map(w => ITEMS[w.id]).filter(Boolean);
  const toBuy = worn.filter(i => !isOwned(i));
  const cost = toBuy.reduce((n, i) => n + i.price, 0);
  const changed = encodeLook(look) !== (profile?.look ?? '');

  const items = tab === 'me' || tab === 'set' ? [] : WARDROBE.items.filter(i => i.group === tab);
  const slotForTab = (t: Tab) => (t === 'me' || t === 'set' ? null : t);
  const wornHere = tab === 'extra' || tab === 'set'
    ? null
    : look.wear[slotForTab(tab) ?? ''];
  const selected = wornHere ? ITEMS[wornHere.id] : undefined;

  function tryOn(item: WardrobeItem) {
    playPageFlip();
    setNote(null);
    setLook(l => {
      const slot = slotOf(item);
      const wear = { ...l.wear };
      if (wear[slot]?.id === item.id && (item.group === 'hat' || item.group === 'extra' || slot === 'socks' || slot === 'vest')) delete wear[slot];
      else wear[slot] = { id: item.id, colour: wear[slot]?.id === item.id ? wear[slot].colour : startColour(item) };
      return { ...l, wear };
    });
  }
  function recolour(item: WardrobeItem, colour: string) {
    setLook(l => ({ ...l, wear: { ...l.wear, [slotOf(item)]: { id: item.id, colour } } }));
  }
  /** Try on a whole set: its clothes and hair; the kid keeps their own skin, eyes and face. */
  function trySet(set: HeroSet) {
    const l = decodeLook(set.look);
    if (!l) return;
    playPageFlip();
    setNote(null);
    setLook(cur => ({ ...cur, wear: l.wear }));
  }
  function takeOff(slot: string) {
    setLook(l => { const wear = { ...l.wear }; delete wear[slot]; return { ...l, wear }; });
  }

  async function buyAndWear() {
    if (busy) return;
    if (cost > currentStats.gold) { setNote(`You need ${cost - currentStats.gold} more gold. Try a different item!`); return; }
    setBusy(true);
    setNote(null);
    try {
      let stats: CharacterStats | null = null;
      const got: InventoryMap = {};
      for (const item of toBuy) {
        const res = await spendGoldAndGrantItem(userId, outfitKey(item.id), 1);
        if (!res) { setNote(stats ? 'Some things could not be bought. Try again!' : 'The shop is not open yet. Come back soon!'); break; }
        stats = { ...currentStats, ...res };
        got[outfitKey(item.id)] = 1;
        logAction(userId, new Date().toISOString().split('T')[0], 'purchase', `Bought ${item.name} from the Stylist`, 0, -item.price);
      }
      if (stats) { onSpendGold(stats); playShopPurchase(); }
      const nowOwned = { ...owned, ...got };
      setOwned(nowOwned);
      const stillMissing = worn.some(i => !ownsItem(nowOwned, i));
      if (!stillMissing) {
        await saveLook(userId, encodeLook(look));
        setNote('Looking great! Everyone on the map can see it.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function wear() {
    setBusy(true);
    await saveLook(userId, encodeLook(look));
    setBusy(false);
    setNote('Looking great! Everyone on the map can see it.');
  }

  if (credits) return <ArtCredits onBack={() => setCredits(false)} onClose={onClose} />;

  return (
    <GamePopup
      title="Stylist"
      speaker={{ portrait: <StylistPortrait />, line }}
      size="lg"
      onClose={onClose}
      testId="wardrobe-popup"
      toolbar={
        <div className="space-y-2">
          <Preview look={look} />
          <div className="flex gap-1 overflow-x-auto pb-0.5" role="tablist">
            {TABS.map(t => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => { playPageFlip(); setTab(t.id); }}
                className={`flex-shrink-0 rounded-full border-2 px-3 py-1 text-xs font-black ${tab === t.id ? 'border-[#2a1505] bg-[#f5c542] text-[#2a1505]' : 'border-[#8b5e2a] bg-[#fffdf7] text-[#6b4820]'}`}
                data-testid={`wardrobe-tab-${t.id}`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      }
      footer={
        <div className="space-y-1.5">
          {note && <p className="text-center text-xs font-bold text-[#7a4a0f]" data-testid="wardrobe-note">{note}</p>}
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#2a1505] bg-[#f5c542] px-3 py-0.5 text-sm font-black text-[#2a1505]">
              <img src="/icons/rewards/gold_coin.svg" alt="" className="w-4 h-4" /> {currentStats.gold.toLocaleString()}
            </span>
            {toBuy.length > 0 ? (
              <button type="button" disabled={busy} onClick={buyAndWear} data-testid="wardrobe-buy"
                className="rounded-xl border-2 border-[#2a1505] bg-[#3f9a3a] px-4 py-2 text-sm font-black text-white shadow-[0_3px_0_#1a0d05] disabled:opacity-60 active:translate-y-0.5 active:shadow-none">
                {busy ? 'Buying…' : <>Buy {toBuy.length === 1 ? 'it' : `all ${toBuy.length}`} · 🪙 {cost.toLocaleString()}</>}
              </button>
            ) : (
              <button type="button" disabled={busy || !changed} onClick={wear} data-testid="wardrobe-wear"
                className="rounded-xl border-2 border-[#2a1505] bg-[#3f9a3a] px-4 py-2 text-sm font-black text-white shadow-[0_3px_0_#1a0d05] disabled:opacity-50 active:translate-y-0.5 active:shadow-none">
                {changed ? 'Wear it!' : 'Wearing it ✓'}
              </button>
            )}
          </div>
        </div>
      }
    >
      {tab === 'me' ? (
        <div className="space-y-4">
          <section>
            <h3 className="mb-1.5 text-sm font-black text-[#7a4a0f]">Skin</h3>
            <Swatches colours={SKINS} value={look.skin} onPick={c => setLook(l => ({ ...l, skin: c }))} colour={SKIN_SWATCH} />
          </section>
          <section>
            <h3 className="mb-1.5 text-sm font-black text-[#7a4a0f]">Eyes</h3>
            <Swatches colours={EYES} value={look.eyes} onPick={c => setLook(l => ({ ...l, eyes: c }))} colour={c => EYE_SWATCH[c] ?? '#555'} />
          </section>
          <section>
            <h3 className="mb-1.5 text-sm font-black text-[#7a4a0f]">Face</h3>
            <div className="flex gap-2">
              {FACES.map((f, i) => (
                <button key={f} type="button" onClick={() => setLook(l => ({ ...l, face: f }))}
                  className={`rounded-xl border-2 px-3 py-1.5 text-xs font-black ${look.face === f ? 'border-[#2a1505] bg-[#f5c542] text-[#2a1505]' : 'border-[#8b5e2a] bg-[#fffdf7] text-[#6b4820]'}`}>
                  Face {i + 1}
                </button>
              ))}
            </div>
          </section>
          <section className="flex flex-wrap gap-2 pt-1">
            <button type="button" onClick={() => setCredits(true)}
              className="rounded-xl border-2 border-[#8b5e2a] bg-[#fffdf7] px-3 py-1.5 text-xs font-black text-[#6b4820]" data-testid="wardrobe-credits">
              🎨 Art credits
            </button>
          </section>
        </div>
      ) : tab === 'set' ? (
        <div className="space-y-2">
          <p className="text-xs font-bold text-[#7a4a0f]">The old hero pictures, now outfits! If you had the picture, its outfit is yours.</p>
          <div className="grid grid-cols-3 gap-1 sm:grid-cols-5 sm:gap-1.5">
            {HERO_SETS.map(set => {
              const mine = mySets.includes(set);
              const setItems = Object.values(decodeLook(set.look)?.wear ?? {}).map(w => ITEMS[w.id]).filter(Boolean);
              const price = setItems.filter(i => !isOwned(i)).reduce((n, i) => n + i.price, 0);
              return (
                <button key={set.pic} type="button" onClick={() => trySet(set)}
                  className="flex flex-col items-center rounded-lg border-2 border-[#8b5e2a] bg-[#fffdf7] p-1"
                  data-testid={`wardrobe-set-${set.pic}`}>
                  <SetThumb look={set.look} skin={look.skin} eyes={look.eyes} face={look.face} />
                  <span className="line-clamp-2 min-h-[2.2em] text-center text-[10.5px] font-bold leading-tight text-[#2a1505]">{set.name}</span>
                  <span className={`mt-0.5 rounded-full px-1.5 text-[10px] font-black ${mine || price === 0 ? 'bg-[#d9ecc6] text-[#2f5d34]' : 'bg-[#f5c542] text-[#2a1505]'}`}>
                    {mine ? 'Yours' : price === 0 ? 'Free' : `🪙 ${price.toLocaleString()}`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {selected && coloursOf(selected).length > 1 && (
            <section className="rounded-xl border-2 border-[#8b5e2a] bg-[#fffdf7] p-2">
              <p className="mb-1.5 text-xs font-black text-[#7a4a0f]">{selected.name}: pick a color (free!)</p>
              <Swatches colours={coloursOf(selected)} value={wornHere!.colour} onPick={c => recolour(selected, c)} colour={c => swatch(selected, c)} />
            </section>
          )}
          {worn.filter(i => i.group === tab && i.id !== selected?.id).map(i => coloursOf(i).length > 1 && (
            <section key={i.id} className="rounded-xl border-2 border-[#8b5e2a] bg-[#fffdf7] p-2">
              <p className="mb-1.5 text-xs font-black text-[#7a4a0f]">{i.name}: pick a color (free!)</p>
              <Swatches colours={coloursOf(i)} value={look.wear[slotOf(i)].colour} onPick={c => recolour(i, c)} colour={c => swatch(i, c)} />
            </section>
          ))}
          <div className="grid grid-cols-4 gap-0.5 sm:grid-cols-6 sm:gap-1.5">
            {(tab === 'hat') && (
              <button type="button" onClick={() => takeOff('hat')}
                className={`flex flex-col items-center rounded-lg border-2 p-1 ${!look.wear.hat ? 'border-[#2a1505] bg-[#fde68a]' : 'border-[#8b5e2a] bg-[#fffdf7]'}`}>
                <div className="flex h-11 w-11 items-center justify-center text-2xl">🚫</div>
                <span className="text-[10.5px] font-bold leading-tight text-[#2a1505]">No hat</span>
              </button>
            )}
            {items.map(item => {
              const on = look.wear[slotOf(item)]?.id === item.id;
              const mine = isOwned(item);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => tryOn(item)}
                  className={`flex flex-col items-center rounded-lg border-2 p-1 ${on ? 'border-[#2a1505] bg-[#fde68a]' : 'border-[#8b5e2a] bg-[#fffdf7]'}`}
                  data-testid={`wardrobe-item-${item.id}`}
                  aria-pressed={on}
                >
                  <Icon item={item} />
                  <span className="line-clamp-2 min-h-[2.2em] text-center text-[10.5px] font-bold leading-tight text-[#2a1505]">{item.name}</span>
                  <span className={`mt-0.5 rounded-full px-1.5 text-[10px] font-black ${mine ? 'bg-[#d9ecc6] text-[#2f5d34]' : 'bg-[#f5c542] text-[#2a1505]'}`}>
                    {item.price === 0 ? 'Free' : mine ? 'Yours' : `🪙 ${item.price.toLocaleString()}`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </GamePopup>
  );
}

/** A set's look on the kid (their skin, eyes, face), front standing, small. */
function SetThumb({ look, skin, eyes, face }: { look: string; skin: string; eyes: string; face: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const l = decodeLook(look);
    if (!l) return;
    let alive = true;
    composeLook({ ...l, skin, eyes, face }).then(sheet => {
      const c = ref.current;
      const ctx = c?.getContext('2d');
      if (!alive || !c || !ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(sheet, 0, 0, FRAME_W, FRAME_H, 0, 0, c.width, c.height);
    }).catch(() => {});
    return () => { alive = false; };
  }, [look, skin, eyes, face]);
  return <canvas ref={ref} width={FRAME_W} height={FRAME_H} style={{ width: FRAME_W * 1.25, height: FRAME_H * 1.25, imageRendering: 'pixelated' }} />;
}

/** Who made the art (the licences ask for it): every LPC artist, their licences and parts. */
function ArtCredits({ onBack, onClose }: { onBack: () => void; onClose: () => void }) {
  const [data, setData] = useState<{ note: string; generator: string; artists: { name: string; licenses: string[]; works: string[] }[]; links: string[] } | null>(null);
  useEffect(() => { import('@/lib/lpc/credits.json').then(m => setData(m.default)); }, []);
  return (
    <GamePopup title="Art Credits" subtitle="Thank you to these artists!" size="lg" onClose={onClose} testId="art-credits"
      footer={<button type="button" onClick={onBack} className="w-full rounded-xl border-2 border-[#2a1505] bg-[#f5c542] py-2 text-sm font-black text-[#2a1505]">Back to the Stylist</button>}>
      {!data ? <p className="text-sm text-[#6b4820]">Loading…</p> : (
        <div className="space-y-3 text-[#2a1505]">
          <p className="text-xs font-semibold leading-snug text-[#6b4820]">
            Game windows and buttons: <a className="underline" href="https://free-game-assets.itch.io/free-basic-pixel-art-ui-for-rpg" target="_blank" rel="noreferrer">Free Basic Pixel Art UI for RPG</a> by Free Game Assets (CraftPix.net).
          </p>
          <p className="text-xs font-semibold leading-snug text-[#6b4820]">
            {data.note} <a className="underline" href={data.generator} target="_blank" rel="noreferrer">LPC character generator</a>
          </p>
          <ul className="space-y-1.5">
            {data.artists.map(a => (
              <li key={a.name} className="rounded-lg border-2 border-[#c9a87a] bg-[#fffdf7] px-2 py-1">
                <p className="text-sm font-black">{a.name}</p>
                <p className="text-[11px] font-semibold text-[#6b4820]">{a.licenses.join(', ')}</p>
                <p className="text-[11px] text-[#6b4820]">{a.works.slice(0, 8).join(', ')}{a.works.length > 8 ? `, +${a.works.length - 8} more` : ''}</p>
              </li>
            ))}
          </ul>
          <details className="text-[11px] text-[#6b4820]">
            <summary className="cursor-pointer font-bold">Where the art comes from</summary>
            <ul className="mt-1 space-y-0.5 break-all">
              {data.links.map(u => <li key={u}><a className="underline" href={u} target="_blank" rel="noreferrer">{u}</a></li>)}
            </ul>
          </details>
        </div>
      )}
    </GamePopup>
  );
}
