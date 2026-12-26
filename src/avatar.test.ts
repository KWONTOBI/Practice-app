// 프로필 이모지·사진 규칙 검사: node src/avatar.test.ts
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import {
  AVATAR_AUDIENCES, AVATAR_BUCKET, AVATAR_EMOJI, avatarAudiences, avatarKey, centerSquare, isAvatarEmoji, isPhotoData, keepsUrl,
  MAX_AVATAR_BYTES, needsPerson, parseLocalAvatar, parseServerAvatar, PEOPLE_BATCH, PEOPLE_FRESH_MS, personBatches, photoBytes,
  photoFromBase64, photoFromBytes, photoToBuffer, resolveAvatar, shownOf, toServerAudience, type LocalAvatar, type ServerAvatar,
} from './avatar/avatar.ts';

// ── 이모지 목록: 100개, 겹치지 않음, 서버 목록과 같음 ──
const emoji = AVATAR_EMOJI.flatMap((g) => g.items);
assert.equal(emoji.length, 100);
assert.equal(new Set(emoji).size, 100, '같은 이모지가 두 번 있어요');
assert.ok(isAvatarEmoji('🎸') && !isAvatarEmoji('💩') && !isAvatarEmoji('') && !isAvatarEmoji(null) && !isAvatarEmoji('🎸🎸'));
const dir = new URL('../supabase/migrations/', import.meta.url);
const sql = readdirSync(dir).sort().map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
const list = /function private\.avatar_emoji_ok[\s\S]*?array\[([\s\S]*?)\]\)/.exec(sql)?.[1];
assert.ok(list, 'SQL의 이모지 목록을 찾을 수 있어야 해요');
assert.deepEqual([...list!.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort(), [...emoji].sort(), '앱과 서버의 이모지 목록이 달라요');
assert.ok(sql.includes(`values ('${AVATAR_BUCKET}', '${AVATAR_BUCKET}', false, ${MAX_AVATAR_BYTES}, array['image/jpeg'])`), '사진 저장소 이름·한도가 서버와 달라요');

// ── 누구에게 보일지: 만 14세 미만은 "모두" 없음, 사진은 나만 ──
assert.deepEqual(avatarAudiences(false, true), AVATAR_AUDIENCES);
assert.deepEqual(avatarAudiences(false, false), ['나만', '우리팀만', '모두']);
assert.deepEqual(avatarAudiences(true, false), ['나만', '우리팀만']);
assert.deepEqual(avatarAudiences(true, true), ['나만']);
assert.deepEqual(AVATAR_AUDIENCES.map(toServerAudience), [null, 'team', 'all']); // 나만 = 서버에 안 보냄

// ── 사진: 파일 내용 ↔ 글자 ──
for (const n of [3, 4, 5, 300, 20001]) {
  const bytes = Uint8Array.from({ length: n }, (_, i) => (i === 0 ? 0xff : i === 1 ? 0xd8 : (i * 37) % 256));
  const text = photoFromBytes(bytes.buffer);
  assert.equal(text, photoFromBase64(Buffer.from(bytes).toString('base64')), `${n}바이트: 다른 도구와 같은 결과`);
  assert.equal(photoBytes(text!), n);
  assert.deepEqual(new Uint8Array(photoToBuffer(text!)), bytes, `${n}바이트: 되돌리면 그대로`);
}
assert.equal(photoFromBytes(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]).buffer), null); // PNG
assert.equal(photoFromBytes(new ArrayBuffer(0)), null);
const big = new Uint8Array(MAX_AVATAR_BYTES + 1); big[0] = 0xff; big[1] = 0xd8;
assert.equal(photoFromBytes(big.buffer), null);
assert.notEqual(photoFromBytes(big.slice(0, MAX_AVATAR_BYTES).buffer), null);
assert.ok(!isPhotoData(photoFromBase64(Buffer.from(big).toString('base64'))));
assert.ok(!isPhotoData('https://example.com/a.jpg') && !isPhotoData('data:image/png;base64,AAAA') && !isPhotoData('data:image/jpeg;base64,') && !isPhotoData('data:image/jpeg;base64,A B'));
assert.throws(() => photoToBuffer('data:image/jpeg;base64,'), /photo_unreadable/);
assert.deepEqual(centerSquare(400, 300), { originX: 50, originY: 0, width: 300, height: 300 });
assert.deepEqual(centerSquare(301, 1000), { originX: 0, originY: 349, width: 301, height: 301 });

// ── 이 기기에 저장한 것 읽기 ──
const photo = photoFromBase64('/9j/4AAQ');
assert.notEqual(avatarKey('a'), avatarKey('b')); // 계정마다 따로
const back = (v: unknown) => parseLocalAvatar(JSON.stringify(v));
assert.deepEqual(back({ picture: { emoji: '🐶' }, audience: '모두', path: 'x' }), { picture: { emoji: '🐶' }, audience: '모두' });
assert.deepEqual(back({ picture: { photo }, audience: '우리팀만', path: 'u/1.jpg' }), { picture: { photo }, audience: '우리팀만', path: 'u/1.jpg' });
assert.deepEqual(back({ picture: { photo }, audience: '나만', path: 3 }), { picture: { photo }, audience: '나만' });
for (const bad of [null, {}, [], 'x', { picture: { emoji: '💩' }, audience: '모두' }, { picture: { emoji: '🐶' }, audience: '친구만' }, { picture: { photo: 'http://x' }, audience: '나만' }, { picture: null, audience: '나만' }]) {
  assert.equal(back(bad), null);
}
assert.equal(parseLocalAvatar(null), null);
assert.equal(parseLocalAvatar('{oops'), null);

