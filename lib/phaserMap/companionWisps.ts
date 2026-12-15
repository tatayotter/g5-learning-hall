// lib/phaserMap/companionWisps.ts
// The kid's team curios, out on the map as little wisps of their element's colour (the same pixel
// wisps as the Cinderreach and Unread Margins, critters.ts), floating around the kid. Standing
// still they circle slowly at shoulder height, each bobbing on its own; walking, they drift behind
// in a loose line and catch up when the kid stops. The curio that fights first (the active one)
// flies closest and a little bigger. A legendary curio's wisp shimmers: a halo slowly cycling
// through the rainbow and three tiny rainbow sparks circling it. A wisp in front of the kid is drawn over them, one behind
// under them, and their glow shines through the night.
//
// Worked out in map tiles, then drawn in world pixels like the kid's sprite: the map scrolls by
// moving every sprite (the transform's offset), so following in screen pixels would leave the
// wisps hanging where the screen was. Looks only: nothing is saved. With "reduce motion" on they
// hang still beside the kid.
import Phaser from 'phaser';
import { GLOW_DEPTH, type Transform } from './ambience';
import { makeTextures } from './critters';
import type { WispColor } from '@/lib/wildlife';
import type { Element } from '@/lib/monsterConfig';
import type { Companion } from '@/lib/companions';

const UNIT = 32;
const COLOR: Record<Element, WispColor> = {
  fire: 'fire', water: 'water', leaf: 'leaf', storm: 'storm', shadow: 'shadow', light: 'light',
};

export type { Companion };

interface Wisp {
  color: WispColor;
  active: boolean;
  img: Phaser.GameObjects.Image;
  glow: Phaser.GameObjects.Image;
  rainbow: { halo: Phaser.GameObjects.Image; sparks: Phaser.GameObjects.Image[] } | null; // legendary
  x: number; y: number; // where it floats, in tiles on the map (its height above the ground included)
  lift: number; // its height above the ground, tiles
  phase: number;
  speed: number; // how quickly it catches up (per second)
}

export default class CompanionWisps {
  private wisps: Wisp[] = [];
  private key = '';
  private last: { x: number; y: number } | null = null;
  private vel = { x: 0, y: 0 }; // smoothed, tiles per second
  private readonly still: boolean;

