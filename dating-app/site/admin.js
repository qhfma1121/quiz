/* 첫눈 운영자 페이지
 * - 서버 모드: ADMIN_TOKEN 으로 로그인해 /api/admin/* 를 불러요. 모든 조회·처리는 서버의 운영자 기록(admin_logs)에 남아요.
 * - 체험 모드: 서버가 없으면(파일로 열거나 정적 호스팅) 예시 데이터로 같은 화면을 보여 줘요.
 */
'use strict';

const $root = document.getElementById('adm');
const TOKEN_KEY = 'cheotnun:admin-token';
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
};
const STATUS_LABEL = { student: '대학생', worker: '직장인', other: '그 외' };
const GENDER_LABEL = { F: '여성', M: '남성', A: '모두' };
const REPORT_STATUS = { open: '처리 대기', banned: '이용 제한', dismissed: '문제 없음' };
const ACTION_LABEL = {
  stats: '대시보드 조회', 'users.list': '회원 목록 조회', 'users.view': '회원 상세 조회', 'users.ban': '회원 이용 제한',
  'users.unban': '이용 제한 해제', 'photos.view': '회원 사진 열람', 'reports.list': '신고 목록 조회',
  'reports.ban': '신고 처리 · 이용 제한', 'reports.dismiss': '신고 처리 · 문제 없음',
};

const ui = { mode: null, token: null, tab: 'dash', userFilter: 'all', userQuery: '', reportStatus: 'open', openUser: null };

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
    method, headers: { Authorization: 'Bearer ' + ui.token, ...(send ? { 'Content-Type': 'application/json' } : {}) },
    body: send ? JSON.stringify(body || {}) : undefined, credentials: 'same-origin',
  });
  if (res.status === 404 && path === '/stats') throw Object.assign(new Error('토큰이 맞지 않아요.'), { auth: true });
  if (res.status === 429) throw new Error('잘못된 시도가 많아요. 15분 뒤에 다시 해 주세요.');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '요청을 처리하지 못했어요.');
  return data;
}

/* ---------------- 체험 모드 예시 데이터 ---------------- */
const Demo = (() => {
  const DAY = 864e5, t0 = Date.now();
  const users = PROFILES.map((p, i) => ({
    id: p.id, name: p.name, age: p.age, gender: p.gender, region: p.region, status: p.status, field: p.field, job: p.job,
    verified: p.verified ? p.status === 'student' ? 'student' : 'worker' : null, banned: false, photos: 0, hue: p.hue,
    joinedAt: t0 - ((i * 7) % 14) * DAY - i * 3.1e6, lastSeen: t0 - (i % 5) * 3.6e6 * (i % 3 + 1), reports: 0,
    interestedIn: p.gender === 'F' ? 'M' : 'F', height: p.height, interests: p.interests, bio: p.bio, prompt: p.prompt ? p.prompt.a : '',
    orgDomain: p.orgDomain, sameOrgOk: p.sameOrgOk ? 1 : 0, marketing: i % 2 === 0, ads: i % 3 === 0, nightAds: false,
  }));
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
  const sync = () => users.forEach(u => { u.reports = reports.filter(r => r.target === u.id).length; });
  sync();
  const log = (action, target) => logs.unshift({ ip: '체험 모드', action, target: target ?? null, at: Date.now() });
  const strip = u => { const { interestedIn, height, interests, bio, prompt, orgDomain, sameOrgOk, marketing, ads, nightAds, ...row } = u; return row; };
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
        active: live.filter(u => t0 - u.lastSeen < DAY).length, online: 4, matches: 37, matchesToday: 5, messagesToday: 128, likes: 412,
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
        counts: { likesSent: (u.age * 3) % 40, likesGot: (u.age * 5) % 50, matches: u.age % 7, messages: (u.age * 11) % 90, blockedBy: u.reports },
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
    if (p === '/logs') return logs.slice(0, 200);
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
  let saved = null;
  try { saved = sessionStorage.getItem(TOKEN_KEY); } catch { /* 저장 불가 */ }
  if (saved) { ui.token = saved; try { await call('GET', '/stats'); return renderShell(); } catch { ui.token = null; } }
  renderLogin();
}
function renderLogin(err = '') {
  const demo = ui.mode === 'demo';
  $root.innerHTML = `<main class="adm-login">
    <div class="adm-login-card">
      <div class="adm-brand">${svg(I.shield, 22)}<span>첫눈 운영자</span></div>
      <h1>${demo ? '체험 모드로 둘러보기' : '운영자 로그인'}</h1>
      ${demo ? `<p class="adm-muted">서버에 연결되지 않아 <strong>예시 데이터</strong>로 화면을 보여 드려요. 처리 결과는 이 창을 닫으면 사라져요.</p>
        <button class="btn btn-primary btn-block" type="button" id="demo-go">둘러보기</button>`
      : `<p class="adm-muted">서버 설정(.env)의 <code>ADMIN_TOKEN</code>을 입력하세요. 이 탭을 닫으면 로그아웃돼요.</p>
        <form id="login-f" novalidate>
          <label class="adm-label" for="tk">운영자 토큰</label>
          <input class="input" id="tk" type="password" autocomplete="current-password" required minlength="24" aria-describedby="tk-err">
          <p class="error" id="tk-err" role="alert">${esc(err)}</p>
          <button class="btn btn-primary btn-block" type="submit">로그인</button>
        </form>`}
      <a class="adm-back" href="./">← 서비스로 돌아가기</a>
    </div></main>`;
  if (demo) { document.getElementById('demo-go').onclick = renderShell; return; }
  const f = document.getElementById('login-f'), tk = document.getElementById('tk');
  tk.focus();
  f.onsubmit = async e => {
    e.preventDefault();
    const btn = f.querySelector('button'); btn.disabled = true;
    ui.token = tk.value.trim();
    try {
      await call('GET', '/stats');
      try { sessionStorage.setItem(TOKEN_KEY, ui.token); } catch { /* 저장 불가 */ }
      renderShell();
    } catch (e2) { ui.token = null; renderLogin(e2.message); }
  };
}
function logout() {
  try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* 무시 */ }
  ui.token = null; renderLogin();
}

