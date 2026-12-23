// 📜 오픈소스 라이선스 목록 만들기 → src/licenses.json (설정 → 오픈소스 라이선스 화면이 보여 줌)
// 패키지를 넣거나 빼면 다시 실행:
//   for p in ios android web; do npx expo export -p $p --source-maps --output-dir <폴더>/$p; done
//   node store/make-licenses.cjs <폴더>
// 앱 묶음의 소스맵을 읽어서 진짜로 앱에 들어간 패키지만 적음. 기계어 부품(소스맵에 없는 것)은 아래 EXTRA에 손으로 적음
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), nm = path.join(root, 'node_modules');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const dirs = new Set(); // node_modules 안의 패키지 폴더 (겹쳐 든 것도)
for (const f of walk(process.argv[2]).filter((x) => x.endsWith('.js.map') || x.endsWith('.hbc.map'))) {
  const map = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const s of (map.sections ? map.sections.flatMap((x) => x.map.sources) : map.sources) ?? []) {
    const m = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(s);
    if (m) dirs.add(m[1].slice(m[1].indexOf('node_modules/')));
  }
}
if (dirs.size < 20) throw new Error('소스맵을 못 찾음');
const own = (f) => fs.readFileSync(path.join(__dirname, 'licenses', f), 'utf8');
const third = path.join(root, 'modules/practice-tone/ios/third_party');
const APACHE = own('Apache-2.0.txt');
const EXTRA = [
  ['NeuralAmpModelerCore', 'MIT', fs.readFileSync(path.join(third, 'licenses/NeuralAmpModelerCore-LICENSE.txt'), 'utf8'), 'https://github.com/sdatkinson/NeuralAmpModelerCore'],
  ['Eigen', 'MPL-2.0', fs.readFileSync(path.join(third, 'licenses/Eigen-COPYING.MPL2.txt'), 'utf8'), 'https://gitlab.com/libeigen/eigen'],
  ['JSON for Modern C++', 'MIT', own('fmt.txt').replace(/^[\s\S]*?(?=Permission is hereby)/, 'Copyright (c) 2013 - 2025 Niels Lohmann <https://nlohmann.me>\n\n').replace(/\n--- Optional exception[\s\S]*$/, ''), 'https://github.com/nlohmann/json'],
  ['Hermes', 'MIT', own('Hermes.txt'), 'https://github.com/facebook/hermes'],
  ['Yoga', 'MIT', own('Yoga.txt'), 'https://github.com/facebook/yoga'],
  ['Folly', 'Apache-2.0', APACHE, 'https://github.com/facebook/folly'],
  ['fmt', 'MIT', own('fmt.txt'), 'https://github.com/fmtlib/fmt'],
  ['fast_float', 'MIT', own('fast_float.txt'), 'https://github.com/fastfloat/fast_float'],
  ['double-conversion', 'BSD-3-Clause', own('double-conversion.txt'), 'https://github.com/google/double-conversion'],
  ['glog', 'BSD-3-Clause', own('glog.txt'), 'https://github.com/google/glog'],
  ['Boost', 'BSL-1.0', own('Boost.txt'), 'https://www.boost.org'],
  ['SocketRocket', 'BSD-3-Clause', own('SocketRocket.txt'), 'https://github.com/facebookincubator/SocketRocket'],
  ['Fresco', 'MIT', own('Fresco.txt'), 'https://github.com/facebook/fresco'],
  ['Oboe', 'Apache-2.0', APACHE, 'https://github.com/google/oboe'],
  ['AndroidX, Media3', 'Apache-2.0', APACHE, 'https://github.com/androidx'],
  ['Kotlin, kotlinx.coroutines', 'Apache-2.0', APACHE, 'https://github.com/JetBrains/kotlin'],
  ['OkHttp, Okio', 'Apache-2.0', APACHE, 'https://github.com/square/okhttp'],
  ['Firebase Android SDK', 'Apache-2.0', APACHE, 'https://github.com/firebase/firebase-android-sdk'],
  ['ShortcutBadger', 'Apache-2.0', APACHE, 'https://github.com/leolin310148/ShortcutBadger'],
  ['Emscripten', 'MIT', own('Emscripten.txt'), 'https://github.com/emscripten-core/emscripten'],
  ['musl', 'MIT', own('musl.txt'), 'https://musl.libc.org'],
  ['LLVM libc++, libc++abi, compiler-rt', 'Apache-2.0 WITH LLVM-exception', own('LLVM.txt'), 'https://github.com/llvm/llvm-project'],
  ['Tauri', 'MIT', own('Tauri.txt'), 'https://github.com/tauri-apps/tauri'],
];
const texts = [], items = [];
const add = (name, license, text, url) => {
  const clean = text.replace(/\r/g, '').replace(/[ \t]+$/gm, '').trim();
  let t = texts.indexOf(clean);
  if (t < 0) t = texts.push(clean) - 1;
  items.push({ name, license, url, t });
};
for (const x of EXTRA) add(x[0], x[1], x[2], x[3]);
const MIT = own('fmt.txt').replace(/^[\s\S]*?(?=Permission is hereby)/, '').replace(/\n--- Optional exception[\s\S]*$/, '');
// 앱 묶음에 JS가 없어도 package.json에 적은 패키지는 모두 넣음 (기계어로만 들어가는 것도 있어서)
for (const n of Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies)) dirs.add('node_modules/' + n);
const seen = new Set();
for (const d of [...dirs].sort()) {
  const dir = path.join(root, d), pj = path.join(dir, 'package.json');
  if (!fs.existsSync(pj)) throw new Error('없음: ' + d);
  const p = JSON.parse(fs.readFileSync(pj, 'utf8'));
  if (seen.has(p.name)) continue;
  seen.add(p.name);
  const license = typeof p.license === 'object' ? p.license.type : p.license;
  // 안쪽 패키지에 글이 없으면 Expo·React Native처럼 같은 저장소의 대표 패키지 글을 씀
  const repo = String(p.repository?.url ?? p.repository ?? '').replace(/^git\+|\.git$/g, '').replace(/^(git|ssh):\/\/(git@)?/, 'https://').replace(/^(github:)?([\w-]+\/[\w.-]+)$/, 'https://github.com/$2');
  const find = (x) => fs.readdirSync(x).filter((f) => /^(licen[sc]e|copying)/i.test(f) && fs.statSync(path.join(x, f)).isFile()).sort().map((f) => fs.readFileSync(path.join(x, f), 'utf8')).join('\n\n');
  let text = find(dir);
  if (!text && /github\.com\/expo\/expo\b/.test(repo)) text = find(path.join(nm, 'expo'));
  if (!text && /github\.com\/(react|facebook)\//.test(repo) && license === 'MIT') text = own('Hermes.txt');
  if (!text && license === 'MIT') { const a = typeof p.author === 'object' ? p.author.name : String(p.author ?? '').replace(/\s*[<(].*$/, ''); text = `Copyright (c) ${a || p.name + ' contributors'}\n\n${MIT}`; console.log('글 없음 → MIT 표준 글:', p.name, '|', a, '|', repo); }
  if (!text) throw new Error('라이선스 글이 없음: ' + p.name + ' ' + license);
  add(p.name, license, text, repo || `https://www.npmjs.com/package/${p.name}`);
}
fs.writeFileSync(path.join(root, 'src/licenses.json'), JSON.stringify({ items, texts }, null, 1) + '\n');
console.log(items.length, '개, 글', texts.length, '개,', Math.round(fs.statSync(path.join(root, 'src/licenses.json')).size / 1024), 'KB', [...new Set(items.map((x) => x.license))].join(' / '));
