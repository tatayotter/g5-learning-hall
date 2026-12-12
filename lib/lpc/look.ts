// lib/lpc/look.ts
// A kid's outfit ("look") from the Stylist's shop, and how it's drawn. The art is LPC (Universal
// LPC Spritesheet generator, teen body), cut by tools/lpc/build_wardrobe.py into one small sheet per
// item (public/lpc/parts/) in the art's own colours, plus lib/lpc/wardrobe.json. Here the parts a kid
// wears are recoloured and stacked into ONE sheet (so the clothes can never fall out of step with
// the walk): 14 frames x 7 rows (walk front/right, right actions, walk back, run front/right/back),
// each 48 x 60.
//
// A look travels as a short string (the map shows it to other kids too): see encodeLook.
import catalogJson from './wardrobe.json';

export type WardrobeGroup = 'hair' | 'top' | 'bottom' | 'shoes' | 'hat' | 'extra' | 'base';

export interface WardrobeSlot { slot: string; material: string; source: string[]; colours: string[]; start: string }
export interface WardrobeLayer { z: number; src: string | null; variants: Record<string, string> | null }
export interface WardrobeItem {
  id: string;
  name: string;
  group: WardrobeGroup;
  /** The LPC type (glasses, necklace, cape...): extras of different types can be worn together. */
  type: string;
  price: number;
  layers: WardrobeLayer[];
  /** Recolourable parts and the colours offered for each. */
  slots: WardrobeSlot[];
  /** Items drawn once per colour (no recolour): the colours there are. */
  variants: string[] | null;
  icon: number;
  /** No run drawn for it (some skirts, capes, kimonos): its walk frames fill the run rows. */
  noRun?: boolean;
}
interface Catalog {
  frame: number;
  cols: number;
  iconSize: number;
  iconCols: number;
  palettes: Record<string, Record<string, string[]>>;
  items: WardrobeItem[];
}
export const WARDROBE = catalogJson as unknown as Catalog;
export const ITEMS: Record<string, WardrobeItem> = Object.fromEntries(WARDROBE.items.map(i => [i.id, i]));

/** The key a kid owns a bought item under (player_inventory, shop_items). */
export const outfitKey = (id: string) => `outfit_${id}`;

export const SKINS = WARDROBE.palettes.body ? Object.keys(WARDROBE.palettes.body) : ['olive'];
export const EYES = WARDROBE.palettes.eye ? Object.keys(WARDROBE.palettes.eye) : ['brown'];
export const FACES = ['head_a', 'head_b'].filter(id => ITEMS[id]);

export interface Worn { id: string; colour: string }
export interface Look {
  skin: string;
  eyes: string;
  face: string;
  /** What's worn, by slot (see slotOf). */
  wear: Record<string, Worn>;
}

/** One hair, one top (and a vest over it), one bottom, one pair of shoes (and socks), one hat;
 *  extras one of each type. */
export function slotOf(item: WardrobeItem): string {
  if (item.type === 'socks' || item.type === 'vest') return item.type;
  return item.group === 'extra' ? `extra:${item.type}` : item.group;
}

/** The colours a kid can pick for an item (its first slot's colours, or its colour files). */
export function coloursOf(item: WardrobeItem): string[] {
  return item.slots[0]?.colours ?? item.variants ?? [];
}
export function startColour(item: WardrobeItem): string {
  return item.slots[0]?.start ?? item.variants?.[0] ?? '';
}
/** A colour's swatch (middle of its ramp), for the colour buttons. */
export function swatch(item: WardrobeItem, colour: string): string {
  const s = item.slots[0];
  const ramp = s ? WARDROBE.palettes[s.material]?.[colour] : undefined;
  if (ramp) return ramp[Math.min(ramp.length - 1, Math.ceil(ramp.length * 0.6))];
  return VARIANT_SWATCH[colour] ?? '#888';
}
const VARIANT_SWATCH: Record<string, string> = {
  black: '#2b2b33', white: '#f2f0e6', red: '#c0392b', blue: '#2e6fd0', green: '#3f9a3a', purple: '#7b4bb3',
  brown: '#7a4a24', yellow: '#e7c234', pink: '#e98bb0', teal: '#2a9d9a', base: '#b9a37a', gold: '#e2b437',
  silver: '#c9ced6', gray: '#8a8a8a', bluegray: '#6d7f99', charcoal: '#45454d', forest: '#2f5d34',
};

/** The base outfit a hero starts in before changing anything (all free items): the School look
 *  (Rowil 2026-12-12), a white shirt with black pants, or a red skirt with white socks. */
