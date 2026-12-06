'use strict';
/*
 * 루담 서버 — 회원가입(휴대폰 본인인증), 학교·회사 메일 인증, 추천·매칭, 실시간 채팅, 신고·차단.
 * 외부 패키지 없이 Node.js 22 이상에서 돌아가요. (메일 발송만 nodemailer가 있으면 SMTP로 보내요)
 *
 *   node server/server.js            → http://localhost:8080
 *
 * 설정은 환경 변수로 해요. server/.env.example 을 보세요.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const { open, tx } = require('./db');
const identity = require('./identity');
const mailer = require('./mailer');
const A = require('./adminAuth');

/* ---------------- 설정 ---------------- */
loadDotEnv(path.join(__dirname, '.env'));
const env = process.env;
const PROD = env.NODE_ENV === 'production';
const PORT = +env.PORT || 8080;
const HOST = env.HOST || undefined; // 127.0.0.1 이면 같은 컴퓨터(터널)에서만 접속돼요
const SITE_DIR = path.resolve(__dirname, '..', 'site');
const DATA_DIR = path.resolve(env.DATA_DIR || path.join(__dirname, 'data'));
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const SECRET = env.APP_SECRET || (PROD ? '' : 'dev-secret-change-me');
if (!SECRET || SECRET.length < 16) fail('APP_SECRET(16자 이상)를 설정해 주세요.');
const TRUST_PROXY = env.TRUST_PROXY === '1';
const CONSENT_VERSION = '2026-12-05';
const SESSION_DAYS = 30;      // 이 기간 동안 쓰지 않으면 자동 로그아웃
const SESSION_MAX_DAYS = 180; // 계속 써도 이 기간이 지나면 다시 본인인증
const ADMIN_IDLE_MIN = 30;    // 운영자: 30분 동안 아무것도 안 하면 로그아웃
// 운영 모드에서는 2단계 인증을 켠 운영자만 회원 정보를 볼 수 있어요
const ADMIN_REQUIRE_TOTP = env.ADMIN_REQUIRE_TOTP ? env.ADMIN_REQUIRE_TOTP === '1' : PROD;
const MIN_AGE = 19;
const ALLOW_DEV_IDENTITY = !identity.portoneConfigured(env) && (!PROD || env.ALLOW_DEV_IDENTITY === '1');
if (PROD && !identity.portoneConfigured(env) && !ALLOW_DEV_IDENTITY) fail('운영 모드에서는 PortOne 본인인증 키(PORTONE_STORE_ID, PORTONE_CHANNEL_KEY, PORTONE_API_SECRET)가 필요해요.');
if (PROD && !mailer.configured(env)) fail('운영 모드에서는 메일 발송(SMTP) 설정이 필요해요. 이메일 로그인 인증번호를 보내야 해요. server/.env.example 의 SMTP_* 를 채워 주세요.');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const db = open(DATA_DIR);
// 암호화 전에 저장된 대화·신고가 있으면 한 번 암호화해 둬요
{
  const enc = db.prepare('UPDATE messages SET text = ? WHERE id = ?');
  for (const r of db.prepare("SELECT id, text FROM messages WHERE text NOT LIKE 'e1:%'").all()) enc.run(seal(r.text), r.id);
  const encR = db.prepare('UPDATE reports SET snapshot = ?, detail = ? WHERE id = ?');
  for (const r of db.prepare("SELECT id, snapshot, detail FROM reports WHERE snapshot NOT LIKE 'e1:%'").all()) encR.run(seal(r.snapshot), r.detail ? seal(r.detail) : r.detail, r.id);
}

// 사이트와 같은 목록(관심사·지역·직종 등)을 쓰기 위해 site/data.js 를 읽어요
const SHARED = vm.runInNewContext(fs.readFileSync(path.join(SITE_DIR, 'data.js'), 'utf8') +
  ';({ INTERESTS, REGIONS, regionDistance, STATUS, JOB_FIELDS, MAJOR_FIELDS, FREE_MAIL, PERSONALITY, MBTI_TYPES, BODY_TYPES, DRINKING, SMOKING, MAX_PERSONALITY, introMatch, suggestIntroNote, INTRO_DAYS, INTRO_PASS_REASONS })');

const LEGAL = {
  company: env.COMPANY_NAME || '', ceo: env.COMPANY_CEO || '', bizNo: env.COMPANY_BIZ_NO || '',
  address: env.COMPANY_ADDRESS || '', email: env.COMPANY_EMAIL || '', phone: env.COMPANY_PHONE || '',
  privacyOfficer: env.PRIVACY_OFFICER || '', privacyEmail: env.PRIVACY_EMAIL || env.COMPANY_EMAIL || '',
  hosting: env.HOSTING_PROVIDER || '', hostingCountry: env.HOSTING_COUNTRY || '', mailProvider: env.MAIL_PROVIDER || '', mailCountry: env.MAIL_COUNTRY || '',
};

/* ---------------- 공통 도우미 ---------------- */
function fail(msg) { console.error('[설정 오류] ' + msg); process.exit(1); }
function loadDotEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}
const now = () => Date.now();
const rid = (n = 16) => crypto.randomBytes(n).toString('base64url');
const hmac = v => crypto.createHmac('sha256', SECRET).update(String(v)).digest('hex');
const sha = v => crypto.createHash('sha256').update(String(v)).digest('hex');
const pair = (x, y) => (x < y ? [x, y] : [y, x]);
// 대화 내용·신고 내용은 DB에 암호화해서 저장해요 (AES-256-GCM). DB 파일이나 백업이 새어 나가도 읽을 수 없어요.
// 키는 APP_SECRET 에서 만들어요. APP_SECRET 을 바꾸면 예전 대화는 읽을 수 없게 돼요.
const DATA_KEY = Buffer.from(crypto.hkdfSync('sha256', SECRET, 'rudam', 'data-encryption-v1', 32));
function seal(text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', DATA_KEY, iv);
  const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return 'e1:' + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}
function unseal(v) {
  if (typeof v !== 'string' || !v.startsWith('e1:')) return v;
  try {
    const b = Buffer.from(v.slice(3), 'base64'), d = crypto.createDecipheriv('aes-256-gcm', DATA_KEY, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch { return '(읽을 수 없는 내용)'; }
}
function calcAge(birth) {
  const b = new Date(birth + 'T00:00:00+09:00');
  if (isNaN(b)) return null;
  const t = new Date(Date.now() + 9 * 3600e3); // 한국 시간 기준
  let age = t.getUTCFullYear() - b.getUTCFullYear();
  const m = t.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && t.getUTCDate() < new Date(b.getTime() + 9 * 3600e3).getUTCDate())) age--;
  return age;
}
const distKm = (r1, r2) => SHARED.regionDistance(r1, r2);
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = msg => new HttpError(400, msg);

// 아주 단순한 메모리 속도 제한 (서버 한 대 기준)
const buckets = new Map();
function limit(key, max, windowMs) {
  const t = now(), b = buckets.get(key);
  if (!b || b.reset < t) { buckets.set(key, { n: 1, reset: t + windowMs }); return; }
  if (++b.n > max) throw new HttpError(429, '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.');
}
const overLimit = (key, max) => { const b = buckets.get(key); return !!b && b.reset >= now() && b.n >= max; };
setInterval(() => { const t = now(); for (const [k, b] of buckets) if (b.reset < t) buckets.delete(k); }, 60e3).unref();
setInterval(() => {
  const t = now();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(t);
  db.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').run(t);
  db.prepare('DELETE FROM identities WHERE expires_at < ?').run(t);
  db.prepare('DELETE FROM email_codes WHERE expires_at < ?').run(t);
  db.prepare('DELETE FROM login_codes WHERE expires_at < ?').run(t);
  db.prepare('DELETE FROM identity_requests WHERE created_at < ?').run(t - 3600e3);
  // 보관 기간이 끝난 기록 파기 (개인정보 처리방침 2항)
  db.prepare('DELETE FROM access_logs WHERE at < ?').run(t - 92 * 864e5);
  db.prepare('DELETE FROM admin_logs WHERE at < ?').run(t - 2 * 365 * 864e5);
  db.prepare("DELETE FROM reports WHERE status != 'open' AND handled_at < ?").run(t - 365 * 864e5);
  db.prepare('DELETE FROM consents WHERE at < ? AND user_id NOT IN (SELECT id FROM users)').run(t - 3 * 365 * 864e5);
}, 10 * 60e3).unref();

