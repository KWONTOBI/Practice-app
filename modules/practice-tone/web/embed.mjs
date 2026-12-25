// wasm 파일 → 글자(base64)로 바꿔 TypeScript 파일로 저장 (build.sh가 부름)
// 웹·윈도우(Tauri) 어디서나 따로 받을 파일 없이 바로 열리게 하려고 글자로 넣음. 쓸 때만 내려받음(동적 import)
import { createHash } from 'node:crypto';
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** wasm에 들어가는 원본 전체의 지문. 원본만 바꾸고 다시 안 만들면 test/web_test.mjs가 알려 줌 */
export function sourceHash() {
  const root = join(import.meta.dirname, '..');
  const files = globSync(['ios/cpp/{RigDsp,ToneDsp,FxDsp}.{hpp,cpp}', 'ios/third_party/NAM/**/*.{h,cpp}', 'web/{nam_web.cpp,build.sh}'], { cwd: root }).sort();
  const h = createHash('sha256');
  for (const f of files) h.update(f).update(readFileSync(join(root, f)));
  return h.digest('hex').slice(0, 16);
}

if (import.meta.main) {
  const [, , from, to] = process.argv;
  const bytes = readFileSync(from);
  if (!WebAssembly.validate(bytes)) throw new Error('wasm 파일이 이상해요');
  writeFileSync(to, `// 자동으로 만든 파일. 직접 고치지 말 것 → bash modules/practice-tone/web/build.sh
// 들어 있는 것: NeuralAmpModelerCore (MIT), nlohmann/json (MIT), Eigen (MPL-2.0).
// 라이선스 글: modules/practice-tone/ios/third_party/licenses
// 원본 지문: ${sourceHash()}
export const NAM_WASM_BASE64 =
  '${bytes.toString('base64')}';
`);
  console.log(`${to}: wasm ${(bytes.length / 1024).toFixed(0)} KB`);
}
