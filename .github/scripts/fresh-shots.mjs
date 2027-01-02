// 스토어 사진에 이번 실행 번호를 붙여 모두 새 사진으로 만듦 (GitHub의 일회용 컴퓨터에서만. 저장소 파일은 그대로)
// 까닭: eas-cli는 이름과 크기가 같은 사진을 안 지우고 남겨 두는데, 그러면 새 사진이 그 뒤에 붙어 순서가 섞임 (2027-01-02, 튜너가 맨 앞으로 감)
// 쓰는 법: node .github/scripts/fresh-shots.mjs <번호>
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const tag = process.argv[2];
if (!/^[\w-]+$/.test(tag ?? '')) throw new Error('번호가 필요해요');
const config = JSON.parse(readFileSync('store.config.json', 'utf8'));
let count = 0;
for (const info of Object.values(config.apple.info)) {
  for (const [size, paths] of Object.entries(info.screenshots ?? {})) {
    info.screenshots[size] = paths.map((path) => {
      const fresh = join(dirname(path), `${tag}-${basename(path)}`);
      copyFileSync(path, fresh);
      count++;
      return fresh;
    });
  }
}
if (!count) throw new Error('store.config.json에 사진이 없어요');
writeFileSync('store.config.json', JSON.stringify(config, null, 2) + '\n');
console.log(`✓ 사진 ${count}장을 새 이름으로 준비했어요`);