/* ---------------- 입력 검사 (사이트의 가입 단계와 같은 규칙) ---------------- */
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
function cleanProfile(p, { partial = false } = {}) {
  const o = {};
  const has = k => !partial || k in p;
  if (has('nickname')) { o.nickname = str(p.nickname, 10); if (o.nickname.length < 2) throw bad('닉네임은 2~10자로 입력해 주세요.'); }
  if (has('interestedIn')) { if (!['F', 'M', 'A'].includes(p.interestedIn)) throw bad('만나고 싶은 상대를 선택해 주세요.'); o.interested_in = p.interestedIn; }
  if (has('status')) { if (!SHARED.STATUS[p.status]) throw bad('신분을 골라 주세요.'); o.status = p.status; }
  if (has('field')) {
    const st = o.status || p._status;
    const opts = st === 'student' ? SHARED.MAJOR_FIELDS : SHARED.JOB_FIELDS;
    if (!opts.includes(p.field)) throw bad('직종(전공 계열)을 선택해 주세요.');
    o.field = p.field;
  }
  if (has('job')) { o.job = str(p.job, 20); if (!o.job) throw bad('직업(학과)을 입력해 주세요.'); }
  if (has('region')) { if (!SHARED.REGIONS.includes(p.region)) throw bad('사는 지역을 선택해 주세요.'); o.region = p.region; }
  if (has('height')) {
    if (p.height === null || p.height === '' || p.height === undefined) o.height = null;
    else { const h = Math.round(+p.height); if (!(h >= 120 && h <= 230)) throw bad('키는 120~230cm 사이로 입력해 주세요.'); o.height = h; }
  }
  if (has('interests')) {
    const list = Array.isArray(p.interests) ? [...new Set(p.interests.filter(i => SHARED.INTERESTS.includes(i)))] : [];
    if (list.length < 3 || list.length > 10) throw bad('관심사는 3~10개 골라 주세요.');
    o.interests = JSON.stringify(list);
  }
  if (has('bio')) { o.bio = str(p.bio, 300); if (o.bio.length < 10) throw bad('자기소개를 10자 이상 써 주세요.'); }
  if (has('prompt')) o.prompt = str(p.prompt, 40) || null;
  if (has('details')) o.details = JSON.stringify(cleanDetails(p.details));
  return o;
}
// 성격·MBTI·체형·몸무게·음주·흡연: 모두 선택, 정해진 목록 안에서만
function cleanDetails(d) {
  d = d && typeof d === 'object' ? d : {};
  const one = (v, list) => (list.includes(v) ? v : '');
  const personality = Array.isArray(d.personality) ? [...new Set(d.personality.filter(x => SHARED.PERSONALITY.includes(x)))].slice(0, SHARED.MAX_PERSONALITY) : [];
  let weight = null;
  if (d.weight !== null && d.weight !== '' && d.weight !== undefined) {
    weight = Math.round(+d.weight);
    if (!(weight >= 30 && weight <= 200)) throw bad('몸무게는 30~200kg 사이로 입력해 주세요.');
  }
  return { personality, mbti: one(d.mbti, SHARED.MBTI_TYPES), body: one(d.body, SHARED.BODY_TYPES), weight, weightPublic: d.weightPublic !== false, drink: one(d.drink, SHARED.DRINKING), smoke: one(d.smoke, SHARED.SMOKING) };
}
// 원하는 상대: 나이 범위와 거리 (운영자가 소개할 때 참고해요)
const DEFAULT_PREFS = { ageMin: 19, ageMax: 45, maxDist: 100 };
function cleanPrefs(p) {
  p = p && typeof p === 'object' ? p : {};
  const n = (v, lo, hi, d) => { const x = Math.round(+v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
  const ageMin = n(p.ageMin, MIN_AGE, 60, DEFAULT_PREFS.ageMin), ageMax = n(p.ageMax, ageMin, 60, Math.max(ageMin, DEFAULT_PREFS.ageMax));
  return { ageMin, ageMax, maxDist: n(p.maxDist, 5, 500, DEFAULT_PREFS.maxDist) };
}
const parsePrefs = u => { try { return cleanPrefs(JSON.parse(u.prefs || '{}')); } catch { return { ...DEFAULT_PREFS }; } };
const parseDetails = u => { try { return JSON.parse(u.details || '{}'); } catch { return {}; } };
// 다른 사람에게는 공개하지 않은 몸무게를 빼고 보여 줘요
function publicDetails(u) {
  const d = parseDetails(u);
  if (!d.weightPublic) { delete d.weight; }
  return d;
}
function emailError(email, status) {
  const m = /^[^\s@]+@([a-z0-9-]+(\.[a-z0-9-]+)+)$/i.exec(String(email || '').trim());
  if (!m) return '메일 주소 형식을 확인해 주세요.';
  const dom = m[1].toLowerCase();
  if (SHARED.FREE_MAIL.includes(dom)) return '개인 메일로는 인증할 수 없어요.';
  const school = /\.(ac\.kr|edu)$/.test(dom) || /\.edu\.[a-z]{2}$/.test(dom);
  if (status === 'student' && !school) return '학교 메일(ac.kr이나 edu로 끝나는 주소)을 입력해 주세요.';
  if (status === 'worker' && school) return '학교 메일이에요. 학생이라면 신분을 대학생으로 바꿔 주세요.';
  if (status !== 'student' && status !== 'worker') return '대학생·직장인만 메일 인증을 할 수 있어요.';
  return '';
}

/* ---------------- 사진 ---------------- */
function savePhotos(list, oldNames = []) {
  if (!Array.isArray(list)) throw bad('사진 형식이 올바르지 않아요.');
  if (list.length > 3) throw bad('사진은 최대 3장까지 올릴 수 있어요.');
  const names = [];
  for (const item of list) {
    const old = typeof item === 'string' && /^\/api\/photos\/([A-Za-z0-9_-]+\.jpg)$/.exec(item);
    if (old && oldNames.includes(old[1])) { names.push(old[1]); continue; }
    const m = typeof item === 'string' && /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(item);
    if (!m) throw bad('사진 형식이 올바르지 않아요.');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 1.5 * 1024 * 1024) throw bad('사진 한 장은 1.5MB 이하여야 해요.');
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8, isPng = buf[0] === 0x89 && buf[1] === 0x50, isWebp = buf.slice(8, 12).toString() === 'WEBP';
    if (!isJpeg && !isPng && !isWebp) throw bad('이미지 파일만 올릴 수 있어요.');
    const name = rid(18) + '.jpg';
    fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
    names.push(name);
  }
  for (const o of oldNames) if (!names.includes(o)) fs.rm(path.join(UPLOAD_DIR, o), { force: true }, () => {});
  return names;
}

/* ---------------- 사용자 표현 ---------------- */
function hue(id) { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
function meJSON(u) {
  return {
    id: u.id, name: u.nickname, birth: u.birth, age: calcAge(u.birth), gender: u.gender, interestedIn: u.interested_in,
    region: u.region, status: u.status, field: u.field, job: u.job, height: u.height, interests: JSON.parse(u.interests),
    bio: u.bio, prompt: { q: '요즘 빠져 있는 것', a: u.prompt || '' }, details: parseDetails(u), photos: JSON.parse(u.photos).map(n => '/api/photos/' + n),
    verified: u.verified_type ? { type: u.verified_type, domain: u.org_domain, at: u.verified_at } : null,
    prefs: parsePrefs(u), introPause: !!u.intro_pause, loginEmail: u.email_enc ? unseal(u.email_enc) : null, hasPassword: !!u.pw_hash,
    avoidKnown: u.same_org_ok !== 1, marketing: !!u.marketing, ads: !!u.ads, nightAds: !!u.night_ads, joinedAt: u.created_at,
  };
}
// 다른 사람에게 보여 주는 정보 (생년월일·소속 도메인·본인인증 정보는 빼요)
function personJSON(u, me) {
  return {
    id: u.id, name: u.nickname, age: calcAge(u.birth), gender: u.gender, region: u.region, dist: distKm(me.region, u.region),
    status: u.status, field: u.field, job: u.job, height: u.height, interests: JSON.parse(u.interests), bio: u.bio, details: publicDetails(u),
    prompt: u.prompt ? { q: '요즘 빠져 있는 것', a: u.prompt } : null, photos: JSON.parse(u.photos).map(n => '/api/photos/' + n),
    verified: !!u.verified_type, hue: hue(u.id), emoji: u.gender === 'M' ? '🙂' : '😊',
  };
}
const getUser = id => db.prepare('SELECT * FROM users WHERE id = ? AND banned = 0').get(id);
const blockedEither = (x, y) => !!db.prepare('SELECT 1 FROM blocks WHERE (user_id = ? AND target_id = ?) OR (user_id = ? AND target_id = ?)').get(x, y, y, x);
const getMatch = (x, y) => { const [a, b] = pair(x, y); return db.prepare('SELECT * FROM matches WHERE a = ? AND b = ?').get(a, b); };
const prefOk = (me, u) => (me.interested_in === 'A' || me.interested_in === u.gender) && (u.interested_in === 'A' || u.interested_in === me.gender);

/* ---------------- 운영자 소개 ---------------- */
const shape = u => ({ age: calcAge(u.birth), region: u.region, interests: JSON.parse(u.interests), details: parseDetails(u), status: u.status });
// waiting: 답을 기다리는 중 / matched: 둘 다 만나 볼게요 / declined: 한 명이라도 넘김 / expired: 기한 지남
function introStatus(i, t = now()) {
  if (i.ans_a === 'no' || i.ans_b === 'no') return 'declined';
  if (i.ans_a === 'yes' && i.ans_b === 'yes') return 'matched';
  return t > i.expires_at ? 'expired' : 'waiting';
}
const OPEN_INTRO_SQL = "expires_at > ? AND COALESCE(ans_a, '') != 'no' AND COALESCE(ans_b, '') != 'no' AND NOT (COALESCE(ans_a, '') = 'yes' AND COALESCE(ans_b, '') = 'yes')";
const openIntroOf = id => db.prepare(`SELECT * FROM intros WHERE (a = ? OR b = ?) AND ${OPEN_INTRO_SQL}`).get(id, id, now());
function myIntros(me) {
  const t = now(), list = [];
  let notice = null;
  for (const i of db.prepare('SELECT * FROM intros WHERE a = ? OR b = ? ORDER BY created_at DESC LIMIT 20').all(me.id, me.id)) {
    const mineA = i.a === me.id, other = getUser(mineA ? i.b : i.a), mine = mineA ? i.ans_a : i.ans_b;
    const st = introStatus(i, t);
    if (st === 'waiting' && other && !blockedEither(me.id, other.id)) list.push({ id: i.id, person: personJSON(other, me), note: i.note, at: i.created_at, expiresAt: i.expires_at, mine });
    // 내가 '만나 볼게요'라고 했는데 이어지지 않은 최근 소개는 부드럽게 알려 줘요
    else if (!notice && !list.length && mine === 'yes' && (st === 'declined' || st === 'expired') && t - i.created_at < 10 * DAY) notice = 'notMatched';
    if (st !== 'waiting' && !list.length) break;
  }
  return { intros: list, introNotice: list.length ? null : notice, introTotal: count('SELECT COUNT(*) n FROM intros WHERE a = ? OR b = ?', me.id, me.id) };
}

function bootstrap(me) {
  const blocked = db.prepare('SELECT target_id FROM blocks WHERE user_id = ?').all(me.id).map(r => r.target_id);
  const people = {}, matches = {}, messages = {};
  for (const m of db.prepare('SELECT * FROM matches WHERE a = ? OR b = ?').all(me.id, me.id)) {
    const other = m.a === me.id ? m.b : m.a;
    const u = getUser(other);
    if (!u) continue;
    people[other] = personJSON(u, me);
    const myRead = m.a === me.id ? m.read_a : m.read_b;
    const msgs = db.prepare('SELECT sender, text, at FROM messages WHERE a = ? AND b = ? ORDER BY id DESC LIMIT 200').all(m.a, m.b).reverse();
    messages[other] = msgs.map(x => ({ from: x.sender === me.id ? 'me' : 'them', text: unseal(x.text), at: x.at }));
    matches[other] = { at: m.created_at, unread: msgs.filter(x => x.sender !== me.id && x.at > myRead).length, seen: myRead > 0 };
  }
  for (const id of blocked) if (!people[id]) { const u = getUser(id); if (u) people[id] = personJSON(u, me); }
  return { user: meJSON(me), blocked, matches, messages, people: Object.values(people), ...myIntros(me) };
}

/* ---------------- 실시간 (Server-Sent Events) ---------------- */
const streams = new Map(); // userId -> Set(res)
function push(userId, event) {
  const set = streams.get(userId);
  if (!set) return;
  const data = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of set) res.write(data);
}
setInterval(() => { for (const set of streams.values()) for (const res of set) res.write(': ping\n\n'); }, 25e3).unref();

/* ---------------- 세션 ---------------- */
function isHttps(req) { return req.socket.encrypted || (TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https'); }
// 프록시 뒤에서는 X-Forwarded-For 의 맨 오른쪽 값(프록시가 직접 붙인 값)만 믿어요. 맨 왼쪽 값은 접속한 사람이 마음대로 넣을 수 있어요.
function clientIp(req) { return (TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean).pop()) || req.socket.remoteAddress || ''; }
function parseCookies(req) {
  const o = {};
  for (const part of String(req.headers.cookie || '').split(';')) { const i = part.indexOf('='); if (i > 0) o[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return o;
}
function logAccess(req, userId, kind) {
  db.prepare('INSERT INTO access_logs (user_id, ip, kind, at) VALUES (?, ?, ?, ?)').run(userId, clientIp(req), kind, now());
}
// 브라우저 정보에서 '아이폰 · Safari' 같은 기기 이름만 뽑아요 (전체 문자열은 저장하지 않아요)
function deviceLabel(req) {
  const ua = String(req.headers['user-agent'] || '');
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Macintosh|Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '알 수 없는 기기';
  const br = /SamsungBrowser/.test(ua) ? '삼성 인터넷' : /KAKAOTALK/i.test(ua) ? '카카오톡' : /NAVER/.test(ua) ? '네이버' : /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return br ? `${os} · ${br}` : os;
}
const maskIp = ip => { const v4 = /(\d+)\.(\d+)\.\d+\.\d+$/.exec(ip || ''); return v4 ? `${v4[1]}.${v4[2]}.*.*` : ip ? String(ip).split(':').slice(0, 3).join(':') + ':…' : ''; };
function startSession(req, res, userId) {
  logAccess(req, userId, 'login');
  const token = rid(32), t = now();
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, device, ip, last_used) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(sha(token), userId, t, t + SESSION_DAYS * 864e5, deviceLabel(req), clientIp(req), t);
  res.setHeader('Set-Cookie', `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_DAYS * 86400}${isHttps(req) ? '; Secure' : ''}`);
}
function endSession(req, res) {
  const t = parseCookies(req).sid;
  if (t) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(t));
  res.setHeader('Set-Cookie', `sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps(req) ? '; Secure' : ''}`);
}
function currentUser(req) {
  const t = parseCookies(req).sid;
  if (!t) return null;
  const h = sha(t), tn = now();
  const s = db.prepare('SELECT user_id, created_at, last_used FROM sessions WHERE token_hash = ? AND expires_at > ?').get(h, tn);
  if (!s) return null;
  if (tn - s.created_at > SESSION_MAX_DAYS * 864e5) { db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(h); return null; }
  // 쓰는 동안은 로그인이 이어져요 (한 시간에 한 번만 기록)
  if (!s.last_used || tn - s.last_used > 3600e3) {
    db.prepare('UPDATE sessions SET last_used = ?, ip = ?, expires_at = ? WHERE token_hash = ?')
      .run(tn, clientIp(req), Math.min(tn + SESSION_DAYS * 864e5, s.created_at + SESSION_MAX_DAYS * 864e5), h);
  }
  req.sessionHash = h;
  const u = getUser(s.user_id);
  if (u && (!u.last_seen || now() - u.last_seen > 60e3)) db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), u.id);
  return u || null;
}
function needUser(req) { const u = currentUser(req); if (!u) throw new HttpError(401, '다시 로그인해 주세요.'); return u; }

