// 체험용 예시 프로필입니다. 실제 사람이 아니에요.
const INTERESTS = [
  '여행', '카페투어', '맛집', '요리', '베이킹', '와인', '커피',
  '등산', '러닝', '헬스', '요가', '자전거', '수영', '캠핑',
  '독서', '영화', '드라마', '음악', '콘서트', '전시회', '사진',
  '게임', '보드게임', '반려동물', '봉사', '글쓰기', '외국어', '춤',
];

// 신분: 회사·학교 이름은 공개하지 않고, 신분과 직종(전공 계열)만 보여 줘요
const STATUS = {
  student: { l: '대학생', ic: '🎓', desc: '대학교·대학원에 다니고 있어요' },
  worker: { l: '직장인', ic: '💼', desc: '회사·기관에 다니고 있어요' },
  other: { l: '그 외', ic: '🌱', desc: '취업 준비, 프리랜서, 자영업 등' },
};
const JOB_FIELDS = [
  'IT·개발', '디자인·예술', '마케팅·광고', '금융·회계', '의료·보건', '교육', '법률·공공',
  '연구·과학', '제조·기술', '미디어·엔터', '서비스·요식', '스포츠·레저', '기타',
];
const MAJOR_FIELDS = ['인문', '사회', '경영·경제', '자연과학', '공학', '의약', '교육', '예체능', '기타'];
// 개인 메일은 학교·회사 인증에 쓸 수 없어요
const FREE_MAIL = [
  'gmail.com', 'naver.com', 'daum.net', 'hanmail.net', 'kakao.com', 'nate.com', 'outlook.com', 'hotmail.com',
  'live.com', 'icloud.com', 'me.com', 'yahoo.com', 'yahoo.co.kr', 'proton.me', 'protonmail.com',
];

const REGIONS = [
  '서울 강남구', '서울 마포구', '서울 성동구', '서울 송파구', '서울 종로구', '서울 영등포구',
  '경기 성남시', '경기 수원시', '경기 고양시', '인천 연수구',
  '부산 해운대구', '대구 수성구', '대전 유성구', '광주 서구', '제주 제주시', '기타 지역',
];
// 지역 중심 좌표(위도, 경도) — 서버 모드에서 대략적인 거리를 계산할 때 써요. GPS는 쓰지 않아요.
const REGION_COORDS = {
  '서울 강남구': [37.517, 127.047], '서울 마포구': [37.566, 126.901], '서울 성동구': [37.563, 127.037],
  '서울 송파구': [37.514, 127.106], '서울 종로구': [37.573, 126.979], '서울 영등포구': [37.526, 126.896],
  '경기 성남시': [37.420, 127.127], '경기 수원시': [37.263, 127.029], '경기 고양시': [37.658, 126.832],
  '인천 연수구': [37.410, 126.678], '부산 해운대구': [35.163, 129.164], '대구 수성구': [35.858, 128.631],
  '대전 유성구': [36.362, 127.356], '광주 서구': [35.152, 126.890], '제주 제주시': [33.500, 126.531],
};

