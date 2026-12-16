#!/usr/bin/env python3
"""Builds the Stylist's outfit shop from the Universal LPC generator.

Writes
  public/lpc/parts/<id>[_<n>].webp   each item's layer art for the teen body: walks, run, tool
                                     actions and special moves (see part_sheet), in the art's own colours
  public/lpc/icons.webp              one 40x40 icon per item (front pose, first colour), a grid
  lib/lpc/wardrobe.json              the catalog the game reads: items, layers (z order), recolour
                                     ramps, offered colours, prices, icon cells
  lib/lpc/credits-wardrobe.json      authors / licences / links of every part, for Art Credits

Only items a kid would wear (no helmets, beards, armour), drawn for the teen body, with a walk, and
with a licence option that allows app stores (OGA-BY / CC-BY / CC0; the "drm_safe" rule from
lpc_shop_catalog.py). Recolourable art ships once and is recoloured in the game.

  python3 tools/lpc/build_wardrobe.py /tmp/lpc_repo
(see build_stylist.py for the sparse clone)
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from lpc_compose import Lpc  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
BODY = 'teen'
ICON = 40
DRM_SAFE = re.compile(r'^(CC0|OGA-BY|CC-BY [0-9])')

# What the shop sells, by group. (definition folder prefix, group)
GROUPS = [
    ('hair/', 'hair'),
    ('torso/shirts/', 'top'), ('torso/dresses/', 'top'), ('torso/aprons/', 'top'), ('torso/vest/', 'top'),
    ('torso/jacket/', 'top'),
    ('legs/', 'bottom'),
    ('feet/', 'shoes'),
    ('headwear/hats/', 'hat'), ('headwear/hoods/', 'hat'), ('headwear/headcover/', 'hat'),
    ('headwear/bandana', 'hat'), ('headwear/kerchief', 'hat'),
    ('headwear/', 'extra'), ('torso/cape/', 'extra'), ('torso/backpack/', 'extra'), ('arms/wrists/', 'extra'),
    ('arms/gloves/', 'extra'), ('torso/waist/', 'extra'),
]
SKIP = re.compile(
    r'beard|mustache|balding|armou?r|helm|armet|barbuta|bascinet|kettle|legion|maximus|morion|spangen|'
    r'sugarloaf|barbarian|visor|plate|chain|mail|bandage|wound|_trim|trim\b|overlay|cockade|feather|skull|'
    r'stitching|thatching|second color|centurion|crest|plumage|pauldron|bauldron|bracers|epaulet|'
    r'hairext|extensions/|ties/|hairtie|rune|quiver|cargo|buckle|shoulders|ring\b|toe|sleeves|'
    r'pregnant|cross amulet|spider|jabot|cravat|cape clip|cape tie|sash_tie|obi knot|mask|hijab|'
    r'sack cloth|flattop|close|nasal|norman|pointed|round|grated|slit|bonnie alt|admiral|commodore|'
    r'lieutenant|foreaft|captain|gem\b|charm|eyepatch 2|eyepatch amb|eyepatch right', re.I)
HAT_TYPES = {'hat', 'bandana', 'headcover', 'kerchief', 'hood'}
# Item art that comes as one file per colour (no recolour): which of those files we ship.
VARIANT_PICK = ['black', 'white', 'red', 'blue', 'green', 'purple', 'brown', 'yellow', 'pink', 'teal',
                'base', 'gold', 'silver']
# The colour each item first shows (its icon and the shop's first pick), rotated so the shop isn't
# a wall of one colour.
SHOWCASE = {'cloth': ['red', 'blue', 'teal', 'purple', 'green', 'orange', 'pink', 'navy', 'yellow', 'sky'],
            'hair': ['chestnut', 'black', 'blonde', 'dark_brown', 'ginger', 'light_brown'],
            'metal': ['gold', 'silver'], 'body': ['olive'], 'eye': ['brown']}

# Colours offered per material (kid-friendly, readable on the map), in shop order.
OFFER = {
    'cloth': ['white', 'gray', 'black', 'red', 'orange', 'yellow', 'green', 'forest', 'teal', 'sky',
              'blue', 'navy', 'purple', 'lavender', 'pink', 'brown', 'tan'],
    'hair': ['black', 'dark_brown', 'chestnut', 'light_brown', 'blonde', 'platinum', 'ginger', 'red', 'pink',
             'violet', 'purple', 'blue', 'green', 'white'],
    'metal': ['gold', 'silver', 'copper', 'steel'],
    'body': ['light', 'amber', 'olive', 'taupe', 'bronze', 'brown', 'black'],
    'eye': ['brown', 'gray', 'blue', 'green'],
    'wood': ['maple', 'walnut', 'oak'],
}
FREE = {  # every kid owns these (a starter look)
    'hair_plain', 'hair_bob', 'hair_ponytail2', 'hair_short_topknot', 'hair_buzzcut', 'hair_curly_short',
    'clothes_tshirt', 'clothes_shortsleeve', 'legs_pants', 'legs_shorts', 'legs_plain_skirt',
    'shoes_basic_shoes',
    # The base outfit every hero starts in (starterLook in lib/lpc/look.ts, Rowil 2026-12-12).
    'clothes_tshirt_buttoned', 'clothes_tshirt_scoop', 'legs_long_pants', 'socks_high_socks',
}
# Prices (gold). Active kids earn ~1,300-2,350 gold a week and sit on 22-28k, so a full fancy outfit
# (~5,000) is a few weeks of saving; colours are free once you own an item.
PRICE = {'hair': 600, 'top': 500, 'bottom': 400, 'shoes': 300, 'hat': 1200, 'extra': 800}
FANCY = re.compile(r'wizard|tricorne|bicorne|cavalier|kimono|cape|christmas|santa|elf|idol|large curls|'
                   r'xlong|relm|cardigan|overalls|belle|formal|striped|gem|amulet|charm', re.I)
CHEAP = re.compile(r'socks|sandals|headband|bandana|kerchief|necklace|earring|glasses|tshirt|leggings|'
                   r'shorts|hose', re.I)
KID_NAMES = {'Relm Short': 'Pixie', 'Relm w/Ponytail': 'Long Ponytail', 'Relm XLong': 'Extra Long',
             'Jewfro': 'Curly Top', 'Shoulderl': 'Side Swoop L', 'Shoulderr': 'Side Swoop R',
             'Original Sleeveless': 'Tank Top', 'Hose': 'Tights', 'Bonnie': 'Bonnet',
             'Ponytail2': 'Ponytail', 'Page2': 'Page Cut 2', 'Parted 3': 'Side Part',
             'Overskirt': 'Over-skirt', 'Lob': 'Long Bob', 'Solid': 'Cape', 'Tattered': 'Ragged Cape',
             'Bowtie 2': 'Bow Tie', 'Eyepatch Left': 'Eyepatch', 'Bicorne Athwart': 'Pirate Hat',
             'Celestial Wizard Hat': 'Wizard Hat', 'Celestial Wizard Moon Hat': 'Moon Wizard Hat',
             'Obi': 'Obi Belt', 'Longsleeve 2': 'Long Sleeve', 'Longsleeve 2 Buttoned': 'Button-up',
             'Longsleeve 2 Scoop': 'Scoop Long Sleeve', 'Longsleeve 2 VNeck': 'V-neck Long Sleeve',
             'Longsleeve Polo': 'Long Polo', 'Shortsleeve': 'Short Sleeve', 'Shortsleeve Polo': 'Polo',
             'Shortsleeve Cardigan': 'Short Cardigan', 'TShirt': 'T-shirt', 'TShirt Buttoned': 'Button T-shirt',
             'TShirt Scoop': 'Scoop T-shirt', 'TShirt VNeck': 'V-neck T-shirt', 'Sleeveless 2': 'Sleeveless',
             'Sleeveless 2 Buttoned': 'Button Vest Top', 'Sleeveless 2 Cardigan': 'Sleeveless Cardigan',
             'Sleeveless 2 Polo': 'Sleeveless Polo', 'Sleeveless 2 Scoop': 'Scoop Tank',
             'Sleeveless 2 VNeck': 'V-neck Tank', 'Leggings 2': 'Leggings 2', 'Halfmessy': 'Half Messy',
             'Spiked liberty 2': 'Spiky 2', 'Xlong': 'Extra Long 2', 'Twists fade': 'Twists Fade',
             'Long tied': 'Long Tied', 'Bob side part': 'Side Bob', 'Body Color': 'Body',
             'Human Female Small': 'Face A', 'Human Male Small': 'Face B', 'Single': 'Single Braid'}


def kid_name(name: str) -> str:
    if name in KID_NAMES:
        return KID_NAMES[name]
    n = name.replace('w/', 'with ').replace('2', ' 2').replace('  ', ' ').strip()
    return n[:1].upper() + n[1:]


def slug(s: str) -> str:
    return re.sub(r'[^a-z0-9]+', '_', s.lower()).strip('_')


def group_of(rel: str) -> str | None:
    for prefix, g in GROUPS:
        if rel.startswith(prefix):
            return g
    return None


def drm_ok(d: dict) -> bool:
    cr = d.get('credits') or []
    return bool(cr) and all(any(DRM_SAFE.match(l) for l in c.get('licenses', [])) for c in cr)


# A part's sheet: row 0 front walk, row 1 right walk (9 frames each), row 2 the right-facing
# actions: slash (6 frames, the axe and pickaxe swing) then thrust (8 frames, watering, digging,
# casting), row 3 the back walk (walking up), rows 4-6 the run (8 frames) down, right and up.
# Rows 7-9 are the special moves, facing the viewer: 7 spellcast (7) then hurt, the fall (6);
# 8 thrust (8) then slash (6); 9 jump (5) then emote, arms up (3).
# lib/lpc/look.ts reads the same layout.
ACT_COLS = {'slash': 6, 'thrust': 8}
SHEET_W = 64 * sum(ACT_COLS.values())  # 14 frames, wider than the 9 walk frames
SHEET_H = 64 * 10
# (sheet row, LPC animation, frames); LPC row 2 faces the viewer, hurt has only one row.
MOVES = [(7, 'spellcast', 7), (7, 'hurt', 6), (8, 'thrust', 8), (8, 'slash', 6), (9, 'jump', 5), (9, 'emote', 3)]
missing_actions: dict[str, set] = {}


_lift: dict[str, list[int]] = {}


def body_lift(lpc: Lpc, anim: str, n: int) -> list[int]:
    """How far the feet move (px, down +) in each front frame of a move, against standing.
    Lets a stand-in frame ride along with the jump (the crouch is not followed)."""
    if anim not in _lift:
        def foot(a):
            ys = np.nonzero(a[..., 3])[0]
            return int(ys.max()) if len(ys) else 0
        walk = np.array(Image.open(lpc.layer_file('body/bodies/teen/', 'walk', 'light')).convert('RGBA'))
        mv = np.array(Image.open(lpc.layer_file('body/bodies/teen/', anim, 'light')).convert('RGBA'))
        t0 = foot(walk[128:192, :64])
        _lift[anim] = [foot(mv[128:192, 64 * k:64 * (k + 1)]) - t0 for k in range(n)]
    return _lift[anim]


def part_sheet(lpc: Lpc, path: str, variant: str | None, iid: str) -> np.ndarray | None:
    walk = lpc.layer_file(path, 'walk', variant)
    if not walk:
        return None
    out = np.zeros((SHEET_H, SHEET_W, 4), np.uint8)
    a = np.array(Image.open(walk).convert('RGBA'))
    for i, r in [(0, 2), (1, 3), (3, 0)]:  # sheet row <- LPC walk row (0 up, 2 down, 3 right)
        part = a[r * 64:(r + 1) * 64, :64 * 9]
        out[i * 64:i * 64 + part.shape[0], :part.shape[1]] = part
    x = 0
    for anim, n in ACT_COLS.items():
        f = lpc.layer_file(path, anim, variant)
        if f:
            b = np.array(Image.open(f).convert('RGBA'))
            part = b[3 * 64:4 * 64, :64 * n]  # row 3 = facing right
            out[128:128 + part.shape[0], x:x + part.shape[1]] = part
        else:
            missing_actions.setdefault(anim, set()).add(iid)
        x += 64 * n
    run = lpc.layer_file(path, 'run', variant)
    if run:
        b = np.array(Image.open(run).convert('RGBA'))
        for i, r in [(4, 2), (5, 3), (6, 0)]:
            part = b[r * 64:(r + 1) * 64, :64 * 8]
            out[i * 64:i * 64 + part.shape[0], :part.shape[1]] = part
    else:
        # No run drawn (some skirts, capes, kimonos): its walk frames stand in, stride for stride.
        missing_actions.setdefault('run', set()).add(iid)
        for i, w in [(4, 0), (5, 1), (6, 3)]:
            out[i * 64:(i + 1) * 64, :64 * 8] = out[w * 64:(w + 1) * 64, 64:64 * 9]
    x = {7: 0, 8: 0, 9: 0}
    for row, anim, n in MOVES:
        f = lpc.layer_file(path, anim, variant)
        if f:
            b = np.array(Image.open(f).convert('RGBA'))
            r = 0 if anim == 'hurt' else 2
            part = b[r * 64:(r + 1) * 64, :64 * n]
            out[row * 64:row * 64 + part.shape[0], x[row]:x[row] + part.shape[1]] = part
        elif anim != 'hurt':
            # Not drawn for this move: the standing front frame stands in, so a hat or shirt
            # stays on (these moves keep the body roughly in place, except the jump's lift).
            missing_actions.setdefault(anim, set()).add(iid)
            for k, dy in enumerate(body_lift(lpc, anim, n)):
                f0 = np.roll(out[0:64, 0:64], dy, axis=0)
                out[row * 64:(row + 1) * 64, x[row] + 64 * k:x[row] + 64 * (k + 1)] = f0
        else:
            missing_actions.setdefault(anim, set()).add(iid)
        x[row] += 64 * n
    return out


def rows_of(a: np.ndarray) -> np.ndarray:
    return a


def hexes(ramp):
    return [h.lower() if h.startswith('#') else '#' + h.lower() for h in ramp]


def write_credits_summary(credits: dict, names: dict):
    """lib/lpc/credits.json, what the Art Credits screen shows: every artist with the licences
    their parts are under and what they made, for the outfits and the LPC-built NPCs."""
    entries = [(names.get(iid, iid), c) for iid, cs in credits.items() for c in cs]
    npcs = ROOT / 'lib/lpc/credits-npcs.json'
    if npcs.exists():
        for npc, cs in json.loads(npcs.read_text()).items():
            entries += [(f"{npc.title()} ({c['part']})", c) for c in cs]
    tools = ROOT / 'lib/lpc/credits-tools.json'
    if tools.exists():
        for tool, cs in json.loads(tools.read_text()).items():
            entries += [(f'Tool: {tool.title()}', c) for c in cs]
    by: dict[str, dict] = {}
    urls: set[str] = set()
    for what, c in entries:
        for a in c['authors']:
            e = by.setdefault(a, {'name': a, 'licenses': set(), 'works': set()})
            e['licenses'] |= set(c['licenses'])
            e['works'].add(what)
        urls |= set(c.get('urls', []))
    out = {
        'note': 'Character art from the Liberated Pixel Cup (LPC) and the Universal LPC Spritesheet '
                'Character Generator. Each piece is used under one of the licences listed with it.',
        'generator': 'https://github.com/liberatedpixelcup/Universal-LPC-Spritesheet-Character-Generator',
        'artists': [{'name': e['name'], 'licenses': sorted(e['licenses']), 'works': sorted(e['works'])}
                    for e in sorted(by.values(), key=lambda e: e['name'].lower())],
        'links': sorted(urls),
    }
    (ROOT / 'lib/lpc/credits.json').write_text(json.dumps(out, indent=1, ensure_ascii=False) + '\n')


# ── Pieces made from LPC art (for the old avatar pictures' looks, lib/lpc/sets.ts) ──────────────
LANYARD_ROPES = {  # dark, mid, light
    'orange': ['#7a2e10', '#d85a1c', '#f28a2c'], 'red': ['#6a1018', '#c0283a', '#e85a64'],
    'blue': ['#142a6a', '#2e5ad0', '#6a9af0'], 'green': ['#14501e', '#2e9a3a', '#6ad06a'],
}


def make_lanyard(neck: np.ndarray, rope: list[str]) -> np.ndarray:
    """A school lanyard with an ID card, from the simple necklace's art (front + right rows): the
    chain recoloured as a strap, and a small card hung from its lowest point in every frame, so it
    bobs with the walk."""
    a = neck.copy()
    m = a[..., 3] > 0
    lum = a[..., :3].astype(int).sum(-1)
    lo, hi = np.percentile(lum[m], 33), np.percentile(lum[m], 66)
    for sel, col in [(lum <= lo, rope[0]), ((lum > lo) & (lum <= hi), rope[1]), (lum > hi, rope[2])]:
        a[sel & m, :3] = Lpc.rgb(col)
    edge, card, stripe = Lpc.rgb('#4a4a5a'), Lpc.rgb('#f4f4ee'), Lpc.rgb('#6a9ad8')
    for r in range(a.shape[0] // 64):
        for c in range(a.shape[1] // 64):
            f = a[r * 64:(r + 1) * 64, c * 64:(c + 1) * 64]
            ys, xs = np.nonzero(f[..., 3])
            if not len(ys):
                continue
            y0 = ys.max()
            if r in (3, 6):  # back: just the strap round the neck
                continue
            if r in (0, 4, 7, 8, 9):  # front: a 5x5 card centred under the strap
                x0 = int(round(xs[ys == y0].mean())) - 2
                f[y0:y0 + 5, x0:x0 + 5, :3] = edge
                f[y0:y0 + 5, x0:x0 + 5, 3] = 255
                f[y0 + 1:y0 + 4, x0 + 1:x0 + 4, :3] = card
                f[y0 + 2, x0 + 1:x0 + 4, :3] = stripe
            else:       # side (walk and actions): a thin card at the front of the chest
                x = int(xs[ys == y0].max())
                f[y0:y0 + 4, x - 1:x + 1, :3] = edge
                f[y0:y0 + 4, x - 1:x + 1, 3] = 255
                f[y0 + 1:y0 + 3, x - 1, :3] = card
    return a


def icon_of(rows: np.ndarray) -> Image.Image:
    frame = Image.fromarray(rows[:64, :64])
    crop = frame.crop(frame.getbbox())
    k = min(ICON / crop.width, ICON / crop.height)
    k = max(1, int(k)) if k >= 1 else k
    crop = crop.resize((max(1, int(crop.width * k)), max(1, int(crop.height * k))), Image.NEAREST)
    cell = Image.new('RGBA', (ICON, ICON))
    cell.alpha_composite(crop, ((ICON - crop.width) // 2, (ICON - crop.height) // 2))
    return cell


def add_derived(items: list, credits: dict, icons: list, parts_dir: Path):
    by = {it['id']: it for it in items}
    # Open Vest: the sleeveless cardigan worn OVER a shirt (its own "vest" slot, one layer up).
    src = by.get('clothes_sleeveless_2_cardigan')
    if src:
        items.append({**src, 'id': 'vest_open', 'name': 'Open Vest', 'type': 'vest', 'price': 500,
                      'layers': [{**L, 'z': L['z'] + 1} for L in src['layers']]})
        credits['vest_open'] = credits['clothes_sleeveless_2_cardigan']
    # Lanyard: the simple necklace as a school ID strap, one file per strap colour.
    neck = by.get('necklace_simple_necklace')
    if neck:
        base = ROOT / 'public' / neck['layers'][0]['variants']['gold'].lstrip('/')
        arr = np.array(Image.open(base).convert('RGBA'))
        files = {}
        for i, (name, rope) in enumerate(LANYARD_ROPES.items()):
            fn = f'lanyard{"_" + str(i) if i else ""}.webp'
            out = make_lanyard(arr, rope)
            Image.fromarray(out).save(parts_dir / fn, lossless=True, method=6)
            files[name] = f'/lpc/parts/{fn}'
            if i == 0:
                icons.append(icon_of(out))
        items.append({'id': 'lanyard', 'name': 'School Lanyard', 'group': 'extra', 'type': 'lanyard',
                      'price': 0, 'layers': [{'z': neck['layers'][0]['z'], 'src': None, 'variants': files}],
                      'slots': [], 'variants': list(files), 'icon': len(icons) - 1})
        credits['lanyard'] = credits['necklace_simple_necklace']


def main(repo: str):
    import build_tools
    build_tools.main(repo)
    lpc = Lpc(repo)
    parts_dir = ROOT / 'public/lpc/parts'
    parts_dir.mkdir(parents=True, exist_ok=True)
    for f in parts_dir.glob('*.webp'):
        f.unlink()
    items, credits, icons = [], {}, []
    used_ramps: dict[str, dict[str, list[str]]] = {}
    seen = set()

    defs = sorted((lpc.repo / 'sheet_definitions').rglob('*.json'))
    bases = ['body/body.json', 'head/heads/human/heads_human_female_small.json',
             'head/heads/human/heads_human_male_small.json']
    for f in defs:
        rel = str(f.relative_to(lpc.repo / 'sheet_definitions'))
        if f.name.startswith('meta_'):
            continue
        base = rel in bases
        group = 'base' if base else group_of(rel)
        if not group:
            continue
        d = json.loads(f.read_text())
        name = d.get('name', f.stem)
        if not base and (SKIP.search(rel) or SKIP.search(name)):
            continue
        if 'walk' not in d.get('animations', []) or (not base and not drm_ok(d)):
            continue
        layers = [(k, d[k]) for k in sorted(x for x in d if x.startswith('layer_')) if d[k].get(BODY)]
        layers = [(k, L) for k, L in layers if not L.get('custom_animation')]
        if not layers:
            continue
        tname = d.get('type_name', group)
        if tname in HAT_TYPES or rel.startswith('headwear/hoods'):
            group = 'hat'
        iid = slug(f'{tname}_{name}')
        if base:
            iid = {'body/body.json': 'body', 'head/heads/human/heads_human_female_small.json': 'head_a',
                   'head/heads/human/heads_human_male_small.json': 'head_b'}[rel]
        if iid in seen:
            continue

        rec = d.get('recolors')
        slot_specs = ({'color_1': rec} if rec and 'material' in rec else rec) or {}
        # The art of each layer (variant files for items that aren't recoloured).
        variants = d.get('variants') or []
        imgs = []  # (z, [(variant or None, array)])
        for _, L in layers:
            path = L[BODY]
            arrs = []
            if slot_specs:
                a = part_sheet(lpc, path, None, iid)
                if a is not None:
                    arrs.append((None, a))
            else:
                pick = [v for v in VARIANT_PICK if v in variants][:8] or variants[:6]
                for v in (pick or [None]):
                    a = part_sheet(lpc, path, v, iid)
                    if a is not None:
                        arrs.append((v, a))
            if arrs:
                imgs.append((L.get('zPos', 0), arrs))
        if not imgs:
            continue
        seen.add(iid)

        # Recolour slots: the ramp the art is drawn in, and the colours we offer for it.
        slots = []
        all_cols = set()
        for _, arrs in imgs:
            for _, a in arrs:
                all_cols |= {tuple(int(v) for v in c) for c in np.unique(a[a[..., 3] > 0][:, :3], axis=0)}
        for sname, spec in slot_specs.items():
            mat = spec['material']
            src = hexes(lpc.detect_source(mat, all_cols))
            pals = lpc.palettes(mat)
            offer = [c for c in OFFER.get(mat, []) if c in pals and len(pals[c]) == len(src)]
            if not offer:
                continue
            used_ramps.setdefault(mat, {}).update({c: hexes(pals[c]) for c in offer})
            slots.append({'slot': sname, 'material': mat, 'source': src, 'colours': offer})

        k = len(items)
        for s_ in slots:
            show = [c for c in SHOWCASE.get(s_['material'], []) if c in s_['colours']]
            s_['start'] = show[k % len(show)] if show else s_['colours'][0]
        # Write the parts.
        layer_out = []
        n = 0
        for z, arrs in imgs:
            files = {}
            for v, a in arrs:
                fn = f'{iid}{"_" + str(n) if n else ""}.webp'
                n += 1
                Image.fromarray(rows_of(a)).save(parts_dir / fn, lossless=True, method=6)
                files[v or ''] = f'/lpc/parts/{fn}'
            layer_out.append({'z': z, 'src': files[''] if '' in files else None,
                              'variants': {k: v for k, v in files.items() if k} or None})
        vnames = [v for v, _ in imgs[0][1] if v] if not slots else []

        # Icon: front standing pose, first colour, trimmed, centred in 40x40.
        frame = Image.new('RGBA', (64, 64))
        for z, arrs in sorted(imgs, key=lambda t: t[0]):
            a = rows_of(arrs[0][1])[:64, :64]
            pairs = []
            for s in slots:
                pairs += [(Lpc.rgb(x), Lpc.rgb(y)) for x, y in zip(s['source'], used_ramps[s['material']][s['start']])]
            frame.alpha_composite(Image.fromarray(Lpc.apply_recolor(a, pairs)))
        bb = frame.getbbox()
        if not bb:
            continue
        crop = frame.crop(bb)
        k = min(ICON / crop.width, ICON / crop.height)
        k = max(1, int(k)) if k >= 1 else k
        crop = crop.resize((max(1, int(crop.width * k)), max(1, int(crop.height * k))), Image.NEAREST)
        cell = Image.new('RGBA', (ICON, ICON))
        cell.alpha_composite(crop, ((ICON - crop.width) // 2, (ICON - crop.height) // 2))
        icon_i = len(icons)
        icons.append(cell)

        price = 0 if (base or iid in FREE) else PRICE.get(group, 500)
        if not base and price and FANCY.search(name):
            price *= 2
        elif not base and price and CHEAP.search(name):
            price = price // 2
        items.append({
            'id': iid, 'name': kid_name(name), 'group': group, 'type': tname, 'price': price,
            'layers': layer_out, 'slots': slots, 'variants': vnames or None, 'icon': icon_i,
            # No run drawn: walk frames fill the run rows, so on the map it walks faster sideways
            # instead (a necklace looks fine either way).
            **({'noRun': True} if iid in missing_actions.get('run', set()) and tname != 'necklace' else {}),
        })
        credits[iid] = [{'file': c.get('file', ''), 'authors': c.get('authors', []),
                         'licenses': c.get('licenses', []), 'urls': c.get('urls', [])}
                        for c in d.get('credits', [])
                        if any(L[BODY].startswith(c.get('file', '').rstrip('/')) or
                               c.get('file', '').startswith(L[BODY].rstrip('/').rsplit('/', 1)[0])
                               for _, L in layers) or len(d.get('credits', [])) == 1]

    add_derived(items, credits, icons, parts_dir)

    cols = 16
    sheet = Image.new('RGBA', (cols * ICON, ((len(icons) + cols - 1) // cols) * ICON))
    for i, c in enumerate(icons):
        sheet.alpha_composite(c, ((i % cols) * ICON, (i // cols) * ICON))
    sheet.save(ROOT / 'public/lpc/icons.webp', lossless=True, method=6)

    catalog = {'frame': 64, 'cols': 9, 'rows': ['front', 'right'], 'iconSize': ICON, 'iconCols': cols,
               'palettes': used_ramps, 'items': items}
    (ROOT / 'lib/lpc/wardrobe.json').write_text(json.dumps(catalog, separators=(',', ':')) + '\n')
    (ROOT / 'tools/lpc/credits-wardrobe.json').write_text(json.dumps(credits, indent=1, ensure_ascii=False) + '\n')
    write_credits_summary(credits, {i['id']: i['name'] for i in items})
    by = {}
    for it in items:
        by[it['group']] = by.get(it['group'], 0) + 1
    size = sum(p.stat().st_size for p in parts_dir.glob('*.webp'))
    print(f'{len(items)} items {by}; parts {size // 1024} KB; icons {sheet.size}')
    for anim, ids in missing_actions.items():
        print(f'no {anim} art:', ' '.join(sorted(ids)))


if __name__ == '__main__':
    main(sys.argv[1])