/* ---------------- 본인인증 결과 처리 ---------------- */
// 인증사에서 받은 정보 중 생년월일·성별만 쓰고, CI는 해시로만 보관해요. 이름·전화번호는 저장하지 않아요.
function afterIdentity(req, res, person) {
  const ciHash = hmac('ci:' + person.ci);
  if (db.prepare('SELECT 1 FROM banned WHERE ci_hash = ?').get(ciHash)) throw new HttpError(403, '이용이 제한된 계정이에요. 고객센터로 문의해 주세요.');
  const age = calcAge(person.birth);
  if (age === null) throw bad('생년월일을 확인할 수 없어요.');
  if (age < MIN_AGE) throw new HttpError(403, `만 ${MIN_AGE}세 이상만 이용할 수 있어요.`);
  const existing = db.prepare('SELECT * FROM users WHERE ci_hash = ?').get(ciHash);
  if (existing) {
    if (existing.banned) throw new HttpError(403, '이용이 제한된 계정이에요. 고객센터로 문의해 주세요.');
    startSession(req, res, existing.id);
    return { login: true };
  }
  const token = rid(24);
  db.prepare('INSERT INTO identities (token, ci_hash, birth, gender, expires_at) VALUES (?, ?, ?, ?, ?)').run(token, ciHash, person.birth, person.gender, now() + 60 * 60e3);
  return { login: false, token, birth: person.birth, gender: person.gender, age };
}

/* ---------------- 라우트 ---------------- */
const routes = [];
const route = (method, pattern, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn });

route('GET', '/api/config', () => ({
  mode: 'server', minAge: MIN_AGE, consentVersion: CONSENT_VERSION, legal: LEGAL,
  identity: ALLOW_DEV_IDENTITY ? { provider: 'dev' } : { provider: 'portone', storeId: env.PORTONE_STORE_ID, channelKey: env.PORTONE_CHANNEL_KEY },
  emailDev: !mailer.configured(env) && !PROD,
}));

