// lib/phaserMap/textureFilter.ts
// Phaser's TextureSource.setFilter re-sends the whole image to the graphics chip just to change
// how it's sampled, and with pixelArt on, Phaser itself calls it on every new texture right after
// uploading it. So every map picture (tilesets up to 2048 x 2048, sprite sheets, the ground) went
// up twice, and the map's own code asked again for most tilesets: on a phone that was seconds of
// frozen screen at start-up. This swaps in a version that only changes the sampling setting,
// and only when it differs. Installed once, when the map or battle code loads.
import Phaser from 'phaser';

type GlWrapper = { webGLTexture: WebGLTexture | null; minFilter: number; magFilter: number };
type Units = { units: unknown[]; bind: (t: unknown, unit: number) => void };
type Source = Phaser.Textures.TextureSource & { __origSetFilter?: (mode: number) => void };

// True when it handled the change (or there was nothing to change).
function setSampling(src: Phaser.Textures.TextureSource, mode: number): boolean {
  const renderer = src.renderer as Partial<Phaser.Renderer.WebGL.WebGLRenderer> | undefined;
  const gl = renderer?.gl;
  const w = src.glTexture as unknown as GlWrapper | null;
  const units = renderer?.glTextureUnits as unknown as Units | undefined;
  if (!gl || !w?.webGLTexture || !units?.bind) return false;
  const want = mode === Phaser.Textures.FilterMode.LINEAR ? gl.LINEAR : gl.NEAREST;
  if (w.minFilter !== want || w.magFilter !== want) {
    const was = units.units[0];
    units.bind(w, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, want);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, want);
    w.minFilter = want;
    w.magFilter = want;
    if (was) units.bind(was, 0);
  }
  src.scaleMode = mode;
  return true;
}

const proto = Phaser.Textures.TextureSource.prototype as Source;
if (!proto.__origSetFilter) {
  const orig = proto.setFilter;
  proto.__origSetFilter = orig;
  proto.setFilter = function (this: Phaser.Textures.TextureSource, mode: number) {
    if (!setSampling(this, mode)) orig.call(this, mode);
  };
}

/** Same as texture.setFilter(mode), named so callers read clearly; never re-uploads. */
export function setTextureFilter(texture: Phaser.Textures.Texture, mode: Phaser.Textures.FilterMode) {
  texture.setFilter(mode);
}
