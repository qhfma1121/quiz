"""퀴즈 영상 생성기

사용법:
  python quiz.py shorts --count 3          # 유튜브 쇼츠 (문제 1개씩, 26초)
  python quiz.py tiktok --count 10         # 틱톡 (여러 문제 연속, 1분+, 점수 묻기)
  python quiz.py shorts --ids M4,G3        # 특정 문제 지정
  python quiz.py list                      # 문제은행.md 갱신 + 남은 문제 수 확인
옵션: --reuse (이미 쓴 문제도 허용), --dry (사용 기록 안 남김)
"""
import json, os, random, subprocess, sys, wave, argparse, math
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from fontTools.ttLib import TTFont

D = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(D), "output")
os.makedirs(OUT, exist_ok=True)
W, H, FPS, SR = 1080, 1920, 30, 44100
YEL, WHITE, INK, RED = (255, 214, 0, 255), (255, 255, 255, 255), (25, 25, 25, 255), (230, 40, 40, 255)
BG_PANEL = (236, 238, 229, 255)

# ---------------- fonts with per-glyph fallback ----------------
FONT_FILES = {"jua": f"{D}/fonts/Jua.ttf", "bhs": f"{D}/fonts/BlackHanSans.ttf",
              "wqy": "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc"}
CMAPS = {}
for k, p in FONT_FILES.items():
    try: CMAPS[k] = set(TTFont(p, fontNumber=0).getBestCmap())
    except Exception: CMAPS[k] = set()
CHAIN = {"jua": ["jua", "bhs", "wqy"], "bhs": ["bhs", "jua", "wqy"]}
_fc = {}
def font(k, s):
    if (k, s) not in _fc: _fc[(k, s)] = ImageFont.truetype(FONT_FILES[k], s)
    return _fc[(k, s)]
def pick_font(ch, fam):
    for k in CHAIN[fam]:
        if ord(ch) in CMAPS[k] or ch == " ": return k
    raise ValueError(f"글꼴에 없는 글자: {ch!r}")
def runs(txt, fam):
    out = []
    for ch in txt:
        k = pick_font(ch, fam)
        if out and out[-1][0] == k: out[-1][1] += ch
        else: out.append([k, ch])
    return out
def text_w(txt, fam, size): return sum(font(k, size).getlength(r) for k, r in runs(txt, fam))
def fit(txt, fam, size, maxw):
    while size > 20 and text_w(txt, fam, size) > maxw: size -= 3
    return size
_tl = {}
def text_layer(txt, fam, size, fill, stroke=0):
    key = (txt, fam, size, fill, stroke)
    if key in _tl: return _tl[key]
    f0 = font(fam, size); asc, desc = f0.getmetrics()
    w = int(text_w(txt, fam, size)) + 2 * stroke + 20
    im = Image.new("RGBA", (w, asc + desc + 2 * stroke + 20), (0, 0, 0, 0))
    d = ImageDraw.Draw(im); x = 10 + stroke
    for k, r in runs(txt, fam):
        f = font(k, size)
        d.text((x, 10 + stroke + asc), r, font=f, fill=fill, anchor="ls", stroke_width=stroke, stroke_fill=(0, 0, 0))
        x += f.getlength(r)
    if len(_tl) > 4000: _tl.clear()
    _tl[key] = im
    return im

def ease(x):
    x = min(max(x, 0), 1); return 1 - (1 - x) ** 3
def pop(x):
    x = min(max(x, 0), 1); c = 2.55
    return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2
def blit(base, layer, cx, cy, s=1.0, left=False):
    if s <= 0.01: return
    l = layer if abs(s - 1) < 1e-3 else layer.resize((max(1, int(layer.width * s)), max(1, int(layer.height * s))), Image.BILINEAR)
    x = cx if left else cx - l.width / 2
    base.alpha_composite(l, (int(x), int(cy - l.height / 2)))

# ---------------- layouts & timings ----------------
L_SHORTS = dict(p0=520, p1=1490, head=610, box=805, boxh=250, c0=985, cgap=96, cfs=80,
                num=1610, numfs=190, bar=1740, ctxt=1830, ans=1590, ansfs=110, expl=1690, exgap=78, exfs=56)
