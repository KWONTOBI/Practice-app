// 빌드 기록 정리 (GitHub Actions에서만 씀)
// 저장소가 공개라 빌드 기록도 누구나 볼 수 있음 → 전체 기록은 임시 파일에만 두고, 화면에는 진행 단계만 보여 줌.
//   명령 2>&1 | node ci-log.mjs stream 기록파일   → 저장하면서 단계와 걸린 시간만 출력
//   node ci-log.mjs errors 기록파일               → 실패했을 때 오류 줄만, 이름·팀·이메일·열쇠 번호를 가리고 출력
import { createWriteStream, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const [mode, file] = process.argv.slice(2);
const plain = (s) => s.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');

export function hide(text) {
  const secret = new Set();
  const add = (s) => { const v = (s ?? '').trim(); if (v.length >= 3) secret.add(v); };
  // "Apple Team   ABCDE12345 (이름 (Individual))", 서명 이름 "Apple Distribution: 이름 (ABCDE12345)"
  for (const m of text.matchAll(/Team\s+([A-Z0-9]{10})\s+\((.+)\)\s*$/gm)) { add(m[1]); add(m[2].replace(/\s*\([^()]*\)$/, '')); }
  for (const m of text.matchAll(/(?:Apple|iPhone|iOS) (?:Distribution|Development|Developer): (.+?) \(([A-Z0-9]{10})\)/g)) { add(m[1]); add(m[2]); }
  for (const m of text.matchAll(/(?:DEVELOPMENT_TEAM|teamID|TeamIdentifier)["']?\s*[=:]\s*["']?([A-Z0-9]{10})\b/g)) add(m[1]);
  for (const m of text.matchAll(/^\s*(?:Key Name|Key ID|Serial Number|Developer Portal ID|Issuer ID|Apple ID)\s*:?\s+(\S.*)$/gm)) add(m[1]);
  for (const m of text.matchAll(/Using Api Key ID:\s*(\S+)(?:\s+\((.+)\))?/g)) { add(m[1]); add(m[2]); }
  let out = text;
  for (const s of [...secret].sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '•••');
  }
  return out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, '•••');
}

if (mode === 'stream') {
  const save = createWriteStream(file);
  const start = Date.now();
  const clock = () => { const s = Math.round((Date.now() - start) / 1000); return `${Math.floor(s / 60)}분 ${s % 60}초`; };
  let phase = '';
  const beat = setInterval(() => console.log(`   … ${clock()}째`), 120_000);
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    save.write(line + '\n');
    const p = plain(line).match(/^\[([A-Z_]{4,40})\]/)?.[1];
    if (p && p !== phase) { phase = p; console.log(`▶ ${p} (${clock()})`); }
  }
  clearInterval(beat);
  await new Promise((done) => save.end(done));
  console.log(`끝 (${clock()})`);
}

if (mode === 'errors') {
  const lines = hide(plain(readFileSync(file, 'utf8'))).split('\n').map((l) => l.slice(0, 600));
  const bad = [...new Set(lines.filter((l) => /(^|\W)(error|fatal error|❌|\[!\])(:|\s)|undefined symbol|ld: |BUILD FAILED|ARCHIVE FAILED|Error:/i.test(l)))];
  console.log(`── 오류 줄 (${bad.length}) ──`);
  console.log(bad.slice(0, 80).join('\n'));
  console.log('── 마지막 60줄 ──');
  console.log(lines.slice(-60).join('\n'));
}
