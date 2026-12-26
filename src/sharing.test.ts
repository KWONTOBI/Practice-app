// 1.1 나눔 계산 테스트. 실행: node src/sharing.test.ts
// 마지막 "SQL 계약 검사"는 서버 파일(supabase/migrations/*.sql)과 앱의 약속(에러 코드·버전·한도)이 맞는지 봄.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { availableDislikes, type Reaction } from './feedbackRule.ts';
import { parseGoals, type Goal } from './goals.ts';
import { KO_MESSAGES } from './i18n/messages.ts';
import {
  appOutdatedSeen, FRIEND_RESULTS, friendResultMessage, isFileGone, isNoAccountError, JOIN_STATUSES, joinResultMessage,
  noteServerError, onAppOutdated, personErrorMessage, SERVER_ERROR_CODES, serverErrorCode, sharingErrorMessage, withTimeout,
} from './sharing/errors.ts';
import { createWithCleanup, deleteGoalPost, finishedAnyway, relinkMissing, type FoundPost } from './sharing/goalPost.ts';
import {
  ageToKeep, allowedChoices, applyServerStats, audioKind, birthYmFromMinorUntil, canManageShare, canShareGoalDate, cleanBirthYm,
  cleanInviteCode, cleanNicknameQuery, cleanTeamName, compareVersions, CONSENT_VERSION, defaultChoice, formatInviteCode,
  fromServerVisibility, goalShareState, INVITE_ALPHABET, isMinorOn, MAX_DURATION_SEC, MAX_SIGNED_URL_SEC, MAX_UPLOAD_BYTES,
  mergePosts, minorUntil, nextCursor, optimistic, parseFeedRow, parseLocalAge, parseSharingStatus, parseStoredToken, postArgs,
  reactionPlan, registerToken, relinkedShare, REPORT_REASONS, SHARE_CHOICES, sharingGate, SIGNED_URL_SEC, signedUrlSec,
  statsAfter, statsWithChanges, TERMS_VERSION, toServerVisibility, URL_MARGIN_SEC, urlUsable,
  type CreatePostArgs, type FeedPost, type LocalAge, type SharingStatus,
} from './sharing/rules.ts';

const KNOWN = new Set<string>(KO_MESSAGES);
const isArgs = (v: CreatePostArgs | string): v is CreatePostArgs => typeof v !== 'string';

// ── 공개 범위 ──
for (const c of ['친구만', '우리팀만', '모두']) assert.equal(fromServerVisibility(toServerVisibility(c)!), c, `왕복: ${c}`);
assert.deepEqual(SHARE_CHOICES, ['나만', '우리팀만', '모두']);
assert.equal(toServerVisibility('친구만'), 'friends', '이제 못 고르지만 예전에 올린 글은 그대로 읽음');
assert.equal(toServerVisibility('우리팀만'), 'team');
assert.equal(toServerVisibility('모두'), 'public');
assert.equal(toServerVisibility('나만'), null, "'나만'은 서버에 안 올림");
assert.equal(toServerVisibility('everyone'), null);
assert.equal(fromServerVisibility('private'), null);
assert.equal(fromServerVisibility('나만'), null);
assert.deepEqual(allowedChoices(true), ['나만', '우리팀만'], "만 14세 미만은 '모두' 없음");
assert.deepEqual(allowedChoices(false), ['나만', '우리팀만', '모두']);
assert.equal(defaultChoice('모두', false), '모두');
assert.equal(defaultChoice('모두', true), '나만', '미성년이면 모두 대신 나만');
assert.equal(defaultChoice('우리팀만', true), '우리팀만');
assert.equal(defaultChoice('나만', false), '나만');
assert.equal(defaultChoice('친구만', false), '나만', '없앤 범위는 가장 좁게');
assert.equal(defaultChoice('이상한 값', false), '나만');

// ── 나이 ──
const TODAY = '2026-12-22';
assert.equal(cleanBirthYm('2012', 12, TODAY), '2012-12');
assert.equal(cleanBirthYm(' 2010 ', 3, TODAY), '2010-03');
assert.equal(cleanBirthYm('2026', 12, TODAY), '2026-12', '이번 달까지는 괜찮음');
assert.equal(cleanBirthYm('2027', 1, TODAY), null, '미래 해');
assert.equal(cleanBirthYm('2026', 13, TODAY), null, '13월');
assert.equal(cleanBirthYm('2025', 13, TODAY), null, '13월');
assert.equal(cleanBirthYm('2010', 0, TODAY), null);
assert.equal(cleanBirthYm('2010', 2.5, TODAY), null);
assert.equal(cleanBirthYm('1899', 5, TODAY), null, '1899년');
assert.equal(cleanBirthYm('1900', 1, TODAY), '1900-01');
assert.equal(cleanBirthYm('20a0', 3, TODAY), null);
assert.equal(cleanBirthYm('201', 3, TODAY), null);
assert.equal(cleanBirthYm('', 3, TODAY), null);
{
  // 2026-11-15 에는 2026-12 가 미래
  assert.equal(cleanBirthYm('2026', 12, '2026-11-15'), null, '미래 달');
}
assert.equal(minorUntil('2012-12'), '2027-01-01', '태어난 달 + 14년 1개월 (해 넘김)');
assert.equal(minorUntil('2012-11'), '2026-12-01');
assert.equal(minorUntil('2000-01'), '2014-02-01');
assert.equal(minorUntil('2012-13'), null);
assert.equal(minorUntil('2012-1'), null);
assert.equal(minorUntil('abc'), null);
assert.equal(isMinorOn('2027-01-01', '2026-12-31'), true);
assert.equal(isMinorOn('2027-01-01', '2027-01-01'), false, '그날부터 제한 풀림');
assert.equal(isMinorOn(null, '2026-12-31'), false);
// 제한이 풀리는 날 → 태어난 해·달 (보호자 화면에 잠긴 나이로 보여 줌): minorUntil 과 왕복
assert.equal(birthYmFromMinorUntil('2027-01-01'), '2012-12', '해 넘김');
assert.equal(birthYmFromMinorUntil('2026-12-01'), '2012-11');
assert.equal(birthYmFromMinorUntil('2014-02-01'), '2000-01');
for (let y = 1990; y <= 2026; y++) {
  for (let m = 1; m <= 12; m++) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    const mu = minorUntil(ym)!;
    assert.equal(birthYmFromMinorUntil(mu), ym, `왕복: ${ym}`);
    assert.equal(minorUntil(birthYmFromMinorUntil(mu)!), mu, `왕복: ${mu}`);
  }
}
assert.equal(birthYmFromMinorUntil('2027-13-01'), null, '13월');
assert.equal(birthYmFromMinorUntil('2027-00-01'), null, '0월');
assert.equal(birthYmFromMinorUntil('내일'), null);
assert.equal(birthYmFromMinorUntil(''), null);
{
  const age = { minorUntil: '2027-01-01', savedAt: '2026-12-22T00:00:00.000Z' };
  assert.deepEqual(parseLocalAge(JSON.stringify(age)), age);
  assert.deepEqual(parseLocalAge(JSON.stringify({ ...age, minorUntil: null })), { ...age, minorUntil: null });
  assert.equal(parseLocalAge(null), null);
  assert.equal(parseLocalAge('{깨짐'), null);
  assert.equal(parseLocalAge('[]'), null);
  assert.equal(parseLocalAge(JSON.stringify({ ...age, minorUntil: '내일' })), null);
  assert.equal(parseLocalAge(JSON.stringify({ minorUntil: null })), null, 'savedAt 없음');
  assert.equal(parseLocalAge(JSON.stringify({ savedAt: age.savedAt })), null, 'minorUntil 없음(null도 아님)');
}
{
  const NOW = '2026-12-22T12:00:00.000Z';
  const tok = { token: 'ab'.repeat(24), expiresAt: '2026-12-22T12:30:00.000Z' };
  assert.deepEqual(parseStoredToken(JSON.stringify(tok), NOW), tok);
  assert.equal(parseStoredToken(JSON.stringify({ ...tok, expiresAt: '2026-12-22T11:59:59.000Z' }), NOW), null, '만료');
  assert.equal(parseStoredToken(JSON.stringify({ ...tok, expiresAt: NOW }), NOW), null, '딱 그 시각도 만료');
  assert.equal(parseStoredToken(JSON.stringify({ ...tok, expiresAt: '언젠가' }), NOW), null);
  assert.equal(parseStoredToken(JSON.stringify({ ...tok, token: '' }), NOW), null);
  assert.equal(parseStoredToken(JSON.stringify({ expiresAt: tok.expiresAt }), NOW), null);
  assert.equal(parseStoredToken('{깨짐', NOW), null);
  assert.equal(parseStoredToken(null, NOW), null);
}
{
  // 가입 때 보낼 토큰: 만 14세 미만 답이면 토큰 없이(null)는 절대 안 보냄 (REG-1)
  const NOW_MS = Date.parse('2026-12-22T12:00:00.000Z');
  const kid: LocalAge = { minorUntil: '2028-03-01', savedAt: '2026-12-22T00:00:00.000Z' };
  const grown: LocalAge = { minorUntil: null, savedAt: '2026-12-22T00:00:00.000Z' };
  const fresh = { token: 'tok-fresh', expiresAt: '2026-12-22T12:30:00.000Z' };
  const expired = { token: 'tok-old', expiresAt: '2026-12-22T11:59:59.900Z' };
  assert.deepEqual(registerToken(kid, fresh, '2026-12-22', NOW_MS), { token: 'tok-fresh' });
  assert.deepEqual(registerToken(kid, expired, '2026-12-22', NOW_MS), { token: 'tok-old' }, '미성년: 지난 것 같아도 보냄 (서버가 판단)');
  assert.deepEqual(registerToken(kid, null, '2026-12-22', NOW_MS), { error: 'consent_invalid' }, '미성년 + 토큰 없음 → 가입 안 함');
  assert.deepEqual(registerToken(grown, null, '2026-12-22', NOW_MS), { token: null }, '14세 이상은 토큰 없이');
  assert.deepEqual(registerToken(grown, fresh, '2026-12-22', NOW_MS), { token: 'tok-fresh' });
  assert.deepEqual(registerToken(grown, expired, '2026-12-22', NOW_MS), { token: null }, '14세 이상: 지난 토큰은 안 보냄');
  assert.deepEqual(registerToken({ ...kid, minorUntil: '2026-12-22' }, null, '2026-12-22', NOW_MS), { token: null }, '오늘 제한이 풀림');
  assert.deepEqual(registerToken(null, fresh, '2026-12-22', NOW_MS), { error: 'age_missing' }, '나이 답이 없으면 가입 안 함');
  // 가입한 계정으로 로그인·가입·로그아웃한 뒤: 어른 답은 지우고(같은 폰의 동생에게 다시 물어봄), 14세 미만 답은 남김 (E2E-1)
  assert.equal(ageToKeep(grown, '2026-12-22'), null, '14세 이상 답은 지움');
  assert.equal(ageToKeep(kid, '2026-12-22'), kid, '14세 미만 답은 남김 (나이를 바꿔 적지 못하게)');
  assert.equal(ageToKeep({ ...kid, minorUntil: '2026-12-22' }, '2026-12-22'), null, '오늘 14세가 됨');
  assert.equal(ageToKeep(null, '2026-12-22'), null);
  for (const age of [kid, grown, null]) {
    for (const tok of [fresh, expired, null]) {
      const r = registerToken(age, tok, '2026-12-22', NOW_MS);
      if (age === kid) assert.ok(!('token' in r) || r.token !== null, '미성년은 절대 null 토큰으로 가입하지 않음');
    }
  }
}

