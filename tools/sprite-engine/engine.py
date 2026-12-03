"""Local sprite engine: front portrait -> side view -> walk clip -> game sprite sheet.
Talks to ComfyUI running on this PC (start it with start_comfyui.bat), then runs make_sheet.py.

  python engine.py turn  --image art\\baker_front.png --name baker            (4 side views to pick from)
  python engine.py walk  --image out\\baker\\side_2.png --name baker --idle art\\baker_front.png
  python engine.py all   --image art\\baker_front.png --name baker            (turn, pick #1, walk, sheet)
  python engine.py sheet --name baker --idle art\\baker_front.png            (re-pack the last walk clip)
  python engine.py export                                                   (workflows\\*.json for the ComfyUI window)

Add --repo ..\\.. to write public/npcs/walk/<name>_right.webp straight into the game.

Models (setup_windows.ps1 downloads them), picked so the RTX 3060 never fills up:
  side view : FLUX.1 Kontext dev, GGUF Q4_K_M (6.9 GB) + T5 GGUF Q5_K_M
  walk clip : Wan 2.2 TI2V 5B, GGUF Q5_K_M (3.8 GB) + UMT5 GGUF Q5_K_M, tiled decode
ComfyUI starts with --reserve-vram 4, so about 4 GB of the 12 GB always stays free.
"""
import argparse
import json
import os
import random
import subprocess
import sys
import time
import urllib.parse
import urllib.request
import uuid

HERE = os.path.dirname(os.path.abspath(__file__))
COMFY = os.environ.get('COMFY_URL', 'http://127.0.0.1:8188')

M = {
    'kontext': 'flux1-kontext-dev-Q4_K_M.gguf',
    'clip_l': 'clip_l.safetensors',
    't5': 't5-v1_1-xxl-encoder-Q5_K_M.gguf',
    'flux_vae': 'ae.safetensors',
    'wan': 'Wan2.2-TI2V-5B-Q5_K_M.gguf',
    'umt5': 'umt5-xxl-encoder-Q5_K_M.gguf',
    'wan_vae': 'wan2.2_vae.safetensors',
}

TURN_PROMPT = ('Turn this character to a side view facing right, standing upright, full body from head to feet, '
               'same character, same face, same outfit, same colours, same art style. '
               'Plain flat white background, no shadow, nothing else in the picture.')
WALK_PROMPT = ('The character walks to the right with a steady, bouncy walk cycle, side view, arms swinging, '
               'full body always in view, same character and outfit. The camera is fixed and does not move. '
               'Plain flat white background, no shadow, no floor, nothing else.')
WALK_NEG = ('camera movement, zoom, pan, turning around, facing the camera, changing outfit, extra limbs, '
            'blurry, text, watermark, shadow, floor, scenery, background objects, cut off feet')


# ---------- workflows (ComfyUI API format) ----------

def turn_workflow(image_name, seed, prompt=TURN_PROMPT, steps=20):
    return {
        '1': {'class_type': 'UnetLoaderGGUF', 'inputs': {'unet_name': M['kontext']}},
        '2': {'class_type': 'DualCLIPLoaderGGUF', 'inputs': {'clip_name1': M['clip_l'], 'clip_name2': M['t5'], 'type': 'flux'}},
        '3': {'class_type': 'VAELoader', 'inputs': {'vae_name': M['flux_vae']}},
        '4': {'class_type': 'LoadImage', 'inputs': {'image': image_name}},
        '5': {'class_type': 'FluxKontextImageScale', 'inputs': {'image': ['4', 0]}},
        '6': {'class_type': 'VAEEncode', 'inputs': {'pixels': ['5', 0], 'vae': ['3', 0]}},
        '7': {'class_type': 'CLIPTextEncode', 'inputs': {'text': prompt, 'clip': ['2', 0]}},
        '8': {'class_type': 'ReferenceLatent', 'inputs': {'conditioning': ['7', 0], 'latent': ['6', 0]}},
        '9': {'class_type': 'FluxGuidance', 'inputs': {'conditioning': ['8', 0], 'guidance': 2.5}},
        '10': {'class_type': 'ConditioningZeroOut', 'inputs': {'conditioning': ['7', 0]}},
        '11': {'class_type': 'KSampler', 'inputs': {
            'model': ['1', 0], 'positive': ['9', 0], 'negative': ['10', 0], 'latent_image': ['6', 0],
            'seed': seed, 'steps': steps, 'cfg': 1.0, 'sampler_name': 'euler', 'scheduler': 'simple', 'denoise': 1.0}},
        '12': {'class_type': 'VAEDecode', 'inputs': {'samples': ['11', 0], 'vae': ['3', 0]}},
        '13': {'class_type': 'SaveImage', 'inputs': {'images': ['12', 0], 'filename_prefix': 'sprite-engine/side'}},
    }


