// 번역 검사: node src/i18n.test.ts
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fill, koT, placeholders } from './i18n/fill.ts';
import { DEFAULT_LANG, LANGUAGES, parseLangChoice, pickLanguage, toLang } from './i18n/languages.ts';
import { KO_MESSAGES } from './i18n/messages.ts';
import { DICTS, translate, translateValue } from './i18n/index.ts';
import { GOAL_TYPES, INSTRUMENTS, LICK_SOURCES, VISIBILITY, describeGoal, visibilityName } from './goals.ts';
import { ONBOARDING_CARDS, PURPOSE, parseOnboardingSeen } from './onboarding.ts';

// 폰 언어 → 앱 언어
assert.equal(toLang('pt-BR'), 'pt');
assert.equal(toLang('zh_Hant_TW'), 'zh');
assert.equal(toLang('in'), 'id'); // 옛 안드로이드의 인도네시아어 코드
assert.equal(toLang('EN-us'), 'en');
assert.equal(toLang('ar'), null);
assert.equal(toLang(null), null);
assert.equal(pickLanguage(['ar-SA', 'ja-JP', 'en']), 'ja'); // 지원 안 하는 언어는 건너뜀
assert.equal(pickLanguage(['ar', 'he']), DEFAULT_LANG); // 하나도 없으면 한국어
assert.equal(pickLanguage([]), 'ko');

// 저장된 선택 읽기
assert.equal(parseLangChoice(null), 'auto');
assert.equal(parseLangChoice('"ja"'), 'ja');
assert.equal(parseLangChoice('"auto"'), 'auto');
assert.equal(parseLangChoice('"xx"'), 'auto');
assert.equal(parseLangChoice('{broken'), 'auto');

// 빈칸 채우기
assert.equal(fill('{n}초 뒤로', { n: 5 }), '5초 뒤로');
assert.equal(fill('{a}와 {b}', { a: 1 }), '1와 {b}'); // 모르는 빈칸은 그대로
assert.deepEqual(placeholders('{min}%까지 {max}'), ['max', 'min']);

// 번역 함수
assert.equal(translate('ko', '{n}초 뒤로', { n: 5 }), '5초 뒤로');
assert.equal(translateValue('ko', '우쿨렐레 아님'), '우쿨렐레 아님'); // 직접 적은 글자는 그대로
assert.notEqual(translateValue('en', '교재'), '교재'); // 아는 값은 번역
assert.equal(describeGoal('릭', { lickFrom: '교재', book: '재즈 교본' }, koT), '출처: 교재 『재즈 교본』');

// 처음 안내: 봤는지 읽기 (깨진 값이면 다시 보여 줌), 카드 4장
assert.equal(parseOnboardingSeen(null), false);
assert.equal(parseOnboardingSeen('true'), true);
assert.equal(parseOnboardingSeen('"yes"'), false);
assert.equal(parseOnboardingSeen('{oops'), false);
assert.equal(ONBOARDING_CARDS.length, 4);
assert.equal(PURPOSE.length, 4);

// 저장되는 값(종류·악기·공개 범위)은 모두 번역 목록에 있어야 함
const known = new Set<string>(KO_MESSAGES);
for (const v of [...GOAL_TYPES, ...LICK_SOURCES, ...INSTRUMENTS, ...VISIBILITY.map(visibilityName)]) assert.ok(known.has(v), `번역 목록에 없음: ${v}`);
assert.equal(new Set(KO_MESSAGES).size, KO_MESSAGES.length, '번역 목록에 같은 문장이 두 번 있어요');

// 모든 언어 사전: 빠진 문장·빈 문장·빈칸 이름 다름·한국어 남은 것 검사
assert.equal(Object.keys(DICTS).length, LANGUAGES.length - 1);
const HANGUL = /[가-힣]/;
for (const [lang, dict] of Object.entries(DICTS)) {
  assert.equal(Object.keys(dict).length, KO_MESSAGES.length, `${lang}: 문장 수가 달라요`);
  for (const key of KO_MESSAGES) {
    const text = dict[key];
    assert.ok(typeof text === 'string' && text.trim().length > 0, `${lang}: 비어 있음 → ${key}`);
    assert.deepEqual(placeholders(text), placeholders(key), `${lang}: 빈칸 {..} 이 달라요 → ${key}`);
    assert.ok(!HANGUL.test(text), `${lang}: 아직 한국어 → ${key}`);
  }
}

// 목록에 있지만 코드 어디에서도 안 쓰는 문장 찾기 (지운 화면의 문장이 남지 않게)
const files: string[] = [];
const walk = (dir: string) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { if (f !== 'locales') walk(p); }
    else if (/\.tsx?$/.test(f) && !f.endsWith('.test.ts') && f !== 'messages.ts') files.push(p);
  }
};
walk(new URL('.', import.meta.url).pathname);
// 줄 첫머리 주석(// … , /** … */)에 적힌 예시는 '쓰는 문장'으로 치지 않음
const source = files.map((p) => readFileSync(p, 'utf8').replace(/^\s*\/\*[\s\S]*?\*\//gm, '').replace(/^\s*\/\/.*$/gm, '')).join('\n');
const quoted = (k: string) => `'${k.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
for (const key of KO_MESSAGES) assert.ok(source.includes(quoted(key)), `안 쓰는 문장: ${key}`);

console.log(`번역 테스트 통과 ✅ (${LANGUAGES.length}개 언어 × ${KO_MESSAGES.length}문장)`);