// ── 녹음 형식 ──
const M4A = { ext: 'm4a', mime: 'audio/mp4' };
const WEBM = { ext: 'webm', mime: 'audio/webm' };
assert.deepEqual(audioKind('file:///var/mobile/Containers/Data/Documents/a.m4a'), M4A);
assert.deepEqual(audioKind('file:///x/REC.M4A'), M4A);
assert.deepEqual(audioKind('file:///x/a.mp4'), M4A);
assert.deepEqual(audioKind('file:///x/a.aac'), M4A);
assert.deepEqual(audioKind('https://x.supabase.co/a.webm?token=1.2'), WEBM, '물음표 뒤는 무시');
assert.deepEqual(audioKind('audio/webm;codecs=opus'), WEBM);
assert.deepEqual(audioKind('audio/mp4'), M4A);
assert.deepEqual(audioKind('audio/mp4;codecs=mp4a.40.2'), M4A);
assert.deepEqual(audioKind('audio/x-m4a'), M4A);
assert.deepEqual(audioKind('audio/m4a'), M4A);
assert.deepEqual(audioKind('audio/aac'), M4A);
assert.deepEqual(audioKind('AUDIO/WEBM'), WEBM);
assert.equal(audioKind('file:///x/a.wav'), null);
assert.equal(audioKind('audio/wav'), null);
assert.equal(audioKind('audio/ogg;codecs=opus'), null);
assert.equal(audioKind('idb:1734567890-1734567899'), null, '웹 보관 주소에는 확장자가 없음');
assert.equal(audioKind('file:///x.m4a/noext'), null, '폴더 이름의 점은 확장자가 아님');
assert.equal(audioKind(''), null);

