# 퀴즈 쇼츠 생성기

문제은행(`tool/bank.json`)에서 문제를 골라 유튜브 쇼츠/틱톡용 퀴즈 영상(배경음·효과음 포함)을 자동으로 만듭니다.

## 준비
- Python 3, ffmpeg
- `pip install numpy pillow fonttools requests`

## 사용법
```bash
cd tool
python quiz.py shorts --count 3      # 쇼츠: 문제 1개씩, 26초
python quiz.py tiktok --count 10     # 틱톡: 10문제 연속(약 73초), 마지막에 점수 묻기
python quiz.py shorts --ids M4,G3    # 특정 문제 지정
python quiz.py list                  # 문제은행.md 갱신, 남은 문제 수 확인
```
옵션: `--reuse` 이미 쓴 문제 허용, `--dry` 사용 기록 안 남김, `--seed N` 배경음 고정

- 결과물은 `output/`에 저장됩니다 (영상 + 제목/설명/고정 댓글용 정답 `.txt`).
- 사용한 문제는 `tool/used.json`에 기록되어 다음 영상에서 중복되지 않습니다.
- 문제 추가는 `tool/bank.json`에 같은 형식으로 넣으면 됩니다.

## 상식 TOP 영상 (틱톡용, 약 73초)
```bash
cd tool
python facts.py                 # 1%만 아는 충격 사실 TOP 7 (7위부터 1위까지 거꾸로 공개)
python facts.py --ids S3,S13    # 특정 사실 지정
```
- 사실 목록: `tool/facts.json` (wow 점수가 높은 사실이 1위로 배치됨, 같은 topic은 한 영상에 하나만)
- 사용 기록: `tool/facts_used.json`

## 리듬 쇼츠 (저작권 만료곡 멜로디, 1분 이상)
```bash
cd tool
python music.py ball     # 반짝반짝 작은 별: 블록 위 공 튀기기
python music.py piano    # 환희의 송가: 떨어지는 음표 + 피아노
python music.py circle   # 징글벨: 원 안에서 튕기며 선 무늬 그리기
python music.py all
```
- 최신 곡(K팝 등)은 멜로디만 따라 해도 저작권 침해라 넣지 않습니다. 곡 추가는 `SONGS`에 저작권이 끝난 곡만.

## 뉴스 쇼츠 자동화 (매일 1편, 업로드까지)
```bash
cd tool
python news.py run --mock       # API 키 없이 영상 모양만 확인
python news.py voices           # Typecast 목소리 목록 → TYPECAST_VOICE_ID 고르기
python news.py run --no-upload  # 실제 생성, 업로드는 안 함 (output/news_날짜/ 에 저장)
python news.py run              # 1~6단계 전부
```
흐름: ① 구글 뉴스 주요 헤드라인 수집 → ② GPT가 가장 화제인 뉴스를 골라 30초 대본(8문장) + 이미지 프롬프트 작성
→ ③ GPT 이미지 8장 → ④ Typecast 음성 (문장별, 자막 타이밍 정확) → ⑤ 이미지 줌/패닝 + 자막 합성 → ⑥ 유튜브 업로드

필요한 키 (`export` 하거나 GitHub 저장소 Settings → Secrets and variables → Actions 에 등록):

| 이름 | 어디서 |
|---|---|
| `OPENAI_API_KEY` | platform.openai.com → API keys (이미지 모델은 조직 인증이 필요할 수 있음) |
| `TYPECAST_API_KEY` | typecast.ai API 콘솔 |
| `TYPECAST_VOICE_ID` | `python news.py voices` 결과의 `tc_...` |
| `YT_CLIENT_ID`, `YT_CLIENT_SECRET` | Google Cloud 콘솔 → YouTube Data API v3 사용 설정 → OAuth 클라이언트(데스크톱 앱) |
| `YT_REFRESH_TOKEN` | 위 두 값을 넣고 **내 PC에서** `python news.py auth` 실행 → 채널 계정으로 로그인 |

- 매일 자동: `.github/workflows/news-shorts.yml` (한국시간 오전 8:47). 예약 실행은 기본 브랜치(main)에 있어야 동작합니다.
- 기본은 **비공개 업로드**. 며칠 결과를 확인한 뒤 Actions 변수 `YT_PRIVACY` 를 `public` 으로 바꾸세요.
- Google Cloud OAuth 앱이 '테스트' 상태면 refresh token이 7일 뒤 만료됩니다 → '프로덕션'으로 게시해야 계속 동작.
- 미인증 API 프로젝트로 올린 영상은 구글이 강제로 비공개 처리할 수 있습니다(API 감사 신청 필요).
- 업로드 시 'AI 생성 콘텐츠' 표시(containsSyntheticMedia)를 켜고, 설명에 출처와 AI 이미지 안내를 넣습니다.

## 기타 실험 형식
- `emoji_quiz.py` 이모지 영화 퀴즈, `balance.py` 밸런스 게임, `sim.py` 공 탈출 시뮬레이션, `mascot.py` 마스코트 '일퍼'

## 채널 운영
- `channel/틱톡_채널기획.md`: 채널 이름, 바이오, 시리즈, 업로드 일정, 캡션, 해시태그, 댓글 운영, 수익화
- `channel/profile_A~C.png`: 일퍼센트 프로필 사진 3종, `channel/cover_10문제.png`: 커버 이미지

## 폰트
Black Han Sans, Jua — SIL Open Font License 1.1 (상업적 사용 가능)
배경음·효과음은 코드로 합성하므로 외부 음원 저작권 문제가 없습니다.
