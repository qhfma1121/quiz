"""뉴스 쇼츠 자동 생성기 (뉴스 찾기 → 대본 → 이미지 8장 → Typecast 음성 → 영상 → 유튜브 업로드)

사용법:
  python news.py run              # 1~6단계 전부 (업로드까지)
  python news.py run --no-upload  # 영상까지만 만들고 업로드는 안 함
  python news.py run --mock       # API 없이 가짜 이미지/무음으로 영상 구조만 확인
  python news.py voices           # Typecast 한국어 목소리 목록 (voice_id 고르기)
  python news.py auth             # 유튜브 업로드용 refresh token 발급 (내 PC에서 한 번만)
  python news.py upload output/news_XXXX   # 만들어 둔 영상을 업로드

필요한 환경변수 (README의 '뉴스 쇼츠' 참고):
  OPENAI_API_KEY, TYPECAST_API_KEY, TYPECAST_VOICE_ID,
  YT_CLIENT_ID, YT_CLIENT_SECRET, YT_REFRESH_TOKEN
선택: OPENAI_TEXT_MODEL(기본 gpt-5-mini), OPENAI_IMAGE_MODEL(기본 gpt-image-1),
      TYPECAST_MODEL(기본 ssfm-v30), YT_PRIVACY(기본 private), NEWS_FEEDS(쉼표로 구분한 RSS 주소)
"""
import argparse, base64, datetime as dt, html, io, json, os, re, subprocess, sys, wave
import xml.etree.ElementTree as ET
import numpy as np
import requests
from PIL import Image, ImageDraw, ImageFilter
import quiz as Q
from quiz import W, H, FPS, YEL, WHITE, text_layer, text_w, blit

D = Q.D
OUT = os.path.join(D, "..", "output")
USED = os.path.join(D, "news_used.json")
DEFAULT_FEEDS = ["https://news.google.com/rss?hl=ko&gl=KR&ceid=KR:ko"]
N_IMG, GAP, TAIL = 8, 0.18, 0.8          # 이미지 수, 문장 사이 쉼(초), 끝 여운(초)

def env(k, default=None, need=True):
    v = os.environ.get(k, default)
    if need and not v: sys.exit(f"환경변수 {k} 가 필요합니다 (README '뉴스 쇼츠' 참고)")
    return v

def load_used():
    try: return json.load(open(USED, encoding="utf-8"))
    except FileNotFoundError: return []

# ---------------- 1. 뉴스 찾기 ----------------
def clean(s):
    s = html.unescape(re.sub(r"<[^>]+>", " ", s or ""))
    return re.sub(r"\s+", " ", s).strip()

def fetch_news(limit=30):
    feeds = [f.strip() for f in env("NEWS_FEEDS", ",".join(DEFAULT_FEEDS)).split(",") if f.strip()]
    used = {u["title"] for u in load_used()}
    items = []
    for url in feeds:
        r = requests.get(url, timeout=20, headers={"User-Agent": "Mozilla/5.0 (news-shorts)"})
        r.raise_for_status()
        for it in ET.fromstring(r.content).iter("item"):
            title = clean(it.findtext("title"))
            src = clean(it.findtext("source")) or ""
            if src and title.endswith(" - " + src): title = title[: -len(src) - 3]
            if not title or title in used: continue
            items.append(dict(title=title, source=src, link=it.findtext("link") or "",
                              summary=clean(it.findtext("description"))[:300]))
    if not items: sys.exit("새 뉴스가 없습니다")
    return items[:limit]

# ---------------- 2~3. 뉴스 고르기 + 대본 + 이미지 프롬프트 (OpenAI) ----------------
PLAN_PROMPT = """너는 한국어 유튜브 쇼츠 뉴스 채널의 작가야. 아래는 지금 주요 뉴스 헤드라인 목록이야.
1) 오늘 가장 화제가 되고 일반인이 흥미를 느낄 뉴스 1개를 골라. 참사·사망 사고·선정적인 범죄는 피하고,
   정치적으로 한쪽 편을 드는 내용은 쓰지 마.
2) 그 뉴스를 30초 분량(공백 포함 200~240자)의 쇼츠 대본으로 정확히 {n}문장으로 써.
   - 첫 문장은 시청자를 붙잡는 짧은 훅. 마지막 문장은 의견을 묻는 질문(댓글 유도).
   - 헤드라인과 요약에 있는 사실만 써. 숫자·이름·날짜를 지어내지 마. 확실하지 않으면 두루뭉술하게.
   - 기사 문장을 그대로 베끼지 말고 네 말로, 말하듯 쉬운 구어체(~했대요, ~입니다)로.
3) 문장마다 어울리는 이미지 프롬프트를 영어로 1개씩 ({n}개). 세로 화면, 선명한 일러스트/3D 스타일.
   실존 인물의 얼굴, 실제 회사 로고, 글자/숫자는 넣지 마.
아래 JSON 하나만 출력해:
{{"pick": 고른 뉴스 번호, "headline": "화면 위에 띄울 제목(14자 이내 2줄, 줄바꿈은 \\n)",
 "lines": ["문장1", ...], "image_prompts": ["prompt1", ...],
 "yt_title": "유튜브 제목(40자 이내, #shorts 포함)", "yt_description": "2~3줄 설명",
 "tags": ["태그", ...]}}

뉴스 목록:
{news}"""

