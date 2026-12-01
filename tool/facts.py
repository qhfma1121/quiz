"""상식 TOP N 영상 생성기 (틱톡용, 1분 이상, 7위부터 1위까지 거꾸로 공개)

사용법:
  python facts.py                # TOP 7 (약 73초)
  python facts.py --count 5      # TOP 5
  python facts.py --ids S3,S13   # 특정 사실 지정 (순서는 wow 점수로 자동 정렬, 가장 센 게 1위)
옵션: --reuse, --dry, --seed N
"""
import json, os, random, sys, argparse, math
import numpy as np
from PIL import Image, ImageDraw
import quiz as Q
from quiz import W, H, SR, YEL, WHITE, INK, RED, BG_PANEL, text_layer, text_w, fit, blit, ease, pop, add

D = Q.D
FL, ONE_PRE, OUTRO = 9.4, 1.8, 5.6           # 사실 1개 길이, '대망의 1위' 화면, 마무리
T = dict(q=0.1, c0=0.45, gap=0.15, count=1.1, cd=3, reveal=4.1, ex0=5.0, exgap=0.6)
P0, P1 = 400, 1270
GRAY = (150, 150, 150, 255)

def rank_of(i, n): return n - i

def timeline(n):
    """각 사실의 시작 시간 (1위 앞에는 '대망의 1위' 화면이 들어감)"""
    starts, t = [], 0.0
    for i in range(n):
        if rank_of(i, n) == 1: t += ONE_PRE
        starts.append(t); t += FL
    return starts, t + OUTRO

