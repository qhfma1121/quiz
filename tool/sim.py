"""공 탈출 시뮬레이션 (틱톡용, 1분 이상). 회전하는 링의 틈으로 공이 빠져나갈 때마다 링이 깨짐.
공이 튈 때마다 멜로디 음이 하나씩 연주됨. 전체 탈출 시간이 58~72초가 되도록 난이도를 자동 조정.
사용법: python sim.py [--rings 12] [--seed N]
"""
import math, random, colorsys, argparse
import numpy as np
from PIL import Image, ImageDraw
import quiz as Q, mascot
from quiz import W, H, SR, YEL, WHITE, text_layer, blit, ease, pop, add

CX, CY = W / 2, 980
RB = 15
HZ = 240
MELODY = [72, 74, 76, 79, 76, 74, 72, 67, 69, 72, 74, 76, 74, 72, 69, 67,
          64, 67, 69, 72, 74, 72, 69, 67, 65, 67, 69, 72, 69, 67, 64, 62]

def simulate(n, gap, seed, tmax=80.0):
    rng = random.Random(seed)
    radii = [150 + i * 31 for i in range(n)]
    om = [(0.55 + 0.07 * i) * (1 if i % 2 == 0 else -1) for i in range(n)]
    th0 = [rng.uniform(0, 2 * math.pi) for _ in range(n)]
    p = np.array([0.0, -40.0]); v = np.array([rng.uniform(-260, 260), 0.0]); g = np.array([0.0, 1100.0])
    cur = 0; dt = 1 / HZ; t = 0.0
    frames, bounces, breaks = [], [], []
    last_b = -1
    while t < tmax and cur < n:
        v = v + g * dt; p = p + v * dt; t += dt
        R = radii[cur]; dist = math.hypot(*p)
        if dist + RB >= R:
            phi = math.atan2(p[1], p[0]); th = th0[cur] + om[cur] * t
            diff = (phi - th + math.pi) % (2 * math.pi) - math.pi
            if abs(diff) < gap / 2 - RB / R:
                breaks.append((t, cur)); cur += 1
            else:
                nrm = p / dist; v = v - 2 * np.dot(v, nrm) * nrm
                a = rng.uniform(-0.04, 0.04); c, s = math.cos(a), math.sin(a)
                v = np.array([c * v[0] - s * v[1], s * v[0] + c * v[1]])
                sp = math.hypot(*v)
                if sp < 650: v = v / sp * 650
                if sp > 1500: v = v / sp * 1500
                p = nrm * (R - RB - 0.5)
                if t - last_b > 0.06: bounces.append(t); last_b = t
        if len(frames) < round(t * 30): frames.append((p.copy(), cur))
    return dict(radii=radii, om=om, th0=th0, frames=frames, bounces=bounces, breaks=breaks, end=t, done=cur >= n, gap=gap, n=n)

def tune(n, seed):
    best = None
    for gap in np.linspace(0.30, 0.95, 27):
        for s in range(seed, seed + 6):
            r = simulate(n, gap, s)
            if r["done"] and 58 <= r["end"] <= 72: return r
            if r["done"] and (best is None or abs(r["end"] - 65) < abs(best["end"] - 65)): best = r
    return best

def ring_col(i, n):
    r, g, b = colorsys.hsv_to_rgb(i / n * 0.85, 0.75, 1.0); return (int(r * 255), int(g * 255), int(b * 255), 255)