// ── 서버로 보낼 값 ──
const goal: Goal = {
  id: '1734567890123', title: '  호텔 캘리포니아\n 솔로  ', type: '곡', instrument: '일렉트릭 기타', visibility: '친구만',
  done: true, date: '2026-12-22', details: { artist: ' Eagles ', song: 'Hotel California', album: '   ', book: '교본' },
  recordingUri: 'file:///var/mobile/Documents/rec-1.m4a', recordingSec: 95, practiceSec: 300, doneAt: '2026-12-22',
};
{
  const a = postArgs(goal, '친구만', 't1', M4A as never, TODAY);
  assert.ok(isArgs(a));
  assert.deepEqual(Object.keys(a).sort(), [
    'p_audio_ext', 'p_client_goal_id', 'p_details', 'p_duration_sec', 'p_goal_type', 'p_instrument', 'p_practice_date',
    'p_replace', 'p_team_id', 'p_title', 'p_visibility',
  ]);
  const json = JSON.stringify(a);
  for (const secret of ['file://', 'rec-1', 'practiceSec', 'doneAt', '"done"', 'recordingUri', '300']) {
    assert.ok(!json.includes(secret), `서버로 안 보냄: ${secret}`);
  }
  assert.equal(a.p_client_goal_id, '1734567890123');
  assert.equal(a.p_title, '호텔 캘리포니아 솔로', '제목 공백 정리');
  assert.equal(a.p_goal_type, '곡');
  assert.deepEqual(a.p_details, { artist: 'Eagles', song: 'Hotel California' }, '종류에 맞는 칸만, 빈 값은 뺌');
  assert.equal(a.p_instrument, '일렉트릭 기타');
  assert.equal(a.p_practice_date, '2026-12-22');
  assert.equal(a.p_visibility, 'friends');
  assert.equal(a.p_team_id, null, '우리팀만이 아니면 팀은 null');
  assert.equal(a.p_audio_ext, 'm4a');
  assert.equal(a.p_duration_sec, 95);
  assert.equal(a.p_replace, false, '기본은 새로 나누기');
  const r = postArgs(goal, '친구만', null, M4A as never, TODAY, true);
  assert.ok(isArgs(r));
  assert.equal(r.p_replace, true, '새 녹음으로 바꾸기');
}
{
  const a = postArgs({ ...goal, details: { artist: 'A'.repeat(101), song: '곡' } }, '모두', null, M4A as never, TODAY);
  assert.ok(isArgs(a));
  assert.equal(a.p_details.artist!.length, 100, '101자 상세 → 100자');
  assert.equal(a.p_visibility, 'public');
  // 이모지를 반으로 자르지 않음 (서버 char_length 와 같은 셈)
  const e = postArgs({ ...goal, details: { artist: '🎸'.repeat(101), song: '곡' } }, '모두', null, M4A as never, TODAY);
  assert.ok(isArgs(e));
  assert.equal(Array.from(e.p_details.artist!).length, 100);
  assert.equal(e.p_details.artist, '🎸'.repeat(100));
}
{
  const old = postArgs({ ...goal, type: '릭', details: { book: '교본', song: 'x' } }, '친구만', null, M4A as never, TODAY);
  assert.ok(isArgs(old));
  assert.deepEqual(old.p_details, {}, '릭인데 lickFrom 없는 옛 목표 → {}');
  const lick = postArgs({ ...goal, type: '릭', details: { lickFrom: '곡', artist: 'Clapton', song: 'Layla', book: '교본' } }, '친구만', null, M4A as never, TODAY);
  assert.ok(isArgs(lick));
  assert.deepEqual(lick.p_details, { lickFrom: '곡', artist: 'Clapton', song: 'Layla' });
  const other = postArgs({ ...goal, type: '기타', details: { book: '교본' } }, '친구만', null, M4A as never, TODAY);
  assert.ok(isArgs(other));
  assert.deepEqual(other.p_details, {}, "'기타'는 상세 없음");
  const custom = postArgs({ ...goal, type: '스케일', details: { book: '교본' } }, '친구만', null, M4A as never, TODAY);
  assert.ok(isArgs(custom));
  assert.equal(custom.p_goal_type, '기타', '직접 입력한 종류는 서버에 기타로');
  assert.deepEqual(custom.p_details, {});
  const none = postArgs({ ...goal, details: undefined }, '친구만', null, M4A as never, TODAY);
  assert.ok(isArgs(none));
  assert.deepEqual(none.p_details, {});
}
{
  const a = postArgs({ ...goal, instrument: '가'.repeat(21) }, '친구만', null, M4A as never, TODAY);
  assert.ok(isArgs(a));
  assert.equal(a.p_instrument, '가'.repeat(20), '21자 악기 → 20자');
  const t = postArgs({ ...goal, title: '나'.repeat(70) }, '친구만', null, M4A as never, TODAY);
  assert.ok(isArgs(t));
  assert.equal(t.p_title, '나'.repeat(60), '제목 60자');
}
assert.equal(postArgs(goal, '나만' as never, null, M4A as never, TODAY), '입력한 내용을 다시 확인해 주세요', '나만 거절');
assert.equal(postArgs(goal, '우리팀만', null, M4A as never, TODAY), '어느 팀에 보여 줄지 골라 주세요', '우리팀만 + 팀 없음');
assert.equal(postArgs({ ...goal, recordingUri: undefined }, '친구만', null, M4A as never, TODAY), '녹음을 찾을 수 없어요. 다시 녹음해 주세요');
{
  const team = postArgs(goal, '우리팀만', 't1', WEBM as never, TODAY);
  assert.ok(isArgs(team));
  assert.equal(team.p_visibility, 'team');
  assert.equal(team.p_team_id, 't1');
  assert.equal(team.p_audio_ext, 'webm');
}
for (const [sec, want] of [[0, null], [0.4, null], [-3, null], [Number.NaN, null], [1, 1], [900, 900], [899.6, 900], [900.4, 900], [undefined, null]] as const) {
  const a = postArgs({ ...goal, recordingSec: sec }, '친구만', null, M4A as never, TODAY);
  assert.ok(isArgs(a));
  assert.equal(a.p_duration_sec, want, `길이 ${sec} → ${want}`);
}
// 15분(900초)이 넘는 녹음은 거절 (DUR-1)
const TOO_LONG = '녹음이 너무 길어요 (15분까지). 조금 짧게 다시 녹음해 주세요';
for (const sec of [900.6, 901, 1200, 99999]) {
  assert.equal(postArgs({ ...goal, recordingSec: sec }, '친구만', null, M4A as never, TODAY), TOO_LONG, `길이 ${sec} 거절`);
}
assert.equal(MAX_DURATION_SEC, 900);
// 1년보다 오래된 목표 (DATE-1): 폰의 오늘 - 365일까지 (서버는 UTC 오늘 - 366일 → 하루 여유)
{
  const OLD = '1년보다 오래된 목표는 올릴 수 없어요';
  assert.equal(canShareGoalDate('2025-12-22', '2026-12-22'), true, '딱 365일 전');
  assert.equal(canShareGoalDate('2025-12-21', '2026-12-22'), false, '366일 전');
  assert.equal(canShareGoalDate('2026-12-22', '2026-12-22'), true);
  assert.equal(canShareGoalDate('2026-12-23', '2026-12-22'), true, '하루 뒤(시간대 차이)는 서버가 판단');
  assert.equal(canShareGoalDate('2027-03-02', '2028-03-01'), true, '윤년: 2028-03-01 - 365일 = 2027-03-02');
  assert.equal(canShareGoalDate('2027-03-01', '2028-03-01'), false);
  assert.equal(canShareGoalDate('어제', '2026-12-22'), false);
  assert.equal(canShareGoalDate('', '2026-12-22'), false);
  assert.equal(postArgs({ ...goal, date: '2025-12-21' }, '친구만', null, M4A as never, TODAY), OLD);
  assert.ok(isArgs(postArgs({ ...goal, date: '2025-12-22' }, '친구만', null, M4A as never, TODAY)));
  assert.equal(postArgs({ ...goal, date: '2020-05-05' }, '친구만', null, M4A as never, TODAY), OLD);
  assert.equal(postArgs({ ...goal, date: '언젠가' }, '친구만', null, M4A as never, TODAY), '입력한 내용을 다시 확인해 주세요');
  assert.ok(KNOWN.has(OLD) && KNOWN.has(TOO_LONG), '새 안내 문구는 번역 목록에 있음');
}
for (const v of Object.values({ a: postArgs(goal, '나만' as never, null, M4A as never, TODAY), b: postArgs(goal, '우리팀만', null, M4A as never, TODAY) })) {
  assert.ok(KNOWN.has(v as string), '안내 문구는 번역 목록에 있음');
}

// ── 팀·초대 코드·닉네임 ──
assert.equal(cleanInviteCode(' abcd-efgh '), 'ABCDEFGH');
assert.equal(cleanInviteCode('ABCD EFGH'), 'ABCDEFGH');
assert.equal(cleanInviteCode('XYZ23456'), 'XYZ23456');
for (const bad of ['ABCDEFGO', 'ABCDEFG0', 'ABCDEFGI', 'ABCDEFG1', 'ABCDEFGL', 'ABCDEFG', 'ABCDEFGHJ', '', '한글코드한글코드']) {
  assert.equal(cleanInviteCode(bad), null, `거절: ${bad}`);
}
assert.equal(formatInviteCode('ABCDEFGH'), 'ABCD-EFGH');
assert.equal(INVITE_ALPHABET.length, 31);
assert.equal(cleanTeamName('  우리   밴드 '), '우리 밴드');
assert.equal(cleanTeamName('가'), null, '1자');
assert.equal(cleanTeamName('가'.repeat(20)), '가'.repeat(20));
assert.equal(cleanTeamName('가'.repeat(21)), null, '21자');
assert.equal(cleanTeamName('   '), null);
assert.equal(cleanNicknameQuery('  기타맨 '), '기타맨');
assert.equal(cleanNicknameQuery('a'), null);
assert.equal(cleanNicknameQuery('a'.repeat(12)), 'a'.repeat(12));
assert.equal(cleanNicknameQuery('a'.repeat(13)), null);

