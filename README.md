# 퀴즈 쇼츠 생성기

문제은행(`tool/bank.json`)에서 문제를 골라 유튜브 쇼츠/틱톡용 퀴즈 영상(배경음·효과음 포함)을 자동으로 만듭니다.

## 준비
- Python 3, ffmpeg
- `pip install numpy pillow fonttools`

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

## 기타 실험 형식
- `emoji_quiz.py` 이모지 영화 퀴즈, `balance.py` 밸런스 게임, `sim.py` 공 탈출 시뮬레이션, `mascot.py` 마스코트 '일퍼'

## 채널 운영
- `channel/틱톡_채널기획.md`: 채널 이름, 바이오, 시리즈, 업로드 일정, 캡션, 해시태그, 댓글 운영, 수익화
- `channel/profile_A~C.png`: 일퍼센트 프로필 사진 3종, `channel/cover_10문제.png`: 커버 이미지

## 폰트
Black Han Sans, Jua — SIL Open Font License 1.1 (상업적 사용 가능)
배경음·효과음은 코드로 합성하므로 외부 음원 저작권 문제가 없습니다.