def render_factory(sim):
    n = sim["n"]; END = sim["end"]; brk = {i: t for t, i in sim["breaks"]}
    parts = {}
    rng = random.Random(1)
    for i, t0 in brk.items():  # 깨진 링 조각
        parts[i] = [(rng.uniform(0, 2 * math.pi), rng.uniform(150, 450), rng.uniform(-6, 6)) for _ in range(18)]
    SS = 2; box = 1100

    def render(t):
        im = Image.new("RGBA", (W, H), (8, 8, 10, 255))
        fi = min(int(t * 30), len(sim["frames"]) - 1)
        p, cur = sim["frames"][fi]
        if t >= END: cur = n
        lay = Image.new("RGBA", (box * SS, box * SS), (0, 0, 0, 0)); d = ImageDraw.Draw(lay)
        c0 = box * SS / 2
        tt = min(t, END)
        for i in range(n):
            R = sim["radii"][i] * SS; col = ring_col(i, n)
            if i >= cur:
                th = math.degrees(sim["th0"][i] + sim["om"][i] * tt); gd = math.degrees(sim["gap"]) / 2
                d.arc((c0 - R, c0 - R, c0 + R, c0 + R), th + gd, th - gd + 360, fill=col, width=9 * SS)
            elif i in brk and t - brk[i] < 0.9:
                k = (t - brk[i]) / 0.9
                for ang, sp, rot in parts[i]:
                    rr = R + sp * k * SS; x, y = c0 + rr * math.cos(ang), c0 + rr * math.sin(ang)
                    L = 26 * SS; a2 = ang + rot * k + math.pi / 2
                    al = int(255 * (1 - k)); cc = col[:3] + (al,)
                    d.line((x - L * math.cos(a2), y - L * math.sin(a2), x + L * math.cos(a2), y + L * math.sin(a2)), fill=cc, width=8 * SS)
        # 공 + 꼬리 (탈출 후에는 숨김)
        for k in (range(10, 0, -1) if t < END else []):
            j = max(fi - k, 0); q = sim["frames"][j][0]
            r = RB * SS * (1 - k / 14); al = int(150 * (1 - k / 10))
            x, y = c0 + q[0] * SS, c0 + q[1] * SS; d.ellipse((x - r, y - r, x + r, y + r), fill=(255, 255, 255, al))
        if t < END:
            x, y = c0 + p[0] * SS, c0 + p[1] * SS; r = RB * SS
            d.ellipse((x - r, y - r, x + r, y + r), fill=WHITE)
        im.alpha_composite(lay.resize((box, box), Image.BILINEAR), (int(CX - box / 2), int(CY - box / 2)))
        # 글자
        blit(im, text_layer("공이 링을 모두 탈출할 수 있을까?", "bhs", 64, WHITE), W / 2, 200)
        sec = min(t, END)
        blit(im, text_layer(f"{sec:.1f}초", "bhs", 96, YEL), W / 2 - 170, 330)
        blit(im, text_layer(f"남은 링 {n - cur}", "bhs", 70, WHITE), W / 2 + 200, 330)
        if t < END:
            blit(im, text_layer("몇 초 걸릴지 예상해서 댓글로!", "jua", 58, (120, 220, 255, 255)), W / 2, 1560)
        else:
            k = t - END
            blit(im, text_layer("탈출 성공!", "bhs", 150, YEL, 6), W / 2, 900, pop(k / .4))
            blit(im, text_layer(f"기록 {END:.1f}초", "bhs", 100, WHITE, 5), W / 2, 1080, pop((k - .3) / .4))
            if k > 1.5:
                blit(im, text_layer("예상 맞힌 사람 손!", "jua", 66, (120, 220, 255, 255)), W / 2, 1250, ease((k - 1.5) / .3))
                Q.button(im, "일퍼센트 팔로우!", 1420, k - 2.0)
            m = mascot.draw(200, "happy", k); im.alpha_composite(m, (W // 2 - 100, 560))
        return im
    return render

def pluck(m, vol=0.35):
    f = Q.midi(m); a = Q.tone(f, 0.5, "sine", 0.002, 0.22, vol); b = Q.tone(f * 2, 0.5, "sine", 0.002, 0.08, vol * .3)
    return a + b

def make_audio(sim, path, dur):
    fx = np.zeros(int(dur * SR))
    for k, t in enumerate(sim["bounces"]): add(fx, pluck(MELODY[k % len(MELODY)]), t)
    for t, i in sim["breaks"]:
        add(fx, Q.s_pop(500 + i * 60) * .9, t)
        for j, m in enumerate((84, 88, 91)): add(fx, Q.tone(Q.midi(m), .3, "sine", .002, .1, .18), t + .04 + j * .05)
    add(fx, Q.s_fanfare(), sim["end"] + .1)
    # 잔잔한 패드 (BGM 대신)
    tt = np.arange(len(fx)) / SR
    pad = sum(np.sin(2 * np.pi * Q.midi(m) * tt) for m in (48, 55, 60)) * 0.025 * (0.6 + 0.4 * np.sin(tt * .8))
    mix = np.tanh((fx + pad) * 1.2) * .85; fl = int(1.2 * SR); mix[-fl:] *= np.linspace(1, 0, fl)
    import wave
    st = np.stack([mix, mix], 1)
    with wave.open(path, "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((st * 32767).astype(np.int16).tobytes())

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--rings", type=int, default=12); ap.add_argument("--seed", type=int)
    a = ap.parse_args()
    seed = a.seed if a.seed is not None else random.randrange(1 << 20)
    sim = tune(a.rings, seed)
    if sim is None: raise SystemExit("조건에 맞는 시뮬레이션을 못 찾았어요. --seed 를 바꿔보세요.")
    dur = sim["end"] + 5.0
    base = Q.next_name("sim")
    make_audio(sim, base + ".wav", dur)
    render = render_factory(sim)
    Q.encode(render, dur, base + ".wav", base + ".mp4")
    th = render(sim["end"] * 0.35).convert("RGBA")
    blit(th, text_layer("몇 초 만에 탈출?", "bhs", 130, YEL, 6), W / 2, 1600)
    th.convert("RGB").save(base + "_썸네일.jpg", quality=92)
    with open(base + ".txt", "w", encoding="utf-8") as fo:
        fo.write("[캡션] (아래를 그대로 복사)\n공이 몇 초 만에 다 탈출할까? ⏱ 예상 시간 댓글로! 끝까지 보면 정답 공개\n"
                 "#일퍼센트 #공탈출 #시뮬레이션 #힐링영상 #satisfying #fyp\n\n"
                 f"[고정 댓글]\n기록: {sim['end']:.1f}초! 가장 가깝게 맞힌 사람 고정해 드림 🏆\n")
    print(f"완성: {base}.mp4 ({dur:.1f}초, 탈출 {sim['end']:.1f}초, 링 {sim['n']}개, 틈 {math.degrees(sim['gap']):.0f}도)")

if __name__ == "__main__":
    main()