def walk_workflow(image_name, seed, width=960, height=544, length=49, prompt=WALK_PROMPT, steps=20):
    return {
        '1': {'class_type': 'UnetLoaderGGUF', 'inputs': {'unet_name': M['wan']}},
        '2': {'class_type': 'CLIPLoaderGGUF', 'inputs': {'clip_name': M['umt5'], 'type': 'wan'}},
        '3': {'class_type': 'VAELoader', 'inputs': {'vae_name': M['wan_vae']}},
        '4': {'class_type': 'LoadImage', 'inputs': {'image': image_name}},
        '5': {'class_type': 'CLIPTextEncode', 'inputs': {'text': prompt, 'clip': ['2', 0]}},
        '6': {'class_type': 'CLIPTextEncode', 'inputs': {'text': WALK_NEG, 'clip': ['2', 0]}},
        '7': {'class_type': 'Wan22ImageToVideoLatent', 'inputs': {
            'vae': ['3', 0], 'width': width, 'height': height, 'length': length, 'batch_size': 1, 'start_image': ['4', 0]}},
        '8': {'class_type': 'ModelSamplingSD3', 'inputs': {'model': ['1', 0], 'shift': 8.0}},
        '9': {'class_type': 'KSampler', 'inputs': {
            'model': ['8', 0], 'positive': ['5', 0], 'negative': ['6', 0], 'latent_image': ['7', 0],
            'seed': seed, 'steps': steps, 'cfg': 5.0, 'sampler_name': 'uni_pc', 'scheduler': 'simple', 'denoise': 1.0}},
        # Tiled decode keeps the VRAM peak low (a full 49-frame decode is the biggest spike).
        '10': {'class_type': 'VAEDecodeTiled', 'inputs': {
            'samples': ['9', 0], 'vae': ['3', 0], 'tile_size': 384, 'overlap': 64, 'temporal_size': 32, 'temporal_overlap': 8}},
        '11': {'class_type': 'SaveImage', 'inputs': {'images': ['10', 0], 'filename_prefix': 'sprite-engine/walk'}},
        '12': {'class_type': 'SaveAnimatedWEBP', 'inputs': {
            'images': ['10', 0], 'filename_prefix': 'sprite-engine/walk_preview', 'fps': 24.0, 'lossless': False,
            'quality': 85, 'method': 'default'}},
    }


# ---------- ComfyUI API ----------

def http(method, path, data=None, headers=None):
    req = urllib.request.Request(COMFY + path, data=data, method=method, headers=headers or {})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def check_comfy():
    try:
        stats = json.loads(http('GET', '/system_stats'))
    except Exception:
        sys.exit(f'ComfyUI is not running at {COMFY}. Double-click start_comfyui.bat first, wait for '
                 '"To see the GUI go to", then run this again.')
    for d in stats.get('devices', []):
        free, total = d.get('vram_free', 0) / 2**30, d.get('vram_total', 0) / 2**30
        print(f"GPU: {d.get('name', '?')}  ({free:.1f} of {total:.1f} GB free)")


def upload(path):
    boundary = uuid.uuid4().hex
    name = f'se_{uuid.uuid4().hex[:8]}_{os.path.basename(path)}'
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="image"; filename="{name}"\r\n'
            'Content-Type: image/png\r\n\r\n').encode() + open(path, 'rb').read() + \
        f'\r\n--{boundary}\r\nContent-Disposition: form-data; name="overwrite"\r\n\r\ntrue\r\n--{boundary}--\r\n'.encode()
    res = json.loads(http('POST', '/upload/image', body, {'Content-Type': f'multipart/form-data; boundary={boundary}'}))
    return res['name']


def run(workflow, label):
    cid = uuid.uuid4().hex
    try:
        res = json.loads(http('POST', '/prompt', json.dumps({'prompt': workflow, 'client_id': cid}).encode(),
                              {'Content-Type': 'application/json'}))
    except urllib.error.HTTPError as e:
        sys.exit(f'ComfyUI refused the workflow:\n{e.read().decode()[:2000]}\n'
                 'A missing model file? Re-run setup_windows.ps1, or check the names in engine.py (M = ...).')
    pid = res['prompt_id']
    t0 = time.time()
    while True:
        time.sleep(2)
        hist = json.loads(http('GET', f'/history/{pid}'))
        if pid in hist:
            h = hist[pid]
            st = h.get('status', {})
            if st.get('status_str') == 'error':
                errs = [m[1] for m in st.get('messages', []) if m[0] == 'execution_error']
                why = '; '.join(f"{e.get('node_type')}: {e.get('exception_message', '').strip()}" for e in errs)
                sys.exit(f'\n{label} failed: {why or st}')
            print(f'{label}: done in {time.time() - t0:.0f}s')
            return h['outputs']
        print(f'\r{label}: working... {time.time() - t0:.0f}s', end='', flush=True)


def fetch(outputs, node, dest_dir, rename=None):
    os.makedirs(dest_dir, exist_ok=True)
    paths = []
    for i, im in enumerate(outputs.get(node, {}).get('images', [])):
        q = urllib.parse.urlencode({'filename': im['filename'], 'subfolder': im['subfolder'], 'type': im['type']})
        name = rename(i, im['filename']) if rename else im['filename']
        p = os.path.join(dest_dir, name)
        with open(p, 'wb') as f:
            f.write(http('GET', f'/view?{q}'))
        paths.append(p)
    return paths