// ── 나눔 준비 단계 ──
const READY: SharingStatus = {
  registered: true, minor: false, minorUntil: null, termsOk: true, currentTerms: TERMS_VERSION, hasProfile: true,
  suspendedUntil: null, consentOk: true, guardianEmailMasked: null,
};
const ADULT: LocalAge = { minorUntil: null, savedAt: '2026-12-22T00:00:00.000Z' };
const CHILD: LocalAge = { minorUntil: '2028-03-01', savedAt: '2026-12-22T00:00:00.000Z' };
const NOW = '2026-12-22T12:00:00.000Z';
const base = {
  configured: true, authReady: true, appOutdated: false, signedIn: true, status: READY, statusError: false, localAge: null,
  consentToken: null, today: TODAY, now: NOW,
};
const gateCases: [string, Partial<typeof base> & { localAge?: LocalAge | null; status?: SharingStatus | null; consentToken?: string | null }, string][] = [
  ['서버 꺼짐', { configured: false }, 'server_off'],
  ['로그인 불러오는 중', { authReady: false }, 'loading'],
  ['새 사람: 나이부터', { signedIn: false, status: null }, 'age'],
  ['새 14세 이상', { signedIn: false, status: null, localAge: ADULT }, 'login'],
  ['새 미성년, 토큰 없음', { signedIn: false, status: null, localAge: CHILD }, 'guardian'],
  ['새 미성년, 토큰 있음', { signedIn: false, status: null, localAge: CHILD, consentToken: 'tok' }, 'login'],
  ['미성년 로그인 후 가입 전', { status: { ...READY, registered: false }, localAge: CHILD, consentToken: 'tok' }, 'register'],
  ['미성년 로그인 후 토큰 만료', { status: { ...READY, registered: false }, localAge: CHILD }, 'guardian'],
  ['member_status 없는 1.0 계정 (나이 모름)', { status: { ...READY, registered: false } }, 'age'],
  ['member_status 없는 1.0 계정 (14세 이상)', { status: { ...READY, registered: false }, localAge: ADULT }, 'register'],
  ['제한이 풀린 옛 미성년 답', { signedIn: false, status: null, localAge: { ...CHILD, minorUntil: '2026-12-01' } }, 'login'],
  ['상태 오류', { status: null, statusError: true }, 'error'],
  ['상태 불러오는 중', { status: null }, 'loading'],
  ['정지', { status: { ...READY, suspendedUntil: '2027-01-01T00:00:00.000Z' } }, 'suspended'],
  ['영구 정지', { status: { ...READY, suspendedUntil: 'infinity' } }, 'suspended'],
  ['정지 끝남', { status: { ...READY, suspendedUntil: '2026-12-01T00:00:00.000Z' } }, 'ready'],
  ['동의 철회', { status: { ...READY, consentOk: false } }, 'consent_withdrawn'],
  ['약관 낡음', { status: { ...READY, termsOk: false } }, 'terms'],
  ['프로필 없음', { status: { ...READY, hasProfile: false } }, 'profile'],
  ['정지가 철회·약관보다 먼저', { status: { ...READY, suspendedUntil: 'infinity', consentOk: false, termsOk: false } }, 'suspended'],
  ['준비 끝', {}, 'ready'],
  ['가입한 미성년은 나이를 다시 안 물음', { status: { ...READY, minor: true, minorUntil: '2028-03-01' } }, 'ready'],
  // GATE-1: 가입한 아이가 로그아웃한 뒤 — 로그아웃 상태에서는 보호자 단계 (화면이 "이미 가입했어요 → 로그인" 길을 줌)
  ['로그아웃 + 미성년 답 + 토큰 없음', { signedIn: false, status: null, localAge: CHILD, consentToken: null }, 'guardian'],
  ['로그인 + 가입한 미성년 + 폰의 미성년 답 + 토큰 없음', { status: { ...READY, minor: true, minorUntil: '2028-03-01' }, localAge: CHILD, consentToken: null }, 'ready'],
  ['로그인 + 가입한 어른 + 폰의 미성년 답 (같은 폰의 부모)', { localAge: CHILD, consentToken: null }, 'ready'],
  ['로그인 + 가입한 미성년 + 약관 낡음', { status: { ...READY, minor: true, termsOk: false }, localAge: CHILD }, 'terms'],
  ['로그인 + 가입 안 한 미성년 + 토큰 없음', { status: { ...READY, registered: false }, localAge: CHILD, consentToken: null }, 'guardian'],
  ['로그인 + 상태 불러오는 중 + 미성년 답: 보호자 단계를 잠깐도 안 보여 줌', { status: null, localAge: CHILD }, 'loading'],
  // TERMS-1: 앱 업데이트
  ['서버가 app_outdated 라고 함', { appOutdated: true }, 'update_app'],
  ['app_outdated: 로그아웃이어도', { appOutdated: true, signedIn: false, status: null }, 'update_app'],
  ['app_outdated 보다 서버 꺼짐이 먼저', { appOutdated: true, configured: false }, 'server_off'],
  ['app_outdated 보다 로그인 불러오기가 먼저', { appOutdated: true, authReady: false }, 'loading'],
  ['서버 약관이 더 새것', { status: { ...READY, termsOk: false, currentTerms: '1.2' } }, 'update_app'],
  ['서버 약관이 더 새것 (1.10 > 1.9 숫자 비교)', { status: { ...READY, termsOk: false, currentTerms: '1.10' } }, 'update_app'],
  ['서버 약관이 같음 → 다시 동의', { status: { ...READY, termsOk: false, currentTerms: TERMS_VERSION } }, 'terms'],
  ['서버 약관이 더 옛것 (앱을 먼저 냄) → 다시 동의', { status: { ...READY, termsOk: false, currentTerms: '1.0' } }, 'terms'],
  ['약관은 괜찮으면 서버가 더 새것이어도 준비 끝', { status: { ...READY, currentTerms: '1.2' } }, 'ready'],
  ['가입 전 + 서버 약관이 더 새것 → 가입은 해 봄 (서버가 판단)', { status: { ...READY, registered: false, currentTerms: '1.2' }, localAge: ADULT }, 'register'],
];
for (const [name, patch, want] of gateCases) assert.equal(sharingGate({ ...base, ...patch }), want, `게이트: ${name}`);
assert.ok(gateCases.length >= 12);
for (const [a, b, want] of [
  ['1.2', '1.1', 1], ['1.1', '1.2', -1], ['1.1', '1.1', 0], ['1.10', '1.9', 1], ['2', '1.9', 1], ['1.1', '1.1.0', 0],
  ['1.1.1', '1.1', 1], [' 1.1 ', '1.1', 0], ['guardian-2', 'guardian-1', 1], ['guardian-1', 'guardian-1', 0], ['1.1a', '1.1', 1],
] as const) {
  assert.equal(compareVersions(a, b), want, `버전 비교: ${a} vs ${b}`);
}

// ── 서버 줄 읽기 ──
{
  const row = {
    registered: true, minor: true, minor_until: '2028-03-01', terms_ok: true, current_terms: '1.1', has_profile: false,
    suspended_until: null, consent_ok: true, guardian_email_masked: 'k***@g***.com',
  };
  assert.deepEqual(parseSharingStatus(row), {
    registered: true, minor: true, minorUntil: '2028-03-01', termsOk: true, currentTerms: '1.1', hasProfile: false,
    suspendedUntil: null, consentOk: true, guardianEmailMasked: 'k***@g***.com',
  });
  assert.equal(parseSharingStatus({ ...row, terms_ok: 'yes' }), null);
  assert.equal(parseSharingStatus({ ...row, registered: undefined }), null);
  assert.equal(parseSharingStatus({ ...row, current_terms: 1 }), null);
  assert.equal(parseSharingStatus({ ...row, minor_until: 20280301 }), null);
  assert.equal(parseSharingStatus(null), null);
  assert.equal(parseSharingStatus([row]), null);
  assert.equal(parseSharingStatus('x'), null);
}
const feedRow = {
  id: 'p1', author_id: 'u2', nickname: '기타맨', author_instrument: '일렉트릭 기타', title: '호텔 캘리포니아 솔로',
  goal_type: '곡', details: { artist: 'Eagles', song: 'Hotel California', evil: '<script>' }, instrument: '일렉트릭 기타',
  practice_date: '2026-12-22', visibility: 'friends', team_id: null, team_name: null, audio_path: 'u2/p1.m4a', audio_ext: 'm4a',
  duration_sec: 95, like_count: 3, dislike_count: null, my_reaction: 'like', is_mine: false, hidden: false,
  published_at: '2026-12-22T10:00:00.123456Z',
};
{
  const p = parseFeedRow(feedRow)!;
  assert.ok(p);
  assert.equal(p.authorId, 'u2');
  assert.deepEqual(p.details, { artist: 'Eagles', song: 'Hotel California' }, '상세는 toDetails 로 방어');
  assert.equal(p.publishedAt, '2026-12-22T10:00:00.123456Z', '시각 문자열 그대로');
  assert.equal(p.dislikeCount, null);
  assert.equal(p.myReaction, 'like');
  assert.equal(p.visibility, 'friends');
  assert.equal(p.durationSec, 95);
  assert.equal('details' in parseFeedRow({ ...feedRow, details: {} })!, false, '빈 상세는 없음');
  assert.equal(parseFeedRow({ ...feedRow, nickname: null })!.nickname, null);
  assert.equal(parseFeedRow({ ...feedRow, duration_sec: null })!.durationSec, null);
  assert.equal(parseFeedRow({ ...feedRow, is_mine: true, dislike_count: 2 })!.dislikeCount, 2);
  for (const [name, broken] of [
    ['id 없음', { ...feedRow, id: undefined }],
    ['빈 id', { ...feedRow, id: '' }],
    ['모르는 범위', { ...feedRow, visibility: 'private' }],
    ['모르는 형식', { ...feedRow, audio_ext: 'wav' }],
    ['개수가 글자', { ...feedRow, like_count: '3' }],
    ['모르는 반응', { ...feedRow, my_reaction: 'love' }],
    ['is_mine 없음', { ...feedRow, is_mine: undefined }],
    ['시각 없음', { ...feedRow, published_at: null }],
    ['팀 이름이 숫자', { ...feedRow, team_name: 5 }],
  ] as const) {
    assert.equal(parseFeedRow(broken), null, `깨진 줄: ${name}`);
  }
  assert.equal(parseFeedRow(null), null);
  assert.equal(parseFeedRow('p1'), null);
}

