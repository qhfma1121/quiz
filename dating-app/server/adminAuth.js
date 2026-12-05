'use strict';
// 운영자 계정용 도우미: 비밀번호 해시(scrypt)와 2단계 인증(TOTP, RFC 6238). 외부 라이브러리 없이 node:crypto 만 써요.
const crypto = require('node:crypto');

const ROLES = {
  owner: { label: '최고 관리자', can: ['view', 'act', 'photos', 'accounts', 'logs'] },
  manager: { label: '처리 담당', can: ['view', 'act', 'photos'] },
  viewer: { label: '조회만', can: ['view'] },
};
const can = (role, perm) => !!ROLES[role] && ROLES[role].can.includes(perm);

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 32, { N: 16384, r: 8, p: 1 });
  return salt.toString('base64') + ':' + key.toString('base64');
}
function checkPassword(pw, stored) {
  const [s, k] = String(stored || '').split(':');
  if (!s || !k) return false;
  const key = crypto.scryptSync(String(pw), Buffer.from(s, 'base64'), 32, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(k, 'base64');
  return want.length === key.length && crypto.timingSafeEqual(want, key);
}
function passwordError(pw, username) {
  if (typeof pw !== 'string' || pw.length < 10) return '비밀번호는 10자 이상으로 정해 주세요.';
  if (pw.length > 128) return '비밀번호가 너무 길어요.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return '비밀번호에 영문과 숫자를 함께 넣어 주세요.';
  if (username && pw.toLowerCase().includes(String(username).toLowerCase())) return '비밀번호에 아이디를 넣지 말아 주세요.';
  return null;
}

// --- TOTP ---
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(buf) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function unbase32(str) {
  let bits = 0, val = 0; const out = [];
  for (const c of String(str).replace(/[\s=]/g, '').toUpperCase()) {
    const i = B32.indexOf(c); if (i < 0) continue;
    val = (val << 5) | i; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
const newTotpSecret = () => base32(crypto.randomBytes(20));
function totpAt(secret, step) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', unbase32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
// 맞으면 사용한 시간 칸 번호를, 틀리면 null 을 돌려줘요 (앞뒤 30초 허용, 이미 쓴 번호는 거부)
function checkTotp(secret, code, lastStep, t = Date.now()) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c) || !secret) return null;
  const now = Math.floor(t / 30e3);
  for (const s of [now, now - 1, now + 1]) {
    if (lastStep != null && s <= lastStep) continue;
    if (crypto.timingSafeEqual(Buffer.from(totpAt(secret, s)), Buffer.from(c))) return s;
  }
  return null;
}
const otpauthUri = (secret, username, issuer = '루담 운영자') =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(username)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

module.exports = { ROLES, can, hashPassword, checkPassword, passwordError, newTotpSecret, totpAt, checkTotp, otpauthUri };
