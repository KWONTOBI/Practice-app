import {
  cleanEmail, cleanCode, validateNickname, pickInstrument, splitInstrument, parseProfile, resendLeft, authErrorMessage, RESEND_SECONDS,
} from './auth/profile.ts';
import assert from 'node:assert';

// 이메일
assert.equal(cleanEmail('  Tobi@Example.COM '), 'tobi@example.com');
assert.equal(cleanEmail('tobi@example'), null);
assert.equal(cleanEmail('to bi@example.com'), null);
assert.equal(cleanEmail(''), null);

// 인증번호: 숫자만, 6~10자리
assert.equal(cleanCode('123 456'), '123456');
assert.equal(cleanCode('12-34-56'), '123456');
assert.equal(cleanCode('12345'), null);
assert.equal(cleanCode('abcdef'), null);
assert.equal(cleanCode('12345678'), '12345678');

// 닉네임: 서버와 같은 규칙 (한글·영문·숫자·_ 2~12자)
assert.equal(validateNickname('토비_1'), null);
assert.equal(validateNickname('  Tobi  '), null); // 앞뒤 공백은 빼고 검사
assert.notEqual(validateNickname('a'), null);
assert.notEqual(validateNickname('가나다라마바사아자차카타파'), null); // 13자
assert.equal(validateNickname('가나다라마바사아자차카타'), null); // 12자
assert.notEqual(validateNickname('토 비'), null);
assert.notEqual(validateNickname('tobi!'), null);
assert.notEqual(validateNickname('ㅋㅋㅋ'), null); // 자음만은 서버 규칙(가-힣)에서도 막힘
// 휴대폰 번호처럼 보이는 닉네임 (서버 check_text 와 같은 규칙)
const PHONE = '전화번호처럼 보이는 닉네임은 쓸 수 없어요';
for (const n of ['01012345678', '0101234567', '01112345678', '01912345678', 'a01012345678', '토비01012345678'.slice(0, 12), '010123456789']) {
  assert.equal(validateNickname(n), PHONE, `전화번호 막기: ${n}`);
}
// 서버(profiles_guard)는 밑줄을 뺀 뒤 봄 → 앱도 같게 막음
for (const n of ['010_12345678', '0101234_5678', '_01012345678']) {
  assert.equal(validateNickname(n), PHONE, `밑줄로 끊은 전화번호 막기: ${n}`);
}
// 나라 번호(+82)를 붙인 번호도 서버와 같게
assert.equal(validateNickname('821012345678'), PHONE, '나라 번호 붙은 전화번호 막기');
for (const n of ['82101234567', '8210_1234567', '820101234567', '010123456', '01212345678', '02012345678', '토비010', '010_123_456', '8210123456', '182101234567']) {
  assert.notEqual(validateNickname(n), PHONE, `전화번호 아님: ${n}`);
}
assert.equal(validateNickname('010123456'), null);
assert.equal(validateNickname('토비2026'), null);
assert.equal(validateNickname('01012345678', (s) => `EN:${s}`), `EN:${PHONE}`, '번역 함수를 씀');

// 악기
assert.equal(pickInstrument('베이스 기타', '무시됨'), '베이스 기타');
assert.equal(pickInstrument('기타', '  우쿨렐레  '), '우쿨렐레');
assert.equal(pickInstrument('기타', '   '), null);
assert.equal(pickInstrument('기타', 'a'.repeat(30))?.length, 20);
assert.deepEqual(splitInstrument('드럼'), { choice: '드럼', custom: '' });
assert.deepEqual(splitInstrument('우쿨렐레'), { choice: '기타', custom: '우쿨렐레' });

// 서버 응답
assert.deepEqual(parseProfile({ id: 'x', nickname: '토비', instrument: '드럼' }), { nickname: '토비', instrument: '드럼' });
assert.equal(parseProfile({ nickname: '토비', instrument: '베이스' })!.instrument, '베이스 기타', '서버의 예전 악기 이름도 바꿔 보여 줌');
assert.equal(parseProfile(null), null);
assert.equal(parseProfile({ nickname: 1, instrument: '드럼' }), null);

// 다시 받기 대기시간
assert.equal(resendLeft(null, 1000), 0);
assert.equal(resendLeft(0, 0), RESEND_SECONDS);
assert.equal(resendLeft(0, 59_100), 1);
assert.equal(resendLeft(0, 60_000), 0);
assert.equal(resendLeft(0, 999_999), 0);

// 오류 → 한국어
assert.match(authErrorMessage({ code: '23505' }), /닉네임/);
assert.match(authErrorMessage({ code: '23514' }), /2~12자/);
assert.match(authErrorMessage({ code: 'otp_expired', message: 'Token has expired or is invalid' }), /인증번호/);
assert.match(authErrorMessage({ message: 'Token has expired or is invalid' }), /인증번호/);
assert.match(authErrorMessage({ status: 429, code: 'over_email_send_rate_limit' }), /너무 많아요/);
assert.match(authErrorMessage({ name: 'AuthRetryableFetchError', message: 'Failed to fetch' }), /인터넷/);
assert.match(authErrorMessage({ code: 'email_address_invalid' }), /이메일/);
assert.match(authErrorMessage({ code: 'email_address_not_authorized', status: 400 }), /Supabase 가입 이메일/);
assert.match(authErrorMessage(new Error('???')), /문제가 생겼어요/);
assert.match(authErrorMessage(undefined), /문제가 생겼어요/);

console.log('로그인 규칙 테스트 통과 ✅');