const PROFILES = [
  { id: 'p1', name: '서연', age: 27, gender: 'F', region: '서울 마포구', dist: 3, job: 'UX 디자이너', height: 164,
    interests: ['전시회', '카페투어', '사진', '여행'], emoji: '🎨', hue: 340, likesYou: true,
    bio: '주말엔 작은 전시를 찾아다녀요. 좋아하는 걸 이야기할 때 눈이 반짝이는 사람이 좋아요.',
    prompt: { q: '요즘 빠져 있는 것', a: '필름 카메라로 동네 골목 찍기' },
    replies: ['안녕하세요! 매칭돼서 반가워요 😊', '오 저도 그거 좋아해요! 최근에 가 본 곳 중에 추천할 만한 데 있어요?', '헉 거기 저도 가 보고 싶었어요 ㅎㅎ', '이번 주말엔 시간 괜찮아요. 천천히 더 얘기해 봐요!'] },
  { id: 'p2', name: '지민', age: 29, gender: 'F', region: '서울 성동구', dist: 5, job: '마케터', height: 160,
    interests: ['러닝', '맛집', '와인', '여행'], emoji: '🏃‍♀️', hue: 18, likesYou: true,
    bio: '아침 러닝 후 마시는 커피를 제일 좋아해요. 같이 성수동 맛집 탐방하실 분!',
    prompt: { q: '나를 웃게 하는 것', a: '진지한 얼굴로 하는 썰렁한 농담' },
    replies: ['반가워요! 프로필 보고 웃었어요 ㅋㅋ', '러닝은 주로 어디서 하세요? 저는 서울숲이요!', '좋아요, 언제 한번 같이 뛰어요 🏃‍♀️'] },
  { id: 'p3', name: '하은', age: 25, gender: 'F', region: '경기 성남시', dist: 12, job: '간호사', height: 167,
    interests: ['반려동물', '드라마', '베이킹', '요가'], emoji: '🐶', hue: 200, likesYou: false,
    bio: '강아지 두부랑 살고 있어요. 쉬는 날엔 쿠키 굽고 드라마 정주행해요.',
    prompt: { q: '완벽한 주말', a: '두부 산책 → 브런치 → 낮잠' },
    replies: ['안녕하세요 :)'] },
  { id: 'p4', name: '유나', age: 31, gender: 'F', region: '서울 강남구', dist: 8, job: '변호사', height: 162,
    interests: ['독서', '와인', '영화', '음악'], emoji: '📚', hue: 260, likesYou: true,
    bio: '바쁘게 살지만 대화는 천천히 하는 편이에요. 책 추천 주고받을 사람 찾아요.',
    prompt: { q: '인생 책', a: '「아무튼, 산」 — 읽고 나서 등산을 시작했어요' },
    replies: ['안녕하세요, 반갑습니다 😊', '요즘 읽고 있는 책 있으세요?', '오 그 책 궁금했어요. 다 읽으면 얘기해 주세요!'] },
  { id: 'p5', name: '소희', age: 26, gender: 'F', region: '부산 해운대구', dist: 320, job: '바리스타', height: 158,
    interests: ['커피', '수영', '음악', '사진'], emoji: '☕', hue: 30, likesYou: true,
    bio: '바다 앞 카페에서 일해요. 라떼아트 하나는 자신 있어요!',
    prompt: { q: '나만의 소확행', a: '퇴근길 바다 노을' },
    replies: ['반가워요! 부산 오시면 커피 한 잔 대접할게요 ☕', '바다 좋아하세요?'] },
  { id: 'p6', name: '예린', age: 28, gender: 'F', region: '서울 종로구', dist: 4, job: '초등학교 교사', height: 163,
    interests: ['등산', '봉사', '보드게임', '여행'], emoji: '⛰️', hue: 140, likesYou: false,
    bio: '북한산 단골이에요. 아이들과 지내다 보니 잘 웃는 사람이 좋더라고요.',
    prompt: { q: '최근 도전한 것', a: '지리산 종주 성공!' },
    replies: ['안녕하세요!'] },
  { id: 'p7', name: '다인', age: 30, gender: 'F', region: '경기 수원시', dist: 25, job: '연구원', height: 166,
    interests: ['게임', '영화', '요리', '외국어'], emoji: '🎮', hue: 220, likesYou: true,
    bio: '퇴근 후 게임 한 판, 주말엔 새로운 요리 도전. 같이 협동 게임 하실 분 환영해요.',
    prompt: { q: '자신 있는 요리', a: '토마토 스튜 (진짜 맛있어요)' },
    replies: ['오 반가워요! 무슨 게임 하세요? 🎮', '저 요즘 협동 게임 같이 할 사람 찾고 있었어요 ㅋㅋ', '좋아요! 주말에 한 판 해요'] },
  { id: 'p8', name: '채원', age: 24, gender: 'F', region: '대전 유성구', dist: 140, job: '생명과학 석사과정', height: 161,
    interests: ['춤', '콘서트', '음악', '카페투어'], emoji: '🎧', hue: 300, likesYou: false,
    bio: '공연 보러 서울 자주 올라가요. 좋아하는 노래 공유해요!',
    prompt: { q: '요즘 플레이리스트 1번', a: '비 오는 날 듣는 재즈' },
    replies: ['안녕하세요~'] },

  { id: 'p9', name: '수아', age: 22, gender: 'F', region: '서울 성동구', dist: 6, job: '경영학과 3학년', height: 163,
    interests: ['카페투어', '여행', '콘서트', '베이킹'], emoji: '🎒', hue: 50, likesYou: true,
    bio: '시험 끝나면 무조건 여행 가는 사람이에요. 디저트 맛집 리스트가 엄청 길어요!',
    prompt: { q: '요즘 빠져 있는 것', a: '휘낭시에 굽기' },
    replies: ['안녕하세요! 반가워요 😆', '혹시 학생이세요? 저는 요즘 기말고사 기간이라 정신없어요 ㅠㅠ', '시험 끝나면 카페 투어 가요!'] },
  { id: 'p10', name: '나연', age: 27, gender: 'F', region: '서울 영등포구', dist: 7, job: '공무원 시험 준비 중', height: 159,
    interests: ['독서', '요가', '드라마', '커피'], emoji: '📝', hue: 160, likesYou: true,
    bio: '내년 합격을 목표로 열심히 달리는 중이에요. 쉬는 날엔 요가하고 드라마 한 편이요.',
    prompt: { q: '나를 웃게 하는 것', a: '스터디 끝나고 먹는 떡볶이' },
    replies: ['안녕하세요 :) 반가워요', '요즘 공부하느라 바쁘지만 대화는 천천히 할게요!', '응원해 주셔서 고마워요 ㅎㅎ'] },

  { id: 'm1', name: '도윤', age: 29, gender: 'M', region: '서울 마포구', dist: 2, job: '백엔드 개발자', height: 178,
    interests: ['커피', '자전거', '영화', '사진'], emoji: '🚲', hue: 210, likesYou: true,
    bio: '한강 따라 자전거 타는 걸 좋아해요. 대화가 편한 사람이 되고 싶어요.',
    prompt: { q: '요즘 빠져 있는 것', a: '핸드드립 원두 고르기' },
    replies: ['안녕하세요! 매칭돼서 반가워요 🙂', '저도 그거 좋아해요. 주로 어디로 가세요?', '오 거기 좋죠! 다음에 추천 하나 해 드릴게요'] },
  { id: 'm2', name: '준호', age: 31, gender: 'M', region: '서울 송파구', dist: 9, job: '회계사', height: 181,
    interests: ['헬스', '맛집', '여행', '와인'], emoji: '✈️', hue: 190, likesYou: true,
    bio: '1년에 한 번은 꼭 새로운 나라에 가요. 다음 여행지 같이 고민해 주실 분?',
    prompt: { q: '가장 기억에 남는 여행', a: '포르투에서 본 노을' },
    replies: ['반갑습니다! 😄', '여행 좋아하세요? 최근에 어디 다녀오셨어요?', '와 부럽네요. 저도 거기 가 보고 싶어요'] },
  { id: 'm3', name: '민재', age: 27, gender: 'M', region: '서울 성동구', dist: 6, job: '셰프', height: 175,
    interests: ['요리', '맛집', '캠핑', '음악'], emoji: '🍳', hue: 25, likesYou: false,
    bio: '레스토랑에서 일해요. 쉬는 날엔 캠핑 가서 장작불 요리해요.',
    prompt: { q: '자신 있는 요리', a: '캠핑 바비큐는 누구보다 잘해요' },
    replies: ['안녕하세요!'] },
  { id: 'm4', name: '현우', age: 33, gender: 'M', region: '경기 고양시', dist: 18, job: '소방관', height: 183,
    interests: ['등산', '러닝', '반려동물', '봉사'], emoji: '🐕', hue: 10, likesYou: true,
    bio: '진돗개 백구와 산책하는 게 일상이에요. 듬직하다는 말 자주 들어요.',
    prompt: { q: '나를 한 단어로', a: '든든함' },
    replies: ['안녕하세요, 반가워요!', '반려동물 좋아하세요? 백구 사진 보여드리고 싶네요 ㅎㅎ', '다음에 같이 산책해요 🐕'] },
  { id: 'm5', name: '시우', age: 26, gender: 'M', region: '서울 종로구', dist: 4, job: '프리랜서 일러스트레이터', height: 172,
    interests: ['전시회', '독서', '글쓰기', '카페투어'], emoji: '✏️', hue: 280, likesYou: true,
    bio: '작은 동네 서점과 조용한 카페를 좋아해요. 그림 그려 드릴 수 있어요!',
    prompt: { q: '최근 감동받은 것', a: '서촌 작은 갤러리의 판화전' },
    replies: ['반가워요 :) 프로필 분위기가 좋네요', '요즘 가 본 전시 중에 좋았던 거 있어요?', '오 메모해 둘게요! 고마워요'] },
  { id: 'm6', name: '태민', age: 30, gender: 'M', region: '인천 연수구', dist: 30, job: '항공 정비사', height: 177,
    interests: ['수영', '게임', '영화', '여행'], emoji: '🛫', hue: 230, likesYou: false,
    bio: '비행기 고치는 사람이에요. 비행기 얘기 시작하면 멈추지 않으니 주의!',
    prompt: { q: '내 숨은 재능', a: '종이비행기 멀리 날리기' },
    replies: ['안녕하세요!'] },
  { id: 'm7', name: '건우', age: 28, gender: 'M', region: '서울 영등포구', dist: 7, job: '프리랜서 음악 프로듀서', height: 180,
    interests: ['음악', '콘서트', '와인', '보드게임'], emoji: '🎹', hue: 320, likesYou: true,
    bio: '작업실에서 곡 쓰고 있어요. 좋아하는 노래로 그 사람을 알 수 있다고 생각해요.',
    prompt: { q: '요즘 플레이리스트 1번', a: '오래된 시티팝' },
    replies: ['반가워요 🎶', '요즘 자주 듣는 노래 있어요?', '오 취향 좋네요! 저도 플레이리스트 하나 보내 드릴게요'] },
  { id: 'm8', name: '지훈', age: 32, gender: 'M', region: '제주 제주시', dist: 450, job: '서핑숍 운영', height: 179,
    interests: ['수영', '캠핑', '요가', '사진'], emoji: '🏄', hue: 175, likesYou: true,
    bio: '제주에서 서핑 가르쳐요. 파도 없는 날엔 오름에 올라요.',
    prompt: { q: '완벽한 주말', a: '아침 서핑 → 낮잠 → 노을 캠핑' },
    replies: ['안녕하세요! 제주에서 인사드려요 🌊', '서핑 해 보셨어요? 오시면 알려 드릴게요'] },
  { id: 'm9', name: '은호', age: 23, gender: 'M', region: '서울 성동구', dist: 5, job: '컴퓨터공학과 4학년', height: 176,
    interests: ['게임', '보드게임', '러닝', '영화'], emoji: '💻', hue: 250, likesYou: true,
    bio: '졸업 작품 만드는 중이에요. 보드게임 카페 가면 설명서 읽어 주는 담당이에요.',
    prompt: { q: '내 숨은 재능', a: '처음 하는 보드게임도 첫판에 이기기' },
    replies: ['반가워요! 😄', '혹시 보드게임 좋아하세요?', '좋아요, 시험 끝나고 한 판 해요!'] },
  { id: 'm10', name: '재윤', age: 21, gender: 'M', region: '경기 고양시', dist: 16, job: '실용음악과 2학년', height: 174,
    interests: ['음악', '콘서트', '춤', '사진'], emoji: '🎸', hue: 0, likesYou: false,
    bio: '기타 치고 노래 만드는 학생이에요. 버스킹 하러 자주 나가요.',
    prompt: { q: '요즘 플레이리스트 1번', a: '제가 만든 데모곡 (비밀)' },
    replies: ['안녕하세요!'] },
];

