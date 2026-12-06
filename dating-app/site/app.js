'use strict';
/*
 * 루담 — 소개팅 웹앱
 * - 서버(server/server.js)로 열면 '서버 모드': 실제 가입·본인인증·매칭·채팅
 * - 파일로 바로 열면 '체험판': 예시 프로필로 동작하고 모든 데이터는 이 브라우저에만 저장
 */

const STORE_KEY = 'rudam:v1';          // 체험판 저장소
const SERVER_KEY = 'rudam:server:v1';  // 서버 모드에서 이 기기에만 두는 설정(테마·필터·가입 중 입력값)
const MIN_AGE = 19;
const $app = document.getElementById('app');

/* ---------------- 저장소 ---------------- */
function defaultState() {
  return {
    user: null,
    intros: [],          // 매니저가 보낸 소개 [{ id, person, note, at, expiresAt, mine: null|'yes'|'no' }]
    introNotice: null,   // 'notMatched': 지난 소개가 이어지지 않았어요
    introTotal: 0,
    introSeen: [],       // 체험판: 이미 소개받은 예시 프로필
    matches: {},         // id -> { at, unread }
    messages: {},        // id -> [{ from: 'me'|'them', text, at }]
    blocked: [],
    reports: [],
    settings: { notify: true, theme: 'system' },
    tipClosed: false,
    draft: null,         // 가입 중 입력값
  };
}
function load() {
  try {
    // 이름을 바꾸기 전(첫눈) 체험판 데이터를 이어서 써요
    const OLD = 'cheotnun:v1';
    if (!localStorage.getItem(STORE_KEY) && localStorage.getItem(OLD)) { localStorage.setItem(STORE_KEY, localStorage.getItem(OLD)); localStorage.removeItem(OLD); }
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const s = Object.assign(defaultState(), JSON.parse(raw));
    // 예전 체험판(스와이프 방식)의 필터를 '원하는 상대'로 옮겨요
    if (s.user && !s.user.prefs) { const f = s.filters || {}; s.user.prefs = { ageMin: f.ageMin || 19, ageMax: f.ageMax || 45, maxDist: f.maxDist || 100 }; }
    delete s.filters; delete s.swiped; delete s.lastPass;
    if (!Array.isArray(s.introSeen)) s.introSeen = [];
    // 신분 기능이 생기기 전에 가입한 사람
    if (s.user && !s.user.status) Object.assign(s.user, { status: 'worker', field: '기타', verified: null, avoidKnown: true });
    if (s.draft && !('status' in s.draft)) Object.assign(s.draft, { status: '', field: '', verified: null, avoidKnown: null });
    return s;
  } catch { return null; }
}
let state = defaultState();
let SERVER = null;              // 서버 설정 (/api/config). null 이면 체험판
const DEMO_PROFILES = PROFILES.slice();
function loadPrefs() {
  const s = defaultState();
  try {
    const p = JSON.parse(localStorage.getItem(SERVER_KEY) || '{}');
    for (const k of ['settings', 'tipClosed', 'draft']) if (k in p) s[k] = p[k];
  } catch {}
  return s;
}
let storageWarned = false;
function save() {
  try {
    if (SERVER) {
      const { settings, tipClosed, draft } = state;
      localStorage.setItem(SERVER_KEY, JSON.stringify({ settings, tipClosed, draft }));
    } else localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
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
function distText(km) { if (km == null) return ''; return km < 1 ? '1km 이내' : km >= 100 ? `${Math.round(km / 10) * 10}km` : `${km}km`; }
function timeText(ts) {
  const d = new Date(ts), now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
}
function avatarStyle(p) { return `background: linear-gradient(150deg, hsl(${p.hue} 42% 74%), hsl(${(p.hue + 25) % 360} 38% 60%));`; }
const initial = p => esc(String(p.name || '?').trim().slice(0, 1));
function avatar(p, cls = '') {
  const photo = p.photos && p.photos[0];
  return `<div class="av-c ${cls}" style="${avatarStyle(p)}" aria-hidden="true">${photo ? `<img src="${esc(photo)}" alt="">` : `<span class="ini">${initial(p)}</span>`}</div>`;
}
function meAsProfile() {
  const u = state.user;
  return { ...u, emoji: u.gender === 'M' ? '🙂' : u.gender === 'F' ? '😊' : '🙂', hue: 345 };
}
const svg = (d, w = 22, extra = '') => `<svg ${extra} width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"  aria-hidden="true">${d}</svg>`;
const P = {
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
  chat: '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5z"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  badge: '<path d="M12 2l2.4 2.1 3.2-.3.7 3.1 2.8 1.6-1.3 2.9 1.3 2.9-2.8 1.6-.7 3.1-3.2-.3L12 22l-2.4-2.1-3.2.3-.7-3.1-2.8-1.6L4.2 12 2.9 9.1l2.8-1.6.7-3.1 3.2.3z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  eyeoff: '<path d="M17.9 17.9A10 10 0 0 1 12 20c-7 0-10-8-10-8a17 17 0 0 1 5-5.9M9.9 4.2A9 9 0 0 1 12 4c7 0 10 8 10 8a17 17 0 0 1-2.2 3.2M14.1 14.1a3 3 0 1 1-4.2-4.2M2 2l20 20"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  flag: '<path d="M4 22V4M4 15s1-1 4-1 5 2 8 2 4-1 4-1V4s-1 1-4 1-5-2-8-2-4 1-4 1"/>',
  slash: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  heartoff: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/><path d="M3 3l18 18"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m16 8-2 6-6 2 2-6z"/>',
};
const LOGO = `루담<span class="logo-mark" aria-hidden="true">${svg(P.heart, 18, 'fill="currentColor" stroke="none"')}</span>`;
const emptyIcon = name => `<div class="empty-ic" aria-hidden="true">${svg(P[name], 28)}</div>`;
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
    ${p.verified ? `<span class="pill ok" title="학교·회사 메일로 인증했어요">${svg(P.check, 12, 'stroke-width="3"')}${verifiedLabel(p.status)}</span>`
      : p.status !== 'other' ? `<span class="pill">${st.l}</span>` : ''}
    <span class="pill">${esc(p.field)}</span></div>`;
}
const vcheck = p => (p.verified ? ` <span class="vcheck" title="인증된 사용자" aria-label="인증됨">${svg(P.check, 10, 'stroke-width="3.5"')}</span>` : '');
function genderLabel(g) { return { M: '남성', F: '여성', X: '기타' }[g] || ''; }
// 지역 고르기: 시·도 → 시·군·구 (값은 '서울 강남구' 형식)
function splitRegion(r) {
  const i = (r || '').indexOf(' ');
  const sido = i > 0 ? r.slice(0, i) : '', gu = i > 0 ? r.slice(i + 1) : '';
  return REGION_TREE[sido] && REGION_TREE[sido].includes(gu) ? { sido, gu } : { sido: REGION_TREE[sido] ? sido : '', gu: '' };
}
function guOptions(sido, gu) {
  return `<option value="">${sido ? '시·군·구 선택' : '시·도를 먼저 골라 주세요'}</option>` + (REGION_TREE[sido] || []).map(g => `<option ${g === gu ? 'selected' : ''}>${g}</option>`).join('');
}
function regionPicker(prefix, value, label) {
  const { sido, gu } = splitRegion(value);
  return `<div class="field" role="group" aria-labelledby="${prefix}-rg-l"><span class="label" id="${prefix}-rg-l">${label}</span>
    <div class="region-row">
      <label class="sr-only" for="${prefix}-sido">시·도</label>
      <select class="input" id="${prefix}-sido"><option value="">시·도 선택</option>${Object.keys(REGION_TREE).map(k => `<option ${k === sido ? 'selected' : ''}>${k}</option>`).join('')}</select>
      <label class="sr-only" for="${prefix}-gu">시·군·구</label>
      <select class="input" id="${prefix}-gu" ${sido ? '' : 'disabled'}>${guOptions(sido, gu)}</select>
    </div></div>`;
}
function bindRegion(root, prefix, onChange) {
  const sd = root.querySelector('#' + prefix + '-sido'), gu = root.querySelector('#' + prefix + '-gu');
  sd.onchange = () => {
    const list = REGION_TREE[sd.value] || [];
    gu.innerHTML = guOptions(sd.value, list.length === 1 ? list[0] : '');
    gu.disabled = !sd.value;
    onChange(list.length === 1 ? `${sd.value} ${list[0]}` : '');
    if (list.length > 1) gu.focus();
  };
  gu.onchange = () => onChange(gu.value ? `${sd.value} ${gu.value}` : '');
}
const today = () => new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
const legalInfo = () => (SERVER && SERVER.legal) || {};

/* ---------------- 서버 연결 ---------------- */
async function api(method, url, body) {
  let r;
  try {
    r = await fetch(url, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new Error('인터넷 연결을 확인해 주세요.'); }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && state.user) signedOut('다시 로그인해 주세요.');
  if (!r.ok) throw Object.assign(new Error(data.error || '문제가 생겼어요. 잠시 후 다시 시도해 주세요.'), { status: r.status });
  return data;
}
// 실패하면 알림을 띄우고 null 을 돌려줘요
async function act(fn) { try { return await fn(); } catch (e) { toast(e.message); return null; } }
function upsertPeople(list) {
  for (const p of list || []) { const i = PROFILES.findIndex(x => x.id === p.id); if (i >= 0) PROFILES[i] = p; else PROFILES.push(p); }
}
function applyServer(d) {
  if (!d) return;
  if (d.user) state.user = d.user;
  if (d.matches) state.matches = d.matches;
  if (d.messages) state.messages = d.messages;
  if (d.blocked) state.blocked = d.blocked;
  if (d.people) upsertPeople(d.people);
  if (d.intros) { upsertPeople(d.intros.map(i => i.person)); state.intros = d.intros.map(i => ({ ...i, person: i.person.id })); }
  if ('introNotice' in d) state.introNotice = d.introNotice;
  if ('introTotal' in d) state.introTotal = d.introTotal;
}
function resetLocal() {
  const keep = { settings: state.settings };
  state = Object.assign(defaultState(), keep);
  if (SERVER) PROFILES.length = 0;
}
function signedOut(msg) {
  stopEvents(); resetLocal(); save();
  go(''); if (msg) toast(msg);
}
async function refreshAll() {
  const d = await api('GET', '/api/me').catch(() => null);
  if (d) { applyServer(d); liveRefresh(); }
}
// 실시간 소식 (새 메시지·매칭·대화 종료)
let events = null, eventsBroken = false, chatRedraw = null;
function startEvents() {
  if (!SERVER || events || !state.user) return;
  events = new EventSource('/api/events');
  events.onmessage = e => { try { onServerEvent(JSON.parse(e.data)); } catch {} };
  events.onerror = () => { eventsBroken = true; };
  events.onopen = () => { if (eventsBroken) { eventsBroken = false; refreshAll(); } }; // 끊긴 동안 놓친 소식 다시 받기
}
function stopEvents() { if (events) { events.close(); events = null; } }
function onServerEvent(ev) {
  if (!state.user) return;
  if (ev.type === 'message') {
    const id = ev.with;
    if (!state.matches[id]) return refreshAll();
    (state.messages[id] || (state.messages[id] = [])).push(ev.message);
    if (chatRedraw && chatRedraw.id === id) { chatRedraw.draw(); api('POST', `/api/matches/${id}/read`, {}).catch(() => {}); }
    else { state.matches[id].unread = (state.matches[id].unread || 0) + 1; liveRefresh(); toast(`${(byId(id) || {}).name || '상대'}님이 메시지를 보냈어요.`, { label: '보기', run: () => go('chat/' + id) }); }
  } else if (ev.type === 'match') {
    upsertPeople([ev.person]);
    state.matches[ev.person.id] = { at: ev.at, unread: 0 };
    liveRefresh();
    toast(`새 매칭! ${ev.person.name}님도 만나 보고 싶대요.`, { label: '대화하기', run: () => go('chat/' + ev.person.id) });
  } else if (ev.type === 'intro') {
    refreshAll().then(() => { if (onIntro()) renderIntro(); });
  } else if (ev.type === 'gone') {
    delete state.matches[ev.id]; delete state.messages[ev.id];
    if (chatRedraw && chatRedraw.id === ev.id) { go('matches'); toast('더 이상 이 대화를 이어갈 수 없어요.'); }
    else liveRefresh();
  }
}
// 보고 있는 화면을 흐트러뜨리지 않고 새 소식만 반영
function liveRefresh() {
  const page = location.hash.replace(/^#\/?/, '').split('/')[0];
  if (page === 'matches' && !document.querySelector('.overlay')) return renderMatches();
  if (page === 'intro' && !document.querySelector('.overlay')) return renderIntro();
  const t = document.querySelector('.tabbar');
  if (t) { const cur = t.querySelector('[aria-current]'); t.outerHTML = tabbar(cur ? cur.getAttribute('href').slice(2) : ''); }
}

/* ---------------- 휴대폰 본인인증 ---------------- */
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('본인인증 창을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.'));
    document.head.appendChild(s);
  });
}
async function portoneIdentity() {
  const { identityVerificationId } = await api('POST', '/api/identity/start', {});
  if (!window.PortOne) await loadScript('https://cdn.portone.io/v2/browser-sdk.js');
  // 모바일은 인증 후 이 주소로 돌아와요 (handleIdentityRedirect)
  const resp = await window.PortOne.requestIdentityVerification({
    storeId: SERVER.identity.storeId, channelKey: SERVER.identity.channelKey, identityVerificationId,
    redirectUrl: location.origin + location.pathname,
  });
  if (!resp || resp.code) throw new Error((resp && resp.message) || '본인인증을 마치지 못했어요.');
  return api('POST', '/api/identity/complete', { identityVerificationId });
}
async function handleIdentityRedirect() {
  const q = new URLSearchParams(location.search);
  const id = q.get('identityVerificationId');
  if (!id) return;
  history.replaceState(null, '', location.pathname + (location.hash || '#/signup'));
  if (q.get('code')) { setTimeout(() => toast(q.get('message') || '본인인증을 마치지 못했어요.'), 300); return; }
  const r = await act(() => api('POST', '/api/identity/complete', { identityVerificationId: id }));
  if (r) await identityResult(r);
}
// 본인인증 결과: 이미 가입한 사람이면 로그인, 아니면 가입을 이어가요
async function identityResult(r) {
  if (r.login) return loggedIn('이미 가입한 계정이 있어서 로그인했어요.');
  const d = draft();
  Object.assign(d, { identity: { token: r.token, birth: r.birth, gender: r.gender, age: r.age }, birth: r.birth, gender: r.gender });
  save();
  const agreed = CONSENTS.every(c => !c.required || d.agree[c.key]);
  obStep = agreed ? STEPS.indexOf('email') : 0;
  if (location.hash === '#/signup') renderSignup(); else go('signup');
}
function identityHTML() {
  if (SERVER && SERVER.identity.provider === 'portone') {
    return `<div class="card-box"><p class="sub" style="margin:0 0 12px">통신사 본인인증 창이 열려요. 이름과 휴대폰 번호는 인증에만 쓰고 저장하지 않아요. 생년월일과 성별만 받아서 나이 확인과 추천에 써요.</p>
      <button class="btn btn-primary btn-block" type="button" id="idv">휴대폰 본인인증하기</button></div>`;
  }
  const max = new Date(); max.setFullYear(max.getFullYear() - MIN_AGE);
  return `<p class="notice">${SERVER ? '개발 모드예요. 실제 통신사 인증 대신 입력한 정보로 인증해요. (PortOne 키를 넣으면 실제 본인인증으로 바뀌어요)' : '체험판이라 실제 통신사 인증 대신 입력한 정보로 인증한 것처럼 처리해요.'}</p>
    <div class="field"><label for="id-name">이름</label><input class="input" id="id-name" maxlength="20" autocomplete="name" placeholder="실명"></div>
    <div class="field"><label for="id-phone">휴대폰 번호</label><input class="input" id="id-phone" inputmode="tel" autocomplete="tel" maxlength="13" placeholder="010-1234-5678"></div>
    <div class="field"><label for="id-birth">생년월일</label><input class="input" id="id-birth" type="date" max="${max.toISOString().slice(0, 10)}" min="1925-01-01"></div>
    <div class="field" role="radiogroup" aria-labelledby="lb-idg"><span class="label" id="lb-idg">성별</span><div class="seg">
      <input type="radio" name="idg" id="idg-F" value="F"><label for="idg-F">여성</label><input type="radio" name="idg" id="idg-M" value="M"><label for="idg-M">남성</label></div></div>
    <div class="error" id="id-err" role="alert"></div>
    <button class="btn btn-primary btn-block" type="button" id="idv">인증하기</button>`;
}
function bindIdentity(root, onResult) {
  const btn = root.querySelector('#idv');
  if (!btn) return;
  btn.onclick = async () => {
    const err = root.querySelector('#id-err');
    btn.classList.add('pending'); btn.disabled = true;
    try {
      if (SERVER && SERVER.identity.provider === 'portone') return await onResult(await portoneIdentity());
      const v = id => root.querySelector(id).value.trim();
      const g = root.querySelector('input[name=idg]:checked');
      const body = { name: v('#id-name'), phone: v('#id-phone'), birth: v('#id-birth'), gender: g ? g.value : '' };
      const age = calcAge(body.birth);
      const e = body.name.length < 2 ? '이름을 입력해 주세요.' : !/^01[016789]\d{7,8}$/.test(body.phone.replace(/\D/g, '')) ? '휴대폰 번호를 확인해 주세요.'
        : age === null ? '생년월일을 입력해 주세요.' : age < MIN_AGE ? `만 ${MIN_AGE}세 이상만 이용할 수 있어요.` : !body.gender ? '성별을 선택해 주세요.' : '';
      if (e) { err.textContent = e; return; }
      if (SERVER) return await onResult(await api('POST', '/api/identity/dev', body));
      await onResult({ login: false, token: 'demo', birth: body.birth, gender: body.gender, age });
    } catch (e) { if (err) err.textContent = e.message; else toast(e.message); }
    finally { if (btn.isConnected) { btn.classList.remove('pending'); btn.disabled = false; } }
  };
}
/* ---------------- 이메일 인증번호 (로그인·가입·변경) ---------------- */
// purpose 'verify': 내 메일인지 확인하고 표(ticket)를 받아요 / 'reset': 비밀번호 찾기 (인증번호는 새 비밀번호와 함께 보내요)
const LOGIN_EMAIL_RE = /^[^\s@"<>(),;:\\]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
function emailCodeHTML(email = '') {
  return `<div class="field"><label for="ec-email">이메일</label><input class="input" id="ec-email" type="email" inputmode="email" autocomplete="email" maxlength="254" placeholder="example@gmail.com" value="${esc(email)}"></div>
    <div id="ec-code-box" hidden>
      <div class="field"><label for="ec-code">인증번호 6자리</label><input class="input" id="ec-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="메일로 받은 숫자"></div>
      <p class="notice" id="ec-dev" hidden></p>
      <p class="sub" style="margin:-4px 0 12px">메일이 안 보이면 스팸함을 확인해 주세요. <button class="linkish" type="button" id="ec-resend">다시 받기</button></p>
    </div>
    <div class="error" id="ec-err" role="alert"></div>
    <button class="btn btn-primary btn-block" type="button" id="ec-btn">인증번호 받기</button>`;
}
function bindEmailCode(root, { purpose, onDone }) {
  const $ = q => root.querySelector(q);
  const btn = $('#ec-btn'), err = $('#ec-err'), emailIn = $('#ec-email'), codeIn = $('#ec-code');
  let ticket = null, demoCode = null, sentTo = '';
  const send = async () => {
    const email = emailIn.value.trim().toLowerCase();
    if (!LOGIN_EMAIL_RE.test(email)) { err.textContent = '이메일 주소를 확인해 주세요.'; emailIn.focus(); return; }
    err.textContent = '';
    btn.disabled = true;
    try {
      let dev = null;
      if (SERVER) { const r = await api('POST', '/api/auth/email/send', { email }); ticket = r.ticket; dev = r.devCode; }
      else { ticket = 'demo'; demoCode = dev = String(Math.floor(100000 + Math.random() * 900000)); }
      sentTo = email;
      $('#ec-code-box').hidden = false;
      const devBox = $('#ec-dev');
      devBox.hidden = !dev;
      if (dev) devBox.innerHTML = `${SERVER ? '개발 모드라 메일을 보내지 않았어요.' : '체험판이라 실제 메일은 보내지 않아요.'} 인증번호: <strong style="color:var(--text);letter-spacing:2px">${esc(dev)}</strong>`;
      btn.textContent = '확인';
      codeIn.value = ''; codeIn.focus();
      toast(`${email}로 인증번호를 보냈어요.`);
    } catch (e) { err.textContent = e.message; }
    finally { btn.disabled = false; }
  };
  const confirm = async () => {
    const code = codeIn.value.trim();
    if (!/^\d{6}$/.test(code)) { err.textContent = '메일로 받은 6자리 숫자를 입력해 주세요.'; codeIn.focus(); return; }
    err.textContent = '';
    btn.disabled = true;
    try {
      if (!SERVER) { if (code !== demoCode) throw new Error('인증번호가 맞지 않아요.'); return await onDone({ ticket: 'demo', code, email: sentTo }); }
      if (purpose === 'reset') return await onDone({ ticket, code, email: sentTo });
      const r = await api('POST', '/api/auth/email/verify', { ticket, code });
      await onDone({ ticket: r.ticket, email: sentTo });
    } catch (e) {
      err.textContent = e.message;
    } finally { if (btn.isConnected) btn.disabled = false; }
  };
  // 메일 주소를 고치면 처음부터 다시
  emailIn.oninput = () => { if (ticket && emailIn.value.trim().toLowerCase() !== sentTo) { ticket = null; $('#ec-code-box').hidden = true; btn.textContent = '인증번호 받기'; } };
  btn.onclick = () => (ticket ? confirm() : send());
  $('#ec-resend').onclick = send;
  [emailIn, codeIn].forEach(i => i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); btn.click(); } });
}
// 회원 비밀번호: 8자 이상, 영문과 숫자를 함께 (서버와 같은 규칙)
function pwError(pw) {
  if (pw.length < 8) return '비밀번호는 8자 이상으로 정해 주세요.';
  if (pw.length > 64) return '비밀번호는 64자까지 쓸 수 있어요.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return '비밀번호에 영문과 숫자를 함께 넣어 주세요.';
  return '';
}
const pwFieldsHTML = (label = '비밀번호') => `<div class="field"><label for="pw-1">${label}</label><div class="pw-wrap"><input class="input" id="pw-1" type="password" autocomplete="new-password" maxlength="64" placeholder="영문과 숫자를 섞어 8자 이상"><button class="pw-eye" type="button" aria-label="비밀번호 보기" data-eye="pw-1">보기</button></div></div>
  <div class="field"><label for="pw-2">${label} 확인</label><input class="input" id="pw-2" type="password" autocomplete="new-password" maxlength="64" placeholder="한 번 더 입력해 주세요"></div>`;
function bindEyes(root) {
  root.querySelectorAll('[data-eye]').forEach(b => b.onclick = () => {
    const i = root.querySelector('#' + b.dataset.eye), show = i.type === 'password';
    i.type = show ? 'text' : 'password'; b.textContent = show ? '숨기기' : '보기'; b.setAttribute('aria-label', show ? '비밀번호 숨기기' : '비밀번호 보기');
  });
}
function newPwError(root) {
  const a = root.querySelector('#pw-1').value, b = root.querySelector('#pw-2').value;
  return pwError(a) || (a !== b ? '비밀번호가 서로 달라요. 다시 확인해 주세요.' : '');
}
// 비밀번호 찾기: 메일 인증번호 → 새 비밀번호
function openPasswordReset(email = '') {
  const el = openSheet(`<h2>비밀번호 찾기</h2>
    <p class="sub" style="margin-top:-4px">가입한 이메일로 인증번호를 보내 드려요. 확인하면 새 비밀번호를 정할 수 있어요.</p>
    <div id="rs-box">${emailCodeHTML(email)}</div>
    <div class="sheet-actions"><button class="btn btn-ghost btn-block" type="button" id="rs-close">닫기</button></div>`, { label: '비밀번호 찾기' });
  el.querySelector('#rs-close').onclick = closeSheet;
  bindEmailCode(el.querySelector('#rs-box'), { purpose: 'reset', onDone: v => {
    const box = el.querySelector('#rs-box');
    box.innerHTML = `<p class="notice">${esc(v.email)} 확인을 마쳤어요. 새 비밀번호를 정해 주세요.</p>${pwFieldsHTML('새 비밀번호')}<div class="error" id="rs-err" role="alert"></div><button class="btn btn-primary btn-block" type="button" id="rs-go">비밀번호 바꾸고 로그인</button>`;
    bindEyes(box);
    box.querySelector('#pw-1').focus();
    box.querySelector('#rs-go').onclick = async () => {
      const err = box.querySelector('#rs-err'), e = newPwError(box);
      if (e) { err.textContent = e; return; }
      try {
        await api('POST', '/api/auth/password/reset', { ticket: v.ticket, code: v.code, password: box.querySelector('#pw-1').value });
        closeSheet(); await loggedIn('비밀번호를 바꾸고 로그인했어요. 다른 기기는 모두 로그아웃됐어요.');
      } catch (e2) {
        err.textContent = e2.message;
        if (/인증번호/.test(e2.message)) { closeSheet(); openPasswordReset(v.email); toast(e2.message); }
      }
    };
  } });
}
async function loggedIn(msg) {
  applyServer(await api('GET', '/api/me')); startEvents();
  state.draft = null; obStep = 0; save();
  go('intro');
  setTimeout(() => toast(state.user && (!state.user.loginEmail || !state.user.hasPassword) ? '로그인했어요. 설정에서 로그인 이메일과 비밀번호를 정해 주세요.' : msg), 300);
}

function openLegal(key) {
  const doc = LEGAL_DOCS[key];
  const s = openSheet(`<h2>${esc(doc.title)}</h2><div class="legal-body">${legalHTML(key, legalInfo())}</div>
    <div class="sheet-actions"><button class="btn btn-primary" type="button" id="lg-ok">확인</button></div>`, { label: doc.title });
  s.querySelector('#lg-ok').onclick = closeSheet;
}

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
const APP_PAGES = ['intro', 'matches', 'chat', 'profile', 'edit', 'settings'];
function go(path) { location.hash = '#/' + path; }
// 화면 이동 직후에 띄운 알림(예: '저장했어요')은 지우지 않아요
function clearToast(force = true) { if (!force && Date.now() - toastAt < 500) return; const w = document.querySelector('.toast-wrap'); if (w) w.innerHTML = ''; clearTimeout(toastTimer); }
function route() {
  closeSheet();
  clearToast(false);
  clearTimeout(replyTimer);
  chatRedraw = null;
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  if (parts[0] === 'discover') { go('intro'); return; } // 예전 주소
  const page = parts[0] || '';
  const arg = decodeURIComponent(parts[1] || '');
  document.onkeydown = null;
  if (APP_PAGES.includes(page) && !state.user) { go('signup'); return; }
  if ((page === 'signup' || page === 'login') && state.user) { go('intro'); return; }
  if (page === 'login' && !SERVER) { go('signup'); return; }
  document.body.classList.toggle('in-app', APP_PAGES.includes(page) || page === 'signup' || page === 'login');
  window.scrollTo(0, 0);
  switch (page) {
    case '': return renderLanding();
    case 'terms': return renderDoc('terms');
    case 'privacy': return renderDoc('privacy');
    case 'legal': return LEGAL_DOCS[arg] ? renderDoc(arg) : renderNotFound();
    case 'signup': return renderSignup();
    case 'login': return renderLogin();
    case 'intro': return renderIntro();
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
  if (SERVER || e.key !== STORE_KEY) return;
  state = load() || defaultState();
  applyTheme();
  if (!location.hash.startsWith('#/chat/') && !location.hash.startsWith('#/edit') && !location.hash.startsWith('#/signup')) route();
});

function setTitle(t) { document.title = t ? `${t} · 루담` : '루담 — 천천히, 진심으로'; }

/* ---------------- 공통 레이아웃 ---------------- */
function unreadTotal() {
  return Object.entries(state.matches).reduce((n, [id, m]) => n + (isBlocked(id) ? 0 : (m.unread || 0)), 0);
}
function newMatchCount() {
  return Object.keys(state.matches).filter(id => !isBlocked(id) && !state.matches[id].seen && !(state.messages[id] || []).length).length;
}
function tabbar(active) {
  const badgeN = unreadTotal() + newMatchCount();
  const introN = (state.intros || []).filter(i => !i.mine && byId(i.person) && !isBlocked(i.person)).length;
  const tab = (key, icon, label, extra = '') =>
    `<a href="#/${key}" ${active === key ? 'aria-current="page"' : ''}><span class="ti" aria-hidden="true">${icon}</span>${label}${extra}</a>`;
  return `<nav class="tabbar" aria-label="주요 메뉴">
    ${tab('intro', svg(P.heart, 24), '소개', introN ? `<span class="badge" aria-label="새 소개 ${introN}개">${introN}</span>` : '')}
    ${tab('matches', svg(P.chat, 24), '매칭·대화', badgeN ? `<span class="badge" aria-label="새 소식 ${badgeN}개">${badgeN > 99 ? '99+' : badgeN}</span>` : '')}
    ${tab('profile', svg(P.user, 24), '내 프로필')}
  </nav>`;
}
function shell({ title, right = '', body, active, back }) {
  $app.innerHTML = `<div class="app">
    <header class="topbar">
      ${back ? `<button class="icon-btn" type="button" data-back aria-label="뒤로 가기">${svg(P.back, 24)}</button>` : ''}
      ${title ? `<h1>${title}</h1>` : `<a class="logo" href="#/" aria-label="루담 홈">${LOGO}</a>`}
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
  const p1 = DEMO_PROFILES[0];
  const started = !!state.user;
  $app.innerHTML = `<div class="landing">
    <nav class="l-nav" aria-label="사이트 메뉴">
      <a class="logo" href="#/">${LOGO}</a>
      <span style="display:flex;gap:8px">${SERVER && !started ? '<a class="btn btn-ghost" href="#/login">로그인</a>' : ''}<a class="btn btn-primary" href="#/${started ? 'intro' : 'signup'}">${started ? '앱 열기' : '시작하기'}</a></span>
    </nav>
    <main>
      <section class="hero">
        <div>
          <h1>천천히, 진심으로.<br><em>통하는 사람</em>을 만나요</h1>
          <p>사진만 보고 넘기는 앱이 아니에요. 루담 매니저가 프로필을 하나하나 보고 잘 맞을 것 같은 분을 골라 소개해 드려요. 둘 다 '만나 볼게요'를 눌러야 대화가 열려요.</p>
          <div class="hero-cta">
            <a class="btn btn-primary" href="#/${started ? 'intro' : 'signup'}">${started ? '소개 보러 가기' : '무료로 시작하기'}</a>
            ${!SERVER && !started ? '<button class="btn btn-ghost" type="button" data-guest>가입 없이 둘러보기</button>' : '<a class="btn btn-ghost" href="#how">어떻게 만나나요?</a>'}
          </div>
          <p class="hero-note"><span class="age19" aria-label="19세 이용불가">19</span>만 19세 이상 · 본인인증 · 학교·회사 인증</p>
        </div>
        <div class="phone" aria-hidden="true">
          <div class="mini-card" style="${avatarStyle(p1)}">
            <div class="face">${initial(p1)}</div>
            <div class="cap"><span class="pill ok" style="font-size:11px">${svg(P.check, 11, 'stroke-width="3"')}직장인 인증</span><br><strong style="font-size:20px">${p1.name} ${p1.age}</strong><br><small>${p1.region} · 공통 관심사 2개</small></div>
          </div>
          <div class="mini-note"><b>매니저 한마디</b>두 분 모두 전시회와 사진을 좋아해요. 편하게 이야기 나눠 보세요.</div>
        </div>
      </section>

      <section class="section" id="how">
        <h2>이렇게 만나요</h2>
        <div class="grid-3">
          <div class="feature"><span class="step-no">1</span><h3>나를 소개해요</h3><p>관심사와 짧은 소개만 쓰면 돼요. 사진은 나중에 올려도 괜찮아요.</p></div>
          <div class="feature"><span class="step-no">2</span><h3>매니저가 골라 소개해요</h3><p>서로 원하는 나이·거리, 관심사와 생활 습관을 보고 일주일에 1~2번, 한 분씩 소개해 드려요. 왜 소개하는지 한마디도 함께 보내요.</p></div>
          <div class="feature"><span class="step-no">3</span><h3>둘 다 좋으면 대화</h3><p>둘 다 '만나 볼게요'를 누르면 대화가 열려요. 공통 관심사로 첫 마디를 추천해 드려서 어색하지 않아요.</p></div>
        </div>
      </section>

      <section class="section">
        <h2>대학생도, 직장인도 믿고 만나요</h2>
        <div class="grid-3">
          <div class="feature"><div class="ic" aria-hidden="true">${svg(P.badge, 22)}</div><h3>학교·회사 메일 인증</h3><p>학교·회사 메일로 인증하면 인증 배지가 붙어요. 매니저가 소개할 때도 참고해서, 더 믿고 만날 수 있어요.</p></div>
          <div class="feature"><div class="ic" aria-hidden="true">${svg(P.eyeoff, 22)}</div><h3>같은 회사·학교는 내가 정해요</h3><p>같은 회사·학교 사람을 만나도 괜찮은지 직접 골라요. 둘 중 한 명이라도 원하지 않으면 서로 소개하지 않아요.</p></div>
          <div class="feature"><div class="ic" aria-hidden="true">${svg(P.lock, 22)}</div><h3>소속은 비공개</h3><p>회사·학교 이름은 공개하지 않아요. 대학생·직장인 여부와 직종(전공 계열)만 보여요.</p></div>
        </div>
      </section>

      <section class="section">
        <h2>안심하고 만나요</h2>
        <div class="grid-3">
          <div class="feature"><div class="ic" aria-hidden="true">${svg(P.shield, 22)}</div><h3>신고·차단은 바로</h3><p>프로필과 대화창 어디서든 두 번만 누르면 신고하거나 차단할 수 있어요. 차단하면 다시는 서로 소개되지 않아요.</p></div>
          <div class="feature"><div class="ic" aria-hidden="true">${svg(P.alert, 22)}</div><h3>사기 예방 알림</h3><p>전화번호·계좌·송금 이야기가 담긴 메시지는 보내기 전에 한 번 더 알려 드려요.</p></div>
          <div class="feature"><div class="ic" aria-hidden="true">${svg(P.pin, 22)}</div><h3>대략적인 거리만</h3><p>정확한 위치는 저장하지 않아요. 시·구 단위와 대략적인 거리만 보여 줘요.</p></div>
        </div>
      </section>

      <section class="section">
        <h2>자주 묻는 질문</h2>
        <div class="faq">
          <details><summary>누가 소개해 주나요?</summary><p>루담 매니저가 직접 프로필을 보고 골라요. 서로 원하는 나이·거리, 관심사, 성격과 생활 습관을 참고하고, 같은 학교·회사를 피하고 싶다고 한 분은 소개하지 않아요.</p></details>
          <details><summary>무료인가요?</summary><p>소개, 매칭, 대화 등 기본 기능은 모두 무료예요. 신고·차단 같은 안전 기능은 앞으로도 절대 유료로 만들지 않아요.</p></details>
          <details><summary>소개는 얼마나 자주 받나요?</summary><p>보통 일주일에 1~2번, 한 분씩 소개해 드려요. 소개를 받으면 3일 안에 답해 주세요. 쉬고 싶을 때는 설정에서 '소개 잠시 쉬기'를 켜면 돼요.</p></details>
          <details><summary>넘기면 상대가 알게 되나요?</summary><p>넘긴 이유는 상대에게 알려지지 않아요. 상대에게는 '이번 소개는 이어지지 않았어요'라고만 보여요. 상대의 답도 내가 먼저 답하기 전에는 알 수 없어요.</p></details>
          <details><summary>불쾌한 메시지를 받았어요.</summary><p>대화창 오른쪽 위 메뉴(⋯)에서 신고하면 그 사람은 자동으로 차단돼요. 운영팀이 내용을 확인해 조치해요.</p></details>
          <details><summary>회사나 학교 이름이 공개되나요?</summary><p>아니요. 인증할 때만 메일을 확인하고, 다른 사람에게는 '대학생 인증', '직장인 인증' 배지와 직종(전공 계열)만 보여요. 메일 주소도 인증 후에 지워요.</p></details>
          <details><summary>인증을 꼭 해야 하나요?</summary><p>아니요, 선택이에요. 다만 인증하면 인증 배지가 붙고, 같은 회사·학교 사람을 만날지 피할지 고를 수 있어요. 프리랜서·자영업·취업 준비 중인 분은 정식 버전에서 다른 방법으로 인증할 수 있어요.</p></details>
          <details><summary>내 정보는 어디에 저장되나요?</summary><p>${SERVER ? '프로필과 대화는 암호화된 연결로 루담 서버에 저장돼요. 휴대폰 번호와 이름은 저장하지 않고, 탈퇴하면 바로 지워져요. 자세한 내용은 개인정보 처리방침을 확인해 주세요.' : '지금 체험판은 입력한 모든 정보가 이 기기의 브라우저에만 저장되고 어디에도 전송되지 않아요. 설정에서 언제든 모두 지울 수 있어요.'}</p></details>
          <details><summary>왜 휴대폰 본인인증을 하나요?</summary><p>만 19세 이상인지 확인하고, 한 사람이 여러 계정을 만들거나 이용이 제한된 사람이 다시 가입하는 것을 막기 위해서예요. 이름과 휴대폰 번호는 저장하지 않고 생년월일과 성별만 받아요.</p></details>
        </div>
      </section>

      <section class="cta-band">
        <h2>오늘, 설레는 한 사람</h2>
        <p style="color:var(--muted)">가입은 1분이면 끝나요.</p>
        <a class="btn btn-primary" href="#/${started ? 'intro' : 'signup'}">${started ? '앱 열기' : '시작하기'}</a>
        ${!SERVER && !started ? '<p style="margin-top:12px"><button class="linkish" type="button" data-guest>가입 없이 둘러보기</button></p>' : ''}
      </section>
    </main>
    <footer class="footer">
      <span>© 2026 ${esc(legalInfo().company || '루담')}${SERVER ? '' : ' (체험판)'}</span>
      <span><a href="#/terms">이용약관</a> · <a href="#/privacy"><strong>개인정보 처리방침</strong></a></span>
      ${legalInfo().company ? `<span class="biz">${esc(legalInfo().company)}${legalInfo().ceo ? ' · 대표 ' + esc(legalInfo().ceo) : ''}${legalInfo().bizNo ? ' · 사업자등록번호 ' + esc(legalInfo().bizNo) : ''}${legalInfo().address ? ' · ' + esc(legalInfo().address) : ''}${legalInfo().email ? ' · ' + esc(legalInfo().email) : ''}</span>` : ''}
      <p class="youth"><span class="age19" aria-hidden="true">19</span>${YOUTH_NOTICE}</p>
    </footer>
  </div>`;
  // 페이지 안 앵커가 해시 라우터와 부딪히지 않게 처리
  $app.querySelectorAll('[data-guest]').forEach(b => { b.onclick = openGuest; });
  const how = $app.querySelector('a[href="#how"]');
  if (how) how.onclick = e => { e.preventDefault(); document.getElementById('how').scrollIntoView({ behavior: 'smooth' }); };
}

// 체험판 전용: 가입 과정 없이 예시 프로필로 바로 들어가요
function openGuest() {
  const s = openSheet(`<h2>어떤 분으로 둘러볼까요?</h2>
    <p style="color:var(--muted);margin-top:-4px">예시 프로필로 바로 들어가요. 체험판이라 모든 정보는 이 기기에만 저장되고, 설정에서 언제든 지울 수 있어요.</p>
    <div class="guest-pick">
      <button class="btn btn-primary" type="button" data-g="F">여성으로 둘러보기</button>
      <button class="btn btn-primary" type="button" data-g="M">남성으로 둘러보기</button>
    </div>`, { label: '가입 없이 둘러보기' });
  s.querySelectorAll('[data-g]').forEach(b => { b.onclick = () => { closeSheet(); guestStart(b.dataset.g); }; });
}
function guestStart(gender) {
  const birth = '1997-05-05';
  state = Object.assign(defaultState(), { settings: state.settings });
  state.user = {
    name: gender === 'F' ? '하늘' : '준', birth, age: calcAge(birth), gender, interestedIn: gender === 'F' ? 'M' : 'F',
    region: '서울 마포구', status: 'worker', field: 'IT·개발', verified: null, avoidKnown: true, job: '서비스 기획자', height: gender === 'F' ? 163 : 177,
    interests: ['카페투어', '여행', '영화', '맛집', '사진'], details: { ...emptyDetails(), personality: ['다정한', '유쾌한'], drink: '가끔 마셔요', smoke: '비흡연' },
    bio: '체험용 예시 프로필이에요. 주말엔 카페 투어와 산책을 좋아해요.', photos: [], prefs: { ageMin: 22, ageMax: 36, maxDist: 100 },
    marketing: false, ads: false, nightAds: false, joinedAt: Date.now(), guest: true,
  };
  save();
  demoSendIntro(); // 첫 소개를 바로 받아 볼 수 있게
  go('intro');
  setTimeout(() => toast('가입 없이 둘러보는 중이에요. 매니저 대신 예시 프로필로 소개해 드려요.'), 300);
}

function renderDoc(key) {
  const doc = LEGAL_DOCS[key];
  setTitle(doc.title);
  const others = [['terms', '이용약관'], ['privacy', '개인정보 처리방침'], ['consent-privacy', '개인정보 수집·이용 동의'], ['consent-sensitive', '민감정보 처리 동의'], ['consent-marketing', '마케팅 활용 동의'], ['consent-ads', '광고성 정보 수신 동의']];
  $app.innerHTML = `<div class="landing"><nav class="l-nav"><a class="logo" href="#/">${LOGO}</a><button class="btn btn-ghost" type="button" id="doc-back">돌아가기</button></nav>
  <main class="doc-page">
    <h1>${esc(doc.title)}</h1>
    <p class="sub">시행일 ${LEGAL_EFFECTIVE} · 버전 ${LEGAL_VERSION}</p>
    ${SERVER ? '' : '<p class="notice">지금은 체험판이라 입력한 정보가 서버로 보내지지 않고 이 브라우저에만 저장돼요. 아래는 정식 서비스에 적용되는 내용이에요.</p>'}
    <div class="legal-body">${legalHTML(key, legalInfo())}</div>
    <nav class="doc-links" aria-label="다른 문서">${others.filter(o => o[0] !== key).map(([k, l]) => `<a href="#/${k === 'terms' || k === 'privacy' ? k : 'legal/' + k}">${l}</a>`).join('')}</nav>
  </main></div>`;
  $app.querySelector('#doc-back').onclick = () => (history.length > 1 ? history.back() : go(''));
}

function renderLogin() {
  setTitle('로그인');
  $app.innerHTML = `<div class="app"><div class="ob">
    <div class="ob-head"><button class="icon-btn" type="button" id="lg-back" aria-label="홈으로">${svg(P.back, 24)}</button></div>
    <main class="ob-body"><h2>다시 오셨군요!</h2><p class="lead">가입할 때 등록한 이메일과 비밀번호로 로그인해요.</p>
      <form id="lg-form" novalidate>
        <div class="field"><label for="lg-id">이메일</label><input class="input" id="lg-id" type="email" inputmode="email" autocomplete="username" maxlength="254" placeholder="example@gmail.com"></div>
        <div class="field"><label for="lg-pw">비밀번호</label><div class="pw-wrap"><input class="input" id="lg-pw" type="password" autocomplete="current-password" maxlength="64"><button class="pw-eye" type="button" aria-label="비밀번호 보기" data-eye="lg-pw">보기</button></div></div>
        <div class="error" id="lg-err" role="alert"></div>
        <button class="btn btn-primary btn-block" type="submit" id="lg-go">로그인</button>
      </form>
      <p class="sub" style="margin-top:14px;display:flex;justify-content:space-between;gap:8px"><button class="linkish" type="button" id="lg-forgot">비밀번호를 잊으셨나요?</button><a href="#/signup">가입하기</a></p>
      <details class="lg-alt"><summary>이메일을 쓸 수 없나요?</summary>
        <p class="sub">가입할 때 인증한 휴대폰으로 본인인증하면 로그인돼요. 로그인한 뒤 설정에서 이메일을 바꿀 수 있어요.</p>
        <div id="lg-idv">${identityHTML()}</div></details></main>
  </div></div>`;
  $app.querySelector('#lg-back').onclick = () => go('');
  const form = $app.querySelector('#lg-form'), lgErr = $app.querySelector('#lg-err');
  bindEyes(form);
  form.onsubmit = async e => {
    e.preventDefault();
    const email = form.querySelector('#lg-id').value.trim(), password = form.querySelector('#lg-pw').value;
    if (!LOGIN_EMAIL_RE.test(email)) { lgErr.textContent = '이메일 주소를 확인해 주세요.'; form.querySelector('#lg-id').focus(); return; }
    if (!password) { lgErr.textContent = '비밀번호를 입력해 주세요.'; form.querySelector('#lg-pw').focus(); return; }
    const go = form.querySelector('#lg-go'); go.disabled = true; lgErr.textContent = '';
    try { await api('POST', '/api/auth/login', { email, password }); await loggedIn('로그인했어요. 다시 만나서 반가워요!'); }
    catch (e2) { lgErr.textContent = e2.message; form.querySelector('#lg-pw').select(); }
    finally { if (go.isConnected) go.disabled = false; }
  };
  $app.querySelector('#lg-forgot').onclick = () => openPasswordReset(form.querySelector('#lg-id').value.trim());
  bindIdentity($app.querySelector('#lg-idv'), async r => {
    if (!r.login) toast('가입된 계정이 없어요. 이어서 가입을 진행할게요.');
    await identityResult(r);
  });
}

function renderNotFound() {
  setTitle('페이지 없음');
  $app.innerHTML = `<div class="landing"><div class="empty">${emptyIcon('compass')}<h1>페이지를 찾을 수 없어요</h1><p>주소가 바뀌었거나 없는 페이지예요.</p><a class="btn btn-primary" href="#/">홈으로</a></div></div>`;
}

/* ================= 나를 더 소개하는 항목 (성격·MBTI·체형·몸무게·음주·흡연) ================= */
const det = x => ({ ...emptyDetails(), ...(x || {}), personality: [...((x && x.personality) || [])] });
function detailsError(v) {
  if (v.weight !== null && v.weight !== '' && (+v.weight < 30 || +v.weight > 200)) return '몸무게는 30~200kg 사이로 입력해 주세요.';
  return '';
}
const pickRow = (name, label, list, value) => `<div class="field" role="radiogroup" aria-labelledby="lb-${name}"><span class="label" id="lb-${name}">${label} <span class="opt">(선택)</span></span>
  <div class="chips">${list.map(o => `<button type="button" class="chip" role="radio" aria-checked="${value === o}" aria-pressed="${value === o}" data-pick="${name}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div></div>`;
function aboutFields(px, v) {
  return `
    <div class="field"><span class="label">성격 <span class="opt" id="${px}-pc">(최대 ${MAX_PERSONALITY}개 · ${v.personality.length}개 선택)</span></span>
      <div class="chips">${PERSONALITY.map(t => `<button type="button" class="chip" aria-pressed="${v.personality.includes(t)}" data-pers="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>
    <div class="field"><label for="${px}-mbti">MBTI <span class="opt">(선택)</span></label><select class="input" id="${px}-mbti"><option value="">선택 안 함</option>${MBTI_TYPES.map(m => `<option ${v.mbti === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
    ${pickRow(px + '-body', '체형', BODY_TYPES, v.body)}
    <div class="field"><label for="${px}-weight">몸무게 <span class="opt">(선택)</span></label>
      <div class="unit-input"><input class="input" id="${px}-weight" type="number" inputmode="numeric" min="30" max="200" placeholder="숫자만" value="${v.weight ?? ''}"><span>kg</span></div>
      <div class="row-item compact"><label for="${px}-wpub">프로필에 몸무게 보이기</label><span class="switch"><input type="checkbox" role="switch" id="${px}-wpub" ${v.weightPublic ? 'checked' : ''}><span></span></span></div>
      <div class="hint">끄면 상대에게는 보이지 않아요. 체형만 보여 줘도 충분해요.</div></div>
    ${pickRow(px + '-drink', '음주', DRINKING, v.drink)}
    ${pickRow(px + '-smoke', '흡연', SMOKING, v.smoke)}`;
}
function bindAbout(root, px, v, onChange = () => {}) {
  const cnt = root.querySelector(`#${px}-pc`);
  root.querySelectorAll('[data-pers]').forEach(c => c.onclick = () => {
    const t = c.dataset.pers, on = v.personality.includes(t);
    if (!on && v.personality.length >= MAX_PERSONALITY) { toast(`성격은 ${MAX_PERSONALITY}개까지 고를 수 있어요.`); return; }
    v.personality = on ? v.personality.filter(x => x !== t) : [...v.personality, t];
    c.setAttribute('aria-pressed', String(!on));
    cnt.textContent = `(최대 ${MAX_PERSONALITY}개 · ${v.personality.length}개 선택)`;
    onChange();
  });
  const key = { [px + '-body']: 'body', [px + '-drink']: 'drink', [px + '-smoke']: 'smoke' };
  root.querySelectorAll('[data-pick]').forEach(c => c.onclick = () => {
    const k = key[c.dataset.pick], val = c.dataset.v;
    v[k] = v[k] === val ? '' : val; // 한 번 더 누르면 선택 취소
    root.querySelectorAll(`[data-pick="${c.dataset.pick}"]`).forEach(b => { const on = b.dataset.v === v[k]; b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-checked', String(on)); });
    onChange();
  });
  root.querySelector(`#${px}-mbti`).onchange = e => { v.mbti = e.target.value; onChange(); };
  root.querySelector(`#${px}-weight`).oninput = e => { v.weight = e.target.value === '' ? null : e.target.value; onChange(); };
  root.querySelector(`#${px}-wpub`).onchange = e => { v.weightPublic = e.target.checked; onChange(); };
}
const cleanDetails = v => ({ ...v, weight: v.weight === null || v.weight === '' ? null : Math.round(+v.weight) });
// 상세 화면용: 성격 태그 + 정보 줄 (몸무게는 공개한 경우나 내 프로필에서만)
function detailsKV(p, mine = false) {
  const d = det(p.details);
  const rows = [['MBTI', d.mbti], ['체형', d.body], ['몸무게', d.weight && (mine || d.weightPublic) ? `${d.weight}kg${mine && !d.weightPublic ? ' (나만 보기)' : ''}` : ''], ['음주', d.drink], ['흡연', d.smoke]].filter(r => r[1]);
  return rows.map(([k, val]) => `<dt>${k}</dt><dd>${esc(val)}</dd>`).join('');
}
const personalityTags = p => { const d = det(p.details); return d.personality.length ? `<div class="pers-tags">${d.personality.map(t => `<span class="pers">${esc(t)}</span>`).join('')}</div>` : ''; };

/* ================= 가입 ================= */
const STEPS = ['agree', 'identity', 'email', 'basic', 'more', 'verify', 'interests', 'about', 'intro'];
let obStep = 0;
const signupPw = { a: '', b: '' }; // 비밀번호는 기기에 저장하지 않고 메모리에만 둬요
function draft() {
  if (state.draft && !('identity' in state.draft)) state.draft.identity = null;
  if (state.draft && !state.draft.details) state.draft.details = emptyDetails();
  if (!state.draft) state.draft = { agree: {}, identity: null, nickname: '', birth: '', gender: '', interestedIn: '', region: '', status: '', field: '', job: '', height: '', verified: null, avoidKnown: null, interests: [], details: emptyDetails(), bio: '', photos: [] };
  return state.draft;
}
function stepError(step, d) {
  switch (step) {
    case 'agree':
      if (!d.agree.age) return '만 19세 이상인지 확인해 주세요.';
      if (CONSENTS.some(c => c.required && !d.agree[c.key])) return '필수 항목에 모두 동의해 주세요.';
      return '';
    case 'identity':
      return d.identity ? '' : '휴대폰 본인인증을 해 주세요.';
    case 'email':
      if (!d.loginEmail) return '로그인에 쓸 이메일을 인증해 주세요.';
      return pwError(signupPw.a) || (signupPw.a !== signupPw.b ? '비밀번호가 서로 달라요. 다시 확인해 주세요.' : '');
    case 'basic': {
      const n = d.nickname.trim();
      if (n.length < 2 || n.length > 10) return '닉네임은 2~10자로 입력해 주세요.';
      if (!d.interestedIn) return '만나고 싶은 상대를 선택해 주세요.';
      return '';
    }
    case 'verify':
      return d.verified && d.avoidKnown == null ? `같은 ${d.status === 'student' ? '학교' : '회사'} 사람을 만나도 괜찮은지 골라 주세요.` : '';
    case 'more':
      if (!d.status) return '지금 무엇을 하고 있는지 골라 주세요.';
      if (!d.field) return `${josa(fieldLabel(d.status), '을/를')} 선택해 주세요.`;
      if (!d.job.trim()) return `${josa(jobLabel(d.status).l, '을/를')} 입력해 주세요. (${jobLabel(d.status).ph})`;
      if (!REGIONS.includes(d.region)) return '사는 지역을 시·도, 시·군·구 순서로 골라 주세요.';
      if (d.height !== '' && (+d.height < 120 || +d.height > 230)) return '키는 120~230cm 사이로 입력해 주세요.';
      return '';
    case 'interests':
      if (d.interests.length < 3) return `관심사를 ${3 - d.interests.length}개 더 골라 주세요.`;
      return '';
    case 'about':
      return detailsError(d.details);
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
    const all = CONSENTS.every(c => d.agree[c.key]);
    body = `${SERVER ? '' : '<button class="guest-bar" type="button" data-guest><span><b>가입이 번거롭다면?</b>예시 프로필로 바로 들어가 볼 수 있어요</span><span class="guest-go">가입 없이 둘러보기</span></button>'}<h2>반가워요!<br>먼저 확인해 주세요</h2><p class="lead">안전한 만남을 위해 꼭 필요한 내용이에요.</p>
      <label class="check all"><input type="checkbox" id="ag-all" ${all ? 'checked' : ''}> <span>모두 동의해요 <small class="opt">(선택 항목 포함)</small></span></label>
      <div class="consents">${CONSENTS.map(c => `<div class="consent ${c.parent ? 'child' : ''}">
        <label class="check"><input type="checkbox" data-ag="${c.key}" ${d.agree[c.key] ? 'checked' : ''} ${c.parent && !d.agree[c.parent] ? 'disabled' : ''}><span><b class="${c.required ? 'req' : 'optl'}">[${c.required ? '필수' : '선택'}]</b> ${c.label}</span></label>
        ${c.doc && !c.parent ? `<button class="link-btn" type="button" data-doc="${c.doc}" aria-label="${c.label} 내용 보기">보기</button>` : ''}</div>`).join('')}</div>
      <p class="sub" style="margin-top:12px">선택 항목은 동의하지 않아도 가입할 수 있고, 설정에서 언제든 바꿀 수 있어요. 다음 단계의 휴대폰 본인인증은 인증 기관의 약관에 따로 동의해요.</p>
      <p class="youth"><span class="age19" aria-hidden="true">19</span>${YOUTH_NOTICE}</p>`;
  } else if (step === 'identity') {
    body = d.identity
      ? `<h2>본인인증을 마쳤어요</h2><p class="lead">다음 단계로 넘어가 주세요.</p>
        <div class="verify-box ok"><span class="vb-ic" aria-hidden="true">${svg(P.check, 18, 'stroke-width="3"')}</span><div><strong>휴대폰 본인인증 완료</strong><div class="sub">만 ${d.identity.age ?? calcAge(d.identity.birth)}세 · ${genderLabel(d.identity.gender)} · 이름과 번호는 저장하지 않았어요</div></div></div>`
      : `<h2>휴대폰으로<br>본인인증을 해 주세요</h2><p class="lead">만 19세 이상인지 확인하고, 한 사람이 여러 계정을 만들지 못하게 하기 위해서예요.</p>${identityHTML()}`;
  } else if (step === 'email') {
    body = d.loginEmail
      ? `<h2>비밀번호를<br>정해 주세요</h2><p class="lead">다음부터 이메일과 비밀번호로 로그인해요.</p>
        <div class="verify-box ok" style="margin-bottom:16px"><span class="vb-ic" aria-hidden="true">${svg(P.check, 18, 'stroke-width="3"')}</span><div><strong>${esc(d.loginEmail.email)}</strong><div class="sub">이메일 확인 완료 · 다른 회원에게는 보이지 않아요 · <button class="linkish" type="button" id="em-change">바꾸기</button></div></div></div>
        ${pwFieldsHTML()}`
      : `<h2>로그인에 쓸<br>이메일을 알려 주세요</h2><p class="lead">내 메일이 맞는지 6자리 인증번호로 확인해요. 비밀번호를 잊었을 때도 이 메일로 찾아요. 다른 회원에게는 보이지 않아요.</p>
        <div id="em-box">${emailCodeHTML()}</div>`;
  } else if (step === 'basic') {
    const idt = d.identity || {};
    body = `<h2>기본 정보를 알려 주세요</h2><p class="lead">닉네임과 나이는 프로필에 보여요. 생년월일은 공개되지 않아요.</p>
      <div class="field"><label for="f-nick">닉네임</label><input class="input" id="f-nick" maxlength="10" autocomplete="nickname" placeholder="2~10자" value="${esc(d.nickname)}"></div>
      <div class="field"><span class="label">나이·성별</span><div class="readonly">만 ${idt.age ?? calcAge(idt.birth)}세 · ${genderLabel(idt.gender)}<small>본인인증 정보로 자동 입력돼요</small></div></div>
      <div class="field" role="radiogroup" aria-labelledby="lb-i"><span class="label" id="lb-i">만나고 싶은 상대</span><div class="seg">
        ${[['F', '여성'], ['M', '남성'], ['A', '모두']].map(([v, l]) => `<input type="radio" name="i" id="i-${v}" value="${v}" ${d.interestedIn === v ? 'checked' : ''}><label for="i-${v}">${l}</label>`).join('')}
      </div></div>`;
  } else if (step === 'more') {
    const jl = jobLabel(d.status);
    body = `<h2>지금 무엇을 하고 계세요?</h2><p class="lead">비슷한 사람을 찾는 데 써요. 회사·학교 이름은 묻지 않아요.</p>
      <div class="field" role="radiogroup" aria-labelledby="lb-st"><span class="label" id="lb-st">신분</span><div class="seg">
        ${Object.entries(STATUS).map(([v, st]) => `<input type="radio" name="st" id="st-${v}" value="${v}" ${d.status === v ? 'checked' : ''}><label for="st-${v}">${st.l}</label>`).join('')}
      </div><div class="hint">${d.status ? STATUS[d.status].desc : '대학원생은 대학생을, 취업 준비·프리랜서·자영업은 \'그 외\'를 골라 주세요.'}</div></div>
      ${d.status ? `
      <div class="field"><label for="f-field">${fieldLabel(d.status)}</label><select class="input" id="f-field"><option value="">선택해 주세요</option>${fieldOptions(d.status).map(o => `<option ${d.field === o ? 'selected' : ''}>${o}</option>`).join('')}</select></div>
      <div class="field"><label for="f-job">${jl.l}</label><input class="input" id="f-job" maxlength="20" placeholder="${jl.ph}" value="${esc(d.job)}"><div class="hint">프로필에 이대로 보여요.</div></div>` : ''}
      ${regionPicker('f', d.region, '사는 지역')}
      <div class="field"><label for="f-height">키 <span class="opt">(선택)</span></label><input class="input" id="f-height" type="number" inputmode="numeric" min="120" max="230" placeholder="cm" value="${esc(d.height)}"></div>`;
  } else if (step === 'verify') {
    const kind = d.status === 'student' ? '학교' : '회사';
    body = d.status === 'other'
      ? `<h2>인증은 나중에 해도 돼요</h2><p class="lead">인증하지 않아도 모든 기능을 쓸 수 있어요.</p><div class="card-box">${verifyBox(null, 'other')}</div>`
      : `<h2>${kind} 메일로<br>인증해 보세요 </h2>
        <p class="lead">선택 사항이에요. 인증하면 프로필에 <strong style="color:var(--text)">${verifiedLabel(d.status)}</strong> 배지가 붙어요.</p>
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
  } else if (step === 'about') {
    body = `<h2>나를 조금 더<br>알려 주세요</h2><p class="lead">모두 선택이에요. 채울수록 잘 맞는 사람을 만나기 쉬워요. 나중에 프로필 수정에서 바꿀 수 있어요.</p>
      ${aboutFields('f', d.details)}`;
  } else {
    body = `<h2>마지막이에요!</h2><p class="lead">사진은 나중에 올려도 돼요. 소개는 짧아도 진심이 담기면 충분해요.</p>
      <div class="field"><span class="label">사진 <span class="opt">(선택, 최대 3장)</span></span>${photoGrid(d.photos)}</div>
      <div class="field"><label for="f-bio">자기소개</label><textarea class="input" id="f-bio" maxlength="300" placeholder="예: 주말엔 한강에서 자전거를 타요. 맛있는 걸 함께 먹으며 수다 떠는 걸 좋아해요.">${esc(d.bio)}</textarea><div class="counter"><span id="bio-n">${d.bio.length}</span>/300</div></div>`;
  }
  const last = obStep === STEPS.length - 1;
  const skipVerify = step === 'verify' && d.status !== 'other' && !d.verified;
  const hideNext = (step === 'identity' && !d.identity) || (step === 'email' && !d.loginEmail);
  $app.innerHTML = `<div class="app"><div class="ob">
    <div class="ob-head">
      <button class="icon-btn" type="button" id="ob-back" aria-label="${obStep === 0 ? '홈으로' : '이전 단계'}">${svg(P.back, 24)}</button>
      <div class="progress" role="progressbar" aria-label="가입 진행률" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
      <span class="step-count">${obStep + 1}/${STEPS.length}</span>
    </div>
    <main class="ob-body">${body}</main>
    <div class="ob-foot">
      <div class="error" id="ob-err" role="alert"></div>
      ${hideNext ? '' : skipVerify ? `<button class="btn btn-ghost btn-block" id="ob-next" type="button" style="margin-top:8px">건너뛰고 나중에 할게요</button>`
        : `<button class="btn btn-primary btn-block" id="ob-next" type="button" style="margin-top:8px">${last ? '가입 완료하고 둘러보기' : '다음'}</button>`}
    </div>
  </div></div>`;
  bindSignup(step, d);
}
function photoGrid(photos) {
  return `<div class="photos">${[0, 1, 2].map(i => photos[i]
    ? `<div class="photo-slot"><img src="${photos[i]}" alt="내 사진 ${i + 1}"><button class="rm" type="button" data-rm="${i}" aria-label="사진 ${i + 1} 삭제">${svg(P.x, 14, 'stroke-width="2.5"')}</button></div>`
    : i === photos.length
      ? `<label class="photo-slot"><input type="file" accept="image/*" class="sr-only" id="photo-in"><span><span class="plus" aria-hidden="true">${svg(P.plus, 26)}</span>${i === 0 ? '대표 사진' : '사진 추가'}</span></label>`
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
  const next = $app.querySelector('#ob-next') || document.createElement('button');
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
    if (next.disabled) return;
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
    const gb = $app.querySelector('[data-guest]');
    if (gb) gb.onclick = openGuest;
    const boxes = [...$app.querySelectorAll('[data-ag]')];
    const all = $app.querySelector('#ag-all');
    // 야간 광고 수신은 광고성 정보 수신에 동의해야 고를 수 있어요
    const sync = () => {
      CONSENTS.filter(c => c.parent).forEach(c => {
        const b = boxes.find(x => x.dataset.ag === c.key);
        b.disabled = !d.agree[c.parent];
        if (b.disabled) { b.checked = false; d.agree[c.key] = false; }
      });
      all.checked = CONSENTS.every(c => d.agree[c.key]);
      refresh();
    };
    all.onchange = () => { boxes.forEach(b => { b.checked = all.checked; d.agree[b.dataset.ag] = all.checked; }); sync(); };
    boxes.forEach(b => b.onchange = () => { d.agree[b.dataset.ag] = b.checked; sync(); });
    $app.querySelectorAll('[data-doc]').forEach(b => b.onclick = () => openLegal(b.dataset.doc));
  } else if (step === 'identity') {
    bindIdentity($app, async r => {
      if (r.login) return identityResult(r);
      Object.assign(d, { identity: { token: r.token, birth: r.birth, gender: r.gender, age: r.age }, birth: r.birth, gender: r.gender });
      save(); obStep++; renderSignup();
    });
  } else if (step === 'email') {
    const box = $app.querySelector('#em-box');
    if (box) bindEmailCode(box, { purpose: 'verify', onDone: v => { d.loginEmail = v; save(); renderSignup(); } }); // 같은 단계에서 비밀번호를 정해요
    const ch = $app.querySelector('#em-change');
    if (ch) ch.onclick = () => { d.loginEmail = null; save(); renderSignup(); };
    const p1 = $app.querySelector('#pw-1'), p2 = $app.querySelector('#pw-2');
    if (p1) {
      bindEyes($app);
      p1.value = signupPw.a; p2.value = signupPw.b;
      p1.oninput = () => { signupPw.a = p1.value; refresh(); };
      p2.oninput = () => { signupPw.b = p2.value; refresh(); };
      if (!p1.value) p1.focus();
    }
  } else if (step === 'basic') {
    const nick = $app.querySelector('#f-nick');
    nick.oninput = () => { d.nickname = nick.value; refresh(); };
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
    const f = $app.querySelector('#f-field'), j = $app.querySelector('#f-job'), h = $app.querySelector('#f-height');
    bindRegion($app, 'f', v => { d.region = v; refresh(); });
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
  } else if (step === 'about') {
    bindAbout($app, 'f', d.details, () => { save(); refresh(); });
  } else {
    const bio = $app.querySelector('#f-bio'), n = $app.querySelector('#bio-n');
    bio.oninput = () => { d.bio = bio.value; n.textContent = bio.value.length; refresh(); };
    bindPhotos($app, d.photos, () => { renderSignup(); });
  }
  refresh();
}
async function finishSignup() {
  const d = state.draft;
  const next = $app.querySelector('#ob-next');
  if (SERVER) {
    next.disabled = true; next.textContent = '가입하는 중…';
    try {
      const r = await api('POST', '/api/signup', {
        identityToken: d.identity.token, agree: d.agree, loginTicket: d.loginEmail && d.loginEmail.ticket, password: signupPw.a,
        emailTicket: d.verified && d.verified.ticket, sameOrgOk: d.avoidKnown === false,
        profile: { nickname: d.nickname, interestedIn: d.interestedIn, status: d.status, field: d.field, job: d.job, region: d.region,
          height: d.height === '' ? null : d.height, interests: d.interests, details: cleanDetails(d.details), bio: d.bio, photos: d.photos },
      });
      applyServer(r); startEvents();
    } catch (e) {
      next.disabled = false; next.textContent = '가입 완료하고 둘러보기';
      if (/본인인증/.test(e.message)) { d.identity = null; obStep = STEPS.indexOf('identity'); save(); renderSignup(); }
      else if (/이메일/.test(e.message)) { d.loginEmail = null; obStep = STEPS.indexOf('email'); save(); renderSignup(); }
      else if (/비밀번호/.test(e.message)) { obStep = STEPS.indexOf('email'); save(); renderSignup(); }
      else if (e.status === 409) { state.draft = null; obStep = 0; save(); go('login'); }
      toast(e.message);
      return;
    }
  } else {
    state.user = {
      name: d.nickname.trim(), birth: d.identity.birth, age: calcAge(d.identity.birth), gender: d.identity.gender, interestedIn: d.interestedIn,
      region: d.region, status: d.status, field: d.field, verified: d.verified, avoidKnown: d.avoidKnown !== false, loginEmail: d.loginEmail ? d.loginEmail.email : null,
      job: d.job.trim(), height: d.height ? +d.height : null, interests: d.interests, details: cleanDetails(d.details),
      bio: d.bio.trim(), photos: d.photos, marketing: !!d.agree.marketing, ads: !!d.agree.ads, nightAds: !!(d.agree.ads && d.agree.nightAds), joinedAt: Date.now(),
    };
  }
  const ads = !!d.agree.ads;
  state.draft = null;
  obStep = 0;
  signupPw.a = signupPw.b = '';
  save();
  go('intro');
  setTimeout(() => toast(`${state.user.name}님, 환영해요!${ads ? ` ${today()} 광고성 정보 수신에 동의했어요.` : ' 첫 소개를 준비하고 있어요.'}`), 300);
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
  if (v) return `<div class="verify-box ok"><span class="vb-ic" aria-hidden="true">${svg(P.check, 18, 'stroke-width="3"')}</span><div><strong>${verifiedLabel(status)} 완료</strong><div class="sub">${esc(v.domain)} · 메일 주소는 저장하지 않았어요</div></div></div>`;
  return `<div class="verify-box"><span class="vb-ic" aria-hidden="true">${svg(P.mail, 18)}</span><div><strong>아직 인증하지 않았어요</strong><div class="sub">${status === 'student' ? 'ac.kr·edu로 끝나는 학교 메일' : '회사 메일(개인 메일 제외)'}로 1분이면 끝나요</div></div></div>
    <button class="btn btn-primary btn-block" type="button" id="do-verify" style="margin-top:10px">${status === 'student' ? '학교' : '회사'} 메일로 인증하기</button>`;
}
function openVerifySheet(status, onDone) {
  const kind = status === 'student' ? '학교' : '회사';
  let code = '', domain = '', tries = 0, ticket = '';
  const s = openSheet(`<h2>${kind} 메일 인증</h2><div id="vf"></div>`, { label: `${kind} 메일 인증` });
  const box = s.querySelector('#vf');
  const step1 = () => {
    box.innerHTML = `<p class="sub" style="margin-top:-4px">입력한 메일로 인증번호를 보내요. 인증이 끝나면 메일 주소는 지우고 '인증됨' 표시와 도메인만 남겨요. ${kind} 이름은 다른 사람에게 보이지 않아요.</p>
      <div class="field"><label for="vf-email">${kind} 메일</label><input class="input" id="vf-email" type="email" inputmode="email" autocomplete="email" placeholder="${status === 'student' ? 'name@school.ac.kr' : 'name@company.co.kr'}"><div class="error" id="vf-err" role="alert"></div></div>
      ${SERVER ? '' : `<p class="notice">체험판 안내: 예시 회사 <strong>hanbit-tech.co.kr</strong>나 예시 학교 <strong>hankook.ac.kr</strong> 메일로 인증하면 '같은 회사·학교 사람' 설정이 어떻게 동작하는지 볼 수 있어요.</p>`}
      <div class="sheet-actions row"><button class="btn btn-ghost" type="button" id="vf-cancel">취소</button><button class="btn btn-primary" type="button" id="vf-send">인증번호 받기</button></div>`;
    const em = box.querySelector('#vf-email'), err = box.querySelector('#vf-err');
    em.focus();
    em.oninput = () => { err.textContent = ''; em.removeAttribute('aria-invalid'); };
    box.querySelector('#vf-cancel').onclick = closeSheet;
    const send = async () => {
      const e = emailError(em.value, status);
      if (e) { err.textContent = e; em.setAttribute('aria-invalid', 'true'); em.focus(); return; }
      domain = em.value.trim().split('@')[1].toLowerCase();
      tries = 0;
      if (SERVER) {
        const btn = box.querySelector('#vf-send'); btn.disabled = true;
        try { const r = await api('POST', '/api/email/send', { email: em.value.trim(), status }); ticket = r.ticket; code = r.devCode || ''; }
        catch (x) { err.textContent = x.message; btn.disabled = false; return; }
      } else code = String(Math.floor(100000 + Math.random() * 900000));
      step2(em.value.trim());
    };
    box.querySelector('#vf-send').onclick = send;
    em.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); send(); } };
  };
  const step2 = email => {
    box.innerHTML = `<p class="sub" style="margin-top:-4px"><strong style="color:var(--text)">${esc(email)}</strong>(으)로 인증번호 6자리를 보냈어요.</p>
      ${code ? `<p class="notice">${SERVER ? '개발 모드라 메일을 보내지 않았어요.' : '체험판이라 실제 메일은 보내지 않아요.'} 인증번호: <strong id="vf-demo" style="color:var(--text);letter-spacing:2px">${code}</strong></p>`
        : '<p class="notice">인증번호는 10분 동안 쓸 수 있어요. 메일이 오지 않으면 스팸함을 확인하거나 메일 주소를 다시 입력해 주세요.</p>'}
      <div class="field" style="margin-top:14px"><label for="vf-code">인증번호</label><input class="input" id="vf-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6자리 숫자"><div class="error" id="vf-err" role="alert"></div></div>
      <div class="sheet-actions row"><button class="btn btn-ghost" type="button" id="vf-back">메일 다시 입력</button><button class="btn btn-primary" type="button" id="vf-ok">인증 완료</button></div>`;
    const c = box.querySelector('#vf-code'), err = box.querySelector('#vf-err');
    c.focus();
    c.oninput = () => { c.value = c.value.replace(/\D/g, ''); err.textContent = ''; };
    box.querySelector('#vf-back').onclick = step1;
    const ok = async () => {
      if (c.disabled) return;
      if (SERVER) {
        if (c.value.length < 6) { err.textContent = '인증번호 6자리를 입력해 주세요.'; return; }
        try {
          const r = await api('POST', '/api/email/confirm', { ticket, code: c.value });
          closeSheet();
          onDone({ ...r, ticket });
          toast(`${verifiedLabel(status)}이 끝났어요! 프로필에 인증 배지가 붙었어요.`);
        } catch (x) { err.textContent = x.message; if (/5번/.test(x.message)) c.disabled = true; else c.select(); }
        return;
      }
      if (c.value === code) {
        closeSheet();
        onDone({ type: status, domain, at: Date.now() });
        toast(`${verifiedLabel(status)}이 끝났어요! 프로필에 인증 배지가 붙었어요.`);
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
  return confirmDialog({ title: `같은 ${kind} 사람을 만나도 괜찮으세요?`, body: `괜찮다고 하면 같은 ${kind} 사람 중 서로 괜찮다고 한 경우에만 소개해요. ${kind} 이름은 공개되지 않고, 나중에 필터에서 바꿀 수 있어요.`, ok: '괜찮아요', cancel: '피하고 싶어요' });
}
function sameOrgRow(id, u) {
  const kind = u.verified ? orgKind(u) : '학교·회사';
  return `<div class="row-item"><div><label for="${id}">같은 ${kind} 사람도 만나기</label>
    <div class="sub">${u.verified ? `서로 괜찮다고 한 사람만 추천돼요` : '학교·회사 메일로 인증하면 쓸 수 있어요'}</div></div>
    <span class="switch"><input type="checkbox" role="switch" id="${id}" ${u.verified && !u.avoidKnown ? 'checked' : ''} ${u.verified ? '' : 'disabled'}><span></span></span></div>`;
}

/* ================= 소개 (루담 매니저가 골라 소개해요) ================= */
const DEFAULT_PREFS = { ageMin: 19, ageMax: 45, maxDist: 100 };
const prefsOf = u => Object.assign({}, DEFAULT_PREFS, (u && u.prefs) || {});
function prefsSummary(u) { const p = prefsOf(u); return `${p.ageMin}~${p.ageMax}세 · ${p.maxDist >= 500 ? '거리 상관없음' : p.maxDist + 'km 이내'}`; }
const dayText = t => new Date(t).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });
const currentIntro = () => (state.intros || []).find(i => byId(i.person) && !isBlocked(i.person) && !state.matches[i.person]);
const onIntro = () => location.hash === '#/intro' && !document.querySelector('.overlay');

// 체험판: 매니저 대신 예시 프로필 중에서 잘 맞는 분을 골라 소개해요
function demoSendIntro() {
  const u = state.user, pf = prefsOf(u), me = meAsProfile(), seen = new Set(state.introSeen);
  const list = PROFILES.filter(p => !seen.has(p.id) && !isBlocked(p.id) && !state.matches[p.id]
      && (u.interestedIn === 'A' || p.gender === u.interestedIn) && p.age >= pf.ageMin && p.age <= pf.ageMax)
    .map(p => ({ p, s: introMatch(me, p).score + (p.likesYou ? 30 : 0) })).sort((a, b) => b.s - a.s);
  if (!list.length) return false;
  const p = list[0].p, t = Date.now();
  state.introSeen.push(p.id);
  state.intros = [{ id: 'd' + t, person: p.id, note: suggestIntroNote(me, p), at: t, expiresAt: t + INTRO_DAYS * 864e5, mine: null }];
  state.introNotice = null; state.introTotal = (state.introTotal || 0) + 1;
  save();
  return true;
}
let demoTimer;
async function answerIntro(cur, answer, reason) {
  const p = byId(cur.person);
  if (SERVER) {
    const r = await act(() => api('POST', '/api/intros/' + encodeURIComponent(cur.id), { answer, reason }));
    if (!r) return;
    applyServer(r);
    if (r.match) { upsertPeople([r.person]); renderIntro(); showMatch(byId(r.person.id)); return; }
    renderIntro();
    if (answer === 'no') toast('다음 소개를 준비할게요.');
    return;
  }
  cur.mine = answer;
  if (answer === 'no') { state.intros = []; state.introNotice = null; save(); renderIntro(); toast('다음 소개를 준비할게요.'); return; }
  save(); renderIntro();
  // 체험판: 잠시 뒤 상대의 답이 와요
  clearTimeout(demoTimer);
  demoTimer = setTimeout(() => {
    if (!state.user || !state.intros.includes(cur)) return;
    state.intros = [];
    if (p.likesYou) state.matches[p.id] = { at: Date.now(), unread: 0 };
    else state.introNotice = 'notMatched';
    save();
    if (location.hash === '#/intro') renderIntro();
    if (p.likesYou) { if (onIntro()) showMatch(p); else { liveRefresh(); toast(`새 매칭! ${p.name}님도 만나 보고 싶대요.`, { label: '대화하기', run: () => go('chat/' + p.id) }); } }
  }, 1800);
}
function openPassSheet(cur) {
  const p = byId(cur.person);
  const s = openSheet(`<h2>이번 소개는 넘길까요?</h2>
    <p style="color:var(--muted);margin-top:-4px">이유를 골라 주시면 다음 소개에 참고할게요. ${esc(p.name)}님에게는 알려지지 않아요.</p>
    <fieldset style="border:0;padding:0;margin:0"><legend class="sr-only">넘기는 이유 (선택)</legend>
    ${INTRO_PASS_REASONS.map(r => `<label class="check"><input type="radio" name="pr" value="${esc(r)}"><span>${esc(r)}</span></label>`).join('')}</fieldset>
    <div class="sheet-actions row"><button class="btn btn-ghost" type="button" id="pr-cancel">취소</button><button class="btn btn-primary" type="button" id="pr-ok">넘기기</button></div>`, { label: '소개 넘기기' });
  s.querySelector('#pr-cancel').onclick = closeSheet;
  s.querySelector('#pr-ok').onclick = () => {
    const r = s.querySelector('input[name=pr]:checked');
    closeSheet();
    answerIntro(cur, 'no', r ? r.value : null);
  };
}
function introCardHTML(cur) {
  const p = byId(cur.person), shared = sharedInterests(p);
  const tags = [...shared, ...p.interests.filter(i => !shared.includes(i))];
  return `<div class="intro">
    <p class="intro-eyebrow">${dayText(cur.at)} · 루담 매니저가 골랐어요</p>
    <div class="intro-note"><span class="intro-note-h">${svg(P.chat, 16, 'stroke-width="2.4"')}매니저 한마디</span><p>${esc(cur.note)}</p></div>
    <article class="intro-card" aria-label="${esc(p.name)}, ${p.age}세">
      <button class="intro-photo" type="button" data-detail style="${avatarStyle(p)}" aria-label="${esc(p.name)}님 프로필 자세히 보기">${p.photos && p.photos[0] ? `<img src="${esc(p.photos[0])}" alt="">` : `<span class="avatar-face" aria-hidden="true">${initial(p)}</span>`}</button>
      <div class="intro-body">
        ${badges(p, 'light')}
        <h2>${esc(p.name)} <small>${p.age}</small></h2>
        <div class="intro-meta">${[p.job, p.region, distText(p.dist)].filter(Boolean).map(esc).join(' · ')}</div>
        <div class="card-tags">${tags.map(t => `<span class="tag ${shared.includes(t) ? 'shared' : ''}">${esc(t)}</span>`).join('')}</div>
        <button class="btn btn-ghost btn-block" type="button" data-detail>프로필 자세히 보기</button>
      </div>
    </article>
    <p class="intro-due">${dayText(cur.expiresAt)}까지 답해 주세요. 둘 다 '만나 볼게요'를 눌러야 대화가 열려요.</p>
    <div class="intro-actions">
      <button class="btn btn-ghost" type="button" id="i-no">이번엔 넘길게요</button>
      <button class="btn btn-primary" type="button" id="i-yes">${svg(P.heart, 18, 'fill="currentColor" stroke="none"')}만나 볼게요</button>
    </div></div>`;
}
function renderIntro() {
  setTitle('소개');
  const u = state.user, cur = currentIntro();
  const right = `<button class="icon-btn" type="button" id="prefs-btn" aria-label="원하는 상대 설정">${ICON.sliders}</button>`;
  let body;
  if (cur && !cur.mine) body = introCardHTML(cur);
  else if (cur) {
    const p = byId(cur.person);
    body = `<div class="intro-wait">${avatar(p, 'ring intro-av')}
      <h2>${esc(p.name)}님의 답을 기다리고 있어요</h2>
      <p>${esc(p.name)}님도 '만나 볼게요'를 누르면 바로 대화가 열려요.<br>${dayText(cur.expiresAt)}까지 답이 없으면 다음 분을 소개해 드릴게요.</p>
      <button class="btn btn-ghost" type="button" data-detail>프로필 다시 보기</button></div>`;
  } else if (u.introPause) {
    body = `<div class="empty">${emptyIcon('moon')}<h2>소개를 잠시 쉬고 있어요</h2>
      <p>쉬는 동안에는 새로운 분을 소개해 드리지 않고, 다른 분에게도 소개되지 않아요.<br>매칭된 분과의 대화는 그대로 이어갈 수 있어요.</p>
      <div class="stack"><button class="btn btn-primary" type="button" id="resume">다시 소개 받기</button></div></div>`;
  } else {
    const c = completeness(u);
    body = `<div class="intro-wait">
      <div class="intro-ic" aria-hidden="true">${svg(P.heart, 30, 'fill="currentColor" stroke="none"')}</div>
      ${state.introNotice === 'notMatched' ? '<p class="intro-notice">지난 소개는 아쉽게도 이어지지 않았어요. 더 잘 맞는 분을 찾아 볼게요.</p>' : ''}
      <h2>다음 소개를 준비하고 있어요</h2>
      <p>루담 매니저가 프로필을 하나하나 보고, 잘 맞을 것 같은 분을 골라 소개해 드려요. 보통 일주일에 1~2번, 한 분씩이에요.</p>
      ${SERVER ? '' : '<div class="demo-box"><p>체험판에서는 매니저 대신 예시 프로필 중에서 골라 바로 소개해 드려요.</p><button class="btn btn-primary btn-block" type="button" id="demo-intro">소개 받아 보기</button></div>'}
    </div>
    <ol class="intro-steps">
      <li><b>매니저가 골라요</b><span>서로 원하는 나이·거리, 관심사와 생활 습관을 보고 골라요.</span></li>
      <li><b>프로필과 한마디를 받아요</b><span>왜 소개하는지 매니저 한마디를 함께 보내 드려요.</span></li>
      <li><b>둘 다 '만나 볼게요'면 대화</b><span>넘겨도 이유는 상대에게 알려지지 않아요.</span></li>
    </ol>
    <div class="card-box">
      <div class="row-item"><div><span>원하는 상대</span><div class="sub">${prefsSummary(u)}</div></div><button class="btn btn-ghost btn-sm" type="button" id="prefs-edit">바꾸기</button></div>
      ${c.pct < 100 ? `<div class="row-item"><div><span>프로필 완성도 ${c.pct}%</span><div class="sub">${esc(c.todo[0])}</div></div><a class="btn btn-ghost btn-sm" href="#/edit">채우기</a></div>` : ''}
    </div>`;
  }
  shell({ right, active: 'intro', body });
  const q = s => $app.querySelector(s);
  q('#prefs-btn').onclick = openPrefs;
  if (q('#prefs-edit')) q('#prefs-edit').onclick = openPrefs;
  $app.querySelectorAll('[data-detail]').forEach(b => b.onclick = () => openProfileSheet(byId(cur.person)));
  if (q('#i-yes')) q('#i-yes').onclick = () => answerIntro(cur, 'yes');
  if (q('#i-no')) q('#i-no').onclick = () => openPassSheet(cur);
  if (q('#resume')) q('#resume').onclick = () => setIntroPause(false);
  if (q('#demo-intro')) q('#demo-intro').onclick = () => {
    if (demoSendIntro()) renderIntro();
    else toast('조건에 맞는 예시 프로필을 모두 소개받았어요. 원하는 상대 조건을 넓혀 보세요.');
  };
}
async function setIntroPause(v) {
  if (SERVER) { const r = await act(() => api('PATCH', '/api/me', { introPause: v })); if (!r) return false; applyServer(r); }
  else { state.user.introPause = v; save(); }
  toast(v ? '소개를 잠시 쉬어요. 언제든 다시 켤 수 있어요.' : '다시 소개를 받아요.');
  if (location.hash === '#/intro') renderIntro();
  return true;
}
function showMatch(p) {
  const me = meAsProfile();
  const sheet = openSheet(`<div class="match-modal">
    <div class="duo">
      <div class="av" style="${avatarStyle(me)}">${me.photos && me.photos[0] ? `<img src="${esc(me.photos[0])}" alt="">` : `<span class="ini">${initial(me)}</span>`}</div>
      <div class="av" style="${avatarStyle(p)}">${p.photos && p.photos[0] ? `<img src="${esc(p.photos[0])}" alt="">` : `<span class="ini">${initial(p)}</span>`}</div>
    </div>
    <h2>서로 만나 보고 싶대요!</h2>
    <p>${esc(p.name)}님도 '만나 볼게요'를 눌렀어요.${sharedInterests(p).length ? `<br>둘 다 <strong>${esc(josa(sharedInterests(p).slice(0, 2).join(', '), '을/를'))}</strong> 좋아하네요.` : ''}</p>
    <div class="sheet-actions">
      <button class="btn btn-primary" type="button" id="m-chat" autofocus>지금 대화하기</button>
      <button class="btn btn-ghost" type="button" id="m-later">나중에 할게요</button>
    </div></div>`, { center: true, label: `${p.name}님과 매칭됐어요` });
  sheet.querySelector('#m-chat').onclick = () => { closeSheet(); go('chat/' + p.id); };
  sheet.querySelector('#m-later').onclick = closeSheet;
}
// 원하는 상대: 매니저가 소개할 때 참고해요
function openPrefs() {
  const u = state.user, f = prefsOf(u);
  let orgOk = !u.avoidKnown;
  const s = openSheet(`<h2>원하는 상대</h2>
    <p style="color:var(--muted);margin-top:-4px">매니저가 소개할 때 참고해요. 서로의 조건이 맞는 분만 소개해 드려요.</p>
    <div class="field"><span class="label">나이 <span class="range-val" id="age-v">${f.ageMin}~${f.ageMax}세</span></span>
      <div class="dual" id="age-dual"><div class="dual-track" aria-hidden="true"><i></i></div>
        <input type="range" id="a-min" min="19" max="60" value="${f.ageMin}" aria-label="최소 나이">
        <input type="range" id="a-max" min="19" max="60" value="${f.ageMax}" aria-label="최대 나이"></div>
      <div class="range-scale" aria-hidden="true"><span>19세</span><span>60세</span></div></div>
    <div class="field"><label for="dist">거리 <span class="range-val" id="dist-v">${f.maxDist >= 500 ? '상관없음' : f.maxDist + 'km 이내'}</span></label>
      <input class="range-1" type="range" id="dist" min="5" max="500" step="5" value="${f.maxDist}">
      <div class="range-scale" aria-hidden="true"><span>5km</span><span>상관없음</span></div></div>
    ${u.verified ? `<div class="row-item" style="margin:-6px 0 14px"><div><label for="f-org">같은 ${orgKind(u)} 사람도 괜찮아요</label><div class="sub">상대도 괜찮다고 한 경우에만 소개해요</div></div>
      <span class="switch"><input type="checkbox" role="switch" id="f-org" ${orgOk ? 'checked' : ''}><span></span></span></div>` : ''}
    <div class="sheet-actions row"><button class="btn btn-ghost" type="button" id="f-reset">초기화</button><button class="btn btn-primary" type="button" id="f-apply">저장하기</button></div>`, { label: '원하는 상대' });
  const amin = s.querySelector('#a-min'), amax = s.querySelector('#a-max'), dist = s.querySelector('#dist'), dual = s.querySelector('#age-dual');
  const sync = src => {
    let a = +amin.value, b = +amax.value;
    if (a > b) { if (src === amin) b = a; else a = b; amin.value = a; amax.value = b; }
    f.ageMin = a; f.ageMax = b; f.maxDist = +dist.value;
    s.querySelector('#age-v').textContent = `${a}~${b}세`;
    s.querySelector('#dist-v').textContent = f.maxDist >= 500 ? '상관없음' : f.maxDist + 'km 이내';
    const pct = (el, v) => (v - el.min) / (el.max - el.min);
    dual.style.setProperty('--pa', pct(amin, a)); dual.style.setProperty('--pb', pct(amax, b));
    dist.style.setProperty('--p', pct(dist, f.maxDist));
  };
  amin.oninput = () => sync(amin); amax.oninput = () => sync(amax); dist.oninput = () => sync(dist);
  bindDual(dual, amin, amax, sync);
  sync();
  const org = s.querySelector('#f-org');
  if (org) org.onchange = () => { orgOk = org.checked; };
  s.querySelector('#f-reset').onclick = () => { amin.value = DEFAULT_PREFS.ageMin; amax.value = DEFAULT_PREFS.ageMax; dist.value = DEFAULT_PREFS.maxDist; sync(); };
  s.querySelector('#f-apply').onclick = async () => {
    const patch = { prefs: { ageMin: f.ageMin, ageMax: f.ageMax, maxDist: f.maxDist } };
    if (u.verified && u.avoidKnown !== !orgOk) patch.avoidKnown = !orgOk;
    if (SERVER) { const r = await act(() => api('PATCH', '/api/me', patch)); if (!r) return; applyServer(r); }
    else { u.prefs = patch.prefs; if ('avoidKnown' in patch) u.avoidKnown = patch.avoidKnown; save(); }
    closeSheet();
    route();
    toast('저장했어요. 다음 소개부터 반영돼요.');
  };
}

/* ---------------- 프로필 상세 / 신고 / 차단 ---------------- */
function openProfileSheet(p, { inChat = false } = {}) {
  const shared = sharedInterests(p);
  const s = openSheet(`
    <div class="detail-photo" style="${avatarStyle(p)}">${p.photos && p.photos.length ? `<div class="detail-photos">${p.photos.map((u, i) => `<img src="${esc(u)}" alt="${esc(p.name)}님 사진 ${i + 1}">`).join('')}</div>` : `<span class="avatar-face" aria-hidden="true">${initial(p)}</span>`}</div>
    <h2>${esc(p.name)}, ${p.age}${vcheck(p)}</h2>
    ${badges(p, 'light')}
    <dl class="kv"><dt>${jobLabel(p.status).l}</dt><dd>${esc(p.job)}</dd><dt>${fieldLabel(p.status)}</dt><dd>${esc(p.field)}</dd><dt>지역</dt><dd>${[p.region, distText(p.dist)].filter(Boolean).map(esc).join(' · ')}</dd>${p.height ? `<dt>키</dt><dd>${p.height}cm</dd>` : ''}${detailsKV(p)}</dl>
    ${det(p.details).personality.length ? `<h3 class="sheet-h3">성격</h3>${personalityTags(p)}` : ''}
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
  if (SERVER && !(await act(() => api('POST', `/api/blocks/${encodeURIComponent(p.id)}`, {})))) return;
  doBlock(p.id);
  toast(`${p.name}님을 차단했어요.`, { label: '실행 취소', run: () => unblock(p.id).then(route) });
}
function doBlock(id) {
  if (!state.blocked.includes(id)) state.blocked.push(id);
  save();
  if (location.hash.startsWith('#/chat/')) go('matches'); else route();
}
async function unblock(id) {
  if (SERVER && !(await act(() => api('DELETE', `/api/blocks/${encodeURIComponent(id)}`)))) return false;
  state.blocked = state.blocked.filter(x => x !== id); save();
  if (SERVER) refreshAll();
  return true;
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
  s.querySelector('#rp-send').onclick = async () => {
    const r = s.querySelector('input[name=rs]:checked');
    if (!r) { s.querySelector('#rp-err').textContent = '신고 사유를 선택해 주세요.'; return; }
    const report = { id: p.id, reason: r.value, detail: s.querySelector('#rp-detail').value.trim(), at: Date.now() };
    if (SERVER) {
      const btn = s.querySelector('#rp-send'); btn.disabled = true;
      try { await api('POST', '/api/reports', { target: p.id, reason: report.reason, detail: report.detail }); }
      catch (e) { s.querySelector('#rp-err').textContent = e.message; btn.disabled = false; return; }
    } else state.reports.push(report);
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
    body = `<div class="empty">${emptyIcon('heart')}<h2>아직 매칭된 분이 없어요</h2>
      <p>소개받은 분께 '만나 볼게요'를 누르고,<br>상대도 같은 답을 하면 여기에서 대화할 수 있어요.</p>
      <div class="stack"><a class="btn btn-primary" href="#/intro">소개 보러 가기</a></div></div>`;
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
      }).join('')}</ul>` : `<p style="color:var(--muted)">위의 새 매칭을 눌러 먼저 인사해 보세요.</p>`}`;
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
  if (shared[0]) list.push(`안녕하세요! 저도 ${shared[0]} 좋아해요`);
  if (shared[1]) list.push(`${josa(shared[1], '은/는')} 어떻게 시작하게 되셨어요?`);
  if (p.prompt) list.push(`'${p.prompt.q}' 답 보고 궁금해졌어요! 더 들려주세요`);
  list.push(`반가워요 ${p.name}님! 요즘 주말엔 주로 뭐 하세요?`);
  return list.slice(0, 3);
}
function renderChat(id) {
  const p = byId(id);
  if (!p || !state.matches[id] || isBlocked(id)) {
    shell({ title: '대화', back: 'matches', body: `<div class="empty">${emptyIcon('chat')}<h2>대화를 찾을 수 없어요</h2><p>매칭이 취소됐거나 차단한 상대예요.</p><a class="btn btn-primary" href="#/matches">대화 목록으로</a></div>` });
    return;
  }
  setTitle(`${p.name}님과 대화`);
  state.matches[id].unread = 0; state.matches[id].seen = true; save();
  if (SERVER) api('POST', `/api/matches/${encodeURIComponent(id)}/read`, {}).catch(() => {});
  const msgs = state.messages[id] || (state.messages[id] = []);
  $app.innerHTML = `<div class="app chat">
    <header class="topbar">
      <button class="icon-btn" type="button" id="c-back" aria-label="대화 목록으로">${svg(P.back, 24)}</button>
      <button class="chat-head-btn" type="button" id="c-prof" aria-label="${esc(p.name)}님 프로필 보기">${avatar(p, 'av-xs')}<span style="min-width:0"><strong>${esc(p.name)}${vcheck(p)}</strong><small>${esc(p.job)} · ${esc(p.region)}</small></span></button>
      <button class="icon-btn" type="button" id="c-menu" aria-label="대화 메뉴">${svg(P.more, 24)}</button>
    </header>
    <div class="msgs" id="msgs" role="log" aria-live="polite" aria-label="메시지"></div>
    <div class="suggest" id="suggest" aria-label="추천 첫 마디"></div>
    <form class="composer" id="composer">
      <label for="c-in" class="sr-only">메시지 입력</label>
      <textarea id="c-in" rows="1" maxlength="500" placeholder="메시지를 입력하세요" enterkeyhint="send"></textarea>
      <button class="send" type="submit" id="c-send" aria-label="보내기" disabled>${svg(P.up, 20, 'stroke-width="2.5"')}</button>
    </form>
  </div>`;
  const box = $app.querySelector('#msgs'), input = $app.querySelector('#c-in'), sendBtn = $app.querySelector('#c-send'), sug = $app.querySelector('#suggest');
  const draw = (typing = false) => {
    let html = '';
    if (!state.tipClosed) html += `<div class="safety-tip"><strong>안전 수칙</strong><br>처음 만날 땐 사람 많은 공개된 장소에서, 주변에 일정을 알려 두세요. 돈을 요구하면 바로 신고해 주세요.<button class="icon-btn" type="button" id="tip-x" aria-label="안전 수칙 닫기">${svg(P.x, 16)}</button></div>`;
    html += `<div class="chat-intro">${avatar(p)}<div><strong>${esc(p.name)}님과 매칭됐어요</strong></div><div style="font-size:14px">${timeText(state.matches[id].at)}${sharedInterests(p).length ? ` · 공통 관심사: ${sharedInterests(p).map(esc).join(', ')}` : ''}</div></div>`;
    let lastDay = '';
    msgs.forEach((m, i) => {
      const day = new Date(m.at).toDateString();
      if (day !== lastDay) { html += `<div class="day-sep">${new Date(m.at).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' })}</div>`; lastDay = day; }
      html += `<div class="msg ${m.from}${m.pending ? ' pending' : ''}">${esc(m.text)}</div>`;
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
    const msg = { from: 'me', text, at: Date.now() };
    msgs.push(msg);
    input.value = ''; autosize(); save(); draw();
    input.focus();
    if (!SERVER) { scheduleReply(); return; }
    msg.pending = true; draw();
    try { const r = await api('POST', `/api/matches/${encodeURIComponent(id)}/messages`, { text }); msg.at = r.message.at; delete msg.pending; }
    catch (e) {
      msgs.splice(msgs.indexOf(msg), 1);
      if (!input.value) { input.value = text; autosize(); }
      toast(e.message);
    }
    if (chatRedraw && chatRedraw.id === id) draw();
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
      <li><button type="button" data-a="profile">${svg(P.user, 20)}프로필 보기</button></li>
      <li><button type="button" data-a="unmatch">${svg(P.heartoff, 20)}매칭 취소</button></li>
      <li><button type="button" data-a="block">${svg(P.slash, 20)}차단하기</button></li>
      <li><button type="button" data-a="report" class="danger">${svg(P.flag, 20)}신고하기</button></li>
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
        if (SERVER && !(await act(() => api('DELETE', `/api/matches/${encodeURIComponent(id)}`)))) return;
        delete state.matches[id]; delete state.messages[id]; save();
        go('matches'); toast('매칭을 취소했어요.');
      }
    });
  };
  draw();
  chatRedraw = { id, draw: () => draw() };
  // 체험판: 상대가 먼저 인사하는 경우 (첫 진입 때 한 번)
  if (!SERVER && !msgs.length && !state.matches[id].greeted) {
    state.matches[id].greeted = true; save();
    if (p.id.charCodeAt(1) % 2 === 1) scheduleReply();
  }
  if (window.matchMedia('(hover: hover)').matches) input.focus();
}

/* ================= 내 프로필 ================= */
function completeness(u) {
  const checks = [
    [!!u.verified || u.status === 'other', '학교·회사 메일로 인증해 보세요 (인증 배지가 붙어요)'],
    [u.photos.length > 0, '사진을 1장 이상 올려 보세요 (매칭 확률이 높아져요)'],
    [u.photos.length > 1, '사진을 2장 이상 올려 보세요'],
    [u.bio.length >= 40, '자기소개를 40자 이상 써 보세요'],
    [u.interests.length >= 5, '관심사를 5개 이상 골라 보세요'],
    [!!u.height, '키를 입력해 보세요'],
    [det(u.details).personality.length > 0, '성격을 골라 보세요'],
    [!!(det(u.details).body || det(u.details).mbti), '체형이나 MBTI를 채워 보세요'],
    [!!(u.prompt && u.prompt.a), '"요즘 빠져 있는 것"에 답해 보세요'],
  ];
  const done = checks.filter(c => c[0]).length;
  return { pct: Math.round(((done + 4) / (checks.length + 4)) * 100), todo: checks.filter(c => !c[0]).map(c => c[1]) };
}
function renderProfile() {
  setTitle('내 프로필');
  const u = state.user, me = meAsProfile(), c = completeness(u);
  const matchN = Object.keys(state.matches).filter(id => !isBlocked(id)).length;
  shell({ title: '내 프로필', active: 'profile', right: `<button class="icon-btn" type="button" id="to-settings" aria-label="설정">${ICON.gear}</button>`, body: `
    <div class="me-head">${avatar(me)}<h2>${esc(u.name)}, ${u.age}${vcheck(u)}</h2><p>${esc(u.job)} · ${esc(u.region)}</p>${badges(u, 'light center')}</div>
    <div class="card-box"><h3>프로필 완성도 <span style="color:var(--primary)">${c.pct}%</span></h3>
      <div class="meter" role="progressbar" aria-label="프로필 완성도" aria-valuenow="${c.pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${c.pct}%"></i></div>
      ${c.todo.length ? `<ul class="todo">${c.todo.slice(0, 3).map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p style="margin:6px 0 0;color:var(--muted);font-size:14px">모든 항목을 채웠어요.</p>'}
      <a class="btn btn-primary btn-block" href="#/edit" style="margin-top:14px">프로필 수정하기</a></div>
    <div class="card-box"><h3>신분·인증</h3>
      <div class="row-item"><span>신분</span><strong>${STATUS[u.status].l}</strong></div>
      <div class="row-item"><span>${fieldLabel(u.status)}</span><strong>${esc(u.field)}</strong></div>
      <div style="margin-top:8px">${verifyBox(u.verified, u.status)}</div></div>
    <div class="card-box"><h3>활동</h3>
      <div class="row-item"><span>받은 소개</span><strong>${state.introTotal || 0}</strong></div>
      <div class="row-item"><span>매칭</span><strong>${matchN}</strong></div></div>
    <div class="card-box"><h3>소개</h3><p style="margin:0;white-space:pre-wrap">${esc(u.bio)}</p>
      ${u.prompt && u.prompt.a ? `<div class="prompt-box"><div class="q">요즘 빠져 있는 것</div><div class="a">${esc(u.prompt.a)}</div></div>` : ''}
      <h3 style="margin-top:14px">관심사</h3><div class="tags-dark">${u.interests.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>
      ${det(u.details).personality.length ? `<h3 style="margin-top:14px">성격</h3>${personalityTags(u)}` : ''}
      <dl class="kv" style="margin-top:14px"><dt>성별</dt><dd>${genderLabel(u.gender)}</dd>${u.height ? `<dt>키</dt><dd>${u.height}cm</dd>` : ''}${detailsKV(u, true)}<dt>만나고 싶은 상대</dt><dd>${u.interestedIn === 'A' ? '모두' : genderLabel(u.interestedIn)}</dd></dl></div>` });
  $app.querySelector('#to-settings').onclick = () => go('settings');
  const vb = $app.querySelector('#do-verify');
  if (vb) vb.onclick = () => openVerifySheet(u.status, async v => {
    const ok = await askSameOrg(u);
    if (SERVER) { const r = await act(() => api('POST', '/api/me/verify', { emailTicket: v.ticket, sameOrgOk: ok })); if (r) applyServer(r); }
    else { u.verified = { type: v.type, domain: v.domain, at: v.at }; u.avoidKnown = !ok; save(); }
    renderProfile();
  });
}
function renderEdit() {
  setTitle('프로필 수정');
  const u = state.user;
  const e = { ...u, photos: [...u.photos], interests: [...u.interests], prompt: { ...(u.prompt || { a: '' }) }, details: det(u.details) };
  const draw = () => {
    shell({ title: '프로필 수정', back: 'profile', body: `
      <div class="field"><span class="label">사진 <span class="opt">(최대 3장, 첫 번째가 대표 사진)</span></span>${photoGrid(e.photos)}</div>
      <div class="field"><label for="e-nick">닉네임</label><input class="input" id="e-nick" maxlength="10" value="${esc(e.name)}"></div>
      <div class="field"><label for="e-bio">자기소개</label><textarea class="input" id="e-bio" maxlength="300">${esc(e.bio)}</textarea><div class="counter"><span id="e-bio-n">${e.bio.length}</span>/300</div></div>
      <div class="field"><label for="e-prompt">요즘 빠져 있는 것 <span class="opt">(선택)</span></label><input class="input" id="e-prompt" maxlength="40" placeholder="예: 동네 빵집 도장 깨기" value="${esc(e.prompt.a)}"></div>
      <div class="field" role="radiogroup" aria-labelledby="lb-es"><span class="label" id="lb-es">신분</span><div class="seg">
        ${Object.entries(STATUS).map(([v, st]) => `<input type="radio" name="es" id="es-${v}" value="${v}" ${e.status === v ? 'checked' : ''}><label for="es-${v}">${st.l}</label>`).join('')}</div>
        ${u.verified && e.status !== u.status ? '<div class="error">신분을 바꾸면 인증 배지가 사라지고 다시 인증해야 해요.</div>' : ''}</div>
      <div class="field"><label for="e-field">${fieldLabel(e.status)}</label><select class="input" id="e-field"><option value="">선택해 주세요</option>${fieldOptions(e.status).map(o => `<option ${e.field === o ? 'selected' : ''}>${o}</option>`).join('')}</select></div>
      <div class="field"><label for="e-job">${jobLabel(e.status).l}</label><input class="input" id="e-job" maxlength="20" placeholder="${jobLabel(e.status).ph}" value="${esc(e.job)}"></div>
      ${regionPicker('e', e.region, '지역')}
      <div class="field"><label for="e-height">키 <span class="opt">(선택)</span></label><input class="input" id="e-height" type="number" inputmode="numeric" min="120" max="230" placeholder="cm" value="${e.height || ''}"></div>
      <div class="field" role="radiogroup" aria-labelledby="lb-ei"><span class="label" id="lb-ei">만나고 싶은 상대</span><div class="seg">
        ${[['F', '여성'], ['M', '남성'], ['A', '모두']].map(([v, l]) => `<input type="radio" name="ei" id="ei-${v}" value="${v}" ${e.interestedIn === v ? 'checked' : ''}><label for="ei-${v}">${l}</label>`).join('')}</div></div>
      <div class="field"><span class="label">관심사 <span class="opt" id="e-cnt">(${e.interests.length}/10)</span></span>
        <div class="chips">${INTERESTS.map(t => `<button type="button" class="chip" aria-pressed="${e.interests.includes(t)}" data-t="${t}">${t}</button>`).join('')}</div></div>
      <h3 class="edit-sec">나를 더 소개하기</h3>
      ${aboutFields('e', e.details)}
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
    bindRegion($app, 'e', v => { e.region = v; });
    q('#e-height').oninput = ev => e.height = ev.target.value;
    $app.querySelectorAll('input[name=ei]').forEach(r => r.onchange = () => e.interestedIn = r.value);
    $app.querySelectorAll('.chip').forEach(c => c.onclick = () => {
      const t = c.dataset.t, on = e.interests.includes(t);
      if (!on && e.interests.length >= 10) { toast('관심사는 최대 10개까지예요.'); return; }
      e.interests = on ? e.interests.filter(x => x !== t) : [...e.interests, t];
      c.setAttribute('aria-pressed', String(!on));
      q('#e-cnt').textContent = `(${e.interests.length}/10)`;
    });
    bindAbout($app, 'e', e.details);
    bindPhotos($app, e.photos, () => { const y = window.scrollY; draw(); window.scrollTo(0, y); });
    q('#e-save').onclick = async () => {
      const err = stepError('basic', { nickname: e.name, interestedIn: e.interestedIn })
        || stepError('more', { status: e.status, field: e.field, region: e.region, job: e.job, height: e.height ?? '' })
        || stepError('interests', e) || detailsError(e.details) || stepError('intro', e);
      if (err) { q('#e-err').textContent = err; q('#e-err').scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
      if (SERVER) {
        const btn = q('#e-save'); btn.disabled = true; btn.textContent = '저장하는 중…';
        const r = await act(() => api('PATCH', '/api/me', { nickname: e.name, bio: e.bio, job: e.job, region: e.region, height: e.height ? +e.height : null,
          interestedIn: e.interestedIn, interests: e.interests, photos: e.photos, prompt: e.prompt.a, status: e.status, field: e.field, details: cleanDetails(e.details) }));
        if (!r) { btn.disabled = false; btn.textContent = '저장하기'; return; }
        applyServer(r);
      } else {
        state.user = { ...u, name: e.name.trim(), bio: e.bio.trim(), job: e.job.trim(), region: e.region, height: e.height ? +e.height : null,
          interestedIn: e.interestedIn, interests: e.interests, photos: e.photos, prompt: { q: '요즘 빠져 있는 것', a: e.prompt.a.trim() }, details: cleanDetails(e.details),
          status: e.status, field: e.field, verified: e.status === u.status ? u.verified : null };
      }
      save(); go('profile');
      toast(u.verified && e.status !== u.status ? '저장했어요. 신분이 바뀌어서 인증을 다시 해 주세요.' : '프로필을 저장했어요.');
    };
  };
  draw();
}

/* ================= 설정 ================= */
// 한 줄에 손잡이 두 개: 가까운 손잡이를 끌어요 (키보드로는 각 손잡이에 초점을 두고 화살표)
function bindDual(box, lo, hi, onChange) {
  const THUMB = 26;
  let active = null;
  const valueAt = x => {
    const r = box.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (x - r.left - THUMB / 2) / (r.width - THUMB)));
    return Math.round(+lo.min + ratio * (lo.max - lo.min));
  };
  const move = e => {
    const v = valueAt(e.clientX);
    if (active === lo) lo.value = Math.min(v, +hi.value); else hi.value = Math.max(v, +lo.value);
    onChange(active);
  };
  box.addEventListener('pointerdown', e => {
    const v = valueAt(e.clientX), a = +lo.value, b = +hi.value;
    active = Math.abs(v - a) < Math.abs(v - b) || (a === b && v < a) ? lo : hi;
    active.focus({ preventScroll: true });
    box.setPointerCapture(e.pointerId);
    box.classList.add('dragging');
    move(e);
    e.preventDefault();
  });
  box.addEventListener('pointermove', e => { if (active) move(e); });
  const end = () => { active = null; box.classList.remove('dragging'); };
  box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
}

// 로그인 이메일 등록·변경: 새 이메일로 인증번호를 받아 확인해야 바뀌어요
function openLoginEmail() {
  const el = openSheet(`<h2>로그인 이메일 ${state.user.loginEmail ? '바꾸기' : '등록하기'}</h2>
    <p class="sub" style="margin-top:-4px">새 이메일로 인증번호를 보내 드려요. 확인하면 다음 로그인부터 이 이메일을 써요.</p>
    <div id="le-box">${emailCodeHTML()}</div>
    <div class="sheet-actions"><button class="btn btn-ghost btn-block" type="button" id="le-close">닫기</button></div>`, { label: '로그인 이메일' });
  el.querySelector('#le-close').onclick = closeSheet;
  bindEmailCode(el.querySelector('#le-box'), { purpose: 'verify', onDone: async v => {
    if (SERVER) applyServer(await api('POST', '/api/me/login-email', { ticket: v.ticket }));
    else { state.user.loginEmail = v.email; save(); }
    closeSheet(); renderSettings(); toast('로그인 이메일을 바꿨어요.');
  } });
}
function openChangePassword() {
  const has = !SERVER || state.user.hasPassword;
  const el = openSheet(`<h2>비밀번호 ${has ? '바꾸기' : '정하기'}</h2>
    ${has ? `<div class="field"><label for="pw-0">지금 비밀번호</label><input class="input" id="pw-0" type="password" autocomplete="current-password" maxlength="64"></div>` : ''}
    ${pwFieldsHTML('새 비밀번호')}
    <p class="sub">바꾸면 이 기기만 로그인된 채로 남고, 다른 기기는 모두 로그아웃돼요.</p>
    <div class="error" id="cp-err" role="alert"></div>
    <div class="sheet-actions row"><button class="btn btn-ghost" type="button" id="cp-close">취소</button><button class="btn btn-primary" type="button" id="cp-go">${has ? '바꾸기' : '정하기'}</button></div>`, { label: '비밀번호' });
  bindEyes(el);
  el.querySelector('#cp-close').onclick = closeSheet;
  el.querySelector('#cp-go').onclick = async () => {
    const err = el.querySelector('#cp-err'), e = newPwError(el);
    if (e) { err.textContent = e; return; }
    if (SERVER) {
      try { applyServer(await api('POST', '/api/me/password', { current: has ? el.querySelector('#pw-0').value : '', next: el.querySelector('#pw-1').value })); }
      catch (e2) { err.textContent = e2.message; return; }
    }
    closeSheet(); renderSettings(); toast(SERVER ? '비밀번호를 바꿨어요. 다른 기기는 모두 로그아웃됐어요.' : '체험판이라 실제로 저장하지는 않아요.');
  };
}
// 로그인한 기기: 모르는 기기가 있으면 바로 로그아웃시킬 수 있어요
const whenText = t => { const m = Math.round((Date.now() - t) / 60e3); return m < 2 ? '지금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 1440)}일 전`; };
async function openDevices() {
  const list = await act(() => api('GET', '/api/me/sessions'));
  if (!list) return;
  const others = list.filter(s => !s.current);
  const el = openSheet(`<h2>로그인한 기기</h2>
    <p class="sub" style="margin-top:-4px">모르는 기기가 있으면 로그아웃시키고, 고객센터에 알려 주세요. 30일 동안 쓰지 않은 기기는 자동으로 로그아웃돼요.</p>
    ${list.map(s => `<div class="row-item"><div><strong>${esc(s.device)}</strong>${s.current ? ' <span class="dev-cur">이 기기</span>' : ''}<div class="sub">${esc(whenText(s.lastUsed))} 사용 · ${esc(s.ip || '')}</div></div>${s.current ? '' : `<button class="btn btn-ghost btn-sm" type="button" data-out="${esc(s.id)}">로그아웃</button>`}</div>`).join('')}
    <div class="sheet-actions">${others.length ? '<button class="btn btn-danger btn-block" type="button" id="dv-all">다른 기기 모두 로그아웃</button>' : ''}<button class="btn btn-ghost btn-block" type="button" id="dv-close">닫기</button></div>`, { label: '로그인한 기기' });
  el.querySelector('#dv-close').onclick = closeSheet;
  el.querySelectorAll('[data-out]').forEach(b => b.onclick = async () => {
    if (!(await act(() => api('DELETE', '/api/me/sessions/' + b.dataset.out)))) return;
    closeSheet(); toast('그 기기를 로그아웃시켰어요.'); openDevices();
  });
  const all = el.querySelector('#dv-all');
  if (all) all.onclick = async () => {
    const r = await act(() => api('POST', '/api/me/sessions/others', {}));
    if (!r) return;
    closeSheet(); toast(`다른 기기 ${r.n}대를 로그아웃시켰어요.`);
  };
}
function renderSettings() {
  setTitle('설정');
  const st = state.settings;
  const blocked = state.blocked.map(byId).filter(Boolean);
  shell({ title: '설정', back: 'profile', body: `
    <div class="card-box"><h3>소개</h3>
      <div class="row-item"><div><span>원하는 상대</span><div class="sub">${prefsSummary(state.user)}</div></div><button class="btn btn-ghost btn-sm" type="button" id="s-prefs">바꾸기</button></div>
      <div class="row-item"><div><label for="s-pause">소개 잠시 쉬기</label><div class="sub">쉬는 동안 새 소개를 받지 않고, 다른 분에게도 소개되지 않아요</div></div>
        <span class="switch"><input type="checkbox" role="switch" id="s-pause" ${state.user.introPause ? 'checked' : ''}><span></span></span></div></div>
    <div class="card-box"><h3>화면</h3>
      <div class="row-item"><label for="s-theme">테마</label><select class="input small" id="s-theme">
        ${[['system', '기기 설정 따르기'], ['light', '밝게'], ['dark', '어둡게']].map(([v, l]) => `<option value="${v}" ${st.theme === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
    <div class="card-box"><h3>알림</h3>
      <div class="row-item"><div><label for="s-notify">새 소개·매칭·메시지 알림</label><div class="sub">새 소개도 알려 드려요 · 정식 앱에서 푸시 알림으로 받아요</div></div>
        <span class="switch"><input type="checkbox" role="switch" id="s-notify" ${st.notify ? 'checked' : ''}><span></span></span></div>
    </div>
    <div class="card-box"><h3>혜택·광고 수신 <span style="color:var(--muted);font-weight:500;font-size:13px">(선택)</span></h3>
      <div class="row-item"><div><label for="s-mkt">마케팅 목적의 개인정보 이용</label><div class="sub">맞춤 혜택 안내에 써요 · <button class="link-btn" type="button" data-doc="consent-marketing">내용 보기</button></div></div>
        <span class="switch"><input type="checkbox" role="switch" id="s-mkt" data-consent="marketing" ${state.user.marketing ? 'checked' : ''}><span></span></span></div>
      <div class="row-item"><div><label for="s-ads">광고성 정보 수신</label><div class="sub">앱 푸시·문자·이메일 · <button class="link-btn" type="button" data-doc="consent-ads">내용 보기</button></div></div>
        <span class="switch"><input type="checkbox" role="switch" id="s-ads" data-consent="ads" ${state.user.ads ? 'checked' : ''}><span></span></span></div>
      <div class="row-item"><div><label for="s-night">야간 광고성 정보 수신</label><div class="sub">오후 9시~오전 8시 · 광고성 정보 수신을 켜야 고를 수 있어요</div></div>
        <span class="switch"><input type="checkbox" role="switch" id="s-night" data-consent="nightAds" ${state.user.nightAds ? 'checked' : ''} ${state.user.ads ? '' : 'disabled'}><span></span></span></div></div>
    <div class="card-box"><h3>같은 학교·회사 사람</h3>
      ${sameOrgRow('s-avoid', state.user)}
      ${state.user.verified || state.user.status === 'other' ? '' : '<a class="btn btn-ghost btn-block" href="#/profile" style="margin-top:8px">인증하러 가기</a>'}</div>
    <div class="card-box"><h3>차단 목록 <span style="color:var(--muted);font-weight:500">${blocked.length}명</span></h3>
      ${blocked.length ? blocked.map(p => `<div class="row-item"><span style="display:flex;gap:10px;align-items:center">${avatar(p, 'av-xs')}${esc(p.name)}</span><button class="btn btn-ghost" style="min-height:38px;padding:0 14px" type="button" data-unblock="${p.id}">차단 해제</button></div>`).join('') : '<p style="margin:0;color:var(--muted);font-size:14px">차단한 사람이 없어요.</p>'}</div>
    <div class="card-box"><h3>정보</h3>
      <div class="row-item"><a href="#/terms">이용약관</a></div>
      <div class="row-item"><a href="#/privacy"><strong>개인정보 처리방침</strong></a></div>
      <div class="row-item"><a href="#/">서비스 소개 페이지</a></div>
      ${SERVER ? '' : '<div class="row-item"><div><a href="admin.html">운영자 페이지 둘러보기</a><div class="sub">체험판에서는 예시 데이터로 보여요. 실제 서버에서는 운영자 토큰이 있어야 열려요.</div></div></div>'}</div>
    <div class="card-box"><h3>계정</h3>
      <div class="row-item" style="margin-bottom:8px"><div><strong>로그인 이메일</strong><div class="sub">${state.user.loginEmail ? esc(state.user.loginEmail) : '<span style="color:var(--danger)">아직 등록하지 않았어요</span>'}</div></div><button class="btn btn-ghost btn-sm" type="button" id="s-email">${state.user.loginEmail ? '바꾸기' : '등록하기'}</button></div>
      <div class="row-item" style="margin-bottom:8px"><div><strong>비밀번호</strong><div class="sub">${!SERVER || state.user.hasPassword ? '바꾸면 다른 기기는 모두 로그아웃돼요' : '<span style="color:var(--danger)">아직 정하지 않았어요</span>'}</div></div><button class="btn btn-ghost btn-sm" type="button" id="s-pw">${!SERVER || state.user.hasPassword ? '바꾸기' : '정하기'}</button></div>
      <p style="margin:0 0 12px;color:var(--muted);font-size:14px">${SERVER ? '탈퇴하면 프로필, 사진, 매칭, 대화가 바로 지워져요.' : '체험판은 모든 정보가 이 기기에만 저장돼요.'}</p>
      ${SERVER ? '<button class="btn btn-ghost btn-block" type="button" id="s-devices" style="margin-bottom:8px">로그인한 기기 보기</button><button class="btn btn-ghost btn-block" type="button" id="s-logout" style="margin-bottom:8px">로그아웃</button>' : ''}
      <button class="btn btn-danger btn-block" type="button" id="s-reset">${SERVER ? '탈퇴하기' : '모든 데이터 삭제하고 탈퇴'}</button></div>` });
  const q = s => $app.querySelector(s);
  q('#s-prefs').onclick = openPrefs;
  q('#s-pause').onchange = async ev => { if (!(await setIntroPause(ev.target.checked))) renderSettings(); };
  q('#s-theme').onchange = ev => { st.theme = ev.target.value; save(); applyTheme(); };
  q('#s-notify').onchange = ev => { st.notify = ev.target.checked; save(); toast(st.notify ? '알림을 켰어요.' : '알림을 껐어요.'); };
  const CONSENT_NAMES = { marketing: '마케팅 목적의 개인정보 이용', ads: '광고성 정보 수신', nightAds: '야간 광고성 정보 수신' };
  $app.querySelectorAll('[data-consent]').forEach(sw => sw.onchange = async () => {
    const key = sw.dataset.consent, val = sw.checked;
    if (SERVER) { const r = await act(() => api('PATCH', '/api/me', { [key]: val })); if (!r) { renderSettings(); return; } applyServer(r); }
    else { state.user[key] = val; if (key === 'ads' && !val) state.user.nightAds = false; save(); }
    renderSettings();
    // 정보통신망법: 수신 동의·철회 처리 결과를 바로 알려야 해요
    toast(`${today()} ${CONSENT_NAMES[key]}${val ? '에 동의했어요.' : ' 동의를 철회했어요.'}`);
  });
  $app.querySelectorAll('[data-doc]').forEach(b => b.onclick = () => openLegal(b.dataset.doc));
  q('#s-avoid').onchange = async ev => {
    if (SERVER) { const r = await act(() => api('PATCH', '/api/me', { avoidKnown: !ev.target.checked })); if (!r) { renderSettings(); return; } applyServer(r); }
    else state.user.avoidKnown = !ev.target.checked;
    save();
    const k = orgKind(state.user);
    toast(ev.target.checked ? `같은 ${k} 사람도 소개받을 수 있어요. (서로 괜찮다고 한 경우만)` : `같은 ${k} 사람은 서로 보이지 않아요.`);
  };
  $app.querySelectorAll('[data-unblock]').forEach(b => b.onclick = async () => {
    const id = b.dataset.unblock;
    if (!(await unblock(id))) return;
    renderSettings();
    toast(`${byId(id).name}님 차단을 해제했어요.`);
  });
  q('#s-email').onclick = openLoginEmail;
  q('#s-pw').onclick = openChangePassword;
  const dv = q('#s-devices');
  if (dv) dv.onclick = openDevices;
  const lo = q('#s-logout');
  if (lo) lo.onclick = async () => { await api('POST', '/api/logout', {}).catch(() => {}); signedOut('로그아웃했어요.'); };
  q('#s-reset').onclick = async () => {
    const ok = await confirmDialog({ title: '정말 탈퇴할까요?', body: '프로필, 매칭, 대화가 모두 지워지고 되돌릴 수 없어요.', ok: '삭제하고 탈퇴', danger: true });
    if (!ok) return;
    if (SERVER) {
      if (!(await act(() => api('DELETE', '/api/me')))) return;
      signedOut('탈퇴했어요. 이용해 주셔서 고마워요.');
      return;
    }
    state = defaultState();
    try { localStorage.removeItem(STORE_KEY); } catch {}
    applyTheme(); go(''); toast('모든 데이터를 지웠어요. 이용해 주셔서 고마워요.');
  };
}

/* ---------------- 시작 ---------------- */
// 서버에서 열렸으면 서버 모드, 파일로 열렸거나 서버가 없으면 체험판
async function init() {
  if (location.protocol.startsWith('http')) {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 4000);
      const r = await fetch('api/config', { signal: ctl.signal, credentials: 'same-origin' });
      clearTimeout(t);
      const cfg = r.ok && (r.headers.get('content-type') || '').includes('json') ? await r.json() : null;
      if (cfg && cfg.mode === 'server') SERVER = cfg;
    } catch {}
  }
  if (SERVER) {
    PROFILES.length = 0;
    state = loadPrefs();
    applyTheme();
    try { applyServer(await api('GET', '/api/me')); startEvents(); } catch {}
    await handleIdentityRedirect();
  } else state = load() || defaultState();
  applyTheme();
  route();
}
init();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
