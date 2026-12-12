// lib/lpc/sets.ts
// The old avatar pictures, each remade as an LPC look (Rowil 2026-12-12: no more pictures, LPC
// heroes only). A kid who bought a picture owns every piece of its look for free, and a kid still
// on a bought picture walks the map in its look until they visit the Stylist.
// The looks are made by tools/lpc/sets_src.py -> sets.json.
import setsJson from './sets.json';
import { ITEMS, SKINS, EYES, coloursOf, decodeLook, type Look } from './look';

export interface HeroSet {
  /** The old picture's file name, without .png (userpics_premium/<pic>.png). */
  pic: string;
  name: string;
  look: string;
}
export const HERO_SETS: HeroSet[] = setsJson.sets;
const BY_PIC: Record<string, HeroSet> = Object.fromEntries(HERO_SETS.map(s => [s.pic, s]));
/** Pictures that were copies of another one (the "Original" pictures). */
const SAME: Record<string, string> = setsJson.same;

/** The starting pictures every boy/girl had: kids on these get the School starter look instead. */
export const DEFAULT_PICS = new Set(['ssb3', 'ssg3']);

/** "/userpics/userpics_premium/orig_3.png" -> "orig_3". */
export function picOf(path: string | null | undefined): string | null {
  const m = path?.match(/([a-z0-9_]+)\.png$/i);
  return m ? m[1] : null;
}

/** The set a picture became, if any. */
export function setForPicture(path: string | null | undefined): HeroSet | undefined {
  const pic = picOf(path);
  return pic ? BY_PIC[SAME[pic] ?? pic] : undefined;
}

/** The look for a kid still on their old picture (null for the starting pictures). */
export function lookFromPicture(path: string | null | undefined): Look | null {
  const pic = picOf(path);
  if (!pic || DEFAULT_PICS.has(pic)) return null;
  const set = setForPicture(path);
  return set ? decodeLook(set.look) : null;
}

/** Inventory keys pictures were sold under (lib/userpicShop.ts): userpic_<pic>. */
const PIC_KEY = 'userpic_';

/** Sets a kid owns: every picture they bought, plus the one they were using. */
export function ownedSets(inventory: Partial<Record<string, number>>, currentPicture?: string | null): HeroSet[] {
  const out = new Set<HeroSet>();
  const add = (pic: string | null) => { const s = pic ? BY_PIC[SAME[pic] ?? pic] : undefined; if (s) out.add(s); };
  for (const [k, n] of Object.entries(inventory)) if ((n ?? 0) > 0 && k.startsWith(PIC_KEY)) add(k.slice(PIC_KEY.length));
  add(picOf(currentPicture));
  return [...out];
}

/** Item ids a kid owns through their sets. */
export function itemsFromSets(sets: HeroSet[]): Set<string> {
  const ids = new Set<string>();
  for (const s of sets) {
    for (const w of Object.values(decodeLook(s.look)?.wear ?? {})) if (ITEMS[w.id]) ids.add(w.id);
  }
  return ids;
}

// ── Bot classmates ─────────────────────────────────────────────────────────
// Each piece the remade pictures put on a boy or a girl, by slot: bots dress from their own
// gender's pieces (a boy never ends up in a skirt or a girl's bun), in random colours.
const isGirlSet = (pic: string) => /^(ssg|gsp)|girl/.test(pic);
const isBoySet = (pic: string) => /^(ssb|bsp)|boy/.test(pic);
function piecesFor(test: (pic: string) => boolean): Record<string, string[]> {
  const out: Record<string, Set<string>> = {};
  for (const s of HERO_SETS) {
    if (!test(s.pic)) continue;
    const look = decodeLook(s.look);
    if (!look) continue;
    for (const [slot, w] of Object.entries(look.wear)) (out[slot] ??= new Set()).add(w.id);
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v]]));
}
const NATURAL_HAIR = ['black', 'dark_brown', 'chestnut', 'light_brown', 'blonde', 'ginger'];
let pieces: { boy: Record<string, string[]>; girl: Record<string, string[]> } | null = null;

/** A bot's outfit for their gender, made up from their id (the same every time). */
export function botLookFor(id: string, gender: 'boy' | 'girl'): Look {
  pieces ??= { boy: piecesFor(isBoySet), girl: piecesFor(isGirlSet) };
  const pool = pieces[gender];
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619) >>> 0;
  const pick = <T,>(xs: T[]): T => { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; return xs[h % xs.length]; };
  const look: Look = { skin: pick(SKINS), eyes: pick(EYES), face: gender === 'girl' ? 'head_a' : 'head_b', wear: {} };
  for (const slot of ['hair', 'top', 'bottom', 'shoes', 'socks', 'hat']) {
    const ids = (pool[slot] ?? []).filter(i => ITEMS[i]);
    if (!ids.length) continue;
    // Socks and hats only some of the time, like the pictures.
    if ((slot === 'socks' || slot === 'hat') && pick([0, 1, 1])) continue;
    const item = ITEMS[pick(ids)];
    const natural = slot === 'hair' ? coloursOf(item).filter(c => NATURAL_HAIR.includes(c)) : [];
    look.wear[slot] = { id: item.id, colour: pick(natural.length ? natural : coloursOf(item)) };
  }
  return look;
}
