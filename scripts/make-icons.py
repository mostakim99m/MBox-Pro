# Generates MBox Pro icons: indigo rounded square, white chat bubble with a bold "M" inside.
from PIL import Image, ImageDraw
import sys, os

out = sys.argv[1]
BG = (79, 70, 229, 255)      # indigo
BG2 = (67, 56, 202, 255)     # slightly darker for the bottom half
WHITE = (255, 255, 255, 255)
RED = (220, 38, 38, 255)


def mark(size, dot=False, simple=False):
    S = 1024
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    r = int(S * 0.23)
    d.rounded_rectangle([0, 0, S - 1, S - 1], radius=r, fill=BG)

    # chat bubble
    bx0, by0, bx1, by1 = S * 0.17, S * 0.19, S * 0.83, S * 0.72
    d.rounded_rectangle([bx0, by0, bx1, by1], radius=int(S * 0.15), fill=WHITE)
    # tail (bottom-left)
    d.polygon([(S * 0.27, by1 - S * 0.06), (S * 0.22, S * 0.86), (S * 0.45, by1 - S * 0.02)], fill=WHITE)

    # bold geometric "M"
    cx = (bx0 + bx1) / 2
    w = S * (0.40 if not simple else 0.44)
    h = S * (0.27 if not simple else 0.30)
    x0, x1 = cx - w / 2, cx + w / 2
    y0 = (by0 + by1) / 2 - h / 2
    y1 = y0 + h
    t = w * 0.24          # stroke thickness
    vy = y0 + h * 0.62     # depth of the middle V
    M = [
        (x0, y1), (x0, y0), (x0 + t, y0), (cx, vy - t * 0.9), (x1 - t, y0), (x1, y0), (x1, y1),
        (x1 - t, y1), (x1 - t, y0 + t * 1.25), (cx, vy + t * 0.35), (x0 + t, y0 + t * 1.25), (x0 + t, y1),
    ]
    d.polygon(M, fill=BG)

    if dot:
        R = S * 0.2
        d.ellipse([S - 2 * R - 8, 8, S - 8, 2 * R + 8], fill=RED, outline=WHITE, width=int(S * 0.035))
    return im.resize((size, size), Image.LANCZOS)


mark(512).save(os.path.join(out, "icon.png"))
big = mark(256)
big.save(os.path.join(out, "icon.ico"), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
         append_images=[mark(s, simple=s <= 32) for s in (16, 24, 32, 48, 64, 128)])
mark(32, simple=True).save(os.path.join(out, "tray.png"))
mark(32, dot=True, simple=True).save(os.path.join(out, "tray-unread.png"))

# preview sheet
sheet = Image.new("RGBA", (760, 300), (243, 244, 246, 255))
x = 20
for s in (256, 128, 64, 32, 16):
    ic = mark(s, simple=s <= 32)
    sheet.paste(ic, (x, 150 - s // 2), ic)
    x += s + 30
dark = Image.new("RGBA", (120, 60), (8, 11, 17, 255))
t1 = mark(32, simple=True); t2 = mark(32, dot=True, simple=True)
dark.paste(t1, (14, 14), t1); dark.paste(t2, (70, 14), t2)
sheet.paste(dark, (620, 230))
sheet.save(os.path.join(out, "..", "shots", "icon-preview.png"))
print("ok")
