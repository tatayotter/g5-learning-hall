#!/usr/bin/env python3
"""The tools a kid's LPC hero swings on the map (lib/phaserMap/chopSwing.ts), from the Universal LPC
generator's hand tools (bluecarrot16 and others; OGA-BY / CC-BY, store-safe).

Writes public/lpc/tools/<tool>_<tier>.webp: the right-facing frames, 128 x 128 each, row 0 the part
behind the body, row 1 the part in front. The body's 64 px frame sits at (32, 32) in each, the way
the generator lays it out. Frame k goes with the hero's action frame k (lib/lpc/look.ts):
  axe, pickaxe   6 frames, with the slash frames 0-5
  can            8 frames, with the thrust frames 0-7
Tiers recolour the metal: 1 stone (steel), 2 bronze, 3 silver, 4 gold. Also writes
lib/lpc/credits-tools.json for the Art Credits page.

  python3 tools/lpc/build_tools.py /tmp/lpc_repo   (build_wardrobe.py runs it too)
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from lpc_compose import Lpc  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
TIER_METAL = ['steel', 'bronze', 'silver', 'gold']
RIGHT = 3
# tool: (definition, [(behind file, front file)], frame size of the source, frames)
TOOLS = {
    'axe': ('tools/tool_axe.json', ('tools/axe/bg.png', 'tools/axe/fg.png'), 128, 6),
    'pickaxe': ('tools/tool_pickaxe.json', ('tools/pickaxe/bg.png', 'tools/pickaxe/fg.png'), 128, 6),
    'can': ('tools/tool_watering_can.json', ('tools/watering_can/bg/thrust.png', 'tools/watering_can/fg/thrust.png'), 64, 8),
}


def metal_pairs(lpc: Lpc, colours: set, metal: str, materials: list[str]) -> list:
    """Map the ramp the art is drawn in (searched over these materials) onto a metal ramp."""
    best, score = None, -1.0
    for mat in materials:
        lpc.palettes(mat)
        for ramp in lpc._ramps[mat]:
            hit = sum(1 for h in ramp if any(max(abs(a - b) for a, b in zip(Lpc.rgb(h), c)) <= 1 for c in colours))
            if hit / len(ramp) > score:
                best, score = ramp, hit / len(ramp)
    target = lpc.palettes('metal')[metal]
    if not best or len(best) != len(target):
        return []
    return [(Lpc.rgb(s), Lpc.rgb(t)) for s, t in zip(best, target)]


def main(repo: str):
    lpc = Lpc(repo)
    out_dir = ROOT / 'public/lpc/tools'
    out_dir.mkdir(parents=True, exist_ok=True)
    credits = {}
    for tool, (def_rel, files, size, n) in TOOLS.items():
        d = lpc.definition(def_rel)
        rows = []
        for f in files:
            a = np.array(Image.open(lpc.blob(f'spritesheets/{f}')).convert('RGBA'))
            row = np.zeros((128, 128 * n, 4), np.uint8)
            for k in range(n):
                cell = a[RIGHT * size:(RIGHT + 1) * size, k * size:(k + 1) * size]
                o = (128 - size) // 2
                row[o:o + cell.shape[0], k * 128 + o:k * 128 + o + cell.shape[1]] = cell
            rows.append(row)
        sheet = np.concatenate(rows, 0)
        colours = {tuple(int(v) for v in c) for c in np.unique(sheet[sheet[..., 3] > 0][:, :3], axis=0)}
        # The axe's and pickaxe's heads are metal; the can is drawn in a wood ramp but recolours as metal.
        mats = ['metal'] if tool != 'can' else ['wood', 'metal']
        for tier, metal in enumerate(TIER_METAL, 1):
            out = Lpc.apply_recolor(sheet, metal_pairs(lpc, colours, metal, mats))
            Image.fromarray(out).save(out_dir / f'{tool}_{tier}.webp', lossless=True, method=6)
        credits[tool] = [{'file': c.get('file', ''), 'authors': c.get('authors', []), 'licenses': c.get('licenses', []),
                          'urls': c.get('urls', [])} for c in d.get('credits', [])]
    (ROOT / 'lib/lpc/credits-tools.json').write_text(json.dumps(credits, indent=1, ensure_ascii=False) + '\n')
    size = sum(p.stat().st_size for p in out_dir.glob('*.webp'))
    print(f'tools: {len(TOOLS) * 4} sheets, {size // 1024} KB')


if __name__ == '__main__':
    main(sys.argv[1])