L_TIKTOK = dict(p0=400, p1=1270, head=478, box=650, boxh=220, c0=845, cgap=86, cfs=74,
                num=1350, numfs=150, bar=1450, ctxt=1500, ans=1340, ansfs=96, expl=1420, exgap=62, exfs=50)
T_SHORTS = dict(head=.6, box=1.2, c0=2.4, gap=.6, count=6.0, cd=10, reveal=16.0, hint=True)
T_TIKTOK = dict(head=.0, box=.12, c0=.40, gap=.12, count=1.2, cd=3, reveal=4.2, hint=False)
QLEN_TT, INTRO_TT, OUTRO_TT = 6.4, 2.6, 6.5
SHORTS_DUR, SHORTS_OUTRO = 26.0, 22.5

def draw_question(im, q, lt, T, L):
    d = ImageDraw.Draw(im)
    d.rectangle((0, L["p0"], W, L["p1"]), fill=BG_PANEL)
    a = ease((lt - T["head"]) / 0.3)
    if a > 0:
        hs = fit(q["header"], "jua", 84, 1000)
        blit(im, text_layer(q["header"], "jua", hs, INK), W / 2, L["head"] - 30 * (1 - a), 0.85 + 0.15 * a)
    a = pop((lt - T["box"]) / 0.35)
    if a > 0.01:
        bh = L["boxh"]; box = Image.new("RGBA", (1010, bh), (0, 0, 0, 0)); db = ImageDraw.Draw(box)
        db.rectangle((4, 4, 1005, bh - 5), outline=INK, width=7, fill=(250, 250, 244, 255))
        lines = q["box"]; fs = min(fit(ln, "jua", 70, 940) for ln in lines)
        lh = fs * 1.35; y0 = bh / 2 - lh * (len(lines) - 1) / 2
        for i, ln in enumerate(lines): blit(box, text_layer(ln, "jua", fs, INK), 505, y0 + i * lh)
        blit(im, box, W / 2, L["box"], a)
    revealed = lt >= T["reveal"]
    cfs = min(fit(c, "jua", L["cfs"], 820) for c in q["choices"])
    for i, c in enumerate(q["choices"]):
        tt = T["c0"] + i * T["gap"]
        if lt < tt: continue
        a = ease((lt - tt) / 0.2)
        y = L["c0"] + i * L["cgap"]; x = 60 - 80 * (1 - a)
        is_ans = revealed and i == q["ans"]; dim = revealed and not is_ans
        col = (170, 170, 165, 255) if dim else INK
        r = 37
        if is_ans:
            rp = pop((lt - T["reveal"]) / 0.35)
            hw = 120 + text_w(c, "jua", cfs) + 40
            d.rounded_rectangle((x - 20, y - r - 6, x - 20 + hw * rp, y + r + 6), 20, fill=YEL)
        d.ellipse((x, y - r, x + 2 * r, y + r), outline=col, width=6)
        blit(im, text_layer(str(i + 1), "bhs", 50, col), x + r, y + 2)
        blit(im, text_layer(c, "jua", cfs, col), x + 100, y, left=True)
        if is_ans:
            rp = ease((lt - T["reveal"]) / 0.3)
            d.arc((x - 30, y - r - 30, x + 2 * r + 30, y + r + 30), -90, -90 + 360 * rp, fill=RED, width=10)
    # bottom
    if T["count"] <= lt < T["reveal"]:
        cd = T["cd"]; el = lt - T["count"]; n = max(int(cd) - int(el), 1); frac = el - int(el)
        blit(im, text_layer(str(n), "bhs", L["numfs"], RED if n <= 3 else YEL), W / 2, L["num"], 1.35 - 0.35 * ease(frac / 0.25))
        bw = 840 * (1 - el / cd)
        d.rounded_rectangle((120, L["bar"], 960, L["bar"] + 32), 16, fill=(60, 60, 60, 255))
        if bw > 32: d.rounded_rectangle((120, L["bar"], 120 + bw, L["bar"] + 32), 16, fill=YEL)
        if T["hint"]:
            hint = el >= cd / 2
            txt = ("힌트: " + q["hint"]) if hint else "정답을 댓글로 남겨주세요!"
            blit(im, text_layer(txt, "jua", fit(txt, "jua", 58, 980), (120, 220, 255, 255) if hint else WHITE), W / 2, L["ctxt"])
    elif revealed:
        a = pop((lt - T["reveal"]) / 0.35)
        at = f"정답 {q['ans'] + 1}번 {q['choices'][q['ans']]}"
        blit(im, text_layer(at, "bhs", fit(at, "bhs", L["ansfs"], 1000), YEL), W / 2, L["ans"], a)
        for i, ln in enumerate(q["expl"]):
            b = ease((lt - T["reveal"] - 0.35 - i * 0.25) / 0.25)
            if b <= 0: continue
            ly = text_layer(ln, "jua", fit(ln, "jua", L["exfs"], 1000), WHITE).copy()
            if b < 1: ly.putalpha(ly.getchannel("A").point(lambda v: int(v * b)))
            blit(im, ly, W / 2, L["expl"] + i * L["exgap"] + 20 * (1 - b))