# ---------- steps ----------

def prepare_for_walk(src, dst, width, height):
    """Put the side-view character on a plain white canvas the size of the clip: about 70% of
    the height, standing in the left third so a forward step stays in view."""
    from PIL import Image
    sys.path.insert(0, HERE)
    import make_sheet as ms
    im = Image.open(src).convert('RGBA')
    im = ms.clean_alpha(im) if ms.has_alpha(im) else ms.clean_alpha(ms.clear_background(im))
    im = ms.keep_main_body(im)
    im = im.crop(ms.bbox(im))
    s = height * 0.7 / im.height
    im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    canvas = Image.new('RGBA', (width, height), (255, 255, 255, 255))
    canvas.alpha_composite(im, (int(width * 0.33 - im.width / 2), int(height * 0.85 - im.height)))
    canvas.convert('RGB').save(dst)


def do_turn(a):
    out = os.path.join(a.out, a.name)
    name = upload(a.image)
    got = []
    for k in range(a.count):
        seed = a.seed + k if a.seed else random.randint(1, 2**31)
        o = run(turn_workflow(name, seed), f'side view {k + 1}/{a.count}')
        got += fetch(o, '13', out, lambda i, fn, k=k: f'side_{k + 1}.png')
    print('\nSide views:\n  ' + '\n  '.join(got))
    print('Open them, pick the best one (feet visible, facing RIGHT, same outfit), then:')
    print(f'  python engine.py walk --image {got[0]} --name {a.name}' + (f' --idle {a.idle}' if a.idle else ''))
    return got


def do_walk(a):
    out = os.path.join(a.out, a.name)
    os.makedirs(out, exist_ok=True)
    start = os.path.join(out, 'walk_start.png')
    prepare_for_walk(a.image, start, a.width, a.height)
    name = upload(start)
    seed = a.seed or random.randint(1, 2**31)
    o = run(walk_workflow(name, seed, a.width, a.height, a.length), 'walk clip')
    fdir = os.path.join(out, 'walk_frames')
    if os.path.isdir(fdir):
        for f in os.listdir(fdir):
            os.remove(os.path.join(fdir, f))
    fetch(o, '11', fdir, lambda i, fn: f'f{i:03d}.png')
    fetch(o, '12', out, lambda i, fn: 'walk_clip.webp')
    print(f'Clip saved: {os.path.join(out, "walk_clip.webp")} (seed {seed})')
    do_sheet(a)


def do_sheet(a):
    out = os.path.join(a.out, a.name)
    cmd = [sys.executable, os.path.join(HERE, 'make_sheet.py'), '--frames', os.path.join(out, 'walk_frames'),
           '--name', a.name, '--out', out, '--body', str(a.body), '--every', str(a.every)]
    if a.idle:
        cmd += ['--idle', a.idle]
    if a.repo:
        cmd += ['--repo', a.repo]
    subprocess.run(cmd, check=True)
    print(f'Check the walk: {os.path.join(out, a.name + "_walk_preview.gif")}')


def do_export(_a):
    d = os.path.join(HERE, 'workflows')
    os.makedirs(d, exist_ok=True)
    json.dump(turn_workflow('example_front.png', 1), open(os.path.join(d, 'turn_to_side.json'), 'w'), indent=1)
    json.dump(walk_workflow('example_side.png', 1), open(os.path.join(d, 'walk_clip.json'), 'w'), indent=1)
    print(f'Wrote {os.path.join(d, "turn_to_side.json")} and walk_clip.json (drag one into the ComfyUI window to tweak it by hand).')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('step', choices=['turn', 'walk', 'all', 'sheet', 'export'])
    ap.add_argument('--image', help='front portrait (turn/all) or side view (walk)')
    ap.add_argument('--name', help='sheet name, e.g. baker')
    ap.add_argument('--idle', help='idle (standing front) image added after the walk frames; all: defaults to --image')
    ap.add_argument('--repo', help='repo root, to write public/npcs/walk/<name>_right.webp')
    ap.add_argument('--out', default=os.path.join(HERE, 'out'))
    ap.add_argument('--count', type=int, default=4, help='side views to make (turn)')
    ap.add_argument('--seed', type=int, default=0)
    ap.add_argument('--width', type=int, default=960)
    ap.add_argument('--height', type=int, default=544)
    ap.add_argument('--length', type=int, default=49, help='clip frames (4n+1; 49 = 2 s at 24 fps)')
    ap.add_argument('--every', type=int, default=1, help='keep every Nth clip frame (2 = half as many)')
    ap.add_argument('--body', type=float, default=112)
    a = ap.parse_args()
    if a.step == 'export':
        return do_export(a)
    if not a.name:
        sys.exit('--name is needed')
    if a.step == 'sheet':
        return do_sheet(a)
    if not a.image:
        sys.exit('--image is needed')
    check_comfy()
    if a.step == 'turn':
        do_turn(a)
    elif a.step == 'walk':
        do_walk(a)
    else:
        a.idle = a.idle or a.image
        a.count = 1
        a.image = do_turn(a)[0]
        do_walk(a)


if __name__ == '__main__':
    main()
