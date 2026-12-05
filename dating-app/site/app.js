'use strict';
/* 설렘 — 소개팅 웹앱 프로토타입. 모든 데이터는 이 브라우저에만 저장돼요. */

const STORE_KEY = 'seollem:v1';
const MIN_AGE = 19;
const $app = document.getElementById('app');

/* ---------------- 저장소 ---------------- */
function defaultState() {
  return {
    user: null,
    swiped: {},          // id -> 'like' | 'pass'
    matches: {},         // id -> { at, unread }
    messages: {},        // id -> [{ from: 'me'|'them', text, at }]
    blocked: [],
    reports: [],
    filters: { ageMin: 19, ageMax: 45, maxDist: 100, status: 'all', verifiedOnly: false },
    settings: { notify: true, theme: 'system' },
    lastPass: null,
    tipClosed: false,
    draft: null,         // 가입 중 입력값
  };
}
function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const s = Object.assign(defaultState(), JSON.parse(raw));
    s.filters = Object.assign(defaultState().filters, s.filters);
    // 신분 기능이 생기기 전에 가입한 사람
    if (s.user && !s.user.status) Object.assign(s.user, { status: 'worker', field: '기타', verified: null, avoidKnown: true });
    if (s.draft && !('status' in s.draft)) Object.assign(s.draft, { status: '', field: '', verified: null, avoidKnown: null });
    return s;
  } catch { return null; }
}
let state = load() || defaultState();
let storageWarned = false;
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
  catch {
    if (!storageWarned) { storageWarned = true; toast('저장 공간이 부족해요. 사진 수를 줄여 주세요.'); }
  }
}

/* ---------------- 유틸 ---------------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const byId = id => PROFILES.find(p => p.id === id);
const isBlocked = id => state.blocked.includes(id);
const sharedInterests = p => (state.user ? p.interests.filter(i => state.user.interests.includes(i)) : []);
function calcAge(birth) {
  if (!birth) return null;
  const b = new Date(birth + 'T00:00:00');
  if (isNaN(b)) return null;
  const now = new Date();
  let age = now.getFullYear() - b.getFullYear();
  const m = now.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < b.getDate())) age--;
  return age;
}
function distText(km) { return km < 1 ? '1km 이내' : km >= 100 ? `${Math.round(km / 10) * 10}km` : `${km}km`; }
function timeText(ts) {
  const d = new Date(ts), now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
}
function avatarStyle(p) { return `background: linear-gradient(135deg, hsl(${p.hue} 75% 72%), hsl(${(p.hue + 40) % 360} 70% 58%));`; }
function avatar(p, cls = '') {
  const photo = p.photos && p.photos[0];
  return `<div class="av-c ${cls}" style="${avatarStyle(p)}" aria-hidden="true">${photo ? `<img src="${photo}" alt="">` : esc(p.emoji)}</div>`;
}
function meAsProfile() {
  const u = state.user;
  return { ...u, emoji: u.gender === 'M' ? '🙂' : u.gender === 'F' ? '😊' : '🙂', hue: 345 };
}
const ICON = {
  sliders: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg>',
  gear: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
};
// 받침에 따라 을/를, 은/는 을 골라 줘요
function josa(word, pair) {
  const [a, b] = pair.split('/');
  const c = String(word).trim().slice(-1).charCodeAt(0);
  if (c < 0xac00 || c > 0xd7a3) return word + a;
  return word + ((c - 0xac00) % 28 ? a : b);
}
function fieldLabel(st) { return st === 'student' ? '전공 계열' : st === 'worker' ? '직종' : '활동 분야'; }
function fieldOptions(st) { return st === 'student' ? MAJOR_FIELDS : JOB_FIELDS; }
function jobLabel(st) {
  if (st === 'student') return { l: '학과·학년', ph: '예: 경영학과 3학년' };
  if (st === 'worker') return { l: '직업', ph: '예: 백엔드 개발자, 간호사' };
  return { l: '지금 하는 일', ph: '예: 프리랜서 디자이너, 취업 준비 중' };
}
function verifiedLabel(st) { return st === 'student' ? '대학생 인증' : '직장인 인증'; }
// 신분·인증·직종 배지 (회사·학교 이름은 보여 주지 않아요)
function badges(p, cls = '') {
  const st = STATUS[p.status];
  if (!st) return '';
  return `<div class="badges ${cls}">
    ${p.verified ? `<span class="pill ok" title="학교·회사 메일로 인증했어요">✓ ${verifiedLabel(p.status)}</span>`
      : p.status !== 'other' ? `<span class="pill">${st.ic} ${st.l}</span>` : ''}
    <span class="pill">${esc(p.field)}</span></div>`;
}
const vcheck = p => (p.verified ? ' <span class="vcheck" title="인증된 사용자" aria-label="인증됨">✓</span>' : '');
function genderLabel(g) { return { M: '남성', F: '여성', X: '기타' }[g] || ''; }

/* ---------------- 토스트 ---------------- */
let toastTimer, toastAt = 0;
function toast(msg, action) {
  toastAt = Date.now();
  let wrap = document.querySelector('.toast-wrap');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'toast-wrap';
    wrap.setAttribute('role', 'status');
    wrap.setAttribute('aria-live', 'polite');
    document.body.appendChild(wrap);
  }
  wrap.innerHTML = `<div class="toast"><span>${esc(msg)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}</div>`;
  if (action) wrap.querySelector('button').onclick = () => { wrap.innerHTML = ''; action.run(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { wrap.innerHTML = ''; }, action ? 5000 : 2600);
}

/* ---------------- 시트 / 대화상자 ---------------- */
function openSheet(html, { center = false, label = '', onClose } = {}) {
  closeSheet();
  clearToast();
  const prevFocus = document.activeElement;
  const ov = document.createElement('div');
  ov.className = 'overlay' + (center ? ' center' : '');
  ov.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(label)}">${center ? '' : '<div class="sheet-grip"></div>'}${html}</div>`;
  ov.addEventListener('click', e => { if (e.target === ov) closeSheet(); });
  ov._onClose = () => { onClose && onClose(); prevFocus && prevFocus.focus && prevFocus.focus(); };
  document.body.appendChild(ov);
  document.body.style.overflow = 'hidden';
  const first = ov.querySelector('[autofocus], button, input, textarea, select, a[href]');
  first && first.focus();
  return ov.querySelector('.sheet');
}
function closeSheet() {
  const ov = document.querySelector('.overlay');
  if (!ov) return;
  ov.remove();
  document.body.style.overflow = '';
  ov._onClose && ov._onClose();
}
function confirmDialog({ title, body = '', ok = '확인', cancel = '취소', danger = false, safeFirst = false }) {
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (done) return; done = true; closeSheet(); resolve(v); };
    const el = openSheet(`
      <h2>${esc(title)}</h2>${body ? `<p style="color:var(--muted);margin:0">${body}</p>` : ''}
      <div class="sheet-actions row">
        <button class="btn ${safeFirst ? 'btn-primary' : 'btn-ghost'}" data-v="0" type="button">${esc(cancel)}</button>
        <button class="btn ${danger ? 'btn-danger' : safeFirst ? 'btn-ghost' : 'btn-primary'}" data-v="1" type="button" ${danger ? 'style="border-color:var(--danger)"' : ''}>${esc(ok)}</button>
      </div>`, { center: true, label: title, onClose: () => finish(false) });
    el.querySelectorAll('[data-v]').forEach(b => b.onclick = () => finish(b.dataset.v === '1'));
  });
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.querySelector('.overlay')) { e.preventDefault(); closeSheet(); }
});

