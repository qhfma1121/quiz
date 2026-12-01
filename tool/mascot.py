"""일퍼센트 마스코트 '일퍼' (노란 젤리 캐릭터). 표정: idle, think, surprise, happy, sad"""
import math
from PIL import Image, ImageDraw

YEL = (255, 214, 0, 255); OUT = (26, 26, 26, 255); PINK = (255, 140, 150, 200)

def draw(size, expr="idle", t=0.0, look=0.0):
    S = 4  # 슈퍼샘플링
    w = h = size * S
    im = Image.new("RGBA", (w, int(h * 1.25)), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    bob = math.sin(t * 5) * 0.03
    if expr == "surprise": bob = 0.06 * abs(math.sin(t * 18))
    if expr == "happy": bob = 0.08 * abs(math.sin(t * 9))
    bw, bh = w * (0.86 + bob * 0.5), h * (0.80 - bob)
    cx, by = w / 2, im.height - h * 0.06
    top = by - bh
    lw = int(w * 0.022)
    # 더듬이
    ax, ay = cx + w * 0.05, top - h * 0.16
    d.line((cx, top + h * 0.03, ax, ay), fill=OUT, width=lw)
    d.ellipse((ax - w * .055, ay - w * .055, ax + w * .055, ay + w * .055), fill=YEL, outline=OUT, width=lw)
    # 몸통
    d.rounded_rectangle((cx - bw / 2, top, cx + bw / 2, by), radius=int(bw * 0.45), fill=YEL, outline=OUT, width=lw)
    # 눈
    ey = top + bh * 0.40; ex = bw * 0.18; er = w * 0.085
    blink = (t % 3.1) < 0.12 and expr not in ("happy",)
    for sx in (-1, 1):
        x = cx + sx * ex
        if expr == "happy":
            d.arc((x - er, ey - er * .6, x + er, ey + er * 1.2), 200, 340, fill=OUT, width=lw)
        elif blink:
            d.line((x - er, ey, x + er, ey), fill=OUT, width=lw)
        else:
            r = er * (1.25 if expr == "surprise" else 1)
            d.ellipse((x - r, ey - r * 1.15, x + r, ey + r * 1.15), fill=(255, 255, 255, 255), outline=OUT, width=lw)
            pr = r * 0.55; px = x + look * r * 0.35; py = ey + (-r * .25 if expr == "think" else r * .1)
            d.ellipse((px - pr, py - pr, px + pr, py + pr), fill=OUT)
            d.ellipse((px - pr * .2 + pr * .3, py - pr * .7, px + pr * .2 + pr * .3, py - pr * .3), fill=(255, 255, 255, 255))
    # 볼
    for sx in (-1, 1):
        x = cx + sx * bw * 0.32
        d.ellipse((x - w * .06, ey + er * 1.1, x + w * .06, ey + er * 1.1 + w * .045), fill=PINK)
    # 입
    my = top + bh * 0.66; mw = bw * 0.14
    if expr == "surprise":
        d.ellipse((cx - mw * .55, my - mw * .5, cx + mw * .55, my + mw * .8), fill=(120, 30, 40, 255), outline=OUT, width=lw)
    elif expr == "happy":
        d.chord((cx - mw * 1.2, my - mw * .7, cx + mw * 1.2, my + mw * 1.2), 0, 180, fill=(120, 30, 40, 255), outline=OUT, width=lw)
    elif expr == "think":
        d.line((cx - mw * .6, my + mw * .2, cx + mw * .6, my - mw * .1), fill=OUT, width=lw)
    elif expr == "sad":
        d.arc((cx - mw, my, cx + mw, my + mw * 1.2), 200, 340, fill=OUT, width=lw)
    else:
        d.arc((cx - mw, my - mw * .8, cx + mw, my + mw * .6), 20, 160, fill=OUT, width=lw)
    return im.resize((size, int(size * 1.25)), Image.LANCZOS)