// ── 피드 합치기·다음 쪽 ──
const post = (id: string, publishedAt: string, extra: Partial<FeedPost> = {}): FeedPost => ({ ...parseFeedRow(feedRow)!, id, publishedAt, ...extra });
{
  // 같은 밀리초, 다른 마이크로초: 문자열 그대로 비교해서 순서 유지
  const a = post('a', '2026-12-22T10:00:00.123456Z');
  const b = post('b', '2026-12-22T10:00:00.123457Z');
  const c = post('c', '2026-12-22T09:59:59.999999Z');
  assert.deepEqual(mergePosts([a], [c, b]).map((p) => p.id), ['b', 'a', 'c']);
  // 같은 시각이면 id 큰 것부터
  const d = post('d', a.publishedAt);
  assert.deepEqual(mergePosts([a, d], []).map((p) => p.id), ['d', 'a']);
  // 같은 id 는 새 값 우선
  const merged = mergePosts([a, b], [{ ...a, likeCount: 99 }]);
  assert.equal(merged.length, 2);
  assert.equal(merged.find((p) => p.id === 'a')!.likeCount, 99);
  assert.deepEqual(mergePosts([], []), []);
}
{
  const page = Array.from({ length: 20 }, (_, i) => post(`p${i}`, `2026-12-22T10:00:${String(59 - i).padStart(2, '0')}.000001Z`));
  assert.deepEqual(nextCursor(page, 20), { publishedAt: '2026-12-22T10:00:40.000001Z', id: 'p19' }, '받은 문자열 그대로');
  assert.equal(nextCursor(page.slice(0, 19), 20), null, '덜 찼으면 끝');
  assert.equal(nextCursor([], 20), null);
  assert.deepEqual(nextCursor(page, 100)?.id, undefined, '서버는 50개까지라 100개를 바라면 20개는 끝');
}

// ── 반응 ──
{
  const s = (likesGiven: number, dislikesUsed: number) => ({ likesGiven, dislikesUsed });
  assert.deepEqual(reactionPlan(s(10, 0), 'like', 'dislike', false), { ok: false, reason: 'dislike_not_allowed', needLikes: 1 },
    '10번째 좋아요를 싫어요로 바꾸면 9개가 되어 부족');
  assert.equal(reactionPlan(s(11, 0), 'like', 'dislike', false).ok, true, '좋아요 11개면 하나 바꿔도 10개');
  assert.equal(reactionPlan(s(10, 0), null, 'dislike', false).ok, true);
  assert.deepEqual(reactionPlan(s(0, 0), null, 'like', false), { ok: true, reason: null, needLikes: 0 }, '좋아요는 언제나');
  assert.equal(reactionPlan(s(0, 5), 'dislike', 'like', false).ok, true);
  assert.equal(reactionPlan(s(0, 1), 'dislike', null, false).ok, true, '싫어요 취소는 언제나');
  assert.equal(reactionPlan(s(0, 1), 'dislike', 'dislike', false).ok, true, '그대로면 막지 않음');
  assert.deepEqual(reactionPlan(s(100, 0), null, 'like', true), { ok: false, reason: 'own_post', needLikes: 0 }, '내 글 거절');
  assert.equal(reactionPlan(s(100, 0), null, 'dislike', true).reason, 'own_post');
  assert.equal(reactionPlan(s(37, 3), null, 'dislike', false).needLikes, 3);
  assert.deepEqual(statsAfter(s(10, 0), 'like', 'dislike'), s(9, 1));
  assert.deepEqual(statsAfter(s(9, 1), 'dislike', null), s(9, 0));
  assert.deepEqual(statsAfter(s(9, 0), null, 'like'), s(10, 0));
  assert.deepEqual(statsAfter(s(9, 0), 'like', 'like'), s(9, 0));

  // 먼저 화면에 반영한 뒤 실패 (STATS-1): 서버에서 다시 못 받아도 안 된 좋아요가 남지 않음
  const first = { from: null, to: 'like' as Reaction | null };
  assert.deepEqual(statsWithChanges(s(9, 0), [first]), s(10, 0), '누르자마자');
  assert.equal(availableDislikes(statsWithChanges(s(9, 0), [first])), 1);
  first.to = first.from; // 인터넷 끊김 → 실패
  assert.deepEqual(statsWithChanges(s(9, 0), [first]), s(9, 0), '실패하면 누르기 전으로');
  assert.equal(availableDislikes(statsWithChanges(s(9, 0), [first])), 0, '없는 싫어요 권한이 생기지 않음');
  assert.deepEqual(statsWithChanges(s(9, 1), []), s(9, 1));
  // 겹친 두 요청: 하나만 실패하면 그것만 빠짐 (누가 먼저 끝나도 같음)
  assert.deepEqual(statsWithChanges(s(8, 0), [{ from: null, to: 'like' }, { from: null, to: null }]), s(9, 0));
  assert.deepEqual(statsWithChanges(s(8, 0), [{ from: null, to: null }, { from: null, to: 'like' }]), s(9, 0));
  assert.deepEqual(statsWithChanges(s(11, 0), [{ from: 'like', to: 'like' }, { from: 'like', to: null }]), s(10, 0),
    '좋아요 → 싫어요는 실패, 다른 글 좋아요 취소는 성공');
  // 시간 초과인데 서버에는 반영됨 → 그 글의 실제 값으로 셈
  assert.deepEqual(statsWithChanges(s(20, 1), [{ from: 'like', to: 'dislike' }]), s(19, 2));
  const p = post('x', '2026-12-22T10:00:00.000000Z', { likeCount: 3, myReaction: 'like' });
  assert.deepEqual([optimistic(p, null).likeCount, optimistic(p, null).myReaction], [2, null]);
  assert.deepEqual([optimistic(p, 'dislike').likeCount, optimistic(p, 'dislike').myReaction], [2, 'dislike']);
  assert.equal(optimistic({ ...p, myReaction: null }, 'like').likeCount, 4);
  assert.equal(optimistic({ ...p, likeCount: 0 }, null).likeCount, 0, '음수가 되지 않음');
  assert.equal(p.likeCount, 3, '원래 글은 그대로');
}

