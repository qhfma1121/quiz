"""이모지로 영화 맞히기 (틱톡용, 10문제 약 70초, 마스코트 '일퍼' 진행)
사용법: python emoji_quiz.py [--count 10] [--reuse] [--dry] [--seed N]
"""
import json, os, random, sys, argparse, math
import numpy as np
from PIL import Image, ImageDraw, ImageFont
import quiz as Q, mascot
from quiz import W, H, SR, YEL, WHITE, INK, RED, BG_PANEL, text_layer, fit, blit, ease, pop, add

D = Q.D
EMO = ImageFont.truetype("/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf", 109)
QL, OUTRO = 6.4, 6.5
T = dict(e0=0.05, egap=0.18, count=1.2, cd=3, reveal=4.2)
_ec = {}
def emoji_img(ch, size):
    if (ch, size) not in _ec:
        im = Image.new("RGBA", (160, 160), (0, 0, 0, 0))
        ImageDraw.Draw(im).text((10, 10), ch, font=EMO, embedded_color=True)
        im = im.crop(im.getbbox()); s = size / max(im.size)
        _ec[(ch, size)] = im.resize((int(im.width * s), int(im.height * s)), Image.LANCZOS)
    return _ec[(ch, size)]

def bubble(txt, fs=58, col=INK):
    tl = text_layer(txt, "jua", fs, col); w, h = tl.width + 60, tl.height + 30
    im = Image.new("RGBA", (w + 30, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((30, 0, w + 29, h - 1), 30, fill=WHITE, outline=INK, width=5)
    d.polygon([(34, h * .45), (0, h * .62), (34, h * .7)], fill=WHITE, outline=INK)
    d.line((34, h * .47, 34, h * .68), fill=WHITE, width=7)
    im.alpha_composite(tl, (60, 15)); return im

def render(qs, t):
    n = len(qs); im = Image.new("RGBA", (W, H), (8, 8, 10, 255)); d = ImageDraw.Draw(im)
    qi = int(t // QL)
    if qi < n:
        q = qs[qi]; lt = t - qi * QL
        blit(im, text_layer("이모지로 영화 맞히기", "jua", 56, YEL), W / 2, 185)
        blit(im, text_layer(f"Q{qi + 1} / {n}", "bhs", 120, WHITE), W / 2, 285, pop(lt / .3))
        sw, gap = 64, 12; x0 = W / 2 - (n * sw + (n - 1) * gap) / 2
        for i in range(n):
            col = YEL if i < qi or (i == qi and lt >= T["reveal"]) else (WHITE if i == qi else (70, 70, 70, 255))
            d.rounded_rectangle((x0 + i * (sw + gap), 362, x0 + i * (sw + gap) + sw, 376), 7, fill=col)
        d.rectangle((0, 400, W, 1270), fill=BG_PANEL)
        blit(im, text_layer(f"힌트: {q['hint']}", "jua", 50, (110, 110, 110, 255)), W / 2, 465)
        es = q["e"]; k = len(es); size = 250 if k <= 3 else 200; step = size + 40
        for i, ch in enumerate(es):
            s = pop((lt - T["e0"] - i * T["egap"]) / .35)
            wob = math.sin(lt * 3 + i) * 4
            blit(im, emoji_img(ch, size).rotate(wob, expand=True, resample=Image.BICUBIC), W / 2 + (i - (k - 1) / 2) * step, 690, s)
        rv = lt >= T["reveal"]
        expr = "happy" if rv else ("surprise" if lt > T["count"] + 2 else "think")
        m = mascot.draw(270, expr, lt, look=0.6)
        im.alpha_composite(m, (40, 1250 - m.height))
        if rv:
            a = pop((lt - T["reveal"]) / .35)
            card = Image.new("RGBA", (680, 150), (0, 0, 0, 0))
            ImageDraw.Draw(card).rounded_rectangle((0, 0, 679, 149), 40, fill=YEL, outline=INK, width=6)
            blit(card, text_layer(q["a"], "bhs", fit(q["a"], "bhs", 90, 620), INK), 340, 78)
            blit(im, card, 660, 1080, a)
        else:
            blit(im, bubble("무슨 영화일까?" if lt < T["count"] + 1.5 else "빨리빨리!"), 590, 1050, pop((lt - .4) / .3))
        if T["count"] <= lt < T["reveal"]:
            el = lt - T["count"]; nn = max(int(T["cd"]) - int(el), 1)
            blit(im, text_layer(str(nn), "bhs", 140, RED if nn == 1 else YEL), W / 2, 1345, 1.3 - .3 * ease((el % 1) / .25))
            bw = 840 * (1 - el / T["cd"])
            d.rounded_rectangle((120, 1425, 960, 1453), 14, fill=(60, 60, 60, 255))
            if bw > 28: d.rounded_rectangle((120, 1425, 120 + bw, 1453), 14, fill=YEL)
        elif rv:
            blit(im, text_layer("맞혔으면 O 댓글!", "jua", 54, WHITE), W / 2, 1350, ease((lt - T["reveal"] - .5) / .3))
        if qi == 0 and lt < 3.4:
            b = pop(lt / .3) if lt < 3.0 else 1 - ease((lt - 3.0) / .4)
            rib = Image.new("RGBA", (1000, 96), (0, 0, 0, 0)); ImageDraw.Draw(rib).rounded_rectangle((0, 0, 999, 95), 24, fill=RED)
            blit(rib, text_layer(f"{n}개 다 맞히면 영화광 인정!", "bhs", 54, WHITE), 500, 50); blit(im, rib, W / 2, 1530, b)
        return im
    lt = t - n * QL
    blit(im, text_layer("몇 개 맞혔어?", "bhs", 120, WHITE), W / 2, 480, pop(lt / .4))
    for i, (sc, lab, col) in enumerate(Q.tiers(n)):
        lab = ["영화광 인정!", "영화 고수", "평균 이상", "다시 도전!"][i]
        b = ease((lt - .6 - i * .35) / .3)
        if b <= 0: continue
        row = Image.new("RGBA", (860, 120), (0, 0, 0, 0)); dr = ImageDraw.Draw(row)
        dr.rounded_rectangle((0, 0, 859, 119), 30, fill=(32, 32, 38, 255), outline=col, width=4)
        blit(row, text_layer(sc, "bhs", 70, col), 50, 62, left=True)
        blit(row, text_layer(lab, "jua", 66, WHITE), 810 - Q.text_w(lab, "jua", 66) - 20, 62, left=True)
        blit(im, row, W / 2 + 200 * (1 - b), 680 + i * 150)
    m = mascot.draw(180, "happy", lt); im.alpha_composite(m, (W // 2 - 90, 150))
    Q.button(im, "댓글로 점수 남기기!", 1350, lt - 2.2)
    return im

def make_audio(qs, path, seed):
    n = len(qs); dur = n * QL + OUTRO; fx = np.zeros(int(dur * SR))
    for i, q in enumerate(qs):
        t0 = i * QL
        add(fx, Q.WHOOSH * .7, max(t0 - .12, 0))
        for k in range(len(q["e"])): add(fx, Q.s_pop(800 + k * 200), t0 + T["e0"] + k * T["egap"])
        for k in range(T["cd"]): add(fx, Q.s_tick(k == T["cd"] - 1), t0 + T["count"] + k)
        add(fx, Q.s_ding(True), t0 + T["reveal"])
    to = n * QL; add(fx, Q.WHOOSH, to)
    for k in range(4): add(fx, Q.s_pop(800 + k * 150), to + .6 + k * .35)
    add(fx, Q.s_fanfare(), to + 2.2)
    Q.build_audio(path, dur, seed, 132, fx); return dur

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--count", type=int, default=10)
    ap.add_argument("--reuse", action="store_true"); ap.add_argument("--dry", action="store_true"); ap.add_argument("--seed", type=int)
    a = ap.parse_args()
    bank = json.load(open(f"{D}/emoji.json", encoding="utf-8"))
    up = f"{D}/emoji_used.json"; used = json.load(open(up)) if os.path.exists(up) else []
    seed = a.seed if a.seed is not None else random.randrange(1 << 30); rng = random.Random(seed)
    pool = [q for q in bank if a.reuse or q["a"] not in used]
    if len(pool) < a.count: sys.exit(f"안 쓴 문제가 {len(pool)}개뿐이에요. emoji.json에 추가하거나 --reuse 를 쓰세요.")
    rng.shuffle(pool); qs = pool[:a.count]
    base = Q.next_name("emoji")
    dur = make_audio(qs, base + ".wav", seed)
    Q.encode(lambda t: render(qs, t), dur, base + ".wav", base + ".mp4")
    # 썸네일
    c = Image.new("RGBA", (W, H), (8, 8, 10, 255))
    blit(c, text_layer("이모지로", "bhs", 150, YEL, 5), W / 2, 420)
    blit(c, text_layer("영화 맞히기", "bhs", 150, WHITE, 5), W / 2, 590)
    pc = Image.new("RGBA", (960, 380), (0, 0, 0, 0)); ImageDraw.Draw(pc).rounded_rectangle((0, 0, 959, 379), 40, fill=BG_PANEL, outline=YEL, width=8)
    es = qs[0]["e"]
    for i, ch in enumerate(es): blit(pc, emoji_img(ch, 220), 480 + (i - (len(es) - 1) / 2) * 260, 190)
    c.alpha_composite(pc, (60, 760)); blit(c, text_layer(f"{len(qs)}개 다 맞히면 영화광", "bhs", 86, YEL), W / 2, 1300)
    m = mascot.draw(240, "think", .5); c.alpha_composite(m, (W - 300, 1080))
    c.convert("RGB").save(base + "_썸네일.jpg", quality=92)
    with open(base + ".txt", "w", encoding="utf-8") as fo:
        fo.write("[캡션] (아래를 그대로 복사)\n" + rng.choice(["이모지만 보고 영화 몇 개 맞혔어? 🎬 댓글로 점수!",
                 "10개 다 맞히면 영화광 인정 🍿 몇 개?", "친구랑 누가 더 많이 맞히나 대결 👀🎬"]) +
                 "\n#일퍼센트 #이모지퀴즈 #영화퀴즈 #퀴즈 #영화 #fyp\n\n[고정 댓글]\n✅ 정답\n")
        fo.write(" / ".join(f"Q{i + 1}. {q['a']}" for i, q in enumerate(qs)) + "\n")
    if not a.dry: json.dump(sorted(set(used) | {q["a"] for q in qs}), open(up, "w"), ensure_ascii=False)
    print(f"완성: {base}.mp4 ({dur:.1f}초)")

if __name__ == "__main__":
    main()
