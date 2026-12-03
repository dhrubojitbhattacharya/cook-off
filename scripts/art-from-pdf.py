"""Extract the food illustrations from the illustrated recipe-card PDF into data/art/<card-id>.webp.

usage:  pdftoppm -r 300 -png COOK_OFF_Recipe_Cards_Illustrated.pdf pages/pg
        python3 scripts/art-from-pdf.py pages data/cards.csv data/art

Each card's illustration sits in a circle with a beige ring. The ring is found by colour on every
rendered page, the circle's inside is cropped, the corners are made transparent, and it's saved as a
small WebP. Circles are numbered in reading order (page, row, column), which is the order of
data/cards.csv, so the Nth circle belongs to the Nth card. Needs Pillow (with WebP) and numpy.
"""
import csv, glob, os, re, sys, unicodedata
import numpy as np
from PIL import Image, ImageDraw

pages, cards_csv, out = sys.argv[1], sys.argv[2], sys.argv[3]
SIZE = 160  # px; shown at up to ~120 CSS px in the game
os.makedirs(out, exist_ok=True)


def slug(s):  # same rule as scripts/cards.js
    s = unicodedata.normalize('NFD', s)
    s = ''.join(ch for ch in s if unicodedata.category(ch) != 'Mn').lower().replace('&', 'and')
    return re.sub(r'[^a-z0-9]+', '', s)


names = [r['name'] for r in csv.DictReader(open(cards_csv, encoding='utf-8'))]
RING_IN, RING_OUT = np.array([224, 214, 194]), np.array([232, 224, 206])
circles = []
for path in sorted(glob.glob(os.path.join(pages, '*.png'))):
    im = Image.open(path).convert('RGB'); a = np.asarray(im).astype(int)
    mask = (np.abs(a - RING_IN).sum(axis=2) <= 14) | (np.abs(a - RING_OUT).sum(axis=2) <= 10)
    H, W = mask.shape; seen = np.zeros_like(mask); boxes = []
    min_d, max_d = W * 0.07, W * 0.2  # ring diameter relative to page width
    for y0, x0 in zip(*np.nonzero(mask)):
        if seen[y0, x0]: continue
        stack = [(y0, x0)]; seen[y0, x0] = 1; x1 = x2 = x0; y1 = y2 = y0; cnt = 0
        while stack:
            y, x = stack.pop(); cnt += 1
            x1, x2, y1, y2 = min(x1, x), max(x2, x), min(y1, y), max(y2, y)
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    yy, xx = y + dy, x + dx
                    if 0 <= yy < H and 0 <= xx < W and mask[yy, xx] and not seen[yy, xx]:
                        seen[yy, xx] = 1; stack.append((yy, xx))
        w, h = x2 - x1 + 1, y2 - y1 + 1
        if min_d <= w <= max_d and abs(w - h) <= max(6, w * 0.05) and cnt > 4 * w:
            boxes.append((y1, x1, y2, x2))
    boxes.sort(key=lambda b: (round(b[0] / (H * 0.03)), b[1]))
    circles += [(im, b) for b in boxes]
    print(f'{os.path.basename(path)}: {len(boxes)} circles')

if len(circles) != len(names):
    sys.exit(f'Found {len(circles)} illustrations but data/cards.csv has {len(names)} cards; not writing anything.')

for name, (im, (y1, x1, y2, x2)) in zip(names, circles):
    inset = round((x2 - x1) * 0.045)  # drop the beige ring itself
    crop = im.crop((x1 + inset, y1 + inset, x2 + 1 - inset, y2 + 1 - inset)).resize((SIZE, SIZE), Image.LANCZOS).convert('RGBA')
    m = Image.new('L', (SIZE * 4, SIZE * 4), 0); ImageDraw.Draw(m).ellipse((0, 0, SIZE * 4 - 1, SIZE * 4 - 1), fill=255)
    crop.putalpha(m.resize((SIZE, SIZE), Image.LANCZOS))
    crop.save(os.path.join(out, slug(name) + '.webp'), 'WEBP', quality=80, method=6)
print(f'Wrote {len(names)} illustrations to {out}')