// ── 목표 카드 상태 ──
{
  const share = { postId: 'p1', ownerId: 'me', visibility: '친구만' as const, teamId: null, recordingUri: goal.recordingUri!, status: 'ready' as const, sharedAt: NOW };
  const shared: Goal = { ...goal, share };
  assert.equal(goalShareState(goal, 'me'), 'none');
  assert.equal(goalShareState(shared, 'someone-else'), 'none', '다른 계정으로 나눈 목표');
  assert.equal(goalShareState(shared, null), 'none', '로그아웃');
  assert.equal(goalShareState({ ...shared, share: { ...share, status: 'uploading' } }, 'me'), 'uploading');
  assert.equal(goalShareState({ ...shared, recordingUri: 'file:///new.m4a' }, 'me'), 'stale', '녹음 바뀜');
  assert.equal(goalShareState(shared, 'me'), 'shared');
  assert.equal(canManageShare(shared, 'me'), true);
  assert.equal(canManageShare(shared, 'other'), false);
  assert.equal(canManageShare(shared, null), false);
  assert.equal(canManageShare(goal, 'me'), false);

  // 서버에 이미 있는 글로 다시 잇기 (already_shared, ACCT-1): 지금 녹음이라고 단정하지 않음
  const found = { postId: 'p1', visibility: '모두' as const, teamId: null };
  const uri = goal.recordingUri!;
  const relink = (old: typeof share | null) => ({ ...goal, share: relinkedShare(found, 'me', uri, old, NOW) });
  assert.equal(goalShareState(relink(null), 'me'), 'stale', '폰에 기록이 없던 글 → 새 녹음으로 바꾸기가 보임');
  assert.equal(relink(null).share.status, 'ready');
  assert.equal(relink(null).share.visibility, '모두', '범위는 서버 값');
  assert.equal(canManageShare(relink(null), 'me'), true);
  assert.equal(goalShareState(relink({ ...share, postId: 'p0' }), 'me'), 'stale', '폰이 알던 글과 다른 글');
  assert.equal(goalShareState(relink({ ...share, recordingUri: 'file:///old.m4a' }), 'me'), 'stale', '그 글에 올리던 녹음이 다름');
  assert.equal(goalShareState(relink({ ...share, ownerId: 'other' }), 'me'), 'stale', '다른 계정의 기록');
  assert.equal(goalShareState(relink(share), 'me'), 'shared', '바로 그 글로 바로 이 녹음을 올리던 중이었음 (끝난 답만 못 받음)');
  const saved = parseGoals(JSON.stringify([relink(null)]))[0];
  assert.deepEqual(saved.share, relink(null).share, '저장했다 다시 읽어도 그대로');
  assert.equal(goalShareState(saved, 'me'), 'stale');

  const gone = applyServerStats(shared, undefined);
  assert.equal('share' in gone, false, '서버에 없으면 share 제거');
  assert.equal(gone.visibility, '나만', '이제 아무도 못 들으니 나만');
  assert.equal(gone.recordingUri, shared.recordingUri, '나머지는 그대로');
  const moved = applyServerStats(shared, { visibility: 'team', teamId: 't9' });
  assert.equal(moved.share!.visibility, '우리팀만');
  assert.equal(moved.share!.teamId, 't9');
  assert.equal(applyServerStats(shared, { visibility: '???', teamId: null }).share!.visibility, '친구만', '모르는 범위면 그대로');
  assert.equal(applyServerStats(shared, { visibility: 'friends', teamId: null }), shared, '바뀐 게 없으면 같은 목표');
  assert.equal(applyServerStats(goal, undefined), goal, 'share 없는 목표는 그대로');
  const up = { ...shared, share: { ...share, status: 'uploading' as const } };
  assert.equal(applyServerStats(up, { visibility: 'friends', teamId: null, status: 'ready' }).share!.status, 'ready', '서버가 다 올렸으면 따라감');
  assert.equal(applyServerStats(up, { visibility: 'friends', teamId: null, status: 'uploading' }), up);
  assert.equal(shared.share, share, '원래 목표는 안 바뀜');
}
// 재생 주소 다시 쓰기 (URL-1): 앞으로 들을 시간 + 1분보다 더 남았을 때만
{
  const e = { url: 'u', expiresAt: SIGNED_URL_SEC * 1000 }; // 0초에 받은 30분짜리
  assert.equal(urlUsable(undefined, 0), false);
  assert.equal(URL_MARGIN_SEC, 60);
  // 기본(모름) = 15분 녹음 1배속: 30분 - 16분 = 14분까지 다시 씀
  assert.equal(urlUsable(e, 14 * 60 * 1000), true);
  assert.equal(urlUsable(e, 14 * 60 * 1000 + 1), false);
  // 5분짜리 남음: 30분 - 6분 = 24분까지
  assert.equal(urlUsable(e, 24 * 60 * 1000, 300), true);
  assert.equal(urlUsable(e, 24 * 60 * 1000 + 1, 300), false);
  // 15분 녹음을 0.5배속(30분) → 30분짜리 주소로는 모자람 → 새로 받음
  assert.equal(urlUsable(e, 0, 1800), false);
  assert.equal(urlUsable(e, 0, Number.NaN), urlUsable(e, 0), '이상한 값은 기본(15분)');
  assert.equal(urlUsable(e, 0, -5), urlUsable(e, 0));
  // 새 주소 길이: 기본 30분, 길게 들을 땐 늘림 (1시간까지). 새로 받은 주소는 곧바로 다시 쓸 수 있어야 함
  assert.equal(signedUrlSec(), SIGNED_URL_SEC);
  assert.equal(signedUrlSec(300), SIGNED_URL_SEC);
  assert.equal(signedUrlSec(1800), 1800 + 2 * URL_MARGIN_SEC);
  assert.equal(signedUrlSec(99999), MAX_SIGNED_URL_SEC);
  for (const need of [undefined, 0, 300, 900, 1800, 3000]) {
    const sec = signedUrlSec(need);
    assert.ok(urlUsable({ url: 'u', expiresAt: sec * 1000 }, 0, need), `새 주소는 바로 쓸 수 있음: ${need}`);
  }
  assert.ok(MAX_SIGNED_URL_SEC >= 2 * MAX_DURATION_SEC + 2 * URL_MARGIN_SEC, '15분 녹음을 0.5배속으로 들어도 한 주소로 끝까지');
}

// ── 안내 문구 ──
assert.deepEqual(joinResultMessage('joined', 'A'), { msg: '{team} 팀에 들어왔어요! 🎉', params: { team: 'A' } });
assert.deepEqual(joinResultMessage('joined', null), { msg: '{team} 팀에 들어왔어요! 🎉', params: { team: '' } });
assert.deepEqual(joinResultMessage('too_many_teams', 'A'), { msg: '팀은 만들기 5개, 들어가기 20개까지예요' });
for (const r of JOIN_STATUSES) assert.ok(KNOWN.has(joinResultMessage(r, 'A').msg), `팀 결과 문구: ${r}`);
for (const r of FRIEND_RESULTS) assert.ok(KNOWN.has(friendResultMessage(r)), `친구 결과 문구: ${r}`);
assert.equal(friendResultMessage('accepted'), '친구가 되었어요! 🎉');
assert.equal(REPORT_REASONS.length, 9);
assert.deepEqual(REPORT_REASONS.map((r) => r.id), ['spam', 'abuse', 'hate', 'sexual', 'violence', 'privacy', 'copyright', 'child_safety', 'other']);
for (const r of REPORT_REASONS) assert.ok(KNOWN.has(r.label), `신고 이유 문구: ${r.id}`);

assert.equal(serverErrorCode({ message: 'not_found', code: 'P0001' }), 'not_found');
assert.equal(serverErrorCode(new Error('rate_limited')), 'rate_limited');
assert.equal(serverErrorCode({ message: 'not_found ' }), null, '정확히 같을 때만');
assert.equal(serverErrorCode({ message: 'NOT_FOUND' }), null);
assert.equal(serverErrorCode('not_found'), null);
assert.equal(serverErrorCode(null), null);
const GENERIC = '문제가 생겼어요. 잠시 후 다시 해 주세요';
for (const code of SERVER_ERROR_CODES) {
  const m = sharingErrorMessage({ message: code });
  assert.ok(KNOWN.has(m) && m !== GENERIC, `서버 코드 문구: ${code}`);
}
assert.equal(new Set(SERVER_ERROR_CODES.map((c) => sharingErrorMessage({ message: c }))).size, SERVER_ERROR_CODES.length, '코드마다 다른 문장');
const TOO_BIG = '녹음이 너무 커요 (16MB까지). 조금 짧게 다시 녹음해 주세요';
const BAD_FILE = '올릴 수 없는 녹음 파일이에요 (16MB까지, m4a·webm)';
assert.equal(sharingErrorMessage({ message: 'Payload too large', status: 413, statusCode: '413' }), TOO_BIG);
assert.equal(sharingErrorMessage({ message: 'The object exceeded the maximum allowed size', status: 400, statusCode: '413' }), TOO_BIG);
assert.equal(sharingErrorMessage({ message: 'invalid_mime_type', status: 415 }), BAD_FILE);
assert.equal(sharingErrorMessage({ message: 'x', status: 400, statusCode: '415' }), BAD_FILE);
assert.equal(sharingErrorMessage(new Error('recording_missing')), '녹음을 찾을 수 없어요. 다시 녹음해 주세요');
assert.equal(sharingErrorMessage(new Error('recording_too_big')), TOO_BIG);
assert.equal(sharingErrorMessage(new Error('unsupported_audio')), BAD_FILE);
assert.equal(sharingErrorMessage(new Error('timeout')), '인터넷이 느려요. 다시 해 볼까요?');
assert.equal(sharingErrorMessage(new Error('어느 팀에 보여 줄지 골라 주세요')), '어느 팀에 보여 줄지 골라 주세요', 'postArgs 문장을 던진 오류');
assert.equal(sharingErrorMessage(new TypeError('Failed to fetch')), '인터넷 연결을 확인해 주세요', '나머지는 로그인 안내와 같게');
assert.equal(sharingErrorMessage({ message: 'something odd' }), GENERIC);
assert.equal(sharingErrorMessage(undefined), GENERIC);
assert.equal(sharingErrorMessage({ message: 'app_outdated', code: 'P0001' }), '앱을 최신 버전으로 업데이트해 주세요');
assert.equal(sharingErrorMessage(new Error('consent_invalid')), sharingErrorMessage({ message: 'consent_invalid' }), '폰에서 던진 consent_invalid 도 같은 안내');
// 사람에 대한 일의 'not_found' 는 "연습"이 아니라 사람·요청이 없다는 안내 (VC-3)
{
  const m = personErrorMessage({ message: 'not_found' });
  assert.ok(KNOWN.has(m) && !m.includes('연습'), '사람을 못 찾음 문구');
  assert.notEqual(m, sharingErrorMessage({ message: 'not_found' }));
  assert.equal(personErrorMessage({ message: 'rate_limited' }), sharingErrorMessage({ message: 'rate_limited' }), '나머지는 같게');
  assert.equal(personErrorMessage(undefined), GENERIC);
}
// 저장소에 파일이 없음 (지워졌거나 볼 수 없게 된 글, E2E-10)
assert.equal(isFileGone({ message: 'Object not found', status: 400, statusCode: '404', error: 'not_found' }), true);
assert.equal(isFileGone({ message: 'x', code: 'NoSuchKey' }), true);
assert.equal(isFileGone({ message: 'Object not found' }), true);
assert.equal(isFileGone({ message: 'Bucket not found', statusCode: '404' }), false, '버킷이 없는 건 설정 실수');
assert.equal(isFileGone({ message: 'Failed to fetch' }), false);
assert.equal(isFileGone({ message: 'jwt expired', statusCode: '400' }), false);
assert.equal(isFileGone(undefined), false);