// 휴대폰 본인인증 — PortOne: 서버가 인증 ID를 발급하고, 끝나면 서버가 PortOne에 결과를 직접 물어봐요
route('POST', '/api/identity/start', ({ req }) => {
  limit('id:' + clientIp(req), 20, 3600e3);
  const id = 'iv_' + rid(16);
  db.prepare('INSERT INTO identity_requests (id, created_at) VALUES (?, ?)').run(id, now());
  return { identityVerificationId: id };
});
route('POST', '/api/identity/complete', async ({ req, res, body }) => {
  limit('idc:' + clientIp(req), 20, 3600e3);
  const id = str(body.identityVerificationId, 64);
  const r = db.prepare('SELECT * FROM identity_requests WHERE id = ? AND used = 0').get(id);
  if (!r) throw bad('본인인증 요청을 찾을 수 없어요. 처음부터 다시 해 주세요.');
  db.prepare('UPDATE identity_requests SET used = 1 WHERE id = ?').run(id);
  const person = await identity.fetchPortone(env, id);
  return afterIdentity(req, res, person);
});
// 개발용 본인인증 — PortOne 키가 없을 때만 열려요
route('POST', '/api/identity/dev', ({ req, res, body }) => {
  if (!ALLOW_DEV_IDENTITY) throw new HttpError(404, '없는 주소예요.');
  limit('idd:' + clientIp(req), 60, 3600e3);
  const phone = String(body.phone || '').replace(/\D/g, '');
  if (!/^01[016789]\d{7,8}$/.test(phone)) throw bad('휴대폰 번호를 확인해 주세요.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body.birth || '')) throw bad('생년월일을 입력해 주세요.');
  if (!['F', 'M'].includes(body.gender)) throw bad('성별을 선택해 주세요.');
  if (str(body.name, 20).length < 2) throw bad('이름을 입력해 주세요.');
  return afterIdentity(req, res, { ci: 'dev:' + phone, birth: body.birth, gender: body.gender });
});

// 학교·회사 메일 인증
route('POST', '/api/email/send', async ({ req, body }) => {
  limit('em:' + clientIp(req), 8, 10 * 60e3);
  const e = emailError(body.email, body.status);
  if (e) throw bad(e);
  const email = String(body.email).trim(), domain = email.split('@')[1].toLowerCase();
  const code = String(crypto.randomInt(100000, 1000000)), ticket = rid(18);
  db.prepare('INSERT INTO email_codes (ticket, status, domain, code_hash, expires_at) VALUES (?, ?, ?, ?, ?)').run(ticket, body.status, domain, hmac('mail:' + ticket + code), now() + 10 * 60e3);
  if (mailer.configured(env)) await mailer.sendCode(env, email, code);
  else if (PROD) throw new HttpError(503, '지금은 메일을 보낼 수 없어요. 잠시 후 다시 시도해 주세요.');
  // 메일 주소는 저장하지 않아요 (발송에만 쓰고 버림)
  return { ticket, devCode: mailer.configured(env) ? undefined : code };
});
route('POST', '/api/email/confirm', ({ body }) => {
  const r = db.prepare('SELECT * FROM email_codes WHERE ticket = ? AND expires_at > ?').get(str(body.ticket, 40), now());
  if (!r) throw bad('인증번호가 만료됐어요. 다시 받아 주세요.');
  if (r.tries >= 5) throw bad('5번 틀렸어요. 메일을 다시 입력해서 새 인증번호를 받아 주세요.');
  if (hmac('mail:' + r.ticket + String(body.code || '')) !== r.code_hash) {
    db.prepare('UPDATE email_codes SET tries = tries + 1 WHERE ticket = ?').run(r.ticket);
    throw bad(r.tries + 1 >= 5 ? '5번 틀렸어요. 메일을 다시 입력해서 새 인증번호를 받아 주세요.' : `인증번호가 맞지 않아요. (${r.tries + 1}/5)`);
  }
  db.prepare('UPDATE email_codes SET verified = 1 WHERE ticket = ?').run(r.ticket);
  return { type: r.status, domain: r.domain, at: now() };
});
function takeEmailTicket(ticket, status) {
  if (!ticket) return null;
  const r = db.prepare('SELECT * FROM email_codes WHERE ticket = ? AND verified = 1').get(String(ticket));
  if (!r || r.status !== status) return null;
  db.prepare('DELETE FROM email_codes WHERE ticket = ?').run(r.ticket);
  return r;
}

// 이메일 인증번호 — 가입할 때 내 메일인지 확인, 비밀번호 찾기에 써요
// 계정이 있는지는 그 메일함을 가진 사람(인증번호를 맞힌 사람)에게만 알려 줘요
const LOGIN_EMAIL_RE = /^[^\s@"<>(),;:\\]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
const normEmail = e => String(e || '').trim().toLowerCase();
const emailHash = e => hmac('login-email:' + normEmail(e));
route('POST', '/api/auth/email/send', async ({ req, body }) => {
  const email = normEmail(body.email);
  if (email.length > 254 || !LOGIN_EMAIL_RE.test(email)) throw bad('이메일 주소를 확인해 주세요.');
  limit('le:' + clientIp(req), 30, 10 * 60e3);
  const eh = emailHash(email);
  limit('leh:' + eh, 3, 10 * 60e3); // 한 메일 주소로는 10분에 3번까지
  const code = String(crypto.randomInt(100000, 1000000)), ticket = rid(18);
  db.prepare('INSERT INTO login_codes (ticket, email_hash, email_enc, code_hash, expires_at) VALUES (?, ?, ?, ?, ?)').run(ticket, eh, seal(email), hmac('login:' + ticket + code), now() + 10 * 60e3);
  if (mailer.configured(env)) await mailer.sendLoginCode(env, email, code);
  else if (PROD) throw new HttpError(503, '지금은 메일을 보낼 수 없어요. 잠시 후 다시 시도해 주세요.');
  return { ticket, devCode: mailer.configured(env) ? undefined : code };
});
function checkLoginCode(ticket, code) {
  const r = db.prepare('SELECT * FROM login_codes WHERE ticket = ? AND expires_at > ?').get(str(ticket, 40), now());
  if (!r) throw bad('인증번호가 만료됐어요. 다시 받아 주세요.');
  if (r.tries >= 5) throw bad('5번 틀렸어요. 인증번호를 다시 받아 주세요.');
  if (hmac('login:' + r.ticket + String(code || '').trim()) !== r.code_hash) {
    db.prepare('UPDATE login_codes SET tries = tries + 1 WHERE ticket = ?').run(r.ticket);
    throw bad(r.tries + 1 >= 5 ? '5번 틀렸어요. 인증번호를 다시 받아 주세요.' : `인증번호가 맞지 않아요. (${r.tries + 1}/5)`);
  }
  return r;
}
const verifiedLoginTicket = t => (t ? db.prepare('SELECT * FROM login_codes WHERE ticket = ? AND verified = 1 AND expires_at > ?').get(String(t), now()) : null);
// 회원 비밀번호: 8자 이상, 영문과 숫자를 함께 (scrypt 해시로 저장)
function userPasswordError(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return '비밀번호는 8자 이상으로 정해 주세요.';
  if (pw.length > 64) return '비밀번호는 64자까지 쓸 수 있어요.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return '비밀번호에 영문과 숫자를 함께 넣어 주세요.';
  return '';
}
const USER_DUMMY_HASH = A.hashPassword('dummy-password-1');
// 이메일 + 비밀번호 로그인. 틀리면 이메일이 틀렸는지 비밀번호가 틀렸는지 알려 주지 않아요
route('POST', '/api/auth/login', ({ req, res, body }) => {
  const email = normEmail(body.email);
  // 틀린 횟수만 세요: 한 IP에서 15분에 20번, 한 이메일에 10번 틀리면 잠시 막혀요
  const keys = [['ul:' + clientIp(req), 20], ['ulh:' + emailHash(email), 10]];
  if (keys.some(([k, max]) => overLimit(k, max))) throw new HttpError(429, '로그인을 너무 많이 틀렸어요. 15분 뒤에 다시 시도하거나 비밀번호 찾기를 해 주세요.');
  const u = LOGIN_EMAIL_RE.test(email) ? db.prepare('SELECT * FROM users WHERE email_hash = ?').get(emailHash(email)) : null;
  const ok = A.checkPassword(String(body.password || '').slice(0, 64), u && u.pw_hash ? u.pw_hash : USER_DUMMY_HASH);
  if (!u || !u.pw_hash || !ok) {
    for (const [k, max] of keys) try { limit(k, max + 1, 15 * 60e3); } catch { /* 이미 막힘 */ }
    throw new HttpError(401, '이메일 또는 비밀번호가 맞지 않아요.');
  }
  if (u.banned) throw new HttpError(403, '이용이 제한된 계정이에요. 고객센터로 문의해 주세요.');
  startSession(req, res, u.id);
  return { login: true };
});
// 비밀번호 찾기: 메일로 받은 인증번호를 맞히면 새 비밀번호로 바꾸고, 다른 기기는 모두 로그아웃돼요
route('POST', '/api/auth/password/reset', ({ req, res, body }) => {
  const pe = userPasswordError(body.password); if (pe) throw bad(pe);
  const r = checkLoginCode(body.ticket, body.code);
  db.prepare('DELETE FROM login_codes WHERE ticket = ?').run(r.ticket);
  const u = db.prepare('SELECT * FROM users WHERE email_hash = ?').get(r.email_hash);
  if (!u) throw new HttpError(404, '이 이메일로 가입한 계정이 없어요. 회원가입을 해 주세요.');
  if (u.banned) throw new HttpError(403, '이용이 제한된 계정이에요. 고객센터로 문의해 주세요.');
  db.prepare('UPDATE users SET pw_hash = ?, updated_at = ? WHERE id = ?').run(A.hashPassword(body.password), now(), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
  buckets.delete('ulh:' + r.email_hash); // 틀려서 막혀 있던 로그인을 풀어요
  startSession(req, res, u.id);
  return { login: true };
});
// 가입·이메일 변경 전에 그 메일이 내 것인지 확인해요
route('POST', '/api/auth/email/verify', ({ body }) => {
  const r = checkLoginCode(body.ticket, body.code);
  if (db.prepare('SELECT 1 FROM users WHERE email_hash = ?').get(r.email_hash)) {
    db.prepare('DELETE FROM login_codes WHERE ticket = ?').run(r.ticket);
    throw new HttpError(409, '이미 가입한 이메일이에요. 이 이메일로 로그인해 주세요.');
  }
  db.prepare('UPDATE login_codes SET verified = 1, expires_at = ? WHERE ticket = ?').run(now() + 60 * 60e3, r.ticket);
  return { ticket: r.ticket };
});

// 가입 — 본인인증 표 + 프로필 + 동의 항목
const REQUIRED_CONSENTS = ['age', 'terms', 'privacy', 'sensitive'];
const OPTIONAL_CONSENTS = ['marketing', 'ads', 'nightAds'];
function recordConsents(userId, agree, items) {
  const ins = db.prepare('INSERT INTO consents (user_id, item, version, agreed, at) VALUES (?, ?, ?, ?, ?)');
  for (const k of items) ins.run(userId, k, CONSENT_VERSION, agree[k] ? 1 : 0, now());
}
route('POST', '/api/signup', ({ req, res, body }) => {
  limit('su:' + clientIp(req), 10, 3600e3);
  const idt = db.prepare('SELECT * FROM identities WHERE token = ? AND expires_at > ?').get(str(body.identityToken, 64), now());
  if (!idt) throw bad('본인인증이 만료됐어요. 다시 인증해 주세요.');
  const agree = body.agree || {};
  for (const k of REQUIRED_CONSENTS) if (!agree[k]) throw bad('필수 항목에 모두 동의해 주세요.');
  const p = body.profile || {};
  const o = cleanProfile(p);
  const photos = savePhotos(p.photos || []);
  const login = verifiedLoginTicket(body.loginTicket);
  if (!login) throw bad('로그인에 쓸 이메일 인증이 만료됐어요. 이메일을 다시 인증해 주세요.');
  const pwe = userPasswordError(body.password); if (pwe) throw bad(pwe);
  const pwHash = A.hashPassword(body.password);
  const mail = takeEmailTicket(body.emailTicket, o.status);
  const id = 'u_' + rid(12), t = now();
  tx(db, () => {
    if (db.prepare('SELECT 1 FROM users WHERE ci_hash = ?').get(idt.ci_hash)) throw new HttpError(409, '이미 가입한 분이에요. 로그인해 주세요.');
    if (db.prepare('SELECT 1 FROM users WHERE email_hash = ?').get(login.email_hash)) throw bad('이미 다른 계정에서 쓰는 이메일이에요. 다른 이메일을 인증해 주세요.');
    db.prepare(`INSERT INTO users (id, ci_hash, birth, gender, nickname, interested_in, region, status, field, job, height, interests, bio, prompt, details, photos,
      verified_type, org_domain, verified_at, same_org_ok, marketing, ads, night_ads, created_at, updated_at, last_seen)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, idt.ci_hash, idt.birth, idt.gender, o.nickname, o.interested_in, o.region, o.status, o.field, o.job, o.height, o.interests, o.bio, null, o.details, JSON.stringify(photos),
      mail ? mail.status : null, mail ? mail.domain : null, mail ? t : null, mail && body.sameOrgOk === true ? 1 : 0,
      agree.marketing ? 1 : 0, agree.ads ? 1 : 0, agree.ads && agree.nightAds ? 1 : 0, t, t, t);
    db.prepare('UPDATE users SET email_hash = ?, email_enc = ?, pw_hash = ? WHERE id = ?').run(login.email_hash, login.email_enc, pwHash, id);
    db.prepare('DELETE FROM login_codes WHERE ticket = ?').run(login.ticket);
    recordConsents(id, agree, [...REQUIRED_CONSENTS, ...OPTIONAL_CONSENTS]);
    db.prepare('DELETE FROM identities WHERE token = ?').run(idt.token);
  });
  startSession(req, res, id);
  return bootstrap(getUser(id));
});

route('POST', '/api/logout', ({ req, res }) => { endSession(req, res); return { ok: true }; });
// 로그인한 기기 보기 · 다른 기기 로그아웃
const sessionId = h => h.slice(0, 16);
route('GET', '/api/me/sessions', ({ req }) => {
  const me = needUser(req);
  return db.prepare('SELECT token_hash, device, ip, created_at, last_used FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY last_used DESC').all(me.id, now())
    .map(s => ({ id: sessionId(s.token_hash), device: s.device || '알 수 없는 기기', ip: maskIp(s.ip), createdAt: s.created_at, lastUsed: s.last_used || s.created_at, current: s.token_hash === req.sessionHash }));
});
route('DELETE', '/api/me/sessions/:id', ({ req, params }) => {
  const me = needUser(req);
  const s = db.prepare('SELECT token_hash FROM sessions WHERE user_id = ? AND substr(token_hash, 1, 16) = ?').get(me.id, String(params.id));
  if (!s) throw new HttpError(404, '이미 로그아웃된 기기예요.');
  if (s.token_hash === req.sessionHash) throw bad('지금 쓰는 기기는 설정의 로그아웃으로 나가 주세요.');
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(s.token_hash);
  return { ok: true };
});
route('POST', '/api/me/sessions/others', ({ req }) => {
  const me = needUser(req);
  const n = db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(me.id, req.sessionHash).changes;
  return { ok: true, n };
});
route('GET', '/api/me', ({ req }) => bootstrap(needUser(req)));

route('PATCH', '/api/me', ({ req, body }) => {
  const me = needUser(req);
  const p = { ...body, _status: body.status || me.status };
  const keys = ['nickname', 'interestedIn', 'status', 'field', 'job', 'region', 'height', 'interests', 'bio', 'prompt', 'details'].filter(k => k in body);
  const o = cleanProfile(Object.fromEntries([...keys.map(k => [k, p[k]]), ['_status', p._status]]), { partial: true });
  delete o._status;
  if ('status' in o && !('field' in o)) {
    const opts = o.status === 'student' ? SHARED.MAJOR_FIELDS : SHARED.JOB_FIELDS;
    if (!opts.includes(me.field)) throw bad('직종(전공 계열)을 선택해 주세요.');
  }
  if ('status' in o && o.status !== me.status) Object.assign(o, { verified_type: null, org_domain: null, verified_at: null }); // 신분이 바뀌면 인증도 다시
  if ('photos' in body) o.photos = JSON.stringify(savePhotos(body.photos, JSON.parse(me.photos)));
  if ('avoidKnown' in body) o.same_org_ok = body.avoidKnown ? 0 : 1;
  if ('prefs' in body) o.prefs = JSON.stringify(cleanPrefs(body.prefs));
  if ('introPause' in body) o.intro_pause = body.introPause ? 1 : 0;
  const consentChanges = {};
  for (const [k, col] of [['marketing', 'marketing'], ['ads', 'ads'], ['nightAds', 'night_ads']]) {
    if (k in body) { o[col] = body[k] ? 1 : 0; consentChanges[k] = !!body[k]; }
  }
  if ('ads' in body && !body.ads) { o.night_ads = 0; consentChanges.nightAds = false; }
  if (o.night_ads === 1 && !(o.ads ?? me.ads)) throw bad('광고성 정보 수신에 먼저 동의해 주세요.');
  if (!Object.keys(o).length) return bootstrap(me);
  o.updated_at = now();
  db.prepare(`UPDATE users SET ${Object.keys(o).map(k => k + ' = ?').join(', ')} WHERE id = ?`).run(...Object.values(o), me.id);
  if (Object.keys(consentChanges).length) recordConsents(me.id, consentChanges, Object.keys(consentChanges));
  return bootstrap(getUser(me.id));
});
route('POST', '/api/me/login-email', ({ req, body }) => {
  const me = needUser(req);
  const r = verifiedLoginTicket(body.ticket);
  if (!r) throw bad('이메일 인증이 만료됐어요. 다시 인증해 주세요.');
  if (db.prepare('SELECT 1 FROM users WHERE email_hash = ? AND id != ?').get(r.email_hash, me.id)) throw bad('이미 다른 계정에서 쓰는 이메일이에요.');
  db.prepare('UPDATE users SET email_hash = ?, email_enc = ?, updated_at = ? WHERE id = ?').run(r.email_hash, r.email_enc, now(), me.id);
  db.prepare('DELETE FROM login_codes WHERE ticket = ?').run(r.ticket);
  return bootstrap(getUser(me.id));
});
route('POST', '/api/me/password', ({ req, body }) => {
  const me = needUser(req);
  limit('up:' + me.id, 10, 15 * 60e3);
  if (me.pw_hash && !A.checkPassword(String(body.current || '').slice(0, 64), me.pw_hash)) throw bad('지금 비밀번호가 맞지 않아요.');
  const pe = userPasswordError(body.next); if (pe) throw bad(pe);
  db.prepare('UPDATE users SET pw_hash = ?, updated_at = ? WHERE id = ?').run(A.hashPassword(body.next), now(), me.id);
  // 비밀번호를 바꾸면 다른 기기는 모두 로그아웃돼요
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(me.id, req.sessionHash);
  return bootstrap(getUser(me.id));
});
route('POST', '/api/me/verify', ({ req, body }) => {
  const me = needUser(req);
  const mail = takeEmailTicket(body.emailTicket, me.status);
  if (!mail) throw bad('메일 인증을 다시 해 주세요.');
  db.prepare('UPDATE users SET verified_type = ?, org_domain = ?, verified_at = ?, same_org_ok = ?, updated_at = ? WHERE id = ?')
    .run(mail.status, mail.domain, now(), body.sameOrgOk === true ? 1 : 0, now(), me.id);
  return bootstrap(getUser(me.id));
});
// 탈퇴 — 프로필·사진·매칭·대화를 지워요. 신고 처리에 필요한 기록만 정해진 기간 보관해요(개인정보 처리방침 참고).
route('DELETE', '/api/me', ({ req, res }) => {
  const me = needUser(req);
  const others = db.prepare('SELECT a, b FROM matches WHERE a = ? OR b = ?').all(me.id, me.id).map(m => (m.a === me.id ? m.b : m.a));
  tx(db, () => {
    db.prepare('UPDATE reports SET reporter = NULL WHERE reporter = ?').run(me.id);
    db.prepare('UPDATE reports SET target = NULL WHERE target = ?').run(me.id);
    db.prepare('DELETE FROM messages WHERE a = ? OR b = ?').run(me.id, me.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(me.id);
  });
  for (const n of JSON.parse(me.photos)) fs.rm(path.join(UPLOAD_DIR, n), { force: true }, () => {});
  for (const o of others) push(o, { type: 'gone', id: me.id });
  endSession(req, res);
  return { ok: true };
});

// 소개에 답하기: 둘 다 '만나 볼게요'면 매칭돼요
route('POST', '/api/intros/:id', ({ req, params, body }) => {
  const me = needUser(req);
  limit('in:' + me.id, 60, 3600e3);
  const i = db.prepare('SELECT * FROM intros WHERE id = ? AND (a = ? OR b = ?)').get(params.id, me.id, me.id);
  if (!i) throw new HttpError(404, '소개를 찾을 수 없어요.');
  const mineA = i.a === me.id, otherId = mineA ? i.b : i.a, other = getUser(otherId);
  if (!other || blockedEither(me.id, otherId)) throw new HttpError(404, '소개를 찾을 수 없어요.');
  if (introStatus(i) !== 'waiting') throw new HttpError(409, '이미 끝난 소개예요.');
  if ((mineA ? i.ans_a : i.ans_b)) throw new HttpError(409, '이미 답했어요.');
  if (!['yes', 'no'].includes(body.answer)) throw bad('잘못된 요청이에요.');
  const reason = body.answer === 'no' && SHARED.INTRO_PASS_REASONS.includes(body.reason) ? body.reason : null;
  db.prepare(`UPDATE intros SET ${mineA ? 'ans_a = ?, reason_a = ?' : 'ans_b = ?, reason_b = ?'} WHERE id = ?`).run(body.answer, reason, i.id);
  const theirs = mineA ? i.ans_b : i.ans_a;
  let match = false;
  if (body.answer === 'yes' && theirs === 'yes' && !getMatch(me.id, otherId)) {
    const [a, b] = pair(me.id, otherId);
    db.prepare('INSERT INTO matches (a, b, created_at) VALUES (?, ?, ?)').run(a, b, now());
    push(otherId, { type: 'match', person: personJSON(me, other), at: now() });
    match = true;
  } else if (body.answer === 'no') push(otherId, { type: 'intro' });
  return { ...bootstrap(getUser(me.id)), match, person: match ? personJSON(other, me) : null };
});

// 매칭 · 대화
function needMatch(me, otherId) {
  const m = getMatch(me.id, otherId);
  if (!m || blockedEither(me.id, otherId) || !getUser(otherId)) throw new HttpError(404, '대화를 찾을 수 없어요.');
  return m;
}
route('POST', '/api/matches/:id/read', ({ req, params }) => {
  const me = needUser(req);
  const m = needMatch(me, params.id);
  db.prepare(`UPDATE matches SET ${m.a === me.id ? 'read_a' : 'read_b'} = ? WHERE a = ? AND b = ?`).run(now(), m.a, m.b);
  return { ok: true };
});
route('POST', '/api/matches/:id/messages', ({ req, params, body }) => {
  const me = needUser(req);
  limit('msg:' + me.id, 40, 60e3);
  const m = needMatch(me, params.id);
  const text = str(body.text, 500);
  if (!text) throw bad('메시지를 입력해 주세요.');
  const at = now();
  db.prepare('INSERT INTO messages (a, b, sender, text, at) VALUES (?, ?, ?, ?, ?)').run(m.a, m.b, me.id, seal(text), at);
  db.prepare(`UPDATE matches SET ${m.a === me.id ? 'read_a' : 'read_b'} = ? WHERE a = ? AND b = ?`).run(at, m.a, m.b);
  push(params.id, { type: 'message', with: me.id, message: { from: 'them', text, at } });
  return { message: { from: 'me', text, at } };
});
route('DELETE', '/api/matches/:id', ({ req, params }) => {
  const me = needUser(req);
  const m = getMatch(me.id, params.id);
  if (m) db.prepare('DELETE FROM matches WHERE a = ? AND b = ?').run(m.a, m.b);
  push(params.id, { type: 'gone', id: me.id });
  return { ok: true };
});

// 차단 · 신고
route('POST', '/api/blocks/:id', ({ req, params }) => {
  const me = needUser(req);
  if (!getUser(params.id) || params.id === me.id) throw new HttpError(404, '상대를 찾을 수 없어요.');
  db.prepare('INSERT OR IGNORE INTO blocks (user_id, target_id, at) VALUES (?, ?, ?)').run(me.id, params.id, now());
  push(params.id, { type: 'gone', id: me.id });
  return { ok: true };
});
route('DELETE', '/api/blocks/:id', ({ req, params }) => {
  const me = needUser(req);
  db.prepare('DELETE FROM blocks WHERE user_id = ? AND target_id = ?').run(me.id, params.id);
  return { ok: true };
});
const REPORT_REASONS = ['부적절한 사진', '돈을 요구하거나 사기로 의심돼요', '욕설·괴롭힘·성희롱', '미성년자로 보여요', '다른 사람을 사칭해요', '기타'];
route('POST', '/api/reports', ({ req, body }) => {
  const me = needUser(req);
  limit('rp:' + me.id, 20, 864e5);
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(str(body.target, 40));
  if (!target || target.id === me.id) throw new HttpError(404, '상대를 찾을 수 없어요.');
  if (!REPORT_REASONS.includes(body.reason)) throw bad('신고 사유를 선택해 주세요.');
  const [a, b] = pair(me.id, target.id);
  const msgs = db.prepare('SELECT sender, text, at FROM messages WHERE a = ? AND b = ? ORDER BY id DESC LIMIT 50').all(a, b).reverse()
    .map(x => ({ from: x.sender === me.id ? 'reporter' : 'target', text: unseal(x.text), at: x.at }));
  const snapshot = { profile: { nickname: target.nickname, bio: target.bio, job: target.job, photos: JSON.parse(target.photos) }, messages: msgs };
  db.prepare('INSERT INTO reports (reporter, target, target_ci_hash, reason, detail, snapshot, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(me.id, target.id, target.ci_hash, body.reason, str(body.detail, 500) ? seal(str(body.detail, 500)) : '', seal(JSON.stringify(snapshot)), now());
  db.prepare('INSERT OR IGNORE INTO blocks (user_id, target_id, at) VALUES (?, ?, ?)').run(me.id, target.id, now());
  push(target.id, { type: 'gone', id: me.id });
  return { ok: true };
});

// 운영자용 — 계정 로그인(아이디·비밀번호·2단계 인증)과 권한. 모든 조회·처리는 admin_logs 에 운영자와 함께 기록해요.
const ADMIN_HOURS = 12;
const adminCookie = (req, token, maxAge) => `asid=${token}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;
function adminLog(req, adminId, action, target) {
  db.prepare('INSERT INTO admin_logs (ip, action, target, at, admin_id) VALUES (?, ?, ?, ?, ?)').run(clientIp(req), action, target == null ? null : String(target), now(), adminId || null);
}
function currentAdmin(req) {
  const t = parseCookies(req).asid;
  if (!t) return null;
  const h = sha(t), tn = now();
  const s = db.prepare('SELECT admin_id, created_at, last_used FROM admin_sessions WHERE token_hash = ? AND expires_at > ?').get(h, tn);
  if (!s) return null;
  if (tn - (s.last_used || s.created_at) > ADMIN_IDLE_MIN * 60e3) { db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(h); return null; }
  if (!s.last_used || tn - s.last_used > 30e3) db.prepare('UPDATE admin_sessions SET last_used = ? WHERE token_hash = ?').run(tn, h);
  return db.prepare('SELECT * FROM admins WHERE id = ? AND disabled = 0').get(s.admin_id) || null;
}
function needAdmin(req, perm, action, target) {
  const a = currentAdmin(req);
  if (!a) throw new HttpError(401, '다시 로그인해 주세요.');
  if (perm && ADMIN_REQUIRE_TOTP && !a.totp_enabled) throw new HttpError(403, '회원 정보를 보려면 먼저 내 계정에서 2단계 인증을 켜 주세요.');
  if (perm && !A.can(a.role, perm)) throw new HttpError(403, '이 작업을 할 권한이 없어요.');
  if (action) adminLog(req, a.id, action, target);
  return a;
}
function startAdminSession(req, res, admin) {
  const token = rid(32);
  db.prepare('INSERT INTO admin_sessions (token_hash, admin_id, created_at, expires_at, last_used) VALUES (?, ?, ?, ?, ?)').run(sha(token), admin.id, now(), now() + ADMIN_HOURS * 3600e3, now());
  db.prepare('UPDATE admins SET last_login = ? WHERE id = ?').run(now(), admin.id);
  res.setHeader('Set-Cookie', adminCookie(req, token, ADMIN_HOURS * 3600));
}
const adminJSON = a => ({ id: a.id, username: a.username, role: a.role, roleLabel: A.ROLES[a.role].label, perms: A.ROLES[a.role].can, totp: !!a.totp_enabled, totpRequired: ADMIN_REQUIRE_TOTP });
const USERNAME_RE = /^[a-z0-9_.-]{3,20}$/;
const adminCount = () => db.prepare('SELECT COUNT(*) n FROM admins').get().n;
const ownerCount = () => db.prepare("SELECT COUNT(*) n FROM admins WHERE role = 'owner' AND disabled = 0").get().n;
const setupKeyOk = key => !!env.ADMIN_TOKEN && env.ADMIN_TOKEN.length >= 24 && crypto.timingSafeEqual(Buffer.from(sha(String(key || ''))), Buffer.from(sha(env.ADMIN_TOKEN)));

route('GET', '/api/admin/status', () => ({ needsSetup: adminCount() === 0, setupReady: !!env.ADMIN_TOKEN && env.ADMIN_TOKEN.length >= 24 }));
// 처음 한 번: 서버 설정의 ADMIN_TOKEN(설치 키)으로 최고 관리자 계정을 만들어요
route('POST', '/api/admin/setup', ({ req, res, body }) => {
  limit('as:' + clientIp(req), 10, 15 * 60e3);
  if (adminCount() > 0) throw new HttpError(409, '이미 운영자 계정이 있어요. 로그인해 주세요.');
  if (!setupKeyOk(body.setupKey)) throw new HttpError(403, '설치 키가 맞지 않아요. 서버 설정의 ADMIN_TOKEN 을 확인해 주세요.');
  const username = str(body.username, 20).toLowerCase();
  if (!USERNAME_RE.test(username)) throw bad('아이디는 영문 소문자·숫자·._- 로 3~20자예요.');
  const pe = A.passwordError(body.password, username); if (pe) throw bad(pe);
  const admin = { id: 'a_' + rid(9), username };
  db.prepare("INSERT INTO admins (id, username, pw_hash, role, created_at) VALUES (?, ?, ?, 'owner', ?)").run(admin.id, username, A.hashPassword(body.password), now());
  const row = db.prepare('SELECT * FROM admins WHERE id = ?').get(admin.id);
  startAdminSession(req, res, row);
  adminLog(req, row.id, 'setup', username);
  return adminJSON(row);
});
const DUMMY_HASH = A.hashPassword('dummy-password-0');
route('POST', '/api/admin/login', ({ req, res, body }) => {
  const ip = clientIp(req), username = str(body.username, 20).toLowerCase();
  limit('al:' + ip, 20, 15 * 60e3);
  limit('alu:' + username, 10, 15 * 60e3);
  const a = db.prepare('SELECT * FROM admins WHERE username = ?').get(username);
  const pwOk = A.checkPassword(String(body.password || ''), a ? a.pw_hash : DUMMY_HASH);
  if (!a || !pwOk || a.disabled) {
    adminLog(req, a ? a.id : null, 'login.fail', username);
    throw new HttpError(401, a && a.disabled && pwOk ? '사용이 중지된 계정이에요.' : '아이디 또는 비밀번호가 맞지 않아요.');
  }
  if (a.totp_enabled) {
    if (!body.otp) return { needOtp: true };
    const step = A.checkTotp(a.totp_secret, body.otp, a.totp_last);
    if (step === null) { adminLog(req, a.id, 'login.fail', username + ' (인증번호)'); throw new HttpError(401, '인증번호가 맞지 않아요. 앱에 보이는 6자리를 다시 입력해 주세요.'); }
    db.prepare('UPDATE admins SET totp_last = ? WHERE id = ?').run(step, a.id);
  }
  startAdminSession(req, res, a);
  adminLog(req, a.id, 'login');
  return adminJSON(a);
});
route('POST', '/api/admin/logout', ({ req, res }) => {
  const t = parseCookies(req).asid;
  if (t) db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(sha(t));
  res.setHeader('Set-Cookie', adminCookie(req, '', 0));
  return { ok: true };
});
route('GET', '/api/admin/me', ({ req }) => adminJSON(needAdmin(req)));
route('POST', '/api/admin/me/password', ({ req, body }) => {
  const a = needAdmin(req);
  limit('ap:' + a.id, 10, 15 * 60e3);
  if (!A.checkPassword(String(body.current || ''), a.pw_hash)) throw bad('지금 비밀번호가 맞지 않아요.');
  const pe = A.passwordError(body.next, a.username); if (pe) throw bad(pe);
  db.prepare('UPDATE admins SET pw_hash = ? WHERE id = ?').run(A.hashPassword(body.next), a.id);
  db.prepare('DELETE FROM admin_sessions WHERE admin_id = ? AND token_hash != ?').run(a.id, sha(parseCookies(req).asid));
  adminLog(req, a.id, 'me.password');
  return { ok: true };
});
route('POST', '/api/admin/me/totp/start', ({ req }) => {
  const a = needAdmin(req);
  if (a.totp_enabled) throw bad('이미 2단계 인증을 쓰고 있어요.');
  const secret = A.newTotpSecret();
  db.prepare('UPDATE admins SET totp_secret = ? WHERE id = ?').run(secret, a.id);
  return { secret, uri: A.otpauthUri(secret, a.username) };
});
route('POST', '/api/admin/me/totp/enable', ({ req, body }) => {
  const a = needAdmin(req);
  limit('at:' + a.id, 10, 15 * 60e3);
  const step = A.checkTotp(a.totp_secret, body.code, null);
  if (step === null) throw bad('인증번호가 맞지 않아요. 앱에 보이는 6자리를 입력해 주세요.');
  db.prepare('UPDATE admins SET totp_enabled = 1, totp_last = ? WHERE id = ?').run(step, a.id);
  adminLog(req, a.id, 'me.totp.on');
  return { ok: true };
});
route('POST', '/api/admin/me/totp/disable', ({ req, body }) => {
  const a = needAdmin(req);
  limit('ap:' + a.id, 10, 15 * 60e3);
  if (!A.checkPassword(String(body.password || ''), a.pw_hash)) throw bad('비밀번호가 맞지 않아요.');
  db.prepare('UPDATE admins SET totp_enabled = 0, totp_secret = NULL, totp_last = NULL WHERE id = ?').run(a.id);
  adminLog(req, a.id, 'me.totp.off');
  return { ok: true };
});
// 운영자 계정 관리 (최고 관리자만)
const accountJSON = a => ({ id: a.id, username: a.username, role: a.role, roleLabel: A.ROLES[a.role].label, totp: !!a.totp_enabled, disabled: !!a.disabled, createdAt: a.created_at, lastLogin: a.last_login });
route('GET', '/api/admin/accounts', ({ req }) => {
  needAdmin(req, 'accounts');
  return db.prepare('SELECT * FROM admins ORDER BY created_at').all().map(accountJSON);
});
route('POST', '/api/admin/accounts', ({ req, body }) => {
  const me = needAdmin(req, 'accounts');
  const username = str(body.username, 20).toLowerCase();
  if (!USERNAME_RE.test(username)) throw bad('아이디는 영문 소문자·숫자·._- 로 3~20자예요.');
  if (!A.ROLES[body.role]) throw bad('권한을 골라 주세요.');
  const pe = A.passwordError(body.password, username); if (pe) throw bad(pe);
  if (db.prepare('SELECT 1 FROM admins WHERE username = ?').get(username)) throw bad('이미 있는 아이디예요.');
  const id = 'a_' + rid(9);
  db.prepare('INSERT INTO admins (id, username, pw_hash, role, created_at) VALUES (?, ?, ?, ?, ?)').run(id, username, A.hashPassword(body.password), body.role, now());
  adminLog(req, me.id, 'accounts.create', `${username} (${A.ROLES[body.role].label})`);
  return accountJSON(db.prepare('SELECT * FROM admins WHERE id = ?').get(id));
});
route('PATCH', '/api/admin/accounts/:id', ({ req, params, body }) => {
  const me = needAdmin(req, 'accounts');
  const a = db.prepare('SELECT * FROM admins WHERE id = ?').get(params.id);
  if (!a) throw new HttpError(404, '계정을 찾을 수 없어요.');
  if (a.id === me.id && (body.role !== undefined || body.disabled !== undefined)) throw bad('내 계정의 권한이나 사용 여부는 바꿀 수 없어요.');
  const changes = [];
  tx(db, () => {
    if (body.role !== undefined) {
      if (!A.ROLES[body.role]) throw bad('권한을 골라 주세요.');
      db.prepare('UPDATE admins SET role = ? WHERE id = ?').run(body.role, a.id); changes.push('권한 ' + A.ROLES[body.role].label);
    }
    if (body.disabled !== undefined) {
      db.prepare('UPDATE admins SET disabled = ? WHERE id = ?').run(body.disabled ? 1 : 0, a.id); changes.push(body.disabled ? '사용 중지' : '다시 사용');
      if (body.disabled) db.prepare('DELETE FROM admin_sessions WHERE admin_id = ?').run(a.id);
    }
    if (body.password !== undefined) {
      const pe = A.passwordError(body.password, a.username); if (pe) throw bad(pe);
      db.prepare('UPDATE admins SET pw_hash = ?, totp_enabled = 0, totp_secret = NULL, totp_last = NULL WHERE id = ?').run(A.hashPassword(body.password), a.id);
      db.prepare('DELETE FROM admin_sessions WHERE admin_id = ?').run(a.id); changes.push('비밀번호 초기화');
    }
    if (ownerCount() === 0) throw bad('최고 관리자가 최소 한 명은 있어야 해요.');
  });
  adminLog(req, me.id, 'accounts.update', `${a.username}: ${changes.join(', ')}`);
  return accountJSON(db.prepare('SELECT * FROM admins WHERE id = ?').get(a.id));
});
route('DELETE', '/api/admin/accounts/:id', ({ req, params }) => {
  const me = needAdmin(req, 'accounts');
  const a = db.prepare('SELECT * FROM admins WHERE id = ?').get(params.id);
  if (!a) throw new HttpError(404, '계정을 찾을 수 없어요.');
  if (a.id === me.id) throw bad('내 계정은 지울 수 없어요.');
  tx(db, () => {
    db.prepare('DELETE FROM admins WHERE id = ?').run(a.id);
    if (ownerCount() === 0) throw bad('최고 관리자가 최소 한 명은 있어야 해요.');
  });
  adminLog(req, me.id, 'accounts.delete', a.username);
  return { ok: true };
});
const DAY = 864e5;
const startOfDay = t => { const d = new Date(t + 9 * 3600e3); d.setUTCHours(0, 0, 0, 0); return d.getTime() - 9 * 3600e3; }; // 한국 시간 기준
const count = (sql, ...a) => db.prepare(sql).get(...a).n;
function adminUserRow(u) {
  return {
    id: u.id, name: u.nickname, age: calcAge(u.birth), gender: u.gender, region: u.region, status: u.status, field: u.field, job: u.job,
    verified: u.verified_type || null, banned: !!u.banned, photos: JSON.parse(u.photos).length, hue: hue(u.id),
    joinedAt: u.created_at, lastSeen: u.last_seen, reports: u.reports ?? 0,
  };
}
route('GET', '/api/admin/stats', ({ req }) => {
  needAdmin(req, 'view', 'stats');
  const t = now(), today = startOfDay(t);
  const signups = [];
  for (let i = 13; i >= 0; i--) {
    const s0 = today - i * DAY;
    signups.push({ day: s0, n: count('SELECT COUNT(*) n FROM users WHERE created_at >= ? AND created_at < ?', s0, s0 + DAY) });
  }
  const group = col => Object.fromEntries(db.prepare(`SELECT ${col} k, COUNT(*) n FROM users WHERE banned = 0 GROUP BY ${col}`).all().map(r => [r.k, r.n]));
  return {
    users: count('SELECT COUNT(*) n FROM users WHERE banned = 0'),
    banned: count('SELECT COUNT(*) n FROM banned'),
    today: count('SELECT COUNT(*) n FROM users WHERE created_at >= ?', today),
    week: count('SELECT COUNT(*) n FROM users WHERE created_at >= ?', t - 7 * DAY),
    active: count('SELECT COUNT(*) n FROM users WHERE banned = 0 AND last_seen >= ?', t - DAY),
    online: streams.size,
    matches: count('SELECT COUNT(*) n FROM matches'),
    matchesToday: count('SELECT COUNT(*) n FROM matches WHERE created_at >= ?', today),
    messagesToday: count('SELECT COUNT(*) n FROM messages WHERE at >= ?', today),
    intros: count('SELECT COUNT(*) n FROM intros'),
    introsToday: count('SELECT COUNT(*) n FROM intros WHERE created_at >= ?', today),
    introsWaiting: count(`SELECT COUNT(*) n FROM intros WHERE ${OPEN_INTRO_SQL}`, t),
    introsMatched: count("SELECT COUNT(*) n FROM intros WHERE ans_a = 'yes' AND ans_b = 'yes'"),
    openReports: count("SELECT COUNT(*) n FROM reports WHERE status = 'open'"),
    verified: count('SELECT COUNT(*) n FROM users WHERE banned = 0 AND verified_type IS NOT NULL'),
    gender: group('gender'), status: group('status'), signups,
  };
});
route('GET', '/api/admin/users', ({ req, url }) => {
  needAdmin(req, 'view', 'users.list', url.searchParams.get('q') || null);
  const q = str(url.searchParams.get('q'), 40), f = url.searchParams.get('filter') || 'all';
  const where = ['1=1'], args = [];
  if (q) { where.push('(u.nickname LIKE ? OR u.id = ? OR u.job LIKE ? OR u.region LIKE ?)'); args.push(`%${q}%`, q, `%${q}%`, `%${q}%`); }
  if (f === 'banned') where.push('u.banned = 1');
  else if (f === 'verified') where.push('u.verified_type IS NOT NULL AND u.banned = 0');
  else if (f === 'reported') where.push('(SELECT COUNT(*) FROM reports r WHERE r.target = u.id) > 0');
  else if (f === 'active') where.push('u.banned = 0');
  const rows = db.prepare(`SELECT u.*, (SELECT COUNT(*) FROM reports r WHERE r.target = u.id) reports FROM users u WHERE ${where.join(' AND ')} ORDER BY u.created_at DESC LIMIT 200`).all(...args);
  return rows.map(adminUserRow);
});
route('GET', '/api/admin/users/:id', ({ req, params }) => {
  needAdmin(req, 'view', 'users.view', params.id);
  const u = db.prepare('SELECT u.*, (SELECT COUNT(*) FROM reports r WHERE r.target = u.id) reports FROM users u WHERE u.id = ?').get(params.id);
  if (!u) throw new HttpError(404, '회원을 찾을 수 없어요.');
  const nick = id => (db.prepare('SELECT nickname FROM users WHERE id = ?').get(id) || {}).nickname || '(탈퇴)';
  return {
    ...adminUserRow(u),
    interestedIn: u.interested_in, height: u.height, interests: JSON.parse(u.interests), bio: u.bio, prompt: u.prompt || '', details: parseDetails(u),
    photoFiles: JSON.parse(u.photos), orgDomain: u.org_domain, sameOrgOk: u.same_org_ok, verifiedAt: u.verified_at,
    marketing: !!u.marketing, ads: !!u.ads, nightAds: !!u.night_ads, prefs: parsePrefs(u), introPause: !!u.intro_pause,
    counts: {
      intros: count('SELECT COUNT(*) n FROM intros WHERE a = ? OR b = ?', u.id, u.id),
      introsYes: count("SELECT COUNT(*) n FROM intros WHERE (a = ? AND ans_a = 'yes') OR (b = ? AND ans_b = 'yes')", u.id, u.id),
      matches: count('SELECT COUNT(*) n FROM matches WHERE a = ? OR b = ?', u.id, u.id),
      messages: count('SELECT COUNT(*) n FROM messages WHERE sender = ?', u.id),
      blockedBy: count('SELECT COUNT(*) n FROM blocks WHERE target_id = ?', u.id),
    },
    reportsGot: db.prepare('SELECT id, reporter, reason, detail, status, at FROM reports WHERE target = ? ORDER BY id DESC LIMIT 50').all(u.id).map(r => ({ ...r, detail: unseal(r.detail), reporterName: r.reporter ? nick(r.reporter) : '(탈퇴)' })),
    reportsMade: db.prepare('SELECT id, target, reason, status, at FROM reports WHERE reporter = ? ORDER BY id DESC LIMIT 50').all(u.id).map(r => ({ ...r, targetName: r.target ? nick(r.target) : '(탈퇴)' })),
    consents: db.prepare('SELECT item, version, agreed, at FROM consents WHERE user_id = ? ORDER BY id DESC LIMIT 30').all(u.id),
    access: db.prepare('SELECT ip, kind, at FROM access_logs WHERE user_id = ? ORDER BY at DESC LIMIT 10').all(u.id),
  };
});
function banUser(u, reason) {
  tx(db, () => {
    if (u.ci_hash) db.prepare('INSERT OR REPLACE INTO banned (ci_hash, reason, at) VALUES (?, ?, ?)').run(u.ci_hash, reason, now());
    db.prepare('UPDATE users SET banned = 1 WHERE id = ?').run(u.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    db.prepare("UPDATE reports SET status = 'banned', handled_at = ? WHERE target = ? AND status = 'open'").run(now(), u.id);
  });
  for (const res of streams.get(u.id) || []) res.end();
  for (const m of db.prepare('SELECT a, b FROM matches WHERE a = ? OR b = ?').all(u.id, u.id)) push(m.a === u.id ? m.b : m.a, { type: 'gone', id: u.id });
}
route('POST', '/api/admin/users/:id/ban', ({ req, params, body }) => {
  needAdmin(req, 'act', 'users.ban', params.id);
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(params.id);
  if (!u) throw new HttpError(404, '회원을 찾을 수 없어요.');
  banUser(u, str(body.reason, 200) || '운영 정책 위반');
  return { ok: true };
});
route('POST', '/api/admin/users/:id/unban', ({ req, params }) => {
  needAdmin(req, 'act', 'users.unban', params.id);
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(params.id);
  if (!u) throw new HttpError(404, '회원을 찾을 수 없어요.');
  tx(db, () => {
    if (u.ci_hash) db.prepare('DELETE FROM banned WHERE ci_hash = ?').run(u.ci_hash);
    db.prepare('UPDATE users SET banned = 0 WHERE id = ?').run(u.id);
  });
  return { ok: true };
});
route('GET', '/api/admin/photos/:file', ({ req, res, params }) => {
  needAdmin(req, 'photos', 'photos.view', params.file);
  if (!/^[A-Za-z0-9_-]+\.jpg$/.test(params.file)) throw new HttpError(404, '사진이 없어요.');
  const f = path.join(UPLOAD_DIR, params.file);
  if (!fs.existsSync(f)) throw new HttpError(404, '사진이 없어요.');
  return { data: 'data:image/jpeg;base64,' + fs.readFileSync(f).toString('base64') };
});
// 대화 내용은 신고를 처리할 권한(act)이 있는 운영자에게만 보여요
function reportSnapshot(r, canAct) {
  let snap; try { snap = JSON.parse(unseal(r.snapshot)); } catch { snap = { profile: {}, messages: [] }; }
  if (!canAct) { snap.messages = []; snap.hidden = true; }
  return snap;
}
route('GET', '/api/admin/reports', ({ req, url }) => {
  const st = url.searchParams.get('status') || 'open';
  const admin = needAdmin(req, 'view', 'reports.list', st), canAct = A.can(admin.role, 'act');
  const nick = id => (id && (db.prepare('SELECT nickname FROM users WHERE id = ?').get(id) || {}).nickname) || '(탈퇴)';
  const sql = st === 'all' ? 'SELECT * FROM reports ORDER BY id DESC LIMIT 200' : 'SELECT * FROM reports WHERE status = ? ORDER BY id DESC LIMIT 200';
  return db.prepare(sql).all(...(st === 'all' ? [] : [st])).map(r => ({
    id: r.id, target: r.target, targetName: nick(r.target), reporter: r.reporter, reporterName: nick(r.reporter),
    reason: r.reason, detail: unseal(r.detail), snapshot: reportSnapshot(r, canAct), status: r.status, at: r.at, handledAt: r.handled_at,
    targetReports: r.target_ci_hash ? count('SELECT COUNT(*) n FROM reports WHERE target_ci_hash = ?', r.target_ci_hash) : 1,
  }));
});
route('POST', '/api/admin/reports/:id', ({ req, params, body }) => {
  needAdmin(req, 'act', 'reports.' + (body.action === 'ban' ? 'ban' : 'dismiss'), params.id);
  const r = db.prepare('SELECT * FROM reports WHERE id = ?').get(+params.id);
  if (!r) throw new HttpError(404, '신고를 찾을 수 없어요.');
  if (body.action === 'ban') {
    const u = r.target && db.prepare('SELECT * FROM users WHERE id = ?').get(r.target);
    const reason = str(body.reason, 200) || r.reason;
    if (u) banUser(u, reason);
    tx(db, () => {
      db.prepare('INSERT OR REPLACE INTO banned (ci_hash, reason, at) VALUES (?, ?, ?)').run(r.target_ci_hash, reason, now());
      db.prepare("UPDATE reports SET status = 'banned', handled_at = ? WHERE target_ci_hash = ? AND status = 'open'").run(now(), r.target_ci_hash);
    });
  } else db.prepare("UPDATE reports SET status = 'dismissed', handled_at = ? WHERE id = ?").run(now(), r.id);
  return { ok: true };
});
/* ---------------- 운영자: 소개(매칭) ---------------- */
const adminIntroRow = u => ({ ...adminUserRow(u), interestedIn: u.interested_in, prefs: parsePrefs(u), interests: JSON.parse(u.interests), details: parseDetails(u), bio: u.bio });
// 소개를 기다리는 사람: 이용 중, 쉬기 아님, 답을 기다리는 소개가 없음. 오래 기다린 사람부터
route('GET', '/api/admin/match/queue', ({ req }) => {
  needAdmin(req, 'view', 'match.queue');
  const t = now(), busy = new Set();
  for (const r of db.prepare(`SELECT a, b FROM intros WHERE ${OPEN_INTRO_SQL}`).all(t)) { busy.add(r.a); busy.add(r.b); }
  const rows = db.prepare(`SELECT u.*, (SELECT MAX(created_at) FROM intros i WHERE i.a = u.id OR i.b = u.id) last_intro,
    (SELECT COUNT(*) FROM intros i WHERE i.a = u.id OR i.b = u.id) intro_n FROM users u WHERE u.banned = 0`).all();
  const queue = rows.filter(u => !u.intro_pause && !busy.has(u.id))
    .map(u => ({ ...adminIntroRow(u), waitingSince: u.last_intro || u.created_at, introN: u.intro_n }))
    .sort((x, y) => x.waitingSince - y.waitingSince);
  const gender = queue.reduce((o, u) => ((o[u.gender] = (o[u.gender] || 0) + 1), o), {});
  return { queue, gender, open: busy.size / 2 | 0, paused: rows.filter(u => u.intro_pause).length };
});
// 한 사람에게 어울리는 후보: 서로 원하는 성별·나이, 차단·이전 소개·매칭 없음, 같은 소속은 둘 다 괜찮을 때만
route('GET', '/api/admin/match/candidates/:id', ({ req, params }) => {
  needAdmin(req, 'view', 'match.candidates', params.id);
  const me = getUser(params.id);
  if (!me) throw new HttpError(404, '회원을 찾을 수 없어요.');
  const t = now(), busy = new Set();
  for (const r of db.prepare(`SELECT a, b FROM intros WHERE ${OPEN_INTRO_SQL}`).all(t)) { busy.add(r.a); busy.add(r.b); }
  const mp = parsePrefs(me), mAge = calcAge(me.birth), list = [];
  for (const u of db.prepare(`SELECT * FROM users u WHERE u.id != ? AND u.banned = 0
      AND NOT EXISTS (SELECT 1 FROM blocks k WHERE (k.user_id = ? AND k.target_id = u.id) OR (k.user_id = u.id AND k.target_id = ?))
      AND NOT EXISTS (SELECT 1 FROM intros i WHERE (i.a = ? AND i.b = u.id) OR (i.b = ? AND i.a = u.id))
      AND NOT EXISTS (SELECT 1 FROM matches m WHERE (m.a = ? AND m.b = u.id) OR (m.b = ? AND m.a = u.id))`).all(me.id, me.id, me.id, me.id, me.id, me.id, me.id)) {
    if (!prefOk(me, u)) continue;
    if (me.org_domain && u.org_domain === me.org_domain && !(me.same_org_ok === 1 && u.same_org_ok === 1)) continue;
    const up = parsePrefs(u), uAge = calcAge(u.birth);
    if (uAge < mp.ageMin || uAge > mp.ageMax || mAge < up.ageMin || mAge > up.ageMax) continue;
    const m = SHARED.introMatch(shape(me), shape(u));
    const km = distKm(me.region, u.region);
    if (km != null && km > Math.min(mp.maxDist, up.maxDist) && Math.min(mp.maxDist, up.maxDist) < 500) m.warn.push('원하는 거리보다 멀어요');
    list.push({ ...adminIntroRow(u), score: m.score, good: m.good, warn: m.warn, busy: busy.has(u.id) || !!u.intro_pause, paused: !!u.intro_pause,
      note: SHARED.suggestIntroNote(shape(me), shape(u)) });
  }
  list.sort((x, y) => x.busy - y.busy || y.score - x.score);
  return { person: { ...adminIntroRow(me), busy: busy.has(me.id) }, candidates: list.slice(0, 30) };
});
route('POST', '/api/admin/intros', ({ req, body }) => {
  const admin = needAdmin(req, 'act');
  const x = getUser(str(body.a, 40)), y = getUser(str(body.b, 40));
  if (!x || !y || x.id === y.id) throw new HttpError(404, '회원을 찾을 수 없어요.');
  if (!prefOk(x, y)) throw bad('서로 원하는 상대의 성별이 맞지 않아요.');
  if (blockedEither(x.id, y.id) || getMatch(x.id, y.id)) throw bad('이미 매칭됐거나 차단한 사이예요.');
  if (db.prepare('SELECT 1 FROM intros WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)').get(x.id, y.id, y.id, x.id)) throw bad('이미 서로 소개한 적이 있어요.');
  if (openIntroOf(x.id) || openIntroOf(y.id)) throw new HttpError(409, '둘 중 한 명이 이미 답을 기다리는 소개가 있어요.');
  const note = str(body.note, 200);
  if (note.length < 5) throw bad('운영자 한마디를 5자 이상 써 주세요.');
  const id = 'i_' + rid(9), t = now();
  db.prepare('INSERT INTO intros (id, a, b, note, created_at, expires_at, admin_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, x.id, y.id, note, t, t + SHARED.INTRO_DAYS * DAY, admin.id);
  adminLog(req, admin.id, 'intros.create', `${x.id} ↔ ${y.id}`);
  push(x.id, { type: 'intro' }); push(y.id, { type: 'intro' });
  return { id };
});
route('GET', '/api/admin/intros', ({ req }) => {
  needAdmin(req, 'view', 'intros.list');
  const nick = id => (db.prepare('SELECT nickname FROM users WHERE id = ?').get(id) || {}).nickname || '(탈퇴)';
  const t = now();
  return db.prepare('SELECT i.*, ad.username admin FROM intros i LEFT JOIN admins ad ON ad.id = i.admin_id ORDER BY i.created_at DESC LIMIT 200').all().map(i => ({
    id: i.id, a: i.a, b: i.b, aName: nick(i.a), bName: nick(i.b), note: i.note, ansA: i.ans_a, ansB: i.ans_b, reasonA: i.reason_a, reasonB: i.reason_b,
    at: i.created_at, expiresAt: i.expires_at, status: introStatus(i, t), admin: i.admin,
  }));
});
route('GET', '/api/admin/logs', ({ req }) => {
  needAdmin(req, 'logs');
  return db.prepare('SELECT l.ip, l.action, l.target, l.at, a.username admin FROM admin_logs l LEFT JOIN admins a ON a.id = l.admin_id ORDER BY l.id DESC LIMIT 300').all();
});

/* ---------------- HTTP 서버 ---------------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.md': 'text/plain; charset=utf-8', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
function securityHeaders(req, res) {
  if (isHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');
  // PortOne 본인인증 창(팝업·iframe)은 인증사 도메인에서 열려서 frame-src 를 https: 로 열어 둬요
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://cdn.portone.io; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://*.portone.io; frame-src https:; form-action 'self' https:; base-uri 'none'; object-src 'none'; frame-ancestors 'none'");
}
function sendJSON(res, status, obj) {
  const s = JSON.stringify(obj ?? {});
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(s);
}
function readBody(req, max = 6 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > max) { reject(new HttpError(413, '보내는 내용이 너무 커요. 사진 크기를 줄여 주세요.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(bad('요청 형식이 올바르지 않아요.')); }
    });
    req.on('error', reject);
  });
}
function serveStatic(req, res, pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { res.writeHead(400); return res.end(); }
  let file = path.normalize(path.join(SITE_DIR, decoded));
  if (file !== SITE_DIR && !file.startsWith(SITE_DIR + path.sep)) { res.writeHead(403); return res.end(); }
  if (pathname === '/' || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(SITE_DIR, 'index.html');
  const ext = path.extname(file);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' || file.endsWith('sw.js') ? 'no-cache' : 'public, max-age=300' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  securityHeaders(req, res);
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (!p.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
      return serveStatic(req, res, p);
    }
    // 다른 사이트에서 보낸 요청 막기 (CSRF)
    if (req.method !== 'GET') {
      const origin = req.headers.origin;
      let originHost = null;
      if (origin) { try { originHost = new URL(origin).host; } catch {} }
      if (origin && originHost !== req.headers.host) throw new HttpError(403, '허용되지 않은 요청이에요.');
      if (!String(req.headers['content-type'] || '').startsWith('application/json') && req.method !== 'DELETE') throw bad('요청 형식이 올바르지 않아요.');
    }
    // 사진은 로그인한 사람만 볼 수 있어요
    const ph = /^\/api\/photos\/([A-Za-z0-9_-]+\.jpg)$/.exec(p);
    if (ph && req.method === 'GET') {
      needUser(req);
      const f = path.join(UPLOAD_DIR, ph[1]);
      if (!fs.existsSync(f)) throw new HttpError(404, '사진이 없어요.');
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' });
      return fs.createReadStream(f).pipe(res);
    }
    if (p === '/api/events' && req.method === 'GET') {
      const me = needUser(req);
      if ((streams.get(me.id)?.size || 0) >= 5) throw new HttpError(429, '열린 창이 너무 많아요. 다른 창을 닫고 다시 시도해 주세요.');
      logAccess(req, me.id, 'connect');
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write('retry: 3000\n\n');
      if (!streams.has(me.id)) streams.set(me.id, new Set());
      streams.get(me.id).add(res);
      req.on('close', () => { const s = streams.get(me.id); if (s) { s.delete(res); if (!s.size) streams.delete(me.id); } });
      return;
    }
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = r.re.exec(p);
      if (!m) continue;
      const body = req.method === 'GET' ? {} : await readBody(req);
      const out = await r.fn({ req, res, body, url, params: m.groups || {} });
      return sendJSON(res, 200, out);
    }
    throw new HttpError(404, '없는 주소예요.');
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    if (res.headersSent) return res.end();
    sendJSON(res, e.status || 500, { error: e instanceof HttpError ? e.message : '서버에 문제가 생겼어요. 잠시 후 다시 시도해 주세요.' });
  }
});

if (require.main === module) {
  // 개발 모드에서 설치 키를 정하지 않았으면, 첫 운영자 계정을 만들 수 있게 이번 실행용 키를 만들어 보여 줘요
  if (!PROD && !(env.ADMIN_TOKEN && env.ADMIN_TOKEN.length >= 24) && adminCount() === 0) env.ADMIN_TOKEN = rid(18);
  server.listen(PORT, HOST, () => {
    const lan = Object.values(require('node:os').networkInterfaces()).flat()
      .filter(n => n && n.family === 'IPv4' && !n.internal).map(n => `http://${n.address}:${PORT}`);
    console.log(`\n  루담 서버가 켜졌어요 → http://localhost:${PORT}`);
    if (!PROD && lan.length && !HOST) console.log(`  같은 와이파이의 휴대폰에서는 → ${lan.join('  또는  ')}`);
    console.log(`  운영자 페이지 → http://localhost:${PORT}/admin.html`);
    if (!PROD && adminCount() === 0) console.log(`  운영자 설치 키(처음 계정 만들 때 한 번만) → ${env.ADMIN_TOKEN}`);
    console.log(`  본인인증: ${ALLOW_DEV_IDENTITY ? '개발용(실제 인증 아님)' : 'PortOne'} · 메일: ${mailer.configured(env) ? 'SMTP' : '개발용(화면에 인증번호 표시)'} · 데이터: ${DATA_DIR}`);
    console.log('  끄려면 이 창에서 Ctrl + C\n');
  });
}
module.exports = { server, db };
