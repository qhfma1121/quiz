'use strict';
// 서버 API 통합 테스트: 개발용 본인인증으로 두 사람이 가입 → 운영자 소개 → 매칭 → 채팅 → 신고·차단 → 탈퇴
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rudam-'));
process.env.NODE_ENV = 'test';
process.env.ADMIN_TOKEN = 'admin-token-for-tests-123456';
process.env.TRUST_PROXY = '1'; // 테스트 사용자마다 다른 IP로 보이게 해서, 사람마다 걸리는 횟수 제한을 시험해요
const { server } = require('../server');

let base;
test.before(() => new Promise(r => server.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}`; r(); })));
test.after(() => { server.closeAllConnections(); server.close(); });

let ipN = 0;
function client() {
  let cookie = '';
  const ip = `10.0.${(++ipN >> 8) & 255}.${ipN & 255}`;
  return async (method, url, body, headers = {}) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip, cookie, ...headers }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const data = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
    return { status: r.status, data };
  };
}
// 운영자: 처음 한 번 설치 키(ADMIN_TOKEN)로 최고 관리자 계정을 만들고, 이후 쿠키로 로그인해요
let ownerApi;
async function owner() {
  if (ownerApi) return ownerApi;
  ownerApi = client();
  const r = await ownerApi('POST', '/api/admin/setup', { setupKey: 'admin-token-for-tests-123456', username: 'boss', password: 'strong-pass-2026' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return ownerApi;
}
const PW = 'rudam-pass-77';
const AGREE = { age: true, terms: true, privacy: true, sensitive: true, marketing: false, ads: true, nightAds: false };
const profile = (o = {}) => ({ nickname: '테스트', interestedIn: 'M', status: 'worker', field: 'IT·개발', job: '개발자', region: '서울 마포구', height: 170, interests: ['여행', '맛집', '커피'], bio: '안녕하세요 반가워요 잘 부탁해요', photos: [], ...o });

async function verifyLoginEmail(api, email) {
  const s = await api('POST', '/api/auth/email/send', { email });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  const v = await api('POST', '/api/auth/email/verify', { ticket: s.data.ticket, code: s.data.devCode });
  assert.equal(v.status, 200, JSON.stringify(v.data));
  return v.data.ticket;
}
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
  const loginTicket = await verifyLoginEmail(api, `u${phone}@gmail.com`);
  const r = await api('POST', '/api/signup', { identityToken: id.data.token, agree: AGREE, profile: profile({ interestedIn, status, field }), emailTicket, sameOrgOk, loginTicket, password: PW });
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
  const r = await api('POST', '/api/signup', { identityToken: id.data.token, agree: { age: true, terms: true, privacy: true }, profile: profile(), loginTicket: await verifyLoginEmail(api, 'nobody1@gmail.com'), password: PW });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /필수/);
});

test('가입 → 운영자 소개 → 매칭 → 실시간 채팅 → 신고 → 탈퇴', async () => {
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

  // 운영자 후보 목록: A에게 B는 나오고, 같은 회사 C는 (A가 피하고 싶다고 해서) 안 나와요
  const adm0 = await owner();
  let cand = (await adm0('GET', '/api/admin/match/candidates/' + a.user.id)).data;
  assert.deepEqual(cand.candidates.map(p => p.id), [b.user.id]);
  assert.ok(cand.candidates[0].good.length, '어울리는 이유를 보여 줘요');
  // A가 괜찮다고 바꾸면 C도 후보에 나와요
  await A('PATCH', '/api/me', { avoidKnown: false });
  cand = (await adm0('GET', '/api/admin/match/candidates/' + a.user.id)).data;
  assert.equal(cand.candidates.length, 2);
  // 원하는 나이 밖이면 후보에서 빠져요
  await B('PATCH', '/api/me', { prefs: { ageMin: 19, ageMax: 22 } });
  assert.ok(!(await adm0('GET', '/api/admin/match/candidates/' + a.user.id)).data.candidates.some(p => p.id === b.user.id));
  await B('PATCH', '/api/me', { prefs: { ageMin: 19, ageMax: 45, maxDist: 100 } });
  const q = (await adm0('GET', '/api/admin/match/queue')).data;
  assert.ok(q.queue.some(u => u.id === a.user.id), '소개 대기 목록');

  // 실시간 이벤트 듣기 (B)
  const ac = new AbortController();
  const events = [];
  const cookieB = await (async () => { const r = await B('GET', '/api/me'); return r; })();
  void cookieB;
  const sse = fetch(base + '/api/events', { headers: { cookie: await getCookie(B) }, signal: ac.signal }).then(async r => {
    const reader = r.body.getReader(); const dec = new TextDecoder();
    for (;;) { const { value, done } = await reader.read(); if (done) break; for (const m of dec.decode(value).matchAll(/data: (.*)\n/g)) events.push(JSON.parse(m[1])); }
  }).catch(() => {});

  // 운영자가 A와 B를 소개해요
  assert.equal((await adm0('POST', '/api/admin/intros', { a: a.user.id, b: b.user.id, note: '' })).status, 400, '한마디는 꼭');
  const made = await adm0('POST', '/api/admin/intros', { a: a.user.id, b: b.user.id, note: '두 분 모두 여행을 좋아해요.' });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  assert.equal((await adm0('POST', '/api/admin/intros', { a: a.user.id, b: c.user.id, note: '또 소개해요' })).status, 409, '답을 기다리는 소개가 있으면 더 못 보내요');
  const ai = (await A('GET', '/api/me')).data.intros;
  assert.equal(ai.length, 1);
  assert.equal(ai[0].person.id, b.user.id);
  assert.equal(ai[0].note, '두 분 모두 여행을 좋아해요.');
  assert.equal(ai[0].person.birth, undefined, '생년월일은 남에게 보내지 않아요');
  // C는 소개받지 않았으니 답할 수 없어요
  assert.equal((await C('POST', '/api/intros/' + made.data.id, { answer: 'yes' })).status, 404);
  const r1 = await B('POST', '/api/intros/' + made.data.id, { answer: 'yes' });
  assert.equal(r1.data.match, false);
  assert.equal(r1.data.intros[0].mine, 'yes', '상대 답을 기다려요');
  assert.equal((await B('POST', '/api/intros/' + made.data.id, { answer: 'no' })).status, 409, '답은 한 번만');
  const m = await A('POST', '/api/intros/' + made.data.id, { answer: 'yes' });
  assert.equal(m.data.match, true);
  assert.equal(m.data.intros.length, 0);
  assert.ok(m.data.matches[b.user.id]);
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
  const adm = await owner();
  const reports = (await adm('GET', '/api/admin/reports')).data;
  assert.equal(reports.length, 1);
  assert.equal(reports[0].snapshot.messages[0].text, '안녕하세요!');

  // 운영자가 이용 제한하면 같은 사람(같은 CI)은 다시 가입할 수 없어요
  assert.equal((await adm('POST', `/api/admin/reports/${reports[0].id}`, { action: 'ban' })).status, 200);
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

test('운영자 페이지: 첫 계정 만들기 → 로그인·2단계 인증 → 권한 → 회원 관리 → 운영 기록', async () => {
  const { totpAt } = require('../adminAuth');
  const adm = await owner();
  // 계정이 생긴 뒤에는 설치 키로 다시 만들 수 없어요
  assert.equal((await client()('POST', '/api/admin/setup', { setupKey: 'admin-token-for-tests-123456', username: 'evil', password: 'another-pass-77' })).status, 409);
  // 로그인 안 하면 막혀요, 틀린 비밀번호도 막혀요
  assert.equal((await client()('GET', '/api/admin/stats')).status, 401);
  assert.equal((await client()('POST', '/api/admin/login', { username: 'boss', password: 'wrong-password-1' })).status, 401);

  // 2단계 인증 켜기 → 이후 로그인은 인증번호가 필요해요
  const t = await adm('POST', '/api/admin/me/totp/start');
  assert.equal((await adm('POST', '/api/admin/me/totp/enable', { code: '000000' })).status, 400);
  assert.equal((await adm('POST', '/api/admin/me/totp/enable', { code: totpAt(t.data.secret, Math.floor(Date.now() / 30e3)) })).status, 200);
  const l = client();
  assert.deepEqual((await l('POST', '/api/admin/login', { username: 'boss', password: 'strong-pass-2026' })).data, { needOtp: true });
  assert.equal((await l('GET', '/api/admin/me')).status, 401);
  const ok = await l('POST', '/api/admin/login', { username: 'boss', password: 'strong-pass-2026', otp: totpAt(t.data.secret, Math.floor(Date.now() / 30e3) + 1) });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal((await l('GET', '/api/admin/me')).data.role, 'owner');

  // 조회만 하는 계정은 이용 제한·계정 관리·기록을 못 해요
  assert.equal((await adm('POST', '/api/admin/accounts', { username: 'helper', password: 'viewer-pass-2026', role: 'viewer' })).status, 200);
  const v = client();
  assert.equal((await v('POST', '/api/admin/login', { username: 'helper', password: 'viewer-pass-2026' })).status, 200);
  assert.equal((await v('GET', '/api/admin/stats')).status, 200);
  assert.equal((await v('GET', '/api/admin/accounts')).status, 403);
  assert.equal((await v('GET', '/api/admin/logs')).status, 403);

  const u = client();
  await signup(u, { phone: '01024681357', gender: 'F', interestedIn: 'M', birth: '1993-03-13' });
  const me = (await u('GET', '/api/me')).data.user;
  assert.equal((await v('POST', `/api/admin/users/${me.id}/ban`, {})).status, 403);

  const st = await adm('GET', '/api/admin/stats');
  assert.ok(st.data.users >= 1 && st.data.signups.length === 14);
  const list = await adm('GET', '/api/admin/users?q=' + encodeURIComponent('테스트'));
  assert.ok(list.data.some(x => x.id === me.id));
  assert.ok(!('ci_hash' in list.data[0]) && !('birth' in list.data[0]), '민감한 값은 목록에 없어요');
  assert.ok((await adm('GET', '/api/admin/users/' + me.id)).data.consents.length >= 4);

  assert.equal((await adm('POST', `/api/admin/users/${me.id}/ban`, { reason: '테스트' })).status, 200);
  assert.equal((await u('GET', '/api/me')).status, 401, '이용 제한하면 바로 로그아웃돼요');
  assert.equal((await adm('POST', `/api/admin/users/${me.id}/unban`, {})).status, 200);

  // 운영자 계정을 사용 중지하면 바로 로그아웃돼요. 마지막 최고 관리자는 지킬 수 있어요
  const helper = (await adm('GET', '/api/admin/accounts')).data.find(a => a.username === 'helper');
  assert.equal((await adm('PATCH', '/api/admin/accounts/' + helper.id, { disabled: true })).status, 200);
  assert.equal((await v('GET', '/api/admin/stats')).status, 401);
  const bossId = (await adm('GET', '/api/admin/me')).data.id;
  assert.equal((await adm('PATCH', '/api/admin/accounts/' + bossId, { role: 'viewer' })).status, 400);

  const logs = (await adm('GET', '/api/admin/logs')).data;
  const actions = logs.map(x => x.action);
  for (const x of ['setup', 'login', 'login.fail', 'me.totp.on', 'accounts.create', 'users.ban', 'users.unban', 'accounts.update']) assert.ok(actions.includes(x), x + ' 기록');
  assert.ok(logs.find(x => x.action === 'users.ban').admin === 'boss', '누가 했는지 남아요');
});

test('성격·MBTI·체형·몸무게: 목록 밖 값은 버리고, 숨긴 몸무게는 남에게 안 보여요', async () => {
  const X = client(), Y = client();
  await signup(X, { phone: '01011223344', gender: 'F', interestedIn: 'M', birth: '1994-04-04' });
  await signup(Y, { phone: '01055667788', gender: 'M', interestedIn: 'F', birth: '1992-02-02' });
  const bad = await X('PATCH', '/api/me', { details: { weight: 500 } });
  assert.equal(bad.status, 400);
  const r = await X('PATCH', '/api/me', { details: { personality: ['다정한', '유쾌한', '차분한', '활발한', '없는성격'], mbti: 'ENFP', body: '슬림', weight: 50, weightPublic: false, drink: '가끔 마셔요', smoke: '이상한값' } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const mine = r.data.user.details;
  assert.deepEqual(mine.personality, ['다정한', '유쾌한', '차분한'], '최대 3개, 목록 안에서만');
  assert.equal(mine.weight, 50);
  assert.equal(mine.smoke, '');
  const adm = await owner();
  const xs = (await X('GET', '/api/me')).data.user.id, ys = (await Y('GET', '/api/me')).data.user.id;
  assert.equal((await adm('POST', '/api/admin/intros', { a: xs, b: ys, note: '잘 어울릴 것 같아요.' })).status, 200);
  const seen = (await Y('GET', '/api/me')).data.intros.map(i => i.person).find(p => p.details && p.details.mbti === 'ENFP');
  assert.ok(seen, '소개받은 상대 프로필에 보여요');
  assert.ok(!('weight' in seen.details), '숨긴 몸무게는 빠져요');
  assert.equal(seen.details.body, '슬림');
});

test('로그인 기기: 목록 보기 → 다른 기기 로그아웃', async () => {
  const phone = '01066660001';
  const pc = client(), mobile = client();
  await signup(pc, { phone, gender: 'F', interestedIn: 'M' });
  // 같은 사람이 휴대폰에서 다시 본인인증하면 로그인돼요
  const li = await mobile('POST', '/api/identity/dev', { name: '홍길동', phone, gender: 'F', birth: '1995-05-05' }, { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' });
  assert.equal(li.data.login, true);
  const list = await pc('GET', '/api/me/sessions');
  assert.equal(list.data.length, 2);
  assert.equal(list.data.filter(s => s.current).length, 1);
  assert.ok(list.data.some(s => s.device === 'iPhone · Safari'));
  assert.ok(list.data.every(s => !/\d+\.\d+\.\d+\.\d+$/.test(s.ip)), 'IP는 가려서 보여 줘요');
  const cur = list.data.find(s => s.current);
  assert.equal((await pc('DELETE', '/api/me/sessions/' + cur.id)).status, 400);
  const out = await pc('POST', '/api/me/sessions/others', {});
  assert.equal(out.data.n, 1);
  assert.equal((await mobile('GET', '/api/me')).status, 401);
  assert.equal((await pc('GET', '/api/me')).status, 200);
});

test('대화와 신고 내용은 DB에 암호화돼서 저장돼요', async () => {
  const { db } = require('../server');
  const a = client(), b = client();
  const ua = await signup(a, { phone: '01055551111', gender: 'F', interestedIn: 'M' });
  const ub = await signup(b, { phone: '01055552222', gender: 'M', interestedIn: 'F' });
  const own = await owner();
  const intro = await own('POST', '/api/admin/intros', { a: ua.user.id, b: ub.user.id, note: '두 분 다 여행을 좋아해요' });
  assert.equal(intro.status, 200, JSON.stringify(intro.data));
  await a('POST', '/api/intros/' + intro.data.id, { answer: 'yes' });
  await b('POST', '/api/intros/' + intro.data.id, { answer: 'yes' });
  const secret = '비밀 이야기 0101';
  assert.equal((await a('POST', `/api/matches/${ub.user.id}/messages`, { text: secret })).status, 200);
  const row = db.prepare('SELECT text FROM messages ORDER BY id DESC LIMIT 1').get();
  assert.match(row.text, /^e1:/);
  assert.ok(!row.text.includes(secret));
  const me = await b('GET', '/api/me');
  assert.equal(me.data.messages[ua.user.id].at(-1).text, secret);
  // 신고: DB에는 암호문, 처리 권한이 있는 운영자에게는 원문
  await b('POST', '/api/reports', { target: ua.user.id, reason: '기타', detail: '상세 사유 0202' });
  const rep = db.prepare('SELECT snapshot, detail FROM reports ORDER BY id DESC LIMIT 1').get();
  assert.match(rep.snapshot, /^e1:/); assert.match(rep.detail, /^e1:/);
  const list = await own('GET', '/api/admin/reports?status=all');
  const r = list.data.find(x => x.detail === '상세 사유 0202');
  assert.ok(r && r.snapshot.messages.some(m => m.text === secret));
});

test('이메일 + 비밀번호 로그인, 비밀번호 찾기·바꾸기', async () => {
  const a = client();
  await signup(a, { phone: '01090900001', gender: 'F', interestedIn: 'M' });
  const me = (await a('GET', '/api/me')).data.user;
  assert.equal(me.loginEmail, 'u01090900001@gmail.com'); assert.equal(me.hasPassword, true);
  // 약한 비밀번호로는 가입 못 해요
  const w = client();
  const wid = await w('POST', '/api/identity/dev', { name: '박약함', phone: '01090900002', gender: 'M', birth: '1994-01-01' });
  const weak = await w('POST', '/api/signup', { identityToken: wid.data.token, agree: AGREE, profile: profile(), loginTicket: await verifyLoginEmail(w, 'weak0002@gmail.com'), password: '12345678' });
  assert.equal(weak.status, 400); assert.match(weak.data.error, /영문과 숫자/);
  // 로그인: 대소문자·공백 상관없이, 틀리면 어느 쪽이 틀렸는지 안 알려 줘요
  const b = client();
  assert.equal((await b('POST', '/api/auth/login', { email: ' U01090900001@Gmail.com', password: PW })).status, 200);
  assert.equal((await b('GET', '/api/me')).status, 200);
  const bad1 = await client()('POST', '/api/auth/login', { email: 'u01090900001@gmail.com', password: 'wrong-pass-1' });
  const bad2 = await client()('POST', '/api/auth/login', { email: 'nobody-here@gmail.com', password: PW });
  assert.equal(bad1.status, 401); assert.equal(bad1.data.error, bad2.data.error);
  // 한 이메일로 15분에 10번 넘게 틀리면 잠시 막혀요
  const c = client();
  for (let i = 0; i < 9; i++) await c('POST', '/api/auth/login', { email: 'u01090900001@gmail.com', password: 'wrong-pass-' + i });
  assert.equal((await c('POST', '/api/auth/login', { email: 'u01090900001@gmail.com', password: 'wrong-pass-x' })).status, 429);
  // 막혀 있으면 맞는 비밀번호도 잠시 안 돼요 → 비밀번호 찾기로 풀 수 있어요
  assert.equal((await c('POST', '/api/auth/login', { email: 'u01090900001@gmail.com', password: PW })).status, 429);
  // 비밀번호 찾기: 인증번호 → 새 비밀번호, 다른 기기는 로그아웃
  const d = client();
  const s1 = await d('POST', '/api/auth/email/send', { email: 'u01090900001@gmail.com' });
  assert.equal((await d('POST', '/api/auth/password/reset', { ticket: s1.data.ticket, code: s1.data.devCode, password: 'short' })).status, 400);
  const rs = await d('POST', '/api/auth/password/reset', { ticket: s1.data.ticket, code: s1.data.devCode, password: 'brand-new-pw-9' });
  assert.equal(rs.status, 200, JSON.stringify(rs.data));
  assert.equal((await a('GET', '/api/me')).status, 401);
  assert.equal((await b('GET', '/api/me')).status, 401);
  assert.equal((await d('GET', '/api/me')).status, 200);
  // 한 번 쓴 인증번호는 다시 못 써요
  assert.equal((await d('POST', '/api/auth/password/reset', { ticket: s1.data.ticket, code: s1.data.devCode, password: 'another-pw-10' })).status, 400);
  // 가입하지 않은 메일로 찾기
  const e = client();
  const s2 = await e('POST', '/api/auth/email/send', { email: 'stranger@gmail.com' });
  assert.equal((await e('POST', '/api/auth/password/reset', { ticket: s2.data.ticket, code: s2.data.devCode, password: 'stranger-pw-1' })).status, 404);
  // 비밀번호 바꾸기: 지금 비밀번호가 맞아야 하고, 다른 기기는 로그아웃
  const f = client();
  assert.equal((await f('POST', '/api/auth/login', { email: 'u01090900001@gmail.com', password: 'brand-new-pw-9' })).status, 200);
  assert.equal((await d('POST', '/api/me/password', { current: 'nope-nope-1', next: 'changed-pw-11' })).status, 400);
  assert.equal((await d('POST', '/api/me/password', { current: 'brand-new-pw-9', next: 'changed-pw-11' })).status, 200);
  assert.equal((await f('GET', '/api/me')).status, 401);
  assert.equal((await d('GET', '/api/me')).status, 200);
  // 로그인 이메일 바꾸기 → 이미 쓰는 메일로는 가입·변경 인증이 안 돼요
  const nt = await verifyLoginEmail(d, 'new.mail.0001@gmail.com');
  assert.equal((await d('POST', '/api/me/login-email', { ticket: nt })).data.user.loginEmail, 'new.mail.0001@gmail.com');
  const s5 = await e('POST', '/api/auth/email/send', { email: 'new.mail.0001@gmail.com' });
  assert.equal((await e('POST', '/api/auth/email/verify', { ticket: s5.data.ticket, code: s5.data.devCode })).status, 409);
  assert.equal((await client()('POST', '/api/auth/login', { email: 'new.mail.0001@gmail.com', password: 'changed-pw-11' })).status, 200);
});