/* ---------------- 테마 ---------------- */
function applyTheme() {
  const t = state.settings.theme;
  if (t === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
}

/* ---------------- 라우터 ---------------- */
const APP_PAGES = ['discover', 'matches', 'chat', 'profile', 'edit', 'settings'];
function go(path) { location.hash = '#/' + path; }
// 화면 이동 직후에 띄운 알림(예: '저장했어요')은 지우지 않아요
function clearToast(force = true) { if (!force && Date.now() - toastAt < 500) return; const w = document.querySelector('.toast-wrap'); if (w) w.innerHTML = ''; clearTimeout(toastTimer); }
function route() {
  closeSheet();
  clearToast(false);
  clearTimeout(replyTimer);
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  const page = parts[0] || '';
  const arg = decodeURIComponent(parts[1] || '');
  document.onkeydown = null;
  if (APP_PAGES.includes(page) && !state.user) { go('signup'); return; }
  if (page === 'signup' && state.user) { go('discover'); return; }
  document.body.classList.toggle('in-app', APP_PAGES.includes(page) || page === 'signup');
  window.scrollTo(0, 0);
  switch (page) {
    case '': return renderLanding();
    case 'terms': return renderDoc('terms');
    case 'privacy': return renderDoc('privacy');
    case 'signup': return renderSignup();
    case 'discover': return renderDiscover();
    case 'matches': return renderMatches();
    case 'chat': return renderChat(arg);
    case 'profile': return renderProfile();
    case 'edit': return renderEdit();
    case 'settings': return renderSettings();
    default: return renderNotFound();
  }
}
window.addEventListener('hashchange', route);
// 다른 탭에서 가입·탈퇴하면 이 탭도 맞춰서 갱신
window.addEventListener('storage', e => {
  if (e.key !== STORE_KEY) return;
  state = load() || defaultState();
  applyTheme();
  if (!location.hash.startsWith('#/chat/') && !location.hash.startsWith('#/edit') && !location.hash.startsWith('#/signup')) route();
});

function setTitle(t) { document.title = t ? `${t} · 설렘` : '설렘 — 천천히, 진심으로'; }

/* ---------------- 공통 레이아웃 ---------------- */
function unreadTotal() {
  return Object.entries(state.matches).reduce((n, [id, m]) => n + (isBlocked(id) ? 0 : (m.unread || 0)), 0);
}
function newMatchCount() {
  return Object.keys(state.matches).filter(id => !isBlocked(id) && !state.matches[id].seen && !(state.messages[id] || []).length).length;
}
function tabbar(active) {
  const badgeN = unreadTotal() + newMatchCount();
  const tab = (key, icon, label, extra = '') =>
    `<a href="#/${key}" ${active === key ? 'aria-current="page"' : ''}><span class="ti" aria-hidden="true">${icon}</span>${label}${extra}</a>`;
  return `<nav class="tabbar" aria-label="주요 메뉴">
    ${tab('discover', '💗', '둘러보기')}
    ${tab('matches', '💬', '매칭·대화', badgeN ? `<span class="badge" aria-label="새 소식 ${badgeN}개">${badgeN > 99 ? '99+' : badgeN}</span>` : '')}
    ${tab('profile', '👤', '내 프로필')}
  </nav>`;
}
function shell({ title, right = '', body, active, back }) {
  $app.innerHTML = `<div class="app">
    <header class="topbar">
      ${back ? `<button class="icon-btn" type="button" data-back aria-label="뒤로 가기">←</button>` : ''}
      ${title ? `<h1>${title}</h1>` : `<a class="logo" href="#/" aria-label="설렘 홈">설렘<span aria-hidden="true"> 💗</span></a>`}
      ${right}
    </header>
    <main class="content ${active ? '' : 'no-nav'}" id="main">${body}</main>
    ${active ? tabbar(active) : ''}
  </div>`;
  const b = $app.querySelector('[data-back]');
  if (b) b.onclick = () => (typeof back === 'string' ? go(back) : history.back());
}

/* ================= 랜딩 ================= */
function renderLanding() {
  setTitle('');
  const p1 = PROFILES[0], p2 = PROFILES[8];
  const started = !!state.user;
  $app.innerHTML = `<div class="landing">
    <nav class="l-nav" aria-label="사이트 메뉴">
      <a class="logo" href="#/">설렘<span aria-hidden="true"> 💗</span></a>
      <a class="btn btn-primary" href="#/${started ? 'discover' : 'signup'}">${started ? '앱 열기' : '시작하기'}</a>
    </nav>
    <main>
      <section class="hero">
        <div>
          <h1>천천히, 진심으로.<br><em>통하는 사람</em>을 만나요</h1>
          <p>관심사가 겹치는 사람을 먼저 소개해 드려요. 서로 좋아요를 눌러야만 대화가 열려서, 원하지 않는 메시지에 시달리지 않아요.</p>
          <div class="hero-cta">
            <a class="btn btn-primary" href="#/${started ? 'discover' : 'signup'}">${started ? '이어서 둘러보기' : '무료로 시작하기'}</a>
            <a class="btn btn-ghost" href="#how">어떻게 만나나요?</a>
          </div>
          <p class="hero-note">만 19세 이상 · 대학생·직장인 인증 · 체험판은 예시 프로필로 동작해요</p>
        </div>
        <div class="phone" aria-hidden="true">
          <div class="mini-card" style="${avatarStyle(p1)}">
            <div class="face">${p1.emoji}</div>
            <div class="cap"><span class="pill ok" style="font-size:11px">✓ 직장인 인증</span><br><strong style="font-size:20px">${p1.name} ${p1.age}</strong><br><small>${p1.region} · 공통 관심사 2개</small></div>
          </div>
          <div class="mini-actions"><span>✕</span><span style="color:var(--primary)">♥</span></div>
        </div>
      </section>

      <section class="section" id="how">
        <h2>이렇게 만나요</h2>
        <div class="grid-3">
          <div class="feature"><span class="step-no">1</span><h3>나를 소개해요</h3><p>관심사와 짧은 소개만 쓰면 돼요. 사진은 나중에 올려도 괜찮아요.</p></div>
          <div class="feature"><span class="step-no">2</span><h3>마음에 들면 좋아요</h3><p>오른쪽으로 넘기면 좋아요, 왼쪽은 패스. 실수로 넘겨도 되돌릴 수 있어요.</p></div>
          <div class="feature"><span class="step-no">3</span><h3>서로 좋아요면 대화</h3><p>공통 관심사로 첫 마디를 추천해 드려서 어색하지 않아요.</p></div>
        </div>
      </section>

      <section class="section">
        <h2>대학생도, 직장인도 믿고 만나요</h2>
        <div class="grid-3">
          <div class="feature"><div class="ic" aria-hidden="true">🎓</div><h3>학교·회사 메일 인증</h3><p>학교·회사 메일로 인증하면 ✓ 배지가 붙어요. '인증된 사람만 보기'로 골라 볼 수도 있어요.</p></div>
          <div class="feature"><div class="ic" aria-hidden="true">🙈</div><h3>같은 회사·학교는 내가 정해요</h3><p>같은 회사·학교 사람을 만나도 괜찮은지 직접 골라요. 둘 중 한 명이라도 원하지 않으면 서로 보이지 않아요.</p></div>
          <div class="feature"><div class="ic" aria-hidden="true">🔒</div><h3>소속은 비공개</h3><p>회사·학교 이름은 공개하지 않아요. 대학생·직장인 여부와 직종(전공 계열)만 보여요.</p></div>
        </div>
      </section>

      <section class="section">
        <h2>안심하고 만나요</h2>
        <div class="grid-3">
          <div class="feature"><div class="ic" aria-hidden="true">🛡️</div><h3>신고·차단은 바로</h3><p>프로필과 대화창 어디서든 두 번만 누르면 신고하거나 차단할 수 있어요. 차단하면 서로 보이지 않아요.</p></div>
          <div class="feature"><div class="ic" aria-hidden="true">💸</div><h3>사기 예방 알림</h3><p>전화번호·계좌·송금 이야기가 담긴 메시지는 보내기 전에 한 번 더 알려 드려요.</p></div>
          <div class="feature"><div class="ic" aria-hidden="true">📍</div><h3>대략적인 거리만</h3><p>정확한 위치는 저장하지 않아요. 시·구 단위와 대략적인 거리만 보여 줘요.</p></div>
        </div>
      </section>

      <section class="section">
        <h2>자주 묻는 질문</h2>
        <div class="faq">
          <details><summary>무료인가요?</summary><p>둘러보기, 매칭, 대화 등 기본 기능은 모두 무료예요. 신고·차단 같은 안전 기능은 앞으로도 절대 유료로 만들지 않아요.</p></details>
          <details><summary>상대가 나를 좋아요 했는지 알 수 있나요?</summary><p>서로 좋아요를 눌렀을 때만 알 수 있어요. 한쪽만 좋아요를 누른 경우에는 상대에게 알려지지 않아요.</p></details>
          <details><summary>실수로 패스했어요.</summary><p>둘러보기 화면의 '되돌리기' 버튼으로 바로 직전에 패스한 사람을 다시 볼 수 있어요.</p></details>
          <details><summary>불쾌한 메시지를 받았어요.</summary><p>대화창 오른쪽 위 메뉴(⋯)에서 신고하면 그 사람은 자동으로 차단돼요. 운영팀이 내용을 확인해 조치해요.</p></details>
          <details><summary>회사나 학교 이름이 공개되나요?</summary><p>아니요. 인증할 때만 메일을 확인하고, 다른 사람에게는 '대학생 인증', '직장인 인증' 배지와 직종(전공 계열)만 보여요. 메일 주소도 인증 후에 지워요.</p></details>
          <details><summary>인증을 꼭 해야 하나요?</summary><p>아니요, 선택이에요. 다만 인증하면 '인증된 사람만 보기'를 켠 분에게도 보이고, 같은 회사·학교 사람을 만날지 피할지 고를 수 있어요. 프리랜서·자영업·취업 준비 중인 분은 정식 버전에서 다른 방법으로 인증할 수 있어요.</p></details>
          <details><summary>내 정보는 어디에 저장되나요?</summary><p>지금 체험판은 입력한 모든 정보가 이 기기의 브라우저에만 저장되고 어디에도 전송되지 않아요. 설정에서 언제든 모두 지울 수 있어요.</p></details>
        </div>
      </section>

      <section class="cta-band">
        <h2>오늘, 설레는 한 사람</h2>
        <p style="color:var(--muted)">가입은 1분이면 끝나요.</p>
        <a class="btn btn-primary" href="#/${started ? 'discover' : 'signup'}">${started ? '앱 열기' : '시작하기'}</a>
      </section>
    </main>
    <footer class="footer">
      <span>© 2026 설렘 (프로토타입)</span>
      <span><a href="#/terms">이용약관</a> · <a href="#/privacy">개인정보 처리방침</a></span>
    </footer>
  </div>`;
  // 페이지 안 앵커가 해시 라우터와 부딪히지 않게 처리
  $app.querySelector('a[href="#how"]').onclick = e => { e.preventDefault(); document.getElementById('how').scrollIntoView({ behavior: 'smooth' }); };
}

function renderDoc(kind) {
  const isTerms = kind === 'terms';
  setTitle(isTerms ? '이용약관' : '개인정보 처리방침');
  $app.innerHTML = `<div class="landing"><nav class="l-nav"><a class="logo" href="#/">설렘<span aria-hidden="true"> 💗</span></a><a class="btn btn-ghost" href="#/">홈으로</a></nav>
  <main class="doc-page">
    <h1>${isTerms ? '이용약관' : '개인정보 처리방침'}</h1>
    <p class="notice">프로토타입용 요약본이에요. 정식 출시 전에 법률 검토를 거친 전문으로 바뀌어요.</p>
    ${isTerms ? `
      <h3>1. 이용 자격</h3><p>만 19세 이상인 분만 이용할 수 있어요. 정식 버전에서는 본인인증을 거쳐요.</p>
      <h3>2. 금지 행위</h3><p>타인 사칭, 금전 요구, 음란물·혐오 표현, 상업적 홍보, 미성년자 관련 행위는 금지되며 위반 시 이용이 정지돼요.</p>
      <h3>3. 신고와 조치</h3><p>신고된 내용은 운영팀이 확인하며, 사안에 따라 경고·정지·영구 이용 제한을 할 수 있어요.</p>
      <h3>4. 만남에 대한 책임</h3><p>오프라인 만남은 공개된 장소에서, 주변에 일정을 알린 뒤 진행해 주세요.</p>` : `
      <h3>1. 수집하는 정보</h3><p>닉네임, 생년월일, 성별, 지역(시·구), 신분(대학생·직장인·그 외), 직종 또는 전공 계열, 직업, 키(선택), 관심사, 소개글, 사진(선택), 대화 내용. 학교·회사 메일은 인증에만 쓰고 인증 후 즉시 지우며, 메일 도메인과 인증 시각만 보관해요.</p>
      <h3>2. 저장 위치</h3><p>체험판에서는 모든 정보가 이 기기의 브라우저 저장소에만 보관되며 서버로 전송되지 않아요.</p>
      <h3>3. 삭제</h3><p>설정 → '모든 데이터 삭제'를 누르면 즉시 지워져요.</p>
      <h3>4. 위치 정보</h3><p>정확한 위치(GPS)는 수집하지 않아요.</p>`}
  </main></div>`;
}

function renderNotFound() {
  setTitle('페이지 없음');
  $app.innerHTML = `<div class="landing"><div class="empty"><div class="big" aria-hidden="true">🧭</div><h1>페이지를 찾을 수 없어요</h1><p>주소가 바뀌었거나 없는 페이지예요.</p><a class="btn btn-primary" href="#/">홈으로</a></div></div>`;
}

/* ================= 가입 ================= */
const STEPS = ['agree', 'basic', 'more', 'verify', 'interests', 'intro'];
let obStep = 0;
function draft() {
  if (!state.draft) state.draft = { agree: {}, nickname: '', birth: '', gender: '', interestedIn: '', region: '', status: '', field: '', job: '', height: '', verified: null, avoidKnown: null, interests: [], bio: '', photos: [] };
  return state.draft;
}
function stepError(step, d) {
  switch (step) {
    case 'agree':
      if (!d.agree.age) return '만 19세 이상인지 확인해 주세요.';
      if (!d.agree.terms || !d.agree.privacy) return '필수 약관에 동의해 주세요.';
      return '';
    case 'basic': {
      const n = d.nickname.trim();
      if (n.length < 2 || n.length > 10) return '닉네임은 2~10자로 입력해 주세요.';
      const age = calcAge(d.birth);
      if (age === null) return '생년월일을 입력해 주세요.';
      if (age < MIN_AGE) return `만 ${MIN_AGE}세 이상만 가입할 수 있어요.`;
      if (age > 100) return '생년월일을 다시 확인해 주세요.';
      if (!d.gender) return '성별을 선택해 주세요.';
      if (!d.interestedIn) return '만나고 싶은 상대를 선택해 주세요.';
      return '';
    }
    case 'verify':
      return d.verified && d.avoidKnown == null ? `같은 ${d.status === 'student' ? '학교' : '회사'} 사람을 만나도 괜찮은지 골라 주세요.` : '';
    case 'more':
      if (!d.status) return '지금 무엇을 하고 있는지 골라 주세요.';
      if (!d.field) return `${josa(fieldLabel(d.status), '을/를')} 선택해 주세요.`;
      if (!d.job.trim()) return `${josa(jobLabel(d.status).l, '을/를')} 입력해 주세요. (${jobLabel(d.status).ph})`;
      if (!d.region) return '사는 지역을 선택해 주세요.';
      if (d.height !== '' && (+d.height < 120 || +d.height > 230)) return '키는 120~230cm 사이로 입력해 주세요.';
      return '';
    case 'interests':
      if (d.interests.length < 3) return `관심사를 ${3 - d.interests.length}개 더 골라 주세요.`;
      return '';
    case 'intro':
      if (d.bio.trim().length < 10) return `자기소개를 ${10 - d.bio.trim().length}자 더 써 주세요.`;
      return '';
  }
  return '';
}
function renderSignup() {
  setTitle('가입하기');
  const d = draft();
  const step = STEPS[obStep];
  const pct = Math.round(((obStep + 1) / STEPS.length) * 100);
  let body = '';
  if (step === 'agree') {
    const all = d.agree.age && d.agree.terms && d.agree.privacy && d.agree.marketing;
    body = `<h2>반가워요!<br>먼저 확인해 주세요</h2><p class="lead">안전한 만남을 위해 꼭 필요한 내용이에요.</p>
      <label class="check all"><input type="checkbox" id="ag-all" ${all ? 'checked' : ''}> 모두 동의해요</label>
      <label class="check"><input type="checkbox" data-ag="age" ${d.agree.age ? 'checked' : ''}><span>[필수] 만 19세 이상이에요</span></label>
      <label class="check"><input type="checkbox" data-ag="terms" ${d.agree.terms ? 'checked' : ''}><span>[필수] 이용약관에 동의해요 <small><a href="#/terms">약관 보기</a></small></span></label>
      <label class="check"><input type="checkbox" data-ag="privacy" ${d.agree.privacy ? 'checked' : ''}><span>[필수] 개인정보 수집·이용에 동의해요 <small><a href="#/privacy">내용 보기</a></small></span></label>
      <label class="check"><input type="checkbox" data-ag="marketing" ${d.agree.marketing ? 'checked' : ''}><span>[선택] 이벤트·혜택 알림을 받을게요</span></label>`;
  } else if (step === 'basic') {
    const max = new Date(); max.setFullYear(max.getFullYear() - MIN_AGE);
    body = `<h2>기본 정보를 알려 주세요</h2><p class="lead">닉네임과 나이는 프로필에 보여요. 생년월일은 공개되지 않아요.</p>
      <div class="field"><label for="f-nick">닉네임</label><input class="input" id="f-nick" maxlength="10" autocomplete="nickname" placeholder="2~10자" value="${esc(d.nickname)}"></div>
      <div class="field"><label for="f-birth">생년월일</label><input class="input" id="f-birth" type="date" max="${max.toISOString().slice(0, 10)}" min="1925-01-01" value="${esc(d.birth)}"><div class="hint" id="age-hint">${calcAge(d.birth) !== null ? `만 ${calcAge(d.birth)}세` : '만 19세 이상만 가입할 수 있어요.'}</div></div>
      <div class="field" role="radiogroup" aria-labelledby="lb-g"><span class="label" id="lb-g">성별</span><div class="seg">
        ${[['F', '여성'], ['M', '남성'], ['X', '기타']].map(([v, l]) => `<input type="radio" name="g" id="g-${v}" value="${v}" ${d.gender === v ? 'checked' : ''}><label for="g-${v}">${l}</label>`).join('')}
      </div></div>
      <div class="field" role="radiogroup" aria-labelledby="lb-i"><span class="label" id="lb-i">만나고 싶은 상대</span><div class="seg">
        ${[['F', '여성'], ['M', '남성'], ['A', '모두']].map(([v, l]) => `<input type="radio" name="i" id="i-${v}" value="${v}" ${d.interestedIn === v ? 'checked' : ''}><label for="i-${v}">${l}</label>`).join('')}
      </div></div>`;
  } else if (step === 'more') {
    const jl = jobLabel(d.status);
    body = `<h2>지금 무엇을 하고 계세요?</h2><p class="lead">비슷한 사람을 찾는 데 써요. 회사·학교 이름은 묻지 않아요.</p>
      <div class="field" role="radiogroup" aria-labelledby="lb-st"><span class="label" id="lb-st">신분</span><div class="seg">
        ${Object.entries(STATUS).map(([v, st]) => `<input type="radio" name="st" id="st-${v}" value="${v}" ${d.status === v ? 'checked' : ''}><label for="st-${v}">${st.ic} ${st.l}</label>`).join('')}
      </div><div class="hint">${d.status ? STATUS[d.status].desc : '대학원생은 대학생을, 취업 준비·프리랜서·자영업은 \'그 외\'를 골라 주세요.'}</div></div>
      ${d.status ? `
      <div class="field"><label for="f-field">${fieldLabel(d.status)}</label><select class="input" id="f-field"><option value="">선택해 주세요</option>${fieldOptions(d.status).map(o => `<option ${d.field === o ? 'selected' : ''}>${o}</option>`).join('')}</select></div>
      <div class="field"><label for="f-job">${jl.l}</label><input class="input" id="f-job" maxlength="20" placeholder="${jl.ph}" value="${esc(d.job)}"><div class="hint">프로필에 이대로 보여요.</div></div>` : ''}
      <div class="field"><label for="f-region">사는 지역</label><select class="input" id="f-region"><option value="">선택해 주세요</option>${REGIONS.map(r => `<option ${d.region === r ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
      <div class="field"><label for="f-height">키 <span class="opt">(선택)</span></label><input class="input" id="f-height" type="number" inputmode="numeric" min="120" max="230" placeholder="cm" value="${esc(d.height)}"></div>`;
  } else if (step === 'verify') {
    const kind = d.status === 'student' ? '학교' : '회사';
    body = d.status === 'other'
      ? `<h2>인증은 나중에 해도 돼요</h2><p class="lead">인증하지 않아도 모든 기능을 쓸 수 있어요.</p><div class="card-box">${verifyBox(null, 'other')}</div>`
      : `<h2>${kind} 메일로<br>인증해 보세요 <span class="opt" style="font-size:16px">(선택)</span></h2>
        <p class="lead">인증하면 프로필에 <strong style="color:var(--text)">✓ ${verifiedLabel(d.status)}</strong> 배지가 붙어요.</p>
        <div class="card-box">${verifyBox(d.verified, d.status)}${d.verified ? sameOrgQ(d, kind) : ''}</div>
        <ul class="why">
          <li><strong>믿을 수 있어요</strong> — 인증한 사람만 보고 싶어 하는 분에게도 보여요.</li>
          <li><strong>소속은 비공개</strong> — ${kind} 이름은 공개되지 않고 ${fieldLabel(d.status)}만 보여요.</li>
          <li><strong>같은 ${kind} 사람은 내가 정해요</strong> — 만나도 괜찮은지 직접 고르고, 나중에 필터에서 바꿀 수 있어요.</li>
        </ul>`;
  } else if (step === 'interests') {
    body = `<h2>무엇을 좋아하세요?</h2><p class="lead">3~10개를 골라 주세요. 겹치는 관심사가 많은 사람을 먼저 보여 드려요.</p>
      <div class="chip-count" id="chip-count" aria-live="polite">${d.interests.length}/10개 선택</div>
      <div class="chips">${INTERESTS.map(t => `<button type="button" class="chip" aria-pressed="${d.interests.includes(t)}" data-t="${t}">${t}</button>`).join('')}</div>`;
  } else {
    body = `<h2>마지막이에요!</h2><p class="lead">사진은 나중에 올려도 돼요. 소개는 짧아도 진심이 담기면 충분해요.</p>
      <div class="field"><span class="label">사진 <span class="opt">(선택, 최대 3장)</span></span>${photoGrid(d.photos)}</div>
      <div class="field"><label for="f-bio">자기소개</label><textarea class="input" id="f-bio" maxlength="300" placeholder="예: 주말엔 한강에서 자전거를 타요. 맛있는 걸 함께 먹으며 수다 떠는 걸 좋아해요.">${esc(d.bio)}</textarea><div class="counter"><span id="bio-n">${d.bio.length}</span>/300</div></div>`;
  }
  const last = obStep === STEPS.length - 1;
  const skipVerify = step === 'verify' && d.status !== 'other' && !d.verified;
  $app.innerHTML = `<div class="app"><div class="ob">
    <div class="ob-head">
      <button class="icon-btn" type="button" id="ob-back" aria-label="${obStep === 0 ? '홈으로' : '이전 단계'}">←</button>
      <div class="progress" role="progressbar" aria-label="가입 진행률" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
      <span class="step-count">${obStep + 1}/${STEPS.length}</span>
    </div>
    <main class="ob-body">${body}</main>
    <div class="ob-foot">
      <div class="error" id="ob-err" role="alert"></div>
      ${skipVerify ? `<button class="btn btn-ghost btn-block" id="ob-next" type="button" style="margin-top:8px">건너뛰고 나중에 할게요</button>`
        : `<button class="btn btn-primary btn-block" id="ob-next" type="button" style="margin-top:8px">${last ? '가입 완료하고 둘러보기' : '다음'}</button>`}
    </div>
  </div></div>`;
  bindSignup(step, d);
}
function photoGrid(photos) {
  return `<div class="photos">${[0, 1, 2].map(i => photos[i]
    ? `<div class="photo-slot"><img src="${photos[i]}" alt="내 사진 ${i + 1}"><button class="rm" type="button" data-rm="${i}" aria-label="사진 ${i + 1} 삭제">✕</button></div>`
    : i === photos.length
      ? `<label class="photo-slot"><input type="file" accept="image/*" class="sr-only" id="photo-in"><span><span class="plus" aria-hidden="true">＋</span>${i === 0 ? '대표 사진' : '사진 추가'}</span></label>`
      : `<div class="photo-slot" aria-hidden="true"></div>`).join('')}</div>`;
}
function bindPhotos(root, photos, rerender) {
  const input = root.querySelector('#photo-in');
  if (input) input.onchange = async () => {
    const f = input.files[0];
    if (!f) return;
    if (!f.type.startsWith('image/')) { toast('이미지 파일만 올릴 수 있어요.'); return; }
    try { photos.push(await shrinkImage(f)); save(); rerender(); }
    catch { toast('사진을 불러오지 못했어요. 다른 사진을 골라 주세요.'); }
  };
  root.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { photos.splice(+b.dataset.rm, 1); save(); rerender(); });
}
function shrinkImage(file, max = 720) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(); };
    img.src = url;
  });
}
function bindSignup(step, d) {
  const err = $app.querySelector('#ob-err');
  const next = $app.querySelector('#ob-next');
  let tried = false;
  const refresh = () => {
    const e = stepError(step, d);
    if (tried) err.textContent = e;
    // 버튼은 항상 누를 수 있게 두고(무엇이 빠졌는지 알려 주기 위해) 모양만 흐리게 표시
    next.classList.toggle('pending', !!e);
    save();
  };
  $app.querySelector('#ob-back').onclick = () => {
    if (obStep === 0) go(''); else { obStep--; renderSignup(); }
  };
  next.onclick = () => {
    tried = true;
    const e = stepError(step, d);
    if (e) {
      err.textContent = e;
      const bad = $app.querySelector('.ob-body [aria-invalid="true"]') || null;
      bad && bad.focus();
      return;
    }
    if (obStep < STEPS.length - 1) { obStep++; renderSignup(); return; }
    finishSignup();
  };
  if (step === 'agree') {
    const boxes = [...$app.querySelectorAll('[data-ag]')];
    const all = $app.querySelector('#ag-all');
    all.onchange = () => { boxes.forEach(b => { b.checked = all.checked; d.agree[b.dataset.ag] = all.checked; }); refresh(); };
    boxes.forEach(b => b.onchange = () => { d.agree[b.dataset.ag] = b.checked; all.checked = boxes.every(x => x.checked); refresh(); });
  } else if (step === 'basic') {
    const nick = $app.querySelector('#f-nick'), birth = $app.querySelector('#f-birth'), hint = $app.querySelector('#age-hint');
    nick.oninput = () => { d.nickname = nick.value; refresh(); };
    birth.oninput = birth.onchange = () => {
      d.birth = birth.value;
      const a = calcAge(d.birth);
      hint.textContent = a === null ? '만 19세 이상만 가입할 수 있어요.' : a < MIN_AGE ? `만 ${a}세 — 만 ${MIN_AGE}세 이상만 가입할 수 있어요.` : `만 ${a}세`;
      hint.className = a !== null && a < MIN_AGE ? 'error' : 'hint';
      birth.setAttribute('aria-invalid', a !== null && a < MIN_AGE ? 'true' : 'false');
      refresh();
    };
    $app.querySelectorAll('input[name=g]').forEach(r => r.onchange = () => { d.gender = r.value; refresh(); });
    $app.querySelectorAll('input[name=i]').forEach(r => r.onchange = () => { d.interestedIn = r.value; refresh(); });
    if (!d.nickname) nick.focus();
  } else if (step === 'more') {
    $app.querySelectorAll('input[name=st]').forEach(r => r.onchange = () => {
      if (d.status !== r.value) d.verified = null; // 신분이 바뀌면 인증도 다시
      d.status = r.value;
      if (!fieldOptions(d.status).includes(d.field)) d.field = '';
      save(); renderSignup();
      const f = $app.querySelector('#f-field'); f && f.focus();
    });
    const r = $app.querySelector('#f-region'), f = $app.querySelector('#f-field'), j = $app.querySelector('#f-job'), h = $app.querySelector('#f-height');
    r.onchange = () => { d.region = r.value; refresh(); };
    if (f) f.onchange = () => { d.field = f.value; refresh(); };
    if (j) j.oninput = () => { d.job = j.value; refresh(); };
    h.oninput = () => { d.height = h.value; refresh(); };
  } else if (step === 'verify') {
    const b = $app.querySelector('#do-verify');
    if (b) b.onclick = () => openVerifySheet(d.status, v => {
      d.verified = v; d.avoidKnown = null; save(); renderSignup();
      const q = $app.querySelector('#so-yes'); q && q.focus();
    });
    $app.querySelectorAll('input[name=so]').forEach(r => r.onchange = () => { d.avoidKnown = r.value === 'no'; save(); refresh(); });
  } else if (step === 'interests') {
    const count = $app.querySelector('#chip-count');
    $app.querySelectorAll('.chip').forEach(c => c.onclick = () => {
      const t = c.dataset.t, on = d.interests.includes(t);
      if (!on && d.interests.length >= 10) { toast('관심사는 최대 10개까지 고를 수 있어요.'); return; }
      d.interests = on ? d.interests.filter(x => x !== t) : [...d.interests, t];
      c.setAttribute('aria-pressed', String(!on));
      count.textContent = `${d.interests.length}/10개 선택`;
      refresh();
    });
  } else {
    const bio = $app.querySelector('#f-bio'), n = $app.querySelector('#bio-n');
    bio.oninput = () => { d.bio = bio.value; n.textContent = bio.value.length; refresh(); };
    bindPhotos($app, d.photos, () => { renderSignup(); });
  }
  refresh();
}
function finishSignup() {
  const d = state.draft;
  state.user = {
    name: d.nickname.trim(), birth: d.birth, age: calcAge(d.birth), gender: d.gender, interestedIn: d.interestedIn,
    region: d.region, status: d.status, field: d.field, verified: d.verified, avoidKnown: d.avoidKnown !== false,
    job: d.job.trim(), height: d.height ? +d.height : null, interests: d.interests,
    bio: d.bio.trim(), photos: d.photos, marketing: !!d.agree.marketing, joinedAt: Date.now(),
  };
  state.draft = null;
  obStep = 0;
  save();
  go('discover');
  setTimeout(() => toast(`${state.user.name}님, 환영해요! 마음에 드는 분께 좋아요를 눌러 보세요.`), 300);
}

/* ================= 학교·회사 메일 인증 ================= */
function emailError(email, status) {
  const m = /^[^\s@]+@([a-z0-9-]+(\.[a-z0-9-]+)+)$/i.exec(email.trim());
  const kind = status === 'student' ? '학교' : '회사';
  if (!m) return '메일 주소 형식을 확인해 주세요. (예: name@' + (status === 'student' ? 'school.ac.kr' : 'company.co.kr') + ')';
  const dom = m[1].toLowerCase();
  if (FREE_MAIL.includes(dom)) return `개인 메일(네이버·지메일 등)로는 인증할 수 없어요. ${kind} 메일을 입력해 주세요.`;
  const school = /\.(ac\.kr|edu)$/.test(dom) || /\.edu\.[a-z]{2}$/.test(dom);
  if (status === 'student' && !school) return '학교 메일(ac.kr이나 edu로 끝나는 주소)을 입력해 주세요. 학교 메일이 없다면 정식 버전에서 학생증으로 인증할 수 있어요.';
  if (status === 'worker' && school) return '학교 메일이에요. 학생이라면 신분을 대학생으로 바꿔 주세요. (교직원은 정식 버전에서 재직증명서로 인증할 수 있어요)';
  return '';
}
function verifyBox(v, status) {
  if (status === 'other') return `<p class="sub" style="margin:4px 0 0">프리랜서·자영업·취업 준비 중인 분은 정식 버전에서 사업자등록증이나 포트폴리오로 인증할 수 있어요. 인증하지 않아도 모든 기능을 쓸 수 있어요.</p>`;
  if (v) return `<div class="verify-box ok"><span class="vb-ic" aria-hidden="true">✓</span><div><strong>${verifiedLabel(status)} 완료</strong><div class="sub">${esc(v.domain)} · 메일 주소는 저장하지 않았어요</div></div></div>`;
  return `<div class="verify-box"><span class="vb-ic" aria-hidden="true">✉️</span><div><strong>아직 인증하지 않았어요</strong><div class="sub">${status === 'student' ? 'ac.kr·edu로 끝나는 학교 메일' : '회사 메일(개인 메일 제외)'}로 1분이면 끝나요</div></div></div>
    <button class="btn btn-primary btn-block" type="button" id="do-verify" style="margin-top:10px">${status === 'student' ? '학교' : '회사'} 메일로 인증하기</button>`;
}
function openVerifySheet(status, onDone) {
  const kind = status === 'student' ? '학교' : '회사';
  let code = '', domain = '', tries = 0;
  const s = openSheet(`<h2>${kind} 메일 인증</h2><div id="vf"></div>`, { label: `${kind} 메일 인증` });
  const box = s.querySelector('#vf');
  const step1 = () => {
    box.innerHTML = `<p class="sub" style="margin-top:-4px">입력한 메일로 인증번호를 보내요. 인증이 끝나면 메일 주소는 지우고 '인증됨' 표시와 도메인만 남겨요. ${kind} 이름은 다른 사람에게 보이지 않아요.</p>
      <div class="field"><label for="vf-email">${kind} 메일</label><input class="input" id="vf-email" type="email" inputmode="email" autocomplete="email" placeholder="${status === 'student' ? 'name@school.ac.kr' : 'name@company.co.kr'}"><div class="error" id="vf-err" role="alert"></div></div>
      <p class="notice">체험판 안내: 예시 회사 <strong>hanbit-tech.co.kr</strong>나 예시 학교 <strong>hankook.ac.kr</strong> 메일로 인증하면 '같은 회사·학교 사람' 설정이 어떻게 동작하는지 볼 수 있어요.</p>
      <div class="sheet-actions row"><button class="btn btn-ghost" type="button" id="vf-cancel">취소</button><button class="btn btn-primary" type="button" id="vf-send">인증번호 받기</button></div>`;
    const em = box.querySelector('#vf-email'), err = box.querySelector('#vf-err');
    em.focus();
    em.oninput = () => { err.textContent = ''; em.removeAttribute('aria-invalid'); };
    box.querySelector('#vf-cancel').onclick = closeSheet;
    const send = () => {
      const e = emailError(em.value, status);
      if (e) { err.textContent = e; em.setAttribute('aria-invalid', 'true'); em.focus(); return; }
      domain = em.value.trim().split('@')[1].toLowerCase();
      code = String(Math.floor(100000 + Math.random() * 900000));
      tries = 0;
      step2(em.value.trim());
    };
    box.querySelector('#vf-send').onclick = send;
    em.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); send(); } };
  };
  const step2 = email => {
    box.innerHTML = `<p class="sub" style="margin-top:-4px"><strong style="color:var(--text)">${esc(email)}</strong>(으)로 인증번호 6자리를 보냈어요.</p>
      <p class="notice">체험판이라 실제 메일은 보내지 않아요. 인증번호: <strong id="vf-demo" style="color:var(--text);letter-spacing:2px">${code}</strong></p>
      <div class="field" style="margin-top:14px"><label for="vf-code">인증번호</label><input class="input" id="vf-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6자리 숫자"><div class="error" id="vf-err" role="alert"></div></div>
      <div class="sheet-actions row"><button class="btn btn-ghost" type="button" id="vf-back">메일 다시 입력</button><button class="btn btn-primary" type="button" id="vf-ok">인증 완료</button></div>`;
    const c = box.querySelector('#vf-code'), err = box.querySelector('#vf-err');
    c.focus();
    c.oninput = () => { c.value = c.value.replace(/\D/g, ''); err.textContent = ''; };
    box.querySelector('#vf-back').onclick = step1;
    const ok = () => {
      if (c.disabled) return;
      if (c.value === code) {
        closeSheet();
        onDone({ type: status, domain, at: Date.now() });
        toast(`${verifiedLabel(status)}이 끝났어요! 프로필에 ✓ 배지가 붙었어요.`);
        return;
      }
      tries++;
      if (tries >= 5) { err.textContent = '5번 틀렸어요. 메일을 다시 입력해서 새 인증번호를 받아 주세요.'; c.disabled = true; return; }
      err.textContent = c.value.length < 6 ? '인증번호 6자리를 입력해 주세요.' : `인증번호가 맞지 않아요. (${tries}/5)`;
      c.select();
    };
    box.querySelector('#vf-ok').onclick = ok;
    c.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } };
  };
  step1();
}
const orgKind = u => (u.status === 'student' ? '학교' : '회사');
// 가입할 때 묻는 질문: 같은 학교·회사 사람을 만나도 괜찮은지
function sameOrgQ(d, kind) {
  return `<div class="field" role="radiogroup" aria-labelledby="lb-so" style="margin:14px 0 0">
    <span class="label" id="lb-so">같은 ${kind} 사람을 만나도 괜찮으세요?</span>
    <div class="seg"><input type="radio" name="so" id="so-yes" value="yes" ${d.avoidKnown === false ? 'checked' : ''}><label for="so-yes">괜찮아요</label>
    <input type="radio" name="so" id="so-no" value="no" ${d.avoidKnown === true ? 'checked' : ''}><label for="so-no">피하고 싶어요</label></div>
    <div class="hint">괜찮다고 해도 상대가 피하고 싶어 하면 서로 보이지 않아요. 나중에 필터에서 언제든 바꿀 수 있어요.</div></div>`;
}
// 프로필에서 나중에 인증했을 때 묻기
function askSameOrg(u) {
  const kind = orgKind(u);
  return confirmDialog({ title: `같은 ${kind} 사람을 만나도 괜찮으세요?`, body: `괜찮다고 하면 같은 ${kind} 사람 중 서로 괜찮다고 한 사람만 추천돼요. ${kind} 이름은 공개되지 않고, 나중에 필터에서 바꿀 수 있어요.`, ok: '괜찮아요', cancel: '피하고 싶어요' })
    .then(ok => { u.avoidKnown = !ok; save(); return ok; });
}
function sameOrgRow(id, u) {
  const kind = u.verified ? orgKind(u) : '학교·회사';
  return `<div class="row-item"><div><label for="${id}">같은 ${kind} 사람도 만나기</label>
    <div class="sub">${u.verified ? `서로 괜찮다고 한 사람만 추천돼요` : '학교·회사 메일로 인증하면 쓸 수 있어요'}</div></div>
    <span class="switch"><input type="checkbox" role="switch" id="${id}" ${u.verified && !u.avoidKnown ? 'checked' : ''} ${u.verified ? '' : 'disabled'}><span></span></span></div>`;
}

/* ================= 둘러보기 ================= */
function candidates({ ignoreOrg = false } = {}) {
  const u = state.user, f = state.filters;
  return PROFILES.filter(p =>
    !state.swiped[p.id] && !isBlocked(p.id) &&
    (u.interestedIn === 'A' || p.gender === u.interestedIn) &&
    p.age >= f.ageMin && p.age <= f.ageMax && p.dist <= f.maxDist &&
    (f.status === 'all' || p.status === f.status) && (!f.verifiedOnly || p.verified) &&
    (ignoreOrg || !isSameOrg(p))
  ).sort((a, b) => sharedInterests(b).length - sharedInterests(a).length || a.dist - b.dist);
}
// 같은 회사·학교 사람: 둘 다 '괜찮아요'라고 했을 때만 서로 보여요
function sameOrg(p) {
  const u = state.user;
  return !!(u.verified && p.orgDomain && p.orgDomain === u.verified.domain);
}
function isSameOrg(p) { return sameOrg(p) && (state.user.avoidKnown || !p.sameOrgOk); }
// 내 설정 때문에 숨겨진 사람 (내가 바꾸면 보이게 되는 사람)
function hiddenByMe(p) { return sameOrg(p) && state.user.avoidKnown && p.sameOrgOk; }
function filterSummary() {
  const f = state.filters, parts = [];
  if (f.status !== 'all') parts.push(STATUS[f.status].l + '만');
  if (f.verifiedOnly) parts.push('인증만');
  return parts.join(' · ');
}
function cardHTML(p, behind) {
  const shared = sharedInterests(p);
  const tags = [...shared, ...p.interests.filter(i => !shared.includes(i))];
  return `<article class="card ${behind ? 'behind' : ''}" data-id="${p.id}" ${behind ? 'aria-hidden="true"' : `aria-label="${esc(p.name)}, ${p.age}세, ${esc(p.region)}"`}>
    <div class="card-photo" style="${avatarStyle(p)}">${p.photos ? `<img src="${p.photos[0]}" alt="">` : `<span class="avatar-face" aria-hidden="true">${p.emoji}</span>`}</div>
    <div class="stamp like" aria-hidden="true">좋아요</div><div class="stamp nope" aria-hidden="true">패스</div>
    ${behind ? '' : `<button class="card-more" type="button" data-detail aria-label="${esc(p.name)}님 프로필 자세히 보기">ⓘ</button>`}
    <div class="card-info">
      ${badges(p)}
      <h2>${esc(p.name)} <small>${p.age}</small></h2>
      <div class="card-meta">${esc(p.job)} · ${esc(p.region)} · ${distText(p.dist)}</div>
      ${shared.length ? `<div class="card-meta" style="margin-top:-6px"><strong>💗 공통 관심사 ${shared.length}개</strong></div>` : ''}
      <div class="card-tags">${tags.map(t => `<span class="tag ${shared.includes(t) ? 'shared' : ''}">${esc(t)}</span>`).join('')}</div>
    </div>
  </article>`;
}
function renderDiscover() {
  setTitle('둘러보기');
  const list = candidates();
  const fs = filterSummary();
  const right = `${fs ? `<button class="filter-pill" type="button" id="fpill" aria-label="필터: ${fs}. 눌러서 바꾸기">${esc(fs)}</button>` : ''}<button class="icon-btn" type="button" id="filter-btn" aria-label="필터 설정">${ICON.sliders}</button>`;
  if (!list.length) {
    const passed = Object.values(state.swiped).filter(v => v === 'pass').length;
    const hiddenOrg = candidates({ ignoreOrg: true }).filter(hiddenByMe).length;
    shell({ right, active: 'discover', body: `<div class="empty"><div class="big" aria-hidden="true">🌙</div>
      <h2>지금은 소개해 드릴 분이 없어요</h2><p>${fs ? `지금 <strong>${esc(fs)}</strong> 보고 있어요. ` : ''}조건을 넓히거나, 넘겼던 분들을 다시 볼 수 있어요.</p>
      ${hiddenOrg ? `<p class="sub">같은 ${orgKind(state.user)}라서 숨긴 분이 ${hiddenOrg}명 있어요. <button type="button" class="linkish" id="org-widen">필터에서 바꾸기</button></p>` : ''}
      <div class="stack">
        <button class="btn btn-primary" type="button" id="widen">필터 넓히기</button>
        ${passed ? `<button class="btn btn-ghost" type="button" id="replay">넘긴 ${passed}명 다시 보기</button>` : ''}
        <a class="btn btn-ghost" href="#/matches">매칭된 분과 대화하기</a>
      </div></div>` });
    $app.querySelector('#widen').onclick = openFilters;
    const ow = $app.querySelector('#org-widen');
    if (ow) ow.onclick = () => openFilters({ focus: '#f-org' });
    const rp = $app.querySelector('#replay');
    if (rp) rp.onclick = () => {
      Object.keys(state.swiped).forEach(id => { if (state.swiped[id] === 'pass') delete state.swiped[id]; });
      state.lastPass = null; save(); renderDiscover();
    };
    $app.querySelector('#filter-btn').onclick = openFilters;
    if ($app.querySelector('#fpill')) $app.querySelector('#fpill').onclick = openFilters;
    return;
  }
  const [top, second] = list;
  const canUndo = state.lastPass && state.swiped[state.lastPass] === 'pass';
  shell({ right, active: 'discover', body: `
    <h2 class="sr-only">추천 프로필</h2>
    <div class="deck" id="deck">${second ? cardHTML(second, true) : ''}${cardHTML(top, false)}</div>
    <div class="actions">
      <div><button class="act small" type="button" id="undo" aria-label="되돌리기" ${canUndo ? '' : 'disabled'}>↶</button><span class="act-label">되돌리기</span></div>
      <div><button class="act pass" type="button" id="pass" aria-label="${esc(top.name)}님 패스">✕</button><span class="act-label">패스</span></div>
      <div><button class="act like" type="button" id="like" aria-label="${esc(top.name)}님 좋아요">♥</button><span class="act-label">좋아요</span></div>
      <div><button class="act small" type="button" id="info" aria-label="${esc(top.name)}님 자세히 보기">ⓘ</button><span class="act-label">자세히</span></div>
    </div>
    <p class="kbd-hint">키보드: ← 패스 · → 좋아요 · ↑ 자세히</p>` });
  const card = $app.querySelector('.card:not(.behind)');
  let busy = false;
  const decide = (action, fromSwipe) => {
    if (busy) return; busy = true;
    const dir = action === 'like' ? 1 : -1;
    card.style.transition = 'transform .32s ease, opacity .32s ease';
    card.style.transform = `translate(${dir * 140}%, ${fromSwipe ? 0 : -20}px) rotate(${dir * 22}deg)`;
    card.style.opacity = '0';
    card.querySelector(action === 'like' ? '.stamp.like' : '.stamp.nope').style.opacity = 1;
    const behind = $app.querySelector('.card.behind');
    if (behind) { behind.style.transform = 'none'; behind.style.opacity = '1'; }
    setTimeout(() => swipe(top, action), 300);
  };
  bindSwipe(card, decide, () => openProfileSheet(top));
  $app.querySelector('#pass').onclick = () => decide('pass');
  $app.querySelector('#like').onclick = () => decide('like');
  $app.querySelector('#info').onclick = () => openProfileSheet(top);
  card.querySelector('[data-detail]').onclick = e => { e.stopPropagation(); openProfileSheet(top); };
  $app.querySelector('#undo').onclick = undo;
  $app.querySelector('#filter-btn').onclick = openFilters;
  if ($app.querySelector('#fpill')) $app.querySelector('#fpill').onclick = openFilters;
  document.onkeydown = e => {
    if (document.querySelector('.overlay') || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); decide('pass'); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); decide('like'); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); openProfileSheet(top); }
  };
}
function bindSwipe(card, decide, onTap) {
  let sx = 0, sy = 0, dx = 0, dy = 0, down = false, id = null;
  const like = card.querySelector('.stamp.like'), nope = card.querySelector('.stamp.nope');
  card.addEventListener('pointerdown', e => {
    if (e.target.closest('button') || e.button > 0) return;
    down = true; id = e.pointerId; sx = e.clientX; sy = e.clientY; dx = dy = 0;
    card.setPointerCapture(id); card.style.transition = 'none';
  });
  card.addEventListener('pointermove', e => {
    if (!down || e.pointerId !== id) return;
    dx = e.clientX - sx; dy = e.clientY - sy;
    card.style.transform = `translate(${dx}px, ${dy * 0.3}px) rotate(${dx / 18}deg)`;
    like.style.opacity = Math.max(0, Math.min(1, dx / 90));
    nope.style.opacity = Math.max(0, Math.min(1, -dx / 90));
  });
  const end = e => {
    if (!down || e.pointerId !== id) return;
    down = false;
    const threshold = Math.min(110, card.offsetWidth * 0.28);
    if (Math.abs(dx) > threshold) { decide(dx > 0 ? 'like' : 'pass', true); return; }
    card.style.transition = 'transform .25s ease';
    card.style.transform = '';
    like.style.opacity = nope.style.opacity = 0;
    if (e.type === 'pointerup' && Math.abs(dx) < 6 && Math.abs(dy) < 6) onTap();
  };
  card.addEventListener('pointerup', end);
  card.addEventListener('pointercancel', end);
}
function swipe(p, action) {
  state.swiped[p.id] = action;
  if (action === 'pass') { state.lastPass = p.id; save(); renderDiscover(); return; }
  state.lastPass = null;
  if (p.likesYou) {
    state.matches[p.id] = { at: Date.now(), unread: 0 };
    save(); renderDiscover(); showMatch(p);
  } else { save(); renderDiscover(); }
}
function undo() {
  const id = state.lastPass;
  if (!id || state.swiped[id] !== 'pass') return;
  delete state.swiped[id];
  state.lastPass = null;
  save(); renderDiscover();
  toast(`${byId(id).name}님을 다시 보여 드려요.`);
}
function showMatch(p) {
  const me = meAsProfile();
  const sheet = openSheet(`<div class="match-modal">
    <div class="duo">
      <div class="av" style="${avatarStyle(me)}">${me.photos && me.photos[0] ? `<img src="${me.photos[0]}" alt="">` : me.emoji}</div>
      <div class="av" style="${avatarStyle(p)}">${p.emoji}</div>
    </div>
    <h2>서로 좋아요! 🎉</h2>
    <p>${esc(p.name)}님도 ${esc(state.user.name)}님을 좋아해요.${sharedInterests(p).length ? `<br>둘 다 <strong>${esc(josa(sharedInterests(p).slice(0, 2).join(', '), '을/를'))}</strong> 좋아하네요.` : ''}</p>
    <div class="sheet-actions">
      <button class="btn btn-primary" type="button" id="m-chat" autofocus>지금 대화하기</button>
      <button class="btn btn-ghost" type="button" id="m-later">계속 둘러보기</button>
    </div></div>`, { center: true, label: `${p.name}님과 매칭됐어요` });
  sheet.querySelector('#m-chat').onclick = () => { closeSheet(); go('chat/' + p.id); };
  sheet.querySelector('#m-later').onclick = closeSheet;
}
function openFilters({ focus } = {}) {
  const f = { ...state.filters }, u = state.user;
  let orgOk = !u.avoidKnown;
  const s = openSheet(`<h2>필터</h2>
    <div class="field" role="radiogroup" aria-labelledby="lb-fs"><span class="label" id="lb-fs">신분</span><div class="seg seg-4">
      ${[['all', '모두'], ['student', '대학생'], ['worker', '직장인'], ['other', '그 외']].map(([v, l]) => `<input type="radio" name="fs" id="fs-${v}" value="${v}" ${f.status === v ? 'checked' : ''}><label for="fs-${v}">${l}</label>`).join('')}
    </div></div>
    <div class="row-item" style="margin:-6px 0 14px"><div><label for="f-ver">인증된 사람만 보기</label><div class="sub">학교·회사 메일로 인증한 사람만 보여요</div></div>
      <span class="switch"><input type="checkbox" role="switch" id="f-ver" ${f.verifiedOnly ? 'checked' : ''}><span></span></span></div>
    ${u.verified ? `<div class="row-item" style="margin:-6px 0 14px"><div><label for="f-org">같은 ${orgKind(u)} 사람도 보기</label><div class="sub">서로 괜찮다고 한 사람만 보여요</div></div>
      <span class="switch"><input type="checkbox" role="switch" id="f-org" ${orgOk ? 'checked' : ''}><span></span></span></div>` : ''}
    <div class="field"><span class="label">나이 <span class="range-val" id="age-v">${f.ageMin}~${f.ageMax}세</span></span>
      <div class="range-row"><label class="sr-only" for="a-min">최소 나이</label><input type="range" id="a-min" min="19" max="60" value="${f.ageMin}">
      <label class="sr-only" for="a-max">최대 나이</label><input type="range" id="a-max" min="19" max="60" value="${f.ageMax}"></div>
      <div class="hint">왼쪽은 최소 나이, 오른쪽은 최대 나이예요.</div></div>
    <div class="field"><label for="dist">최대 거리 <span class="range-val" id="dist-v">${f.maxDist >= 500 ? '전국' : f.maxDist + 'km'}</span></label>
      <div class="range-row"><input type="range" id="dist" min="5" max="500" step="5" value="${f.maxDist}"></div></div>
    <div class="sheet-actions row"><button class="btn btn-ghost" type="button" id="f-reset">초기화</button><button class="btn btn-primary" type="button" id="f-apply">적용하기</button></div>`, { label: '필터' });
  const amin = s.querySelector('#a-min'), amax = s.querySelector('#a-max'), dist = s.querySelector('#dist');
  const sync = src => {
    let a = +amin.value, b = +amax.value;
    if (a > b) { if (src === amin) b = a; else a = b; amin.value = a; amax.value = b; }
    f.ageMin = a; f.ageMax = b; f.maxDist = +dist.value;
    s.querySelector('#age-v').textContent = `${a}~${b}세`;
    s.querySelector('#dist-v').textContent = f.maxDist >= 500 ? '전국' : f.maxDist + 'km';
  };
  amin.oninput = () => sync(amin); amax.oninput = () => sync(amax); dist.oninput = () => sync(dist);
  s.querySelectorAll('input[name=fs]').forEach(r => r.onchange = () => { f.status = r.value; });
  const ver = s.querySelector('#f-ver');
  ver.onchange = () => { f.verifiedOnly = ver.checked; };
  const org = s.querySelector('#f-org');
  if (org) org.onchange = () => { orgOk = org.checked; };
  if (focus && s.querySelector(focus)) s.querySelector(focus).focus();
  s.querySelector('#f-reset').onclick = () => {
    amin.value = 19; amax.value = 45; dist.value = 100; sync();
    s.querySelector('#fs-all').checked = true; f.status = 'all'; ver.checked = false; f.verifiedOnly = false;
  };
  s.querySelector('#f-apply').onclick = () => {
    state.filters = f; u.avoidKnown = !orgOk; save(); closeSheet();
    const n = candidates().length;
    renderDiscover();
    toast(n ? `조건에 맞는 분이 ${n}명 있어요.` : '조건에 맞는 분이 없어요. 범위를 넓혀 보세요.');
  };
}

/* ---------------- 프로필 상세 / 신고 / 차단 ---------------- */
function openProfileSheet(p, { inChat = false } = {}) {
  const shared = sharedInterests(p);
  const s = openSheet(`
    <div class="detail-photo" style="${avatarStyle(p)}"><span class="avatar-face" aria-hidden="true">${p.emoji}</span></div>
    <h2>${esc(p.name)}, ${p.age}${vcheck(p)}</h2>
    ${badges(p, 'light')}
    <dl class="kv"><dt>${jobLabel(p.status).l}</dt><dd>${esc(p.job)}</dd><dt>${fieldLabel(p.status)}</dt><dd>${esc(p.field)}</dd><dt>지역</dt><dd>${esc(p.region)} · ${distText(p.dist)}</dd>${p.height ? `<dt>키</dt><dd>${p.height}cm</dd>` : ''}</dl>
    <p>${esc(p.bio)}</p>
    ${p.prompt ? `<div class="prompt-box"><div class="q">${esc(p.prompt.q)}</div><div class="a">${esc(p.prompt.a)}</div></div>` : ''}
    <h3 style="font-size:15px;margin-top:16px">관심사 ${shared.length ? `<span style="color:var(--primary)">· 공통 ${shared.length}개</span>` : ''}</h3>
    <div class="tags-dark">${p.interests.map(t => `<span class="tag ${shared.includes(t) ? 'shared' : ''}">${esc(t)}</span>`).join('')}</div>
    <div class="sheet-actions">
      <button class="btn btn-ghost" type="button" id="d-close">닫기</button>
      <div style="display:flex;justify-content:center;gap:4px">
        <button class="link-btn" type="button" id="d-report" style="color:var(--danger)">신고하기</button>
        <span style="color:var(--line);align-self:center">|</span>
        <button class="link-btn" type="button" id="d-block" style="color:var(--muted)">차단하기</button>
      </div>
    </div>`, { label: `${p.name}님 프로필` });
  s.querySelector('#d-close').onclick = closeSheet;
  s.querySelector('#d-report').onclick = () => openReport(p);
  s.querySelector('#d-block').onclick = () => blockUser(p);
}
async function blockUser(p) {
  closeSheet();
  const ok = await confirmDialog({ title: `${p.name}님을 차단할까요?`, body: '차단하면 서로의 프로필과 대화가 보이지 않아요. 설정에서 언제든 해제할 수 있어요.', ok: '차단하기', danger: true });
  if (!ok) return;
  doBlock(p.id);
  toast(`${p.name}님을 차단했어요.`, { label: '실행 취소', run: () => { state.blocked = state.blocked.filter(x => x !== p.id); save(); route(); } });
}
function doBlock(id) {
  if (!state.blocked.includes(id)) state.blocked.push(id);
  save();
  if (location.hash.startsWith('#/chat/')) go('matches'); else route();
}
function openReport(p) {
  const reasons = ['부적절한 사진', '돈을 요구하거나 사기로 의심돼요', '욕설·괴롭힘·성희롱', '미성년자로 보여요', '다른 사람을 사칭해요', '기타'];
  const s = openSheet(`<h2>${esc(p.name)}님 신고하기</h2>
    <p style="color:var(--muted);margin-top:-4px">신고 내용은 상대에게 알려지지 않아요. 신고하면 자동으로 차단돼요.</p>
    <fieldset style="border:0;padding:0;margin:0"><legend class="sr-only">신고 사유</legend>
    ${reasons.map((r, i) => `<label class="check"><input type="radio" name="rs" value="${esc(r)}" ${i === 0 ? '' : ''}><span>${esc(r)}</span></label>`).join('')}</fieldset>
    <div class="field" style="margin-top:12px"><label for="rp-detail">자세한 내용 <span class="opt">(선택)</span></label><textarea class="input" id="rp-detail" maxlength="500" placeholder="어떤 일이 있었는지 알려 주시면 빠르게 확인할게요."></textarea></div>
    <div class="error" id="rp-err" role="alert"></div>
    <div class="sheet-actions row"><button class="btn btn-ghost" type="button" id="rp-cancel">취소</button><button class="btn btn-primary" type="button" id="rp-send">신고하기</button></div>`, { label: '신고하기' });
  s.querySelector('#rp-cancel').onclick = closeSheet;
  s.querySelector('#rp-send').onclick = () => {
    const r = s.querySelector('input[name=rs]:checked');
    if (!r) { s.querySelector('#rp-err').textContent = '신고 사유를 선택해 주세요.'; return; }
    state.reports.push({ id: p.id, reason: r.value, detail: s.querySelector('#rp-detail').value.trim(), at: Date.now() });
    closeSheet();
    doBlock(p.id);
    toast('신고가 접수됐어요. 이 분은 더 이상 보이지 않아요.');
  };
}

/* ================= 매칭 · 대화 목록 ================= */
function renderMatches() {
  setTitle('매칭·대화');
  const ids = Object.keys(state.matches).filter(id => !isBlocked(id) && byId(id));
  const fresh = ids.filter(id => !(state.messages[id] || []).length).sort((a, b) => state.matches[b].at - state.matches[a].at);
  const threads = ids.filter(id => (state.messages[id] || []).length).sort((a, b) => lastMsg(b).at - lastMsg(a).at);
  let body;
  if (!ids.length) {
    body = `<div class="empty"><div class="big" aria-hidden="true">💌</div><h2>아직 매칭된 분이 없어요</h2>
      <p>마음에 드는 분께 좋아요를 눌러 보세요.<br>상대도 좋아요를 누르면 여기에서 대화할 수 있어요.</p>
      <div class="stack"><a class="btn btn-primary" href="#/discover">둘러보러 가기</a></div></div>`;
  } else {
    body = `${fresh.length ? `<h2 class="sec-title">새로운 매칭 ${fresh.length}</h2>
      <div class="new-row">${fresh.map(id => { const p = byId(id); return `<a href="#/chat/${id}" aria-label="${esc(p.name)}님과 대화 시작">${avatar(p, 'ring')}${esc(p.name)}</a>`; }).join('')}</div>` : ''}
      <h2 class="sec-title">대화</h2>
      ${threads.length ? `<ul class="thread-list">${threads.map(id => {
        const p = byId(id), m = lastMsg(id), unread = state.matches[id].unread || 0;
        return `<li><a href="#/chat/${id}" class="${unread ? 'unread' : ''}">${avatar(p, 'av-s')}
          <div class="tx"><div class="nm"><span>${esc(p.name)}${vcheck(p)}</span><time>${timeText(m.at)}</time></div>
          <div class="last">${m.from === 'me' ? '나: ' : ''}${esc(m.text)}</div></div>
          ${unread ? `<span class="dot" aria-label="안 읽은 메시지 ${unread}개"></span>` : ''}</a></li>`;
      }).join('')}</ul>` : `<p style="color:var(--muted)">위의 새 매칭을 눌러 먼저 인사해 보세요 👋</p>`}`;
  }
  shell({ title: '매칭·대화', active: 'matches', body });
}
function lastMsg(id) { const m = state.messages[id] || []; return m[m.length - 1] || { at: state.matches[id]?.at || 0, text: '' }; }

/* ================= 채팅 ================= */
const RISKY = /(01[016789][\s.-]?\d{3,4}[\s.-]?\d{4})|(\d{2,6}-\d{2,6}-\d{2,8})|(계좌|송금|입금|이체|투자|코인|카톡\s?아이디|오픈\s?채팅|텔레그램|라인\s?아이디)/i;
let replyTimer;
function icebreakers(p) {
  const shared = sharedInterests(p);
  const list = [];
  if (shared[0]) list.push(`안녕하세요! 저도 ${shared[0]} 좋아해요 😊`);
  if (shared[1]) list.push(`${josa(shared[1], '은/는')} 어떻게 시작하게 되셨어요?`);
  if (p.prompt) list.push(`'${p.prompt.q}' 답 보고 궁금해졌어요! 더 들려주세요`);
  list.push(`반가워요 ${p.name}님! 요즘 주말엔 주로 뭐 하세요?`);
  return list.slice(0, 3);
}
function renderChat(id) {
  const p = byId(id);
  if (!p || !state.matches[id] || isBlocked(id)) {
    shell({ title: '대화', back: 'matches', body: `<div class="empty"><div class="big" aria-hidden="true">💭</div><h2>대화를 찾을 수 없어요</h2><p>매칭이 취소됐거나 차단한 상대예요.</p><a class="btn btn-primary" href="#/matches">대화 목록으로</a></div>` });
    return;
  }
  setTitle(`${p.name}님과 대화`);
  state.matches[id].unread = 0; state.matches[id].seen = true; save();
  const msgs = state.messages[id] || (state.messages[id] = []);
  $app.innerHTML = `<div class="app chat">
    <header class="topbar">
      <button class="icon-btn" type="button" id="c-back" aria-label="대화 목록으로">←</button>
      <button class="chat-head-btn" type="button" id="c-prof" aria-label="${esc(p.name)}님 프로필 보기">${avatar(p, 'av-xs')}<span style="min-width:0"><strong>${esc(p.name)}${vcheck(p)}</strong><small>${esc(p.job)} · ${esc(p.region)}</small></span></button>
      <button class="icon-btn" type="button" id="c-menu" aria-label="대화 메뉴">⋯</button>
    </header>
    <div class="msgs" id="msgs" role="log" aria-live="polite" aria-label="메시지"></div>
    <div class="suggest" id="suggest" aria-label="추천 첫 마디"></div>
    <form class="composer" id="composer">
      <label for="c-in" class="sr-only">메시지 입력</label>
      <textarea id="c-in" rows="1" maxlength="500" placeholder="메시지를 입력하세요" enterkeyhint="send"></textarea>
      <button class="send" type="submit" id="c-send" aria-label="보내기" disabled>↑</button>
    </form>
  </div>`;
  const box = $app.querySelector('#msgs'), input = $app.querySelector('#c-in'), sendBtn = $app.querySelector('#c-send'), sug = $app.querySelector('#suggest');
  const draw = (typing = false) => {
    let html = '';
    if (!state.tipClosed) html += `<div class="safety-tip"><strong>🛡️ 안전 수칙</strong><br>처음 만날 땐 사람 많은 공개된 장소에서, 주변에 일정을 알려 두세요. 돈을 요구하면 바로 신고해 주세요.<button class="icon-btn" type="button" id="tip-x" aria-label="안전 수칙 닫기">✕</button></div>`;
    html += `<div class="chat-intro">${avatar(p)}<div><strong>${esc(p.name)}님과 매칭됐어요</strong></div><div style="font-size:14px">${timeText(state.matches[id].at)}${sharedInterests(p).length ? ` · 공통 관심사: ${sharedInterests(p).map(esc).join(', ')}` : ''}</div></div>`;
    let lastDay = '';
    msgs.forEach((m, i) => {
      const day = new Date(m.at).toDateString();
      if (day !== lastDay) { html += `<div class="day-sep">${new Date(m.at).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' })}</div>`; lastDay = day; }
      html += `<div class="msg ${m.from}">${esc(m.text)}</div>`;
      const nx = msgs[i + 1];
      if (!nx || nx.from !== m.from || nx.at - m.at > 60000) html += `<div class="msg-time ${m.from}">${new Date(m.at).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })}</div>`;
    });
    if (typing) html += `<div class="typing" aria-label="${esc(p.name)}님이 입력 중"><i></i><i></i><i></i></div>`;
    box.innerHTML = html;
    const x = box.querySelector('#tip-x');
    if (x) x.onclick = () => { state.tipClosed = true; save(); draw(typing); };
    box.scrollTop = box.scrollHeight;
    sug.innerHTML = msgs.some(m => m.from === 'me') ? '' : icebreakers(p).map(t => `<button type="button">${esc(t)}</button>`).join('');
    sug.style.display = sug.innerHTML ? '' : 'none';
    sug.querySelectorAll('button').forEach(b => b.onclick = () => { input.value = b.textContent; autosize(); input.focus(); });
  };
  const autosize = () => {
    input.style.height = 'auto';
    input.style.height = Math.min(120, input.scrollHeight + 2) + 'px';
    sendBtn.disabled = !input.value.trim();
  };
  const send = async () => {
    const text = input.value.trim();
    if (!text) return;
    if (RISKY.test(text)) {
      const ok = await confirmDialog({ title: '잠깐, 확인해 주세요', body: '연락처·계좌·송금·투자 관련 내용이 있어요.<br>충분히 믿을 수 있을 때까지는 개인 연락처와 금전 이야기를 나누지 않는 게 안전해요.', ok: '그래도 보내기', cancel: '다시 쓰기', safeFirst: true });
      if (!ok) { input.focus(); return; }
    }
    msgs.push({ from: 'me', text, at: Date.now() });
    input.value = ''; autosize(); save(); draw();
    input.focus();
    scheduleReply();
  };
  const scheduleReply = () => {
    clearTimeout(replyTimer);
    const myCount = msgs.filter(m => m.from === 'me').length;
    replyTimer = setTimeout(() => {
      if (!location.hash.endsWith('/chat/' + id)) return;
      draw(true);
      replyTimer = setTimeout(() => {
        const theirs = msgs.filter(m => m.from === 'them').length;
        const pool = p.replies || [];
        const text = pool[theirs] || GENERIC_REPLIES[(theirs + myCount) % GENERIC_REPLIES.length];
        msgs.push({ from: 'them', text, at: Date.now() });
        save();
        if (location.hash.endsWith('/chat/' + id)) draw(); else { state.matches[id].unread = (state.matches[id].unread || 0) + 1; save(); }
      }, 900 + Math.random() * 900);
    }, 700);
  };
  input.addEventListener('input', autosize);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  });
  $app.querySelector('#composer').onsubmit = e => { e.preventDefault(); send(); };
  $app.querySelector('#c-back').onclick = () => go('matches');
  $app.querySelector('#c-prof').onclick = () => openProfileSheet(p, { inChat: true });
  $app.querySelector('#c-menu').onclick = () => {
    const s = openSheet(`<ul class="menu-list">
      <li><button type="button" data-a="profile">👤 프로필 보기</button></li>
      <li><button type="button" data-a="unmatch">💔 매칭 취소</button></li>
      <li><button type="button" data-a="block">🚫 차단하기</button></li>
      <li><button type="button" data-a="report" class="danger">🚨 신고하기</button></li>
    </ul><div class="sheet-actions"><button class="btn btn-ghost" type="button" data-a="close">닫기</button></div>`, { label: '대화 메뉴' });
    s.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
      const a = b.dataset.a;
      if (a === 'close') return closeSheet();
      if (a === 'profile') return openProfileSheet(p, { inChat: true });
      if (a === 'block') return blockUser(p);
      if (a === 'report') return openReport(p);
      if (a === 'unmatch') {
        closeSheet();
        const ok = await confirmDialog({ title: `${p.name}님과 매칭을 취소할까요?`, body: '대화 내용이 모두 사라지고 되돌릴 수 없어요.', ok: '매칭 취소', danger: true });
        if (!ok) return;
        delete state.matches[id]; delete state.messages[id]; save();
        go('matches'); toast('매칭을 취소했어요.');
      }
    });
  };
  draw();
  // 상대가 먼저 인사하는 경우 (첫 진입 때 한 번)
  if (!msgs.length && !state.matches[id].greeted) {
    state.matches[id].greeted = true; save();
    if (p.id.charCodeAt(1) % 2 === 1) scheduleReply();
  }
  if (window.matchMedia('(hover: hover)').matches) input.focus();
}

