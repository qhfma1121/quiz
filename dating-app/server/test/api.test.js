'use strict';
// 서버 API 통합 테스트: 개발용 본인인증으로 두 사람이 가입 → 좋아요 → 매칭 → 채팅 → 신고·차단 → 탈퇴
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cheotnun-'));
process.env.NODE_ENV = 'test';
process.env.ADMIN_TOKEN = 'admin-token-for-tests-123456';
const { server } = require('../server');

let base;
test.before(() => new Promise(r => server.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}`; r(); })));
test.after(() => { server.closeAllConnections(); server.close(); });

function client() {
  let cookie = '';
  return async (method, url, body, headers = {}) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie, ...headers }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const data = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
    return { status: r.status, data };
  };
}
const AGREE = { age: true, terms: true, privacy: true, sensitive: true, marketing: false, ads: true, nightAds: false };
const profile = (o = {}) => ({ nickname: '테스트', interestedIn: 'M', status: 'worker', field: 'IT·개발', job: '개발자', region: '서울 마포구', height: 170, interests: ['여행', '맛집', '커피'], bio: '안녕하세요 반가워요 잘 부탁해요', photos: [], ...o });

async function signup(api, { phone, gender, birth = '1995-05-05', interestedIn, email, sameOrgOk, status = 'worker', field = 'IT·개발' }) {
  const id = await api('POST', '/api/identity/dev', { name: '홍길동', phone, gender, birth });
  assert.equal(id.status, 200, JSON.stringify(id.data));
  let emailTicket;
  if (email) {
    const s = await api('POST', '/api/email/send', { email, status });
    assert.equal(s.status, 200, JSON.stringify(s.data));
    const c = await api('POST', '/api/email/confirm', { ticket: s.data.ticket, code: s.data.devCode });
    assert.equal(c.status, 200);
    emailTicket = s.data.ticket;
  }
  const r = await api('POST', '/api/signup', { identityToken: id.data.token, agree: AGREE, profile: profile({ interestedIn, status, field }), emailTicket, sameOrgOk });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
}

test('미성년자는 본인인증 단계에서 막혀요', async () => {
  const api = client();
  const r = await api('POST', '/api/identity/dev', { name: '김민지', phone: '01011112222', gender: 'F', birth: '2010-01-01' });
  assert.equal(r.status, 403);
});

test('필수 동의 없이는 가입할 수 없어요', async () => {
  const api = client();
  const id = await api('POST', '/api/identity/dev', { name: '이영희', phone: '01033334444', gender: 'F', birth: '1996-01-01' });
  const r = await api('POST', '/api/signup', { identityToken: id.data.token, agree: { age: true, terms: true, privacy: true }, profile: profile() });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /필수/);
});

test('가입 → 추천 → 매칭 → 실시간 채팅 → 신고 → 탈퇴', async () => {
  const A = client(), B = client(), C = client();
  const a = await signup(A, { phone: '01055556666', gender: 'F', interestedIn: 'M', email: 'a@hanbit.co.kr', sameOrgOk: false });
  assert.equal(a.user.verified.domain, 'hanbit.co.kr');
  assert.equal(a.user.avoidKnown, true);
  const b = await signup(B, { phone: '01077778888', gender: 'M', interestedIn: 'F' });
  const c = await signup(C, { phone: '01099990000', gender: 'M', interestedIn: 'F', email: 'c@hanbit.co.kr', sameOrgOk: true });

  // 같은 번호로 다시 인증하면 로그인이 돼요
  const again = client();
  const li = await again('POST', '/api/identity/dev', { name: '홍길동', phone: '01055556666', gender: 'F', birth: '1995-05-05' });
  assert.equal(li.data.login, true);
  assert.equal((await again('GET', '/api/me')).data.user.id, a.user.id);

  // A에게 B는 보이고, 같은 회사 C는 (A가 피하고 싶다고 해서) 안 보여요
  let d = (await A('GET', '/api/discover')).data;
  assert.deepEqual(d.pool.map(p => p.id), [b.user.id]);
  assert.equal(d.hiddenByMe, 1);
  assert.equal(d.pool[0].birth, undefined, '생년월일은 남에게 보내지 않아요');
  // A가 괜찮다고 바꾸면 C도 보여요
  await A('PATCH', '/api/me', { avoidKnown: false });
  d = (await A('GET', '/api/discover')).data;
  assert.equal(d.pool.length, 2);

  // 실시간 이벤트 듣기 (B)
  const ac = new AbortController();
  const events = [];
  const cookieB = await (async () => { const r = await B('GET', '/api/me'); return r; })();
  void cookieB;
  const sse = fetch(base + '/api/events', { headers: { cookie: await getCookie(B) }, signal: ac.signal }).then(async r => {
    const reader = r.body.getReader(); const dec = new TextDecoder();
    for (;;) { const { value, done } = await reader.read(); if (done) break; for (const m of dec.decode(value).matchAll(/data: (.*)\n/g)) events.push(JSON.parse(m[1])); }
  }).catch(() => {});

  assert.equal((await B('POST', '/api/swipes', { target: a.user.id, action: 'like' })).data.match, false);
  const m = await A('POST', '/api/swipes', { target: b.user.id, action: 'like' });
  assert.equal(m.data.match, true);
  const sent = await A('POST', `/api/matches/${b.user.id}/messages`, { text: '안녕하세요!' });
  assert.equal(sent.status, 200);
  await new Promise(r => setTimeout(r, 200));
  assert.ok(events.some(e => e.type === 'match'), '매칭 알림');
  assert.ok(events.some(e => e.type === 'message' && e.message.text === '안녕하세요!'), '메시지 알림');
  const bm = (await B('GET', '/api/me')).data;
  assert.equal(bm.matches[a.user.id].unread, 1);
  assert.equal(bm.messages[a.user.id][0].text, '안녕하세요!');

  // 매칭이 아닌 사람에게는 메시지를 못 보내요
  assert.equal((await C('POST', `/api/matches/${a.user.id}/messages`, { text: 'hi' })).status, 404);

  // B가 A를 신고하면 차단되고 대화도 막혀요
  const rp = await B('POST', '/api/reports', { target: a.user.id, reason: '욕설·괴롭힘·성희롱', detail: '테스트' });
  assert.equal(rp.status, 200);
  assert.equal((await A('POST', `/api/matches/${b.user.id}/messages`, { text: '?' })).status, 404);
  const reports = await fetch(base + '/api/admin/reports', { headers: { authorization: 'Bearer admin-token-for-tests-123456' } }).then(r => r.json());
  assert.equal(reports.length, 1);
  assert.equal(reports[0].snapshot.messages[0].text, '안녕하세요!');

  // 운영자가 이용 제한하면 같은 사람(같은 CI)은 다시 가입할 수 없어요
  await fetch(base + `/api/admin/reports/${reports[0].id}`, { method: 'POST', headers: { authorization: 'Bearer admin-token-for-tests-123456', 'content-type': 'application/json' }, body: JSON.stringify({ action: 'ban' }) });
  assert.equal((await A('GET', '/api/me')).status, 401);
  const re = await client()('POST', '/api/identity/dev', { name: '홍길동', phone: '01055556666', gender: 'F', birth: '1995-05-05' });
  assert.equal(re.status, 403);

  // 탈퇴
  assert.equal((await C('DELETE', '/api/me')).status, 200);
  assert.equal((await C('GET', '/api/me')).status, 401);
  ac.abort(); await sse;
});

test('다른 사이트에서 보낸 요청은 막아요', async () => {
  const r = await client()('POST', '/api/identity/start', {}, { origin: 'https://evil.example' });
  assert.equal(r.status, 403);
});

// client() 내부 쿠키를 꺼내기 위한 작은 꼼수
async function getCookie(api) {
  let c = '';
  const orig = global.fetch;
  global.fetch = (u, o) => { c = o.headers.cookie; return orig(u, o); };
  await api('GET', '/api/me');
  global.fetch = orig;
  return c;
}

test('운영자 페이지: 토큰 확인 → 통계·회원 조회 → 이용 제한·해제 → 운영 기록', async () => {
  const H = { authorization: 'Bearer admin-token-for-tests-123456' };
  const admin = (method, url, body) => fetch(base + '/api/admin' + url, { method, headers: { ...H, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    .then(async r => ({ status: r.status, data: await r.json() }));
  const wrong = await fetch(base + '/api/admin/stats', { headers: { authorization: 'Bearer nope' } });
  assert.equal(wrong.status, 404);

  const u = client();
  await signup(u, { phone: '01024681357', gender: 'F', interestedIn: 'M', birth: '1993-03-13' });
  const me = (await u('GET', '/api/me')).data.user;

  const st = await admin('GET', '/stats');
  assert.equal(st.status, 200);
  assert.ok(st.data.users >= 1 && st.data.signups.length === 14);

  const list = await admin('GET', '/users?q=' + encodeURIComponent('테스트'));
  assert.ok(list.data.some(x => x.id === me.id));
  assert.ok(!('ci_hash' in list.data[0]) && !('birth' in list.data[0]), '민감한 값은 목록에 없어요');

  const detail = await admin('GET', '/users/' + me.id);
  assert.equal(detail.data.name, me.name);
  assert.ok(detail.data.consents.length >= 4);

  assert.equal((await admin('POST', `/users/${me.id}/ban`, { reason: '테스트' })).status, 200);
  assert.equal((await u('GET', '/api/me')).status, 401, '이용 제한하면 바로 로그아웃돼요');
  assert.ok((await admin('GET', '/users?filter=banned')).data.some(x => x.id === me.id));

  assert.equal((await admin('POST', `/users/${me.id}/unban`, {})).status, 200);
  assert.ok(!(await admin('GET', '/users?filter=banned')).data.some(x => x.id === me.id));

  const logs = await admin('GET', '/logs');
  const actions = logs.data.map(l => l.action);
  for (const a of ['stats', 'users.list', 'users.view', 'users.ban', 'users.unban']) assert.ok(actions.includes(a), a + ' 기록');
});
