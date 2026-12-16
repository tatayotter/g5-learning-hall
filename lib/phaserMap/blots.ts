// lib/phaserMap/blots.ts
// Map combat, step 1: Blots (spilled ink of the Forgetting, little slime curios drawn in code)
// wander the wild maps, spot the kid in their sight cone, chase, bump and spit ink. The kid's
// leader wisp fights them on its own in its element's way (fireballs, bubbles, leaf blades, a
// chain zap, a shadow dash, a light beam), each hit costing MP. The kid has HP and MP; at 0 HP
// they fall down and wake up in Inkwell Town. Looks and numbers follow the Blots playground and
// the "Wisp combat and map stats" doc (lib/mapCombat.ts).
//
// Everything runs in map art pixels (32 a tile) and is drawn the way the playground draws it,
// into four small canvases the size of the view in art pixels (so a phone paints a few hundred
// pixels across, then the graphics chip scales them up crisp): under the kid (ground marks, Blots
// behind the kid), over the kid (Blots in front, shots, bits), the glows (added light, so they
// shine through the night) and the top (marks, HP bars, numbers). Nothing is saved: HP, MP and
// the Blots live on this phone only.
import Phaser from 'phaser';
import { GLOW_DEPTH, type Transform } from './ambience';
import { viewRect } from './viewCull';
import { setTextureFilter } from './textureFilter';
import type { Element } from '@/lib/monsterConfig';
import {
  BASE_HIT, BLOT_HP, ELEMENTS, SHOT_MP, TIERS, WAKE_MP, blotLevelRange, elementBonus, levelGap, mapStats, tierFor,
  SPECIAL_MP, SPECIAL_CD, SPECIAL_NAME,
  type BlotKind, type CombatCurio, type MapStats, type Tier,
} from '@/lib/mapCombat';

const TILE = 32;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const easeIn = (t: number) => t * t;
type Ctx = CanvasRenderingContext2D;

function mkCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function hex(h: string): [number, number, number] { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
function rgba(h: string, a: number) { const [r, g, b] = hex(h); return `rgba(${r},${g},${b},${a})`; }
function artCanvas(rows: string[], pal: Record<string, string>) {
  const c = mkCanvas(rows[0].length, rows.length), x = c.getContext('2d')!;
  rows.forEach((r, yy) => [...r].forEach((ch, xx) => { if (ch === '.' || !pal[ch]) return; x.fillStyle = pal[ch]; x.fillRect(xx, yy, 1, 1); }));
  return c;
}

// ── settings ──────────────────────────────────────────────────────────────
export interface BlotsConfig {
  regionId: string;
  /** The region's element ('all' in Ledger's Heart: every Blot picks one). */
  regionElement: Element | 'all';
  kidLevel: number;
  /** The kid's team; team[leader] is the wisp that fights. */
  team: CombatCurio[];
  leader: number;
  /** The attack switch (off: the leader rests and MP refills). */
  attacksOn: boolean;
  /** Preview builds: Blots show up after a few seconds instead of after 2 minutes. */
  quickStart?: boolean;
}

export interface CombatHud {
  hp: number; maxHp: number; mp: number; maxMp: number;
  sleeping: boolean; knockedOut: boolean;
  /** The leader's special: ms of cooldown left (rounded), and whether a special is playing now. */
  specialCool: number; specialBusy: boolean;
}

export interface BlotsHooks {
  /** Whether a map tile can be walked on. */
  canWalk: (x: number, y: number) => boolean;
  onHud: (s: CombatHud) => void;
  onKnockedOut: () => void;
  /** The kid got hit (a red flash on their sprite). */
  kidHurt: () => void;
  /** A special starts: the kid plays its LPC move (lib/lpc/look.ts MOVE). */
  kidAct: (el: Element) => void;
  /** A special's burst shakes the screen a little (amp 1-3). */
  shake: (amp: number) => void;
  /** A Blot popped: how much ink it drips into the map jar (1 fair, 0.5 when it was 5-14 levels
   *  below the leader, 0 when it ran away scared or was a Splitter's small half). */
  onPop: (ink: number) => void;
}


/** Where the leader wisp is (world pixels, its body and the ground under it). */
export interface WispSpot { x: number; y: number; groundY: number }

// ── Blot art (playground's slimeGrid / sprite) ─────────────────────────────
type BodyType = 'melee' | 'ranged';
const SIZES: Record<BodyType, [number, number][]> = {
  melee: [[16, 13], [20, 16], [24, 19], [32, 24]],
  ranged: [[14, 16], [17, 20], [20, 23], [25, 29]],
};

function slimeGrid(type: BodyType, W: number, H: number) {
  const g: string[][] = [...Array(H)].map(() => Array(W).fill('.'));
  const cx = (W - 1) / 2, rx = (W - 2) / 2;
  const top = 2, bottom = H - 2, span = bottom - top;
  const hw = (t: number) => {
    if (type === 'ranged') {
      if (t < 0.72) { const u = t / 0.72; return rx * (0.18 + 0.82 * Math.pow(Math.sin(u * Math.PI / 2), 1.3)) + 0.3; }
      const u = (t - 0.72) / 0.28; return rx * Math.sqrt(Math.max(0, 1 - Math.pow(u, 4)));
    }
    if (t < 0.66) { const u = (0.66 - t) / 0.66; return rx * Math.sqrt(Math.max(0, 1 - u * u)); }
    const u = (t - 0.66) / 0.34; return rx * Math.sqrt(Math.max(0, 1 - Math.pow(u, 4)));
  };
  for (let y = top; y <= bottom; y++) {
    const w = hw((y - top + 0.5) / (span + 1));
    for (let x = 0; x < W; x++) if (Math.abs(x - cx) <= w - 0.2) g[y][x] = 'b';
  }
  let firstRow = g.findIndex(r => r.includes('b'));
  const mid = Math.round(cx);
  if (type === 'melee') { g[firstRow - 1][mid - 1] = 'b'; if (firstRow - 2 >= 0) g[firstRow - 2][mid - 2] = 'b'; }
  else { g[firstRow - 1][mid] = 'b'; if (firstRow - 2 >= 0) g[firstRow - 2][mid] = 'b'; }
  const body = (x: number, y: number) => y >= 0 && y < H && x >= 0 && x < W && g[y][x] !== '.' && g[y][x] !== 'o';
  firstRow = g.findIndex(r => r.includes('b'));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (g[y][x] !== 'b') continue;
    const t = (y - firstRow) / (bottom - firstRow);
    const nx = (x - cx) / Math.max(1, rx);
    const edgeR = !body(x + 1, y), edgeB = !body(x, y + 1), edgeL = !body(x - 1, y), edgeT = !body(x, y - 1);
    if (edgeB || t > 0.86 || (edgeR && t > 0.35) || (nx > 0.62 && t > 0.55)) g[y][x] = 'd';
    else if ((edgeT || edgeL) && t < 0.6 && nx < 0.35) g[y][x] = 'l';
    else if (nx < -0.1 && t < 0.42) g[y][x] = 'l';
  }
  const hy = firstRow + Math.round((bottom - firstRow) * (type === 'ranged' ? 0.34 : 0.22));
  const hx = Math.round(cx - rx * (type === 'ranged' ? 0.35 : 0.45));
  const set = (x: number, y: number, v: string) => { if (body(x, y)) g[y][x] = v; };
  set(hx, hy, 'h'); set(hx, hy + 1, 'h'); if (W >= 20) set(hx + 1, hy, 'h');
  set(hx + 1, hy - 1, 'l');
  // the curio seed inside (they are underdeveloped curios)
  const ky = firstRow + Math.round((bottom - firstRow) * 0.66), kx = Math.round(cx - rx * 0.25);
  if (W >= 19) { set(kx, ky - 1, 'c'); set(kx - 1, ky, 'c'); set(kx + 1, ky, 'c'); set(kx, ky + 1, 'c'); set(kx, ky, 'k'); }
  else { set(kx, ky, 'c'); set(kx + 1, ky + 1, 'c'); set(kx + 1, ky, 'k'); }
  set(Math.round(cx - rx * 0.55), bottom - 1, 'l');
  const out = g.map(r => r.slice());
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (g[y][x] !== '.') continue;
    if (body(x + 1, y) || body(x - 1, y) || body(x, y + 1) || body(x, y - 1)) out[y][x] = 'o';
  }
  return { grid: out, firstRow, bottom, cx, rx };
}

interface Spr {
  body: HTMLCanvasElement; white: HTMLCanvasElement; rim: HTMLCanvasElement | null;
  W: number; H: number; ey: number; e1: number; e2: number; e3: number | null;
  big: boolean; top: number; bot: number; spoutY: number; cx: number;
}
const SPR = new Map<string, Spr>();
function sprite(tier: number, type: BodyType, size: number): Spr {
  const key = `${tier}${type}${size}`;
  const have = SPR.get(key);
  if (have) return have;
  const T = TIERS[tier];
  const [W, H] = SIZES[type][size];
  const sg = slimeGrid(type, W, H);
  const pal: Record<string, string> = { b: T.b, l: T.l, h: T.h, d: T.d, o: T.o, c: T.c, k: T.k ?? T.l };
  const paint = (f: (ch: string) => string | undefined) => {
    const c = mkCanvas(W, H), x = c.getContext('2d')!;
    sg.grid.forEach((r, yy) => r.forEach((ch, xx) => { if (ch === '.') return; const col = f(ch); if (!col) return; x.fillStyle = col; x.fillRect(xx, yy, 1, 1); }));
    return c;
  };
  const body = paint(ch => pal[ch]);
  const white = paint(() => '#ffffff');
  let rim: HTMLCanvasElement | null = null;
  if (T.glow) {
    rim = mkCanvas(W + 4, H + 4);
    const rx = rim.getContext('2d')!;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) rx.drawImage(white, 2 + dx, 2 + dy);
    rx.globalCompositeOperation = 'source-in'; rx.fillStyle = T.glow; rx.fillRect(0, 0, W + 4, H + 4);
  }
  const ey = sg.firstRow + Math.round((sg.bottom - sg.firstRow) * (type === 'ranged' ? 0.5 : 0.4));
  const spr: Spr = {
    body, white, rim, W, H, ey,
    e1: Math.round(sg.cx + sg.rx * 0.12), e2: Math.round(sg.cx + sg.rx * 0.6),
    e3: size === 3 ? Math.round(sg.cx - sg.rx * 0.36) : null,
    big: size >= 2, top: sg.firstRow, bot: sg.bottom, spoutY: sg.firstRow - 2, cx: sg.cx,
  };
  SPR.set(key, spr);
  return spr;
}

// ── little pictures: marks, element badges, wisp colours ────────────────────
let ART: {
  bang: HTMLCanvasElement; huh: HTMLCanvasElement; sweat: HTMLCanvasElement; warn: HTMLCanvasElement;
  acc: Record<Element, HTMLCanvasElement[]>; blade: HTMLCanvasElement[];
} | null = null;
function art() {
  if (ART) return ART;
  const accPal: Record<Element, Record<string, string>> = {
    fire: { o: '#7a1e08', r: '#e0501e', y: '#ffa030', W: '#fff6d0', Y: '#ffd24a' },
    water: { o: '#0c2a6a', b: '#3c94f0', l: '#8fd0ff', w: '#ffffff' },
    leaf: { o: '#12400f', g: '#2a8a2a', l: '#5cc83c', w: '#a8f07a' },
    storm: { o: '#24166a', p: '#a99cff', y: '#fff07a', w: '#ffffff' },
    shadow: { o: '#14001f', d: '#3a0e6e', p: '#7a2cc0', w: '#d9a6ff' },
    light: { o: '#7a5a08', g: '#f2c21e', y: '#fff07a', w: '#ffffff' },
  };
  const accArt: Record<Element, string[][]> = {
    fire: [['..o..', '.oYo.', '.oyo.', 'oyYyo', 'oyWyo', 'orYro', '.ooo.'], ['.o...', '.oYo.', '.oyyo', 'oyYyo', 'oyWyo', 'orYro', '.ooo.']],
    water: [['..o..', '.olo.', '.obo.', 'oblbo', 'obwbo', 'obbbo', '.ooo.'], ['.....', '..o..', '.olo.', 'oblbo', 'obwbo', 'obbbo', '.ooo.']],
    leaf: [['.oo...oo.', 'owlo.olwo', '.olgogo..', '..oogo...', '....o....'], ['oo.....o.', 'wlo..olwo', 'olgo.go..', '..oogo...', '....o....']],
    storm: [['..oo', '.oyo', 'oywo', '.oyo', 'oyo.', 'oo..'], ['.oo.', 'oyo.', 'owyo', 'oyo.', '.oyo', '..oo']],
    shadow: [['.d...p.', 'dpd.pwp', '.dpdpd.', '..ddd..'], ['p...d..', 'wp.dpd.', '.pdpdd.', '..ddd..']],
    light: [['.ooooooo.', 'ogyywyygo', '.ooooooo.'], ['.ooooooo.', 'oyywyyygo', '.ooooooo.']],
  };
  const acc = {} as Record<Element, HTMLCanvasElement[]>;
  for (const el of ELEMENTS) acc[el] = accArt[el].map(rows => artCanvas(rows, accPal[el]));
  // the leaf wisp's spinning blades: 8 frames of a pointed leaf
  const blade: HTMLCanvasElement[] = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI, c = mkCanvas(9, 9), x = c.getContext('2d')!;
    for (let py = 0; py < 9; py++) for (let px = 0; px < 9; px++) {
      const dx = px - 4, dy = py - 4, u = dx * Math.cos(a) + dy * Math.sin(a), v = -dx * Math.sin(a) + dy * Math.cos(a);
      const half = 4.3, w = 1.7 * Math.sqrt(Math.max(0, 1 - (u / half) * (u / half)));
      if (Math.abs(u) > half || Math.abs(v) > w + 0.35) continue;
      x.fillStyle = Math.abs(v) > w - 0.6 ? '#1f6a1c' : Math.abs(v) < 0.5 ? '#e4ffbe' : u > 0 ? '#8fd84a' : '#5cc83c';
      x.fillRect(px, py, 1, 1);
    }
    blade.push(c);
  }
  ART = {
    bang: artCanvas(['.ooo.', '.oWo.', '.oWo.', '.oWo.', '.oWo.', '.ooo.', '.oWo.', '.ooo.'], { o: '#2a1505', W: '#ffd24a' }),
    huh: artCanvas(['ooooo', 'oWWWo', 'oooWo', '.oWWo', '.oWoo', '.ooo.', '.oWo.', '.ooo.'], { o: '#2a1505', W: '#f4f0e0' }),
    sweat: artCanvas(['..o..', '.oWo.', 'oWWWo', 'oWWWo', '.ooo.'], { o: '#1b4290', W: '#9ad8ff' }),
    warn: artCanvas(['...o...', '..oRo..', '..oWo..', '.oRWRo.', '.oRRRo.', 'oRRWRRo', 'ooooooo'], { o: '#4a0c0c', R: '#e4332a', W: '#ffffff' }),
    acc, blade,
  };
  return ART;
}

const WC: Record<Element, { W: string; Y: string; y: string; o: string; g: string }> = {
  fire: { W: '#fff6d0', Y: '#ffd24a', y: '#ffa030', o: '#e0501e', g: '#ff9a3c' },
  water: { W: '#eef8ff', Y: '#8fd0ff', y: '#3c94f0', o: '#1a52c4', g: '#6eb4ff' },
  leaf: { W: '#f2ffe8', Y: '#a8f07a', y: '#5cc83c', o: '#2a8a2a', g: '#96f06e' },
  storm: { W: '#ffffff', Y: '#e6e2ff', y: '#a99cff', o: '#6a4cf0', g: '#c8beff' },
  shadow: { W: '#f0dcff', Y: '#b46ce8', y: '#7a2cc0', o: '#3a0e6e', g: '#b46ce8' },
  light: { W: '#ffffff', Y: '#fffbd6', y: '#fff07a', o: '#f2c21e', g: '#fff0a0' },
};

const glowCache = new Map<string, HTMLCanvasElement>();
function glowSprite(col: string) {
  const have = glowCache.get(col);
  if (have) return have;
  const n = 64, c = mkCanvas(n, n), x = c.getContext('2d')!;
  const g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  g.addColorStop(0, rgba(col, 0.75)); g.addColorStop(0.4, rgba(col, 0.3)); g.addColorStop(1, rgba(col, 0));
  x.fillStyle = g; x.fillRect(0, 0, n, n);
  glowCache.set(col, c);
  return c;
}

// A 3 x 5 pixel font for the numbers and words over the fight (crisp, like the sprites).
const FONT: Record<string, string> = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
  F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010',
  K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '010101101101010',
  P: '110101110100100', Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010',
  Z: '111001010100111', '0': '111101101101111', '1': '010110010010111', '2': '110001010100111', '3': '110001010001110',
  '4': '101101111001001', '5': '111100110001110', '6': '011100111101111', '7': '111001010010010', '8': '111101111101111',
  '9': '111101111001110', '!': '010010010000010', '+': '000010111010000', '-': '000000111000000', "'": '010010000000000',
  ':': '000010000010000', '.': '000000000000010', '?': '110001010000010', ' ': '000000000000000', '/': '001001010100100',
};
function textWidth(s: string, k: number) { return (s.length * 4 - 1) * k; }
function pixelText(ctx: Ctx, s: string, x: number, y: number, k: number, col: string, outline = '#2a1505') {
  const up = s.toUpperCase();
  const w = textWidth(up, k);
  const cx = Math.round(x - w / 2);
  const cy = Math.round(y);
  const pass = (color: string, ox: number, oy: number) => {
    ctx.fillStyle = color;
    let px = cx;
    for (const ch of up) {
      const g = FONT[ch] ?? FONT['?'];
      for (let i = 0; i < 15; i++) if (g[i] === '1') ctx.fillRect(px + (i % 3) * k + ox, cy + Math.floor(i / 3) * k + oy, k, k);
      px += 4 * k;
    }
  };
  for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]]) pass(outline, ox, oy);
  pass(col, 0, 0);
}

