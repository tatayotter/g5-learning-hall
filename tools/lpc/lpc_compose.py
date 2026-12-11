#!/usr/bin/env python3
"""Compose LPC layers (teen body) from the Universal LPC generator repo into one sheet, with
palette recolours. Shared helper for the Stylist NPC, item icons and the wardrobe asset build.

  from lpc_compose import Lpc
  lpc = Lpc('/tmp/lpc_repo')
  img = lpc.compose([('body/body.json', {'color_1': 'olive'}), ...], anim='walk')
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image

BODY = 'teen'


class Lpc:
    def __init__(self, repo: str, cache: str = '/tmp/lpcwork/cache'):
        self.repo = Path(repo)
        self.cache = Path(cache)
        self.cache.mkdir(parents=True, exist_ok=True)
        self._pal: dict[str, dict] = {}

    # ── files ──────────────────────────────────────────────────────────────
    def blob(self, rel: str) -> Path | None:
        out = self.cache / rel
        if out.exists():
            return out
        r = subprocess.run(['git', '-C', str(self.repo), 'show', f'HEAD:{rel}'], capture_output=True)
        if r.returncode != 0:
            return None
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(r.stdout)
        return out

    def ls(self, rel: str) -> list[str]:
        r = subprocess.run(['git', '-C', str(self.repo), 'ls-tree', '--name-only', 'HEAD', rel.rstrip('/') + '/'],
                           capture_output=True, text=True)
        return [l.rsplit('/', 1)[-1] for l in r.stdout.split()]

    def definition(self, rel: str) -> dict:
        p = self.repo / 'sheet_definitions' / rel
        return json.loads(p.read_text())

    # ── palettes ───────────────────────────────────────────────────────────
    def palettes(self, material: str) -> dict[str, list[str]]:
        if material in self._pal:
            return self._pal[material]
        merged: dict[str, list[str]] = {}
        files = sorted((self.repo / 'palette_definitions' / material).glob(f'{material}_*.json'),
                       key=lambda f: (not f.name.endswith('_ulpc.json'), f.name))
        self._ramps = getattr(self, '_ramps', {})
        self._ramps[material] = [r for f in files for r in json.loads(f.read_text()).values()]
        for f in files:
            for k, v in json.loads(f.read_text()).items():
                merged.setdefault(k, v)
        self._pal[material] = merged
        return merged

    def base_variant(self, material: str) -> str:
        meta = json.loads((self.repo / 'palette_definitions' / material / f'meta_{material}.json').read_text())
        return meta.get('base', 'source')

    @staticmethod
    def rgb(h: str) -> tuple[int, int, int]:
        h = h.lstrip('#')
        return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)

    def all_variants(self, material: str) -> dict[str, list[str]]:
        return {**self.palettes('all'), **self.palettes(material)}

    def detect_source(self, material: str, colours: set) -> list[str]:
        """The palette ramp the image is actually drawn in (most of its colours present)."""
        best, score = None, -1
        self.palettes(material)
        for ramp in self._ramps[material]:
            hit = sum(1 for h in ramp if any(max(abs(a - b) for a, b in zip(self.rgb(h), c)) <= 1 for c in colours))
            sc = hit / len(ramp)
            if sc > score:
                best, score = ramp, sc
        return best

    def recolor_map(self, d: dict, colours: dict[str, str], img_colours: set) -> list[tuple[tuple, tuple]]:
        """[(source rgb, target rgb)] for the item's recolour slots."""
        rec = d.get('recolors')
        if not rec:
            return []
        slots = {'color_1': rec} if 'material' in rec else rec
        pairs = []
        for slot, spec in slots.items():
            want = colours.get(slot)
            if not want:
                continue
            mat = spec['material']
            src = self.detect_source(mat, img_colours)
            pals = self.all_variants(mat)
            tgt = pals[want]
            if len(tgt) != len(src):
                raise ValueError(f'{mat}: {want} has {len(tgt)} colours, source {len(src)}')
            for s, t in zip(src, tgt):
                pairs.append((self.rgb(s), self.rgb(t)))
        return pairs

    @staticmethod
    def apply_recolor(a: np.ndarray, pairs) -> np.ndarray:
        if not pairs:
            return a
        out = a.copy()
        rgb = a[..., :3].astype(int)
        vis = a[..., 3] > 0
        done = np.zeros(vis.shape, bool)
        for s, t in pairs:
            m = vis & ~done & (np.abs(rgb - np.array(s)).max(-1) <= 1)
            out[m, :3] = t
            done |= m
        return out

    # ── layers ─────────────────────────────────────────────────────────────
    def layer_file(self, path: str, anim: str, variant: str | None) -> Path | None:
        base = f'spritesheets/{path}'
        if variant:
            f = self.blob(f'{base}{anim}/{variant}.png')
            if f:
                return f
        f = self.blob(f'{base}{anim}.png')
        if f:
            return f
        names = [n for n in self.ls(f'{base}{anim}') if n.endswith('.png')]
        return self.blob(f'{base}{anim}/{names[0]}') if names else None

    def layers(self, def_rel: str, colours: dict[str, str], anim: str, body: str = BODY):
        """[(zPos, RGBA array)] for one item."""
        d = self.definition(def_rel)
        variant = colours.get('variant') or (None if d.get('recolors') else colours.get('color_1'))
        out = []
        for k in sorted(x for x in d if x.startswith('layer_')):
            L = d[k]
            path = L.get(body)
            if not path:
                continue
            f = self.layer_file(path, anim, variant)
            if not f:
                continue
            a = np.array(Image.open(f).convert('RGBA'))
            cols = {tuple(int(v) for v in c) for c in np.unique(a[a[..., 3] > 0][:, :3], axis=0)}
            out.append((L.get('zPos', 0), self.apply_recolor(a, self.recolor_map(d, colours, cols))))
        return out

    def compose(self, items, anim: str = 'walk', body: str = BODY) -> Image.Image:
        all_layers = []
        for i, (def_rel, colours) in enumerate(items):
            for z, a in self.layers(def_rel, colours, anim, body):
                all_layers.append((z, i, a))
        all_layers.sort(key=lambda t: (t[0], t[1]))
        h = max(a.shape[0] for _, _, a in all_layers)
        w = max(a.shape[1] for _, _, a in all_layers)
        canvas = Image.new('RGBA', (w, h), (0, 0, 0, 0))
        for _, _, a in all_layers:
            canvas.alpha_composite(Image.fromarray(a), (0, 0))
        return canvas
