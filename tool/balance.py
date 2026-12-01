"""밸런스 게임 (틱톡용, 10문제 약 70초). 가짜 투표 결과는 보여주지 않고 댓글 참여만 유도
사용법: python balance.py [--count 10] [--reuse] [--dry] [--seed N]
"""
import json, os, random, sys, argparse, math
import numpy as np
from PIL import Image, ImageDraw
import quiz as Q, mascot
from quiz import W, H, SR, YEL, WHITE, INK, text_layer, fit, blit, ease, pop, add

D = Q.D
QL, OUTRO = 6.3, 6.0
CD0, CD = 1.0, 4
RA, RB = (229, 62, 72, 255), (52, 112, 235, 255)

def half(lines, col, lt, delay, y):
    out = []
    fs = min(fit(l, "bhs", 104, 960) for l in lines)
    for i, l in enumerate(lines):
        out.append((text_layer(l, "bhs", fs, WHITE, 5), y + (i - (len(lines) - 1) / 2) * (fs * 1.15), pop((lt - delay - i * .08) / .35)))
    return out

def render(qs, t):
    n = len(qs); im = Image.new("RGBA", (W, H), (8, 8, 10, 255)); d = ImageDraw.Draw(im)
    qi = int(t // QL)
    if qi < n:
        q = qs[qi]; lt = t - qi * QL
        sl = ease(lt / .3)
        d.rectangle((0, 0, W, H / 2), fill=RA); d.rectangle((0, H / 2, W, H), fill=RB)
        # 시간 끝나면 양쪽이 번갈아 깜빡
        if lt > CD0 + CD:
            f = 0.5 + 0.5 * math.sin((lt - CD0 - CD) * 10)
            ov = Image.new("RGBA", (W, H // 2), (255, 255, 255, int(40 * f))); im.alpha_composite(ov, (0, 0))
            ov = Image.new("RGBA", (W, H // 2), (255, 255, 255, int(40 * (1 - f)))); im.alpha_composite(ov, (0, H // 2))
        blit(im, text_layer(f"밸런스 게임 {qi + 1} / {n}", "jua", 56, WHITE), W / 2, 200)
        blit(im, text_layer("A", "bhs", 90, (255, 255, 255, 120)), 110, 420)
        blit(im, text_layer("B", "bhs", 90, (255, 255, 255, 120)), 110, 1180)
        for ly, y, s in half(q["a"], RA, lt, 0.1, 600 - 80 * (1 - sl)): blit(im, ly, W / 2, y, s)
        for ly, y, s in half(q["b"], RB, lt, 0.35, 1360 + 80 * (1 - sl)): blit(im, ly, W / 2, y, s)
        # VS + 타이머 링
        cx, cy, r = W / 2, H / 2, 105
        d.ellipse((cx - r - 14, cy - r - 14, cx + r + 14, cy + r + 14), fill=(8, 8, 10, 255))
        if CD0 <= lt < CD0 + CD:
            frac = (lt - CD0) / CD
            d.arc((cx - r - 10, cy - r - 10, cx + r + 10, cy + r + 10), -90 + 360 * frac, 270, fill=YEL, width=16)
            nn = CD - int(lt - CD0)
            blit(im, text_layer(str(nn), "bhs", 120, YEL), cx, cy, 1.25 - .25 * ease(((lt - CD0) % 1) / .25))
        else:
            blit(im, text_layer("VS", "bhs", 110, YEL), cx, cy, pop(lt / .35) if lt < CD0 else 1)
        expr = "think" if lt < CD0 + CD else "surprise"
        m = mascot.draw(200, expr, lt, look=-.5 if (lt % 1.6) < .8 else .5)
        im.alpha_composite(m, (W - 240, int(cy - m.height + 60)))
        if lt > CD0 + CD:
            b = pop((lt - CD0 - CD) / .3)
            rib = Image.new("RGBA", (900, 110), (0, 0, 0, 0)); ImageDraw.Draw(rib).rounded_rectangle((0, 0, 899, 109), 30, fill=(8, 8, 10, 235))
            blit(rib, text_layer("당신의 선택은? 댓글로 A or B", "bhs", 58, YEL), 450, 57)
            blit(im, rib, W / 2, H / 2 + 165, b)
        return im
    lt = t - n * QL
    blit(im, text_layer("가장 고민된 건", "bhs", 110, WHITE), W / 2, 560, pop(lt / .4))
    blit(im, text_layer("몇 번?", "bhs", 200, YEL, 6), W / 2, 760, pop((lt - .3) / .4))
    blit(im, text_layer("댓글로 번호와 선택을 남겨주세요!", "jua", 62, WHITE), W / 2, 940, pop((lt - .7) / .35))
    m = mascot.draw(220, "happy", lt); im.alpha_composite(m, (W // 2 - 110, 1000))
    Q.button(im, "일퍼센트 팔로우!", 1400, lt - 1.4)
    return im

def make_audio(qs, path, seed):
    n = len(qs); dur = n * QL + OUTRO; fx = np.zeros(int(dur * SR))
    for i in range(n):
        t0 = i * QL
        add(fx, Q.WHOOSH * .8, max(t0 - .1, 0)); add(fx, Q.s_pop(700), t0 + .1); add(fx, Q.s_pop(1000), t0 + .35)
        for k in range(CD): add(fx, Q.s_tick(k == CD - 1), t0 + CD0 + k)
        add(fx, Q.s_pop(1300), t0 + CD0 + CD); add(fx, Q.s_pop(1600), t0 + CD0 + CD + .08)
    to = n * QL; add(fx, Q.WHOOSH, to)
    for k, tt in enumerate((.0, .3, .7, 1.4)): add(fx, Q.s_pop(800 + k * 200), to + tt)
    Q.build_audio(path, dur, seed, 128, fx); return dur

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--count", type=int, default=10)
    ap.add_argument("--reuse", action="store_true"); ap.add_argument("--dry", action="store_true"); ap.add_argument("--seed", type=int)
    a = ap.parse_args()
    bank = json.load(open(f"{D}/balance.json", encoding="utf-8"))
    for q in bank:
        for s in q["a"] + q["b"]:
            for ch in s: Q.pick_font(ch, "bhs")
    up = f"{D}/balance_used.json"; used = json.load(open(up)) if os.path.exists(up) else []
    key = lambda q: " ".join(q["a"]) + "|" + " ".join(q["b"])
    seed = a.seed if a.seed is not None else random.randrange(1 << 30); rng = random.Random(seed)
    pool = [q for q in bank if a.reuse or key(q) not in used]
    if len(pool) < a.count: sys.exit(f"안 쓴 문제가 {len(pool)}개뿐이에요. balance.json에 추가하거나 --reuse 를 쓰세요.")
    rng.shuffle(pool); qs = pool[:a.count]
    base = Q.next_name("balance")
    dur = make_audio(qs, base + ".wav", seed)
    Q.encode(lambda t: render(qs, t), dur, base + ".wav", base + ".mp4")
    c = render(qs, CD0 + CD + 0.6).convert("RGBA")
    blit(c, text_layer("밸런스 게임", "bhs", 130, YEL, 6), W / 2, 330)
    c.convert("RGB").save(base + "_썸네일.jpg", quality=92)
    with open(base + ".txt", "w", encoding="utf-8") as fo:
        fo.write("[캡션] (아래를 그대로 복사)\n" + rng.choice(["이거 진짜 못 고르겠다 ㅋㅋ 너는 A야 B야? 👀",
                 "3번 진짜 역대급 고민… 댓글로 번호랑 선택 남겨줘!", "친구랑 같이 해봐 🔥 선택 다르면 손절?"]) +
                 "\n#일퍼센트 #밸런스게임 #밸런스게임질문 #선택 #심리테스트 #fyp\n\n[고정 댓글]\n가장 고민된 번호는? 👇\n")
        for i, q in enumerate(qs): fo.write(f"{i + 1}. {' '.join(q['a'])} vs {' '.join(q['b'])}\n")
    if not a.dry: json.dump(sorted(set(used) | {key(q) for q in qs}), open(up, "w"), ensure_ascii=False)
    print(f"완성: {base}.mp4 ({dur:.1f}초)")

if __name__ == "__main__":
    main()
