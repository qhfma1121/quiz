"""리듬 쇼츠: 저작권이 끝난(퍼블릭 도메인) 노래 멜로디에 맞춰 화면이 움직이는 영상.
멜로디 1회차는 깔끔하게, 2회차는 드럼+베이스 추가. 마지막에 노래 제목 공개.
사용법: python music.py ball|piano|circle   (또는 all)
"""
import math, random, colorsys, sys, wave
import numpy as np
from PIL import Image, ImageDraw
import quiz as Q, mascot
from quiz import W, H, SR, YEL, WHITE, INK, RED, text_layer, fit, blit, ease, pop, add

NOTE = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
SOL = {0: "도", 2: "레", 4: "미", 5: "파", 7: "솔", 9: "라", 11: "시"}
def mel(s, base=72):
    """'E1 E1 F1 G1 g2' 형식 -> [(midi, beats)]. 소문자는 한 옥타브 아래"""
    out = []
    for tok in s.split():
        n, b = tok[0], float(tok[1:])
        out.append((base + NOTE[n.upper()] - (12 if n.islower() else 0), b))
    return out

L1, L2, L3 = "C1 C1 G1 G1 A1 A1 G2", "F1 F1 E1 E1 D1 D1 C2", "G1 G1 F1 F1 E1 E1 D2"
P12 = "E1 E1 F1 G1 G1 F1 E1 D1 C1 C1 D1 E1"
P1, P2 = P12 + " E1.5 D0.5 D2", P12 + " D1.5 C0.5 C2"
P3 = "D1 D1 E1 C1 D1 E0.5 F0.5 E1 C1 D1 E0.5 F0.5 E1 D1 C1 D1 g2"
J1 = "E1 E1 E2 E1 E1 E2 E1 G1 C1.5 D0.5 E4"
J2 = "F1 F1 F1.5 F0.5 F1 E1 E1 E0.5 E0.5 E1 D1 D1 E1 D2 G2"
J3 = "F1 F1 F1.5 F0.5 F1 E1 E1 E0.5 E0.5 G1 G1 F1 D1 C4"
SONGS = {
    "ball": dict(title="반짝반짝 작은 별", bpm=100, notes=mel(" ".join([L1, L2, L3, L3, L1, L2])),
                 chords=(2, "C C F C F C G C C F C G C F C G C C F C F C G C"), inst="marimba",
                 hook="공이 튈 때마다 노래가 나와요"),
    "piano": dict(title="환희의 송가 (베토벤)", bpm=118, notes=mel(" ".join([P1, P2, P3, P2])),
                  chords=(4, "C G C G C G C C G C G C C G C C"), inst="piano",
                  hook="떨어지는 음표가 연주하는 노래"),
    "circle": dict(title="징글벨", bpm=132, notes=mel(" ".join([J1, J2, J1, J3])),
                   chords=(4, "C C C C F C D G C C C C F C G C"), inst="bell",
                   hook="공이 튕길 때마다 그림이 그려져요"),
}
START, OUTRO, LOOPS = 0.8, 4.8, 2

def schedule(song):
    spb = 60 / song["bpm"]; ev = []; t = START
    for lp in range(LOOPS):
        for m, b in song["notes"]:
            ev.append(dict(t=t, m=m, d=b * spb, loop=lp)); t += b * spb
    return ev, t, spb

# ---------------- 소리 ----------------
def env(n, a, r): t = np.arange(n) / SR; return np.minimum(t / a, 1) * np.exp(-t / r)
def sine(f, n): return np.sin(2 * np.pi * f * np.arange(n) / SR)
def inst(kind, m, d):
    f = Q.midi(m)
    if kind == "marimba":
        n = int(0.9 * SR); return (sine(f, n) * env(n, .002, .28) + .35 * sine(f * 4, n) * env(n, .001, .04)) * .5
    if kind == "piano":
        n = int(max(d, .4) * SR + .6 * SR); x = sum(sine(f * k, n) * env(n, .004, .9 / k) / k ** 1.4 for k in range(1, 6))
        return x * .42
    n = int(1.4 * SR)
    return (sine(f, n) * env(n, .002, .7) + .45 * sine(f * 2.76, n) * env(n, .001, .25) + .2 * sine(f * 5.4, n) * env(n, .001, .1)) * .4