// ── the four canvases ─────────────────────────────────────────────────────
class Layer {
  readonly tex: Phaser.Textures.CanvasTexture;
  readonly img: Phaser.GameObjects.Image;
  ctx: Ctx;
  ax0 = 0; ay0 = 0; drew = false; private had = false;
  constructor(scene: Phaser.Scene, key: string, depth: number, add = false) {
    if (scene.textures.exists(key)) scene.textures.remove(key);
    this.tex = scene.textures.createCanvas(key, 8, 8)!;
    setTextureFilter(this.tex, Phaser.Textures.FilterMode.NEAREST);
    this.ctx = this.tex.getContext();
    this.img = scene.add.image(0, 0, key).setOrigin(0, 0).setDepth(depth).setVisible(false);
    if (add) this.img.setBlendMode(Phaser.BlendModes.ADD);
  }
  begin(ax0: number, ay0: number, w: number, h: number) {
    if (this.tex.width !== w || this.tex.height !== h) { this.tex.setSize(w, h); this.ctx = this.tex.getContext(); }
    this.ax0 = ax0; this.ay0 = ay0;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.globalAlpha = 1; this.ctx.globalCompositeOperation = 'source-over';
    this.ctx.imageSmoothingEnabled = false;
    if (this.had) this.ctx.clearRect(0, 0, w, h);
    this.ctx.setTransform(1, 0, 0, 1, -ax0, -ay0);
    this.drew = false;
  }
  end(t: Transform) {
    const k = t.tileW / TILE;
    // Nothing drawn now nor last frame: skip the upload.
    if (this.drew || this.had) this.tex.refresh();
    this.had = this.drew;
    this.img.setVisible(this.drew).setPosition(t.offsetX + this.ax0 * k, t.offsetY + this.ay0 * k).setScale(k);
  }
  destroy() { this.img.destroy(); this.tex.destroy(); }
}

// ── the six specials (playground) ─────────────────────────────────────────
const RING_C = 520, RING_E = 430, RING_H = 1250, RING_OUT = 380, RING_R = 2.3 * TILE;
const SPEC_C: Record<Element, number> = { fire: RING_C, water: 480, leaf: 460, storm: 640, shadow: 500, light: 560 };
const WAVE_R = 3.2 * TILE, WAVE_E = 760, WAVE_O = 360;
const THORN_R = 1.75 * TILE, THORN_T = 5000;
const DARK: Record<Element, [string, number]> = { fire: ['#1e0a00', 0.35], water: ['#001830', 0.3], leaf: ['#0a1a04', 0.3], storm: ['#0a0628', 0.5], shadow: ['#14001f', 0.5], light: ['#1a1400', 0.2] };
const SPIRAL: Record<Element, string[]> = { fire: ['#ffa030', '#ffd24a', '#fff6d0'], water: ['#8fd0ff', '#eef8ff', '#3c94f0'], leaf: ['#a8f07a', '#5cc83c', '#f2ffe8'], storm: ['#e6e2ff', '#a99cff', '#ffffff'], shadow: ['#b46ce8', '#7a2cc0', '#f0dcff'], light: ['#fff07a', '#ffffff', '#fffbd6'] };
const ringRadius = (t: number) => (t < RING_C ? 0 : RING_R * easeOut(Math.min(1, (t - RING_C) / RING_E)));
const waveR = (u: number) => WAVE_R * easeOut(Math.min(1, u / WAVE_E));

// one pixel flame: layered columns, flickering
function drawFlame(ctx: Ctx, now: number, x: number, y: number, h: number, seed: number) {
  x = Math.round(x); y = Math.round(y);
  for (let i = 0; i < h; i++) {
    const u = i / h, w = Math.max(0, Math.round(4.6 * Math.pow(1 - u, 0.75) * (0.85 + 0.25 * Math.sin(now / 55 + seed + i * 0.9))));
    if (!w) continue;
    const sway = Math.round(Math.sin(now / 90 + seed + u * 3) * u * 2.4);
    ctx.fillStyle = u < 0.3 ? '#c8361a' : u < 0.6 ? '#ff6a20' : '#ffa030';
    ctx.fillRect(x - w + sway, y - i, w * 2, 1);
    if (w >= 2) { ctx.fillStyle = u < 0.5 ? '#ffd24a' : '#ffe68a'; ctx.fillRect(x - w + 1 + sway, y - i, w * 2 - 2, 1); }
    if (u < 0.5 && w >= 3) { ctx.fillStyle = '#fff6d0'; ctx.fillRect(x - Math.max(1, w - 3) + sway, y - i, Math.max(2, (w - 3) * 2), 1); }
  }
}
function drawWave(ctx: Ctx, now: number, x: number, y: number, h: number, seed: number, a: number) {
  x = Math.round(x); y = Math.round(y); const lean = Math.cos(a) >= 0 ? 1 : -1;
  ctx.fillStyle = '#d8f2ff'; ctx.fillRect(x - 5, y, 11, 1);
  for (let i = 0; i < h; i++) {
    const u = i / h, w = u < 0.8 ? 4 : 3, off = Math.round(lean * u * u * 2.5 + Math.sin(now / 90 + seed + i * 0.5) * 0.6);
    ctx.fillStyle = u < 0.35 ? '#1a52c4' : u < 0.7 ? '#3c94f0' : '#8fd0ff';
    ctx.fillRect(x - w + off, y - i, w * 2, 1);
    if (u > 0.3 && u < 0.85) { ctx.fillStyle = '#6eb4ff'; ctx.fillRect(x - w + off + 1, y - i, 1, 1); }
  }
  const tx = x + Math.round(lean * 2.5); ctx.fillStyle = '#ffffff'; ctx.fillRect(tx - 3, y - h, 6, 2); ctx.fillRect(tx + lean * 2, y - h + 1, 1, 1);
}
function drawVine(ctx: Ctx, now: number, x: number, y: number, h: number, seed: number, rose: boolean) {
  x = Math.round(x); y = Math.round(y);
  for (let i = 0; i < h; i++) {
    const u = i / h, sw = Math.round(Math.sin(now / 420 + seed + i * 0.35) * u * 1.6);
    ctx.fillStyle = i < 2 ? '#3a2a12' : '#1f4a14'; ctx.fillRect(x - 1 + sw, y - i, i < 2 ? 4 : 3, 1);
    ctx.fillStyle = i < 2 ? '#6a4a22' : u > 0.6 ? '#8fd84a' : '#5cc83c'; ctx.fillRect(x + sw, y - i, 1, 1);
    if (i % 4 === 2) { const sd = (i / 4) % 2 ? 1 : -1; ctx.fillStyle = '#f0e0b0'; ctx.fillRect(x + sw + (sd > 0 ? 2 : -2), y - i, 1, 1); ctx.fillStyle = '#1f4a14'; ctx.fillRect(x + sw + (sd > 0 ? 3 : -3), y - i - 1, 1, 1); }
    if (i % 6 === 4) { const sd = (i / 6) % 2 ? -1 : 1; ctx.fillStyle = '#a8f07a'; ctx.fillRect(x + sw + (sd > 0 ? 2 : -3), y - i - 1, 2, 1); }
  }
  if (rose && h > 6) { const sw = Math.round(Math.sin(now / 420 + seed + h * 0.35) * 1.6); ctx.fillStyle = '#7a1424'; ctx.fillRect(x - 1 + sw, y - h - 2, 3, 3); ctx.fillStyle = '#e4405a'; ctx.fillRect(x + sw, y - h - 2, 1, 2); ctx.fillRect(x - 1 + sw, y - h - 1, 1, 1); }
}
interface Spec {
  el: Element; t0: number; c: number; x: number; y: number; hit: Set<Blot>; burst?: boolean;
  segs?: { a: number; ph: number; h: number }[];
  flames?: { a: number; ph: number; h: number }[];
  queue?: { s?: Blot; x: number; y: number; at: number; done?: boolean }[];
}
interface Thorn { x: number; y: number; t0: number; r: number; vines: { a: number; o: number; ph: number; h: number; d: number; rose: boolean }[] }
interface Bolt { pts: { x: number; y: number }[]; br: { x: number; y: number }[][]; t0: number; x: number; y: number }

// ── the fight ─────────────────────────────────────────────────────────────
type BState = 'hidden' | 'spawn' | 'idle' | 'wander' | 'return' | 'flee' | 'alert' | 'chase' | 'lost' | 'attack' | 'spit' | 'dead';
interface Hop { fx: number; fy: number; tx: number; ty: number; t0: number; dur: number; h: number; landed?: boolean }
interface Blot {
  kind: BlotKind; el: Element; child: boolean; tier: number; type: BodyType; T: Tier; lv: number; bump: number;
  mult: number; flee: boolean; warn: boolean; spr: Spr;
  x: number; y: number; home: { x: number; y: number }; z: number; sx: number; sy: number; dir: number;
  look: number; lookGoal: { a: number; at: number } | null; state: BState; t0: number; until: number; hop: Hop | null;
  hp: number; maxHp: number; hpShow: number; flashAt: number; hurtAt: number; jig: { t0: number; a: number }; kb: { x: number; y: number };
  blinkAt: number; blinkUntil: number; mark: { c: HTMLCanvasElement; t0: number } | null; phase: number; cool: number; lostAt: number;
  inflate: number; shiver: number; charge: number; lean: number; spat: boolean; hopA: number | null;
  atk: { fx: number; fy: number; tx: number; ty: number; hit?: boolean; bx?: number; by?: number; ex?: number; ey?: number } | null;
  stunUntil: number; stunKind: 'stun' | 'root'; slowUntil: number; prickAt?: number; jumpOut?: number; strongAt: number; dripAt: number; angryAfter: boolean;
}
interface Part { k: 'goo' | 'dust' | 'spark' | 'leaf' | 'trail' | 'heal'; x: number; y: number; z: number; vx: number; vy: number; vz: number; t0: number; life: number; c: string; o?: string; s?: number; grav?: number; landed?: boolean }
interface Ring { x: number; y: number; t0: number; dur: number; c: string; r0: number; r1: number; flat: boolean; thick?: number }
interface Num { x: number; y: number; t0: number; txt: string; col: string; big: boolean; dx: number }
interface Glob { T: Tier; atk: number; fx: number; fy: number; fz: number; tx: number; ty: number; t0: number; dur: number; h: number }
interface Shot { x: number; y: number; z: number; t: Blot; el: 'fire' | 'water'; t0: number; lucky: boolean }
interface Blade { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: Blot; t0: number; spin: number; last: boolean; lucky: boolean; trail: { x: number; y: number; t: number }[] }
interface Strike { pts: { x: number; y: number }[]; t0: number; x: number; y: number }
interface Beam { t: Blot; t0: number }
interface Mote { x: number; y: number; t0: number; heal: number }
interface Puddle { x: number; y: number; t0: number; c: string; d: string; w: number }

const HOP_PRE = 110, HOP_LAND = 240;
const PART_CAP = 220;
const MAX_BLOTS = 5;
const START_DELAY = 120_000, QUICK_DELAY = 6_000;
const SPAWN_EVERY = 7000;
// Kid's HP and MP carry over from map to map (this tab only).
const KEEP: { hp: number | null; mp: number | null } = { hp: null, mp: null };

export default class BlotLayer {
  private back: Layer; private front: Layer; private glow: Layer; private top: Layer;
  private cfg: BlotsConfig | null = null;
  private stats: MapStats = mapStats(1, []);
  private leaderEl: Element = 'fire';
  private leaderLv = 1;
  private now = 0;
  private visitAt = 0;
  private spawnAt = 0;
  private hitStop = 0;
  private pendingStrong = false;
  private field: Blot[] = [];
  private parts: Part[] = [];
  private rings: Ring[] = [];
  private nums: Num[] = [];
  private globs: Glob[] = [];
  private shots: Shot[] = [];
  private blades: Blade[] = [];
  private strikes: Strike[] = [];
  private beams: Beam[] = [];
  private motes: Mote[] = [];
  private slashes: { x: number; y: number; t0: number }[] = [];
  private burns: { s: Blot; next: number; left: number; dmg: number }[] = [];
  private puddles: Puddle[] = [];
  private spec: Spec | null = null;
  private thorn: Thorn | null = null;
  private luck = 0;
  private luckUntil = 0;
  private specCd: Partial<Record<Element, number>> = {};
  private bolts: Bolt[] = [];
  private flash = { t0: -1e9, col: '#ffffff', a: 0 };
  private kid = { x: 0, y: 0, hp: 100, maxHp: 100, mp: 100, maxMp: 100, hurtAt: -1e9, safeUntil: 0, lastHitAt: -1e9, ko: false };
  private wisp = { x: 0, y: 0, lift: 24, cool: 0, sleep: false, zAt: 0, dash: null as null | { t0: number; fx: number; fy: number; fl: number; t: Blot; lucky: boolean }, pin: null as null | { x: number; y: number; lift: number } };
  private hudKey = '';
  private hudAt = 0;
  private night = 0;
  private readonly still: boolean;

