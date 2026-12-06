/* 루담 운영자 페이지
 * - 서버 모드: ADMIN_TOKEN 으로 로그인해 /api/admin/* 를 불러요. 모든 조회·처리는 서버의 운영자 기록(admin_logs)에 남아요.
 * - 체험 모드: 서버가 없으면(파일로 열거나 정적 호스팅) 예시 데이터로 같은 화면을 보여 줘요.
 */
'use strict';

const $root = document.getElementById('adm');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const svg = (d, w = 20, extra = '') => `<svg ${extra} width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  flag: '<path d="M4 21V4m0 0h12l-2 4 2 4H4"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7m5.5 8.5a6.5 6.5 0 0 0-4-6"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  out: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4M21 4v5h-5"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V6z"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 9.2-9.2M17 6l3 3M14 9l2 2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};
const STATUS_LABEL = { student: '대학생', worker: '직장인', other: '그 외' };
const GENDER_LABEL = { F: '여성', M: '남성', A: '모두' };
const REPORT_STATUS = { open: '처리 대기', banned: '이용 제한', dismissed: '문제 없음' };
const ACTION_LABEL = {
  stats: '대시보드 조회', 'users.list': '회원 목록 조회', 'users.view': '회원 상세 조회', 'users.ban': '회원 이용 제한',
  'users.unban': '이용 제한 해제', 'photos.view': '회원 사진 열람', 'reports.list': '신고 목록 조회',
  'reports.ban': '신고 처리 · 이용 제한', 'reports.dismiss': '신고 처리 · 문제 없음',
  setup: '첫 운영자 계정 만들기', login: '로그인', 'login.fail': '로그인 실패', 'me.password': '내 비밀번호 변경',
  'me.totp.on': '2단계 인증 켬', 'me.totp.off': '2단계 인증 끔', 'accounts.create': '운영자 계정 추가',
  'match.queue': '소개 대기 목록 조회', 'match.candidates': '소개 후보 조회', 'intros.create': '소개 보내기', 'intros.list': '보낸 소개 조회',
  'accounts.update': '운영자 계정 변경', 'accounts.delete': '운영자 계정 삭제', 'cli.reset': '서버에서 비밀번호 초기화',
};
const ROLES = { owner: ['최고 관리자', '모든 기능 + 운영자 계정 관리 + 운영 기록'], manager: ['처리 담당', '조회 + 신고 처리·이용 제한 + 사진 열람'], viewer: ['조회만', '대시보드·신고·회원 조회만'] };

const ui = { mode: null, me: null, tab: 'dash', matchView: 'queue', pick: null, userFilter: 'all', userQuery: '', reportStatus: 'open', openUser: null };

/* ---------------- 날짜·숫자 ---------------- */
const fmtN = n => Number(n || 0).toLocaleString('ko-KR');
const pad = n => String(n).padStart(2, '0');
function fmtDate(t, withTime = true) {
  if (!t) return '-';
  const d = new Date(t);
  const s = `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
  return withTime ? `${s} ${pad(d.getHours())}:${pad(d.getMinutes())}` : s;
}
function ago(t) {
  if (!t) return '기록 없음';
  const m = Math.round((Date.now() - t) / 60e3);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}시간 전`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d}일 전` : fmtDate(t, false);
}

