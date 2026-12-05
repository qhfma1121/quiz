'use strict';
/*
 * 휴대폰 본인인증 — PortOne(포트원) V2
 * 1) 브라우저: PortOne.requestIdentityVerification({ storeId, channelKey, identityVerificationId })
 * 2) 서버: GET https://api.portone.io/identity-verifications/{id} 로 결과를 직접 확인 (브라우저가 보낸 값은 믿지 않아요)
 * 필요한 것: PortOne 가입 → 본인인증 채널(다날·KG이니시스 등) 계약 → 상점 ID, 채널 키, API Secret
 */
function portoneConfigured(env) {
  return !!(env.PORTONE_STORE_ID && env.PORTONE_CHANNEL_KEY && env.PORTONE_API_SECRET);
}
async function fetchPortone(env, id) {
  const r = await fetch('https://api.portone.io/identity-verifications/' + encodeURIComponent(id), {
    headers: { Authorization: 'PortOne ' + env.PORTONE_API_SECRET },
  });
  const err = msg => Object.assign(new Error(msg), { status: 400 });
  if (r.status === 404) throw err('본인인증 내역을 찾을 수 없어요. 다시 시도해 주세요.');
  if (!r.ok) { console.error('[PortOne]', r.status, await r.text().catch(() => '')); throw Object.assign(new Error('본인인증 결과를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.'), { status: 502 }); }
  const data = await r.json();
  if (data.status !== 'VERIFIED' || !data.verifiedCustomer) throw err('본인인증이 끝나지 않았어요. 다시 시도해 주세요.');
  const c = data.verifiedCustomer;
  if (!c.ci || !c.birthDate) throw err('본인인증 정보가 부족해요. 다시 시도해 주세요.');
  const gender = c.gender === 'MALE' ? 'M' : c.gender === 'FEMALE' ? 'F' : null;
  if (!gender) throw err('본인인증 정보에서 성별을 확인할 수 없어요.');
  // 이름·전화번호는 받기만 하고 저장하지 않아요
  return { ci: c.ci, birth: c.birthDate, gender };
}
module.exports = { portoneConfigured, fetchPortone };