  constructor(private scene: Phaser.Scene, private readonly hooks: BlotsHooks) {
    this.back = new Layer(scene, 'blots:back', 9.95);
    this.front = new Layer(scene, 'blots:front', 10.05);
    this.glow = new Layer(scene, 'blots:glow', GLOW_DEPTH - 0.05, true);
    this.top = new Layer(scene, 'blots:top', GLOW_DEPTH + 0.4);
    this.still = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  setConfig(cfg: BlotsConfig) {
    const was = this.cfg;
    this.cfg = cfg;
    const stats = mapStats(cfg.kidLevel, cfg.team);
    const lead = cfg.team[cfg.leader] ?? cfg.team[0];
    this.leaderEl = lead?.element ?? 'fire';
    this.leaderLv = lead?.level ?? 1;
    // A new map: start the calm time again, the old map's Blots go.
    if (!was || was.regionId !== cfg.regionId) {
      this.field = []; this.globs = []; this.shots = []; this.blades = []; this.burns = []; this.spec = null; this.thorn = null;
      this.visitAt = this.now;
      this.spawnAt = this.now + (cfg.quickStart ? QUICK_DELAY : START_DELAY);
    }
    this.stats = stats;
    const k = this.kid;
    k.maxHp = stats.maxHp; k.maxMp = stats.maxMp;
    // A kid who was knocked out on an old map (and woke in town) starts the next one at full HP.
    k.hp = k.ko ? 0 : Math.min(k.maxHp, KEEP.hp && KEEP.hp > 0 ? KEEP.hp : k.maxHp);
    k.mp = Math.min(k.maxMp, KEEP.mp ?? k.maxMp);
    for (const s of this.field) Object.assign(s, levelGap(this.leaderLv, s.lv));
    this.pushHud(true);
  }

  /** Back on their feet after a knock-out: full HP and a short safe time. In Inkwell Town, or
   *  right where they fell with a Rewrite Scroll (`inPlace`): ink letters swirl up and nearby
   *  Blots get pushed back a few tiles. */
  wake(inPlace = false) {
    const k = this.kid;
    k.ko = false; k.hp = k.maxHp; k.safeUntil = this.now + 2500; k.lastHitAt = this.now;
    KEEP.hp = k.hp;
    for (const s of this.field) {
      if (s.state === 'dead' || s.state === 'hidden') continue;
      if (inPlace) {
        const dx = s.x - k.x, dy = s.y - k.y, d = Math.hypot(dx, dy) || 1;
        if (d < 5 * TILE) s.kb = { x: (dx / d) * 1100, y: (dy / d) * 700 };
      }
      this.setState(s, 'return'); s.mark = { c: art().huh, t0: this.now };
    }
    if (inPlace) {
      for (let i = 0; i < 3; i++) this.rings.push({ x: k.x, y: k.y, t0: this.now + i * 120, dur: 520, c: '#e8d9a8', r0: 4, r1: 2.6 * TILE, flat: true });
      this.sparks(k.x, k.y, 10, '#fff4c8', 18, 70);
      this.num(k.x, k.y - 54, 'REWRITE!', '#fff1b0', true);
      this.hooks.shake(2);
    }
    this.pushHud(true);
  }

  /** For the Test knock-out button (preview only). */
  knockOut() { if (!this.kid.ko) { this.spec = null; this.kid.safeUntil = 0; this.hurtKid(this.kid.hp, this.kid.x + 10, this.kid.y); } }

  /** The special button: the leader's element's special (40 MP, then 12 s rest). */
  castSpecial(): boolean {
    const kid = this.kid, el = this.leaderEl;
    if (!this.cfg || kid.ko || this.spec) return false;
    if (this.now < (this.specCd[el] ?? 0)) return false;
    if (kid.mp < SPECIAL_MP) { this.num(kid.x, kid.y - 40, 'Need 40 MP', '#9ad8ff'); return false; }
    kid.mp -= SPECIAL_MP;
    this.specCd[el] = this.now + SPECIAL_CD;
    this.wisp.sleep = false;
    this.hooks.kidAct(el);
    this.num(kid.x, kid.y - 54, SPECIAL_NAME[el].toUpperCase() + '!', WC[el].Y, true);
    const S: Spec = { el, t0: this.now, c: SPEC_C[el], x: kid.x, y: kid.y, hit: new Set() };
    if (el === 'fire') S.flames = Array.from({ length: 30 }, (_, i) => ({ a: (i / 30) * Math.PI * 2 + rnd(-0.04, 0.04), ph: rnd(0, 6.28), h: rnd(0.75, 1.25) }));
    if (el === 'water') S.segs = Array.from({ length: 64 }, (_, i) => ({ a: (i / 64) * Math.PI * 2 + rnd(-0.03, 0.03), ph: rnd(0, 6.28), h: rnd(0.8, 1.2) }));
    this.spec = S;
    this.pushHud(true);
    return true;
  }

  /** Where the leader wisp should be drawn while it dashes (tiles, its lift included), or null. */
  wispPin(): { x: number; y: number } | null {
    const p = this.wisp.pin;
    return p ? { x: p.x / TILE, y: (p.y - p.lift) / TILE } : null;
  }

  // ── each frame ──
  update(t: Transform, dtMs: number, kidFeet: { x: number; y: number } | null, wisp: WispSpot | null, night: number) {
    if (!this.cfg || !kidFeet) { this.hideAll(); return; }
    const k = t.tileW / TILE;
    this.night = night;
    let step = Math.min(dtMs, 50);
    if (this.hitStop > 0) { this.hitStop -= dtMs; step = 0; }
    this.now += step;
    const dt = step / 1000;
    const kid = this.kid;
    kid.x = (kidFeet.x - t.offsetX) / k;
    kid.y = (kidFeet.y - t.offsetY) / k;
    if (wisp) {
      if (!this.wisp.dash) { this.wisp.x = (wisp.x - t.offsetX) / k; this.wisp.y = (wisp.groundY - t.offsetY) / k; this.wisp.lift = (wisp.groundY - wisp.y) / k; }
    } else { this.wisp.x = kid.x; this.wisp.y = kid.y; this.wisp.lift = 24; }

    this.updateKid(dt);
    this.spawn();
    for (const s of this.field) this.updateSlime(s, dt);
    for (let i = this.field.length - 1; i >= 0; i--) {
      const s = this.field[i];
      const far = Math.hypot(s.x - kid.x, s.y - kid.y) > 22 * TILE;
      if ((s.state === 'dead' && this.now - s.t0 > 1400) || far) this.field.splice(i, 1);
    }
    this.updateWisp(dt);
    this.updateSpecial(dt);
    this.updateBits(dt);
    this.draw(t);
    this.pushHud(false);
  }

  private hideAll() { for (const L of [this.back, this.front, this.glow, this.top]) L.img.setVisible(false); }

  destroy() { for (const L of [this.back, this.front, this.glow, this.top]) L.destroy(); }

  // ── HUD ──
  private pushHud(force: boolean) {
    const k = this.kid;
    KEEP.hp = k.hp; KEEP.mp = k.mp;
    if (!force && this.now - this.hudAt < 120) return;
    const cool = Math.max(0, (this.specCd[this.leaderEl] ?? 0) - this.now);
    const s: CombatHud = { hp: Math.ceil(k.hp), maxHp: k.maxHp, mp: Math.floor(k.mp), maxMp: k.maxMp, sleeping: this.wisp.sleep, knockedOut: k.ko, specialCool: Math.ceil(cool / 100) * 100, specialBusy: !!this.spec };
    const key = `${s.hp},${s.maxHp},${s.mp},${s.maxMp},${s.sleeping},${s.knockedOut},${s.specialCool},${s.specialBusy}`;
    if (!force && key === this.hudKey) return;
    this.hudKey = key; this.hudAt = this.now;
    this.hooks.onHud(s);
  }

  // ── the kid ──
  private updateKid(dt: number) {
    const kid = this.kid;
    if (kid.ko) return;
    kid.mp = Math.min(kid.maxMp, kid.mp + dt * this.stats.mpRate);
    if (this.now - kid.lastHitAt > 5000 && kid.hp < kid.maxHp) {
      kid.hp = Math.min(kid.maxHp, kid.hp + dt * kid.maxHp * this.stats.heal / 100);
      if (Math.random() < dt * 6) this.parts.push({ k: 'heal', x: kid.x + rnd(-6, 6), y: kid.y, z: rnd(4, 22), vx: 0, vy: 0, vz: rnd(14, 24), grav: 0, t0: this.now, life: rnd(500, 800), c: Math.random() < 0.5 ? '#fff07a' : '#b8ff9a' });
    }
  }

  private hurtKid(dmg: number, _fx: number, _fy: number) {
    const kid = this.kid;
    if (kid.ko || this.now < kid.safeUntil) return;
    kid.hp = Math.max(0, kid.hp - dmg); kid.hurtAt = this.now; kid.lastHitAt = this.now;
    this.num(kid.x, kid.y - 34, '-' + dmg, '#ff6a5a', dmg >= 10);
    this.hooks.kidHurt();
    if (kid.hp <= 0) {
      kid.ko = true;
      this.num(kid.x, kid.y - 44, "I'm too tired!", '#ffffff', true);
      for (const s of this.field) if (s.state !== 'dead' && s.state !== 'hidden') { this.setState(s, 'idle', 2500); s.hop = null; }
      this.globs = [];
      this.pushHud(true);
      this.hooks.onKnockedOut();
    }
  }

  // ── Blots appear (wild maps, never in the first 2 minutes of a visit) ──
  private spawn() {
    const cfg = this.cfg!;
    if (this.kid.ko || this.now < this.spawnAt) return;
    const want = Math.min(MAX_BLOTS, this.night > 0.5 ? 5 : 3);
    const alive = this.field.filter(s => s.state !== 'dead').length;
    if (alive >= want) return;
    this.spawnAt = this.now + SPAWN_EVERY * rnd(0.7, 1.3);
    const r = Math.random();
    const kind: BlotKind = r < 0.4 ? 'plain' : r < 0.62 ? 'spitter' : r < 0.8 ? 'splitter' : r < 0.92 ? 'sneaky' : 'brute';
    // A Sneaky Blot hides in the grass a little closer, on the kid's way.
    const spot = kind === 'sneaky' ? this.openSpot(4, 9) : this.openSpot(7, 13);
    if (!spot) return;
    const [lo, hi] = blotLevelRange(cfg.regionId);
    const lv = Math.round(rnd(lo, hi)) + (kind === 'brute' ? 5 : 0) + (this.night > 0.5 ? 5 : 0);
    const s = this.makeSlime(kind, lv, spot.x, spot.y, {});
    s.state = kind === 'sneaky' ? 'hidden' : 'spawn';
    this.field.push(s);
  }

  private walkable(x: number, y: number) { return this.hooks.canWalk(Math.floor(x / TILE), Math.floor(y / TILE)); }

  private openSpot(minT: number, maxT: number) {
    const kid = this.kid;
    for (let i = 0; i < 30; i++) {
      const a = rnd(0, Math.PI * 2), d = rnd(minT, maxT) * TILE;
      const x = kid.x + Math.cos(a) * d, y = kid.y + Math.sin(a) * d;
      const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
      if (this.hooks.canWalk(tx, ty) && this.hooks.canWalk(tx + 1, ty) && this.hooks.canWalk(tx - 1, ty)) return { x: (tx + 0.5) * TILE, y: (ty + 0.7) * TILE };
    }
    return null;
  }

  private regionEl(): Element {
    const e = this.cfg?.regionElement ?? 'all';
    return e === 'all' ? ELEMENTS[(Math.random() * 6) | 0] : e;
  }

  private makeSlime(kind: BlotKind, lv: number, x: number, y: number, o: { small?: boolean; child?: boolean; hpMul?: number; el?: Element }): Blot {
    const type: BodyType = kind === 'spitter' ? 'ranged' : 'melee', tier = tierFor(lv), T = TIERS[tier], brute = kind === 'brute';
    const size = brute ? 3 : o.small ? 0 : lv <= 10 ? 0 : lv <= 20 ? 1 : 2;
    const hp = Math.round(BLOT_HP * (brute ? 3 : 1) * (o.hpMul ?? 1));
    return {
      kind, el: o.el ?? this.regionEl(), child: !!o.child, tier, type, T, lv, bump: (8 + lv) * (brute ? 3 : 1),
      ...levelGap(this.leaderLv, lv),
      spr: sprite(tier, type, size), x, y, home: { x, y }, z: 0, sx: 1, sy: 1, dir: Math.random() < 0.5 ? 1 : -1,
      look: Math.random() * Math.PI * 2, lookGoal: null, state: 'idle', t0: this.now, until: this.now + rnd(600, 2200), hop: null,
      hp, maxHp: hp, hpShow: -1e9, flashAt: -1e9, hurtAt: -1e9, jig: { t0: -1e9, a: 0 }, kb: { x: 0, y: 0 },
      blinkAt: this.now + rnd(800, 3500), blinkUntil: 0, mark: null, phase: Math.random() * 6, cool: 0, lostAt: 0,
      inflate: 0, shiver: 0, charge: 0, lean: 0, spat: false, hopA: null, atk: null,
      stunUntil: 0, stunKind: 'stun', slowUntil: 0, strongAt: 0, dripAt: 0, angryAfter: false,
    };
  }

  // ── effects ──
  private burstGoo(x: number, y: number, T: Tier, n: number, power = 1) {
    for (let i = 0; i < n; i++) { const a = rnd(0, Math.PI * 2), sp = rnd(20, 55) * power; this.part({ k: 'goo', x, y, z: rnd(2, 8), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.6, vz: rnd(40, 90) * power, t0: this.now, life: rnd(500, 800), c: Math.random() < 0.3 ? T.l : T.b, o: T.d, s: Math.random() < 0.3 ? 2 : 1 }); }
  }
  private dust(x: number, y: number, n = 4, col = '#c9c2a4') {
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + rnd(-0.3, 0.3); this.part({ k: 'dust', x: x + Math.cos(a) * 4, y: y + Math.sin(a) * 2, z: 0, vx: Math.cos(a) * rnd(12, 22), vy: Math.sin(a) * rnd(5, 10), vz: rnd(4, 10), t0: this.now, life: rnd(300, 450), c: col }); }
  }
  private sparks(x: number, y: number, z: number, col: string, n: number, sp = 50) {
    for (let i = 0; i < n; i++) { const a = rnd(0, Math.PI * 2); this.part({ k: 'spark', x, y, z, vx: Math.cos(a) * rnd(sp * 0.4, sp), vy: Math.sin(a) * rnd(sp * 0.2, sp * 0.5), vz: rnd(-20, 40), t0: this.now, life: rnd(220, 420), c: col, grav: 0 }); }
  }
  private part(p: Part) {
    if (this.still && p.k !== 'heal') return;
    this.parts.push(p);
    if (this.parts.length > PART_CAP) this.parts.splice(0, this.parts.length - PART_CAP);
  }
  private elementHit(el: Element, x: number, y: number, z: number) {
    const c = WC[el];
    if (el === 'fire') { this.sparks(x, y, z, c.Y, 7, 55); this.sparks(x, y, z, c.o, 4, 35); }
    if (el === 'water') { this.rings.push({ x, y: y - z, t0: this.now, dur: 300, c: c.Y, r0: 2, r1: 12, flat: false }); for (let i = 0; i < 5; i++) this.part({ k: 'goo', x, y, z, vx: rnd(-35, 35), vy: rnd(-12, 12), vz: rnd(40, 80), t0: this.now, life: 450, c: c.Y, o: c.y, s: 1 }); }
    if (el === 'storm') this.sparks(x, y, z, c.y, 5, 60);
    this.rings.push({ x, y: y - z, t0: this.now, dur: 200, c: c.W, r0: 1, r1: 7, flat: false });
  }
  private num(x: number, y: number, txt: string, col: string, big = false) { this.nums.push({ x, y, t0: this.now, txt, col, big, dx: rnd(-6, 6) }); if (this.nums.length > 24) this.nums.shift(); }

  // ── Blot behaviour (the playground's) ──
  private setState(s: Blot, st: BState, dur = 0) { s.state = st; s.t0 = this.now; s.until = this.now + dur; s.hop = null; }

  private startHop(s: Blot, tx: number, ty: number, dur: number, h: number): boolean {
    if (!this.walkable(tx, ty)) return false;
    if (s.slowUntil > this.now) dur *= 1.45;
    s.hop = { fx: s.x, fy: s.y, tx, ty, t0: this.now, dur, h };
    if (Math.abs(tx - s.x) > 0.5) s.dir = tx > s.x ? 1 : -1;
    s.look = Math.atan2(ty - s.y, tx - s.x);
    return true;
  }
  // tries the way it wants, then a little to each side
  private hopToward(s: Blot, a: number, step: number, dur: number, h: number, yk = 1): boolean {
    for (const d of [0, 0.7, -0.7, 1.4, -1.4]) {
      if (this.startHop(s, s.x + Math.cos(a + d) * step, s.y + Math.sin(a + d) * step * yk, dur, h)) return true;
    }
    return false;
  }

  private hopUpdate(s: Blot): boolean {
    const H = s.hop; if (!H) return false;
    const t = this.now - H.t0;
    if (t < HOP_PRE) { const p = easeOut(Math.max(0, t) / HOP_PRE); s.sx = 1 + 0.2 * p; s.sy = 1 - 0.22 * p; s.z = 0; return true; }
    if (t < HOP_PRE + H.dur) {
      const p = (t - HOP_PRE) / H.dur, kk = Math.abs(p - 0.5) * 2;
      s.x = lerp(H.fx, H.tx, p); s.y = lerp(H.fy, H.ty, p); s.z = H.h * 4 * p * (1 - p);
      s.sy = 1 + 0.18 * kk; s.sx = 1 - 0.12 * kk; return true;
    }
    if (!H.landed) { H.landed = true; s.x = H.tx; s.y = H.ty; s.z = 0; this.dust(s.x, s.y, s.spr.big ? 5 : 3); s.jig = { t0: this.now, a: 0.26 }; }
    s.sx = 1; s.sy = 1;
    if (t < HOP_PRE + H.dur + HOP_LAND) return true;
    s.hop = null; return false;
  }

  private canSee(s: Blot, tx: number, ty: number) {
    const d = Math.hypot(tx - s.x, ty - s.y);
    if (d > s.T.view * TILE) return false;
    let a = Math.atan2(ty - s.y, tx - s.x) - s.look; a = Math.atan2(Math.sin(a), Math.cos(a));
    return Math.abs(a) < (40 * Math.PI) / 180;
  }

  private alert(s: Blot) {
    const A = art(), kid = this.kid;
    if (s.flee) { if (s.state !== 'flee' && s.state !== 'dead') { this.setState(s, 'flee', 2200); s.mark = { c: A.sweat, t0: this.now }; } return; }
    if (s.state === 'alert' || s.state === 'chase' || s.state === 'attack' || s.state === 'dead') return;
    this.setState(s, 'alert', 650); s.mark = { c: A.bang, t0: this.now };
    s.look = Math.atan2(kid.y - s.y, kid.x - s.x); s.dir = kid.x >= s.x ? 1 : -1;
  }

  private hurtSlime(s: Blot, dmg: number, fx: number, fy: number, crit: boolean) {
    if (s.state === 'dead') return;
    if (crit || this.pendingStrong || dmg >= 30) this.hitStop = Math.max(this.hitStop, crit && dmg >= 30 ? 70 : 45);
    s.hp -= dmg; s.flashAt = this.now; s.hurtAt = this.now; s.hpShow = this.now; s.jig = { t0: this.now, a: 0.32 };
    const d = Math.hypot(s.x - fx, s.y - fy) || 1; s.kb = { x: ((s.x - fx) / d) * 70, y: ((s.y - fy) / d) * 40 };
    this.burstGoo(s.x, s.y, s.T, crit ? 5 : 3, 0.8);
    const strong = this.pendingStrong; this.pendingStrong = false;
    this.num(s.x, s.y - s.z - s.spr.H - 4, String(dmg) + (crit ? '!' : ''), crit ? '#ffd24a' : strong ? '#ff9a3c' : '#ffffff', crit || strong);
    if (strong && this.now > s.strongAt) { s.strongAt = this.now + 1500; this.num(s.x, s.y - s.z - s.spr.H - 16, 'Strong!', '#ffb060'); }
    if (s.hp <= 0) { this.die(s); return; }
    this.alert(s);
  }

  private die(s: Blot) {
    this.setState(s, 'dead'); s.hp = 0; s.mark = null;
    const gap = this.leaderLv - s.lv;
    this.hooks.onPop(s.flee || s.child ? 0 : gap >= 5 ? 0.5 : 1);
    this.burstGoo(s.x, s.y, s.T, 10, 1.2); this.dust(s.x, s.y, 6);
    this.sparks(s.x, s.y, 6, s.T.h, 6, 40);
    this.rings.push({ x: s.x, y: s.y, t0: this.now, dur: 420, c: s.T.l, r0: 3, r1: 18, flat: true });
    if (s.kind === 'splitter' && !s.child) {
      for (const side of [-1, 1]) {
        const cx = s.x + side * 10;
        const c = this.makeSlime('splitter', s.lv, this.walkable(cx, s.y) ? cx : s.x, s.y + rnd(-3, 3), { small: true, child: true, hpMul: 1 / 3, el: s.el });
        c.state = 'spawn'; c.dir = side; c.kb = { x: side * 60, y: 0 }; c.angryAfter = true;
        this.field.push(c);
      }
    }
  }