def openai(path, payload, timeout=180):
    r = requests.post("https://api.openai.com/v1/" + path, json=payload, timeout=timeout,
                      headers={"Authorization": "Bearer " + env("OPENAI_API_KEY")})
    if r.status_code >= 400: sys.exit(f"OpenAI 오류 {r.status_code}: {r.text[:500]}")
    return r.json()

def make_plan(items):
    news = "\n".join(f"{i}. {it['title']} ({it['source']}) — {it['summary']}" for i, it in enumerate(items))
    res = openai("chat/completions", {
        "model": env("OPENAI_TEXT_MODEL", "gpt-5-mini"),
        "response_format": {"type": "json_object"},
        "messages": [{"role": "user", "content": PLAN_PROMPT.format(n=N_IMG, news=news)}]})
    plan = json.loads(res["choices"][0]["message"]["content"])
    if len(plan["lines"]) != N_IMG or len(plan["image_prompts"]) != N_IMG:
        sys.exit(f"대본/프롬프트 개수가 {N_IMG}개가 아닙니다: {plan}")
    plan["news"] = items[int(plan["pick"])]
    return plan

def gen_image(prompt, path):
    res = openai("images/generations", {
        "model": env("OPENAI_IMAGE_MODEL", "gpt-image-1"), "size": "1024x1536", "n": 1,
        "prompt": prompt + ". Vertical 9:16 composition, vivid, no text, no letters, no logos."}, timeout=300)
    Image.open(io.BytesIO(base64.b64decode(res["data"][0]["b64_json"]))).convert("RGB").save(path)

# ---------------- 4. Typecast TTS ----------------
def tts(text, prev, nxt, path):
    body = {"voice_id": env("TYPECAST_VOICE_ID"), "text": text, "model": env("TYPECAST_MODEL", "ssfm-v30"),
            "language": "kor", "output": {"audio_format": "wav", "audio_tempo": float(env("TYPECAST_TEMPO", "1.1"))}}
    if body["model"] != "ssfm-v21":
        body["prompt"] = {"emotion_type": "smart", "previous_text": prev, "next_text": nxt}
    r = requests.post("https://api.typecast.ai/v1/text-to-speech", json=body, timeout=120,
                      headers={"X-API-KEY": env("TYPECAST_API_KEY")})
    if r.status_code >= 400: sys.exit(f"Typecast 오류 {r.status_code}: {r.text[:500]}")
    open(path, "wb").write(r.content)

def list_voices():
    r = requests.get("https://api.typecast.ai/v3/voices", timeout=30,
                     params={"model": env("TYPECAST_MODEL", "ssfm-v30")}, headers={"X-API-KEY": env("TYPECAST_API_KEY")})
    r.raise_for_status()
    for v in r.json():
        name = v.get("voice_name") or {}
        print(f"{v['voice_id']}  {name.get('kor') or name.get('eng')}  {v.get('gender')}/{v.get('age')}  "
              f"{','.join(v.get('use_cases') or [])}  {v.get('preview_url') or ''}")

def read_wav(path):
    with wave.open(path) as w:
        return w.getparams(), w.readframes(w.getnframes())