const GENERIC_REPLIES = [
  '그렇군요 ㅎㅎ 더 얘기해 주세요!',
  '오 재밌네요 😊',
  '저도 비슷한 생각이에요!',
  '좋아요, 천천히 알아가요 :)',
];

// 신분 · 직종(전공 계열) · 인증 여부 · (비공개) 소속 메일 도메인
// orgDomain은 화면에 보이지 않고 '같은 회사·학교 사람 안 보이기'에만 쓰여요
const PROFILE_META = {
  p1: ['worker', '디자인·예술', true, 'hanbit-tech.co.kr'], p2: ['worker', '마케팅·광고', true], p3: ['worker', '의료·보건', true],
  p4: ['worker', '법률·공공', false], p5: ['worker', '서비스·요식', false], p6: ['worker', '교육', true],
  p7: ['worker', '연구·과학', true], p8: ['student', '자연과학', true, 'hankook.ac.kr'], p9: ['student', '경영·경제', true, 'hankook.ac.kr'],
  p10: ['other', '법률·공공', false],
  m1: ['worker', 'IT·개발', true, 'hanbit-tech.co.kr'], m2: ['worker', '금융·회계', true], m3: ['worker', '서비스·요식', false],
  m4: ['worker', '법률·공공', true], m5: ['other', '디자인·예술', false], m6: ['worker', '제조·기술', true],
  m7: ['other', '미디어·엔터', false], m8: ['other', '스포츠·레저', false], m9: ['student', '공학', true, 'hankook.ac.kr'],
  m10: ['student', '예체능', false],
};
// 같은 회사·학교 사람을 만나도 괜찮다고 했는지 (적혀 있지 않으면 괜찮다고 본 것)
const SAME_ORG_OK = { p9: false, m1: false };
PROFILES.forEach(p => {
  const [status, field, verified, orgDomain] = PROFILE_META[p.id];
  Object.assign(p, { status, field, verified, orgDomain: orgDomain || null, sameOrgOk: SAME_ORG_OK[p.id] !== false });
});