def title_shorts(im, t):
    l1 = Image.new("RGBA", (1000, 190), (0, 0, 0, 0)); x = 0
    parts = [("전세계 ", WHITE), ("1%", YEL), ("만", WHITE)]
    tw = sum(text_w(p, "bhs", 150) for p, _ in parts); x = (1000 - tw) / 2
    for p, c in parts:
        ly = text_layer(p, "bhs", 150, c, 4); l1.alpha_composite(ly, (int(x - 14), 0)); x += text_w(p, "bhs", 150)
    blit(im, l1, W / 2, 220, pop(t / 0.5))
    blit(im, text_layer("맞히는 문제", "bhs", 150, WHITE), W / 2, 385, pop((t - 0.15) / 0.5))

def render_shorts(q, t):
    im = Image.new("RGBA", (W, H), (8, 8, 10, 255))
    title_shorts(im, t)
    draw_question(im, q, t, T_SHORTS, L_SHORTS)
    if t >= SHORTS_OUTRO:
        lt = t - SHORTS_OUTRO; a = ease(lt / 0.4)
        im.alpha_composite(Image.new("RGBA", (W, H), (8, 8, 10, int(240 * a))))
        blit(im, text_layer("다음 문제는", "bhs", 120, WHITE), W / 2, 800, pop((lt - .2) / .4))
        blit(im, text_layer("더 어렵습니다", "bhs", 140, YEL), W / 2, 960, pop((lt - .45) / .4))
        button(im, "구독하고 도전!", 1180, lt - 1.0)
    return im

def button(im, txt, y, lt):
    b = pop(lt / 0.4)
    if b <= 0.01: return
    w = int(text_w(txt, "jua", 72)) + 140
    btn = Image.new("RGBA", (w, 150), (0, 0, 0, 0))
    ImageDraw.Draw(btn).rounded_rectangle((0, 0, w - 1, 149), 40, fill=RED)
    blit(btn, text_layer(txt, "jua", 72, WHITE), w / 2, 78)
    blit(im, btn, W / 2, y, b * (1 + 0.04 * math.sin(lt * 8)))

def tiers(n):
    a, b = math.ceil(n * 0.8), math.ceil(n * 0.5)
    rng = lambda lo, hi: f"{lo}개" if lo == hi else f"{lo}~{hi}개"
    return [(f"{n}개", "천재 인증!", YEL), (rng(a, n - 1), "상위 1% 두뇌", (120, 220, 255, 255)),
            (rng(b, a - 1), "평균 이상", WHITE), (rng(0, b - 1), "다시 도전!", (200, 200, 200, 255))]