/* ---------------- 데이터 불러오기 ---------------- */
async function call(method, path, body) {
  if (ui.mode === 'demo') return Demo.handle(method, path, body);
  const send = method !== 'GET';
  const res = await fetch('api/admin' + path, {
    method, headers: send ? { 'Content-Type': 'application/json' } : {},
    body: send ? JSON.stringify(body || {}) : undefined, credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && ui.me && !['/login', '/setup'].includes(path)) { ui.me = null; renderLogin('로그인 시간이 지났어요. 다시 로그인해 주세요.'); throw new Error('다시 로그인해 주세요.'); }
  if (!res.ok) throw new Error(data.error || '요청을 처리하지 못했어요.');
  return data;
}
const can = perm => !!(ui.me && ui.me.perms.includes(perm));

/* ---------------- 체험 모드 예시 데이터 ---------------- */
const Demo = (() => {
  const DAY = 864e5, t0 = Date.now();
  const users = PROFILES.map((p, i) => ({
    id: p.id, name: p.name, age: p.age, gender: p.gender, region: p.region, status: p.status, field: p.field, job: p.job,
    verified: p.verified ? p.status === 'student' ? 'student' : 'worker' : null, banned: false, photos: 0, hue: p.hue,
    joinedAt: t0 - ((i * 7) % 14) * DAY - i * 3.1e6, lastSeen: t0 - (i % 5) * 3.6e6 * (i % 3 + 1), reports: 0,
    interestedIn: p.gender === 'F' ? 'M' : 'F', height: p.height, details: p.details, interests: p.interests, bio: p.bio, prompt: p.prompt ? p.prompt.a : '',
    orgDomain: p.orgDomain, sameOrgOk: p.sameOrgOk ? 1 : 0, marketing: i % 2 === 0, ads: i % 3 === 0, nightAds: false,
    prefs: { ageMin: Math.max(19, p.age - 6), ageMax: p.age + 6, maxDist: 100 }, introPause: p.id === 'p9',
  }));
  // 예시 소개 기록
  const H = 3.6e6;
  const intros = [
    { id: 'i3', a: 'p1', b: 'm1', note: "두 분 모두 '사진'과 '여행'에 관심이 많아요. 편하게 이야기 나눠 보세요.", ansA: 'yes', ansB: 'yes', at: t0 - 4 * DAY, admin: 'owner' },
    { id: 'i2', a: 'p2', b: 'm2', note: "두 분 모두 '러닝'을 좋아하고 서울에 살아서 만나기도 편해요.", ansA: 'yes', ansB: null, at: t0 - 20 * H, admin: 'owner' },
    { id: 'i1', a: 'p3', b: 'm3', note: '둘 다 차분한 편이에요. 서로 다른 매력이 잘 어울릴 것 같아요.', ansA: 'no', ansB: 'yes', reasonA: '거리가 멀어요', at: t0 - 6 * DAY, admin: 'owner' },
  ].map(i => ({ ...i, expiresAt: i.at + INTRO_DAYS * DAY }));
  const introStatus = i => i.ansA === 'no' || i.ansB === 'no' ? 'declined' : i.ansA === 'yes' && i.ansB === 'yes' ? 'matched' : Date.now() > i.expiresAt ? 'expired' : 'waiting';
  const busyIds = () => new Set(intros.filter(i => introStatus(i) === 'waiting').flatMap(i => [i.a, i.b]));
  const wants = (x, y) => (x.interestedIn === 'A' || x.interestedIn === y.gender) && (y.interestedIn === 'A' || y.interestedIn === x.gender);
  const byId = id => users.find(u => u.id === id);
  const reports = [
    { id: 3, target: 'm7', reporter: 'p2', reason: '돈을 요구하거나 사기로 의심돼요', detail: '투자 앱을 깔라고 계속 권해요.', status: 'open', at: t0 - 2.1 * 3.6e6,
      snapshot: { messages: [
        { from: 'target', text: '안녕하세요 반가워요', at: t0 - 30 * 3.6e6 }, { from: 'reporter', text: '안녕하세요!', at: t0 - 29 * 3.6e6 },
        { from: 'target', text: '혹시 코인 해보셨어요? 제가 수익 나는 방법 알려 드릴게요', at: t0 - 5 * 3.6e6 },
        { from: 'target', text: '이 앱 깔고 제 초대 코드 넣으시면 돼요', at: t0 - 3 * 3.6e6 }] } },
    { id: 2, target: 'm8', reporter: 'p6', reason: '욕설·괴롭힘·성희롱', detail: '답장을 늦게 했다고 욕을 했어요.', status: 'open', at: t0 - 9 * 3.6e6,
      snapshot: { messages: [{ from: 'target', text: '왜 답장 안 해요?', at: t0 - 11 * 3.6e6 }, { from: 'target', text: '(욕설이 담긴 메시지)', at: t0 - 10 * 3.6e6 }] } },
    { id: 1, target: 'p10', reporter: 'm4', reason: '부적절한 사진', detail: '', status: 'dismissed', at: t0 - 3 * DAY, handledAt: t0 - 2.5 * DAY, snapshot: { messages: [] } },
  ];
  const logs = [];
  const me = { id: 'a_owner', username: 'owner', role: 'owner', roleLabel: '최고 관리자', perms: ['view', 'act', 'photos', 'accounts', 'logs'], totp: false };
  const accounts = [{ id: 'a_owner', username: 'owner', role: 'owner', roleLabel: '최고 관리자', totp: false, disabled: false, createdAt: t0 - 20 * DAY, lastLogin: t0 }];
  const sync = () => users.forEach(u => { u.reports = reports.filter(r => r.target === u.id).length; });
  sync();
  const log = (action, target) => logs.unshift({ ip: '체험 모드', admin: 'owner', action, target: target ?? null, at: Date.now() });
  const strip = u => { const { interestedIn, height, details, interests, bio, prompt, orgDomain, sameOrgOk, marketing, ads, nightAds, prefs, introPause, ...row } = u; return row; };
  const introRow = u => ({ ...strip(u), interestedIn: u.interestedIn, prefs: u.prefs, interests: u.interests, details: u.details, bio: u.bio });
  function handle(method, path, body = {}) {
    const [p, qs] = path.split('?'), q = new URLSearchParams(qs || '');
    let m;
    if (p === '/stats') {
      log('stats');
      const live = users.filter(u => !u.banned), day = new Date(); day.setHours(0, 0, 0, 0);
      const signups = Array.from({ length: 14 }, (_, i) => {
        const s0 = day.getTime() - (13 - i) * DAY;
        return { day: s0, n: users.filter(u => u.joinedAt >= s0 && u.joinedAt < s0 + DAY).length + [3, 5, 2, 6, 4, 8, 7, 5, 9, 6, 11, 8, 12, 10][i] };
      });
      const group = k => live.reduce((o, u) => ((o[u[k]] = (o[u[k]] || 0) + 1), o), {});
      return { users: live.length, banned: users.length - live.length, today: signups[13].n, week: signups.slice(7).reduce((a, b) => a + b.n, 0),
        active: live.filter(u => t0 - u.lastSeen < DAY).length, online: 4, matches: 37, matchesToday: 5, messagesToday: 128,
        intros: intros.length + 58, introsToday: intros.filter(i => i.at >= day.getTime()).length + 3, introsWaiting: busyIds().size / 2, introsMatched: intros.filter(i => introStatus(i) === 'matched').length + 21,
        openReports: reports.filter(r => r.status === 'open').length, verified: live.filter(u => u.verified).length,
        gender: group('gender'), status: group('status'), signups };
    }
    if (p === '/users' && method === 'GET') {
      log('users.list', q.get('q'));
      const s = (q.get('q') || '').trim(), f = q.get('filter') || 'all';
      return users.filter(u => (!s || [u.name, u.id, u.job, u.region].some(v => String(v).includes(s)))
        && (f === 'all' || (f === 'banned' && u.banned) || (f === 'verified' && u.verified && !u.banned) || (f === 'reported' && u.reports) || (f === 'active' && !u.banned)))
        .sort((a, b) => b.joinedAt - a.joinedAt).map(strip);
    }
    if ((m = /^\/users\/(\w+)$/.exec(p))) {
      const u = byId(m[1]); if (!u) throw new Error('회원을 찾을 수 없어요.');
      log('users.view', u.id);
      const name = id => (byId(id) || {}).name || '(탈퇴)';
      return { ...u, photoFiles: [], verifiedAt: u.verified ? u.joinedAt + 3.6e6 : null,
        counts: { intros: intros.filter(i => i.a === u.id || i.b === u.id).length, introsYes: intros.filter(i => (i.a === u.id && i.ansA === 'yes') || (i.b === u.id && i.ansB === 'yes')).length, matches: u.age % 7, messages: (u.age * 11) % 90, blockedBy: u.reports },
        reportsGot: reports.filter(r => r.target === u.id).map(r => ({ ...r, reporterName: name(r.reporter) })),
        reportsMade: reports.filter(r => r.reporter === u.id).map(r => ({ ...r, targetName: name(r.target) })),
        consents: [['age', 1], ['terms', 1], ['privacy', 1], ['sensitive', 1], ['marketing', u.marketing ? 1 : 0], ['ads', u.ads ? 1 : 0]]
          .map(([item, agreed]) => ({ item, agreed, version: '2026-12-05', at: u.joinedAt })),
        access: [{ ip: '203.0.113.' + (u.age % 200), kind: 'connect', at: u.lastSeen }, { ip: '203.0.113.' + (u.age % 200), kind: 'login', at: u.joinedAt }] };
    }
    if ((m = /^\/users\/(\w+)\/(ban|unban)$/.exec(p))) {
      const u = byId(m[1]); u.banned = m[2] === 'ban'; log('users.' + m[2], u.id);
      if (u.banned) reports.forEach(r => { if (r.target === u.id && r.status === 'open') { r.status = 'banned'; r.handledAt = Date.now(); } });
      return { ok: true };
    }
    if (p === '/reports' && method === 'GET') {
      const st = q.get('status') || 'open'; log('reports.list', st);
      return reports.filter(r => st === 'all' || r.status === st).map(r => ({ ...r, targetName: byId(r.target).name, reporterName: byId(r.reporter).name, targetReports: byId(r.target).reports }));
    }
    if ((m = /^\/reports\/(\d+)$/.exec(p))) {
      const r = reports.find(x => x.id === +m[1]); log('reports.' + (body.action === 'ban' ? 'ban' : 'dismiss'), r.id);
      if (body.action === 'ban') { byId(r.target).banned = true; reports.forEach(x => { if (x.target === r.target && x.status === 'open') { x.status = 'banned'; x.handledAt = Date.now(); } }); }
      else { r.status = 'dismissed'; r.handledAt = Date.now(); }
      sync(); return { ok: true };
    }
    if (p === '/match/queue') {
      log('match.queue');
      const busy = busyIds(), live = users.filter(u => !u.banned);
      const queue = live.filter(u => !u.introPause && !busy.has(u.id)).map(u => {
        const mine = intros.filter(i => i.a === u.id || i.b === u.id);
        return { ...introRow(u), waitingSince: Math.max(u.joinedAt, ...mine.map(i => i.at)), introN: mine.length };
      }).sort((x, y) => x.waitingSince - y.waitingSince);
      return { queue, gender: queue.reduce((o, u) => ((o[u.gender] = (o[u.gender] || 0) + 1), o), {}), open: busy.size / 2, paused: live.filter(u => u.introPause).length };
    }
    if ((m = /^\/match\/candidates\/(\w+)$/.exec(p))) {
      const me = byId(m[1]); log('match.candidates', me.id);
      const busy = busyIds();
      const list = users.filter(u => u.id !== me.id && !u.banned && wants(me, u)
          && !intros.some(i => (i.a === me.id && i.b === u.id) || (i.b === me.id && i.a === u.id))
          && u.age >= me.prefs.ageMin && u.age <= me.prefs.ageMax && me.age >= u.prefs.ageMin && me.age <= u.prefs.ageMax)
        .map(u => { const r = introMatch(me, u); return { ...introRow(u), score: r.score, good: r.good, warn: r.warn, busy: busy.has(u.id) || u.introPause, paused: u.introPause, note: suggestIntroNote(me, u) }; })
        .sort((x, y) => x.busy - y.busy || y.score - x.score);
      return { person: { ...introRow(me), busy: busy.has(me.id) }, candidates: list.slice(0, 30) };
    }
    if (p === '/intros' && method === 'POST') {
      const busy = busyIds();
      if (busy.has(body.a) || busy.has(body.b)) throw new Error('둘 중 한 명이 이미 답을 기다리는 소개가 있어요.');
      if (!body.note || body.note.length < 5) throw new Error('매니저 한마디를 5자 이상 써 주세요.');
      const t = Date.now();
      intros.unshift({ id: 'i' + t, a: body.a, b: body.b, note: body.note, ansA: null, ansB: null, at: t, expiresAt: t + INTRO_DAYS * DAY, admin: 'owner' });
      log('intros.create', `${body.a} ↔ ${body.b}`); return { ok: true };
    }
    if (p === '/intros') {
      log('intros.list');
      return intros.map(i => ({ ...i, aName: byId(i.a).name, bName: byId(i.b).name, status: introStatus(i) }));
    }
    if (p === '/logs') return logs.slice(0, 200);
    if (p === '/me') return me;
    if (p === '/accounts' && method === 'GET') return accounts;
    if (p === '/accounts' && method === 'POST') {
      if (!/^[a-z0-9_.-]{3,20}$/.test(body.username || '')) throw new Error('아이디는 영문 소문자·숫자·._- 로 3~20자예요.');
      if (accounts.some(a => a.username === body.username)) throw new Error('이미 있는 아이디예요.');
      if (!body.password || body.password.length < 10 || !/[A-Za-z]/.test(body.password) || !/\d/.test(body.password)) throw new Error('비밀번호는 영문과 숫자를 섞어 10자 이상으로 정해 주세요.');
      const a = { id: 'a_' + Math.random().toString(36).slice(2, 8), username: body.username, role: body.role, roleLabel: ROLES[body.role][0], totp: false, disabled: false, createdAt: Date.now(), lastLogin: null };
      accounts.push(a); log('accounts.create', `${a.username} (${a.roleLabel})`); return a;
    }
    if ((m = /^\/accounts\/(\w+)$/.exec(p))) {
      const a = accounts.find(x => x.id === m[1]);
      if (method === 'DELETE') { accounts.splice(accounts.indexOf(a), 1); log('accounts.delete', a.username); return { ok: true }; }
      if (body.role) { a.role = body.role; a.roleLabel = ROLES[body.role][0]; }
      if (body.disabled !== undefined) a.disabled = !!body.disabled;
      if (body.password) a.totp = false;
      log('accounts.update', a.username); return a;
    }
    if (p === '/me/password') { if (!body.next || body.next.length < 10) throw new Error('비밀번호는 10자 이상으로 정해 주세요.'); log('me.password'); return { ok: true }; }
    if (p === '/me/totp/start') return { secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', uri: 'otpauth://totp/%EC%B2%AB%EB%88%88%20%EC%9A%B4%EC%98%81%EC%9E%90:owner?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=%EC%B2%AB%EB%88%88%20%EC%9A%B4%EC%98%81%EC%9E%90' };
    if (p === '/me/totp/enable') { if (!/^\d{6}$/.test(body.code || '')) throw new Error('앱에 보이는 6자리 숫자를 입력해 주세요.'); me.totp = true; accounts[0].totp = true; log('me.totp.on'); return { ok: true }; }
    if (p === '/me/totp/disable') { me.totp = false; accounts[0].totp = false; log('me.totp.off'); return { ok: true }; }
    if (p === '/logout') return { ok: true };
    throw new Error('없는 주소예요.');
  }
  return { handle: (...a) => new Promise((ok, no) => setTimeout(() => { try { ok(JSON.parse(JSON.stringify(handle(...a)))); } catch (e) { no(e); } }, 120)) };
})();

/* ---------------- 공통 조각 ---------------- */
function toast(msg) {
  let w = document.querySelector('.toast-wrap');
  if (!w) { w = document.createElement('div'); w.className = 'toast-wrap'; w.setAttribute('role', 'status'); document.body.append(w); }
  w.innerHTML = `<div class="toast">${esc(msg)}</div>`;
  clearTimeout(toast.t); toast.t = setTimeout(() => { w.innerHTML = ''; }, 2600);
}
const avatar = (u, size = 40) => `<span class="adm-av" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .42)}px;background:linear-gradient(150deg,hsl(${u.hue} 42% 74%),hsl(${(u.hue + 25) % 360} 38% 60%))" aria-hidden="true">${esc(String(u.name || '?').slice(0, 1))}</span>`;
const loading = () => '<div class="adm-loading" aria-busy="true"><span></span><span></span><span></span></div>';
const failBox = (e, retry) => `<div class="adm-empty"><p>${esc(e.message)}</p><button class="btn btn-ghost" type="button" data-retry="${retry}">다시 불러오기</button></div>`;
function confirmBox({ title, body, okText, danger, input }) {
  return new Promise(resolve => {
    const d = document.createElement('div');
    d.className = 'adm-modal-back';
    d.innerHTML = `<div class="adm-modal" role="dialog" aria-modal="true" aria-labelledby="cm-t">
      <h2 id="cm-t">${esc(title)}</h2><p class="adm-muted">${body}</p>
      ${input ? `<label class="adm-label" for="cm-in">${esc(input)}</label><input class="input" id="cm-in" maxlength="200" autocomplete="off">` : ''}
      <div class="adm-modal-actions"><button class="btn btn-ghost" type="button" data-no>취소</button><button class="btn ${danger ? 'btn-warn' : 'btn-primary'}" type="button" data-ok>${esc(okText)}</button></div></div>`;
    document.body.append(d);
    const done = v => { d.remove(); document.removeEventListener('keydown', key); resolve(v); };
    const key = e => { if (e.key === 'Escape') done(null); };
    document.addEventListener('keydown', key);
    d.querySelector('[data-no]').onclick = () => done(null);
    d.querySelector('[data-ok]').onclick = () => done(input ? d.querySelector('#cm-in').value.trim() : true);
    d.onclick = e => { if (e.target === d) done(null); };
    (d.querySelector('#cm-in') || d.querySelector('[data-ok]')).focus();
  });
}

/* ---------------- 로그인 ---------------- */
async function boot() {
  let server = false;
  try { const r = await fetch('api/config', { cache: 'no-store' }); server = r.ok && (await r.json()).mode === 'server'; } catch { /* 체험 모드 */ }
  if (!server) { ui.mode = 'demo'; return renderLogin(); }
  ui.mode = 'server';
  try { ui.me = await call('GET', '/me'); return renderShell(); } catch { ui.me = null; }
  let st = { needsSetup: false };
  try { st = await call('GET', '/status'); } catch { /* 무시 */ }
  if (st.needsSetup) return renderSetup(st);
  renderLogin();
}
const loginFrame = (title, inner) => `<main class="adm-login"><div class="adm-login-card">
  <div class="adm-brand">${svg(I.shield, 22)}<span>루담 운영자</span></div><h1>${title}</h1>${inner}
  <a class="adm-back" href="./">← 서비스로 돌아가기</a></div></main>`;
function renderSetup(st) {
  $root.innerHTML = loginFrame('처음 운영자 계정 만들기', `
    <p class="adm-muted">처음 한 번만 해요. 서버 설정(<code>.env</code>)의 <code>ADMIN_TOKEN</code>을 설치 키로 넣고, 앞으로 쓸 아이디와 비밀번호를 정하세요. 이 계정이 <b>최고 관리자</b>가 돼요.</p>
    ${st.setupReady ? '' : '<p class="error">서버에 ADMIN_TOKEN(24자 이상)이 설정되어 있지 않아요. .env 에 넣고 서버를 다시 켜 주세요.</p>'}
    <form id="setup-f" novalidate>
      <label class="adm-label" for="sk">설치 키 (ADMIN_TOKEN)</label><input class="input" id="sk" type="password" autocomplete="off" required>
      <label class="adm-label" for="su">아이디</label><input class="input" id="su" autocomplete="username" required maxlength="20" placeholder="영문 소문자·숫자 3~20자">
      <label class="adm-label" for="sp">비밀번호</label><input class="input" id="sp" type="password" autocomplete="new-password" required placeholder="영문과 숫자를 섞어 10자 이상">
      <p class="error" id="s-err" role="alert"></p>
      <button class="btn btn-primary btn-block" type="submit">계정 만들고 시작하기</button>
    </form>`);
  const f = document.getElementById('setup-f');
  document.getElementById('sk').focus();
  f.onsubmit = async e => {
    e.preventDefault();
    const btn = f.querySelector('button'); btn.disabled = true;
    try {
      ui.me = await call('POST', '/setup', { setupKey: f.sk.value, username: f.su.value.trim(), password: f.sp.value });
      toast('운영자 계정을 만들었어요. 내 계정에서 2단계 인증을 꼭 켜 주세요.');
      renderShell();
    } catch (e2) { document.getElementById('s-err').textContent = e2.message; btn.disabled = false; }
  };
}
function renderLogin(err = '') {
  if (ui.mode === 'demo') {
    $root.innerHTML = loginFrame('체험 모드로 둘러보기', `<p class="adm-muted">서버에 연결되지 않아 <strong>예시 데이터</strong>로 화면을 보여 드려요. 처리 결과는 이 창을 닫으면 사라져요.<br>실제 서버에서는 운영자 아이디·비밀번호(＋2단계 인증)로 로그인해요.</p>
      <button class="btn btn-primary btn-block" type="button" id="demo-go">최고 관리자로 둘러보기</button>`);
    document.getElementById('demo-go').onclick = async () => { ui.me = await call('GET', '/me'); renderShell(); };
    return;
  }
  $root.innerHTML = loginFrame('운영자 로그인', `
    <form id="login-f" novalidate>
      <label class="adm-label" for="lu">아이디</label><input class="input" id="lu" autocomplete="username" required maxlength="20">
      <label class="adm-label" for="lp">비밀번호</label><input class="input" id="lp" type="password" autocomplete="current-password" required>
      <div id="otp-box" hidden><label class="adm-label" for="lo">인증 앱의 6자리 번호</label><input class="input adm-otp" id="lo" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]*"></div>
      <p class="error" id="l-err" role="alert">${esc(err)}</p>
      <button class="btn btn-primary btn-block" type="submit">로그인</button>
    </form>
    <p class="adm-muted adm-small">비밀번호를 잊었거나 휴대폰을 잃어버렸다면 서버에서 <code>node admin-cli.js reset 아이디</code> 를 실행하세요.</p>`);
  const f = document.getElementById('login-f');
  document.getElementById('lu').focus();
  f.onsubmit = async e => {
    e.preventDefault();
    const btn = f.querySelector('button'), errEl = document.getElementById('l-err'), otpBox = document.getElementById('otp-box');
    btn.disabled = true; errEl.textContent = '';
    try {
      const r = await call('POST', '/login', { username: f.lu.value.trim(), password: f.lp.value, otp: otpBox.hidden ? undefined : f.lo.value.trim() });
      if (r.needOtp) { otpBox.hidden = false; f.lo.focus(); btn.disabled = false; btn.textContent = '확인'; return; }
      ui.me = r; renderShell();
    } catch (e2) { errEl.textContent = e2.message; btn.disabled = false; if (!otpBox.hidden) { f.lo.value = ''; f.lo.focus(); } }
  };
}
async function logout() {
  try { await call('POST', '/logout'); } catch { /* 무시 */ }
  ui.me = null; ui.tab = 'dash'; renderLogin();
}

/* ---------------- 화면 틀 ---------------- */
const TABS = [['dash', '대시보드', I.home, 'view'], ['match', '소개', I.heart, 'view'], ['reports', '신고', I.flag, 'view'], ['users', '회원', I.users, 'view'], ['accounts', '운영자 계정', I.key, 'accounts'], ['logs', '운영 기록', I.list, 'logs']];
function renderShell() {
  const tabs = TABS.filter(t => can(t[3]));
  if (!tabs.some(t => t[0] === ui.tab)) ui.tab = 'dash';
  $root.innerHTML = `<div class="adm">
    <aside class="adm-side">
      <div class="adm-brand">${svg(I.shield, 22)}<span>루담 운영자</span></div>
      ${ui.mode === 'demo' ? '<span class="adm-demo">체험 모드 · 예시 데이터</span>' : ''}
      <nav class="adm-nav" aria-label="운영 메뉴">
        ${tabs.map(([k, label, ic]) => `<button type="button" data-tab="${k}">${svg(ic)}<span>${label}</span><i class="adm-count" data-count="${k}" hidden></i></button>`).join('')}
      </nav>
      <div class="adm-side-foot">
        <button class="adm-me" type="button" id="me-btn" aria-label="내 계정">${svg(I.user)}<span><b>${esc(ui.me.username)}</b><small>${esc(ui.me.roleLabel)}${ui.me.totp ? '' : ' · <em>2단계 인증 꺼짐</em>'}</small></span></button>
        <button class="adm-logout" type="button" id="logout" aria-label="${ui.mode === 'demo' ? '나가기' : '로그아웃'}" title="${ui.mode === 'demo' ? '나가기' : '로그아웃'}">${svg(I.out)}</button>
      </div>
    </aside>
    <main class="adm-main" id="main" tabindex="-1"></main>
  </div>`;
  $root.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => go(b.dataset.tab); });
  document.getElementById('logout').onclick = logout;
  document.getElementById('me-btn').onclick = openMe;
  go(ui.tab);
}
function go(tab) {
  ui.tab = tab;
  $root.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  // 운영 모드에서는 2단계 인증을 켜야 회원 정보를 볼 수 있어요
  if (ui.me.totpRequired && !ui.me.totp) {
    document.getElementById('main').innerHTML = `<div class="adm-empty"><h2>먼저 2단계 인증을 켜 주세요</h2>
      <p>회원의 개인정보를 지키기 위해, 2단계 인증을 켠 운영자만 회원 정보를 볼 수 있어요. 휴대폰에 인증 앱(Google Authenticator 등)을 설치하고 1분이면 끝나요.</p>
      <button class="btn btn-primary" type="button" id="gate-totp">2단계 인증 켜기</button></div>`;
    document.getElementById('gate-totp').onclick = openMe;
    return;
  }
  ({ dash: renderDash, match: renderMatch, reports: renderReports, users: renderUsers, accounts: renderAccounts, logs: renderLogs })[tab]();
  document.getElementById('main').focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
function setCount(n) {
  const el = $root.querySelector('[data-count="reports"]');
  if (el) { el.hidden = !n; el.textContent = n > 99 ? '99+' : n; }
}
const head = (title, sub, right = '') => `<header class="adm-head"><div><h1>${title}</h1>${sub ? `<p class="adm-muted">${sub}</p>` : ''}</div>${right}</header>`;
const refreshBtn = `<button class="icon-btn" type="button" data-refresh aria-label="새로고침" title="새로고침">${svg(I.refresh)}</button>`;
function bindCommon(main, again) {
  main.querySelectorAll('[data-refresh],[data-retry]').forEach(b => { b.onclick = again; });
}

/* ---------------- 대시보드 ---------------- */
async function renderDash() {
  const main = document.getElementById('main');
  main.innerHTML = head('대시보드', '오늘 서비스 상황을 한눈에 봐요.', refreshBtn) + loading();
  bindCommon(main, renderDash);
  let s;
  try { s = await call('GET', '/stats'); } catch (e) { main.innerHTML = head('대시보드') + failBox(e, 'dash'); return bindCommon(main, renderDash); }
  setCount(s.openReports);
  const tile = (label, value, sub, cls = '') => `<div class="adm-tile ${cls}"><span class="adm-tile-l">${label}</span><strong>${value}</strong>${sub ? `<span class="adm-tile-s">${sub}</span>` : ''}</div>`;
  const max = Math.max(1, ...s.signups.map(d => d.n));
  const W = 560, H = 160, gap = 6, bw = (W - gap * 13) / 14;
  const bars = s.signups.map((d, i) => {
    const h = Math.max(2, Math.round((d.n / max) * (H - 24)));
    const x = i * (bw + gap), y = H - h, dt = new Date(d.day);
    const label = `${dt.getMonth() + 1}월 ${dt.getDate()}일 · 가입 ${d.n}명`;
    return `<g class="bar" tabindex="0" aria-label="${label}" data-tip="${label}">
      <rect x="${x - gap / 2}" y="0" width="${bw + gap}" height="${H}" fill="transparent"/>
      <path d="M${x},${H} V${y + 4} q0,-4 4,-4 h${bw - 8} q4,0 4,4 V${H} z" fill="var(--primary)"/>
      ${i === 13 || d.n === max ? `<text x="${x + bw / 2}" y="${y - 6}" text-anchor="middle" class="bar-v">${d.n}</text>` : ''}
    </g>`;
  }).join('');
  const days = s.signups.map((d, i) => (i % 2 === 1 || i === 13) ? `<span style="left:${((i * (bw + gap) + bw / 2) / W) * 100}%">${i === 13 ? '오늘' : `${new Date(d.day).getMonth() + 1}/${new Date(d.day).getDate()}`}</span>` : '').join('');
  const split = (title, obj, labels) => {
    const total = Object.values(obj).reduce((a, b) => a + b, 0) || 1;
    return `<div class="adm-card"><h2>${title}</h2>${Object.entries(labels).map(([k, l]) => {
      const n = obj[k] || 0, pct = Math.round((n / total) * 100);
      return `<div class="adm-split"><span>${l}</span><div class="adm-meter" role="img" aria-label="${l} ${pct}%"><i style="width:${pct}%"></i></div><b>${fmtN(n)}명 · ${pct}%</b></div>`;
    }).join('')}</div>`;
  };
  main.innerHTML = head('대시보드', '오늘 서비스 상황을 한눈에 봐요.', refreshBtn) + `
    ${s.openReports ? `<button class="adm-alert" type="button" data-goto="reports">${svg(I.flag)}<span>처리를 기다리는 신고가 <b>${s.openReports}건</b> 있어요</span><span class="adm-alert-go">확인하기</span></button>` : ''}
    <section class="adm-tiles" aria-label="주요 숫자">
      ${tile('전체 회원', fmtN(s.users), `이용 제한 ${fmtN(s.banned)}명`)}
      ${tile('오늘 가입', fmtN(s.today), `최근 7일 ${fmtN(s.week)}명`)}
      ${tile('24시간 활동', fmtN(s.active), `지금 접속 ${fmtN(s.online)}명`)}
      ${tile('오늘 매칭', fmtN(s.matchesToday), `누적 ${fmtN(s.matches)}쌍`)}
      ${tile('오늘 보낸 소개', fmtN(s.introsToday), `답 기다림 ${fmtN(s.introsWaiting)}건 · 누적 ${fmtN(s.intros)}건`)}
      ${tile('오늘 메시지', fmtN(s.messagesToday), `소개로 이어진 매칭 ${fmtN(s.introsMatched)}쌍`)}
      ${tile('처리 대기 신고', fmtN(s.openReports), s.openReports ? '빠르게 확인해 주세요' : '모두 처리했어요', s.openReports ? 'warn' : '')}
    </section>
    <div class="adm-grid">
      <div class="adm-card adm-chart">
        <h2>최근 14일 가입자</h2>
        <div class="adm-chart-box">
          <svg viewBox="0 -14 ${W} ${H + 14}" preserveAspectRatio="none" role="img" aria-label="최근 14일 일별 가입자 막대그래프">${bars}</svg>
          <div class="adm-chart-x" aria-hidden="true">${days}</div>
          <div class="adm-tip" hidden></div>
        </div>
        <details class="adm-table-view"><summary>표로 보기</summary>
          <table><thead><tr><th scope="col">날짜</th><th scope="col">가입</th></tr></thead><tbody>
          ${s.signups.map(d => `<tr><td>${fmtDate(d.day, false)}</td><td>${d.n}명</td></tr>`).join('')}</tbody></table></details>
      </div>
      <div class="adm-col">
        ${split('성별', s.gender, { F: '여성', M: '남성' })}
        ${split('신분', s.status, STATUS_LABEL)}
        <div class="adm-card"><h2>학교·회사 인증</h2><div class="adm-split"><span>인증 회원</span><div class="adm-meter"><i style="width:${Math.round((s.verified / Math.max(1, s.users)) * 100)}%"></i></div><b>${fmtN(s.verified)}명 · ${Math.round((s.verified / Math.max(1, s.users)) * 100)}%</b></div></div>
      </div>
    </div>`;
  bindCommon(main, renderDash);
  main.querySelectorAll('[data-goto]').forEach(b => { b.onclick = () => go(b.dataset.goto); });
  const box = main.querySelector('.adm-chart-box'), tip = box.querySelector('.adm-tip');
  box.querySelectorAll('.bar').forEach(g => {
    const show = () => {
      const r = g.getBoundingClientRect(), br = box.getBoundingClientRect();
      tip.textContent = g.dataset.tip; tip.hidden = false;
      tip.style.left = Math.min(Math.max(r.left - br.left + r.width / 2, 60), br.width - 60) + 'px';
      g.classList.add('on');
    };
    const hide = () => { tip.hidden = true; g.classList.remove('on'); };
    g.addEventListener('mouseenter', show); g.addEventListener('focus', show);
    g.addEventListener('mouseleave', hide); g.addEventListener('blur', hide);
  });
}

/* ---------------- 신고 ---------------- */
async function renderReports() {
  const main = document.getElementById('main');
  const tabs = [['open', '처리 대기'], ['banned', '이용 제한'], ['dismissed', '문제 없음'], ['all', '전체']];
  const top = head('신고', '신고 내용과 신고 당시 대화를 보고 처리해요. 이용 제한을 하면 같은 본인인증으로 다시 가입할 수 없어요.', refreshBtn)
    + `<div class="adm-seg" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" data-st="${k}" aria-selected="${ui.reportStatus === k}">${l}</button>`).join('')}</div>`;
  main.innerHTML = top + loading();
  const bind = () => {
    bindCommon(main, renderReports);
    main.querySelectorAll('[data-st]').forEach(b => { b.onclick = () => { ui.reportStatus = b.dataset.st; renderReports(); }; });
  };
  bind();
  let list;
  try { list = await call('GET', '/reports?status=' + ui.reportStatus); } catch (e) { main.innerHTML = top + failBox(e, 'reports'); return bind(); }
  if (ui.reportStatus === 'open') setCount(list.length);
  main.innerHTML = top + (list.length ? `<div class="adm-list">${list.map(r => `
    <article class="adm-card adm-report">
      <div class="adm-report-top">
        <span class="adm-badge ${r.status}">${REPORT_STATUS[r.status] || r.status}</span>
        <span class="adm-muted">#${r.id} · ${ago(r.at)}</span>
      </div>
      <h2>${esc(r.reason)}</h2>
      <p class="adm-who"><button class="linkish" type="button" data-user="${esc(r.target)}">${esc(r.targetName)}</button> 님을
        <button class="linkish" type="button" data-user="${esc(r.reporter)}">${esc(r.reporterName)}</button> 님이 신고했어요
        ${r.targetReports > 1 ? `<span class="adm-badge warn">누적 신고 ${r.targetReports}건</span>` : ''}</p>
      ${r.detail ? `<blockquote class="adm-quote">${esc(r.detail)}</blockquote>` : ''}
      ${r.snapshot && r.snapshot.messages && r.snapshot.messages.length ? `<details class="adm-chat"><summary>신고 당시 대화 ${r.snapshot.messages.length}개 보기</summary>
        <div class="adm-chat-body">${r.snapshot.messages.map(m => `<div class="adm-msg ${m.from}"><span class="adm-msg-who">${m.from === 'target' ? esc(r.targetName) : esc(r.reporterName)}</span><p>${esc(m.text)}</p><time>${fmtDate(m.at)}</time></div>`).join('')}</div></details>` : r.snapshot && r.snapshot.hidden ? '<p class="adm-muted adm-small">대화 내용은 신고를 처리하는 권한이 있는 운영자만 볼 수 있어요.</p>' : '<p class="adm-muted adm-small">신고 당시 주고받은 대화가 없어요.</p>'}
      ${r.status === 'open' && can('act') ? `<div class="adm-actions">
        <button class="btn btn-ghost" type="button" data-dismiss="${r.id}">${svg(I.check, 18)}문제 없음</button>
        <button class="btn btn-warn" type="button" data-ban="${r.id}" data-name="${esc(r.targetName)}">이용 제한</button></div>`
      : r.status === 'open' ? '<p class="adm-muted adm-small">처리 권한이 있는 운영자가 확인할 거예요.</p>' : `<p class="adm-muted adm-small">${fmtDate(r.handledAt)}에 처리했어요.</p>`}
    </article>`).join('')}</div>` : `<div class="adm-empty">${svg(I.check, 28)}<p>${ui.reportStatus === 'open' ? '처리할 신고가 없어요.' : '해당하는 신고가 없어요.'}</p></div>`);
  bind();
  main.querySelectorAll('[data-user]').forEach(b => { b.onclick = () => openUser(b.dataset.user); });
  main.querySelectorAll('[data-dismiss]').forEach(b => {
    b.onclick = async () => {
      if (!(await confirmBox({ title: '문제 없음으로 처리할까요?', body: '신고는 처리 완료로 옮겨지고, 신고한 사람의 차단은 그대로 유지돼요.', okText: '문제 없음' }))) return;
      try { await call('POST', '/reports/' + b.dataset.dismiss, { action: 'dismiss' }); toast('문제 없음으로 처리했어요.'); renderReports(); } catch (e) { toast(e.message); }
    };
  });
  main.querySelectorAll('[data-ban]').forEach(b => {
    b.onclick = async () => {
      const reason = await confirmBox({ title: `${b.dataset.name} 님을 이용 제한할까요?`, body: '바로 로그아웃되고 매칭 상대의 목록에서 사라져요. 같은 본인인증으로는 다시 가입할 수 없어요. 이 사람에 대한 다른 대기 신고도 함께 처리돼요.', okText: '이용 제한', danger: true, input: '제한 사유 (비워 두면 신고 사유로 기록)' });
      if (reason === null) return;
      try { await call('POST', '/reports/' + b.dataset.ban, { action: 'ban', reason }); toast('이용 제한했어요.'); renderReports(); } catch (e) { toast(e.message); }
    };
  });
}

/* ---------------- 소개 (매니저가 골라 소개해요) ---------------- */
const INTRO_STATUS = { waiting: '답 기다림', matched: '매칭', declined: '이어지지 않음', expired: '기한 지남' };
const INTRO_BADGE = { waiting: 'open', matched: 'ok', declined: '', expired: '' };
const ansText = (a, r) => a === 'yes' ? '<b class="adm-yes">만나 볼게요</b>' : a === 'no' ? `넘김${r ? ` <span class="adm-muted">(${esc(r)})</span>` : ''}` : '<span class="adm-muted">아직</span>';
const prefsText = p => p ? `${p.ageMin}~${p.ageMax}세 · ${p.maxDist >= 500 ? '거리 상관없음' : p.maxDist + 'km 이내'}` : '-';
const detText = d => { d = d || {}; return [(d.personality || []).join('·'), d.mbti, d.drink, d.smoke].filter(Boolean).map(esc).join(' · '); };
function waitText(t) { const d = Math.floor((Date.now() - t) / 864e5); return d <= 0 ? '오늘부터 기다려요' : `${d}일째 기다려요`; }
async function renderMatch() {
  const main = document.getElementById('main');
  ui.matchView = ui.matchView || 'queue';
  const top = head('소개', '소개를 기다리는 회원을 고르면 어울리는 후보와 이유를 보여 줘요. 고르는 건 매니저가 해요.', refreshBtn)
    + `<div class="adm-seg" role="tablist">${[['queue', '소개 대기'], ['sent', '보낸 소개']].map(([k, l]) => `<button type="button" role="tab" data-mv="${k}" aria-selected="${ui.matchView === k}">${l}</button>`).join('')}</div>`;
  main.innerHTML = top + loading();
  const bind = () => { bindCommon(main, renderMatch); main.querySelectorAll('[data-mv]').forEach(b => { b.onclick = () => { ui.matchView = b.dataset.mv; renderMatch(); }; }); };
  bind();
  if (ui.matchView === 'sent') {
    let list;
    try { list = await call('GET', '/intros'); } catch (e) { main.innerHTML = top + failBox(e, 'match'); return bind(); }
    main.innerHTML = top + (list.length ? `<div class="adm-list">${list.map(i => `<article class="adm-card adm-intro-row">
        <div class="adm-report-top"><span class="adm-badge ${INTRO_BADGE[i.status]}">${INTRO_STATUS[i.status]}</span><span class="adm-muted">${fmtDate(i.at)}${i.admin ? ' · ' + esc(i.admin) : ''}</span></div>
        <div class="adm-pair"><div><button class="linkish" type="button" data-user="${esc(i.a)}">${esc(i.aName)}</button><span>${ansText(i.ansA, i.reasonA)}</span></div>
          <span class="adm-pair-x" aria-hidden="true">↔</span>
          <div><button class="linkish" type="button" data-user="${esc(i.b)}">${esc(i.bName)}</button><span>${ansText(i.ansB, i.reasonB)}</span></div></div>
        <blockquote class="adm-quote">${esc(i.note)}</blockquote>
        ${i.status === 'waiting' ? `<p class="adm-muted adm-small">${fmtDate(i.expiresAt)}까지 답할 수 있어요.</p>` : ''}
      </article>`).join('')}</div>` : `<div class="adm-empty"><p>아직 보낸 소개가 없어요.</p></div>`);
    bind();
    main.querySelectorAll('[data-user]').forEach(b => { b.onclick = () => openUser(b.dataset.user); });
    return;
  }
  let q;
  try { q = await call('GET', '/match/queue'); } catch (e) { main.innerHTML = top + failBox(e, 'match'); return bind(); }
  setMatchCount(q.queue.length);
  if (ui.pick && !q.queue.some(u => u.id === ui.pick)) ui.pick = null;
  main.innerHTML = top + `
    <section class="adm-tiles adm-tiles-3" aria-label="소개 현황">
      <div class="adm-tile"><span class="adm-tile-l">소개 기다리는 회원</span><strong>${fmtN(q.queue.length)}</strong><span class="adm-tile-s">여성 ${fmtN(q.gender.F || 0)} · 남성 ${fmtN(q.gender.M || 0)}</span></div>
      <div class="adm-tile"><span class="adm-tile-l">답을 기다리는 소개</span><strong>${fmtN(q.open)}</strong><span class="adm-tile-s">3일 안에 답이 없으면 끝나요</span></div>
      <div class="adm-tile"><span class="adm-tile-l">쉬는 중</span><strong>${fmtN(q.paused)}</strong><span class="adm-tile-s">'소개 잠시 쉬기'를 켠 회원</span></div>
    </section>
    <div class="adm-match">
      <div class="adm-match-q">
        <h2 class="adm-h2">오래 기다린 순서</h2>
        ${q.queue.length ? `<ul class="adm-users adm-queue">${q.queue.map(u => `<li><button type="button" data-pick="${esc(u.id)}" aria-pressed="${ui.pick === u.id}">
          ${avatar(u)}
          <span class="adm-u-main"><b>${esc(u.name)}</b> <span class="adm-muted">${u.age}세 · ${GENDER_LABEL[u.gender] || ''}</span>
            <span class="adm-u-sub">${esc(u.region)} · ${esc(u.job)}</span></span>
          <span class="adm-u-time adm-muted">${waitText(u.waitingSince)}<br>${u.introN ? `받은 소개 ${u.introN}번` : '첫 소개'}</span>
        </button></li>`).join('')}</ul>` : '<div class="adm-empty"><p>소개를 기다리는 회원이 없어요.</p></div>'}
      </div>
      <div class="adm-match-c" id="cand">${ui.pick ? loading() : '<div class="adm-empty adm-pick-hint"><p>왼쪽에서 회원을 고르면<br>어울리는 후보를 보여 드려요.</p></div>'}</div>
    </div>`;
  bind();
  main.querySelectorAll('[data-pick]').forEach(b => { b.onclick = () => {
    ui.pick = b.dataset.pick;
    main.querySelectorAll('[data-pick]').forEach(x => x.setAttribute('aria-pressed', x === b));
    loadCandidates();
    if (matchMedia('(max-width: 900px)').matches) document.getElementById('cand').scrollIntoView({ behavior: 'smooth' });
  }; });
  if (ui.pick) loadCandidates();
}
function setMatchCount(n) {
  const el = $root.querySelector('[data-count="match"]');
  if (el) { el.hidden = !n; el.textContent = n > 99 ? '99+' : n; }
}
async function loadCandidates() {
  const box = document.getElementById('cand');
  if (!box) return;
  box.innerHTML = loading();
  let r;
  try { r = await call('GET', '/match/candidates/' + encodeURIComponent(ui.pick)); } catch (e) { box.innerHTML = failBox(e, 'cand'); box.querySelector('[data-retry]').onclick = loadCandidates; return; }
  const me = r.person;
  box.innerHTML = `<div class="adm-card adm-who-card">
      <div class="adm-profile">${avatar(me, 56)}<div><h2>${esc(me.name)} <span class="adm-muted">${me.age}세 · ${GENDER_LABEL[me.gender] || ''}</span></h2>
        <p class="adm-muted">${esc(me.region)} · ${esc(me.job)}</p></div>
        <button class="linkish adm-who-more" type="button" data-user="${esc(me.id)}">자세히</button></div>
      <dl><div class="adm-kv"><dt>원하는 상대</dt><dd>${GENDER_LABEL[me.interestedIn] || '-'} · ${prefsText(me.prefs)}</dd></div>
        <div class="adm-kv"><dt>관심사</dt><dd>${esc((me.interests || []).join(', '))}</dd></div>
        ${detText(me.details) ? `<div class="adm-kv"><dt>성격·생활</dt><dd>${detText(me.details)}</dd></div>` : ''}
        <div class="adm-kv"><dt>자기소개</dt><dd>${esc(me.bio)}</dd></div></dl></div>
    <h2 class="adm-h2">후보 ${r.candidates.length}명 <span class="adm-muted adm-small">서로 원하는 성별·나이가 맞고, 차단·이전 소개가 없는 분</span></h2>
    ${r.candidates.length ? `<div class="adm-cands">${r.candidates.map(c => `<article class="adm-card adm-cand ${c.busy ? 'is-busy' : ''}">
      <div class="adm-cand-top">${avatar(c, 44)}<div class="adm-cand-name"><button class="linkish" type="button" data-user="${esc(c.id)}"><b>${esc(c.name)}</b></button> <span class="adm-muted">${c.age}세</span>
        <div class="adm-muted adm-small">${esc(c.region)} · ${esc(c.job)}</div></div>
        <span class="adm-score" title="참고용 점수">${c.score}</span></div>
      <div class="adm-reasons">${c.good.map(g => `<span class="adm-chip ok">${esc(g)}</span>`).join('')}${c.warn.map(w => `<span class="adm-chip warn">${esc(w)}</span>`).join('')}</div>
      ${c.busy ? `<p class="adm-muted adm-small">${c.paused ? '소개를 쉬는 중이에요.' : '다른 소개에 답을 기다리는 중이에요.'}</p>`
        : can('act') ? `<button class="btn btn-primary btn-block" type="button" data-intro="${esc(c.id)}">소개하기</button>` : ''}
    </article>`).join('')}</div>` : '<div class="adm-empty"><p>지금은 조건에 맞는 후보가 없어요.<br>회원이 늘어나면 다시 확인해 주세요.</p></div>'}`;
  box.querySelectorAll('[data-user]').forEach(b => { b.onclick = () => openUser(b.dataset.user); });
  box.querySelectorAll('[data-intro]').forEach(b => { b.onclick = () => openIntroForm(me, r.candidates.find(c => c.id === b.dataset.intro)); });
}
function openIntroForm(a, b) {
  const sh = sheet(`${esc(a.name)} ↔ ${esc(b.name)} 소개하기`, `
    <p class="adm-muted" style="margin-top:-4px">두 사람 모두에게 상대 프로필과 아래 한마디가 함께 가요. 3일 안에 둘 다 '만나 볼게요'를 누르면 대화가 열려요.</p>
    <form id="in-f">
      <label class="adm-label" for="in-note">매니저 한마디 <span class="adm-muted" id="in-n"></span></label>
      <textarea class="input" id="in-note" rows="4" maxlength="200" required>${esc(b.note)}</textarea>
      <p class="adm-muted adm-small">왜 두 분을 소개하는지 짧게 써 주세요. 몸무게처럼 상대가 공개하지 않은 정보는 쓰지 마세요.</p>
      <div class="adm-modal-actions"><button class="btn btn-ghost" type="button" id="in-cancel">취소</button><button class="btn btn-primary" type="submit">소개 보내기</button></div>
    </form>`);
  const ta = sh.el.querySelector('#in-note'), n = sh.el.querySelector('#in-n');
  const cnt = () => { n.textContent = `${ta.value.length}/200`; };
  ta.oninput = cnt; cnt(); ta.focus();
  sh.el.querySelector('#in-cancel').onclick = sh.close;
  sh.el.querySelector('#in-f').onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
    try {
      await call('POST', '/intros', { a: a.id, b: b.id, note: ta.value.trim() });
      sh.close(); toast(`${a.name} 님과 ${b.name} 님에게 소개를 보냈어요.`);
      ui.pick = null; renderMatch();
    } catch (err) { toast(err.message); btn.disabled = false; }
  };
}

/* ---------------- 회원 ---------------- */
async function renderUsers() {
  const main = document.getElementById('main');
  const filters = [['all', '전체'], ['active', '이용 중'], ['verified', '인증'], ['reported', '신고 받음'], ['banned', '이용 제한']];
  main.innerHTML = head('회원', '닉네임·직업·지역으로 찾을 수 있어요. 이름·전화번호는 저장하지 않아요.', refreshBtn) + `
    <form class="adm-search" id="us-f" role="search">
      <span class="adm-search-ic">${svg(I.search)}</span>
      <input class="input" id="us-q" type="search" placeholder="닉네임, 직업, 지역" value="${esc(ui.userQuery)}" aria-label="회원 검색">
    </form>
    <div class="adm-seg" role="tablist">${filters.map(([k, l]) => `<button type="button" role="tab" data-uf="${k}" aria-selected="${ui.userFilter === k}">${l}</button>`).join('')}</div>
    <div id="us-list">${loading()}</div>`;
  bindCommon(main, renderUsers);
  main.querySelectorAll('[data-uf]').forEach(b => { b.onclick = () => { ui.userFilter = b.dataset.uf; renderUsers(); }; });
  const q = document.getElementById('us-q');
  let t;
  q.oninput = () => { clearTimeout(t); t = setTimeout(() => { ui.userQuery = q.value.trim(); loadUsers(); }, 250); };
  document.getElementById('us-f').onsubmit = e => { e.preventDefault(); ui.userQuery = q.value.trim(); loadUsers(); };
  loadUsers();
}
async function loadUsers() {
  const box = document.getElementById('us-list');
  if (!box) return;
  let list;
  try { list = await call('GET', `/users?filter=${ui.userFilter}&q=${encodeURIComponent(ui.userQuery)}`); }
  catch (e) { box.innerHTML = failBox(e, 'users'); box.querySelector('[data-retry]').onclick = loadUsers; return; }
  box.innerHTML = list.length ? `<p class="adm-muted adm-small">${fmtN(list.length)}명${list.length >= 200 ? ' (최근 200명까지 보여요)' : ''}</p>
    <ul class="adm-users">${list.map(u => `<li><button type="button" data-user="${esc(u.id)}">
      ${avatar(u)}
      <span class="adm-u-main"><b>${esc(u.name)}</b> <span class="adm-muted">${u.age}세 · ${GENDER_LABEL[u.gender] || ''}</span>
        <span class="adm-u-sub">${esc(STATUS_LABEL[u.status] || '')} · ${esc(u.job)} · ${esc(u.region)}</span></span>
      <span class="adm-u-tags">
        ${u.banned ? '<span class="adm-badge banned">이용 제한</span>' : ''}
        ${u.reports ? `<span class="adm-badge warn">신고 ${u.reports}</span>` : ''}
        ${u.verified ? '<span class="adm-badge ok">인증</span>' : ''}
      </span>
      <span class="adm-u-time adm-muted">${ago(u.lastSeen)}</span>
    </button></li>`).join('')}</ul>` : `<div class="adm-empty"><p>조건에 맞는 회원이 없어요.</p></div>`;
  box.querySelectorAll('[data-user]').forEach(b => { b.onclick = () => openUser(b.dataset.user); });
}

async function openUser(id) {
  ui.openUser = id;
  let d = document.querySelector('.adm-drawer-back');
  if (!d) { d = document.createElement('div'); d.className = 'adm-drawer-back'; document.body.append(d); }
  d.innerHTML = `<aside class="adm-drawer" role="dialog" aria-modal="true" aria-label="회원 정보" tabindex="-1">${loading()}</aside>`;
  const close = () => { d.remove(); document.removeEventListener('keydown', key); ui.openUser = null; };
  const key = e => { if (e.key === 'Escape' && !document.querySelector('.adm-modal-back')) close(); };
  document.addEventListener('keydown', key);
  d.onclick = e => { if (e.target === d) close(); };
  const panel = d.querySelector('.adm-drawer');
  panel.focus();
  let u;
  try { u = await call('GET', '/users/' + encodeURIComponent(id)); }
  catch (e) { panel.innerHTML = `<button class="icon-btn adm-x" type="button" aria-label="닫기">${svg(I.x)}</button>` + failBox(e, 'user'); panel.querySelector('.adm-x').onclick = close; return; }
  const row = (k, v) => `<div class="adm-kv"><dt>${k}</dt><dd>${v}</dd></div>`;
  const CONSENT = { age: '만 19세 이상', terms: '이용약관', privacy: '개인정보 수집·이용', sensitive: '민감정보 처리', marketing: '마케팅 목적 이용', ads: '광고성 정보 수신', nightAds: '야간 광고성 정보' };
  panel.innerHTML = `
    <button class="icon-btn adm-x" type="button" aria-label="닫기">${svg(I.x)}</button>
    <div class="adm-profile">
      ${avatar(u, 72)}
      <div><h2>${esc(u.name)} <span class="adm-muted">${u.age}세 · ${GENDER_LABEL[u.gender] || ''}</span></h2>
        <p class="adm-muted">${esc(STATUS_LABEL[u.status] || '')} · ${esc(u.field)} · ${esc(u.job)}</p>
        <div class="adm-u-tags">${u.banned ? '<span class="adm-badge banned">이용 제한</span>' : '<span class="adm-badge ok">이용 중</span>'}${u.verified ? `<span class="adm-badge ok">${u.verified === 'student' ? '학생' : '직장인'} 인증</span>` : ''}</div></div>
    </div>
    <div class="adm-photos" id="ph">${u.photoFiles && u.photoFiles.length ? u.photoFiles.map(() => `<div class="adm-ph">${can('photos') ? '' : '권한 없음'}</div>`).join('') : '<p class="adm-muted adm-small">올린 사진이 없어요.</p>'}</div>
    <section class="adm-sec"><h3>활동</h3><div class="adm-mini">
      <div><b>${fmtN(u.counts.intros)}</b><span>받은 소개</span></div><div><b>${fmtN(u.counts.introsYes)}</b><span>만나 볼게요</span></div>
      <div><b>${fmtN(u.counts.matches)}</b><span>매칭</span></div><div><b>${fmtN(u.counts.messages)}</b><span>보낸 메시지</span></div>
      <div><b>${fmtN(u.counts.blockedBy)}</b><span>차단당함</span></div></div></section>
    <section class="adm-sec"><h3>프로필</h3><dl>
      ${row('회원 번호', `<code>${esc(u.id)}</code>`)}${row('지역', esc(u.region))}${row('키', u.height ? u.height + 'cm' : '-')}
      ${row('만나고 싶은 상대', `${GENDER_LABEL[u.interestedIn] || '-'} · ${prefsText(u.prefs)}${u.introPause ? ' <span class="adm-badge">소개 쉬는 중</span>' : ''}`)}
      ${(() => { const d = u.details || {}; return row('성격', esc((d.personality || []).join(', ')) || '-') + row('MBTI · 체형', esc([d.mbti, d.body].filter(Boolean).join(' · ')) || '-')
        + row('몸무게', d.weight ? `${d.weight}kg${d.weightPublic ? '' : ' <span class="adm-muted">(비공개)</span>'}` : '-') + row('음주 · 흡연', esc([d.drink, d.smoke].filter(Boolean).join(' · ')) || '-'); })()}${row('관심사', esc((u.interests || []).join(', ')))}
      ${row('자기소개', esc(u.bio) || '-')}${row('요즘 빠져 있는 것', esc(u.prompt) || '-')}
      ${row('인증 메일 도메인', u.orgDomain ? `${esc(u.orgDomain)} <span class="adm-muted">(회원에게 공개 안 됨)</span>` : '-')}
      ${row('같은 소속 만남', u.sameOrgOk === 1 ? '괜찮아요' : u.sameOrgOk === 0 ? '피하고 싶어요' : '-')}
      ${row('가입', fmtDate(u.joinedAt))}${row('마지막 접속', `${fmtDate(u.lastSeen)} <span class="adm-muted">(${ago(u.lastSeen)})</span>`)}</dl></section>
    <section class="adm-sec"><h3>받은 신고 ${u.reportsGot.length}건</h3>
      ${u.reportsGot.length ? `<ul class="adm-mini-list">${u.reportsGot.map(r => `<li><span class="adm-badge ${r.status}">${REPORT_STATUS[r.status]}</span><span>${esc(r.reason)}${r.detail ? ` — ${esc(r.detail)}` : ''}</span><span class="adm-muted">${esc(r.reporterName)} · ${fmtDate(r.at, false)}</span></li>`).join('')}</ul>` : '<p class="adm-muted adm-small">받은 신고가 없어요.</p>'}</section>
    <section class="adm-sec"><h3>한 신고 ${u.reportsMade.length}건</h3>
      ${u.reportsMade.length ? `<ul class="adm-mini-list">${u.reportsMade.map(r => `<li><span class="adm-badge ${r.status}">${REPORT_STATUS[r.status]}</span><span>${esc(r.reason)}</span><span class="adm-muted">대상 ${esc(r.targetName)} · ${fmtDate(r.at, false)}</span></li>`).join('')}</ul>` : '<p class="adm-muted adm-small">한 신고가 없어요.</p>'}</section>
    <details class="adm-sec adm-fold"><summary>동의 기록 (최근 ${u.consents.length}건)</summary>
      <ul class="adm-mini-list">${u.consents.map(c => `<li><span class="adm-badge ${c.agreed ? 'ok' : ''}">${c.agreed ? '동의' : '철회'}</span><span>${esc(CONSENT[c.item] || c.item)}</span><span class="adm-muted">${fmtDate(c.at)} · v${esc(c.version)}</span></li>`).join('')}</ul></details>
    <details class="adm-sec adm-fold"><summary>접속 기록 (최근 ${u.access.length}건)</summary>
      <ul class="adm-mini-list">${u.access.map(a => `<li><span>${a.kind === 'login' ? '로그인' : a.kind === 'signup' ? '가입' : '접속'}</span><code>${esc(a.ip)}</code><span class="adm-muted">${fmtDate(a.at)}</span></li>`).join('')}</ul></details>
    ${can('act') ? `<div class="adm-drawer-foot">${u.banned
      ? '<button class="btn btn-ghost btn-block" type="button" id="unban">이용 제한 해제</button>'
      : '<button class="btn btn-warn btn-block" type="button" id="ban">이용 제한</button>'}</div>` : ''}`;
  panel.querySelector('.adm-x').onclick = close;
  if (u.photoFiles && u.photoFiles.length && ui.mode === 'server' && can('photos')) {
    const slots = panel.querySelectorAll('.adm-ph');
    u.photoFiles.forEach(async (f, i) => {
      try { const r = await call('GET', '/photos/' + encodeURIComponent(f)); slots[i].innerHTML = `<img src="${r.data}" alt="${esc(u.name)} 님 사진 ${i + 1}">`; } catch { slots[i].textContent = '불러오지 못함'; }
    });
  }
  const after = msg => { toast(msg); openUser(id); if (ui.tab === 'users') loadUsers(); else if (ui.tab === 'reports') renderReports(); };
  const ban = panel.querySelector('#ban'), unban = panel.querySelector('#unban');
  if (ban) ban.onclick = async () => {
    const reason = await confirmBox({ title: `${u.name} 님을 이용 제한할까요?`, body: '바로 로그아웃되고 매칭 상대의 목록에서 사라져요. 같은 본인인증으로는 다시 가입할 수 없어요.', okText: '이용 제한', danger: true, input: '제한 사유' });
    if (reason === null) return;
    try { await call('POST', `/users/${encodeURIComponent(id)}/ban`, { reason }); after('이용 제한했어요.'); } catch (e) { toast(e.message); }
  };
  if (unban) unban.onclick = async () => {
    if (!(await confirmBox({ title: '이용 제한을 해제할까요?', body: '다시 로그인하고 서비스를 이용할 수 있게 돼요.', okText: '해제' }))) return;
    try { await call('POST', `/users/${encodeURIComponent(id)}/unban`); after('이용 제한을 해제했어요.'); } catch (e) { toast(e.message); }
  };
}

/* ---------------- 운영자 계정 (최고 관리자) ---------------- */
async function renderAccounts() {
  const main = document.getElementById('main');
  const top = head('운영자 계정', '함께 운영할 사람이 생기면 계정을 따로 만들어 주세요. 한 계정을 여럿이 나눠 쓰면 누가 무엇을 했는지 남지 않아요.',
    `<button class="btn btn-primary adm-head-btn" type="button" id="acc-add">${svg(I.plus, 18)}계정 추가</button>`);
  main.innerHTML = top + loading();
  let list;
  try { list = await call('GET', '/accounts'); } catch (e) { main.innerHTML = top + failBox(e, 'accounts'); bindCommon(main, renderAccounts); return; }
  main.innerHTML = top + `<div class="adm-card adm-roles">${Object.entries(ROLES).map(([k, [l, d]]) => `<div><span class="adm-badge role-${k}">${l}</span><span class="adm-muted">${d}</span></div>`).join('')}</div>
    <ul class="adm-users adm-accounts">${list.map(a => `<li><div class="adm-acc">
      <span class="adm-acc-ic">${svg(I.user)}</span>
      <span class="adm-u-main"><b>${esc(a.username)}</b>${a.id === ui.me.id ? ' <span class="adm-muted">(나)</span>' : ''}
        <span class="adm-u-sub">마지막 로그인 ${a.lastLogin ? ago(a.lastLogin) : '없음'} · 만든 날 ${fmtDate(a.createdAt, false)}</span></span>
      <span class="adm-u-tags"><span class="adm-badge role-${a.role}">${esc(a.roleLabel)}</span>
        ${a.totp ? '<span class="adm-badge ok">2단계 인증</span>' : '<span class="adm-badge warn">2단계 인증 꺼짐</span>'}
        ${a.disabled ? '<span class="adm-badge banned">사용 중지</span>' : ''}</span>
      ${a.id === ui.me.id ? '<span></span>' : `<button class="btn btn-ghost adm-acc-btn" type="button" data-acc="${esc(a.id)}">관리</button>`}
    </div></li>`).join('')}</ul>`;
  main.querySelector('#acc-add').onclick = () => accountForm();
  main.querySelectorAll('[data-acc]').forEach(b => { b.onclick = () => accountForm(list.find(a => a.id === b.dataset.acc)); });
}
function roleOptions(sel) {
  return Object.entries(ROLES).map(([k, [l, d]]) => `<label class="adm-role-opt"><input type="radio" name="role" value="${k}" ${sel === k ? 'checked' : ''}><span><b>${l}</b><small>${d}</small></span></label>`).join('');
}
function sheet(title, inner) {
  const d = document.createElement('div');
  d.className = 'adm-modal-back';
  d.innerHTML = `<div class="adm-modal adm-modal-wide" role="dialog" aria-modal="true" aria-labelledby="sh-t"><button class="icon-btn adm-x" type="button" aria-label="닫기">${svg(I.x)}</button><h2 id="sh-t">${title}</h2>${inner}</div>`;
  document.body.append(d);
  const close = () => { d.remove(); document.removeEventListener('keydown', key); };
  const key = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  d.onclick = e => { if (e.target === d) close(); };
  d.querySelector('.adm-x').onclick = close;
  return { el: d, close };
}
function accountForm(a) {
  const isNew = !a;
  const { el, close } = sheet(isNew ? '운영자 계정 추가' : `${esc(a.username)} 계정 관리`, isNew ? `
    <form id="acc-f" novalidate>
      <label class="adm-label" for="af-u">아이디</label><input class="input" id="af-u" maxlength="20" autocomplete="off" placeholder="영문 소문자·숫자 3~20자">
      <label class="adm-label" for="af-p">처음 비밀번호</label><input class="input" id="af-p" type="password" autocomplete="new-password" placeholder="영문과 숫자를 섞어 10자 이상">
      <p class="adm-muted adm-small">처음 비밀번호를 직접 전해 주고, 로그인한 뒤 바꾸고 2단계 인증을 켜 달라고 알려 주세요.</p>
      <span class="adm-label" style="margin-top:14px">권한</span><div class="adm-role-list">${roleOptions('viewer')}</div>
      <p class="error" id="af-err" role="alert"></p>
      <button class="btn btn-primary btn-block" type="submit">만들기</button></form>` : `
    <form id="acc-f" novalidate>
      <span class="adm-label">권한</span><div class="adm-role-list">${roleOptions(a.role)}</div>
      <p class="error" id="af-err" role="alert"></p>
      <button class="btn btn-primary btn-block" type="submit">권한 저장</button></form>
    <div class="adm-sec"><h3>비밀번호 초기화</h3><p class="adm-muted adm-small">새 비밀번호를 정하면 그 사람의 2단계 인증도 꺼지고 로그아웃돼요.</p>
      <div class="adm-inline"><input class="input" id="af-np" type="password" autocomplete="new-password" placeholder="새 비밀번호" aria-label="새 비밀번호"><button class="btn btn-ghost" type="button" id="af-reset">초기화</button></div></div>
    <div class="adm-sec adm-two">
      <button class="btn btn-ghost" type="button" id="af-dis">${a.disabled ? '다시 사용하기' : '사용 중지'}</button>
      <button class="btn btn-danger" type="button" id="af-del">계정 삭제</button></div>`);
  const f = el.querySelector('#acc-f'), err = el.querySelector('#af-err');
  const done = msg => { close(); toast(msg); renderAccounts(); };
  (el.querySelector('#af-u') || el.querySelector('input[name=role]:checked')).focus();
  f.onsubmit = async e => {
    e.preventDefault(); err.textContent = '';
    const role = (f.querySelector('input[name=role]:checked') || {}).value;
    try {
      if (isNew) { await call('POST', '/accounts', { username: f.querySelector('#af-u').value.trim().toLowerCase(), password: f.querySelector('#af-p').value, role }); done('계정을 만들었어요.'); }
      else { await call('PATCH', '/accounts/' + a.id, { role }); done('권한을 바꿨어요.'); }
    } catch (e2) { err.textContent = e2.message; }
  };
  if (isNew) return;
  el.querySelector('#af-reset').onclick = async () => {
    try { await call('PATCH', '/accounts/' + a.id, { password: el.querySelector('#af-np').value }); done('비밀번호를 초기화했어요.'); } catch (e2) { err.textContent = e2.message; }
  };
  el.querySelector('#af-dis').onclick = async () => {
    try { await call('PATCH', '/accounts/' + a.id, { disabled: !a.disabled }); done(a.disabled ? '다시 쓸 수 있게 했어요.' : '사용을 중지했어요. 바로 로그아웃돼요.'); } catch (e2) { err.textContent = e2.message; }
  };
  el.querySelector('#af-del').onclick = async () => {
    if (!(await confirmBox({ title: `${a.username} 계정을 삭제할까요?`, body: '운영 기록은 그대로 남아요. 삭제한 계정은 되돌릴 수 없어요.', okText: '삭제', danger: true }))) return;
    try { await call('DELETE', '/accounts/' + a.id); done('계정을 삭제했어요.'); } catch (e2) { err.textContent = e2.message; }
  };
}

/* ---------------- 내 계정: 비밀번호·2단계 인증 ---------------- */
function openMe() {
  const me = ui.me;
  const { el, close } = sheet('내 계정', `
    <p class="adm-muted"><b>${esc(me.username)}</b> · ${esc(me.roleLabel)}</p>
    <div class="adm-sec"><h3>2단계 인증 ${me.totp ? '<span class="adm-badge ok">켜짐</span>' : '<span class="adm-badge warn">꺼짐</span>'}</h3>
      <p class="adm-muted adm-small">비밀번호가 새어 나가도 내 휴대폰 없이는 로그인할 수 없게 해요. Google Authenticator, Microsoft Authenticator, 1Password 같은 인증 앱을 쓰면 돼요.</p>
      <div id="totp-box">${me.totp ? `<div class="adm-inline"><input class="input" id="td-pw" type="password" autocomplete="current-password" placeholder="비밀번호를 입력하면 끌 수 있어요" aria-label="비밀번호"><button class="btn btn-ghost" type="button" id="td-off">끄기</button></div>`
        : '<button class="btn btn-primary btn-block" type="button" id="tt-start">2단계 인증 켜기</button>'}</div></div>
    <form class="adm-sec" id="pw-f" novalidate><h3>비밀번호 바꾸기</h3>
      <label class="adm-label" for="pw-c">지금 비밀번호</label><input class="input" id="pw-c" type="password" autocomplete="current-password">
      <label class="adm-label" for="pw-n">새 비밀번호</label><input class="input" id="pw-n" type="password" autocomplete="new-password" placeholder="영문과 숫자를 섞어 10자 이상">
      <button class="btn btn-ghost btn-block" type="submit" style="margin-top:12px">비밀번호 바꾸기</button></form>
    <p class="error" id="me-err" role="alert"></p>`);
  const err = el.querySelector('#me-err');
  const refreshMe = async msg => { ui.me = await call('GET', '/me'); close(); toast(msg); renderShell(); };
  const start = el.querySelector('#tt-start');
  if (start) start.onclick = async () => {
    try {
      const r = await call('POST', '/me/totp/start');
      let qr = '';
      try { const q = qrcode(0, 'M'); q.addData(r.uri); q.make(); qr = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch { /* QR 없이 키만 */ }
      el.querySelector('#totp-box').innerHTML = `<ol class="adm-steps">
        <li>인증 앱에서 <b>QR 코드 스캔</b>을 눌러 아래 그림을 찍어요.${qr ? `<div class="adm-qr" role="img" aria-label="2단계 인증 등록용 QR 코드">${qr}</div>` : ''}
          <span class="adm-muted adm-small">스캔이 안 되면 '설정 키 입력'에 이 키를 넣어요: <code class="adm-key">${esc(r.secret.replace(/(.{4})/g, '$1 ').trim())}</code></span></li>
        <li>앱에 보이는 6자리 숫자를 입력해요.
          <div class="adm-inline"><input class="input adm-otp" id="tt-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" aria-label="6자리 인증번호"><button class="btn btn-primary" type="button" id="tt-ok">켜기</button></div></li></ol>`;
      el.querySelector('#tt-code').focus();
      el.querySelector('#tt-ok').onclick = async () => {
        try { await call('POST', '/me/totp/enable', { code: el.querySelector('#tt-code').value.trim() }); await refreshMe('2단계 인증을 켰어요. 다음 로그인부터 인증번호를 물어봐요.'); } catch (e) { err.textContent = e.message; }
      };
    } catch (e) { err.textContent = e.message; }
  };
  const off = el.querySelector('#td-off');
  if (off) off.onclick = async () => {
    try { await call('POST', '/me/totp/disable', { password: el.querySelector('#td-pw').value }); await refreshMe('2단계 인증을 껐어요.'); } catch (e) { err.textContent = e.message; }
  };
  el.querySelector('#pw-f').onsubmit = async e => {
    e.preventDefault(); err.textContent = '';
    try { await call('POST', '/me/password', { current: el.querySelector('#pw-c').value, next: el.querySelector('#pw-n').value }); close(); toast('비밀번호를 바꿨어요. 다른 곳에 로그인된 내 계정은 로그아웃돼요.'); } catch (e2) { err.textContent = e2.message; }
  };
}

/* ---------------- 운영 기록 ---------------- */
async function renderLogs() {
  const main = document.getElementById('main');
  const top = head('운영 기록', '누가 언제 회원 정보를 조회·처리했는지, 로그인과 계정 변경까지 모두 남아요. 법에 따라 2년 동안 보관해요.', refreshBtn);
  main.innerHTML = top + loading();
  bindCommon(main, renderLogs);
  let list;
  try { list = await call('GET', '/logs'); } catch (e) { main.innerHTML = top + failBox(e, 'logs'); return bindCommon(main, renderLogs); }
  main.innerHTML = top + (list.length ? `<div class="adm-card adm-table-wrap"><table class="adm-table">
    <thead><tr><th scope="col">시각</th><th scope="col">운영자</th><th scope="col">한 일</th><th scope="col">대상</th><th scope="col">접속 IP</th></tr></thead>
    <tbody>${list.map(l => `<tr class="${l.action === 'login.fail' ? 'adm-row-warn' : ''}"><td>${fmtDate(l.at)}</td><td>${esc(l.admin || '-')}</td><td>${esc(ACTION_LABEL[l.action] || l.action)}</td><td>${l.target ? `<code>${esc(l.target)}</code>` : '-'}</td><td><code>${esc(l.ip)}</code></td></tr>`).join('')}</tbody>
  </table></div>` : '<div class="adm-empty"><p>아직 기록이 없어요.</p></div>');
  bindCommon(main, renderLogs);
}

boot();
