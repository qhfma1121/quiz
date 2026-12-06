'use strict';
// SQLite 데이터베이스 (Node 22 내장 node:sqlite, 별도 설치 없음)
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function open(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  // 이름을 바꾸기 전(첫눈)의 DB 파일이 있으면 이어서 써요
  const oldFile = path.join(dataDir, 'cheotnun.db'), file = path.join(dataDir, 'rudam.db');
  if (fs.existsSync(oldFile) && !fs.existsSync(file)) for (const ext of ['', '-wal', '-shm']) if (fs.existsSync(oldFile + ext)) fs.renameSync(oldFile + ext, file + ext);
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      ci_hash TEXT UNIQUE,              -- 본인인증 CI를 서버 비밀키로 HMAC 한 값 (원본 CI·이름·전화번호는 저장하지 않음)
      birth TEXT NOT NULL,              -- 본인인증에서 받은 생년월일
      gender TEXT NOT NULL,             -- 본인인증에서 받은 성별 F/M
      nickname TEXT NOT NULL,
      interested_in TEXT NOT NULL,
      region TEXT NOT NULL,
      status TEXT NOT NULL,             -- student / worker / other
      field TEXT NOT NULL,
      job TEXT NOT NULL,
      height INTEGER,
      interests TEXT NOT NULL,          -- JSON 배열
      bio TEXT NOT NULL,
      prompt TEXT,
      details TEXT NOT NULL DEFAULT '{}', -- 성격·MBTI·체형·몸무게(공개 여부)·음주·흡연 (모두 선택)
      prefs TEXT NOT NULL DEFAULT '{}',   -- 원하는 상대: 나이 범위·거리 (운영자가 소개할 때 참고)
      intro_pause INTEGER NOT NULL DEFAULT 0, -- 1 이면 소개 잠시 쉬기
      photos TEXT NOT NULL DEFAULT '[]',-- JSON 배열(파일 이름)
      verified_type TEXT,               -- student / worker
      org_domain TEXT,                  -- 인증한 메일 도메인 (화면에 공개하지 않음)
      verified_at INTEGER,
      same_org_ok INTEGER,              -- 1 괜찮아요 / 0 피하고 싶어요
      marketing INTEGER NOT NULL DEFAULT 0,
      ads INTEGER NOT NULL DEFAULT 0,
      night_ads INTEGER NOT NULL DEFAULT 0,
      banned INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      last_seen INTEGER
    );
    CREATE TABLE IF NOT EXISTS consents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,            -- 탈퇴 후에도 동의 사실 입증을 위해 3년 보관 (외래키 없음)
      item TEXT NOT NULL,
      version TEXT NOT NULL,
      agreed INTEGER NOT NULL,
      at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS identity_requests (
      id TEXT PRIMARY KEY,              -- PortOne identityVerificationId (서버가 발급)
      created_at INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS identities (
      token TEXT PRIMARY KEY,           -- 본인인증을 마친 뒤 가입을 끝낼 때까지 쓰는 임시 표
      ci_hash TEXT NOT NULL,
      birth TEXT NOT NULL,
      gender TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS email_codes (
      ticket TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      domain TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      tries INTEGER NOT NULL DEFAULT 0,
      verified INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS intros (       -- 운영자가 보낸 소개. 둘 다 '만나 볼게요'면 매칭돼요
      id TEXT PRIMARY KEY,
      a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      note TEXT NOT NULL,                -- 운영자 한마디 (두 사람 모두에게 보여요)
      ans_a TEXT, ans_b TEXT,            -- 'yes' / 'no' / 아직 답 없음(NULL)
      reason_a TEXT, reason_b TEXT,      -- 넘긴 이유 (상대에게는 보이지 않음)
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      admin_id TEXT
    );
    CREATE INDEX IF NOT EXISTS intros_a ON intros(a);
    CREATE INDEX IF NOT EXISTS intros_b ON intros(b);
    CREATE TABLE IF NOT EXISTS matches (
      a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      read_a INTEGER NOT NULL DEFAULT 0,
      read_b INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (a, b)
    );
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      a TEXT NOT NULL,
      b TEXT NOT NULL,
      sender TEXT NOT NULL,
      text TEXT NOT NULL,
      at INTEGER NOT NULL,
      FOREIGN KEY (a, b) REFERENCES matches(a, b) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS messages_pair ON messages(a, b, at);
    CREATE TABLE IF NOT EXISTS blocks (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      at INTEGER NOT NULL,
      PRIMARY KEY (user_id, target_id)
    );
    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reporter TEXT,                    -- 탈퇴하면 NULL
      target TEXT,
      target_ci_hash TEXT,              -- 상대가 탈퇴해도 제재할 수 있게 보관
      reason TEXT NOT NULL,
      detail TEXT NOT NULL,
      snapshot TEXT NOT NULL,           -- 신고 시점의 최근 대화(최대 50개)와 프로필
      status TEXT NOT NULL DEFAULT 'open',
      at INTEGER NOT NULL,
      handled_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS access_logs ( -- 통신비밀보호법: 접속 기록 3개월 보관
      user_id TEXT NOT NULL,
      ip TEXT NOT NULL,
      kind TEXT NOT NULL,
      at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS access_logs_at ON access_logs(at);
    CREATE TABLE IF NOT EXISTS admins (       -- 운영자 계정
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      pw_hash TEXT NOT NULL,            -- scrypt (salt:hash)
      role TEXT NOT NULL,               -- owner 최고 관리자 / manager 처리 가능 / viewer 조회만
      totp_secret TEXT,                 -- 2단계 인증 비밀값 (켜기 전에는 임시값)
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      totp_last INTEGER,                -- 같은 인증번호 재사용 방지
      disabled INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      last_login INTEGER
    );
    CREATE TABLE IF NOT EXISTS admin_sessions (
      token_hash TEXT PRIMARY KEY,
      admin_id TEXT NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS admin_logs ( -- 개인정보 안전성 확보조치 기준: 운영자 접속·처리 기록 2년 보관
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ip TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT,
      at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS banned (
      ci_hash TEXT PRIMARY KEY,
      reason TEXT NOT NULL,
      at INTEGER NOT NULL
    );
  `);
  // 예전 DB 에 새 칸 추가
  const ucols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  if (!ucols.includes('details')) db.exec("ALTER TABLE users ADD COLUMN details TEXT NOT NULL DEFAULT '{}'");
  if (!ucols.includes('prefs')) db.exec("ALTER TABLE users ADD COLUMN prefs TEXT NOT NULL DEFAULT '{}'");
  if (!ucols.includes('intro_pause')) db.exec('ALTER TABLE users ADD COLUMN intro_pause INTEGER NOT NULL DEFAULT 0');
  db.exec('DROP TABLE IF EXISTS swipes'); // 스와이프 방식은 운영자 소개 방식으로 바뀌었어요
  if (!ucols.includes('email_hash')) db.exec('ALTER TABLE users ADD COLUMN email_hash TEXT'); // 로그인 이메일: 찾기용 HMAC
  if (!ucols.includes('email_enc')) db.exec('ALTER TABLE users ADD COLUMN email_enc TEXT');   // 로그인 이메일: 암호화한 원문 (메일 보낼 때만 씀)
  if (!ucols.includes('pw_hash')) db.exec('ALTER TABLE users ADD COLUMN pw_hash TEXT'); // 로그인 비밀번호 (scrypt 해시)
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(email_hash) WHERE email_hash IS NOT NULL');
  db.exec(`CREATE TABLE IF NOT EXISTS login_codes ( -- 이메일 로그인·이메일 확인용 인증번호 (10분)
    ticket TEXT PRIMARY KEY, email_hash TEXT NOT NULL, email_enc TEXT NOT NULL, code_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, verified INTEGER NOT NULL DEFAULT 0)`);
  const scols = db.prepare('PRAGMA table_info(sessions)').all().map(c => c.name);
  if (!scols.includes('device')) db.exec('ALTER TABLE sessions ADD COLUMN device TEXT'); // 로그인 기기 (예: iPhone · Safari)
  if (!scols.includes('ip')) db.exec('ALTER TABLE sessions ADD COLUMN ip TEXT');
  if (!scols.includes('last_used')) db.exec('ALTER TABLE sessions ADD COLUMN last_used INTEGER');
  const ascols = db.prepare('PRAGMA table_info(admin_sessions)').all().map(c => c.name);
  if (!ascols.includes('last_used')) db.exec('ALTER TABLE admin_sessions ADD COLUMN last_used INTEGER');
  const cols = db.prepare('PRAGMA table_info(admin_logs)').all().map(c => c.name);
  if (!cols.includes('admin_id')) db.exec('ALTER TABLE admin_logs ADD COLUMN admin_id TEXT');
  return db;
}

// 간단한 트랜잭션 도우미
function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

module.exports = { open, tx };
