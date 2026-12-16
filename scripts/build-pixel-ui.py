"""Cut the pixel RPG UI kit into the small 9-slice pieces the game uses (public/ui/pixel/).

Source: "Free Basic Pixel Art UI for RPG" (its PNG folder). The raw kit isn't committed;
only these cut pieces are. Run: python3 scripts/build-pixel-ui.py <kit PNG folder>
Pieces are saved at 6x; app/pixel-ui.css slices them in image pixels (kit px x 6) and draws one
kit pixel as var(--px) CSS pixels.
"""
import os, sys
from PIL import Image

KIT = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'ui', 'pixel')
os.makedirs(OUT, exist_ok=True)
def load(n): return Image.open(os.path.join(KIT, n)).convert('RGBA')
SCALE = 6   # saved 6x (nearest) so the browser only ever scales DOWN by a whole-ish number: crisp at 2-3 CSS px per kit pixel
def save(im, n): im.resize((im.width * SCALE, im.height * SCALE), Image.NEAREST).save(os.path.join(OUT, n), optimize=True)

settings, tiles, buttons = load('Settings.png'), load('Main_tiles.png'), load('Buttons.png')

# --- Panel: the settings window's wood + parchment body. Its top edge is the bottom edge
#     flipped, so it works as a whole frame (the green header is a separate piece).
body = settings.crop((7, 14, 105, 149))            # 98 x 135, top row = tan line
bottom = body.crop((0, body.height - 4, body.width, body.height))
panel = Image.new('RGBA', (body.width, body.height + 3))
panel.paste(bottom.transpose(Image.FLIP_TOP_BOTTOM), (0, 0))
panel.paste(body.crop((0, 1, body.width, body.height)), (0, 4))
save(panel, 'panel.png')                            # slice 4

# --- Header: the green title bar, with the baked-in X painted out (copied plain columns).
head = settings.crop((7, 0, 105, 14)).copy()
head.paste(head.crop((70, 0, 79, 14)), (86, 0))
head.paste(head.crop((40, 0, 56, 14)), (12, 0))     # and the little notch in the top edge
save(head, 'header.png')                            # slice 2 top, 4 sides, 3 bottom

# --- Close X: the cream box with the X, from the same title bar.
save(settings.crop((93, 2, 103, 12)), 'close.png')   # 10 x 10

# --- Card: small framed parchment tile (Main_tiles), and the plain dark-wood tile.
save(tiles.crop((11, 144, 37, 181)), 'card.png')    # slice 5
save(tiles.crop((107, 144, 133, 181)), 'card-dark.png')

# --- Thin card: 1 kit px dark edge + 1 kit px tan line around parchment, for text boxes and
#     info cards (the kit's own card frame reads too thick on small text, Rowil 2026-12-16).
thin = Image.new('RGBA', (8, 8), (229, 214, 161, 255))
for i in range(8):
    for (x, y) in [(i, 0), (i, 7), (0, i), (7, i)]: thin.putpixel((x, y), (62, 31, 29, 255))
for i in range(1, 7):
    for (x, y) in [(i, 1), (1, i)]: thin.putpixel((x, y), (205, 166, 119, 255))
    for (x, y) in [(i, 6), (6, i)]: thin.putpixel((x, y), (205, 166, 119, 255))
for c in [(0, 0), (7, 0), (0, 7), (7, 7)]: thin.putpixel(c, (0, 0, 0, 0))   # clipped corners
save(thin, 'card-thin.png')                         # slice 2

# --- Buttons: the blank long button in its three states, re-coloured to a few ramps.
states = {'': (212, 142, 254, 155), '-down': (260, 142, 302, 155), '-hover': (308, 142, 350, 155)}
GREEN = [(41, 64, 64), (71, 135, 115), (80, 169, 120), (87, 199, 103), (106, 227, 86)]
GREEN_HOVER = [(41, 64, 64), (80, 169, 120), (104, 201, 126), (128, 232, 124), (161, 242, 141)]
RAMPS = {   # outline, shadow, base, light, highlight
    'green': GREEN,
    'gold':  [(74, 46, 16), (184, 120, 28), (226, 164, 40), (245, 197, 66), (255, 230, 120)],
    'brown': [(42, 21, 5), (96, 60, 28), (139, 94, 42), (166, 118, 60), (196, 150, 88)],
    'red':   [(60, 16, 16), (140, 38, 36), (186, 58, 50), (218, 86, 70), (244, 128, 104)],
    'blue':  [(20, 34, 70), (38, 80, 150), (52, 110, 196), (78, 142, 228), (126, 184, 250)],
    'purple': [(40, 20, 70), (90, 50, 150), (124, 72, 200), (150, 100, 228), (190, 150, 250)],
    'gray':  [(44, 44, 48), (98, 98, 106), (128, 128, 136), (156, 156, 164), (186, 186, 192)],
}
def lighten(c, f=0.18): return tuple(min(255, round(v + (255 - v) * f)) for v in c)
for name, ramp in RAMPS.items():
    for suffix, box in states.items():
        src = buttons.crop(box)
        lut = {}
        base = GREEN_HOVER if suffix == '-hover' else GREEN
        for i, g in enumerate(base):
            lut[g] = lighten(ramp[i]) if (suffix == '-hover' and i > 0) else ramp[i]
        out = Image.new('RGBA', src.size)
        px, po = src.load(), out.load()
        for y in range(src.height):
            for x in range(src.width):
                r, g, b, a = px[x, y]
                if a == 0: continue
                po[x, y] = (*lut.get((r, g, b), (r, g, b)), a)
        save(out, f'btn-{name}{suffix}.png')        # 42 x 13: slice 3 top, 3 sides, 4 bottom
print('wrote', sorted(os.listdir(OUT)))