export function starterLook(gender: 'boy' | 'girl'): Look {
  return gender === 'girl'
    ? { skin: 'olive', eyes: 'brown', face: 'head_a', wear: {
      hair: { id: 'hair_ponytail2', colour: 'black' },
      top: { id: 'clothes_tshirt_scoop', colour: 'white' },
      bottom: { id: 'legs_plain_skirt', colour: 'red' },
      socks: { id: 'socks_high_socks', colour: 'white' },
      shoes: { id: 'shoes_basic_shoes', colour: 'black' },
    } }
    : { skin: 'olive', eyes: 'brown', face: 'head_b', wear: {
      hair: { id: 'hair_plain', colour: 'black' },
      top: { id: 'clothes_tshirt_buttoned', colour: 'white' },
      bottom: { id: 'legs_long_pants', colour: 'black' },
      shoes: { id: 'shoes_basic_shoes', colour: 'black' },
    } };
}

/** A made-up look for a map bot, the same every time for the same bot. */
export function botLook(id: string): Look {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619) >>> 0;
  const pick = <T,>(xs: T[]): T => { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; return xs[h % xs.length]; };
  const look: Look = { skin: pick(SKINS), eyes: pick(EYES), face: pick(FACES), wear: {} };
  for (const g of ['hair', 'top', 'bottom', 'shoes'] as const) {
    const item = pick(WARDROBE.items.filter(i => i.group === g && i.type !== 'socks' && i.type !== 'vest'));
    look.wear[g] = { id: item.id, colour: pick(coloursOf(item)) };
  }
  if (pick([0, 0, 1])) {
    const hat = pick(WARDROBE.items.filter(i => i.group === 'hat'));
    look.wear.hat = { id: hat.id, colour: pick(coloursOf(hat)) };
  }
  return look;
}

// ── The string form ───────────────────────────────────────────────────────
// "1~olive~brown~head_a~hair_bob.dark_brown~clothes_tshirt.blue" — ids and colours are
// [a-z0-9_] so the separators never clash. Unknown ids (an older catalog) are dropped on read.
export function encodeLook(look: Look): string {
  const wear = Object.values(look.wear).map(w => `${w.id}.${w.colour}`).sort();
  return ['1', look.skin, look.eyes, look.face, ...wear].join('~');
}
export function decodeLook(s: string | null | undefined): Look | null {
  if (!s) return null;
  const [v, skin, eyes, face, ...wear] = s.split('~');
  if (v !== '1' || !skin) return null;
  const look: Look = { skin, eyes: eyes || 'brown', face: ITEMS[face] ? face : 'head_a', wear: {} };
  for (const w of wear) {
    const [id, colour] = w.split('.');
    const item = ITEMS[id];
    if (!item || item.group === 'base') continue;
    look.wear[slotOf(item)] = { id, colour: coloursOf(item).includes(colour) ? colour : startColour(item) };
  }
  return look;
}

/** A map sprite source for a look (MapCanvas -> TrainingMapScene). */
export const LOOK_PREFIX = 'lpc:';
export const lookSprite = (look: Look | string) => LOOK_PREFIX + (typeof look === 'string' ? look : encodeLook(look));

// ── Drawing ───────────────────────────────────────────────────────────────
export const FRAME_W = 48;
export const FRAME_H = 60;
const CROP_X = 8; // the 64 px LPC frame, cut to the space any part ever uses
const CROP_Y = 4;
export const SHEET_COLS = 14;
const SHEET_ROWS = 7;
/** Frame numbers in the composed sheet: each walk is its row's frames 1-8, frame 0 standing. */
export const WALK_DOWN = { idle: 0, first: 1, last: 8 };
export const WALK_RIGHT = { idle: SHEET_COLS, first: SHEET_COLS + 1, last: SHEET_COLS + 8 };
export const WALK_UP = { idle: SHEET_COLS * 3, first: SHEET_COLS * 3 + 1, last: SHEET_COLS * 3 + 8 };
/** The run (after a couple of seconds of walking): 8 frames down, right and up. */
export const RUN_DOWN = { first: SHEET_COLS * 4, last: SHEET_COLS * 4 + 7 };
export const RUN_RIGHT = { first: SHEET_COLS * 5, last: SHEET_COLS * 5 + 7 };
export const RUN_UP = { first: SHEET_COLS * 6, last: SHEET_COLS * 6 + 7 };
/** Whether this look plays the side run. Pieces with no run drawn would slide off the striding
 *  legs, so those looks walk faster to the side instead (up and down runs look fine). */
export function runsSideways(look: Look): boolean {
  return !Object.values(look.wear).some(w => ITEMS[w.id]?.noRun);
}
/** The right-facing actions (row 3): slash 0-5 (axe, pickaxe) and thrust 0-7 (watering can,
 *  shovel). Frame k of a tool's sheet (public/lpc/tools, tools/lpc/build_tools.py) goes with
 *  action frame k. */
export const ACTION = { slash: SHEET_COLS * 2, thrust: SHEET_COLS * 2 + 6 };