def render_tiktok(qs, t):
    n = len(qs)
    im = Image.new("RGBA", (W, H), (8, 8, 10, 255))
    if t < INTRO_TT:
        blit(im, text_layer("전세계 1%만 다 맞히는", "jua", 70, YEL), W / 2, 560, pop(t / .4))
        blit(im, text_layer(f"{n}문제", "bhs", 260, WHITE, 6), W / 2, 780, pop((t - .2) / .45))
        blit(im, text_layer("몇 개 맞힐 수 있을까?", "bhs", 100, WHITE), W / 2, 1000, pop((t - .5) / .4))
        blit(im, text_layer("점수를 세면서 풀어보세요!", "jua", 60, (120, 220, 255, 255)), W / 2, 1140, pop((t - .9) / .4))
        return im
    qi = int((t - INTRO_TT) // QLEN_TT)
    if qi < n:
        lt = t - INTRO_TT - qi * QLEN_TT
        blit(im, text_layer("1%만 다 맞히는 퀴즈", "jua", 54, YEL), W / 2, 190)
        qw = text_w(f"Q{qi + 1}", "bhs", 140); sw_ = text_w(f" / {n}", "bhs", 80); x0 = W / 2 - (qw + sw_) / 2
        blit(im, text_layer(f"Q{qi + 1}", "bhs", 140, WHITE), x0 + qw / 2, 290, pop(lt / .3))
        blit(im, text_layer(f" / {n}", "bhs", 80, (150, 150, 150, 255)), x0 + qw - 10, 305, left=True)
        d = ImageDraw.Draw(im); sw = 64; gap = 12; x0 = W / 2 - (n * sw + (n - 1) * gap) / 2
        for i in range(n):
            col = YEL if i < qi or (i == qi and lt >= T_TIKTOK["reveal"]) else ((255, 255, 255, 255) if i == qi else (70, 70, 70, 255))
            d.rounded_rectangle((x0 + i * (sw + gap), 362, x0 + i * (sw + gap) + sw, 376), 7, fill=col)
        draw_question(im, qs[qi], lt, T_TIKTOK, L_TIKTOK)
        return im
    lt = t - INTRO_TT - n * QLEN_TT
    blit(im, text_layer("몇 문제 맞히셨나요?", "bhs", 110, WHITE), W / 2, 380, pop(lt / .4))
    for i, (sc, lab, col) in enumerate(tiers(n)):
        b = ease((lt - 0.6 - i * 0.35) / 0.3)
        if b <= 0: continue
        y = 600 + i * 150
        row = Image.new("RGBA", (860, 120), (0, 0, 0, 0)); dr = ImageDraw.Draw(row)
        dr.rounded_rectangle((0, 0, 859, 119), 30, fill=(32, 32, 38, 255), outline=col, width=4)
        blit(row, text_layer(sc, "bhs", 70, col), 50, 62, left=True)
        blit(row, text_layer(lab, "jua", 66, WHITE), 810 - text_w(lab, "jua", 66) - 20, 62, left=True)
        blit(im, row, W / 2 + 200 * (1 - b), y)
    button(im, "댓글로 점수 남기기!", 1290, lt - 2.2)
    b = ease((lt - 3.0) / 0.4)
    if b > 0:
        ly = text_layer("일퍼센트 팔로우하고 매일 도전!", "jua", 58, YEL).copy()
        if b < 1: ly.putalpha(ly.getchannel("A").point(lambda v: int(v * b)))
        blit(im, ly, W / 2, 1440)
    return im

# ---------------- audio ----------------
def env(n, a=0.005, r=0.1):
    t = np.arange(n) / SR; return np.minimum(t / a, 1) * np.exp(-t / r)
def tone(f, dur, w="sine", a=0.005, r=0.15, vol=1):
    t = np.arange(int(dur * SR)) / SR
    if w == "sine": x = np.sin(2 * np.pi * f * t)
    elif w == "square": x = np.sign(np.sin(2 * np.pi * f * t)) * 0.5
    else: x = 2 * (t * f % 1) - 1
    return x * env(len(t), a, r) * vol
def add(buf, x, t0):
    i = int(t0 * SR)
    if i >= len(buf): return
    j = min(len(buf), i + len(x)); buf[i:j] += x[:j - i]
def midi(m): return 440 * 2 ** ((m - 69) / 12)

def bgm(dur, seed, bpm):
    rng = np.random.default_rng(seed); buf = np.zeros(int(dur * SR)); beat = 60 / bpm
    progs = [[[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]],
             [[48, 52, 55], [55, 59, 62], [57, 60, 64], [53, 57, 60]],
             [[50, 53, 57], [55, 59, 62], [48, 52, 55], [57, 60, 64]]]
    prog = progs[seed % 3]; scale = [69, 72, 74, 76, 79, 81]
    motif = [rng.choice(scale) if rng.random() < 0.65 else None for _ in range(8)]
    for b in range(int(dur / beat)):
        t0 = b * beat; ch = prog[(b // 4) % 4]
        add(buf, tone(midi(ch[0] - 12), beat * 0.9, "saw", 0.005, 0.18, 0.16), t0)
        if b % 2 == 0: add(buf, tone(55, 0.25, "sine", 0.001, 0.08, 0.5), t0)
        else:
            m = int(0.15 * SR); add(buf, rng.standard_normal(m) * env(m, 0.001, 0.04) * 0.18, t0)
        for k in (0, 0.5):
            m = int(0.05 * SR); add(buf, np.diff(rng.standard_normal(m + 1)) * env(m, 0.0005, 0.01) * 0.06, t0 + k * beat)
        for m_ in ch: add(buf, tone(midi(m_), 0.2, "square", 0.002, 0.06, 0.035), t0 + beat / 2)
        mn = motif[b % 8]
        if mn: add(buf, tone(midi(mn), 0.25, "square", 0.003, 0.09, 0.05), t0)
    return buf

def _whoosh():
    n = int(0.45 * SR); x = np.random.default_rng(1).standard_normal(n); t = np.arange(n) / n
    y = np.zeros(n); a = 0.02 + 0.3 * t; s = 0.0
    for i in range(n): s += a[i] * (x[i] - s); y[i] = s
    return y * np.sin(np.pi * t) * 1.2
WHOOSH = _whoosh()
def s_pop(f=900):
    n = int(0.12 * SR); t = np.arange(n) / SR; fr = f * (1 + 2 * np.exp(-t / 0.01))
    return np.sin(2 * np.pi * np.cumsum(fr) / SR) * env(n, 0.001, 0.03) * 0.6
def s_tick(hot=False): return tone(1100 if hot else 1500, 0.08, "square", 0.0005, 0.02, 0.45 if hot else 0.35)
def s_ding(short=False):
    out = np.zeros(int(1.4 * SR))
    for k, m in enumerate([76, 79, 84, 88]):
        add(out, tone(midi(m), 1.2 - k * 0.1, "sine", 0.002, 0.2 if short else 0.35, 0.35), k * (0.05 if short else 0.07))
        add(out, tone(midi(m) * 2, 0.8, "sine", 0.002, 0.12, 0.1), k * (0.05 if short else 0.07))
    return out
def s_roll(dur):
    n = int(dur * SR); rng = np.random.default_rng(3); out = np.zeros(n); k = int(dur * 22)
    for i in range(k):
        m = int(0.04 * SR); add(out, rng.standard_normal(m) * env(m, 0.001, 0.012) * (0.05 + 0.15 * i / k), i / 22)
    return out
def s_fanfare():
    out = np.zeros(int(1.6 * SR))
    for i, m in enumerate([72, 76, 79, 84]): add(out, tone(midi(m), 0.5, "square", 0.003, 0.15, 0.2), i * 0.12)
    for m in [72, 76, 79, 84]: add(out, tone(midi(m), 1.2, "square", 0.003, 0.4, 0.1), 0.5)
    return out

def question_sfx(fx, t0, T, n_choices, slow):
    add(fx, s_pop(1100), t0 + T["head"] + 0.02); add(fx, s_pop(800), t0 + T["box"] + 0.02)
    for i in range(n_choices): add(fx, s_pop(900 + i * 120) * (1 if slow else 0.7), t0 + T["c0"] + i * T["gap"])
    for i in range(int(T["cd"])):
        hot = i >= T["cd"] - 3; add(fx, s_tick(hot), t0 + T["count"] + i)
    if slow:
        add(fx, s_pop(600), t0 + T["count"] + T["cd"] / 2)
        add(fx, s_roll(1.0), t0 + T["reveal"] - 1.0)
    add(fx, s_ding(not slow), t0 + T["reveal"])

def build_audio(path, dur, seed, bpm, fx, duck=None):
    m = bgm(dur, seed, bpm) * 0.55
    fl = int(1.2 * SR); m[-fl:] *= np.linspace(1, 0, fl)
    if duck:
        t = np.arange(len(m)) / SR; g = np.ones_like(m)
        for a, b in duck: g[(t > a) & (t < b)] = 0.45
        m *= np.convolve(g, np.ones(2000) / 2000, "same")
    mix = np.tanh((m + fx) * 1.1) * 0.85
    st = np.stack([mix, mix], 1)
    with wave.open(path, "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((st * 32767).astype(np.int16).tobytes())

def encode(render, dur, wav, mp4):
    p = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
                          "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-i", wav,
                          "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-preset", "medium",
                          "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", mp4], stdin=subprocess.PIPE)
    for f in range(int(dur * FPS)): p.stdin.write(render(f / FPS).convert("RGB").tobytes())
    p.stdin.close(); p.wait(); os.remove(wav)

# ---------------- bank / selection ----------------
def load():
    bank = json.load(open(f"{D}/bank.json", encoding="utf-8"))
    used = json.load(open(f"{D}/used.json", encoding="utf-8")) if os.path.exists(f"{D}/used.json") else {}
    for q in bank:
        for s in [q["header"], q["hint"], *q["box"], *q["choices"], *q["expl"]]:
            for ch in s: pick_font(ch, "jua")
    return bank, used
def save_used(used): json.dump(used, open(f"{D}/used.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)

def select(bank, used, fmt, count, ids, reuse, seed):
    byid = {q["id"]: q for q in bank}
    if ids: return [byid[i] for i in ids]
    rng = random.Random(seed)
    pool = [q for q in bank if reuse or fmt not in used.get(q["id"], [])]
    if len(pool) < count:
        sys.exit(f"새 문제가 {len(pool)}개뿐이에요. 문제은행에 문제를 추가하거나 --reuse 를 쓰세요.")
    cats = {}
    for q in pool: cats.setdefault(q["cat"], []).append(q)
    for v in cats.values(): rng.shuffle(v)
    order = list(cats); rng.shuffle(order); out = []
    while len(out) < count:
        for c in order:
            if cats[c] and len(out) < count: out.append(cats[c].pop())
    return out

def next_name(prefix):
    i = 1
    while os.path.exists(f"{OUT}/{prefix}_{i:02d}.mp4"): i += 1
    return f"{OUT}/{prefix}_{i:02d}"

CAT_TAGS = {"시간·요일": ["#요일퀴즈", "#시계퀴즈", "#논리퀴즈", "#두뇌게임"],
            "수학 함정": ["#수학퀴즈", "#수학문제", "#계산퀴즈", "#함정문제"],
            "넌센스": ["#넌센스퀴즈", "#넌센스", "#말장난"],
            "관계·논리": ["#논리퀴즈", "#추리퀴즈", "#가족관계"],
            "상식": ["#상식퀴즈", "#잡학상식", "#과학상식"],
            "맞춤법": ["#맞춤법", "#맞춤법퀴즈", "#국어퀴즈"],
            "수열": ["#수열퀴즈", "#규칙찾기", "#IQ테스트"]}
TT_HOOKS = ["{n}문제 중 몇 개 맞혔어? 🧠 솔직하게 댓글로 점수 남겨줘 👇",
            "끝까지 다 맞히면 상위 1% 인정 🏆 몇 개 맞혔어?",
            "친구 태그해서 누가 더 많이 맞히나 대결해봐 👀 점수는 댓글로!",
            "{n}개 다 맞힌 사람 아직 한 명도 없음 ㅋㅋ 너는 몇 개?",
            "1분 두뇌 테스트 ⏱ 몇 개 맞혔는지 댓글로 👇"]
def hashtags(qs, rng, last="#fyp"):
    """고정 2개 + 많이 나온 유형 2~3개 + 범용 1개 = 5~6개"""
    cnt = {}
    for q in qs: cnt[q["cat"]] = cnt.get(q["cat"], 0) + 1
    top = sorted(cnt, key=lambda c: -cnt[c])[:3]
    tags = ["#두뇌퀴즈", "#퀴즈"]
    for c in top:
        t = rng.choice(CAT_TAGS[c])
        if t not in tags: tags.append(t)
    return " ".join(tags[:5] + [last])

def make_shorts(q, seed):
    base = next_name(f"shorts_{q['id']}")
    fx = np.zeros(int(SHORTS_DUR * SR))
    add(fx, WHOOSH, 0); add(fx, s_pop(700), 0.15)
    question_sfx(fx, 0, T_SHORTS, len(q["choices"]), True)
    add(fx, WHOOSH, SHORTS_OUTRO)
    for k, tt in enumerate((.2, .45, 1.0)): add(fx, s_pop(800 + k * 250), SHORTS_OUTRO + tt)
    build_audio(base + ".wav", SHORTS_DUR, seed, 124, fx, duck=[(T_SHORTS["count"], T_SHORTS["reveal"])])
    encode(lambda t: render_shorts(q, t), SHORTS_DUR, base + ".wav", base + ".mp4")
    rng = random.Random(seed)
    with open(base + ".txt", "w", encoding="utf-8") as f:
        f.write(f"[제목] 전세계 1%만 맞히는 문제 - {q['header']}\n")
        f.write("[캡션]\n이거 답 몇이야? 댓글로 정답 남겨줘 👇\n" + hashtags([q], rng, "#shorts") + "\n\n")
        f.write(f"[고정 댓글]\n✅ 정답: {q['ans'] + 1}번 {q['choices'][q['ans']]}\n{' '.join(q['expl'])}\n")
    return base + ".mp4"

TEASER_ORDER = ["수학 함정", "넌센스", "관계·논리", "시간·요일", "수열", "상식", "맞춤법"]
def make_cover(qs, path, seed=0):
    """틱톡 커버(썸네일) 1080x1920: 핵심 내용은 가운데 안전 영역(위 250, 아래 450 피함)에 배치"""
    n = len(qs)
    tq = sorted(enumerate(qs), key=lambda iq: TEASER_ORDER.index(iq[1]["cat"]))[0]
    qi, q = tq
    im = Image.new("RGBA", (W, H), (8, 8, 10, 255)); d = ImageDraw.Draw(im)
    rng = random.Random(seed)
    for _ in range(40):  # 배경 물음표 장식
        x, y, s = rng.randrange(0, W), rng.randrange(0, H), rng.randrange(60, 160)
        ly = text_layer("?", "bhs", s, (40, 40, 46, 255)); blit(im, ly.rotate(rng.randrange(-30, 30), expand=True), x, y)
    blit(im, text_layer("전세계 1%만", "bhs", 130, YEL, 5), W / 2, 380)
    blit(im, text_layer("다 맞히는", "bhs", 130, WHITE, 5), W / 2, 530)
    blit(im, text_layer(f"{n}문제", "bhs", 280, WHITE, 8), W / 2, 760)
    # 맛보기 문제 카드
    card = Image.new("RGBA", (960, 380), (0, 0, 0, 0)); dc = ImageDraw.Draw(card)
    dc.rounded_rectangle((0, 0, 959, 379), 36, fill=BG_PANEL, outline=YEL, width=8)
    blit(card, text_layer(f"Q{qi + 1}", "bhs", 64, RED), 70, 70, left=False)
    hs = fit(q["header"], "jua", 66, 760)
    blit(card, text_layer(q["header"], "jua", hs, INK), 520, 70)
    fs = min(fit(ln, "jua", 60, 860) for ln in q["box"]); lh = fs * 1.35
    y0 = 230 - lh * (len(q["box"]) - 1) / 2
    for i, ln in enumerate(q["box"]): blit(card, text_layer(ln, "jua", fs, INK), 480, y0 + i * lh)
    im.alpha_composite(card.rotate(-2, expand=True, resample=Image.BICUBIC), (int(W / 2 - 490), 960))
    blit(im, text_layer("몇 개 맞힐 수 있을까?", "bhs", 96, YEL), W / 2, 1450)
    # 채널 태그
    tag = text_layer("일퍼센트", "bhs", 56, (8, 8, 10, 255)); tw = tag.width + 50
    pill = Image.new("RGBA", (tw, 90), (0, 0, 0, 0)); ImageDraw.Draw(pill).rounded_rectangle((0, 0, tw - 1, 89), 45, fill=YEL)
    blit(pill, tag, tw / 2, 47); blit(im, pill, W / 2, 230)
    im.convert("RGB").save(path, quality=92)

def make_tiktok(qs, seed):
    n = len(qs); dur = INTRO_TT + n * QLEN_TT + OUTRO_TT
    base = next_name("tiktok")
    fx = np.zeros(int(dur * SR))
    add(fx, WHOOSH, 0)
    for k, tt in enumerate((0, .2, .5, .9)): add(fx, s_pop(700 + k * 200), tt)
    for i, q in enumerate(qs):
        t0 = INTRO_TT + i * QLEN_TT
        add(fx, WHOOSH * 0.7, t0 - 0.15)
        question_sfx(fx, t0, T_TIKTOK, len(q["choices"]), False)
    to = INTRO_TT + n * QLEN_TT
    add(fx, WHOOSH, to)
    for i in range(4): add(fx, s_pop(800 + i * 150), to + 0.6 + i * 0.35)
    add(fx, s_fanfare(), to + 2.2)
    build_audio(base + ".wav", dur, seed, 140, fx)
    encode(lambda t: render_tiktok(qs, t), dur, base + ".wav", base + ".mp4")
    make_cover(qs, base + "_썸네일.jpg", seed)
    rng = random.Random(seed)
    with open(base + ".txt", "w", encoding="utf-8") as f:
        f.write("[캡션] (아래를 그대로 복사)\n" + rng.choice(TT_HOOKS).format(n=n) + "\n" + hashtags(qs, rng) + "\n\n")
        f.write("[고정 댓글] (댓글 50개 이상 쌓인 뒤 작성 후 고정)\n✅ 정답\n")
        f.write(" / ".join(f"Q{i + 1}. {q['choices'][q['ans']]}" for i, q in enumerate(qs)))
        f.write(f"\n{n}개 다 맞힌 사람 댓글에 🏆 달아드림!\n")
    return base + ".mp4", dur

def write_list(bank, used):
    lines = ["# 퀴즈 문제은행", "", "✅ = 이미 사용 (S: 쇼츠, T: 틱톡)", ""]
    cats = {}
    for q in bank: cats.setdefault(q["cat"], []).append(q)
    for c, qs in cats.items():
        lines += [f"## {c} ({len(qs)}문제)", "", "| ID | 사용 | 문제 | 정답 |", "|---|---|---|---|"]
        for q in qs:
            u = used.get(q["id"], []); mark = " ".join(("S" if x == "shorts" else "T") for x in u)
            lines.append(f"| {q['id']} | {'✅ ' + mark if u else ''} | {q['header']} — {' / '.join(q['box'])} | {q['ans'] + 1}. {q['choices'][q['ans']]} |")
        lines.append("")
    open(os.path.join(os.path.dirname(D), "문제은행.md"), "w", encoding="utf-8").write("\n".join(lines))
    for fmt in ("shorts", "tiktok"):
        print(f"{fmt}: 안 쓴 문제 {sum(1 for q in bank if fmt not in used.get(q['id'], []))}/{len(bank)}개")

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["shorts", "tiktok", "list"])
    ap.add_argument("--count", type=int, default=None)
    ap.add_argument("--ids", default=None)
    ap.add_argument("--reuse", action="store_true")
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--seed", type=int, default=None)
    a = ap.parse_args()
    bank, used = load()
    seed = a.seed if a.seed is not None else random.randrange(1 << 30)
    if a.mode == "list":
        write_list(bank, used); sys.exit()
    ids = a.ids.split(",") if a.ids else None
    count = a.count or (3 if a.mode == "shorts" else 10)
    qs = select(bank, used, a.mode, count, ids, a.reuse, seed)
    if a.mode == "shorts":
        for i, q in enumerate(qs): print("완성:", make_shorts(q, seed + i))
    else:
        path, dur = make_tiktok(qs, seed); print(f"완성: {path} ({dur:.1f}초) 문제: {[q['id'] for q in qs]}")
    if not a.dry:
        for q in qs: used.setdefault(q["id"], []).append(a.mode) if a.mode not in used.get(q["id"], []) else None
        save_used(used)
    write_list(bank, used)
