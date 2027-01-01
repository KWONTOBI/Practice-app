// 🎸 NAM(앰프) 칸에 쓰는 앰프 헤드 그림을 만드는 도구 (이모지에는 앰프 헤드가 없어서 직접 그림). 앱에는 assets/amp-head.png만 들어감.
// 실제 앰프 회사의 모양·이름은 따라 하지 않음. 글자 크기(20px쯤)로 줄여도 알아보게: 손잡이 + 노브 줄 + 그물망 앞판
// 쓰는 법: node store/art/amp-head.cjs [내보낼 폴더]  (Playwright의 크로미움이 있어야 함)
const { chromium } = require('playwright');
const path = require('path');

const INK = '#3B2F2F', W = 198, H = 132;
const knob = (x) => `<circle cx="${x}" cy="57" r="8.5" fill="${INK}"/><path d="M${x} 57 L${x + 3.5} 50.5" stroke="#FFFDF6" stroke-width="3.4" stroke-linecap="round"/>`;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" stroke-linejoin="round" stroke-linecap="round">
  <path d="M66 28 C67 10 75 9 99 9 C123 9 131 10 132 28" fill="none" stroke="${INK}" stroke-width="10"/>
  <path d="M32 118 v4 M166 118 v4" stroke="${INK}" stroke-width="13"/>
  <path d="M17 27 C60 24 140 25 181 27 C189 28 192 32 192 40 C194 62 193 86 191 106 C190 114 186 117 179 117 C130 119 68 119 19 117 C11 116 8 113 7 105 C5 84 5 60 7 39 C7 32 10 28 17 27 Z" fill="#E4572E" stroke="${INK}" stroke-width="8"/>
  <path d="M24 41 H174 C177 41 178 42 178 45 V69 C178 72 177 73 174 73 H24 C21 73 20 72 20 69 V45 C20 42 21 41 24 41 Z" fill="#FFD166" stroke="${INK}" stroke-width="5"/>
  ${[40, 65, 90, 115, 140].map(knob).join('')}
  <circle cx="163" cy="57" r="6" fill="#FF3B30" stroke="${INK}" stroke-width="3.5"/>
  <path d="M22 82 H176 V104 H22 Z" fill="#7A6A5F" stroke="${INK}" stroke-width="5"/>
  <path d="M41 84 V102 M60 84 V102 M80 84 V102 M99 84 V102 M118 84 V102 M138 84 V102 M157 84 V102" stroke="${INK}" stroke-width="4"/>
</svg>`;

(async () => {
  const out = process.argv[2] ?? path.join(__dirname, '../../assets');
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: W, height: H } });
  await p.setContent(`<body style="margin:0">${svg}</body>`);
  await p.screenshot({ path: path.join(out, 'amp-head.png'), omitBackground: true });
  await b.close();
})();
