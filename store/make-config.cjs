// store/listing.md의 문구와 스크린샷으로 store.config.json 만들기 (GitHub의 '아이폰 앱' 작업 → store-text가 앱스토어에 올리는 파일. 언제 해도 되는지는 CHECKLIST.md 5-2)
// 사용법: node store/make-config.cjs   → 글자 수·주소·사진 크기를 검사하고, 문제가 있으면 만들지 않음
// 연락처·심사 메모·나이 등급은 일부러 넣지 않음: 저장소가 공개라서 App Store Connect 화면에 직접 적기 (CHECKLIST.md 5번)
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const md = fs.readFileSync(path.join(__dirname, 'listing.md'), 'utf8');
const app = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8')).expo;
const bad = [];
const find = (text, re, what) => { const m = text.match(re); if (!m) bad.push(`${what}: listing.md에서 못 찾음`); return m ? m[1].trim() : ''; };
const common = (name) => find(md, new RegExp(`^\\| ${name} \\| (.+?) \\|$`, 'm'), name);

// 사진(스토어에 보이는 순서): 애플의 화면 종류 이름 → 폴더와 크기 (6.9인치도 이름은 67, 6.3인치도 이름은 61)
const SETS = [['APP_IPHONE_67', 'iphone-6.9', 1320, 2868], ['APP_IPHONE_61', 'iphone-6.3', 1206, 2622], ['APP_IPAD_PRO_3GEN_129', 'ipad-13', 2064, 2752]];
const SHOTS = ['1-goals', '8-friends', '2-album', '3-record', '9-nam', '4-rig', '10-auv3', '5-tuner', '6-metronome', '7-player'];
/** JPEG의 가로·세로와 색 개수 (3 = 투명 없는 컬러) */
function jpegSize(file) {
  const b = fs.readFileSync(file);
  for (let i = 2; i + 9 < b.length && b[i] === 0xff; i += 2 + b.readUInt16BE(i + 2)) {
    if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5), b[i + 9]];
  }
  return [0, 0, 0];
}
function screenshots(lang) {
  return Object.fromEntries(SETS.map(([type, dir, w, h]) => [type, SHOTS.map((name) => {
    const file = `store/screenshots/${lang}/${dir}/${name}.jpg`;
    if (!fs.existsSync(path.join(ROOT, file))) bad.push(`${file}: 없음`);
    else if (jpegSize(path.join(ROOT, file)).join() !== [w, h, 3].join()) bad.push(`${file}: 크기가 ${w}×${h}(컬러)가 아님`);
    return file;
  })]));
}

const bytes = (s) => Buffer.byteLength(s, 'utf8');
function info(lang, heading, [subtitle, promo, keywords, description, whatsNew]) {
  const part = md.split(/^## /m).find((x) => x.startsWith(heading)) ?? '';
  const line = (label) => find(part, new RegExp(`^\\*\\*${label} \\(.+?\\)\\*\\*: (.+)$`, 'm'), `${lang} ${label}`);
  const block = (label) => find(part, new RegExp(`^\\*\\*${label}\\*\\*:\\n\`\`\`\\n([\\s\\S]+?)\\n\`\`\``, 'm'), `${lang} ${label}`);
  const it = {
    title: common('스토어 이름'), subtitle: line(subtitle), promoText: line(promo), keywords: line(keywords).split(','),
    description: block(description), releaseNotes: block(whatsNew),
    supportUrl: common('지원 URL'), privacyPolicyUrl: common('개인정보처리방침 URL'), screenshots: screenshots(lang),
  };
  const words = it.keywords.join(',');
  for (const [name, now, max] of [['이름', it.title.length, 30], ['부제', it.subtitle.length, 30], ['프로모션 문구', it.promoText.length, 170], ['설명', it.description.length, 4000], ['새로운 기능', it.releaseNotes.length, 4000], ['키워드 바이트', bytes(words), 100]]) {
    console.log(`${lang} ${name}: ${now} / ${max}`);
    if (!now || now > max) bad.push(`${lang} ${name}: ${now} (최대 ${max})`);
  }
  if (/\s/.test(words) || new Set(it.keywords).size !== it.keywords.length) bad.push(`${lang} 키워드: 띄어쓰기나 겹치는 낱말이 있음`);
  // 애플은 소개 글의 이모지를 받지 않음 → 그 언어의 설명·키워드·지원 URL이 통째로 안 올라감
  const emoji = `${it.title}${it.subtitle}${it.promoText}${words}${it.description}${it.releaseNotes}`.match(/\p{Extended_Pictographic}|\uFE0F/gu);
  if (emoji) bad.push(`${lang}: 이모지를 빼 주세요 (${[...new Set(emoji)].join(' ')})`);
  if (/곧 업데이트|coming soon/i.test(it.description + it.promoText + it.releaseNotes)) bad.push(`${lang}: 아직 없는 기능을 소개함`);
  return it;
}

const config = {
  configVersion: 0,
  apple: {
    version: app.version,
    copyright: common('저작권 표시').replace(/ \(.*$/, ''),
    categories: ['MUSIC', 'EDUCATION'],
    release: { automaticRelease: false },
    info: {
      ko: info('ko', '🇰🇷', ['부제', '프로모션 문구', '키워드', '설명', '새로운 기능']),
      'en-US': info('en', '🇺🇸', ['Subtitle', 'Promotional text', 'Keywords', 'Description', "What's New"]),
    },
  },
};
const notes = find(md, /^## 📝 [^\n]+\n```\n([\s\S]+?)\n```/m, '심사 메모');
console.log(`심사 메모: ${bytes(notes)} / 4000`);
if (bytes(notes) > 4000) bad.push('심사 메모가 4000바이트를 넘음');
if (bad.length) { console.error(`✗ 만들지 않았어요\n- ${bad.join('\n- ')}`); process.exit(1); }
fs.writeFileSync(path.join(ROOT, 'store.config.json'), `${JSON.stringify(config, null, 2)}\n`);
console.log('✓ store.config.json을 만들었어요');