def make_audio(song, ev, end, spb, path, dur):
    buf = np.zeros(int(dur * SR)); rng = np.random.default_rng(1)
    for e in ev: add(buf, inst(song["inst"], e["m"], e["d"]), e["t"])
    per, ch = song["chords"]; roots = ch.split()
    loop_len = sum(b for _, b in song["notes"]) * spb; t2 = START + loop_len
    nb = int(loop_len / spb)
    for b in range(nb):  # 2회차: 드럼 + 베이스
        t = t2 + b * spb
        add(buf, Q.tone(55, .25, "sine", .001, .09, .7), t)
        if b % 2 == 1:
            k = int(.16 * SR); add(buf, rng.standard_normal(k) * env(k, .001, .05) * .22, t)
        for h in (0, .5):
            k = int(.05 * SR); add(buf, np.diff(rng.standard_normal(k + 1)) * env(k, .0005, .012) * (.14 if song["inst"] == "bell" else .08), t + h * spb)
        if (b * 1) % per == 0:
            r = roots[(b // per) % len(roots)]; f = Q.midi(36 + NOTE[r])
            k = int(per * spb * SR * .95); add(buf, (sine(f, k) + .3 * sine(f * 2, k)) * env(k, .01, per * spb * .6) * .35, t)
    # 마지막 정답 공개 효과음
    add(buf, Q.WHOOSH * .8, end + .1); add(buf, Q.s_fanfare() * .9, end + .4)
    mix = np.tanh(buf * 1.1) * .88; fl = int(1.0 * SR); mix[-fl:] *= np.linspace(1, 0, fl)
    st = np.stack([mix, mix], 1)
    with wave.open(path, "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((st * 32767).astype(np.int16).tobytes())

# ---------------- 공통 화면 ----------------
def hue(m, s=.75, v=1.0):
    r, g, b = colorsys.hsv_to_rgb((m % 12) / 12, s, v); return (int(r * 255), int(g * 255), int(b * 255), 255)
def rainbow(i):
    r, g, b = colorsys.hsv_to_rgb((i * 0.011) % 1, .7, 1); return (int(r * 255), int(g * 255), int(b * 255), 255)
def gradient_bg(top, bot):
    a = np.linspace(0, 1, H)[:, None, None]
    arr = (np.array(top)[None, None, :] * (1 - a) + np.array(bot)[None, None, :] * a).repeat(W, 1)
    return Image.fromarray(arr.astype(np.uint8), "RGB").convert("RGBA")

def overlay_text(im, song, t, end, loop_t2):
    blit(im, text_layer(song["hook"], "jua", 58, WHITE, 3), W / 2, 190)
    blit(im, text_layer("무슨 노래일까?", "bhs", 96, YEL, 5), W / 2, 290, pop((t - .1) / .4))
    if loop_t2 <= t < loop_t2 + 2.2:
        k = t - loop_t2; b = pop(k / .3) if k < 1.8 else 1 - ease((k - 1.8) / .4)
        rib = Image.new("RGBA", (760, 100), (0, 0, 0, 0)); ImageDraw.Draw(rib).rounded_rectangle((0, 0, 759, 99), 28, fill=RED)
        blit(rib, text_layer("2번째는 비트 추가!", "bhs", 60, WHITE), 380, 52); blit(im, rib, W / 2, 1540, b)
    if t >= end:
        k = t - end
        im.alpha_composite(Image.new("RGBA", (W, H), (8, 8, 10, int(225 * ease(k / .4)))))
        blit(im, text_layer("정답은", "bhs", 100, WHITE), W / 2, 640, pop((k - .2) / .4))
        tt = song["title"]
        blit(im, text_layer(tt, "bhs", fit(tt, "bhs", 130, 1000), YEL, 6), W / 2, 820, pop((k - .5) / .4))
        blit(im, text_layer("몇 초 만에 알았어? 댓글로!", "jua", 64, (120, 220, 255, 255)), W / 2, 1000, ease((k - 1.0) / .3))
        m = mascot.draw(200, "happy", k); im.alpha_composite(m, (W // 2 - 100, 1060))
        Q.button(im, "일퍼센트 팔로우!", 1430, k - 1.5)

# ---------------- A: 공 튀기기 (블록) ----------------
def style_ball(song, ev, end):
    n = len(ev)
    pos = []
    for i in range(n):
        x = 540 + 360 * math.sin(i * 1.15) * (0.7 + 0.3 * math.cos(i * .37))
        pos.append((x, 700 + i * 150))
    bg = gradient_bg((20, 18, 40), (60, 20, 70))
    def ball_at(t):
        if t < ev[0]["t"]:
            k = t / ev[0]["t"]; x0, y0 = pos[0]; return x0, y0 - 600 * (1 - k * k) - 30
        for i in range(n - 1):
            if t < ev[i + 1]["t"]:
                s = (t - ev[i]["t"]) / (ev[i + 1]["t"] - ev[i]["t"]); T = ev[i + 1]["t"] - ev[i]["t"]
                (x0, y0), (x1, y1) = pos[i], pos[i + 1]; h = min(110 + 260 * T, 520)
                return x0 + (x1 - x0) * s, y0 + (y1 - y0) * s - 4 * h * s * (1 - s) - 30
        return pos[-1][0], pos[-1][1] - 30
    trail = []
    cam = [pos[0][1] - 1000]
    def render(t):
        im = bg.copy(); d = ImageDraw.Draw(im)
        bx, by = ball_at(min(t, end))
        cam[0] += ((by - 1000) - cam[0]) * 0.18
        cy = cam[0]
        for i in range(n):
            x, y = pos[i]; sy = y - cy
            if sy < 350 or sy > 1650: continue
            hit = t - ev[i]["t"]; col = hue(ev[i]["m"])
            sq = 1.0
            if 0 <= hit < .25: sq = 1 - .25 * math.sin(hit / .25 * math.pi)
            w, h = 210, 54 * sq
            fill = col if hit >= 0 else col[:3] + (110,)
            if 0 <= hit < .12: fill = WHITE
            d.rounded_rectangle((x - w / 2, sy - h / 2 + 22, x + w / 2, sy + h / 2 + 22), 18, fill=fill)
            blit(im, text_layer(SOL[ev[i]["m"] % 12], "bhs", 48, INK if hit >= 0 else (40, 40, 60, 255)), x, sy + 22)
            if 0 <= hit < .5:  # 파동 링
                k = hit / .5; r = 40 + 140 * k
                d.ellipse((x - r, sy + 22 - r * .45, x + r, sy + 22 + r * .45), outline=col[:3] + (int(255 * (1 - k)),), width=6)
        trail.append((bx, by)); del trail[:-12]
        for k, (tx, ty) in enumerate(trail):
            r = 4 + k * 1.6; d.ellipse((tx - r, ty - cy - r, tx + r, ty - cy + r), fill=(255, 255, 255, 10 + k * 8))
        d.ellipse((bx - 28, by - cy - 28, bx + 28, by - cy + 28), fill=WHITE)
        return im
    return render

# ---------------- B: 피아노 떨어지는 음표 ----------------
def style_piano(song, ev, end):
    lo, hi = 65, 84  # F4 ~ C6
    whites = [m for m in range(lo, hi + 1) if m % 12 in NOTE.values()]
    kw = W / len(whites); KY = 1330; SPEED = 520
    xof = {m: (i + .5) * kw for i, m in enumerate(whites)}
    bg = gradient_bg((10, 10, 25), (25, 10, 45))
    sparks = []
    rng = random.Random(3)
    def render(t):
        im = bg.copy(); d = ImageDraw.Draw(im)
        for i, m in enumerate(whites):  # 세로 레인
            d.line(((i + 1) * kw, 400, (i + 1) * kw, KY), fill=(255, 255, 255, 18), width=2)
        for e in ev:
            y1 = KY - (e["t"] - t) * SPEED; y0 = y1 - max(e["d"] * SPEED - 10, 40)
            if y1 < 380 or y0 > KY + 200: continue
            x = xof[e["m"]]; col = hue(e["m"])
            if t > e["t"]:
                y1 = KY; y0 = min(y0, KY)
                if y0 >= KY - 2: continue
            d.rounded_rectangle((x - kw * .38, max(y0, 380), x + kw * .38, y1), 14, fill=col)
        # 건반
        d.rectangle((0, KY, W, KY + 260), fill=(240, 240, 240, 255))
        active = {}
        for e in ev:
            if e["t"] <= t < e["t"] + e["d"]: active[e["m"]] = e
        for i, m in enumerate(whites):
            x0 = i * kw
            if m in active:
                d.rectangle((x0 + 2, KY, x0 + kw - 2, KY + 258), fill=hue(m, .55))
                if rng.random() < .6: sparks.append([xof[m], KY, rng.uniform(-120, 120), rng.uniform(-520, -260), t, hue(m)])
            d.line((x0, KY, x0, KY + 260), fill=(120, 120, 120, 255), width=2)
            if m % 12 == 0 or m in active:
                blit(im, text_layer(SOL[m % 12], "bhs", 34, INK), xof[m], KY + 215)
        for i, m in enumerate(whites[:-1]):  # 검은 건반
            if (m % 12) in (0, 2, 5, 7, 9):
                bx = (i + 1) * kw; d.rectangle((bx - kw * .3, KY, bx + kw * .3, KY + 160), fill=(25, 25, 25, 255))
        d.rectangle((0, KY - 8, W, KY), fill=(255, 214, 0, 255))
        for s in sparks[:]:  # 불꽃
            k = t - s[4]
            if k > .8: sparks.remove(s); continue
            x = s[0] + s[2] * k; y = s[1] + s[3] * k + 600 * k * k; r = 7 * (1 - k)
            d.ellipse((x - r, y - r, x + r, y + r), fill=s[5][:3] + (int(255 * (1 - k)),))
        return im
    return render

# ---------------- C: 원 안의 공 + 선 무늬 ----------------
def style_circle(song, ev, end):
    CX, CY, R = W / 2, 930, 430
    ang = [-math.pi / 2]
    for e in ev[1:]: ang.append(ang[-1] + 2.35 + (e["m"] % 12) * 0.045)
    pts = [(CX + (R - 22) * math.cos(a), CY + (R - 22) * math.sin(a)) for a in ang]
    art = Image.new("RGBA", (W, H), (0, 0, 0, 0)); ad = ImageDraw.Draw(art)
    drawn = [0]
    bg = gradient_bg((8, 14, 30), (10, 30, 40))
    def render(t):
        im = bg.copy(); d = ImageDraw.Draw(im)
        while drawn[0] < len(ev) - 1 and ev[drawn[0] + 1]["t"] <= t:  # 완성된 선 누적
            i = drawn[0]; col = rainbow(i)
            ad.line((pts[i], pts[i + 1]), fill=col[:3] + (130,), width=3); drawn[0] += 1
        im.alpha_composite(art)
        # 원 테두리 (맞을 때 번쩍)
        glow = 0
        for e in ev:
            if 0 <= t - e["t"] < .25: glow = 1 - (t - e["t"]) / .25
        d.ellipse((CX - R, CY - R, CX + R, CY + R), outline=(255, 255, 255, int(150 + 105 * glow)), width=int(8 + 8 * glow))
        # 공 위치
        if t < ev[0]["t"]:
            bx, by = CX, CY + (pts[0][1] - CY) * (t / ev[0]["t"]) ** 2
            prev = (CX, CY)
        else:
            i = max(j for j in range(len(ev)) if ev[j]["t"] <= min(t, end - 1e-3))
            if i < len(ev) - 1:
                s = (t - ev[i]["t"]) / (ev[i + 1]["t"] - ev[i]["t"]); (x0, y0), (x1, y1) = pts[i], pts[i + 1]
                bx, by = x0 + (x1 - x0) * s, y0 + (y1 - y0) * s; prev = (x0, y0)
                d.line((x0, y0, bx, by), fill=rainbow(i), width=6)
            else:
                bx, by = pts[-1]; prev = pts[-1]
            for e, p in zip(ev, pts):  # 맞은 자리 불꽃
                k = t - e["t"]
                if 0 <= k < .45:
                    r = 18 + 60 * k; d.ellipse((p[0] - r, p[1] - r, p[0] + r, p[1] + r), outline=hue(e["m"])[:3] + (int(255 * (1 - k / .45)),), width=5)
        d.ellipse((bx - 24, by - 24, bx + 24, by + 24), fill=WHITE)
        cur = [e for e in ev if e["t"] <= t]
        if cur and t < end:
            m = cur[-1]["m"]; blit(im, text_layer(SOL[m % 12], "bhs", 90, hue(m)), CX, CY)
        blit(im, text_layer(f"튕긴 횟수 {len(cur)}", "jua", 56, WHITE), W / 2, 1450)
        return im
    return render

STYLES = {"ball": style_ball, "piano": style_piano, "circle": style_circle}
def make(kind):
    song = SONGS[kind]; ev, end, spb = schedule(song); dur = end + OUTRO
    loop_t2 = START + sum(b for _, b in song["notes"]) * spb
    base = Q.next_name(f"music_{kind}")
    make_audio(song, ev, end, spb, base + ".wav", dur)
    draw = STYLES[kind](song, ev, end)
    def render(t):
        im = draw(t); overlay_text(im, song, t, end, loop_t2); return im
    Q.encode(render, dur, base + ".wav", base + ".mp4")
    th = STYLES[kind](song, ev, end)
    for f in range(int(end * .45 * 30)): fr = th(f / 30)  # 무늬/카메라 상태를 쌓기 위해 순서대로 진행
    fr = fr.copy(); blit(fr, text_layer("무슨 노래일까?", "bhs", 130, YEL, 6), W / 2, 300)
    blit(fr, text_layer("1초 만에 알면 천재", "bhs", 90, WHITE, 5), W / 2, 1560)
    fr.convert("RGB").save(base + "_썸네일.jpg", quality=92)
    tags = {"ball": "#공튀기기 #satisfying", "piano": "#피아노 #피아노연주", "circle": "#징글벨 #크리스마스"}[kind]
    with open(base + ".txt", "w", encoding="utf-8") as fo:
        fo.write("[캡션] (아래를 그대로 복사)\n이 노래 몇 초 만에 알았어? 🎵 소리 켜고 들어봐!\n"
                 f"#일퍼센트 #노래맞히기 {tags} #음악 #fyp\n\n[고정 댓글]\n정답: {song['title']} 🎶 몇 초 만에 알았는지 댓글로!\n")
    print(f"완성: {base}.mp4 ({dur:.1f}초)")

if __name__ == "__main__":
    kinds = list(STYLES) if len(sys.argv) < 2 or sys.argv[1] == "all" else [sys.argv[1]]
    for k in kinds: make(k)