  private updateSlime(s: Blot, dt: number) {
    const T = s.T, st = s.state, t = this.now - s.t0, kid = this.kid, A = art();
    s.sx = 1; s.sy = 1; s.z = 0;
    if (s.state !== 'dead') {
      const nx = s.x + s.kb.x * dt, ny = s.y + s.kb.y * dt;
      if (this.walkable(nx, ny)) { s.x = nx; s.y = ny; } else { s.kb.x = 0; s.kb.y = 0; }
    }
    const kd = Math.exp(-dt / 0.09); s.kb.x *= kd; s.kb.y *= kd;
    if (this.now > s.blinkAt) { s.blinkAt = this.now + rnd(1800, 4200); s.blinkUntil = this.now + 120; }
    const dKid = Math.hypot(kid.x - s.x, kid.y - s.y);
    const sees = !kid.ko && this.canSee(s, kid.x, kid.y);
    if (s.stunUntil > this.now && st !== 'dead') {
      s.hop = null;
      if (s.stunKind === 'root') return;
      s.sx = 1 + 0.05 * Math.sin(this.now / 28); s.sy = 1 - 0.04 * Math.sin(this.now / 28);
      if (Math.random() < dt * 5) this.sparks(s.x + rnd(-5, 5), s.y, s.spr.H * rnd(0.3, 0.9), '#e6e2ff', 2, 30);
      return;
    }

    if (st === 'hidden') {
      // a Sneaky Blot: two eyes in the grass, jumps out when the kid walks by
      if (!kid.ko && dKid < 1.7 * TILE) {
        this.setState(s, 'alert', 700); s.mark = { c: A.bang, t0: this.now }; s.jumpOut = this.now;
        s.dir = kid.x >= s.x ? 1 : -1; s.look = Math.atan2(kid.y - s.y, kid.x - s.x);
        const g = this.tuft();
        for (let i = 0; i < 8; i++) this.part({ k: 'leaf', x: s.x + rnd(-6, 6), y: s.y, z: rnd(2, 8), vx: rnd(-40, 40), vy: rnd(-10, 10), vz: rnd(30, 70), t0: this.now, life: 600, c: i % 2 ? g.l : g.b, grav: 120 });
      }
      return;
    } else if (st === 'spawn') {
      if (t > 520) { this.setState(s, 'idle', rnd(400, 1200)); if (s.angryAfter) { s.angryAfter = false; if (!kid.ko) this.alert(s); } }
    } else if (st === 'idle') {
      if (!s.lookGoal || this.now > s.lookGoal.at) s.lookGoal = { a: s.look + rnd(-1.4, 1.4), at: this.now + rnd(700, 1600) };
      s.look += (s.lookGoal.a - s.look) * Math.min(1, dt * 2.2);
      if (Math.cos(s.look) > 0.2) s.dir = 1; else if (Math.cos(s.look) < -0.2) s.dir = -1;
      if (sees) this.alert(s);
      else if (this.now > s.until) this.setState(s, 'wander', rnd(1200, 3200));
    } else if (st === 'wander' || st === 'return') {
      if (sees) { this.alert(s); return; }
      if (!this.hopUpdate(s)) {
        if (this.now > s.until && st === 'wander') { this.setState(s, 'idle', rnd(900, 2600)); return; }
        const toHome = Math.hypot(s.home.x - s.x, s.home.y - s.y);
        const a = toHome > 3 * TILE || st === 'return' ? Math.atan2(s.home.y - s.y, s.home.x - s.x) + rnd(-0.5, 0.5) : (s.hopA ?? rnd(0, 6.28)) + rnd(-0.9, 0.9);
        s.hopA = a;
        const step = rnd(14, 22) * (s.spr.big ? 1.15 : 1);
        if (this.hopToward(s, a, step, s.spr.big ? 420 : 360, s.spr.big ? 7 : 6, 0.8)) s.hop!.t0 += rnd(60, 260);
        else s.hopA = null;
        if (st === 'return' && toHome < 18) this.setState(s, 'idle', rnd(800, 2000));
      }
    } else if (st === 'flee') {
      if (!this.hopUpdate(s)) {
        if (this.now > s.until) { s.home = { x: s.x, y: s.y }; this.setState(s, 'idle', rnd(800, 1600)); return; }
        const a = Math.atan2(s.y - kid.y, s.x - kid.x) + rnd(-0.5, 0.5);
        if (this.hopToward(s, a, 26, 240, 6, 0.77)) s.hop!.t0 -= 40;
      }
    } else if (st === 'alert') {
      const p = clamp(t / 320, 0, 1); s.z = (s.jumpOut && this.now - s.jumpOut < 800 ? 16 : 7) * 4 * p * (1 - p);
      if (t < 320) { s.sy = 1 + 0.15 * (1 - p); s.sx = 1 - 0.1 * (1 - p); } else if (t < 420) { s.sy = 0.84; s.sx = 1.16; }
      if (this.now > s.until) this.setState(s, 'chase');
    } else if (st === 'chase') {
      if (kid.ko) { this.setState(s, 'return'); return; }
      s.look = Math.atan2(kid.y - s.y, kid.x - s.x);
      if (!sees && dKid > T.view * TILE * 1.4) {
        s.lostAt ||= this.now;
        if (this.now - s.lostAt > 1200) { s.lostAt = 0; this.setState(s, 'lost', 1000); s.mark = { c: A.huh, t0: this.now }; return; }
      } else s.lostAt = 0;
      if (!this.hopUpdate(s)) {
        if (s.type === 'melee' && dKid < 30 && this.now > s.cool) { this.setState(s, 'attack'); s.atk = { fx: s.x, fy: s.y, tx: kid.x - Math.sign(kid.x - s.x || 1) * 8, ty: kid.y + 2 }; return; }
        if (s.type === 'ranged') {
          if (dKid < 2.2 * TILE) {
            const a = Math.atan2(s.y - kid.y, s.x - kid.x) + rnd(-0.4, 0.4);
            this.hopToward(s, a, 22, 260, 6, 0.73); s.dir = kid.x >= s.x ? 1 : -1; return;
          }
          if (dKid < 4.2 * TILE && this.now > s.cool) { this.setState(s, 'spit'); s.dir = kid.x >= s.x ? 1 : -1; return; }
        }
        const a = Math.atan2(kid.y - s.y, kid.x - s.x) + rnd(-0.25, 0.25);
        const step = Math.min(dKid - (s.type === 'ranged' ? 3 * TILE : 22), rnd(24, 32));
        if (step > 4) this.hopToward(s, a, step, 260, 7);
      }
    } else if (st === 'lost') {
      if (sees) { this.alert(s); return; }
      s.look += Math.sin(this.now / 200) * dt * 2;
      if (this.now > s.until) this.setState(s, 'return');
    } else if (st === 'attack') this.doAttack(s, t);
    else if (st === 'spit') this.doSpit(s, t, kid.x, kid.y - 12);

    if (s.state !== 'dead' && s.state !== 'spawn' && this.now > s.dripAt) {
      s.dripAt = this.now + rnd(1800, 4200);
      if (s.dripAt - this.now < 4000) this.part({ k: 'goo', x: s.x - s.dir * s.spr.W * 0.3, y: s.y, z: 1, vx: -s.dir * 4, vy: 0, vz: 0, t0: this.now, life: 900, c: T.d, o: T.d, s: 1 });
    }
    const jt = this.now - s.jig.t0;
    if (jt < 700) { const d = Math.exp(-jt / 170) * s.jig.a; s.sy *= 1 - d * Math.cos(jt * 0.04); s.sx *= 1 + d * Math.cos(jt * 0.04); }
    if (s.state === 'idle' || s.state === 'lost' || (s.state === 'chase' && !s.hop)) { const b = Math.sin(this.now / 380 + s.phase); s.sy *= 1 + 0.035 * b; s.sx *= 1 - 0.03 * b; }
  }

  // melee: wind up, lunge, splat on the kid, bounce back
  private doAttack(s: Blot, t: number) {
    const A = s.atk!, tx = A.tx, ty = A.ty, kid = this.kid;
    if (t < 420) { const p = easeOut(Math.min(1, t / 300)); s.sy = 1 - 0.36 * p; s.sx = 1 + 0.32 * p; s.shiver = Math.sin(t * 0.25) * 0.7 * p; s.charge = p; s.look = Math.atan2(ty - A.fy, tx - A.fx); return; }
    s.shiver = 0; s.charge = 0;
    if (t < 700) { const p = (t - 420) / 280; s.x = lerp(A.fx, tx, easeIn(p) * 0.6 + p * 0.4); s.y = lerp(A.fy, ty, p); s.z = 12 * 4 * p * (1 - p); s.sx = 1.28; s.sy = 0.8; s.lean = 0.22; return; }
    s.lean = 0;
    if (!A.hit) {
      A.hit = true; s.jig = { t0: this.now, a: 0.4 };
      this.burstGoo(tx + s.dir * 6, ty, s.T, 8, 1);
      this.rings.push({ x: tx + s.dir * 6, y: ty - 10, t0: this.now, dur: 260, c: s.T.l, r0: 3, r1: 14, flat: false });
      this.puddles.push({ x: tx + s.dir * 4, y: ty + 1, t0: this.now, c: s.T.b, d: s.T.d, w: 10 });
      if (Math.hypot(kid.x - tx, kid.y - ty) < 24) this.hurtKid(s.bump, A.fx, A.fy); else this.num(tx, ty - 30, 'Miss', '#f4f0e0');
      A.bx = s.x; A.by = s.y;
      const back = Math.atan2(A.fy - ty, A.fx - tx);
      A.ex = s.x + Math.cos(back) * 22; A.ey = s.y + Math.sin(back) * 14;
      if (!this.walkable(A.ex, A.ey)) { A.ex = A.fx; A.ey = A.fy; }
    }
    if (t < 1020) { const p = (t - 700) / 320; s.x = lerp(A.bx!, A.ex!, p); s.y = lerp(A.by!, A.ey!, p); s.z = 6 * 4 * p * (1 - p); return; }
    s.cool = this.now + 1300; this.setState(s, 'chase');
  }

  // ranged: swell up, spit an ink glob in an arc
  private doSpit(s: Blot, t: number, tx: number, ty: number) {
    s.look = Math.atan2(ty + 20 - s.y, tx - s.x);
    if (t < 520) { const p = easeOut(t / 520); s.sy = 1 + 0.2 * p; s.sx = 1 + 0.12 * p; s.inflate = p; s.shiver = Math.sin(t * 0.3) * 0.5 * p; s.charge = p; return; }
    if (!s.spat) {
      s.spat = true; s.inflate = 0; s.shiver = 0; s.charge = 0; s.jig = { t0: this.now, a: 0.35 };
      const sx = s.x + s.dir * 3, sy = s.y, sz = s.spr.H - 2;
      const d = Math.hypot(tx - sx, ty + 20 - sy);
      this.globs.push({ T: s.T, atk: s.bump, fx: sx, fy: sy, fz: sz, tx, ty: ty + 20, t0: this.now, dur: 320 + d * 1.6, h: 18 + d * 0.12 });
      this.sparks(sx, sy, sz + 2, s.T.l, 4, 30);
    }
    if (t < 520 + 160) { const p = (t - 520) / 160; s.sy = 0.8 + 0.2 * p; s.sx = 1.15 - 0.15 * p; return; }
    s.spat = false;
    s.cool = this.now + 1800; this.setState(s, 'chase');
  }

  // ── the leader wisp fights ──
  private sleepy(): boolean {
    const w = this.wisp, kid = this.kid;
    if (!w.sleep && kid.mp < SHOT_MP) w.sleep = true;
    if (w.sleep && kid.mp >= WAKE_MP) { w.sleep = false; this.sparks(w.x, w.y, w.lift, WC[this.leaderEl].Y, 6, 30); }
    if (w.sleep && this.now > w.zAt) { w.zAt = this.now + 1400; this.num(w.x, w.y - w.lift - 6, 'Zzz', '#c8d8ff'); }
    return w.sleep;
  }

  private alive(s: Blot) { return s.state !== 'dead' && s.state !== 'spawn' && s.state !== 'hidden'; }

  private hitRoll(t: Blot, k: number, lucky: boolean, bonus = 0, el: Element = this.leaderEl) {
    const crit = lucky || Math.random() < this.stats.crit + bonus, e = elementBonus(el, t.el);
    this.pendingStrong = e > 1;
    return { crit, dmg: Math.max(1, Math.round(BASE_HIT * k * e * (1 + this.stats.power) * t.mult * (crit ? 2 : 1))) };
  }

  private updateWisp(_dt: number) {
    const w = this.wisp, kid = this.kid;
    if (w.dash) { this.dashUpdate(); return; }
    const sleeping = this.sleepy();
    if (!this.cfg!.attacksOn || kid.ko || sleeping || this.now < w.cool) return;
    const range = this.leaderEl === 'leaf' ? 2.6 * TILE : 3.6 * TILE;
    const targets = this.field.filter(s => this.alive(s) && Math.hypot(s.x - kid.x, s.y - kid.y) < range);
    if (!targets.length) return;
    const busy = (s: Blot) => (s.state === 'chase' || s.state === 'attack' || s.state === 'spit') ? 1 : 0;
    targets.sort((p, q) => (busy(q) - busy(p)) || (Math.hypot(p.x - kid.x, p.y - kid.y) - Math.hypot(q.x - kid.x, q.y - kid.y)));
    this.wispAttack(targets[0]);
  }

  private wispAttack(t: Blot) {
    const w = this.wisp, el = this.leaderEl, lucky = this.useLuck();
    let cd = 1000 / (1 + this.stats.speed);
    this.sparks(w.x, w.y, w.lift, WC[el].Y, 3, 25);
    if (el === 'fire' || el === 'water') this.shots.push({ x: w.x, y: w.y, z: w.lift, t, el, t0: this.now, lucky });
    else if (el === 'leaf') this.leafBlades(t, lucky);
    else if (el === 'storm') this.chainZap(t, lucky);
    else if (el === 'shadow') { w.dash = { t0: this.now, fx: w.x, fy: w.y, fl: w.lift, t, lucky }; cd *= 1.4; }
    else if (el === 'light') this.lightBeam(t, lucky);
    w.cool = this.now + cd;
    this.kid.mp = Math.max(0, this.kid.mp - SHOT_MP);
  }

  private leafBlades(t: Blot, lucky = false) {
    const w = this.wisp, a0 = Math.atan2(t.y - w.y, t.x - w.x);
    for (let i = 0; i < 3; i++) {
      const a = a0 + (i - 1) * 0.75, sp = 120;
      this.blades.push({ x: w.x, y: w.y, z: w.lift, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.7, vz: 20, t, t0: this.now + i * 70, spin: rnd(0, 8), last: i === 2, lucky: lucky && i === 0, trail: [] });
    }
  }

  private jag(ax: number, ay: number, bx: number, by: number): Strike {
    const n = Math.max(4, Math.round(Math.hypot(bx - ax, by - ay) / 6)), pts: { x: number; y: number }[] = [];
    for (let i = 0; i <= n; i++) { const p = i / n; pts.push({ x: lerp(ax, bx, p) + (i && i < n ? rnd(-2.5, 2.5) : 0), y: lerp(ay, by, p) + (i && i < n ? rnd(-2.5, 2.5) : 0) }); }
    return { pts, t0: this.now, x: bx, y: by };
  }

  private chainZap(t: Blot, lucky = false) {
    const w = this.wisp, chain = [t];
    while (chain.length < 3) {
      const last = chain[chain.length - 1];
      const nx = this.field.filter(s => this.alive(s) && !chain.includes(s) && Math.hypot(s.x - last.x, s.y - last.y) < 2.5 * TILE)
        .sort((p, q) => Math.hypot(p.x - last.x, p.y - last.y) - Math.hypot(q.x - last.x, q.y - last.y))[0];
      if (!nx) break;
      chain.push(nx);
    }
    let ax = w.x, ay = w.y - w.lift - 3;
    chain.forEach((s, i) => {
      const bx = s.x, by = s.y - s.spr.H * 0.5;
      this.strikes.push(this.jag(ax, ay, bx, by)); ax = bx; ay = by;
      const { dmg, crit } = this.hitRoll(s, 0.8, lucky && i === 0);
      if (lucky && i === 0) this.luckyHit(s, s.spr.H * 0.5);
      this.hurtSlime(s, dmg, s.x, s.y - 0.1, crit); s.kb = { x: 0, y: 0 }; this.elementHit('storm', s.x, s.y, s.spr.H * 0.5);
      if (s.state !== 'dead' && Math.random() < 0.12) { s.stunUntil = this.now + 800; s.stunKind = 'stun'; s.hop = null; }
    });
  }

  private dashUpdate() {
    const w = this.wisp, D = w.dash!, t = D.t, kid = this.kid, p = (this.now - D.t0) / 170;
    if (t.state === 'dead') { w.dash = null; w.pin = null; return; }
    const side = t.x - kid.x >= 0 ? 1 : -1, bx = t.x + side * (t.spr.W * 0.5 + 4), by = t.y + 1, bl = t.spr.H * 0.5;
    if (p < 1) {
      const e = easeIn(p);
      w.pin = { x: lerp(D.fx, bx, e), y: lerp(D.fy, by, e), lift: lerp(D.fl, bl, e) };
      if (Math.random() < 0.8) this.part({ k: 'dust', x: w.pin.x, y: w.pin.y, z: w.pin.lift - 3, vx: 0, vy: 0, vz: 6, t0: this.now, life: 300, c: '#7a2cc0' });
      return;
    }
    const { dmg, crit } = this.hitRoll(t, 1.6, D.lucky, 0.15);
    if (D.lucky) this.luckyHit(t, bl);
    this.hurtSlime(t, dmg, kid.x, kid.y, crit); this.slashes.push({ x: t.x, y: t.y - bl, t0: this.now });
    this.sparks(t.x, t.y, bl, '#b46ce8', 8, 50); this.sparks(t.x, t.y, bl, '#f0dcff', 4, 40);
    w.dash = null;
    // a beat behind the Blot, then it floats home
    setTimeout(() => { this.wisp.pin = null; }, 160);
  }