// 이미 가입한 계정으로만 로그인 (GATE-1): 없는 이메일이면 Supabase 가 422 otp_disabled
assert.equal(isNoAccountError({ name: 'AuthApiError', status: 422, code: 'otp_disabled', message: 'Signups not allowed for otp' }), true);
assert.equal(isNoAccountError({ message: 'Signups not allowed for otp' }), true, '코드가 없어도 문장으로');
assert.equal(isNoAccountError({ code: 'otp_disabled' }), true);
assert.equal(isNoAccountError({ code: 'over_email_send_rate_limit', status: 429, message: 'rate limit' }), false);
assert.equal(isNoAccountError({ code: 'otp_expired', message: 'Token has expired or is invalid' }), false);
assert.equal(isNoAccountError(new Error('timeout')), false);
assert.equal(isNoAccountError(null), false);
assert.equal(isNoAccountError('otp_disabled'), false);

// ── 상수 ──
assert.equal(MAX_UPLOAD_BYTES, 16777216, '16MB (C4)');
assert.equal(TERMS_VERSION, '1.1');
assert.equal(CONSENT_VERSION, 'guardian-1');

// ── SQL 계약 검사 ──
{
  const root = new URL('../', import.meta.url);
  const dir = new URL('supabase/migrations/', root);
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  // 주석(-- …, /* … */)은 빼고 봄. 글자('…')와 E'…' 안의 -- 는 그대로 둠
  const stripComments = (sql: string) => {
    let out = '';
    let i = 0;
    while (i < sql.length) {
      const ch = sql[i];
      if (ch === "'") {
        const escapes = i > 0 && /[eE]/.test(sql[i - 1]) && !/\w/.test(sql[i - 2] ?? ' ');
        let j = i + 1;
        while (j < sql.length) {
          if (escapes && sql[j] === '\\') { j += 2; continue; }
          if (sql[j] === "'") { if (sql[j + 1] === "'") { j += 2; continue; } break; }
          j++;
        }
        out += sql.slice(i, j + 1);
        i = j + 1;
      } else if (ch === '-' && sql[i + 1] === '-') {
        while (i < sql.length && sql[i] !== '\n') i++;
      } else if (ch === '/' && sql[i + 1] === '*') {
        const end = sql.indexOf('*/', i + 2);
        i = end < 0 ? sql.length : end + 2;
      } else {
        out += ch;
        i++;
      }
    }
    return out;
  };
  const sqlByFile = files.map((f) => ({ f, raw: readFileSync(new URL(f, dir), 'utf8') }));
  const sql = sqlByFile.map((x) => stripComments(x.raw)).join('\n');
  const need = ['20261220000000_profiles.sql', '20261222000100_sharing_base.sql', '20261222000200_sharing_social.sql', '20261222000300_sharing_ops.sql'];
  for (const f of need) assert.ok(files.includes(f), `마이그레이션 파일이 있어야 해요: ${f}`);

  // 서버가 던지는 코드는 전부 앱이 아는 코드 (§A.8), 앱이 아는 코드는 전부 서버 어딘가에서 던짐
  const raised = new Set([...sql.matchAll(/raise\s+exception\s+'([a-z_]+)'/gi)].map((m) => m[1]));
  for (const code of raised) assert.ok((SERVER_ERROR_CODES as readonly string[]).includes(code), `앱이 모르는 서버 에러 코드: ${code}`);
  for (const code of SERVER_ERROR_CODES) assert.ok(raised.has(code), `서버가 한 번도 안 던지는 코드: ${code}`);
  assert.ok(!/raise\s+exception\s+'not signed in'/i.test(sql), "000 파일의 'not signed in' 은 'not_signed_in' 으로 고쳐야 해요");

  // SHARING.md §A.8 목록과 같은 순서·같은 값
  const doc = readFileSync(new URL('supabase/SHARING.md', root), 'utf8');
  const a8 = doc.split('\n').find((l) => l.startsWith('`not_signed_in,'));
  assert.ok(a8, 'SHARING.md §A.8 줄을 찾을 수 있어야 해요');
  assert.deepEqual(a8!.slice(1, a8!.indexOf('`', 1)).split(',').map((s) => s.trim()), [...SERVER_ERROR_CODES]);
  assert.equal(SERVER_ERROR_CODES.length, 30);

  // 운영자 알림(Discord)의 신고 이유 이름 = 앱의 신고 이유 이름
  const alertSql = sql.slice(sql.indexOf('function private.notify_new_report()'), sql.indexOf('function private.remind_open_reports()'));
  assert.ok(alertSql.length > 0, '신고 알림 함수가 있어야 해요');
  const alertLabels = new Map([...alertSql.matchAll(/when '([a-z_]+)' then '([^']+)'/g)].map((m) => [m[1], m[2]]));
  alertLabels.set('other', /else '([^']+)' end;/.exec(alertSql.slice(alertSql.indexOf("when 'child_safety'")))?.[1] ?? '');
  for (const r of REPORT_REASONS) assert.equal(alertLabels.get(r.id), r.label, `알림의 신고 이유 이름: ${r.id}`);

  // 씨앗 값과 한도
  const seed = (k: string) => new RegExp(`'${k}'\\s*,\\s*'([^']*)'`).exec(sql)?.[1];
  assert.equal(seed('terms_version'), TERMS_VERSION, '약관 버전 씨앗');
  assert.equal(seed('consent_version'), CONSENT_VERSION, '보호자 동의 버전 씨앗');
  // 받아 주는 버전 목록(있으면)에 이 앱의 버전이 들어 있어야 함 (TERMS-1)
  const listed = (k: string) => seed(k)?.split(',').map((v) => v.trim());
  if (listed('terms_versions_accepted')) assert.ok(listed('terms_versions_accepted')!.includes(TERMS_VERSION), '약관 버전 목록');
  if (listed('consent_versions_accepted')) assert.ok(listed('consent_versions_accepted')!.includes(CONSENT_VERSION), '보호자 동의 버전 목록');
  assert.ok(sql.includes('16777216'), '16MB 한도가 SQL에 있어야 해요');
  assert.ok(!sql.includes('20971520'), '옛 20MB 한도가 SQL에 남아 있어요');
  assert.equal(MAX_UPLOAD_BYTES, 16777216);
  // 앱이 부르는 새 서버 함수·인자 (REPL-1, ACCT-1)
  assert.match(sql, /function\s+public\.my_post_for_goal\s*\(\s*p_client_goal_id\s+text\s*\)/i, 'my_post_for_goal(p_client_goal_id text)');
  assert.match(sql, /p_replace\s+boolean\s+default\s+false/i, 'create_post 의 p_replace boolean default false');
  assert.match(sql, /function\s+public\.finish_post\s*\(\s*p_post_id\s+uuid\s*\)\s*returns\s+text/i, 'finish_post 는 옛 녹음 경로(text)를 돌려줌');
  assert.ok(sql.includes(INVITE_ALPHABET), '초대 코드 글자 목록이 SQL에 있어야 해요');
  // PostgreSQL 정규식의 \b 는 "단어 경계"가 아니라 백스페이스 (\y 를 써야 함)
  for (const { f, raw } of sqlByFile) assert.ok(!stripComments(raw).includes('\\b'), `${f}: SQL에 \\b 가 있어요 (\\y 를 쓰세요)`);
}