const imgCache = new Map<string, Promise<HTMLImageElement>>();
function loadImage(src: string): Promise<HTMLImageElement> {
  let p = imgCache.get(src);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => { imgCache.delete(src); reject(new Error(`load ${src}`)); };
      img.src = src;
    });
    imgCache.set(src, p);
  }
  return p;
}

const hexToInt = (h: string) => parseInt(h.slice(1), 16);

/** Source colour -> target colour (as 0xRRGGBB) for an item worn in `colour`. */
function recolourMap(item: WardrobeItem, colour: string, look: Look): Map<number, number> {
  const m = new Map<number, number>();
  item.slots.forEach((s, i) => {
    let want = i === 0 ? colour : s.start;
    if (item.group === 'base') want = s.material === 'eye' ? look.eyes : look.skin;
    const ramp = WARDROBE.palettes[s.material]?.[want];
    if (!ramp || ramp.length !== s.source.length) return;
    s.source.forEach((src, k) => m.set(hexToInt(src), hexToInt(ramp[k])));
  });
  return m;
}

function newCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Every part of a look, bottom layer first: [image url, recolour map]. */
function partsOf(look: Look): { src: string; map: Map<number, number>; z: number; order: number }[] {
  const worn: { item: WardrobeItem; colour: string }[] = [];
  for (const id of ['body', look.face]) if (ITEMS[id]) worn.push({ item: ITEMS[id], colour: look.skin });
  for (const w of Object.values(look.wear)) if (ITEMS[w.id]) worn.push({ item: ITEMS[w.id], colour: w.colour });
  const out: { src: string; map: Map<number, number>; z: number; order: number }[] = [];
  worn.forEach(({ item, colour }, order) => {
    const map = recolourMap(item, colour, look);
    for (const L of item.layers) {
      const src = L.src ?? (L.variants ? (L.variants[colour] ?? Object.values(L.variants)[0]) : null);
      if (src) out.push({ src: `${src}?v=${PARTS_VERSION}`, map, z: L.z, order });
    }
  });
  return out.sort((a, b) => a.z - b.z || a.order - b.order);
}

// Bumped when the parts' layout changes (v2: the action row, v3: back walk and run), so no device
// draws an old copy.
const PARTS_VERSION = 5;
const sheetCache = new Map<string, Promise<HTMLCanvasElement>>();

/** The kid's whole look as one sheet (14 x 7 frames of 48 x 60). Cached per look. */
export function composeLook(look: Look): Promise<HTMLCanvasElement> {
  const key = encodeLook(look);
  let p = sheetCache.get(key);
  if (!p) {
    p = (async () => {
      const parts = partsOf(look);
      const imgs = await Promise.all(parts.map(pt => loadImage(pt.src).catch(() => null)));
      const W = SHEET_COLS * 64, H = SHEET_ROWS * 64;
      const full = newCanvas(W, H);
      const ctx = full.getContext('2d', { willReadFrequently: true })!;
      const scratch = newCanvas(W, H);
      const sctx = scratch.getContext('2d', { willReadFrequently: true })!;
      parts.forEach((pt, i) => {
        const img = imgs[i];
        if (!img) return;
        if (!pt.map.size) { ctx.drawImage(img, 0, 0); return; }
        sctx.clearRect(0, 0, W, H);
        sctx.drawImage(img, 0, 0);
        const data = sctx.getImageData(0, 0, W, H);
        const d = data.data;
        for (let k = 0; k < d.length; k += 4) {
          if (!d[k + 3]) continue;
          const to = pt.map.get((d[k] << 16) | (d[k + 1] << 8) | d[k + 2]);
          if (to !== undefined) { d[k] = to >> 16; d[k + 1] = (to >> 8) & 255; d[k + 2] = to & 255; }
        }
        sctx.putImageData(data, 0, 0);
        ctx.drawImage(scratch, 0, 0);
      });
      // Cut every 64 px frame down to 48 x 60.
      const out = newCanvas(SHEET_COLS * FRAME_W, SHEET_ROWS * FRAME_H);
      const octx = out.getContext('2d')!;
      for (let r = 0; r < SHEET_ROWS; r++) {
        for (let c = 0; c < SHEET_COLS; c++) {
          octx.drawImage(full, c * 64 + CROP_X, r * 64 + CROP_Y, FRAME_W, FRAME_H, c * FRAME_W, r * FRAME_H, FRAME_W, FRAME_H);
        }
      }
      return out;
    })();
    sheetCache.set(key, p);
    p.catch(() => sheetCache.delete(key));
  }
  return p;
}

/** The look's sheet as a data URL (Phaser loads it like any sprite sheet). */
export async function lookSheetUrl(look: Look): Promise<string> {
  return (await composeLook(look)).toDataURL('image/png');
}