  private lightBeam(t: Blot, lucky = false) {
    this.beams.push({ t, t0: this.now });
    const tz = t.spr.H * 0.5, { dmg, crit } = this.hitRoll(t, 0.8, lucky);
    if (lucky) this.luckyHit(t, tz);
    this.hurtSlime(t, dmg, this.kid.x, this.kid.y, crit); this.sparks(t.x, t.y, tz, '#fff07a', 6, 40);
    this.motes.push({ x: t.x, y: t.y - tz, t0: this.now + 120, heal: Math.max(1, Math.round(this.kid.maxHp * 0.01)) });
  }

  private waterHit(t: Blot, tz: number, lucky: boolean) {
    const { dmg, crit } = this.hitRoll(t, 0.8, lucky);
    if (lucky) this.luckyHit(t, tz);
    this.hurtSlime(t, dmg, this.kid.x, this.kid.y, crit); this.elementHit('water', t.x, t.y, tz); t.slowUntil = this.now + 2000;
    this.rings.push({ x: t.x, y: t.y, t0: this.now, dur: 340, c: '#8fd0ff', r0: 3, r1: 24, flat: true });
    for (const s of this.field) if (s !== t && this.alive(s) && Math.hypot(s.x - t.x, s.y - t.y) < 24) { const r = this.hitRoll(s, 0.5, false); this.hurtSlime(s, r.dmg, t.x, t.y, r.crit); s.slowUntil = this.now + 2000; }
  }

  // ── specials (the playground's six) ──
  private useLuck() { if (this.luck > 0 && this.now < this.luckUntil) { this.luck--; return true; } return false; }
  private luckyHit(t: Blot, tz: number) {
    this.slashes.push({ x: t.x, y: t.y - tz, t0: this.now });
    this.sparks(t.x, t.y, tz, '#ffd24a', 10, 70); this.sparks(t.x, t.y, tz, '#b46ce8', 8, 50);
    this.num(t.x, t.y - t.spr.H - 14, 'Lucky Hit!', '#d9a6ff');
  }
  private healKid(frac: number) {
    const kid = this.kid, n = Math.round(kid.maxHp * frac);
    kid.hp = Math.min(kid.maxHp, kid.hp + n);
    this.num(kid.x, kid.y - 44, '+' + n, '#9be36a', true);
    for (let i = 0; i < 26; i++) this.part({ k: 'heal', x: kid.x + rnd(-10, 10), y: kid.y + rnd(-3, 3), z: rnd(0, 20), vx: 0, vy: 0, vz: rnd(16, 34), grav: 0, t0: this.now + rnd(0, 400), life: rnd(600, 1000), c: Math.random() < 0.5 ? '#fff07a' : '#b8ff9a' });
  }
  private burstAt(amp: number, col: string, a = 0.5) {
    if (!this.still) this.hooks.shake(amp);
    this.flash = { t0: this.now, col, a };
  }
  private inside(s: Blot, cx: number, cy: number, r: number) { return Math.hypot(s.x - cx, (s.y - cy) / 0.55) <= r; }
  private specHit(s: Blot, el: Element, k: number, fx: number, fy: number) {
    const crit = Math.random() < this.stats.crit, e = elementBonus(el, s.el);
    this.pendingStrong = e > 1;
    this.hurtSlime(s, Math.max(1, Math.round(BASE_HIT * k * e * (1 + this.stats.power) * s.mult * (crit ? 2 : 1))), fx, fy, crit);
  }

  private updateSpecial(dt: number) {
    this.updateThorn(dt);
    if (this.luck > 0 && this.now > this.luckUntil) this.luck = 0;
    const S = this.spec; if (!S) return;
    const t = this.now - S.t0, el = S.el, w = this.wisp, now = this.now;
    if (t < S.c) { // charge: bits of the element swirl in to the kid
      const cols = SPIRAL[el], far = el === 'light' ? 60 : 40;
      for (let i = 0; i < 3; i++) { const a = rnd(0, 6.28), d = rnd(far * 0.65, far); this.part({ k: 'spark', x: S.x + Math.cos(a) * d, y: S.y + Math.sin(a) * d * 0.55, z: rnd(2, 24), vx: -Math.cos(a) * d * 2.2 - Math.sin(a) * 30, vy: -Math.sin(a) * d * 1.2 + Math.cos(a) * 16, vz: rnd(-5, 10), t0: now, life: 380, c: cols[i % 3], grav: 0 }); }
      if (el === 'shadow' && Math.random() < 0.7) this.part({ k: 'dust', x: S.x + rnd(-14, 14), y: S.y + rnd(-6, 6), z: 0, vx: rnd(-6, 6), vy: 0, vz: 6, t0: now, life: 700, c: Math.random() < 0.5 ? '#3a0e6e' : '#7a2cc0' });
      if (el === 'storm' && Math.random() < 0.5) this.sparks(w.x, w.y, w.lift, '#ffffff', 2, 70);
      if (el === 'leaf' && Math.random() < 0.5) this.part({ k: 'leaf', x: S.x + rnd(-20, 20), y: S.y + rnd(-8, 8), z: rnd(20, 30), vx: rnd(-20, 20), vy: 0, vz: -10, t0: now, life: 600, c: Math.random() < 0.5 ? '#a8f07a' : '#5cc83c', grav: 40 });
      return;
    }
    const u = t - S.c;
    if (!S.burst) { S.burst = true; this.specBurst(S); }
    if (el === 'fire') {
      const r = ringRadius(t);
      for (const s of this.field) {
        if (!this.alive(s) || S.hit.has(s) || !this.inside(s, S.x, S.y, r + 4)) continue;
        S.hit.add(s);
        this.specHit(s, 'fire', 3, S.x, S.y);
        s.kb.x *= 2.4; s.kb.y *= 2.4; s.jig = { t0: now, a: 0.5 };
        if ((s.state as BState) !== 'dead') this.burns.push({ s, next: now + 1000, left: 3, dmg: 3 });
        this.sparks(s.x, s.y, s.spr.H * 0.5, '#ffd24a', 8, 60);
      }
      if (t < RING_C + RING_E + RING_H && Math.random() < 0.9) { const f = S.flames![(Math.random() * S.flames!.length) | 0]; this.part({ k: 'spark', x: S.x + Math.cos(f.a) * r, y: S.y + Math.sin(f.a) * r * 0.55, z: rnd(6, 14), vx: rnd(-6, 6), vy: 0, vz: rnd(20, 40), t0: now, life: rnd(400, 700), c: Math.random() < 0.5 ? '#ffa030' : '#ffd24a', grav: 0 }); }
      if (t > RING_C + RING_E + RING_H + RING_OUT) this.spec = null;
    } else if (el === 'water') {
      const r = waveR(u);
      for (const s of this.field) {
        if (!this.alive(s) || S.hit.has(s) || !this.inside(s, S.x, S.y, r + 4)) continue;
        S.hit.add(s); const dx = s.x - S.x, dy = (s.y - S.y) / 0.55, d = Math.hypot(dx, dy) || 1;
        s.hop = null; if (s.state === 'attack' || s.state === 'spit') this.setState(s, 'chase');
        s.kb = { x: (dx / d) * 300, y: (dy / d) * 170 }; s.jig = { t0: now, a: 0.5 }; s.slowUntil = now + 2000; s.flashAt = now;
        for (let i = 0; i < 8; i++) this.part({ k: 'goo', x: s.x, y: s.y, z: s.spr.H * 0.5, vx: rnd(-40, 40), vy: rnd(-12, 12), vz: rnd(40, 90), t0: now, life: 500, c: i % 2 ? '#8fd0ff' : '#eef8ff', o: '#3c94f0', s: 1 });
        this.num(s.x, s.y - s.spr.H - 4, 'Slow', '#8fd0ff');
      }
      if (u < WAVE_E) for (let i = 0; i < 3; i++) { const g = S.segs![(Math.random() * S.segs!.length) | 0]; this.part({ k: 'goo', x: S.x + Math.cos(g.a) * r, y: S.y + Math.sin(g.a) * r * 0.55, z: rnd(6, 12), vx: Math.cos(g.a) * rnd(20, 50), vy: Math.sin(g.a) * rnd(8, 20), vz: rnd(30, 70), t0: now, life: 450, c: Math.random() < 0.5 ? '#eef8ff' : '#8fd0ff', o: '#3c94f0', s: 1 }); }
      if (u > WAVE_E + WAVE_O) this.spec = null;
    } else if (el === 'storm') {
      const Q = S.queue!;
      for (const q of Q) if (!q.done && now >= q.at) { q.done = true; this.strike(q); }
      if (Q.every(q => q.done) && now - Q[Q.length - 1].at > 500) this.spec = null;
    } else if (el === 'leaf') { if (u > 450) this.spec = null; }
    else if (el === 'shadow') { if (u > 700) this.spec = null; }
    else if (el === 'light') {
      if (u < 900 && Math.random() < 0.8) this.part({ k: 'heal', x: S.x + rnd(-14, 14), y: S.y + rnd(-5, 5), z: rnd(0, 8), vx: 0, vy: 0, vz: rnd(24, 44), grav: 0, t0: now, life: rnd(600, 900), c: Math.random() < 0.6 ? '#fff6b0' : '#ffffff' });
      if (u > 1300) this.spec = null;
    }
    if (!this.spec) this.pushHud(true);
  }

