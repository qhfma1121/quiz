'use strict';
// 학교·회사 메일 인증번호 발송 — SMTP 설정이 있으면 nodemailer 로 보내요 (npm install 필요)
let transport;
function configured(env) { return !!(env.SMTP_HOST && env.SMTP_FROM); }
function getTransport(env) {
  if (!transport) {
    let nodemailer;
    try { nodemailer = require('nodemailer'); }
    catch { throw Object.assign(new Error('메일 발송 모듈이 설치되지 않았어요. (server 폴더에서 npm install)'), { status: 503 }); }
    transport = nodemailer.createTransport({
      host: env.SMTP_HOST, port: +env.SMTP_PORT || 587, secure: env.SMTP_SECURE === '1',
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
  }
  return transport;
}
async function sendCode(env, to, code) {
  await getTransport(env).sendMail({
    from: env.SMTP_FROM, to,
    subject: '[루담] 학교·회사 메일 인증번호',
    text: `인증번호: ${code}\n\n10분 안에 입력해 주세요. 직접 요청하지 않았다면 이 메일은 무시해 주세요.\n인증이 끝나면 이 메일 주소는 저장하지 않고 도메인만 남겨요.`,
  });
}
// 로그인 인증번호
async function sendLoginCode(env, to, code) {
  await getTransport(env).sendMail({
    from: env.SMTP_FROM, to,
    subject: `[루담] 로그인 인증번호 ${code}`,
    text: `루담 인증번호: ${code}\n\n10분 안에 입력해 주세요.\n직접 요청하지 않았다면 이 메일은 무시해 주세요. 인증번호를 다른 사람에게 알려 주지 마세요. 루담은 인증번호를 절대 묻지 않아요.`,
  });
}
module.exports = { configured, sendCode, sendLoginCode };