def build_audio(wavs, path):
    """문장별 wav를 쉼을 넣어 이어붙이고 각 문장의 (시작, 끝) 시간을 돌려준다"""
    params, chunks, spans, t = None, [], [], 0.0
    for p in wavs:
        pr, data = read_wav(p)
        params = params or pr
        if (pr.nchannels, pr.sampwidth, pr.framerate) != (params.nchannels, params.sampwidth, params.framerate):
            sys.exit("문장별 음성 형식이 서로 다릅니다")
        dur = len(data) / (pr.sampwidth * pr.nchannels * pr.framerate)
        spans.append((t, t + dur)); t += dur + GAP
        chunks += [data, b"\0" * (int(GAP * pr.framerate) * pr.sampwidth * pr.nchannels)]
    chunks.append(b"\0" * (int(TAIL * params.framerate) * params.sampwidth * params.nchannels))
    with wave.open(path, "wb") as w:
        w.setnchannels(params.nchannels); w.setsampwidth(params.sampwidth); w.setframerate(params.framerate)
        w.writeframes(b"".join(chunks))
    return spans, t - GAP + TAIL

# ---------------- 5. 영상 합치기 ----------------
def wrap(txt, fam, size, maxw):
    lines, cur = [], ""
    for word in txt.split(" "):
        test = (cur + " " + word).strip()
        if cur and text_w(test, fam, size) > maxw: lines.append(cur); cur = word
        else: cur = test
    return lines + ([cur] if cur else [])

def subtitle_layer(txt):
    size = 66
    lines = wrap(txt, "jua", size, W - 140)
    while len(lines) > 3 and size > 40:
        size -= 4; lines = wrap(txt, "jua", size, W - 140)
    lh = int(size * 1.3)
    im = Image.new("RGBA", (W, lh * len(lines) + 60), (0, 0, 0, 0))
    ImageDraw.Draw(im).rounded_rectangle((40, 0, W - 40, im.height), 36, fill=(0, 0, 0, 150))
    for i, ln in enumerate(lines):
        blit(im, text_layer(ln, "jua", size, WHITE, 5), W / 2, 30 + lh * i + lh / 2)
    return im

def overlay_layer(headline, source):
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    g = np.zeros((520, W, 4), np.uint8); g[..., 3] = (np.linspace(230, 0, 520)[:, None]).astype(np.uint8)
    im.alpha_composite(Image.fromarray(g, "RGBA"))
    for i, ln in enumerate(headline.split("\n")[:2]):
        size = 96
        while text_w(ln, "bhs", size) > W - 120 and size > 50: size -= 4
        blit(im, text_layer(ln, "bhs", size, YEL if i == 0 else WHITE, 6), W / 2, 200 + i * 118)
    note = "AI 생성 이미지" + (f" · 출처: {source}" if source else "")
    blit(im, text_layer(note, "jua", 34, (230, 230, 230, 200), 3), W / 2, H - 90)
    return im

def prep_image(path):
    im = Image.open(path).convert("RGB")
    s = max(W / im.width, H / im.height) * 1.12          # Ken Burns용 여유
    return im.resize((int(im.width * s), int(im.height * s)), Image.LANCZOS)

def kb_frame(big, p, k):
    """p: 0→1 진행, k: 이미지 번호 (홀짝으로 줌인/줌아웃·패닝 방향 바꿈)"""
    z = 1.0 + 0.10 * (p if k % 2 == 0 else 1 - p)    # 1.0~1.1배 확대
    ch = big.height / 1.12 / z * 1.12 / 1.1           # 확대할수록 잘라내는 영역이 작아짐
    cw = ch * W / H
    if cw > big.width: cw = big.width; ch = cw * H / W
    dx = (big.width - cw) * (0.25 + 0.5 * (p if k % 4 < 2 else 1 - p))   # 가운데 근처에서만 좌우 이동
    dy = (big.height - ch) / 2
    return big.resize((W, H), Image.BILINEAR, box=(dx, dy, dx + cw, dy + ch))

def render(plan, imgs, spans, total, audio, out_mp4):
    bigs = [prep_image(p) for p in imgs]
    subs = [subtitle_layer(l) for l in plan["lines"]]
    over = overlay_layer(plan["headline"], plan["news"].get("source", ""))
    starts = [s for s, _ in spans]; ends = starts[1:] + [total]
    XF = 0.3
    p = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
                          "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-i", audio,
                          "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
                          "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", out_mp4],
                         stdin=subprocess.PIPE)
    nf = int(total * FPS)
    for f in range(nf):
        t = f / FPS
        k = max(i for i in range(N_IMG) if starts[i] <= t or i == 0)
        prog = lambda i: min(1, max(0, (t - starts[i] + XF) / (ends[i] - starts[i] + 2 * XF)))
        fr = kb_frame(bigs[k], prog(k), k)
        if k > 0 and t - starts[k] < XF:                   # 이전 이미지에서 크로스페이드
            fr = Image.blend(kb_frame(bigs[k - 1], prog(k - 1), k - 1), fr, (t - starts[k]) / XF)
        fr = fr.convert("RGBA"); fr.alpha_composite(over)
        si = max(i for i in range(N_IMG) if spans[i][0] <= t + 0.05 or i == 0)
        if t <= spans[si][1] + GAP:
            fr.alpha_composite(subs[si], (0, int(H * 0.68 - subs[si].height / 2)))
        p.stdin.write(fr.convert("RGB").tobytes())
    p.stdin.close()
    if p.wait(): sys.exit("ffmpeg 실패")

