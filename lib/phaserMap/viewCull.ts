// lib/phaserMap/viewCull.ts
// Only draw what the camera can see. Phaser sends every visible game object to the GPU each
// frame, wherever it is, and the map draws all of its tiles (see TrainingMapScene's note on
// this Phaser line's tile culling). A town has thousands of tiles and over a thousand small
// images (swaying plant rows, tree canopy tiles, lamp glows), but the view shows a tenth of
// them; on a phone the work of sending the rest was most of each frame.
//
// Two parts:
// - cullTiles: a tilemap layer's cull callback that keeps the tiles in view (plus a margin).
// - ViewCuller: once a frame, marks objects outside the view so the camera skips them. It uses
//   the object's cameraFilter (Phaser's "this camera ignores me"), never `visible`, so it can't
//   fight the code that shows and hides things.
import Phaser from 'phaser';

export interface ViewRect { x: number; y: number; right: number; bottom: number }

type CroppedCamera = Phaser.Cameras.Scene2D.Camera & { cropX?: [number, number] };

/** On a tall phone screen the page shows only a middle strip of the canvas (CSS crops the
 *  sides). Tell the culling which world x range that strip is, so the hidden sides are skipped. */
export function setVisibleStrip(cam: Phaser.Cameras.Scene2D.Camera, left: number, right: number) {
  (cam as CroppedCamera).cropX = [left, right];
}

// The part of the world the camera shows. The map zooms from the top-left corner on a sharp
// canvas (origin 0) and is unzoomed otherwise, but this works for any origin.
export function viewRect(cam: Phaser.Cameras.Scene2D.Camera, out: ViewRect = { x: 0, y: 0, right: 0, bottom: 0 }): ViewRect {
  const w = cam.width / cam.zoom, h = cam.height / cam.zoom;
  out.x = cam.scrollX + cam.width * cam.originX * (1 - 1 / cam.zoom);
  out.y = cam.scrollY + cam.height * cam.originY * (1 - 1 / cam.zoom);
  out.right = out.x + w;
  out.bottom = out.y + h;
  const crop = (cam as CroppedCamera).cropX;
  if (crop) {
    out.x = Math.max(out.x, crop[0]);
    out.right = Math.min(out.right, crop[1]);
  }
  return out;
}

const view: ViewRect = { x: 0, y: 0, right: 0, bottom: 0 };
const bounds = { left: 0, top: 0, right: 0, bottom: 0 };

// Tiles are often taller than a map cell (roofs, tree tops hang above their cell), so keep a
// couple of extra rows and columns around the view.
const TILE_PAD = 2;

/** A TilemapLayer cullCallback that keeps only the tiles in view. */
export function cullTiles(
  layer: Phaser.Tilemaps.LayerData,
  camera: Phaser.Cameras.Scene2D.Camera,
  out: Phaser.Tilemaps.Tile[],
  renderOrder: number,
): Phaser.Tilemaps.Tile[] {
  out.length = 0;
  const tl = layer.tilemapLayer;
  const map = tl.tilemap;
  const tw = map.tileWidth * Math.abs(tl.scaleX), th = map.tileHeight * Math.abs(tl.scaleY);
  if (!tw || !th) return out;
  viewRect(camera, view);
  bounds.left = Math.floor((view.x - tl.x) / tw) - TILE_PAD;
  bounds.right = Math.ceil((view.right - tl.x) / tw) + TILE_PAD;
  bounds.top = Math.floor((view.y - tl.y) / th) - TILE_PAD;
  bounds.bottom = Math.ceil((view.bottom - tl.y) / th) + TILE_PAD;
  Phaser.Tilemaps.Components.RunCull(layer, bounds as unknown as Phaser.Geom.Rectangle, renderOrder, out);
  return out;
}

/** Use the view-only tile culling on this layer (instead of drawing every tile). */
export function cullToView(layer: Phaser.Tilemaps.TilemapLayer) {
  layer.setSkipCull(false);
  layer.cullCallback = cullTiles as unknown as typeof layer.cullCallback;
}

type Sized = Phaser.GameObjects.GameObject & {
  x: number; y: number; displayWidth: number; displayHeight: number; originX: number; originY: number;
  scrollFactorX?: number; scrollFactorY?: number; filters?: unknown; cameraFilter: number;
};

// How far outside the view (world px) something may sit and still be drawn: covers rotation,
// sway and glows that spill past an object's own box.
const MARGIN = 64;
// Checking a thousand objects is itself work, so it runs every few frames; the margin is wide
// enough for anything (the kid walks ~3 px a frame) to come into view in the meantime.
const EVERY = 3;

export class ViewCuller {
  private frame = 0;
  private lastZoom = 0;
  constructor(private scene: Phaser.Scene) {}

  /** Mark everything outside the view as skipped for the main camera, everything in it as drawn. */
  run() {
    const cam = this.scene.cameras.main;
    // Straight away after a zoom (the view jumps), otherwise every few frames.
    if (cam.zoom === this.lastZoom && ++this.frame % EVERY !== 0) return;
    this.lastZoom = cam.zoom;
    const v = viewRect(cam, view);
    const id = cam.id;
    const x0 = v.x - MARGIN, y0 = v.y - MARGIN, x1 = v.right + MARGIN, y1 = v.bottom + MARGIN;
    const list = this.scene.children.list;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if ((o as Phaser.GameObjects.Container).type === 'Container') {
        const c = o as Phaser.GameObjects.Container;
        // One level in: containers that follow the map like a tilemap layer (no rotation).
        if (c.rotation !== 0 || !c.visible) continue;
        const sx = c.scaleX, sy = c.scaleY;
        if (!sx || !sy) continue;
        const lx0 = (x0 - c.x) / sx, lx1 = (x1 - c.x) / sx, ly0 = (y0 - c.y) / sy, ly1 = (y1 - c.y) / sy;
        const kids = c.list;
        for (let k = 0; k < kids.length; k++) this.mark(kids[k] as Sized, lx0, ly0, lx1, ly1, id);
      } else {
        this.mark(o as Sized, x0, y0, x1, y1, id);
      }
    }
  }

  private mark(o: Sized, x0: number, y0: number, x1: number, y1: number, id: number) {
    // Only plain things with a size: no containers, graphics, layers, emitters, or filtered objects.
    const type = o.type;
    if (type === 'Container' || type === 'TilemapLayer' || type === 'Graphics' || o.displayWidth === undefined
      || o.filters || (o.scrollFactorX !== undefined && (o.scrollFactorX !== 1 || o.scrollFactorY !== 1))) {
      return;
    }
    const w = Math.abs(o.displayWidth), h = Math.abs(o.displayHeight);
    const left = o.x - w * o.originX, top = o.y - h * o.originY;
    const out = left > x1 || top > y1 || left + w < x0 || top + h < y0;
    const want = out ? (o.cameraFilter | id) : (o.cameraFilter & ~id);
    if (want !== o.cameraFilter) o.cameraFilter = want;
  }
}