/* ================= 내 프로필 ================= */
function completeness(u) {
  const checks = [
    [!!u.verified || u.status === 'other', '학교·회사 메일로 인증해 보세요 (✓ 배지가 붙어요)'],
    [u.photos.length > 0, '사진을 1장 이상 올려 보세요 (매칭 확률이 높아져요)'],
    [u.photos.length > 1, '사진을 2장 이상 올려 보세요'],
    [u.bio.length >= 40, '자기소개를 40자 이상 써 보세요'],
    [u.interests.length >= 5, '관심사를 5개 이상 골라 보세요'],
    [!!u.height, '키를 입력해 보세요'],
    [!!(u.prompt && u.prompt.a), '"요즘 빠져 있는 것"에 답해 보세요'],
  ];
  const done = checks.filter(c => c[0]).length;
  return { pct: Math.round(((done + 4) / (checks.length + 4)) * 100), todo: checks.filter(c => !c[0]).map(c => c[1]) };
}
function renderProfile() {
  setTitle('내 프로필');
  const u = state.user, me = meAsProfile(), c = completeness(u);
  const matchN = Object.keys(state.matches).filter(id => !isBlocked(id)).length;
  const likeN = Object.values(state.swiped).filter(v => v === 'like').length;
  shell({ title: '내 프로필', active: 'profile', right: `<button class="icon-btn" type="button" id="to-settings" aria-label="설정">${ICON.gear}</button>`, body: `
    <div class="me-head">${avatar(me)}<h2>${esc(u.name)}, ${u.age}${vcheck(u)}</h2><p>${esc(u.job)} · ${esc(u.region)}</p>${badges(u, 'light center')}</div>
    <div class="card-box"><h3>프로필 완성도 <span style="color:var(--primary)">${c.pct}%</span></h3>
      <div class="meter" role="progressbar" aria-label="프로필 완성도" aria-valuenow="${c.pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${c.pct}%"></i></div>
      ${c.todo.length ? `<ul class="todo">${c.todo.slice(0, 3).map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p style="margin:6px 0 0;color:var(--muted);font-size:14px">완벽해요! 🎉</p>'}
      <a class="btn btn-primary btn-block" href="#/edit" style="margin-top:14px">프로필 수정하기</a></div>
    <div class="card-box"><h3>신분·인증</h3>
      <div class="row-item"><span>신분</span><strong>${STATUS[u.status].ic} ${STATUS[u.status].l}</strong></div>
      <div class="row-item"><span>${fieldLabel(u.status)}</span><strong>${esc(u.field)}</strong></div>
      <div style="margin-top:8px">${verifyBox(u.verified, u.status)}</div></div>
    <div class="card-box"><h3>활동</h3>
      <div class="row-item"><span>보낸 좋아요</span><strong>${likeN}</strong></div>
      <div class="row-item"><span>매칭</span><strong>${matchN}</strong></div></div>
    <div class="card-box"><h3>소개</h3><p style="margin:0;white-space:pre-wrap">${esc(u.bio)}</p>
      ${u.prompt && u.prompt.a ? `<div class="prompt-box"><div class="q">요즘 빠져 있는 것</div><div class="a">${esc(u.prompt.a)}</div></div>` : ''}
      <h3 style="margin-top:14px">관심사</h3><div class="tags-dark">${u.interests.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>
      <dl class="kv" style="margin-top:14px"><dt>성별</dt><dd>${genderLabel(u.gender)}</dd>${u.height ? `<dt>키</dt><dd>${u.height}cm</dd>` : ''}<dt>만나고 싶은 상대</dt><dd>${u.interestedIn === 'A' ? '모두' : genderLabel(u.interestedIn)}</dd></dl></div>` });
  $app.querySelector('#to-settings').onclick = () => go('settings');
  const vb = $app.querySelector('#do-verify');
  if (vb) vb.onclick = () => openVerifySheet(u.status, v => { u.verified = v; u.avoidKnown = true; save(); renderProfile(); askSameOrg(u).then(renderProfile); });
}
function renderEdit() {
  setTitle('프로필 수정');
  const u = state.user;
  const e = { ...u, photos: [...u.photos], interests: [...u.interests], prompt: { ...(u.prompt || { a: '' }) } };
  const draw = () => {
    shell({ title: '프로필 수정', back: 'profile', body: `
      <div class="field"><span class="label">사진 <span class="opt">(최대 3장, 첫 번째가 대표 사진)</span></span>${photoGrid(e.photos)}</div>
      <div class="field"><label for="e-nick">닉네임</label><input class="input" id="e-nick" maxlength="10" value="${esc(e.name)}"></div>
      <div class="field"><label for="e-bio">자기소개</label><textarea class="input" id="e-bio" maxlength="300">${esc(e.bio)}</textarea><div class="counter"><span id="e-bio-n">${e.bio.length}</span>/300</div></div>
      <div class="field"><label for="e-prompt">요즘 빠져 있는 것 <span class="opt">(선택)</span></label><input class="input" id="e-prompt" maxlength="40" placeholder="예: 동네 빵집 도장 깨기" value="${esc(e.prompt.a)}"></div>
      <div class="field" role="radiogroup" aria-labelledby="lb-es"><span class="label" id="lb-es">신분</span><div class="seg">
        ${Object.entries(STATUS).map(([v, st]) => `<input type="radio" name="es" id="es-${v}" value="${v}" ${e.status === v ? 'checked' : ''}><label for="es-${v}">${st.ic} ${st.l}</label>`).join('')}</div>
        ${u.verified && e.status !== u.status ? '<div class="error">신분을 바꾸면 인증 배지가 사라지고 다시 인증해야 해요.</div>' : ''}</div>
      <div class="field"><label for="e-field">${fieldLabel(e.status)}</label><select class="input" id="e-field"><option value="">선택해 주세요</option>${fieldOptions(e.status).map(o => `<option ${e.field === o ? 'selected' : ''}>${o}</option>`).join('')}</select></div>
      <div class="field"><label for="e-job">${jobLabel(e.status).l}</label><input class="input" id="e-job" maxlength="20" placeholder="${jobLabel(e.status).ph}" value="${esc(e.job)}"></div>
      <div class="field"><label for="e-region">지역</label><select class="input" id="e-region">${REGIONS.map(r => `<option ${e.region === r ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
      <div class="field"><label for="e-height">키 <span class="opt">(선택)</span></label><input class="input" id="e-height" type="number" inputmode="numeric" min="120" max="230" placeholder="cm" value="${e.height || ''}"></div>
      <div class="field" role="radiogroup" aria-labelledby="lb-ei"><span class="label" id="lb-ei">만나고 싶은 상대</span><div class="seg">
        ${[['F', '여성'], ['M', '남성'], ['A', '모두']].map(([v, l]) => `<input type="radio" name="ei" id="ei-${v}" value="${v}" ${e.interestedIn === v ? 'checked' : ''}><label for="ei-${v}">${l}</label>`).join('')}</div></div>
      <div class="field"><span class="label">관심사 <span class="opt" id="e-cnt">(${e.interests.length}/10)</span></span>
        <div class="chips">${INTERESTS.map(t => `<button type="button" class="chip" aria-pressed="${e.interests.includes(t)}" data-t="${t}">${t}</button>`).join('')}</div></div>
      <div class="error" id="e-err" role="alert"></div>
      <div style="position:sticky;bottom:0;background:var(--bg);padding:12px 0 calc(8px + env(safe-area-inset-bottom));display:grid;grid-template-columns:1fr 2fr;gap:10px">
        <a class="btn btn-ghost" href="#/profile">취소</a><button class="btn btn-primary" type="button" id="e-save">저장하기</button></div>` });
    const q = s => $app.querySelector(s);
    q('#e-nick').oninput = ev => e.name = ev.target.value;
    q('#e-bio').oninput = ev => { e.bio = ev.target.value; q('#e-bio-n').textContent = e.bio.length; };
    q('#e-prompt').oninput = ev => e.prompt.a = ev.target.value;
    q('#e-job').oninput = ev => e.job = ev.target.value;
    q('#e-field').onchange = ev => e.field = ev.target.value;
    $app.querySelectorAll('input[name=es]').forEach(r => r.onchange = () => {
      e.status = r.value;
      if (!fieldOptions(e.status).includes(e.field)) e.field = '';
      const y = window.scrollY; draw(); window.scrollTo(0, y);
    });
    q('#e-region').onchange = ev => e.region = ev.target.value;
    q('#e-height').oninput = ev => e.height = ev.target.value;
    $app.querySelectorAll('input[name=ei]').forEach(r => r.onchange = () => e.interestedIn = r.value);
    $app.querySelectorAll('.chip').forEach(c => c.onclick = () => {
      const t = c.dataset.t, on = e.interests.includes(t);
      if (!on && e.interests.length >= 10) { toast('관심사는 최대 10개까지예요.'); return; }
      e.interests = on ? e.interests.filter(x => x !== t) : [...e.interests, t];
      c.setAttribute('aria-pressed', String(!on));
      q('#e-cnt').textContent = `(${e.interests.length}/10)`;
    });
    bindPhotos($app, e.photos, () => { const y = window.scrollY; draw(); window.scrollTo(0, y); });
    q('#e-save').onclick = () => {
      const err = stepError('basic', { nickname: e.name, birth: u.birth, gender: u.gender, interestedIn: e.interestedIn })
        || stepError('more', { status: e.status, field: e.field, region: e.region, job: e.job, height: e.height ?? '' })
        || stepError('interests', e) || stepError('intro', e);
      if (err) { q('#e-err').textContent = err; q('#e-err').scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
      state.user = { ...u, name: e.name.trim(), bio: e.bio.trim(), job: e.job.trim(), region: e.region, height: e.height ? +e.height : null,
        interestedIn: e.interestedIn, interests: e.interests, photos: e.photos, prompt: { q: '요즘 빠져 있는 것', a: e.prompt.a.trim() },
        status: e.status, field: e.field, verified: e.status === u.status ? u.verified : null };
      save(); go('profile');
      toast(u.verified && e.status !== u.status ? '저장했어요. 신분이 바뀌어서 인증을 다시 해 주세요.' : '프로필을 저장했어요.');
    };
  };
  draw();
}

/* ================= 설정 ================= */
function renderSettings() {
  setTitle('설정');
  const st = state.settings;
  const blocked = state.blocked.map(byId).filter(Boolean);
  shell({ title: '설정', back: 'profile', body: `
    <div class="card-box"><h3>화면</h3>
      <div class="row-item"><label for="s-theme">테마</label><select class="input small" id="s-theme">
        ${[['system', '기기 설정 따르기'], ['light', '밝게'], ['dark', '어둡게']].map(([v, l]) => `<option value="${v}" ${st.theme === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
    <div class="card-box"><h3>알림</h3>
      <div class="row-item"><div><label for="s-notify">새 매칭·메시지 알림</label><div class="sub">정식 앱에서 푸시 알림으로 받아요</div></div>
        <span class="switch"><input type="checkbox" role="switch" id="s-notify" ${st.notify ? 'checked' : ''}><span></span></span></div>
      <div class="row-item"><div><label for="s-mkt">이벤트·혜택 알림</label><div class="sub">선택 사항이에요</div></div>
        <span class="switch"><input type="checkbox" role="switch" id="s-mkt" ${state.user.marketing ? 'checked' : ''}><span></span></span></div></div>
    <div class="card-box"><h3>같은 학교·회사 사람</h3>
      ${sameOrgRow('s-avoid', state.user)}
      ${state.user.verified || state.user.status === 'other' ? '' : '<a class="btn btn-ghost btn-block" href="#/profile" style="margin-top:8px">인증하러 가기</a>'}</div>
    <div class="card-box"><h3>차단 목록 <span style="color:var(--muted);font-weight:500">${blocked.length}명</span></h3>
      ${blocked.length ? blocked.map(p => `<div class="row-item"><span style="display:flex;gap:10px;align-items:center">${avatar(p, 'av-xs')}${esc(p.name)}</span><button class="btn btn-ghost" style="min-height:38px;padding:0 14px" type="button" data-unblock="${p.id}">차단 해제</button></div>`).join('') : '<p style="margin:0;color:var(--muted);font-size:14px">차단한 사람이 없어요.</p>'}</div>
    <div class="card-box"><h3>정보</h3>
      <div class="row-item"><a href="#/terms">이용약관</a></div>
      <div class="row-item"><a href="#/privacy">개인정보 처리방침</a></div>
      <div class="row-item"><a href="#/">서비스 소개 페이지</a></div></div>
    <div class="card-box"><h3>계정</h3>
      <p style="margin:0 0 12px;color:var(--muted);font-size:14px">체험판은 모든 정보가 이 기기에만 저장돼요.</p>
      <button class="btn btn-danger btn-block" type="button" id="s-reset">모든 데이터 삭제하고 탈퇴</button></div>` });
  const q = s => $app.querySelector(s);
  q('#s-theme').onchange = ev => { st.theme = ev.target.value; save(); applyTheme(); };
  q('#s-notify').onchange = ev => { st.notify = ev.target.checked; save(); toast(st.notify ? '알림을 켰어요.' : '알림을 껐어요.'); };
  q('#s-mkt').onchange = ev => { state.user.marketing = ev.target.checked; save(); };
  q('#s-avoid').onchange = ev => {
    state.user.avoidKnown = !ev.target.checked; save();
    const k = orgKind(state.user);
    toast(ev.target.checked ? `같은 ${k} 사람도 추천돼요. (서로 괜찮다고 한 경우만)` : `같은 ${k} 사람은 서로 보이지 않아요.`);
  };
  $app.querySelectorAll('[data-unblock]').forEach(b => b.onclick = () => {
    const id = b.dataset.unblock;
    state.blocked = state.blocked.filter(x => x !== id); save(); renderSettings();
    toast(`${byId(id).name}님 차단을 해제했어요.`);
  });
  q('#s-reset').onclick = async () => {
    const ok = await confirmDialog({ title: '정말 탈퇴할까요?', body: '프로필, 매칭, 대화가 모두 지워지고 되돌릴 수 없어요.', ok: '삭제하고 탈퇴', danger: true });
    if (!ok) return;
    state = defaultState();
    try { localStorage.removeItem(STORE_KEY); } catch {}
    applyTheme(); go(''); toast('모든 데이터를 지웠어요. 이용해 주셔서 고마워요.');
  };
}

/* ---------------- 시작 ---------------- */
applyTheme();
route();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