// ── 서버 답 읽기 ──
assert.equal(parseServerAvatar(undefined), null);
assert.deepEqual(parseServerAvatar({ emoji: '🐶', photo_path: null, audience: 'all', hidden: false }), { emoji: '🐶', path: null, audience: 'all', hidden: false });
assert.deepEqual(parseServerAvatar({ emoji: '', photo_path: 'u/1.jpg', audience: '?', hidden: 'yes' }), { emoji: null, path: 'u/1.jpg', audience: 'team', hidden: false }); // 모르면 좁은 쪽

// ── 이 기기 것 vs 서버 것 ──
const only: LocalAvatar = { picture: { emoji: '🐶' }, audience: '나만' };
const team: LocalAvatar = { picture: { photo }, audience: '우리팀만', path: 'u/1.jpg' };
const srv = (o: Partial<ServerAvatar>): ServerAvatar => ({ emoji: null, path: null, audience: 'team', hidden: false, ...o });
assert.equal(resolveAvatar(null, undefined), null);
assert.equal(resolveAvatar(null, null), null);
assert.deepEqual(resolveAvatar(team, undefined), { picture: { photo }, remotePath: null, audience: '우리팀만', hidden: false }); // 인터넷 없음 → 이 기기 것
assert.deepEqual(resolveAvatar(only, null)?.picture, { emoji: '🐶' }); // 나만은 서버에 없는 게 정상
assert.equal(resolveAvatar(team, null), null); // 다른 기기에서 지움
assert.deepEqual(resolveAvatar(only, srv({ emoji: '🎸', audience: 'all' })), { picture: { emoji: '🎸' }, remotePath: null, audience: '모두', hidden: false }); // 다른 기기에서 바꿈
assert.deepEqual(resolveAvatar(team, srv({ path: 'u/1.jpg' })), { picture: { photo }, remotePath: null, audience: '우리팀만', hidden: false }); // 같은 사진 → 안 내려받음
assert.deepEqual(resolveAvatar(team, srv({ path: 'u/2.jpg', hidden: true })), { picture: null, remotePath: 'u/2.jpg', audience: '우리팀만', hidden: true });
assert.equal(resolveAvatar(only, srv({ hidden: true }))?.hidden, true); // 숨김 표시만 남아 있어도 알려 줌

// ── 다른 사람 것: 5분마다, 100명씩, 사진 주소는 남은 시간이 넉넉하면 그대로 ──
const T = 1_800_000_000_000;
assert.equal(needsPerson(undefined, T), true);
assert.equal(needsPerson({ shown: null, at: T - PEOPLE_FRESH_MS + 1 }, T), false); // 없다는 답도 기억
assert.equal(needsPerson({ shown: null, at: T - PEOPLE_FRESH_MS }, T), true);
assert.equal(needsPerson({ shown: null, at: T + 1 }, T), true); // 폰 시계를 뒤로 돌림
assert.equal(needsPerson({ shown: null, at: T - 1000 }, T, T - 500), true); // 손으로 새로고침
assert.equal(needsPerson({ shown: null, at: T - 100 }, T, T - 500), false);
const person = { shown: { uri: 'https://x/1' }, at: T, path: 'p/1.jpg', until: T + 11 * 60_000 };
assert.equal(keepsUrl(person, 'p/1.jpg', T), true);
assert.equal(keepsUrl(person, 'p/2.jpg', T), false); // 다른 사진으로 바꿈
assert.equal(keepsUrl(person, 'p/1.jpg', T + 2 * 60_000), false); // 곧 끝날 주소
assert.equal(keepsUrl({ shown: { emoji: '🐶' }, at: T }, 'p/1.jpg', T), false);
assert.equal(keepsUrl(undefined, 'p/1.jpg', T), false);
const many = Array.from({ length: PEOPLE_BATCH * 2 + 1 }, (_, i) => `u${i}`);
assert.deepEqual(personBatches([...many, 'u0', '']).map((b) => b.length), [100, 100, 1]);
assert.deepEqual(personBatches([]), []);
assert.deepEqual(shownOf({ photo }), { uri: photo });
assert.deepEqual(shownOf({ emoji: '🐶' }), { emoji: '🐶' });

// ── 앱 설정: 마이크 권한을 끄지 않음, 안드로이드 카메라 권한 없음, 14개 언어에 사진 안내 ──
const root = new URL('../', import.meta.url);
const app = JSON.parse(readFileSync(new URL('app.json', root), 'utf8')).expo;
const picker = app.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-image-picker')?.[1];
assert.ok(picker?.photosPermission && picker.cameraPermission, '사진 권한 안내가 app.json 에 있어야 해요');
assert.equal(typeof picker.microphonePermission, 'string', 'false 로 두면 안드로이드에서 녹음이 막혀요');
assert.ok(app.android.blockedPermissions.includes('android.permission.CAMERA'));
for (const file of Object.values(app.locales) as string[]) {
  const { ios } = JSON.parse(readFileSync(new URL(file, root), 'utf8'));
  assert.ok(ios.NSPhotoLibraryUsageDescription && ios.NSCameraUsageDescription && ios.NSMicrophoneUsageDescription, `${file}: 권한 안내 빠짐`);
}

console.log('프로필 이모지·사진 테스트 통과 ✅');