/* ---------------- 화면 틀 ---------------- */
const TABS = [['dash', '대시보드', I.home], ['reports', '신고', I.flag], ['users', '회원', I.users], ['logs', '운영 기록', I.list]];
function renderShell() {
  $root.innerHTML = `<div class="adm">
    <aside class="adm-side">
      <div class="adm-brand">${svg(I.shield, 22)}<span>첫눈 운영자</span></div>
      ${ui.mode === 'demo' ? '<span class="adm-demo">체험 모드 · 예시 데이터</span>' : ''}
      <nav class="adm-nav" aria-label="운영 메뉴">
        ${TABS.map(([k, label, ic]) => `<button type="button" data-tab="${k}">${svg(ic)}<span>${label}</span><i class="adm-count" data-count="${k}" hidden></i></button>`).join('')}
      </nav>
      <button class="adm-logout" type="button" id="logout">${svg(I.out)}<span>${ui.mode === 'demo' ? '나가기' : '로그아웃'}</span></button>
    </aside>
    <main class="adm-main" id="main" tabindex="-1"></main>
  </div>`;
  $root.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => go(b.dataset.tab); });
  document.getElementById('logout').onclick = logout;
  go(ui.tab);
}
function go(tab) {
  ui.tab = tab;
  $root.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  ({ dash: renderDash, reports: renderReports, users: renderUsers, logs: renderLogs })[tab]();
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
      ${tile('오늘 메시지', fmtN(s.messagesToday), `누적 좋아요 ${fmtN(s.likes)}개`)}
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
        <div class="adm-chat-body">${r.snapshot.messages.map(m => `<div class="adm-msg ${m.from}"><span class="adm-msg-who">${m.from === 'target' ? esc(r.targetName) : esc(r.reporterName)}</span><p>${esc(m.text)}</p><time>${fmtDate(m.at)}</time></div>`).join('')}</div></details>` : '<p class="adm-muted adm-small">신고 당시 주고받은 대화가 없어요.</p>'}
      ${r.status === 'open' ? `<div class="adm-actions">
        <button class="btn btn-ghost" type="button" data-dismiss="${r.id}">${svg(I.check, 18)}문제 없음</button>
        <button class="btn btn-warn" type="button" data-ban="${r.id}" data-name="${esc(r.targetName)}">이용 제한</button></div>`
      : `<p class="adm-muted adm-small">${fmtDate(r.handledAt)}에 처리했어요.</p>`}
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
    <div class="adm-photos" id="ph">${u.photoFiles && u.photoFiles.length ? u.photoFiles.map(() => '<div class="adm-ph"></div>').join('') : '<p class="adm-muted adm-small">올린 사진이 없어요.</p>'}</div>
    <section class="adm-sec"><h3>활동</h3><div class="adm-mini">
      <div><b>${fmtN(u.counts.likesSent)}</b><span>보낸 좋아요</span></div><div><b>${fmtN(u.counts.likesGot)}</b><span>받은 좋아요</span></div>
      <div><b>${fmtN(u.counts.matches)}</b><span>매칭</span></div><div><b>${fmtN(u.counts.messages)}</b><span>보낸 메시지</span></div>
      <div><b>${fmtN(u.counts.blockedBy)}</b><span>차단당함</span></div></div></section>
    <section class="adm-sec"><h3>프로필</h3><dl>
      ${row('회원 번호', `<code>${esc(u.id)}</code>`)}${row('지역', esc(u.region))}${row('키', u.height ? u.height + 'cm' : '-')}
      ${row('만나고 싶은 상대', GENDER_LABEL[u.interestedIn] || '-')}${row('관심사', esc((u.interests || []).join(', ')))}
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
    <div class="adm-drawer-foot">${u.banned
      ? '<button class="btn btn-ghost btn-block" type="button" id="unban">이용 제한 해제</button>'
      : '<button class="btn btn-warn btn-block" type="button" id="ban">이용 제한</button>'}</div>`;
  panel.querySelector('.adm-x').onclick = close;
  if (u.photoFiles && u.photoFiles.length && ui.mode === 'server') {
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

/* ---------------- 운영 기록 ---------------- */
async function renderLogs() {
  const main = document.getElementById('main');
  const top = head('운영 기록', '운영자가 회원 정보를 조회하거나 처리한 기록이에요. 법에 따라 2년 동안 보관해요.', refreshBtn);
  main.innerHTML = top + loading();
  bindCommon(main, renderLogs);
  let list;
  try { list = await call('GET', '/logs'); } catch (e) { main.innerHTML = top + failBox(e, 'logs'); return bindCommon(main, renderLogs); }
  main.innerHTML = top + (list.length ? `<div class="adm-card adm-table-wrap"><table class="adm-table">
    <thead><tr><th scope="col">시각</th><th scope="col">한 일</th><th scope="col">대상</th><th scope="col">접속 IP</th></tr></thead>
    <tbody>${list.map(l => `<tr><td>${fmtDate(l.at)}</td><td>${esc(ACTION_LABEL[l.action] || l.action)}</td><td>${l.target ? `<code>${esc(l.target)}</code>` : '-'}</td><td><code>${esc(l.ip)}</code></td></tr>`).join('')}</tbody>
  </table></div>` : '<div class="adm-empty"><p>아직 기록이 없어요.</p></div>');
  bindCommon(main, renderLogs);
}

boot();