// ── 앱 업데이트 알림 (app_outdated 를 한 번 들으면 계속 기억) ──
{
  let heard = 0;
  const off = onAppOutdated(() => { heard++; });
  noteServerError({ message: 'rate_limited' });
  noteServerError(new Error('timeout'));
  assert.equal(heard, 0, '다른 오류는 무시');
  assert.equal(appOutdatedSeen(), false);
  noteServerError({ message: 'app_outdated', code: 'P0001' });
  assert.equal(heard, 1);
  assert.equal(appOutdatedSeen(), true, '기억함');
  off();
  noteServerError({ message: 'app_outdated' });
  assert.equal(heard, 1, '해제하면 안 부름');
  assert.equal(appOutdatedSeen(), true);
}

// ── 시간 제한 (비동기라 맨 끝) ──
{
  assert.equal(await withTimeout(1000, async () => 'ok'), 'ok');
  let seen: AbortSignal | null = null;
  await assert.rejects(
    withTimeout(20, (signal) => { seen = signal; return new Promise(() => {}); }),
    (e: Error) => e.message === 'timeout',
  );
  assert.equal((seen as AbortSignal | null)?.aborted, true, '시간이 지나면 취소 신호');
  await assert.rejects(withTimeout(1000, async () => { throw new Error('not_found'); }), (e: Error) => e.message === 'not_found');
  // 취소 신호를 따르는 일: 취소 오류도 'timeout' 으로
  await assert.rejects(
    withTimeout(20, (signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('AbortError'))))),
    (e: Error) => e.message === 'timeout',
  );
}

// ── 폰이 아는 글과 서버의 글이 어긋났을 때 (src/sharing/goalPost.ts) ──
{
  const err = (code: string) => ({ message: code });
  const offline = new TypeError('Failed to fetch');
  type Server = { posts: string[]; found: FoundPost | null; removeFails?: unknown; findFails?: unknown };
  const calls: string[] = [];
  const fake = (s: Server) => ({
    remove: async (id: string) => {
      calls.push(`remove ${id}`);
      if (s.removeFails) throw s.removeFails;
      if (!s.posts.includes(id)) throw err('not_found');
      s.posts = s.posts.filter((p) => p !== id);
      if (s.found?.postId === id) s.found = null;
    },
    find: async (goalId: string) => {
      calls.push(`find ${goalId}`);
      if (s.findFails) throw s.findFails;
      return s.found;
    },
  });
  const post = (postId: string, status: FoundPost['status'] = 'ready'): FoundPost => ({ postId, status, visibility: '모두', teamId: null });

  // 보통: 아는 글을 바로 지움
  const plain: Server = { posts: ['p1'], found: post('p1') };
  await deleteGoalPost(fake(plain), 'g1', 'p1');
  assert.deepEqual(plain.posts, []);
  assert.deepEqual(calls.splice(0), ['remove p1'], '더 묻지 않음');
  // 녹음 바꾸기가 서버에서는 끝났는데 답을 못 받음: 폰은 p1, 서버에는 p2 → p2 를 찾아 지움 (VC-1)
  const swapped: Server = { posts: ['p2'], found: post('p2') };
  await deleteGoalPost(fake(swapped), 'g1', 'p1');
  assert.deepEqual(swapped.posts, [], '공개된 새 글이 서버에 남지 않음');
  assert.deepEqual(calls.splice(0), ['remove p1', 'find g1', 'remove p2']);
  // 정말 없음 → 조용히 끝
  await deleteGoalPost(fake({ posts: [], found: null }), 'g1', 'p1');
  // 찾은 글이 그사이 지워짐 → 조용히 끝
  await deleteGoalPost(fake({ posts: [], found: post('p2') }), 'g1', 'p1');
  // 못 물어봄·다른 오류 → 지운 척하지 않음
  await assert.rejects(deleteGoalPost(fake({ posts: ['p2'], found: null, findFails: offline }), 'g1', 'p1'), (e) => e === offline);
  const denied = err('not_member');
  calls.splice(0);
  await assert.rejects(deleteGoalPost(fake({ posts: ['p1'], found: null, removeFails: denied }), 'g1', 'p1'), (e) => e === denied);
  assert.deepEqual(calls.splice(0), ['remove p1'], "'not_found' 가 아니면 찾지 않음");
  await assert.rejects(deleteGoalPost({ remove: async (id) => { throw id === 'p1' ? err('not_found') : offline; }, find: async () => post('p2') }, 'g1', 'p1'),
    (e) => e === offline, '찾은 글을 못 지움');

  // 나눔 기록 다시 잇기
  const share = { postId: 'p1', ownerId: 'me', visibility: '친구만' as const, teamId: null, recordingUri: goal.recordingUri!, status: 'ready' as const, sharedAt: NOW };
  const shared: Goal = { ...goal, share };
  assert.equal(relinkMissing(shared, undefined, 'me'), shared, '못 물어봤으면 그대로');
  assert.equal('share' in relinkMissing(shared, null, 'me'), false, '서버에 없으면 나눔 기록을 뺌');
  assert.equal(relinkMissing(goal, null, 'me'), goal, '나눔 기록이 없던 목표는 그대로');
  assert.equal(relinkMissing(goal, post('p2'), 'me'), goal);
  const back = relinkMissing(shared, { ...post('p2'), visibility: '우리팀만', teamId: 't1' }, 'me');
  assert.deepEqual(back.share, { ...share, postId: 'p2', visibility: '우리팀만', teamId: 't1', recordingUri: 'server:p2' });
  assert.equal(goalShareState(back, 'me'), 'stale', '어떤 녹음인지 모름 → 새 녹음으로 바꾸기가 보임');
  assert.equal(goalShareState(relinkMissing(shared, post('p2', 'uploading'), 'me'), 'me'), 'uploading', '올리다 만 글이면 이어서');
  assert.deepEqual(parseGoals(JSON.stringify([back]))[0].share, back.share, '저장했다 다시 읽어도 그대로');
  assert.equal(shared.share, share, '원래 목표는 안 바뀜');

  // 마지막 답(finish_post)을 못 받음
  const saw = (p: FoundPost | null) => async () => p;
  assert.equal(await finishedAnyway(saw(post('p2')), 'g1', 'p2', offline), true, '서버에서는 다 올라감');
  assert.equal(await finishedAnyway(saw(post('p2', 'uploading')), 'g1', 'p2', offline), false);
  assert.equal(await finishedAnyway(saw(post('p1')), 'g1', 'p2', offline), false, '아직 옛 글이 보임');
  assert.equal(await finishedAnyway(saw(null), 'g1', 'p2', offline), false);
  assert.equal(await finishedAnyway(saw(post('p2')), 'g1', 'p2', err('upload_invalid')), false, '서버가 거절한 것');
  assert.equal(await finishedAnyway(async () => { throw offline; }, 'g1', 'p2', offline), false, '물어보지도 못함');

  // 하루 한도 vs 주인 잃은 파일 (E2E-9)
  const DAILY = '연습 올리기는 하루에 10개까지예요. 내일 다시 해 주세요';
  assert.ok(KNOWN.has(DAILY));
  assert.equal(sharingErrorMessage(new Error(DAILY)), DAILY, '던진 문장이 그대로 보임');
  const tries = (...results: unknown[]) => {
    const left = [...results];
    return async () => { const x = left.shift(); if (x !== 'ok') throw x; return 'post'; };
  };
  const limited = err('rate_limited');
  const never = async (): Promise<number> => { throw new Error('부르면 안 됨'); };
  assert.equal(await createWithCleanup(tries('ok'), never), 'post');
  assert.equal(await createWithCleanup(tries(limited, 'ok'), async () => 3), 'post', '파일을 정리하고 다시');
  await assert.rejects(createWithCleanup(tries(limited, 'ok'), async () => 0), (e: Error) => e.message === DAILY, '정리할 파일이 없음 → 하루 한도');
  await assert.rejects(createWithCleanup(tries(limited, limited), async () => 3), (e: Error) => e.message === DAILY, '정리해도 막힘 → 하루 한도');
  await assert.rejects(createWithCleanup(tries(limited, denied), async () => 3), (e) => e === denied, '다시 했을 때의 다른 오류');
  await assert.rejects(createWithCleanup(tries(limited), async () => { throw offline; }), (e) => e === limited, '정리를 못 해 봄 → 원래 오류');
  await assert.rejects(createWithCleanup(tries(denied), never), (e) => e === denied);
}

console.log('나눔 테스트 통과 ✅');
