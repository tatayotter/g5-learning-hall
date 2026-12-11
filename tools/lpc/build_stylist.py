#!/usr/bin/env python3
"""Builds public/npcs/walk/stylist_right.webp, the Stylist NPC in Inkwell Town, from LPC parts.

One row facing right: 8 walk frames then the idle pose (the layout lib/townNpcs.ts expects).
Needs a clone of the Universal LPC generator (blobs are fetched on demand):
  git clone --depth 1 --filter=blob:none --sparse \
    https://github.com/liberatedpixelcup/Universal-LPC-Spritesheet-Character-Generator /tmp/lpc_repo
  (cd /tmp/lpc_repo && git sparse-checkout set sheet_definitions palette_definitions)
  python3 tools/lpc/build_stylist.py /tmp/lpc_repo public/npcs/walk/stylist_right.webp lib/lpc/credits-npcs.json
"""
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from lpc_compose import Lpc  # noqa: E402

SKIN = 'olive'
STYLIST = [
    ('body/body.json', {'color_1': SKIN}),
    ('head/heads/human/heads_human_female_small.json', {'color_1': SKIN, 'color_2': 'brown'}),
    ('legs/skirts/legs_skirt_belle.json', {'color_1': 'charcoal'}),
    ('feet/shoes/feet_shoes_sara.json', {'color_1': 'red'}),
    ('torso/shirts/longsleeve/torso_clothes_longsleeve2_cardigan.json', {'color_1': 'teal'}),
    ('headwear/neck/neck_necklace_beaded_small.json', {'color_1': 'gold'}),
    ('headwear/accessories/earrings/facial_earring_left.json', {'color_1': 'yellow'}),
    ('headwear/accessories/earrings/facial_earring_right.json', {'color_1': 'yellow'}),
    ('hair/braids/hair_bangs_bun.json', {'color_1': 'pink'}),
    ('headwear/accessories/glasses/facial_glasses_halfmoon.json', {'color_1': 'red'}),
]


def credits(lpc: Lpc, items) -> list[dict]:
    """The credit entries (authors, licences, links) of every file these parts draw from."""
    out, seen = [], set()
    for rel, _ in items:
        d = lpc.definition(rel)
        paths = {d[k].get('teen') for k in d if k.startswith('layer_')} - {None}
        for c in d.get('credits', []):
            f = c.get('file', '')
            if not any(p.startswith(f) or f.startswith(p.rstrip('/')) for p in paths) and len(d.get('credits', [])) > 1:
                continue
            key = (f, tuple(c.get('authors', [])))
            if key in seen:
                continue
            seen.add(key)
            out.append({'part': d.get('name', rel), 'file': f, 'authors': c.get('authors', []),
                        'licenses': c.get('licenses', []), 'urls': c.get('urls', [])})
    return out


def main(repo: str, out: str, credits_out: str | None = None):
    lpc = Lpc(repo)
    walk = lpc.compose(STYLIST, 'walk')
    if credits_out:
        import json
        Path(credits_out).write_text(json.dumps({'stylist': credits(lpc, STYLIST)}, indent=1, ensure_ascii=False) + '\n')
    row = 3  # LPC rows: up, left, down, right
    frames = [walk.crop((c * 64, row * 64, c * 64 + 64, row * 64 + 64)) for c in [1, 2, 3, 4, 5, 6, 7, 8, 0]]
    boxes = [f.getbbox() for f in frames]
    x0, y0 = min(b[0] for b in boxes), min(b[1] for b in boxes)
    x1, y1 = max(b[2] for b in boxes), max(b[3] for b in boxes)
    half = max(32 - x0, x1 - 32) + 1  # centred, so turning around doesn't jump
    x0, x1, y0 = 32 - half, 32 + half, y0 - 1
    w, h = x1 - x0, y1 - y0
    sheet = Image.new('RGBA', (w * len(frames), h))
    for i, f in enumerate(frames):
        sheet.alpha_composite(f.crop((x0, y0, x1, y1)), (i * w, 0))
    sheet.save(out, lossless=True)
    print(f'{out}: frame {w}x{h}, body {y1 - min(b[1] for b in boxes)} px')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
