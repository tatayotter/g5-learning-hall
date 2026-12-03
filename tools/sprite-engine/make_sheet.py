"""Turn walk-cycle frames into a game sprite sheet, the same layout as public/npcs/walk/*_right.webp:
one row of walk frames facing RIGHT, then the idle pose.

Input (one of):
  --frames DIR     PNG frames in name order (what the local ComfyUI walk workflow saves)
  --video FILE     an .mp4/.webm walk clip (needs: pip install imageio imageio-ffmpeg)
  --grid FILE      an Autosprite-style grid sheet (default 5x5 cells of 256 px)

What it fixes on its own (the same fixes we used to do by hand for each Autosprite sheet):
  - background: keeps real transparency, else clears a plain background reachable from the edges
  - loop: finds the stride length (frames k and k+P look the same) and keeps whole strides only,
    so the walk never hitches when it wraps
  - odd frames: a frame drawn bigger or smaller than the rest is swapped for its twin in the
    other stride (or its neighbour)
  - drift: a character that slides across the clip is pulled back to walk on the spot
  - feet: every frame's feet sit on the same ground line
  - size: the body is scaled to --body px tall (112 = the town NPCs)

Example:
  python make_sheet.py --frames out/walk_frames --idle front.png --name baker --repo ..\\..
  -> <repo>/public/npcs/walk/baker_right.webp, a preview GIF, and a townNpcs.ts line to paste.
"""
import argparse
import glob
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage


# ---------- loading ----------

def load_frames(args):
    if args.frames:
        files = sorted(glob.glob(os.path.join(args.frames, '*.png')) + glob.glob(os.path.join(args.frames, '*.webp')))
        if not files:
            sys.exit(f'No .png/.webp frames in {args.frames}')
        return [Image.open(f).convert('RGBA') for f in files]
    if args.video:
        try:
            import imageio.v3 as iio
        except ImportError:
            sys.exit('Reading a video needs: pip install imageio imageio-ffmpeg')
        return [Image.fromarray(f).convert('RGBA') for f in iio.imiter(args.video)]
    sheet = Image.open(args.grid).convert('RGBA')
    cols, rows = args.grid_cols, args.grid_rows
    cw, ch = sheet.width // cols, sheet.height // rows
    cells = [sheet.crop((c * cw, r * ch, (c + 1) * cw, (r + 1) * ch)) for r in range(rows) for c in range(cols)]
    return cells[: args.grid_count or len(cells)]


# ---------- background ----------

def has_alpha(im):
    a = np.asarray(im.getchannel('A'))
    return (a < 250).mean() > 0.05


def clear_background(im, tol=38):
    """Clear the plain background that touches the image edge, so white shirts or green capes
    inside the outline stay. The background colour is the median of the border pixels."""
    rgba = np.asarray(im.convert('RGBA')).copy()
    rgb = rgba[..., :3].astype(np.int16)
    border = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
    bg = np.median(border, axis=0)
    d = np.abs(rgb - bg).max(axis=2)
    lab, _ = ndimage.label(d <= tol)
    edge = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    seen = np.isin(lab, edge[edge > 0])
    a = rgba[..., 3].astype(np.int16)
    a[seen] = 0
    # Soften the 1px rim that still carries background colour.
    rim = ndimage.binary_dilation(seen) & ~seen
    soft = rim & (d < tol * 2.5)
    a[soft] = np.minimum(a[soft], (d[soft] / (tol * 2.5) * 255).astype(np.int16))
    rgba[..., 3] = a.clip(0, 255).astype(np.uint8)
    return Image.fromarray(rgba)


def clean_alpha(im):
    a = im.getchannel('A').point(lambda v: 0 if v < 40 else (255 if v > 200 else v))
    im = im.copy()
    im.putalpha(a)
    return im


def keep_main_body(im, min_share=0.02):
    """Drop specks and floating bits that are much smaller than the character."""
    solid = np.asarray(im.getchannel('A')) > 128
    lab, n = ndimage.label(solid, structure=np.ones((3, 3)))
    if n <= 1:
        return im
    sizes = ndimage.sum(solid, lab, range(1, n + 1))
    small = np.concatenate([[False], sizes < sizes.max() * min_share])
    rgba = np.asarray(im).copy()
    # Clear the small blobs and the faint pixels around them.
    drop = ndimage.binary_dilation(small[lab], iterations=2) & ~ndimage.binary_dilation(~small[lab] & solid, iterations=1)
    rgba[..., 3][drop] = 0
    return Image.fromarray(rgba)


def bbox(im):
    return im.getchannel('A').point(lambda v: 255 if v > 128 else 0).getbbox()


# ---------- loop + glitches ----------