  constructor(private scene: Phaser.Scene) {
    makeTextures(scene);
    if (!scene.textures.exists('companion:halo')) {
      // White, so a tint can colour it (the rainbow halo).
      const n = 32;
      const tex = scene.textures.createCanvas('companion:halo', n, n);
      if (tex) {
        const ctx = tex.getContext();
        const grad = ctx.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(0.45, 'rgba(255,255,255,0.55)');
        grad.addColorStop(0.62, 'rgba(255,255,255,0.25)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, n, n);
        tex.refresh();
      }
    }
    if (!scene.textures.exists('companion:spark')) {
      const tex = scene.textures.createCanvas('companion:spark', 3, 3);
      if (tex) {
        const ctx = tex.getContext();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(1, 0, 1, 3);
        ctx.fillRect(0, 1, 3, 1);
        tex.refresh();
      }
    }
    this.still = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  set(list: Companion[]) {
    const key = list.map(c => `${c.element}${c.active ? '*' : ''}${c.legendary ? '!' : ''}`).join(',');
    if (key === this.key) return;
    this.key = key;
    const old = this.wisps;
    this.wisps = list.map((c, i) => {
      const color = COLOR[c.element] ?? 'light';
      const prev = old[i];
      const glow = this.scene.add.image(prev?.x ?? 0, prev?.y ?? 0, `critter:glow_${color}`)
        .setBlendMode(Phaser.BlendModes.ADD).setDepth(GLOW_DEPTH).setVisible(false);
      const img = this.scene.add.image(prev?.x ?? 0, prev?.y ?? 0, `critter:wisp_${color}0`).setOrigin(0.5, 1).setVisible(false);
      const rainbow = c.legendary ? {
        halo: this.scene.add.image(0, 0, 'companion:halo').setBlendMode(Phaser.BlendModes.ADD).setDepth(GLOW_DEPTH).setVisible(false),
        sparks: [0, 1, 2].map(() => this.scene.add.image(0, 0, 'companion:spark').setBlendMode(Phaser.BlendModes.ADD).setDepth(GLOW_DEPTH + 0.01).setVisible(false)),
      } : null;
      return { color, active: c.active, img, glow, rainbow, x: prev?.x ?? NaN, y: prev?.y ?? NaN, lift: 0.78, phase: i * 1.9 + Math.random(), speed: 3.2 + i * 0.7 + Math.random() * 0.5 };
    });
    for (const w of old) this.drop(w);
  }

  private drop(w: Wisp) {
    w.img.destroy(); w.glow.destroy();
    w.rainbow?.halo.destroy();
    w.rainbow?.sparks.forEach(s => s.destroy());
  }

  // Map combat (blots.ts): where the leader flies while it dashes at a Blot (tiles, lift included).
  private pin: { x: number; y: number } | null = null;
  pinActive(p: { x: number; y: number } | null) { this.pin = p; }

  /** The leader wisp in world pixels: its body, and the ground under it (map combat shoots from here). */
  activeSpot(t: Transform): { x: number; y: number; groundY: number } | null {
    const w = this.wisps.find(q => q.active) ?? this.wisps[0];
    if (!w || Number.isNaN(w.x) || !w.img.visible) return null;
    const px = t.tileW / UNIT;
    return { x: t.offsetX + w.x * t.tileW, y: t.offsetY + w.y * t.tileH - 3 * px, groundY: t.offsetY + (w.y + w.lift) * t.tileH };
  }

  /** Each frame, once the kid has moved. feet: the kid's shadow (world px); depth: the kid's sprite. */
  update(t: Transform, time: number, dt: number, feet: { x: number; y: number } | null, depth: number, hidden: boolean) {
    const on = !!feet && !hidden;
    for (const w of this.wisps) {
      w.img.setVisible(on); w.glow.setVisible(on);
      w.rainbow?.halo.setVisible(on);
      w.rainbow?.sparks.forEach(s => s.setVisible(on));
    }
    if (!on || !feet) { this.last = null; return; }
    const tw = t.tileW, th = t.tileH;
    const sec = Math.min(0.1, Math.max(0.001, dt / 1000));
    // The kid's feet in map tiles (not on screen, which scrolls with the camera).
    const fx = (feet.x - t.offsetX) / tw, fy = (feet.y - t.offsetY) / th;
    // The kid's speed and heading (tiles/s), smoothed so a single step doesn't jerk them.
    if (this.last) {
      const vx = (fx - this.last.x) / sec, vy = (fy - this.last.y) / sec;
      const k = 1 - Math.exp(-sec * 8);
      this.vel.x += (vx - this.vel.x) * k;
      this.vel.y += (vy - this.vel.y) * k;
    }
    this.last = { x: fx, y: fy };
    const speed = Math.hypot(this.vel.x, this.vel.y);
    const moving = Math.min(1, speed / 1.5); // 0 standing .. 1 walking or faster
    const hx = speed > 0.05 ? this.vel.x / speed : 0, hy = speed > 0.05 ? this.vel.y / speed : 0;
    const n = this.wisps.length;
    const px = tw / UNIT; // one art pixel at this zoom

    this.wisps.forEach((w, i) => {
      // Standing: a slow circle around the kid. Walking: a loose line trailing behind.
      const ring = w.active ? 0.5 : 0.62 + 0.06 * (i % 2);
      const a = (this.still ? 0 : time / 1500) + (i * Math.PI * 2) / Math.max(1, n) + w.phase * 0.1;
      const ox = Math.cos(a) * ring, oz = Math.sin(a) * ring * 0.45; // oz: toward the camera (+) or away
      const back = w.active ? 0.45 : 0.6 + 0.32 * i;
      const side = Math.sin(time / 600 + w.phase) * 0.18;
      const gx = ox * (1 - moving) + (-hx * back - hy * side) * moving;
      const gz = oz * (1 - moving) + (-hy * back + hx * side) * moving;
      const lift = 0.78 + (this.still ? 0 : Math.sin(time / 420 + w.phase * 2) * 0.07);
      let tx = fx + gx, ty = fy + gz - lift;
      w.lift = lift;
      if (w.active && this.pin) { tx = this.pin.x; ty = this.pin.y; }
      if (Number.isNaN(w.x) || this.still || (w.active && this.pin)) { w.x = tx; w.y = ty; }
      else {
        const k = 1 - Math.exp(-sec * w.speed);
        w.x += (tx - w.x) * k;
        w.y += (ty - w.y) * k;
      }
      // In front of the kid when lower on the screen than their feet.
      const front = w.y + lift > fy + 1 / th;
      const scale = (w.active ? 0.95 : 0.8) * px * (front ? 1 : 0.9);
      const frame = this.still ? 0 : Math.floor(time / 140 + i) % 3;
      const x = Math.round(t.offsetX + w.x * tw), y = Math.round(t.offsetY + w.y * th);
      w.img.setTexture(`critter:wisp_${w.color}${frame}`).setPosition(x, y).setScale(scale)
        .setDepth(depth + (front ? 0.02 : -0.02)).setAlpha(front ? 1 : 0.85);
      const flick = this.still ? 1 : 0.85 + 0.15 * Math.sin(time / 110 + i * 5);
      w.glow.setPosition(x, y - 4 * px).setScale((w.active ? 0.75 : 0.6) * px).setAlpha((front ? 0.85 : 0.6) * flick);
      if (w.rainbow) {
        // The halo's colour walks round the rainbow; the sparks sit a third of the way apart on it.
        const hue = ((this.still ? 0 : time / 2600) + w.phase * 0.13) % 1;
        const cx = x, cy = y - 3.5 * px;
        w.rainbow.halo.setPosition(cx, cy).setScale(0.62 * px * (1 + (this.still ? 0 : 0.06 * Math.sin(time / 300 + i))))
          .setTint(Phaser.Display.Color.HSVToRGB(hue, 0.75, 1).color).setAlpha(front ? 0.9 : 0.6);
        w.rainbow.sparks.forEach((s, j) => {
          const a = (this.still ? 0 : time / 520) + (j * Math.PI * 2) / 3 + w.phase;
          const r = 6.5 * px;
          s.setPosition(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r * 0.7))
            .setScale(px * 0.9).setTint(Phaser.Display.Color.HSVToRGB((hue + j / 3) % 1, 0.6, 1).color)
            .setAlpha((front ? 1 : 0.6) * (this.still ? 1 : 0.6 + 0.4 * Math.sin(time / 140 + j * 2)));
        });
      }
    });
  }

  destroy() {
    for (const w of this.wisps) this.drop(w);
    this.wisps = [];
  }
}