def pill(txt, w, h, fill, col, fs):
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(im).rounded_rectangle((0, 0, w - 1, h - 1), h // 2, fill=fill, outline=INK, width=5)
    blit(im, text_layer(txt, "jua", fs, col), w / 2, h / 2 + 3)
    return im

def fade(ly, a):
    if a >= 1: return ly
    ly = ly.copy(); ly.putalpha(ly.getchannel("A").point(lambda v: int(v * a))); return ly

def draw_fact(im, f, lt, rank, n, first):
    d = ImageDraw.Draw(im)
    # 위쪽: 제목 + 순위 + 순위 진행 점
    blit(im, text_layer(f"1%만 아는 충격 사실 TOP {n}", "jua", 54, YEL), W / 2, 185)
    rc = RED if rank == 1 else WHITE
    blit(im, text_layer(f"{rank}위", "bhs", 130, rc, 4), W / 2, 290, pop(lt / .35))
    sw, gap = 70, 14; x0 = W / 2 - (n * sw + (n - 1) * gap) / 2
    for i in range(n):
        r = n - i
        col = YEL if r > rank else (WHITE if r == rank else (70, 70, 70, 255))
        d.rounded_rectangle((x0 + i * (sw + gap), 362, x0 + i * (sw + gap) + sw, 376), 7, fill=col)
    # 패널
    d.rectangle((0, P0, W, P1), fill=BG_PANEL)
    a = pop((lt - T["q"]) / .35)
    qfs = min(fit(ln, "jua", 82, 1000) for ln in f["q"])
    for i, ln in enumerate(f["q"]):
        blit(im, text_layer(ln, "jua", qfs, INK), W / 2, 480 + i * 92, a)
    nc = len(f["choices"]); cfs = min(fit(c, "jua", 66, 720) for c in f["choices"])
    ys = [870 + (i - (nc - 1) / 2) * 140 for i in range(nc)]
    rv = lt >= T["reveal"]
    for i, c in enumerate(f["choices"]):
        tt = T["c0"] + i * T["gap"]
        if lt < tt: continue
        s = pop((lt - tt) / .3); y = ys[i]
        if not rv:
            blit(im, pill(c, 820, 112, (255, 255, 255, 255), INK, cfs), W / 2, y, s); continue
        k = lt - T["reveal"]
        if i == f["ans"]:
            m = ease((k - 0.5) / 0.35); y = y + (735 - y) * m
            sc = 1 + 0.12 * math.sin(min(k / .3, 1) * math.pi)
            blit(im, pill(c, 820, 112, YEL, INK, cfs), W / 2, y, sc)
            st = text_layer("정답!", "bhs", 54, RED); blit(im, st.rotate(12, expand=True), W / 2 + 395, y - 62, pop(k / .3))
        else:
            al = 1 - ease((k - 0.2) / 0.3)
            if al > 0: blit(im, fade(pill(c, 820, 112, (225, 225, 220, 255), GRAY, cfs), al), W / 2, y)
    if rv:  # 설명
        efs = min(fit(ln, "jua", 72, 980) for ln in f["expl"])
        for i, ln in enumerate(f["expl"]):
            b = ease((lt - T["ex0"] - i * T["exgap"]) / .3)
            if b <= 0: continue
            col = RED if i == len(f["expl"]) - 1 else INK
            blit(im, fade(text_layer(ln, "jua", efs, col), b), W / 2, 900 + i * 115 + 25 * (1 - b))
    # 아래쪽
    if T["count"] <= lt < T["reveal"]:
        el = lt - T["count"]; nn = max(int(T["cd"]) - int(el), 1)
        blit(im, text_layer(str(nn), "bhs", 140, RED if nn == 1 else YEL), W / 2, 1330, 1.3 - .3 * ease((el % 1) / .25))
        bw = 840 * (1 - el / T["cd"])
        d.rounded_rectangle((120, 1410, 960, 1438), 14, fill=(60, 60, 60, 255))
        if bw > 28: d.rounded_rectangle((120, 1410, 120 + bw, 1438), 14, fill=YEL)
    elif rv:
        b = ease((lt - T["ex0"] - 1.6) / .4)
        if b > 0: blit(im, fade(text_layer("알고 있었으면 O, 몰랐으면 X 댓글!", "jua", 52, WHITE), b), W / 2, 1360)
    if first and lt < 3.6:  # 첫 화면 '끝까지' 유도 띠
        b = pop(lt / .3) if lt < 3.2 else 1 - ease((lt - 3.2) / .4)
        rib = Image.new("RGBA", (1000, 96), (0, 0, 0, 0))
        ImageDraw.Draw(rib).rounded_rectangle((0, 0, 999, 95), 24, fill=RED)
        blit(rib, text_layer("1위는 99%가 몰라요! 끝까지 보세요", "bhs", 52, WHITE), 500, 50)
        blit(im, rib, W / 2, 1530, b)

def render(facts, t):
    n = len(facts); starts, dur = timeline(n)
    im = Image.new("RGBA", (W, H), (8, 8, 10, 255))
    for i in range(n - 1, -1, -1):
        if t >= starts[i]:
            lt = t - starts[i]
            if lt < FL:
                draw_fact(im, facts[i], lt, rank_of(i, n), n, i == 0); return im
            break
    one = starts[-1]
    if one - ONE_PRE <= t < one:  # 대망의 1위
        lt = t - (one - ONE_PRE)
        blit(im, text_layer("대망의", "bhs", 120, WHITE), W / 2, 760, pop(lt / .35))
        blit(im, text_layer("1위", "bhs", 300, YEL, 8), W / 2, 980, pop((lt - .3) / .4) * (1 + .03 * math.sin(lt * 14)))
        blit(im, text_layer("99%가 모르는 사실", "jua", 70, (120, 220, 255, 255)), W / 2, 1180, pop((lt - .7) / .35))
        return im
    lt = t - (one + FL)  # 마무리
    blit(im, text_layer("몇 개나 알고 있었나요?", "bhs", 100, WHITE), W / 2, 520, pop(lt / .4))
    blit(im, text_layer(f"0~{n}개, 댓글로 알려주세요!", "jua", 66, YEL), W / 2, 660, pop((lt - .4) / .35))
    Q.button(im, "저장하고 친구에게 공유!", 900, lt - 1.0)
    b = ease((lt - 1.8) / .4)
    if b > 0:
        blit(im, fade(text_layer("일퍼센트 팔로우하면", "jua", 62, WHITE), b), W / 2, 1100)
        blit(im, fade(text_layer("매일 새로운 1% 사실!", "bhs", 80, YEL), b), W / 2, 1195)
    return im

def make_audio(facts, path, seed):
    n = len(facts); starts, dur = timeline(n)
    fx = np.zeros(int(dur * SR))
    for i, f in enumerate(facts):
        t0 = starts[i]
        add(fx, Q.WHOOSH * .8, max(t0 - .1, 0)); add(fx, Q.s_pop(700), t0 + .02); add(fx, Q.s_pop(1000), t0 + T["q"])
        for k in range(len(f["choices"])): add(fx, Q.s_pop(900 + k * 150) * .7, t0 + T["c0"] + k * T["gap"])
        for k in range(int(T["cd"])): add(fx, Q.s_tick(k == T["cd"] - 1), t0 + T["count"] + k)
        add(fx, Q.s_ding(True), t0 + T["reveal"])
        for k in range(len(f["expl"])): add(fx, Q.s_pop(1300) * .35, t0 + T["ex0"] + k * T["exgap"])
    one = starts[-1]
    add(fx, Q.s_roll(ONE_PRE), one - ONE_PRE); add(fx, Q.s_pop(600), one - ONE_PRE + .3)
    add(fx, Q.s_fanfare() * .8, one + T["reveal"])
    to = one + FL
    add(fx, Q.WHOOSH, to)
    for k, tt in enumerate((.0, .4, 1.0, 1.8)): add(fx, Q.s_pop(800 + k * 180), to + tt)
    Q.build_audio(path, dur, seed, 116, fx)
    return dur

def make_cover(facts, path, seed=0):
    n = len(facts); top = facts[-1]
    im = Image.new("RGBA", (W, H), (8, 8, 10, 255)); rng = random.Random(seed)
    for _ in range(40):
        x, y, s = rng.randrange(0, W), rng.randrange(0, H), rng.randrange(60, 160)
        blit(im, text_layer(rng.choice("?!"), "bhs", s, (40, 40, 46, 255)).rotate(rng.randrange(-30, 30), expand=True), x, y)
    tag = text_layer("일퍼센트", "bhs", 56, (8, 8, 10, 255)); tw = tag.width + 50
    pl = Image.new("RGBA", (tw, 90), (0, 0, 0, 0)); ImageDraw.Draw(pl).rounded_rectangle((0, 0, tw - 1, 89), 45, fill=YEL)
    blit(pl, tag, tw / 2, 47); blit(im, pl, W / 2, 230)
    blit(im, text_layer("1%만 아는", "bhs", 140, YEL, 5), W / 2, 400)
    blit(im, text_layer("충격 사실", "bhs", 170, WHITE, 6), W / 2, 580)
    blit(im, text_layer(f"TOP {n}", "bhs", 200, WHITE, 6), W / 2, 790)
    card = Image.new("RGBA", (960, 420), (0, 0, 0, 0)); dc = ImageDraw.Draw(card)
    dc.rounded_rectangle((0, 0, 959, 419), 36, fill=BG_PANEL, outline=RED, width=8)
    blit(card, text_layer("1위", "bhs", 70, RED), 80, 65)
    fs = min(fit(ln, "jua", 70, 860) for ln in top["q"])
    for i, ln in enumerate(top["q"]): blit(card, text_layer(ln, "jua", fs, INK), 480, 140 + i * 88)
    vs = "  vs  ".join(top["choices"]) if len(top["choices"]) == 2 else " / ".join(top["choices"])
    blit(card, text_layer(vs, "bhs", fit(vs, "bhs", 66, 860), RED), 480, 340)
    im.alpha_composite(card.rotate(-2, expand=True, resample=Image.BICUBIC), (int(W / 2 - 490), 960))
    blit(im, text_layer("99%는 몰라요", "bhs", 100, YEL), W / 2, 1450)
    im.convert("RGB").save(path, quality=92)

FACT_TAGS = ["#잡학상식", "#신기한사실", "#상식", "#몰랐던사실", "#지식", "#과학상식"]
HOOKS = ["1위는 진짜 99%가 몰라요 😳 몇 개 알고 있었어?",
         "끝까지 보면 친구한테 자랑 가능 🧠 몇 개 알았어?",
         "이거 다 알면 상위 1% 인정 🏆 댓글로 개수 남겨줘!",
         "몰랐으면 저장 📌 친구한테 공유해서 퀴즈 내봐!"]

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=7); ap.add_argument("--ids")
    ap.add_argument("--reuse", action="store_true"); ap.add_argument("--dry", action="store_true")
    ap.add_argument("--seed", type=int)
    a = ap.parse_args()
    facts = json.load(open(f"{D}/facts.json", encoding="utf-8"))
    for f in facts:
        for s in [*f["q"], *f["choices"], *f["expl"]]:
            for ch in s: Q.pick_font(ch, "jua")
    up = f"{D}/facts_used.json"; used = json.load(open(up)) if os.path.exists(up) else []
    seed = a.seed if a.seed is not None else random.randrange(1 << 30); rng = random.Random(seed)
    if a.ids:
        byid = {f["id"]: f for f in facts}; pick = [byid[i] for i in a.ids.split(",")]
    else:
        pool = [f for f in facts if a.reuse or f["id"] not in used]
        if len(pool) < a.count: sys.exit(f"안 쓴 사실이 {len(pool)}개뿐이에요. facts.json에 추가하거나 --reuse 를 쓰세요.")
        rng.shuffle(pool)
        top = sorted(pool, key=lambda f: -f["wow"])[0]  # 가장 센 것 1개는 반드시 1위로
        rest, topics = [], {top.get("topic")} - {None}
        for f in pool:  # 같은 주제(예: 금성)는 한 영상에 하나만
            if f is top or (f.get("topic") and f["topic"] in topics): continue
            rest.append(f); topics |= {f.get("topic")} - {None}
            if len(rest) == a.count - 1: break
        pick = rest + [top]
    # 7위 -> 1위 순서: 약한 것부터, 마지막(1위)이 가장 셈
    pick = sorted(pick[:-1], key=lambda f: f["wow"]) + [pick[-1]] if not a.ids else sorted(pick, key=lambda f: f["wow"])
    base = Q.next_name("facts")
    dur = make_audio(pick, base + ".wav", seed)
    Q.encode(lambda t: render(pick, t), dur, base + ".wav", base + ".mp4")
    make_cover(pick, base + "_썸네일.jpg", seed)
    n = len(pick)
    with open(base + ".txt", "w", encoding="utf-8") as fo:
        tags = ["#일퍼센트"] + rng.sample(FACT_TAGS, 4) + ["#fyp"]
        fo.write("[캡션] (아래를 그대로 복사)\n" + rng.choice(HOOKS) + "\n" + " ".join(tags) + "\n\n")
        fo.write("[고정 댓글]\n📌 오늘의 1% 사실 정리\n")
        for i, f in enumerate(pick): fo.write(f"{n - i}위. {' '.join(f['q'])} → {f['choices'][f['ans']]}\n")
        fo.write("몇 개 알고 있었는지 댓글로 남겨주세요!\n")
    if not a.dry:
        json.dump(sorted(set(used) | {f["id"] for f in pick}), open(up, "w"), ensure_ascii=False)
    print(f"완성: {base}.mp4 ({dur:.1f}초) 순서(7위→1위): {[f['id'] for f in pick]}")
    print(f"남은 사실: {len([f for f in facts if f['id'] not in used and f not in pick])}개")

if __name__ == "__main__":
    main()
