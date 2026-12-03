# Local sprite engine

Makes the same walk sheets we used to get from Autosprite, on your own PC (RTX 3060 12 GB):
one row of walk frames facing **right**, then the idle pose, like `public/npcs/walk/*_right.webp`.

```
front portrait ──► side view (facing right) ──► 2 s walk clip ──► clean-up + pack ──► <name>_right.webp
   your art          FLUX.1 Kontext (GGUF)      Wan 2.2 5B (GGUF)    make_sheet.py
```

## VRAM: never fills the card

| Step | Model (quantised) | Weights | Rough peak |
|---|---|---|---|
| Side view | FLUX.1 Kontext dev Q4_K_M + T5 Q5_K_M | 6.9 GB + 3.4 GB (text encoder runs first, then unloads) | ~8 GB |
| Walk clip | Wan 2.2 TI2V 5B Q5_K_M + UMT5 Q5_K_M | 3.8 GB + 4.2 GB (same) | ~7 GB, tiled decode |
| Sheet | make_sheet.py (CPU only) | none | 0 |

ComfyUI is started with `--reserve-vram 4`, so it keeps about 4 GB free at all times and parks
model parts in system RAM instead (a little slower, never full). Raise it to `--reserve-vram 5` in
`start_comfyui.bat` to keep more free. 32 GB of system RAM is comfortable; 16 GB works but is slow.

## Setup (once)

1. Install the latest NVIDIA Game Ready or Studio driver.
2. In PowerShell, in this folder:
   `powershell -ExecutionPolicy Bypass -File .\setup_windows.ps1`
   It installs ComfyUI portable and the GGUF node into `D:\SpriteEngine`, downloads the models
   (about 20 GB, resumes if it breaks) and writes `start_comfyui.bat` and `sprite.bat` here.

## Make a sheet

1. Double-click `start_comfyui.bat`, leave it open.
2. Draw or generate the **front portrait** (same as the one you give Autosprite).
3. Make side views and pick one:
   `.\sprite.bat turn --image art\baker_front.png --name baker`
   Four side views land in `out\baker\side_1..4.png`. Pick the one that faces right with feet showing.
4. Make the walk and the sheet:
   `.\sprite.bat walk --image out\baker\side_2.png --name baker --idle art\baker_front.png --repo ..\..`
   Look at `out\baker\baker_walk_preview.gif`. Not happy? Run the same line again (new seed).
   The sheet goes to `public\npcs\walk\baker_right.webp`, and it prints the `townNpcs.ts` line.

One-shot (first side view, straight to a sheet): `.\sprite.bat all --image art\baker_front.png --name baker --repo ..\..`

Timing on a 3060 (rough): a side view about 1 to 2 minutes, a walk clip about 5 to 8 minutes.

## make_sheet.py also works on Autosprite sheets

It replaces the per-character build scripts: it finds the stride, keeps only whole strides (so the
loop never hitches), swaps frames drawn at the wrong size, pulls a sliding character back on the
spot, lines up the feet and scales the body to 112 px.

`python make_sheet.py --grid soldier_sheet.png --idle soldier_front.png --name soldier --repo ..\..`

Tested on the shopkeeper, curio expert, soldier, commander and guild master Autosprite sheets: it
found the 9-frame shopkeeper stride and the 10.5-frame soldier stride (keeps 21 frames) on its own.
It does **not** fix a body that twists toward the camera mid-stride (the soldier's old glitch); if
a clip does that, run `walk` again with a new seed.

## Tweaking

- Prompts and models are at the top of `engine.py` (`TURN_PROMPT`, `WALK_PROMPT`, `M`).
- `.\sprite.bat export` writes `workflows\*.json`; drag one into the ComfyUI window to tweak by hand.
- Bigger or smaller characters: `--body 112` (town NPC height in px).
- Too many frames: `--every 2` keeps every second frame of the clip.