def signature(im, box, size=48):
    """A small greyscale+alpha thumbnail of the character, aligned on its feet, to compare poses."""
    x0, y0, x1, y1 = box
    pad = Image.new('RGBA', im.size, (0, 0, 0, 0))
    pad.alpha_composite(im)
    # Same window for every frame: centred on the body, anchored at the feet.
    cx = (x0 + x1) / 2
    H = max(1, y1 - y0)
    win = (int(cx - H * 0.6), int(y1 - H * 1.05), int(cx + H * 0.6), int(y1 + H * 0.05))
    t = pad.crop(win).resize((size, size), Image.BILINEAR)
    arr = np.asarray(t).astype(np.float32) / 255
    grey = arr[..., :3].mean(axis=2) * arr[..., 3]
    return np.concatenate([grey.ravel(), arr[..., 3].ravel()])


def find_stride(sigs, min_p=6):
    """Stride length P: the shift where frame i best matches frame i+P across the clip."""
    n = len(sigs)
    best = None
    for p in range(min_p, n // 2 + 1):
        d = np.mean([np.abs(sigs[i] - sigs[i + p]).mean() for i in range(n - p)])
        # A slight preference for the shorter period: 2P also "matches" when P does.
        score = d * (1 + 0.01 * p)
        if best is None or score < best[0]:
            best = (score, p, d)
    return best[1], best[2]


def pick_loop(sigs, p, strides):
    """How many frames to keep and where to start. A stride is often not a whole number of
    frames (10.5, say), so the span is searched near strides * P for the best wrap-around, then
    the start whose last frame flows best back into the first."""
    n = len(sigs)
    if p * strides >= n:
        strides = 1
    best = None
    for span in range(p * strides - strides, p * strides + strides + 1):
        if span < 4 or span >= n:
            continue
        d = np.mean([np.abs(sigs[i] - sigs[i + span]).mean() for i in range(n - span)])
        if best is None or d < best[0]:
            best = (d, span)
    span = best[1] if best else min(p, n)
    starts = [(np.abs(sigs[s] - sigs[s + span]).mean(), s) for s in range(0, n - span)] or [(0, 0)]
    return min(starts)[1], span, strides


# ---------- main ----------

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument('--frames')
    src.add_argument('--video')
    src.add_argument('--grid')
    ap.add_argument('--grid-cols', type=int, default=5)
    ap.add_argument('--grid-rows', type=int, default=5)
    ap.add_argument('--grid-count', type=int, default=0, help='use only the first N cells')
    ap.add_argument('--idle', help='the standing (front) pose image; its plain background is cleared')
    ap.add_argument('--idle-flip', action='store_true', help='mirror the idle art (if it faces left)')
    ap.add_argument('--flip', action='store_true', help='mirror the walk (if the clip walks LEFT)')
    ap.add_argument('--name', required=True, help='sheet name, e.g. baker -> baker_right.webp')
    ap.add_argument('--repo', help='repo root: writes public/npcs/walk/<name>_right.webp')
    ap.add_argument('--out', default='out', help='where previews and meta go (and the sheet, without --repo)')
    ap.add_argument('--body', type=float, default=112, help='body height in px (town NPCs: 112)')
    ap.add_argument('--strides', type=int, default=0, help='whole strides to keep (default: about 18 frames worth)')
    ap.add_argument('--stride', type=int, default=0, help='force the stride length instead of finding it')
    ap.add_argument('--every', type=int, default=1, help='keep every Nth frame (video clips: 2 halves the count)')
    ap.add_argument('--no-drift-fix', action='store_true')
    ap.add_argument('--quality', type=int, default=90)
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    raw = load_frames(args)
    if args.every > 1:
        raw = raw[:: args.every]
    print(f'{len(raw)} frames in')

    frames = []
    for im in raw:
        im = clean_alpha(im) if has_alpha(im) else clean_alpha(clear_background(im))
        im = keep_main_body(im)
        if args.flip:
            im = im.transpose(Image.FLIP_LEFT_RIGHT)
        frames.append(im)
    boxes = [bbox(f) for f in frames]
    keep = [i for i, b in enumerate(boxes) if b]
    frames = [frames[i] for i in keep]
    boxes = [boxes[i] for i in keep]
    if len(frames) < 8:
        sys.exit('Fewer than 8 usable frames: is the background plain, and is the character in frame?')

    sigs = [signature(f, b) for f, b in zip(frames, boxes)]
    if args.stride:
        p, pd = args.stride, float('nan')
    else:
        p, pd = find_stride(sigs)
    s, span, strides = pick_loop(sigs, p, args.strides or max(1, round(18 / p)))
    print(f'stride = {p} frames (match {pd:.3f}); keeping frames {s}..{s + span - 1} ({strides} stride(s))')
    idx = list(range(s, s + span))

    # Odd-size frames: body height off by >6% from the median -> swap for the twin one stride away.
    heights = np.array([boxes[i][3] - boxes[i][1] for i in range(len(frames))], float)
    med_h = float(np.median(heights[idx]))
    fixes = []
    for k, i in enumerate(idx):
        if abs(heights[i] - med_h) / med_h > 0.06:
            twins = [j for j in (i - p, i + p, i - 2 * p, i + 2 * p) if 0 <= j < len(frames) and abs(heights[j] - med_h) / med_h <= 0.06]
            if not twins:
                twins = [j for j in (i - 1, i + 1) if 0 <= j < len(frames) and abs(heights[j] - med_h) / med_h <= 0.06]
            if twins:
                fixes.append((i, twins[0]))
                idx[k] = twins[0]
    for a, b in fixes:
        print(f'  frame {a} was drawn {heights[a] / med_h:.0%} size; using frame {b} instead')

    # Drift: centre on the upper body (head + chest move least), remove the straight-line slide.
    centres = []
    for i in idx:
        x0, y0, x1, y1 = boxes[i]
        top = frames[i].crop((x0, y0, x1, y0 + max(1, (y1 - y0) * 2 // 5)))
        a = np.asarray(top.getchannel('A')).astype(float)
        cols = a.sum(axis=0)
        centres.append(x0 + (cols * np.arange(len(cols))).sum() / max(cols.sum(), 1))
    centres = np.array(centres)
    # Each frame's body centre goes where the straight-line trend puts it: the slide across the
    # clip is removed, the small natural sway stays.
    t = np.arange(len(idx))
    slope, icpt = np.polyfit(t, centres, 1)
    trend = slope * t + icpt
    if args.no_drift_fix:
        trend = centres
    elif abs(slope) * len(idx) > 2:
        print(f'  the clip slid {abs(slope) * len(idx):.0f}px sideways; pulled back to walk on the spot')

    scale = args.body / med_h
    crops = []
    for k, i in enumerate(idx):
        x0, y0, x1, y1 = boxes[i]
        part = frames[i].crop((x0, y0, x1, y1))
        part = part.resize((max(1, round(part.width * scale)), max(1, round(part.height * scale))), Image.LANCZOS)
        anchor = (trend[k] - x0) * scale  # where the body centre sits inside the scaled crop
        crops.append((part, anchor))

    left = max(a for _, a in crops)
    right = max(pt.width - a for pt, a in crops)
    fw = int(np.ceil(left + right)) + 4
    fh = max(pt.height for pt, _ in crops) + 2

    idle = None
    if args.idle:
        im = Image.open(args.idle).convert('RGBA')
        im = clean_alpha(im) if has_alpha(im) else clean_alpha(clear_background(im))
        im = keep_main_body(im)
        im = im.crop(bbox(im))
        si = args.body / im.height
        idle = im.resize((round(im.width * si), round(im.height * si)), Image.LANCZOS)
        if args.idle_flip:
            idle = idle.transpose(Image.FLIP_LEFT_RIGHT)
        fw = max(fw, idle.width + 4)
        fh = max(fh, idle.height + 2)

    n = len(crops) + (1 if idle else 0)
    strip = Image.new('RGBA', (fw * n, fh), (0, 0, 0, 0))
    cx = 2 + left + (fw - 4 - left - right) / 2
    for k, (pt, a) in enumerate(crops):
        strip.alpha_composite(pt, (k * fw + int(round(cx - a)), fh - 1 - pt.height))
    if idle:
        strip.alpha_composite(idle, (len(crops) * fw + (fw - idle.width) // 2, fh - 1 - idle.height))

    if args.repo:
        dest_dir = os.path.join(args.repo, 'public', 'npcs', 'walk')
        os.makedirs(dest_dir, exist_ok=True)
    else:
        dest_dir = args.out
    dest = os.path.join(dest_dir, f'{args.name}_right.webp')
    strip.save(dest, quality=args.quality, method=6)

    # Preview: the walk looping at 3x on a grass-coloured tile, then the idle pose.
    k3 = 3
    gif = []
    for k in range(len(crops)):
        f = Image.new('RGBA', (fw, fh), (128, 132, 73, 255))
        f.alpha_composite(strip.crop((k * fw, 0, (k + 1) * fw, fh)))
        gif.append(f.resize((fw * k3, fh * k3), Image.NEAREST).convert('P', palette=Image.ADAPTIVE))
    gif[0].save(os.path.join(args.out, f'{args.name}_walk_preview.gif'), save_all=True, append_images=gif[1:], duration=60, loop=0, disposal=2)
    sheet_prev = Image.new('RGBA', strip.size, (128, 132, 73, 255))
    sheet_prev.alpha_composite(strip)
    sheet_prev.convert('RGB').save(os.path.join(args.out, f'{args.name}_sheet_preview.png'))

    meta = {'sheet': f'/npcs/walk/{args.name}_right.webp', 'frameW': fw, 'frameH': fh,
            'walkFrames': len(crops), 'idleFrame': len(crops) if idle else None, 'stride': p, 'fixed': fixes}
    json.dump(meta, open(os.path.join(args.out, f'{args.name}_meta.json'), 'w'), indent=1)
    kb = os.path.getsize(dest) / 1024
    print(f'wrote {dest} ({strip.width}x{strip.height}, {kb:.0f} KB): {len(crops)} walk frames'
          + (' + idle' if idle else '') + f', frame {fw}x{fh}')
    print('townNpcs.ts:')
    print(f"  sheet: '{meta['sheet']}', frameW: {fw}, frameH: {fh}, walkFrames: {len(crops)},")


if __name__ == '__main__':
    main()