# ---------------- 6. 유튜브 업로드 ----------------
SCOPE = "https://www.googleapis.com/auth/youtube.upload"

def yt_token():
    r = requests.post("https://oauth2.googleapis.com/token", timeout=30, data={
        "client_id": env("YT_CLIENT_ID"), "client_secret": env("YT_CLIENT_SECRET"),
        "refresh_token": env("YT_REFRESH_TOKEN"), "grant_type": "refresh_token"})
    if r.status_code >= 400: sys.exit(f"구글 토큰 오류: {r.text}")
    return r.json()["access_token"]

def upload(folder):
    meta = json.load(open(os.path.join(folder, "plan.json"), encoding="utf-8"))
    tok = yt_token()
    body = {"snippet": {"title": meta["yt_title"][:100], "categoryId": "25", "defaultLanguage": "ko",
                        "description": meta["description_full"][:4900], "tags": meta.get("tags", [])[:15]},
            "status": {"privacyStatus": env("YT_PRIVACY", "private"), "selfDeclaredMadeForKids": False,
                       "containsSyntheticMedia": True}}
    video = os.path.join(folder, "video.mp4")
    r = requests.post("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
                      json=body, timeout=60, headers={"Authorization": "Bearer " + tok,
                      "X-Upload-Content-Type": "video/mp4", "X-Upload-Content-Length": str(os.path.getsize(video))})
    if r.status_code >= 400: sys.exit(f"업로드 시작 실패: {r.text}")
    with open(video, "rb") as f:
        r2 = requests.put(r.headers["Location"], data=f, timeout=900,
                          headers={"Authorization": "Bearer " + tok, "Content-Type": "video/mp4"})
    if r2.status_code >= 400: sys.exit(f"업로드 실패: {r2.text}")
    vid = r2.json()["id"]
    print(f"업로드 완료: https://youtube.com/shorts/{vid} ({body['status']['privacyStatus']})")
    return vid

def auth():
    """내 PC에서 실행: 브라우저로 구글 로그인 → refresh token 출력"""
    import http.server, urllib.parse, webbrowser
    cid, sec, port = env("YT_CLIENT_ID"), env("YT_CLIENT_SECRET"), 8765
    redirect = f"http://localhost:{port}"
    url = "https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode({
        "client_id": cid, "redirect_uri": redirect, "response_type": "code", "scope": SCOPE,
        "access_type": "offline", "prompt": "consent"})
    code = {}
    class Hd(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            code.update(urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query))
            self.send_response(200); self.send_header("Content-Type", "text/html; charset=utf-8"); self.end_headers()
            self.wfile.write("인증 완료! 이 창을 닫고 터미널을 보세요.".encode())
        def log_message(self, *a): pass
    print("브라우저에서 유튜브 채널 계정으로 로그인하세요:\n" + url)
    webbrowser.open(url)
    srv = http.server.HTTPServer(("localhost", port), Hd)
    while "code" not in code and "error" not in code: srv.handle_request()
    if "error" in code: sys.exit(f"인증 실패: {code['error']}")
    r = requests.post("https://oauth2.googleapis.com/token", timeout=30, data={
        "code": code["code"][0], "client_id": cid, "client_secret": sec,
        "redirect_uri": redirect, "grant_type": "authorization_code"})
    r.raise_for_status()
    print("\nYT_REFRESH_TOKEN =", r.json()["refresh_token"])

