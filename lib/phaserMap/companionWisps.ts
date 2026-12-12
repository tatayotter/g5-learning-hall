// lib/phaserMap/companionWisps.ts
// The kid's team curios, out on the map as little wisps of their element's colour (the same pixel
// wisps as the Cinderreach and Unread Margins, critters.ts), floating around the kid. Standing
// still they circle slowly at shoulder height, each bobbing on its own; walking, they drift behind
// in a loose line and catch up when the kid stops. The curio that fights first (the active one)
// flies closest and a little bigger. A wisp in front of the kid is drawn over them, one behind
// under them, and their glow shines through the night.
//
// World pixels, like the kid's own sprite and shadow. Looks only: nothing is saved. With "reduce
// motion" on they hang still beside the kid.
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
  x: number; y: number; // where it floats, world px (its height above the ground included)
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
    this.still = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  set(list: Companion[]) {
    const key = list.map(c => `${c.element}${c.active ? '*' : ''}`).join(',');
    if (key === this.key) return;
    this.key = key;
    const old = this.wisps;
    this.wisps = list.map((c, i) => {
      const color = COLOR[c.element] ?? 'light';
      const prev = old[i];
      const glow = this.scene.add.image(prev?.x ?? 0, prev?.y ?? 0, `critter:glow_${color}`)
        .setBlendMode(Phaser.BlendModes.ADD).setDepth(GLOW_DEPTH).setVisible(false);
      const img = this.scene.add.image(prev?.x ?? 0, prev?.y ?? 0, `critter:wisp_${color}0`).setOrigin(0.5, 1).setVisible(false);
      return { color, active: c.active, img, glow, x: prev?.x ?? NaN, y: prev?.y ?? NaN, phase: i * 1.9 + Math.random(), speed: 3.2 + i * 0.7 + Math.random() * 0.5 };
    });
    for (const w of old) { w.img.destroy(); w.glow.destroy(); }
  }

  /** Each frame, once the kid has moved. feet: the kid's shadow (world px); depth: the kid's sprite. */
  update(t: Transform, time: number, dt: number, feet: { x: number; y: number } | null, depth: number, hidden: boolean) {
    const on = !!feet && !hidden;
    for (const w of this.wisps) { w.img.setVisible(on); w.glow.setVisible(on); }
    if (!on || !feet) { this.last = null; return; }
    const tw = t.tileW, th = t.tileH;
    const sec = Math.min(0.1, Math.max(0.001, dt / 1000));
    // The kid's speed and heading (tiles/s), smoothed so a single step doesn't jerk them.
    if (this.last) {
      const vx = (feet.x - this.last.x) / tw / sec, vy = (feet.y - this.last.y) / th / sec;
      const k = 1 - Math.exp(-sec * 8);
      this.vel.x += (vx - this.vel.x) * k;
      this.vel.y += (vy - this.vel.y) * k;
    }
    this.last = { x: feet.x, y: feet.y };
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
      const tx = feet.x + gx * tw, groundY = feet.y + gz * th;
      const ty = groundY - lift * th;
      if (Number.isNaN(w.x) || this.still) { w.x = tx; w.y = ty; }
      else {
        const k = 1 - Math.exp(-sec * w.speed);
        w.x += (tx - w.x) * k;
        w.y += (ty - w.y) * k;
      }
      // In front of the kid when lower on the screen than their feet.
      const front = w.y + lift * th > feet.y + 1;
      const scale = (w.active ? 0.95 : 0.8) * px * (front ? 1 : 0.9);
      const frame = this.still ? 0 : Math.floor(time / 140 + i) % 3;
      const x = Math.round(w.x), y = Math.round(w.y);
      w.img.setTexture(`critter:wisp_${w.color}${frame}`).setPosition(x, y).setScale(scale)
        .setDepth(depth + (front ? 0.02 : -0.02)).setAlpha(front ? 1 : 0.85);
      const flick = this.still ? 1 : 0.85 + 0.15 * Math.sin(time / 110 + i * 5);
      w.glow.setPosition(x, y - 4 * px).setScale((w.active ? 0.75 : 0.6) * px).setAlpha((front ? 0.85 : 0.6) * flick);
    });
  }

  destroy() {
    for (const w of this.wisps) { w.img.destroy(); w.glow.destroy(); }
    this.wisps = [];
  }
}
