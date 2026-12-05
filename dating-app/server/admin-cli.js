#!/usr/bin/env node
'use strict';
// 운영자 계정 복구 도구 (서버 컴퓨터에서만 실행)
//   node admin-cli.js list              운영자 계정 목록
//   node admin-cli.js reset <아이디>    비밀번호를 새로 만들고 2단계 인증을 끄기 (휴대폰을 잃어버렸을 때)
const path = require('node:path');
const crypto = require('node:crypto');
const { open } = require('./db');
const A = require('./adminAuth');

const db = open(path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data')));
const [cmd, name] = process.argv.slice(2);

if (cmd === 'list') {
  const rows = db.prepare('SELECT username, role, totp_enabled, disabled, last_login FROM admins ORDER BY created_at').all();
  if (!rows.length) console.log('운영자 계정이 없어요. /admin.html 에서 ADMIN_TOKEN 으로 처음 계정을 만들어 주세요.');
  for (const r of rows) console.log(`${r.username}\t${A.ROLES[r.role].label}\t2단계 인증 ${r.totp_enabled ? '켬' : '끔'}\t${r.disabled ? '사용 중지' : '사용 중'}\t마지막 로그인 ${r.last_login ? new Date(r.last_login).toLocaleString('ko-KR') : '-'}`);
} else if (cmd === 'reset' && name) {
  const a = db.prepare('SELECT * FROM admins WHERE username = ?').get(name.toLowerCase());
  if (!a) { console.error('그런 아이디가 없어요.'); process.exit(1); }
  const pw = crypto.randomBytes(9).toString('base64url') + '7a';
  db.prepare('UPDATE admins SET pw_hash = ?, totp_enabled = 0, totp_secret = NULL, totp_last = NULL, disabled = 0 WHERE id = ?').run(A.hashPassword(pw), a.id);
  db.prepare('DELETE FROM admin_sessions WHERE admin_id = ?').run(a.id);
  db.prepare('INSERT INTO admin_logs (ip, action, target, at, admin_id) VALUES (?, ?, ?, ?, ?)').run('서버 콘솔', 'cli.reset', a.username, Date.now(), a.id);
  console.log(`${a.username} 의 임시 비밀번호: ${pw}\n로그인한 뒤 '내 계정'에서 비밀번호를 바꾸고 2단계 인증을 다시 켜 주세요.`);
} else {
  console.log('사용법:\n  node admin-cli.js list\n  node admin-cli.js reset <아이디>');
}