# ---------------- mock (API 없이 테스트) ----------------
def mock_plan(items):
    it = items[0] if items else dict(title="테스트 뉴스", source="테스트", link="", summary="")
    lines = ["오늘 이 뉴스 보셨나요?", it["title"][:60], "이건 API 없이 만든 테스트 영상이에요.",
             "실제로는 GPT가 기사 내용을 바탕으로 대본을 씁니다.", "이미지도 문장마다 한 장씩 새로 그려지고요.",
             "목소리는 타입캐스트가 읽어줍니다.", "자막 위치와 길이를 여기서 확인하면 돼요.",
             "여러분은 이 소식 어떻게 생각하세요?"]
    return dict(pick=0, headline="오늘의 이슈\n테스트 영상", lines=lines, image_prompts=["test"] * N_IMG,
                yt_title="테스트 #shorts", yt_description="테스트", tags=["뉴스"], news=it)

def mock_image(k, path):
    a = np.linspace(0, 1, 1536)[:, None, None]
    c1, c2 = np.array([(k * 53) % 255, 90, 200 - k * 20]), np.array([20, (k * 97) % 255, 120])
    arr = (c1 * (1 - a) + c2 * a).repeat(1024, 1).astype(np.uint8)
    im = Image.fromarray(arr, "RGB"); blit_c = text_layer(f"IMAGE {k + 1}", "bhs", 160, WHITE, 6)
    im = im.convert("RGBA"); blit(im, blit_c, 512, 768); im.convert("RGB").save(path)

def mock_tts(text, path):
    sr = 32000; n = int(sr * max(1.2, len(text) / 8.5))
    tt = np.arange(n) / sr
    tone = (np.sin(2 * np.pi * 220 * tt) * 0.05 * (np.sin(2 * np.pi * 3 * tt) > 0) * 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(tone.tobytes())

# ---------------- 전체 실행 ----------------
def run(a):
    stamp = dt.datetime.now().strftime("%Y%m%d_%H%M")
    folder = os.path.abspath(os.path.join(OUT, f"news_{stamp}")); os.makedirs(folder, exist_ok=True)
    print("1) 뉴스 찾는 중..."); items = fetch_news()
    print("2~3) 뉴스 고르고 대본 쓰는 중...")
    plan = mock_plan(items) if a.mock else make_plan(items)
    print(f"   → {plan['news']['title']}")
    for l in plan["lines"]: print("   ·", l)
    imgs, wavs = [], []
    for k, pr in enumerate(plan["image_prompts"]):
        p = os.path.join(folder, f"img{k + 1}.png"); imgs.append(p)
        print(f"   이미지 {k + 1}/{N_IMG}")
        mock_image(k, p) if a.mock else gen_image(pr, p)
    print("4) 음성 만드는 중...")
    L = plan["lines"]
    for k, line in enumerate(L):
        p = os.path.join(folder, f"voice{k + 1}.wav"); wavs.append(p)
        mock_tts(line, p) if a.mock else tts(line, " ".join(L[:k])[-500:], " ".join(L[k + 1:])[:500], p)
    spans, total = build_audio(wavs, os.path.join(folder, "voice.wav"))
    print(f"5) 영상 합치는 중... ({total:.1f}초)")
    render(plan, imgs, spans, total, os.path.join(folder, "voice.wav"), os.path.join(folder, "video.mp4"))
    n = plan["news"]
    plan["description_full"] = (f"{plan['yt_description']}\n\n출처: {n['source']} {n['link']}\n"
                                "※ 영상 속 이미지는 AI로 생성한 것으로 실제 현장 사진이 아닙니다.\n\n"
                                + " ".join("#" + t.replace(" ", "") for t in plan.get("tags", [])[:5]))
    json.dump(plan, open(os.path.join(folder, "plan.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    open(os.path.join(folder, "upload.txt"), "w", encoding="utf-8").write(
        f"제목: {plan['yt_title']}\n\n설명:\n{plan['description_full']}\n\n대본:\n" + "\n".join(L))
    print("   →", os.path.join(folder, "video.mp4"))
    if not a.mock:
        used = load_used(); used.append(dict(date=stamp, title=n["title"], link=n["link"]))
        json.dump(used[-500:], open(USED, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    if not a.no_upload and not a.mock:
        print("6) 유튜브 업로드 중..."); upload(folder)

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["run", "voices", "auth", "upload"])
    ap.add_argument("folder", nargs="?")
    ap.add_argument("--mock", action="store_true")
    ap.add_argument("--no-upload", action="store_true")
    a = ap.parse_args()
    if a.cmd == "run": run(a)
    elif a.cmd == "voices": list_voices()
    elif a.cmd == "auth": auth()
    elif a.cmd == "upload": upload(a.folder or sys.exit("폴더를 지정하세요"))