  private specBurst(S: Spec) {
    const el = S.el, x = S.x, y = S.y, now = this.now, kid = this.kid, w = this.wisp;
    if (el === 'fire') {
      this.burstAt(3, '#ffbe6e', 0.55);
      for (const [d, c, dur] of [[0, '#fff6d0', 260], [40, '#ffd24a', 420], [90, '#ff6a20', 560]] as const) this.rings.push({ x, y, t0: now + d, dur, c, r0: 4, r1: RING_R * 1.15, flat: true, thick: 2 });
      for (let i = 0; i < 46; i++) { const a = rnd(0, 6.28), sp = rnd(70, 160); this.part({ k: 'spark', x, y, z: rnd(2, 10), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.55, vz: rnd(10, 60), t0: now, life: rnd(350, 650), c: ['#fff6d0', '#ffd24a', '#ffa030', '#e0501e'][i % 4], grav: 40 }); }
      this.dust(x, y, 10, '#8a6a4a');
    }
    if (el === 'water') {
      this.burstAt(2.5, '#9fdcff'); this.healKid(0.2);
      for (const [d, c, dur] of [[0, '#eef8ff', 300], [50, '#8fd0ff', 480], [110, '#3c94f0', 620]] as const) this.rings.push({ x, y, t0: now + d, dur, c, r0: 4, r1: WAVE_R * 1.05, flat: true, thick: 2 });
      for (let i = 0; i < 46; i++) { const a = rnd(0, 6.28), sp = rnd(5, 30); this.part({ k: 'goo', x: x + rnd(-4, 4), y: y + rnd(-2, 2), z: rnd(6, 16), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.5, vz: rnd(90, 170), t0: now, life: rnd(700, 1000), c: ['#eef8ff', '#8fd0ff', '#3c94f0'][i % 3], o: '#1a52c4', s: i % 4 ? 1 : 2 }); }
    }
    if (el === 'leaf') {
      this.burstAt(2, '#c8ff9a');
      this.thorn = { x, y, t0: now, r: THORN_R, vines: Array.from({ length: 34 }, (_, i) => ({ a: (i / 34) * Math.PI * 2 + rnd(-0.04, 0.04), o: rnd(-2, 2), ph: rnd(0, 6.28), h: rnd(0.75, 1.3), d: rnd(0, 160) + (i % 2) * 60, rose: i % 4 === 0 })) };
      for (const [d, c, dur] of [[0, '#f2ffe8', 260], [60, '#96f06e', 460]] as const) this.rings.push({ x, y, t0: now + d, dur, c, r0: 4, r1: THORN_R * 1.1, flat: true, thick: 2 });
      for (let i = 0; i < 28; i++) { const a = rnd(0, 6.28); this.part({ k: 'leaf', x: x + Math.cos(a) * THORN_R, y: y + Math.sin(a) * THORN_R * 0.55, z: rnd(4, 14), vx: Math.cos(a) * rnd(10, 40), vy: Math.sin(a) * rnd(5, 15), vz: rnd(40, 90), t0: now, life: rnd(700, 1100), c: ['#a8f07a', '#5cc83c', '#2a8a2a'][i % 3], grav: 90 }); }
      for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; this.dust(x + Math.cos(a) * THORN_R, y + Math.sin(a) * THORN_R * 0.55, 2, '#8a6a4a'); }
    }
    if (el === 'storm') {
      this.burstAt(3, '#e6e2ff');
      const near = this.field.filter(s => this.alive(s) && Math.hypot(s.x - kid.x, s.y - kid.y) < 8 * TILE)
        .sort((p, q) => Math.hypot(p.x - kid.x, p.y - kid.y) - Math.hypot(q.x - kid.x, q.y - kid.y));
      S.queue = near.map((s, i) => ({ s, x: s.x, y: s.y, at: now + 80 + i * 120 }));
      while (S.queue.length < 3) { const a = rnd(0, 6.28), d = rnd(1.4, 3) * TILE; S.queue.push({ x: kid.x + Math.cos(a) * d, y: kid.y + Math.sin(a) * d * 0.6, at: now + 80 + S.queue.length * 120 }); }
      this.bolts.push(this.boltPts(w.x, w.y - w.lift, 150));
    }
    if (el === 'shadow') {
      this.burstAt(2, '#7a2cc0'); this.luck = 3; this.luckUntil = now + 20000;
      for (const [d, c, dur] of [[0, '#f0dcff', 280], [50, '#d9a6ff', 460], [100, '#b46ce8', 620]] as const) this.rings.push({ x, y, t0: now + d, dur, c, r0: 3, r1: 2.2 * TILE, flat: true, thick: 2 });
      for (let i = 0; i < 30; i++) { const a = rnd(0, 6.28), sp = rnd(20, 60); this.part({ k: 'dust', x, y, z: 0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.5, vz: 6, t0: now, life: rnd(600, 900), c: i % 2 ? '#3a0e6e' : '#7a2cc0' }); }
      this.sparks(w.x, w.y, w.lift, '#ffd24a', 14, 60); this.sparks(w.x, w.y, w.lift, '#b46ce8', 10, 40);
      this.num(kid.x, kid.y - 44, 'Lucky x3!', '#ffd24a', true);
    }
    if (el === 'light') {
      this.burstAt(1.5, '#fff6c0'); this.healKid(0.4);
      for (const [d, c, dur] of [[0, '#ffffff', 320], [60, '#fff07a', 520], [120, '#f2c21e', 700]] as const) this.rings.push({ x, y, t0: now + d, dur, c, r0: 4, r1: 3.4 * TILE, flat: true, thick: 2 });
      for (const s of this.field) if (this.alive(s) && Math.hypot(s.x - x, s.y - y) < 3.6 * TILE) {
        s.flashAt = now + 60; s.jig = { t0: now, a: 0.35 };
        if (s.state === 'alert' || s.state === 'chase' || s.state === 'attack' || s.state === 'spit') { this.setState(s, 'lost', 1500); s.mark = { c: art().huh, t0: now + 100 }; }
      }
    }
  }

  private boltPts(x: number, y: number, h: number): Bolt {
    const pts: { x: number; y: number }[] = [], n = 10, bx = x + rnd(-24, 24);
    for (let i = 0; i <= n; i++) { const p = i / n; pts.push({ x: i === n ? x : lerp(bx, x, p) + (i ? rnd(-6, 6) : 0), y: y - h + h * p }); }
    const br: { x: number; y: number }[][] = [];
    for (let k = 0; k < 2; k++) { const o = pts[2 + ((Math.random() * 5) | 0)]; let bx2 = o.x, by2 = o.y; const dir = Math.random() < 0.5 ? -1 : 1; const seg = [{ x: bx2, y: by2 }]; for (let i = 0; i < 4; i++) { bx2 += dir * rnd(3, 8); by2 += rnd(5, 10); seg.push({ x: bx2, y: by2 }); } br.push(seg); }
    return { pts, br, t0: this.now, x, y };
  }

  private strike(q: { s?: Blot; x: number; y: number }) {
    const s = q.s; let x = q.x, y = q.y;
    if (s) { if (s.state === 'dead') return; x = s.x; y = s.y; }
    this.bolts.push(this.boltPts(x, y - (s ? s.spr.H * 0.5 : 0), 190));
    this.burstAt(1.5, '#e6e2ff', 0.22);
    this.rings.push({ x, y, t0: this.now, dur: 360, c: '#ffffff', r0: 2, r1: 20, flat: true, thick: 2 });
    this.rings.push({ x, y, t0: this.now + 40, dur: 480, c: '#a99cff', r0: 2, r1: 28, flat: true });
    this.sparks(x, y, 4, '#ffffff', 10, 80); this.sparks(x, y, 4, '#a99cff', 8, 60); this.dust(x, y, 6, '#6a6a8a');
    if (s) {
      this.specHit(s, 'storm', 1.5, s.x, s.y - 0.1);
      s.kb = { x: 0, y: 0 };
      if ((s.state as BState) !== 'dead') { s.stunUntil = this.now + 2000; s.stunKind = 'stun'; s.hop = null; if (s.state === 'attack' || s.state === 'spit') this.setState(s, 'chase'); }
    }
  }

  private updateThorn(dt: number) {
    const W = this.thorn; if (!W) return;
    const now = this.now, tt = now - W.t0;
    if (tt > THORN_T + 500) { this.thorn = null; return; }
    const v = W.vines[(Math.random() * W.vines.length) | 0];
    if (tt > THORN_T) { if (Math.random() < 0.5) this.part({ k: 'leaf', x: W.x + Math.cos(v.a) * W.r, y: W.y + Math.sin(v.a) * W.r * 0.55, z: rnd(4, 14), vx: rnd(-10, 10), vy: 0, vz: -5, t0: now, life: 700, c: '#8a7a3a', grav: 40 }); return; }
    if (Math.random() < dt * 3) this.part({ k: 'leaf', x: W.x + Math.cos(v.a) * W.r, y: W.y + Math.sin(v.a) * W.r * 0.55, z: 14, vx: rnd(-8, 8), vy: 0, vz: -6, t0: now, life: 900, c: '#a8f07a', grav: 30 });
    for (const s of this.field) {
      if (!this.alive(s)) continue;
      const dx = s.x - W.x, dy = (s.y - W.y) / 0.55, d = Math.hypot(dx, dy) || 1, edge = W.r + 7 + s.spr.W * 0.2;
      if (d >= edge) continue;
      if (d < W.r - 12) { s.kb = { x: (dx / d) * 260, y: (dy / d) * 150 }; s.hop = null; } // caught inside: shoved out
      else {
        const nx = W.x + (dx / d) * edge, ny = W.y + (dy / d) * edge * 0.55;
        if (this.walkable(nx, ny)) { s.x = nx; s.y = ny; }
        s.hop = null; if (s.state === 'attack' || s.state === 'spit') this.setState(s, 'chase');
      }
      if (now > (s.prickAt ?? 0)) {
        s.prickAt = now + 700;
        this.specHit(s, 'leaf', 0.5, W.x, W.y);
        for (let i = 0; i < 5; i++) this.part({ k: 'leaf', x: s.x - (dx / d) * 6, y: s.y, z: rnd(4, 12), vx: rnd(-30, 30), vy: rnd(-8, 8), vz: rnd(20, 50), t0: now, life: 500, c: i % 2 ? '#a8f07a' : '#5cc83c', grav: 90 });
      }
    }
  }

  /** A spit glob that would cross the Thorn Wall gets caught in it. */
  private thornBlocks(g: Glob) {
    const W = this.thorn; if (!W || this.now - W.t0 > THORN_T) return false;
    const inT = Math.hypot(g.tx - W.x, (g.ty - W.y) / 0.55) < W.r, inF = Math.hypot(g.fx - W.x, (g.fy - W.y) / 0.55) < W.r;
    if (inT === inF) return false;
    const a = Math.atan2((g.fy - W.y) / 0.55, g.fx - W.x), x = W.x + Math.cos(a) * W.r, y = W.y + Math.sin(a) * W.r * 0.55;
    for (let i = 0; i < 8; i++) this.part({ k: 'leaf', x, y, z: rnd(6, 14), vx: rnd(-30, 30), vy: rnd(-8, 8), vz: rnd(20, 50), t0: this.now, life: 600, c: i % 2 ? '#a8f07a' : '#5cc83c', grav: 90 });
    this.num(x, y - 18, 'Blocked!', '#c8ff9a'); return true;
  }

  // ── shots, globs, bits ──
  private updateBits(dt: number) {
    const now = this.now, kid = this.kid;
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      if (now - p.t0 > p.life) { this.parts.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vz -= (p.grav ?? 260) * dt;
      if (p.k === 'dust') { p.vx *= 0.9; p.vy *= 0.9; p.vz = 6; }
      if (p.k === 'leaf') { p.vz = Math.max(p.vz, -18); p.vx *= 0.97; }
      if (p.z < 0) { p.z = 0; if (p.k === 'goo') { p.vx = 0; p.vy = 0; p.vz = 0; p.landed = true; } }
    }
    for (let i = this.globs.length - 1; i >= 0; i--) {
      const g = this.globs[i], p = (now - g.t0) / g.dur;
      if (p < 1) continue;
      this.globs.splice(i, 1);
      if (this.thornBlocks(g)) continue;
      this.burstGoo(g.tx, g.ty, g.T, 7, 0.9);
      this.puddles.push({ x: g.tx, y: g.ty, t0: now, c: g.T.b, d: g.T.d, w: 12 });
      this.rings.push({ x: g.tx, y: g.ty, t0: now, dur: 300, c: g.T.l, r0: 3, r1: 14, flat: true });
      if (Math.hypot(kid.x - g.tx, kid.y - g.ty) < 18) this.hurtKid(g.atk, g.fx, g.fy); else this.num(g.tx, g.ty - 20, 'Miss', '#f4f0e0');
    }
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const f = this.shots[i], t = f.t, tz = t.spr.H * 0.5 + t.z;
      const dx = t.x - f.x, dy = t.y - f.y, dz = tz - f.z, d = Math.hypot(dx, dy, dz), step = (f.el === 'water' ? 140 : 190) * dt;
      if (t.state === 'dead' || now - f.t0 > 1500) { this.shots.splice(i, 1); continue; }
      if (d <= step + 1) {
        this.shots.splice(i, 1);
        if (f.el === 'water') { this.waterHit(t, tz, f.lucky); continue; }
        const { dmg, crit } = this.hitRoll(t, 1, f.lucky, 0, 'fire');
        if (f.lucky) this.luckyHit(t, tz);
        this.hurtSlime(t, dmg, kid.x, kid.y, crit); this.elementHit('fire', t.x, t.y, tz);
        this.burns.push({ s: t, next: now + 1000, left: 3, dmg: Math.max(1, Math.round(dmg * 0.15)) });
        continue;
      }
      f.x += (dx / d) * step; f.y += (dy / d) * step; f.z += (dz / d) * step;
      if (f.el === 'water') { if (Math.random() < 0.3) this.part({ k: 'trail', x: f.x, y: f.y, z: f.z, vx: 0, vy: 0, vz: -6, t0: now, life: 260, c: '#b8e2ff', grav: 0 }); }
      else if (Math.random() < 0.6) this.part({ k: 'spark', x: f.x, y: f.y, z: f.z, vx: rnd(-8, 8), vy: rnd(-4, 4), vz: rnd(-6, 10), t0: now, life: 220, c: Math.random() < 0.5 ? '#ffa030' : '#ffd24a', grav: 0 });
    }
    for (let i = this.burns.length - 1; i >= 0; i--) {
      const b = this.burns[i];
      if (b.s.state === 'dead') { this.burns.splice(i, 1); continue; }
      if (now > b.next) {
        b.next += 1000; b.left--; b.s.hp -= b.dmg; b.s.hpShow = now;
        this.num(b.s.x, b.s.y - b.s.spr.H - 2, String(b.dmg), '#ffa030');
        this.sparks(b.s.x, b.s.y, b.s.spr.H * 0.6, '#ff8a30', 3, 18);
        if (b.s.hp <= 0) this.die(b.s);
        if (!b.left) this.burns.splice(i, 1);
      } else if (Math.random() < 0.15) this.part({ k: 'spark', x: b.s.x + rnd(-4, 4), y: b.s.y, z: b.s.spr.H * rnd(0.3, 0.9), vx: 0, vy: 0, vz: 18, t0: now, life: 300, c: '#ff8a30', grav: 0 });
    }
    for (let i = this.blades.length - 1; i >= 0; i--) {
      const b = this.blades[i];
      if (now < b.t0) { b.x = this.wisp.x; b.y = this.wisp.y; b.z = this.wisp.lift; continue; }
      const t = b.t;
      if (t.state === 'dead' || now - b.t0 > 1400) { for (let k = 0; k < 3; k++) this.part({ k: 'leaf', x: b.x, y: b.y, z: b.z, vx: rnd(-20, 20), vy: rnd(-6, 6), vz: rnd(0, 20), t0: now, life: 500, c: '#8fd84a', grav: 60 }); this.blades.splice(i, 1); continue; }
      const tz = t.spr.H * 0.5 + t.z, dx = t.x - b.x, dy = t.y - b.y, dz = tz - b.z, d = Math.hypot(dx, dy, dz);
      if (d < 5) {
        this.blades.splice(i, 1);
        const { dmg, crit } = this.hitRoll(t, 0.45, b.lucky);
        if (b.lucky) this.luckyHit(t, tz);
        this.hurtSlime(t, dmg, kid.x, kid.y, crit); this.sparks(t.x, t.y, tz, '#a8f07a', 4, 40);
        for (let k = 0; k < 3; k++) this.part({ k: 'leaf', x: t.x, y: t.y, z: tz, vx: rnd(-30, 30), vy: rnd(-8, 8), vz: rnd(10, 40), t0: now, life: 500, c: k % 2 ? '#8fd84a' : '#5cc83c', grav: 80 });
        if (b.last && (t.state as BState) !== 'dead') { t.stunUntil = now + 1000; t.stunKind = 'root'; t.hop = null; if (t.state === 'attack' || t.state === 'spit') this.setState(t, 'chase'); }
        continue;
      }
      const age = (now - b.t0) / 1000, sp = 120 + age * 260, turn = Math.min(1, dt * (4 + age * 10));
      b.vx += ((dx / d) * sp - b.vx) * turn; b.vy += ((dy / d) * sp - b.vy) * turn; b.vz += ((dz / d) * sp - b.vz) * turn;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.spin += dt * 26;
      b.trail.push({ x: b.x, y: b.y - b.z, t: now }); while (b.trail.length && now - b.trail[0].t > 120) b.trail.shift();
    }
    for (let i = this.motes.length - 1; i >= 0; i--) {
      const m = this.motes[i], p = (now - m.t0) / 380;
      if (p < 1) continue;
      this.motes.splice(i, 1);
      if (!kid.ko && kid.hp < kid.maxHp) { kid.hp = Math.min(kid.maxHp, kid.hp + m.heal); this.num(kid.x, kid.y - 34, '+' + m.heal, '#9be36a'); }
      this.sparks(kid.x, kid.y, 14, '#fff07a', 5, 25);
    }
    const drop = <T extends { t0: number }>(list: T[], ms: number | ((x: T) => number)) => {
      for (let i = list.length - 1; i >= 0; i--) if (now - list[i].t0 > (typeof ms === 'number' ? ms : ms(list[i]))) list.splice(i, 1);
    };
    drop(this.puddles, 2200); drop(this.rings, r => r.dur); drop(this.nums, 900); drop(this.strikes, 320); drop(this.beams, 280); drop(this.slashes, 300); drop(this.bolts, 320);
  }

  // ── drawing ──
  private draw(t: Transform) {
    const k = t.tileW / TILE;
    const v = viewRect(this.scene.cameras.main);
    const ax0 = Math.floor((v.x - t.offsetX) / k) - 2, ay0 = Math.floor((v.y - t.offsetY) / k) - 2;
    const w = Math.ceil((v.right - v.x) / k) + 4, h = Math.ceil((v.bottom - v.y) / k) + 4;
    for (const L of [this.back, this.front, this.glow, this.top]) L.begin(ax0, ay0, w, h);
    const inView = (x: number, y: number, m = 40) => x > ax0 - m && x < ax0 + w + m && y > ay0 - m && y < ay0 + h + m;
    const now = this.now, kid = this.kid, A = art();
    const B = this.back.ctx, F = this.front.ctx, G = this.glow.ctx, T = this.top.ctx;
    const mark = (L: Layer) => { L.drew = true; };

    // specials on the ground: the dark while charging, the fire/water sheets, the charge runes
    if (this.drawSpecialGround(B, ax0, ay0, w, h)) mark(this.back);
    // ground: puddles, cones, shadows (under the kid)
    for (const p of this.puddles) {
      if (!inView(p.x, p.y)) continue;
      const a = 1 - Math.max(0, (now - p.t0 - 1400) / 800); B.globalAlpha = a * 0.9;
      B.fillStyle = p.d; B.fillRect(Math.round(p.x - p.w / 2), Math.round(p.y) - 1, p.w, 3);
      B.fillStyle = p.c; B.fillRect(Math.round(p.x - p.w / 2) + 1, Math.round(p.y) - 1, p.w - 2, 2);
      B.globalAlpha = 1; mark(this.back);
    }
    for (const s of this.field) {
      if (s.state === 'dead' || s.state === 'spawn' || s.state === 'hidden' || !inView(s.x, s.y, 200)) continue;
      const angry = s.state === 'alert' || s.state === 'chase' || s.state === 'attack' || s.state === 'spit';
      if (angry) continue;
      const R = s.T.view * TILE, half = (40 * Math.PI) / 180, col = '255,238,150';
      const g = B.createRadialGradient(s.x, s.y, 4, s.x, s.y, R);
      g.addColorStop(0, `rgba(${col},0.14)`); g.addColorStop(0.75, `rgba(${col},0.07)`); g.addColorStop(1, `rgba(${col},0.01)`);
      B.fillStyle = g; B.beginPath(); B.moveTo(s.x, s.y); B.arc(s.x, s.y, R, s.look - half, s.look + half); B.closePath(); B.fill();
      B.strokeStyle = `rgba(${col},0.22)`; B.lineWidth = 1; B.stroke();
      mark(this.back);
    }
    B.fillStyle = 'rgba(30,26,10,0.32)';
    for (const s of this.field) {
      if (s.state === 'dead' || s.state === 'hidden' || !inView(s.x, s.y)) continue;
      const sw = s.spr.W * 0.42 * Math.max(0.45, 1 - s.z / 30) * (s.state === 'spawn' ? Math.min(1, (now - s.t0) / 300) : 1);
      B.beginPath(); B.ellipse(s.x, s.y, sw, sw * 0.32, 0, 0, Math.PI * 2); B.fill(); mark(this.back);
    }
    for (const g of this.globs) { const p = (now - g.t0) / g.dur; B.beginPath(); B.ellipse(lerp(g.fx, g.tx, p), lerp(g.fy, g.ty, p), 3, 1.2, 0, 0, Math.PI * 2); B.fill(); mark(this.back); }

    // Blots: behind the kid on the back canvas, in front on the front one
    const sorted = this.field.filter(s => inView(s.x, s.y)).sort((a, b) => a.y - b.y);
    for (const s of sorted) {
      const L = s.y < kid.y ? this.back : this.front;
      if (this.drawSlime(L.ctx, s)) mark(L);
    }

    // the specials' walls (flames, waves, thorns): behind or in front of the kid by height on screen
    {
      const things: { y: number; f: (c: Ctx) => void }[] = [];
      this.specialThings(things);
      for (const th of things) { const L = th.y < kid.y ? this.back : this.front; th.f(L.ctx); mark(L); }
    }
    // in the air: globs, shots, blades, bits, rings (over the kid)
    for (const g of this.globs) {
      const p = (now - g.t0) / g.dur, x = Math.round(lerp(g.fx, g.tx, p)), y = Math.round(lerp(g.fy, g.ty, p) - (lerp(g.fz, 4, p) + g.h * 4 * p * (1 - p)));
      F.fillStyle = g.T.o; F.fillRect(x - 2, y - 1, 4, 3); F.fillRect(x - 1, y - 2, 2, 5);
      F.fillStyle = g.T.b; F.fillRect(x - 1, y - 1, 2, 3); F.fillRect(x - 2, y, 1, 1);
      F.fillStyle = g.T.h; F.fillRect(x - 1, y - 1, 1, 1);
      if (Math.random() < 0.18) this.part({ k: 'trail', x: x + rnd(-1, 1), y: y + 1, z: 0, vx: 0, vy: 6, vz: 0, grav: 0, t0: now, life: 220, c: g.T.l });
      mark(this.front);
    }
    for (const f of this.shots) {
      const x = Math.round(f.x), y = Math.round(f.y - f.z + (f.el === 'water' ? Math.sin((now - f.t0) / 70) * 1.5 : 0));
      if (f.el === 'water') {
        G.globalAlpha = 0.55; G.drawImage(glowSprite('#6eb4ff'), x - 7, y - 7, 14, 14); G.globalAlpha = 1;
        F.fillStyle = '#8fd0ff'; F.fillRect(x - 1, y - 2, 3, 1); F.fillRect(x - 1, y + 2, 3, 1); F.fillRect(x - 2, y - 1, 1, 3); F.fillRect(x + 2, y - 1, 1, 3);
        F.fillStyle = 'rgba(143,208,255,0.35)'; F.fillRect(x - 1, y - 1, 3, 3); F.fillStyle = '#ffffff'; F.fillRect(x - 1, y - 1, 1, 1);
      } else {
        G.globalAlpha = 0.7; G.drawImage(glowSprite('#ff9a3c'), x - 7, y - 7, 14, 14); G.globalAlpha = 1;
        F.fillStyle = '#ffd24a'; F.fillRect(x - 1, y - 1, 3, 3); F.fillStyle = '#fff6d0'; F.fillRect(x, y, 1, 1);
      }
      mark(this.front); mark(this.glow);
    }
    for (const b of this.blades) {
      if (now < b.t0) continue;
      for (const q of b.trail) { const a = 1 - (now - q.t) / 120; F.fillStyle = `rgba(168,240,122,${a * 0.7})`; F.fillRect(Math.round(q.x), Math.round(q.y), 1, 1); }
      F.drawImage(A.blade[Math.floor(b.spin) % 8], Math.round(b.x) - 4, Math.round(b.y - b.z) - 4);
      mark(this.front);
    }
    for (const p of this.parts) {
      if (!inView(p.x, p.y)) continue;
      const age = (now - p.t0) / p.life, x = Math.round(p.x), y = Math.round(p.y - p.z);
      if (p.k === 'goo') { F.globalAlpha = p.landed ? Math.max(0, 1 - age) * 0.9 : 1; F.fillStyle = p.landed ? p.o! : p.c; F.fillRect(x, y, p.s ?? 1, p.s ?? 1); F.globalAlpha = 1; }
      else if (p.k === 'dust') { F.globalAlpha = 0.7 * (1 - age); F.fillStyle = p.c; const sz = age < 0.5 ? 2 : 1; F.fillRect(x, y, sz, sz); F.globalAlpha = 1; }
      else if (p.k === 'leaf') { F.fillStyle = p.c; F.fillRect(x, y, 2, 1); }
      else if (p.k === 'trail' || p.k === 'heal') { F.globalAlpha = 1 - age; F.fillStyle = p.c; if (p.k === 'heal') { F.fillRect(x - 1, y, 3, 1); F.fillRect(x, y - 1, 1, 3); } else F.fillRect(x, y, 1, 1); F.globalAlpha = 1; }
      else if (p.k === 'spark') { G.fillStyle = rgba(p.c, 1 - age); G.fillRect(x, y, 1, 1); mark(this.glow); continue; }
      mark(this.front);
    }
    for (const r of this.rings) {
      const p = (now - r.t0) / r.dur; if (p < 0) continue;
      const rr = lerp(r.r0, r.r1, easeOut(p));
      F.strokeStyle = rgba(r.c, 0.9 * (1 - p)); F.lineWidth = (r.thick ?? 1) * (1 - p * 0.6);
      F.beginPath(); F.ellipse(r.x, r.y, rr, r.flat ? rr * 0.4 : rr * 0.8, 0, 0, Math.PI * 2); F.stroke(); mark(this.front);
    }
    // the leaf wisp's roots, the storm stun stars
    for (const s of this.field) {
      if (s.state === 'dead' || s.stunUntil <= now) continue;
      if (s.stunKind === 'root') {
        const kk = Math.min(1, (s.stunUntil - now) / 200);
        for (let j = 0; j < 5; j++) {
          const x = Math.round(s.x - s.spr.W * 0.4 + (j / 4) * s.spr.W * 0.8), hh = Math.round((3 + (j % 2) * 3) * kk), y = Math.round(s.y);
          F.fillStyle = '#1f4a14'; F.fillRect(x - 1, y - hh, 3, hh); F.fillStyle = '#5cc83c'; F.fillRect(x, y - hh, 1, hh);
          if (hh > 3) { F.fillStyle = '#a8f07a'; F.fillRect(x + (j % 2 ? 1 : -2), y - hh, 2, 1); }
        }
      } else {
        for (let j = 0; j < 3; j++) {
          const a = now / 170 + (j * Math.PI * 2) / 3;
          const x = Math.round(s.x + Math.cos(a) * (s.spr.W * 0.35 + 2)), y = Math.round(s.y - s.z - s.spr.H - 3 + Math.sin(a) * 2);
          F.fillStyle = j ? '#fff07a' : '#ffffff'; F.fillRect(x, y - 1, 1, 3); F.fillRect(x - 1, y, 3, 1);
        }
      }
      mark(this.front);
    }
    // storm zaps, light beams, shadow slashes, heal motes
    for (const b of this.strikes) {
      const age = now - b.t0, a = Math.max(0, 1 - age / 320);
      G.globalAlpha = a * 0.6; G.drawImage(glowSprite('#c8beff'), b.x - 7, b.y - 7, 14, 14);
      for (let i = 0; i < b.pts.length; i += 3) G.drawImage(glowSprite('#a99cff'), b.pts[i].x - 4, b.pts[i].y - 4, 8, 8);
      G.globalAlpha = 1; mark(this.glow);
      if (age > 260 || (age > 120 && Math.floor(age / 40) % 2)) continue;
      const line = (w2: number, col: string) => { F.strokeStyle = col; F.lineWidth = w2; F.beginPath(); b.pts.forEach((p, i) => i ? F.lineTo(Math.round(p.x) + 0.5, Math.round(p.y)) : F.moveTo(Math.round(p.x) + 0.5, Math.round(p.y))); F.stroke(); };
      F.globalAlpha = 0.55; line(1, '#a99cff'); F.globalAlpha = 1; line(0.5, '#ffffff'); mark(this.front);
    }
    const lw = this.wisp, wx = lw.pin?.x ?? lw.x, wy = (lw.pin?.y ?? lw.y) - (lw.pin?.lift ?? lw.lift) - 3;
    for (const b of this.beams) {
      const age = now - b.t0, kk = age < 50 ? age / 50 : 1 - (age - 50) / 230, tx = b.t.x, ty = b.t.y - b.t.spr.H * 0.5;
      const reach = Math.min(1, age / 50), ex = lerp(wx, tx, reach), ey = lerp(wy, ty, reach);
      G.globalAlpha = 0.35 * kk; G.strokeStyle = '#fff0a0'; G.lineWidth = 3; G.beginPath(); G.moveTo(wx, wy); G.lineTo(ex, ey); G.stroke();
      G.globalAlpha = 0.9 * kk; G.drawImage(glowSprite('#fff6c0'), wx - 7, wy - 7, 14, 14); if (reach >= 1) G.drawImage(glowSprite('#fff0a0'), tx - 14, ty - 14, 28, 28); G.globalAlpha = 1;
      F.globalAlpha = kk; F.strokeStyle = '#ffffff'; F.lineWidth = 0.6; F.beginPath(); F.moveTo(wx, wy); F.lineTo(ex, ey); F.stroke();
      for (let j = 0; j < 4; j++) { const u = ((now / 220) + j / 4) % 1; if (u > reach) continue; F.fillStyle = j % 2 ? '#fff07a' : '#ffffff'; F.fillRect(Math.round(lerp(wx, tx, u)), Math.round(lerp(wy, ty, u)) + (j % 2 ? -1 : 1), 1, 1); }
      if (reach >= 1) { const fl = Math.round(2 + 4 * Math.sin(Math.min(1, (age - 50) / 230) * Math.PI)), x = Math.round(tx), y = Math.round(ty); F.fillStyle = '#fff07a'; F.fillRect(x - fl, y, fl * 2 + 1, 1); F.fillRect(x, y - fl, 1, fl * 2 + 1); F.fillStyle = '#ffffff'; F.fillRect(x - 1, y, 3, 1); F.fillRect(x, y - 1, 1, 3); }
      F.globalAlpha = 1; mark(this.front); mark(this.glow);
    }
    for (const sl of this.slashes) {
      const p = Math.min(1, (now - sl.t0) / 120), a = Math.max(0, 1 - (now - sl.t0) / 300), L = 9 * p;
      G.globalAlpha = a; G.drawImage(glowSprite('#b46ce8'), sl.x - 18, sl.y - 18, 36, 36); G.globalAlpha = 1;
      F.globalAlpha = a;
      for (const [col, lw] of [['#7a2cc0', 3], ['#f0dcff', 1]] as const) { F.strokeStyle = col; F.lineWidth = lw; F.beginPath(); F.moveTo(sl.x - L, sl.y - L * 0.8); F.lineTo(sl.x + L, sl.y + L * 0.8); F.moveTo(sl.x + L, sl.y - L * 0.8); F.lineTo(sl.x - L, sl.y + L * 0.8); F.stroke(); }
      F.globalAlpha = 1; mark(this.front); mark(this.glow);
    }
    for (const m of this.motes) {
      const p = (now - m.t0) / 380; if (p < 0 || p > 1) continue;
      const tx = kid.x, ty = kid.y - 14, mx = (m.x + tx) / 2, my = Math.min(m.y, ty) - 18;
      const qx = (1 - p) * (1 - p) * m.x + 2 * (1 - p) * p * mx + p * p * tx, qy = (1 - p) * (1 - p) * m.y + 2 * (1 - p) * p * my + p * p * ty;
      G.globalAlpha = 0.8; G.drawImage(glowSprite('#b8ff9a'), qx - 6, qy - 6, 12, 12); G.globalAlpha = 1;
      const x = Math.round(qx), y = Math.round(qy); F.fillStyle = '#b8ff9a'; F.fillRect(x - 1, y, 3, 1); F.fillRect(x, y - 1, 1, 3); F.fillStyle = '#ffffff'; F.fillRect(x, y, 1, 1);
      mark(this.front); mark(this.glow);
    }
    if (this.drawSpecialGlow(G, F)) { mark(this.glow); mark(this.front); }
    // glows of the strong Blots (they shine at night)
    for (const s of sorted) if (this.drawSlimeGlow(G, s)) mark(this.glow);

    // marks, HP bars, numbers, the low-HP edge (over everything)
    for (const s of sorted) if (this.drawOver(T, s)) mark(this.top);
    for (const n of this.nums) {
      const p = (now - n.t0) / 900, x = n.x + n.dx * p, y = n.y - (p < 0.25 ? easeOut(p / 0.25) * 8 : 8 + (p - 0.25) * 6);
      T.globalAlpha = p > 0.7 ? (1 - p) / 0.3 : 1;
      pixelText(T, n.txt, x, y - 5, n.big ? 2 : 1, n.col);
      T.globalAlpha = 1; mark(this.top);
    }
    if (!kid.ko && kid.hp > 0 && kid.hp < kid.maxHp * 0.25) {
      const a = 0.28 + 0.14 * Math.sin(now / 160), cx = ax0 + w / 2, cy = ay0 + h / 2, e = Math.max(w, h) * 0.75;
      const g = T.createRadialGradient(cx, cy, e * 0.45, cx, cy, e);
      g.addColorStop(0, 'rgba(200,20,10,0)'); g.addColorStop(1, `rgba(200,20,10,${a})`);
      T.fillStyle = g; T.fillRect(ax0, ay0, w, h); mark(this.top);
    }
    if (this.drawSpecialTop(T, ax0, ay0, w, h)) mark(this.top);
    if (kid.ko) { T.fillStyle = 'rgba(10,8,20,0.35)'; T.fillRect(ax0, ay0, w, h); mark(this.top); }
    for (const L of [this.back, this.front, this.glow, this.top]) L.end(t);
  }

  // ── drawing the specials ──
  private drawSpecialGround(B: Ctx, ax0: number, ay0: number, w: number, h: number): boolean {
    const S = this.spec; if (!S) return false;
    const now = this.now, t = now - S.t0, el = S.el;
    let drew = false;
    // the world dims while the special charges (the kid stays bright: they're drawn over this)
    const [col, m] = DARK[el];
    let d = t < S.c ? m * (t / S.c) : Math.max(0, m * (1 - (t - S.c) / 260));
    if (el === 'storm' && t >= S.c) d = m * 0.8 * clamp(1 - (t - S.c - (S.queue?.length ?? 0) * 120) / 400, 0, 1);
    if (d > 0) { B.fillStyle = rgba(col, d); B.fillRect(ax0, ay0, w, h); drew = true; }
    const sheet = (r: number, k: number, c: [number, number, number], a1: number, a2: number) => {
      if (r < 1 || k <= 0) return;
      const g = B.createRadialGradient(S.x, S.y, 0, S.x, S.y, r);
      g.addColorStop(0, `rgba(${c},0)`); g.addColorStop(0.6, `rgba(${c},${a1 * k})`); g.addColorStop(0.9, `rgba(${c},${a2 * k})`); g.addColorStop(1, `rgba(${c},0)`);
      B.save(); B.translate(S.x, S.y); B.scale(1, 0.55); B.translate(-S.x, -S.y); B.fillStyle = g; B.beginPath(); B.arc(S.x, S.y, r, 0, Math.PI * 2); B.fill(); B.restore();
      drew = true;
    };
    if (el === 'fire' && t >= S.c) { const end = RING_C + RING_E + RING_H; sheet(ringRadius(t), t < end ? 1 : Math.max(0, 1 - (t - end) / RING_OUT), [255, 160, 55], 0.1, 0.16); }
    if (el === 'water' && S.burst) { const u = t - S.c; sheet(waveR(u), u < WAVE_E ? 1 : Math.max(0, 1 - (u - WAVE_E) / WAVE_O), [160, 215, 255], 0.08, 0.22); }
    // a rune draws itself round the kid while charging
    if (t < S.c + 220 && el !== 'water' && el !== 'leaf') {
      const p = Math.min(1, t / S.c), rot = now / 400;
      const pal = el === 'fire' ? ['#ffa030', '#ffd24a'] : el === 'shadow' ? ['#b46ce8', '#f0dcff'] : el === 'storm' ? ['#a99cff', '#ffffff'] : ['#fff07a', '#ffffff'];
      B.globalAlpha = t > S.c ? 1 - (t - S.c) / 220 : 1;
      for (const [rr, n, c] of [[17, 26, pal[0]], [11, 13, pal[1]]] as const) for (let i = 0; i < n * p; i++) {
        const a = rot * (rr > 12 ? 1 : -1.6) + (i / n) * Math.PI * 2;
        B.fillStyle = c; B.fillRect(Math.round(S.x + Math.cos(a) * rr), Math.round(S.y + Math.sin(a) * rr * 0.55), 1, 1);
      }
      B.globalAlpha = 1; drew = true;
    }
    return drew;
  }

  private specialThings(things: { y: number; f: (c: Ctx) => void }[]) {
    const S = this.spec, now = this.now;
    if (S && S.el === 'fire' && S.flames) {
      const t = now - S.t0;
      if (t >= RING_C) {
        const r = ringRadius(t), end = RING_C + RING_E + RING_H;
        const grow = t < RING_C + RING_E ? 0.55 + 0.45 * ((t - RING_C) / RING_E) : t < end ? 1 : Math.max(0, 1 - (t - end) / RING_OUT);
        for (const f of S.flames) {
          const fx = S.x + Math.cos(f.a) * r, fy = S.y + Math.sin(f.a) * r * 0.55;
          const hh = Math.round(26 * f.h * grow * (0.8 + 0.2 * Math.sin(now / 70 + f.ph)) * (0.85 + 0.15 * Math.sin(f.a * 3 + now / 200)));
          if (hh > 1) things.push({ y: fy, f: c => drawFlame(c, now, fx, fy, hh, f.ph) });
        }
      }
    }
    if (S && S.el === 'water' && S.burst && S.segs) {
      const u = now - S.t0 - S.c, r = waveR(u);
      const grow = u < WAVE_E ? Math.min(1, u / 120) * (1 - 0.35 * u / WAVE_E) : Math.max(0, 1 - (u - WAVE_E) / WAVE_O) * 0.65;
      for (const g of S.segs) {
        const x = S.x + Math.cos(g.a) * r, y = S.y + Math.sin(g.a) * r * 0.55;
        const hh = Math.round(13 * g.h * grow * (0.85 + 0.15 * Math.sin(now / 80 + g.ph)));
        if (hh > 1) things.push({ y, f: c => drawWave(c, now, x, y, hh, g.ph, g.a) });
      }
    }
    const W = this.thorn;
    if (W) {
      const tt = now - W.t0;
      for (const v of W.vines) {
        let g = clamp((tt - v.d) / 260, 0, 1); g = g < 1 ? easeOut(g) * 1.15 : 1;
        if (tt > THORN_T) g *= Math.max(0, 1 - (tt - THORN_T) / 500);
        const hh = Math.round(16 * v.h * g); if (hh < 1) continue;
        const x = W.x + Math.cos(v.a) * (W.r + v.o), y = W.y + Math.sin(v.a) * (W.r + v.o) * 0.55;
        things.push({ y, f: c => drawVine(c, now, x, y, hh, v.ph, v.rose) });
      }
    }
  }

  private drawSpecialGlow(G: Ctx, F: Ctx): boolean {
    const S = this.spec, now = this.now, lw = this.wisp;
    const wx = lw.pin?.x ?? lw.x, wy = (lw.pin?.y ?? lw.y) - (lw.pin?.lift ?? lw.lift) - 3;
    let drew = false;
    if (S) {
      const t = now - S.t0, el = S.el;
      if (t < S.c) { // the leader wisp swells with light, and the kid glows
        const p = t / S.c, sz = 16 + 34 * p;
        G.globalAlpha = 0.9; G.drawImage(glowSprite(WC[el].g), wx - sz / 2, wy - sz / 2, sz, sz);
        G.globalAlpha = 0.45 * p; G.drawImage(glowSprite(WC[el].g), S.x - 22, S.y - 30, 44, 44); G.globalAlpha = 1; drew = true;
      }
      if (el === 'fire' && t >= S.c && S.flames) {
        const r = ringRadius(t), end = RING_C + RING_E + RING_H, k = t < end ? 1 : Math.max(0, 1 - (t - end) / RING_OUT);
        G.globalAlpha = 0.55 * k;
        for (const f of S.flames) G.drawImage(glowSprite('#ff7a2a'), S.x + Math.cos(f.a) * r - 15, S.y + Math.sin(f.a) * r * 0.55 - 26, 30, 30);
        G.globalAlpha = 1; drew = true;
      }
      if (el === 'water' && S.burst && S.segs) {
        const u = t - S.c, r = waveR(u), k = u < WAVE_E ? 1 : Math.max(0, 1 - (u - WAVE_E) / WAVE_O);
        G.globalAlpha = 0.3 * k;
        for (let i = 0; i < S.segs.length; i += 2) { const g = S.segs[i]; G.drawImage(glowSprite('#6eb4ff'), S.x + Math.cos(g.a) * r - 10, S.y + Math.sin(g.a) * r * 0.55 - 16, 20, 20); }
        G.globalAlpha = 1; drew = true;
      }
      if (el === 'light') { // a pillar of light comes down on the kid, then rays spread on the ground
        const top = S.y - 220;
        if (t < S.c) { const p = t / S.c, pw = 1 + p * 3; G.fillStyle = `rgba(255,246,190,${0.35 * p})`; G.fillRect(S.x - pw / 2, top, pw, S.y - 36 - top); }
        else {
          const u = t - S.c, k = Math.max(0, 1 - u / 1000), pw = 6 + 18 * k;
          const g = G.createLinearGradient(S.x - pw / 2, 0, S.x + pw / 2, 0);
          g.addColorStop(0, 'rgba(255,240,160,0)'); g.addColorStop(0.5, `rgba(255,255,235,${0.85 * k})`); g.addColorStop(1, 'rgba(255,240,160,0)');
          G.fillStyle = g; G.fillRect(S.x - pw / 2, top, pw, S.y - 36 - top); // stops above the kid's head
          const rk = Math.max(0, 1 - u / 1200);
          G.save(); G.translate(S.x, S.y - 2); G.scale(1, 0.5);
          for (let i = 0; i < 12; i++) { const a = now / 700 + (i / 12) * Math.PI * 2, L = (40 + 14 * Math.sin(i * 2.3 + now / 150)) * (0.6 + 0.4 * Math.min(1, u / 200)); G.fillStyle = `rgba(255,236,140,${0.2 * rk})`; G.beginPath(); G.moveTo(0, 0); G.lineTo(Math.cos(a - 0.07) * L, Math.sin(a - 0.07) * L); G.lineTo(Math.cos(a + 0.07) * L, Math.sin(a + 0.07) * L); G.closePath(); G.fill(); }
          G.restore();
          G.globalAlpha = 0.55 * k; G.drawImage(glowSprite('#fff0a0'), S.x - 30, S.y - 14, 60, 28); G.globalAlpha = 1;
        }
        drew = true;
      }
    }
    for (const b of this.bolts) {
      const a = Math.max(0, 1 - (now - b.t0) / 320);
      G.globalAlpha = a; G.drawImage(glowSprite('#c8beff'), b.x - 28, b.y - 28, 56, 56);
      for (let i = 0; i < b.pts.length; i += 3) G.drawImage(glowSprite('#a99cff'), b.pts[i].x - 10, b.pts[i].y - 10, 20, 20);
      G.globalAlpha = 1; drew = true;
    }
    // Lucky Three: three little stars circle the leader wisp until they're used
    if (this.luck > 0 && this.now < this.luckUntil) {
      for (let j = 0; j < this.luck; j++) {
        const a = now / 300 + (j * Math.PI * 2) / 3, sx = wx + Math.cos(a) * 8, sy = wy + Math.sin(a) * 4;
        G.globalAlpha = 0.7; G.drawImage(glowSprite('#b46ce8'), sx - 6, sy - 6, 12, 12); G.globalAlpha = 1;
        const x = Math.round(sx), y = Math.round(sy);
        F.fillStyle = '#3a0e6e'; F.fillRect(x - 2, y - 1, 5, 3); F.fillRect(x - 1, y - 2, 3, 5);
        F.fillStyle = '#ffd24a'; F.fillRect(x - 1, y, 3, 1); F.fillRect(x, y - 1, 1, 3); F.fillStyle = '#fff6d0'; F.fillRect(x, y, 1, 1);
      }
      drew = true;
    }
    return drew;
  }

  private drawSpecialTop(T: Ctx, ax0: number, ay0: number, w: number, h: number): boolean {
    const now = this.now;
    let drew = false;
    for (const b of this.bolts) {
      const age = now - b.t0; if (age > 260 || (age > 120 && Math.floor(age / 40) % 2)) continue;
      const line = (pts: { x: number; y: number }[], lw: number, col: string) => { T.strokeStyle = col; T.lineWidth = lw; T.lineJoin = 'miter'; T.beginPath(); pts.forEach((p, i) => i ? T.lineTo(Math.round(p.x) + 0.5, Math.round(p.y)) : T.moveTo(Math.round(p.x) + 0.5, Math.round(p.y))); T.stroke(); };
      line(b.pts, 3, '#6a4cf0'); for (const br of b.br) line(br, 2, '#6a4cf0');
      line(b.pts, 1, '#ffffff'); for (const br of b.br) line(br, 1, '#e6e2ff');
      drew = true;
    }
    const fa = this.flash.a * (1 - (now - this.flash.t0) / 220);
    if (fa > 0 && !this.still) { T.fillStyle = rgba(this.flash.col, fa * 0.6); T.fillRect(ax0, ay0, w, h); drew = true; }
    return drew;
  }

  // The Sneaky Blot's tuft, in the colours of the region's ground.
  private tuft() {
    const r = this.cfg?.regionId ?? '';
    return r === 'cinderreach' ? { d: '#5a3a1c', l: '#c89a5a', b: '#8a5e30' }
      : r === 'tidewrit_shallows' ? { d: '#1f5a52', l: '#7fd0b8', b: '#3a8a78' }
        : r === 'stormrun_reaches' ? { d: '#3a4a3a', l: '#a8b89a', b: '#6a7a62' }
          : r === 'unread_margins' ? { d: '#2a2440', l: '#8a7ab8', b: '#4e4670' }
            : { d: '#41692c', l: '#8fbf5a', b: '#5c8a3a' };
  }
  private tuftCache: { key: string; c: HTMLCanvasElement } | null = null;
  private tuftArt() {
    const key = this.cfg?.regionId ?? '';
    if (this.tuftCache?.key !== key) this.tuftCache = { key, c: artCanvas(['..d...d..d....', '.dl..dl.dl..d.', '.dl.dlldl..dl.', 'dlbdlbbdlbdlb.', 'dbbdbbbdbbdbbd', 'dbbbbbbbbbbbbd', '.dddddddddddd.'], this.tuft()) };
    return this.tuftCache.c;
  }

  private drawSlime(ctx: Ctx, s: Blot): boolean {
    const sp = s.spr, T = s.T, now = this.now;
    if (s.state === 'hidden') {
      // only its eyes peek over a tuft of grass, blinking now and then
      const x = Math.round(s.x), y = Math.round(s.y) - 6, bl = Math.sin(now / 900 + s.phase) > 0.93;
      ctx.fillStyle = T.elite ? T.eye : '#fff6e0';
      if (!bl) { ctx.fillRect(x - 2, y, 1, 2); ctx.fillRect(x + 1, y + (Math.sin(now / 1300 + s.phase) > 0 ? 0 : 1), 1, 2); }
      else { ctx.fillRect(x - 2, y + 1, 1, 1); ctx.fillRect(x + 1, y + 1, 1, 1); }
      ctx.drawImage(this.tuftArt(), x - 7, Math.round(s.y) - 8);
      return true;
    }
    let sx = s.sx, sy = s.sy, alpha = 1;
    if (s.state === 'spawn') { const p = clamp((now - s.t0) / 520, 0, 1); sy = p < 0.6 ? lerp(0.1, 1.2, easeOut(p / 0.6)) : lerp(1.2, 1, (p - 0.6) / 0.4); sx = p < 0.6 ? lerp(1.6, 0.9, p / 0.6) : lerp(0.9, 1, (p - 0.6) / 0.4); }
    if (s.state === 'dead') {
      const t = now - s.t0;
      if (t < 140) sy = 1 + 0.1 * Math.sin(t / 20);
      else { const p = clamp((t - 140) / 420, 0, 1); sy = lerp(1, 0.2, easeOut(p)); sx = lerp(1, 1.7, easeOut(p)); alpha = t > 700 ? Math.max(0, 1 - (t - 700) / 500) : 1; }
      if (alpha <= 0) return false;
    }
    const x = Math.round(s.x + s.shiver), y = Math.round(s.y - s.z);
    ctx.save(); ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    if (s.lean) ctx.transform(1, 0, -s.lean * s.dir, 1, 0, 0);
    ctx.scale(sx * s.dir, sy);
    if (sp.rim) { const pulse = T.elite ? 0.4 + 0.25 * Math.sin(now / 160) : 0.25 + 0.2 * Math.sin(now / 300 + s.phase); ctx.globalAlpha = alpha * pulse; ctx.drawImage(sp.rim, -sp.W / 2 - 2, -sp.H - 2); ctx.globalAlpha = alpha; }
    ctx.drawImage(sp.body, -sp.W / 2, -sp.H);
    if (s.inflate > 0) { ctx.fillStyle = T.l; const r = Math.round(s.inflate * 2); ctx.fillRect(Math.round(sp.cx) - sp.W / 2 - r, -sp.H + sp.spoutY + 1 - r, 1 + r * 2, 1 + r); ctx.fillStyle = T.h; ctx.fillRect(Math.round(sp.cx) - sp.W / 2, -sp.H + sp.spoutY + 1 - r, 1, 1); }
    if (s.kind === 'splitter' && !s.child) { ctx.fillStyle = T.o; const cx = Math.round(sp.cx) - sp.W / 2; for (let yy = sp.top + 2, kk = 0; yy < sp.bot - 1; yy++, kk++) ctx.fillRect(cx + (kk % 3 === 1 ? 1 : 0), -sp.H + yy, 1, 1); }
    if (now - s.flashAt < 90) ctx.drawImage(sp.white, -sp.W / 2, -sp.H);
    else if (s.charge > 0) { ctx.globalAlpha = alpha * s.charge * (0.25 + 0.25 * Math.sin(now / 40)); ctx.drawImage(sp.white, -sp.W / 2, -sp.H); ctx.globalAlpha = alpha; }
    ctx.translate(-sp.W / 2, -sp.H);
    this.drawEyes(ctx, s);
    ctx.restore();
    return true;
  }

  private drawEyes(ctx: Ctx, s: Blot) {
    const sp = s.spr, T = s.T, now = this.now;
    const lookY = Math.sin(s.look) > 0.5 ? 1 : Math.sin(s.look) < -0.6 ? -1 : 0;
    const ey = sp.ey + lookY, e1 = sp.e1, e2 = sp.e2;
    ctx.fillStyle = T.eye;
    const dead = s.state === 'dead', hurt = now - s.hurtAt < 300, blink = now < s.blinkUntil;
    const wide = s.state === 'alert';
    const angry = s.state === 'chase' || s.state === 'attack' || s.state === 'spit';
    const eyes: [number, number][] = sp.e3 != null ? [[0, e1], [1, e2], [2, sp.e3]] : [[0, e1], [1, e2]];
    for (const [i, ex] of eyes) {
      const yOff = i === 1 ? 1 : i === 2 ? -1 : 0;
      if (dead) { ctx.fillRect(ex - 1, ey - 1 + yOff, 1, 1); ctx.fillRect(ex + 1, ey - 1 + yOff, 1, 1); ctx.fillRect(ex, ey + yOff, 1, 1); ctx.fillRect(ex - 1, ey + 1 + yOff, 1, 1); ctx.fillRect(ex + 1, ey + 1 + yOff, 1, 1); continue; }
      if (hurt) { const d = i === 0 ? 1 : -1; ctx.fillRect(ex - d, ey + yOff, 1, 1); ctx.fillRect(ex, ey + 1 + yOff, 1, 1); ctx.fillRect(ex - d, ey + 2 + yOff, 1, 1); continue; }
      if (blink) { ctx.fillRect(ex, ey + 1 + yOff, sp.big ? 2 : 1, 1); continue; }
      if (wide) { ctx.fillRect(ex, ey - 1 + yOff, 2, 3); ctx.fillStyle = '#ffffff'; ctx.fillRect(ex, ey - 1 + yOff, 1, 1); ctx.fillStyle = T.eye; continue; }
      ctx.fillRect(ex, ey + yOff, sp.big ? 2 : 1, 2);
      if (sp.big) { ctx.fillStyle = T.elite ? '#fff6d0' : '#ffffff'; ctx.fillRect(ex, ey + yOff, 1, 1); ctx.fillStyle = T.eye; }
      if (angry) { ctx.fillStyle = T.o; ctx.fillRect(i === 0 ? ex - 1 : ex + (sp.big ? 1 : 0), ey - 1 + yOff, 2, 1); ctx.fillStyle = T.eye; }
    }
    const mx = Math.round((e1 + e2) / 2), my = ey + 3;
    ctx.fillStyle = T.o;
    if (dead) ctx.fillRect(mx - 1, my, 3, 1);
    else if (wide || s.inflate > 0.2 || (s.state === 'attack' && now - s.t0 > 420) || hurt) ctx.fillRect(mx, my, 2, 2);
    else { ctx.fillRect(mx, my, 1, 1); ctx.fillRect(mx + 1, my + 1, 1, 1); }
  }

  private drawSlimeGlow(ctx: Ctx, s: Blot): boolean {
    const T = s.T; if (!T.glow || s.state === 'dead' || s.state === 'hidden') return false;
    const sp = s.spr, now = this.now, night = this.night > 0.5;
    const pulse = T.elite ? 0.75 + 0.25 * Math.sin(now / 160) : 0.75 + 0.25 * Math.sin(now / 300 + s.phase);
    const sz = sp.W * (T.elite ? 3.2 : 2.4) * (night ? 1.25 : 1);
    ctx.globalAlpha = (T.glowA ?? 0.5) * pulse * (night ? 1 : 0.7);
    ctx.drawImage(glowSprite(T.glow), s.x - sz / 2, s.y - s.z - sp.H / 2 - sz / 2, sz, sz);
    if (T.elite && T.glow2) {
      ctx.globalAlpha = 0.5 * pulse; const g2 = sz * 0.55; ctx.drawImage(glowSprite(T.glow2), s.x - g2 / 2, s.y - s.z - sp.H / 2 - g2 / 2, g2, g2);
      ctx.globalAlpha = 1;
      for (let i = 0; i < 4; i++) {
        const a = now / 600 + (i * Math.PI) / 2, rx = sp.W * 0.7, ry = sp.W * 0.25;
        const px = s.x + Math.cos(a) * rx, py = s.y - s.z - sp.H * 0.45 + Math.sin(a) * ry - Math.sin(now / 300 + i) * 3;
        ctx.fillStyle = i % 2 ? T.glow2 : '#ffd8f4'; ctx.fillRect(Math.round(px), Math.round(py), 1, 1);
        if (Math.sin(a) > 0.6) { ctx.fillRect(Math.round(px) - 1, Math.round(py), 3, 1); ctx.fillRect(Math.round(px), Math.round(py) - 1, 1, 3); }
      }
    }
    ctx.globalAlpha = 1;
    return true;
  }

  private drawOver(ctx: Ctx, s: Blot): boolean {
    const sp = s.spr, now = this.now, A = art();
    let drew = false;
    if (s.state === 'hidden') return false;
    if (s.state !== 'dead' && s.state !== 'spawn') {
      const fr = A.acc[s.el];
      const img = fr[Math.floor(now / (s.el === 'storm' ? 120 : 260) + s.phase) % 2];
      const bob = s.el === 'light' || s.el === 'water' ? Math.round(Math.sin(now / 400 + s.phase)) : 0;
      const y = Math.round(s.y - s.z - sp.H * s.sy) - img.height + (s.el === 'light' ? -2 : 2) + bob;
      ctx.drawImage(img, Math.round(s.x - img.width / 2), y); drew = true;
    }
    const barOn = s.state !== 'dead' && now - s.hpShow < 2600 && s.hp < s.maxHp;
    if (s.warn && s.state !== 'dead') { const x = Math.round(s.x), y = Math.round(s.y - s.z - sp.H - (barOn ? 11 : 6)); ctx.drawImage(A.warn, x - 3, y - 6); drew = true; }
    if (s.mark) {
      const t = now - s.mark.t0;
      if (t > 1100) s.mark = null;
      else if (t >= 0) {
        const p = clamp(t / 160, 0, 1), sc = p < 1 ? lerp(0.3, 1.25, p) : 1 + 0.25 * Math.exp(-(t - 160) / 120);
        const yy = s.y - s.z - sp.H - 6 - Math.sin(Math.min(1, t / 300) * Math.PI) * 2;
        ctx.save(); ctx.globalAlpha = t > 900 ? (1100 - t) / 200 : 1; ctx.translate(Math.round(s.x), Math.round(yy)); ctx.scale(sc, sc); ctx.drawImage(s.mark.c, -2.5, -8); ctx.restore();
        drew = true;
      }
    }
    if (barOn) {
      const w = Math.max(12, Math.round(sp.W * 0.8)), x = Math.round(s.x - w / 2), y = Math.round(s.y - s.z - sp.H - 4);
      ctx.globalAlpha = now - s.hpShow > 2100 ? (2600 - (now - s.hpShow)) / 500 : 1;
      ctx.fillStyle = '#1a0e06'; ctx.fillRect(x - 1, y - 1, w + 2, 4);
      ctx.fillStyle = '#5a2418'; ctx.fillRect(x, y, w, 2);
      const f = Math.max(0, s.hp / s.maxHp); ctx.fillStyle = f > 0.5 ? '#7ad24a' : f > 0.25 ? '#f2c232' : '#e4533c'; ctx.fillRect(x, y, Math.max(1, Math.round(w * f)), 2);
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(x, y, Math.max(1, Math.round(w * f)), 1);
      pixelText(ctx, 'Lv' + s.lv, x + w + 9, y - 2, 1, s.T.l, '#1a0e06');
      ctx.globalAlpha = 1; drew = true;
    }
    return drew;
  }
}

