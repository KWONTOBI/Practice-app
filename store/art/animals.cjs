// 🥚 알에서 태어나는 동물 그림을 만드는 도구. 앱에는 안 들어가고, 여기서 만든 PNG만 assets/에 들어감.
// 쓰는 법: node store/art/animals.cjs [내보낼 폴더]  (Playwright의 크로미움이 있어야 함)
// 그림 하나로 두 가지를 만듦: 색칠한 그림(pal-*.png 240×240) + 도장용 흑백 그림(stamp-*.png 360×300, 흰 곳은 투명)
const { chromium } = require('playwright');
const path = require('path');

const INK = '#3B2F2F';
let stamp = false; // 도장용으로 그리는 중인가
/** 테두리가 있는 면. 도장에서는 검은 면 + 흰 테두리. light: 도장에서도 하얗게 남길 면 */
const F = (d, color, { w = 7, light } = {}) => stamp
  ? `<path d="${d}" fill="${light ? '#fff' : '#000'}" stroke="${light ? '#000' : '#fff'}" stroke-width="6" stroke-linejoin="round"/>`
  : `<path d="${d}" fill="${color}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
/** 선. 도장에서는 흰 선 (black: 몸 밖에 있는 선이라 검게) */
const L = (d, { w = 6, color = INK, black } = {}) =>
  `<path d="${d}" fill="none" stroke="${stamp ? (black ? '#000' : '#fff') : color}" stroke-width="${stamp ? w + 1 : w}" stroke-linecap="round" stroke-linejoin="round"/>`;
/** 테두리 없는 색점·무늬. 도장에서는 on을 준 것만 하얗게 */
const D = (d, color, on) => (stamp && !on ? '' : `<path d="${d}" fill="${stamp ? '#fff' : color}"/>`);
const circle = (x, y, r) => `M${x - r} ${y} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0 Z`;
const oval = (x, y, a, b) => `M${x - a} ${y} a${a} ${b} 0 1 0 ${2 * a} 0 a${a} ${b} 0 1 0 ${-2 * a} 0 Z`;
/** 눈. onDark: 어두운 얼굴 위라 흰자가 있음 */
const eye = (x, y, r = 8, onDark) => stamp
  ? `<path d="${circle(x, y, r + 3)}" fill="#fff"/><path d="${circle(x, y, r * 0.55)}" fill="#000"/>`
  : (onDark ? `<path d="${circle(x, y, r + 4)}" fill="#fff" stroke="${INK}" stroke-width="4"/>` : '')
    + `<path d="${circle(x, y, r)}" fill="${INK}"/><path d="${circle(x - r * 0.3, y - r * 0.35, r * 0.35)}" fill="#fff"/>`;
const blush = (x, y, a = 11) => (stamp ? '' : `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${a * 0.64}" fill="#FF8FAB" opacity=".8"/>`);
const note = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">${L('M0 26 V-2 L20 -8 V20', { black: true })}${stamp ? '' : ''}<circle cx="-6" cy="27" r="8" fill="${stamp ? '#000' : INK}"/><circle cx="14" cy="21" r="8" fill="${stamp ? '#000' : INK}"/></g>`;
const G = (t, x) => `<g transform="${t}">${x}</g>`;

const ART = {
  // 🌱 나비넥타이를 맨 펭귄 바이올리니스트
  penguin: () => {
    const navy = '#4A5F8C';
    return F('M78 214 C58 214 54 230 66 231 H104 C112 228 108 214 98 214 Z M142 214 C130 214 128 228 136 231 H174 C186 230 182 214 162 214 Z', '#FF9F1C')
      + F('M120 16 C170 16 190 56 193 108 C198 170 178 220 120 220 C62 220 42 170 47 108 C50 56 70 16 120 16 Z', navy)
      + F('M120 64 C106 42 72 50 74 82 C75 98 84 106 80 122 C66 160 80 208 120 208 C160 208 174 160 160 122 C156 106 165 98 166 82 C168 50 134 42 120 64 Z', '#fff', { w: 5, light: true })
      + (stamp ? `<path d="${circle(98, 82, 9)}"/><path d="${circle(142, 82, 9)}"/>` : eye(98, 82, 9) + eye(142, 82, 9)) + blush(84, 102) + blush(156, 102)
      + F('M104 94 H136 L120 112 Z', '#FF9F1C', { w: 5 })
      // 바이올린: 턱 밑에서 아래로
      + G('translate(108 164) rotate(-32) scale(1.12)',
        F('M34 -6 H92 V6 H34 Z M90 -9 h14 v18 h-14 Z', '#7A4A22', { w: 5 })
        + F('M-46 0 C-46 -26 -22 -28 -12 -18 C-6 -14 0 -14 6 -18 C18 -24 40 -20 40 0 C40 20 18 24 6 18 C0 14 -6 14 -12 18 C-22 28 -46 26 -46 0 Z', '#E08A3C')
        + L('M-18 -8 q-6 4 0 8 M-18 8 q6 -4 0 -8', { w: 4 }) + L('M-26 0 H36', { w: 3, color: '#FFF3D6' }))
      + F('M120 128 L98 116 V142 Z M120 128 L142 116 V142 Z', '#E4572E', { w: 5 }) + F(circle(120, 129, 6), '#E4572E', { w: 4 })
      // 활
      + L('M62 122 L150 206', { w: stamp ? 14 : 0, color: 'none' }) + L('M58 118 L160 214', { w: 6, black: true, color: '#7A4A22' })
      // 날개
      + F('M50 104 C24 122 16 158 30 178 C48 172 62 152 64 128', navy) + F('M190 104 C216 124 222 164 200 194 C192 206 170 216 156 212 C150 204 156 196 168 188 C176 172 178 150 176 128', navy);
  },
  // ⭐ 두 다리로 큰북을 차는 타조 드러머
  ostrich: () => {
    const fur = '#4F4A5E', skin = '#FFB9C6';
    return L('M148 158 L166 192 L154 226 H136 M176 156 L200 190 L190 226 H172', { w: stamp ? 13 : 19, black: true }) + (stamp ? '' : L('M148 158 L166 192 L154 226 H136 M176 156 L200 190 L190 226 H172', { w: 7, color: skin }))
      + F('M196 84 C218 60 232 84 220 98 C238 102 234 126 216 124 C222 144 204 148 192 138 Z', '#fff')
      + F('M118 122 C112 88 146 70 178 78 C214 86 226 122 208 150 C190 176 138 176 122 152 C116 142 118 132 118 122 Z', fur)
      + L('M150 104 q10 10 20 0 q10 10 20 0 M160 128 q9 9 18 0', { w: 5, color: '#8C86A3' })
      // 목과 머리
      + L('M128 128 C104 116 112 78 100 56', { w: 28, black: true }) + (stamp ? '' : L('M130 130 C104 116 112 78 100 56', { w: 15, color: skin }))
      + F('M66 44 C66 20 88 8 108 14 C130 20 134 48 118 62 C102 72 66 66 66 44 Z', skin)
      + F('M70 40 L30 46 C28 58 44 64 74 58 Z', '#FF9F1C') + L('M36 52 L70 50', { w: 4 })
      + eye(94, 36, 9) + blush(104, 54, 9) + L('M88 22 l-8 -8 M112 12 q2 -10 10 -10 M120 18 q8 -8 14 -4', { w: 6, black: true })
      // 북과 북채
      + F('M20 154 H108 V216 C108 226 20 226 20 216 Z', '#E4572E') + F(oval(64, 154, 44, 13), '#FFF3D6', { light: true })
      + L('M22 172 L42 214 L64 178 L86 214 L106 172', { w: 5, color: '#FFD166' })
      + L('M124 128 L84 148', { w: stamp ? 14 : 0, color: 'none' })
      + L('M128 118 L72 146', { w: stamp ? 6 : 13, black: true }) + (stamp ? '' : L('M128 118 L72 146', { w: 5, color: '#C98B4B' })) + F(circle(70, 146, 7), '#FFD166', { w: 5 })
      + L('M66 30 L40 140', { w: stamp ? 6 : 13, black: true }) + (stamp ? '' : L('M66 30 L40 140', { w: 5, color: '#C98B4B' })) + F(circle(39, 142, 7), '#FFD166', { w: 5 })
      + F('M76 38 L32 44 C31 52 44 56 78 50 Z', '#FF9F1C', { w: 6 })
      + F('M116 112 C130 100 158 108 160 128 C152 142 130 142 118 132 Z', '#fff');
  },
  // 🔥 머리 셋이 화음을 넣는 케르베로스 보컬
  cerberus: () => {
    const fur = '#6C5A8E', soft = '#D9CBEF';
    const head = (x, y, s, r, asleep) => G(`translate(${x} ${y}) rotate(${r}) scale(${s})`,
      F('M-34 -18 L-44 -58 L-10 -38 Z M34 -18 L44 -58 L10 -38 Z', fur)
      + F('M0 -44 C28 -44 44 -22 42 4 C40 32 22 46 0 46 C-22 46 -40 32 -42 4 C-44 -22 -28 -44 0 -44 Z', fur)
      + F('M0 0 C16 -2 28 12 26 26 C22 42 10 46 0 46 C-10 46 -22 42 -26 26 C-28 12 -16 -2 0 0 Z', soft, { w: 5, light: true })
      + (asleep ? L('M-28 -10 q9 -11 18 0 M10 -10 q9 -11 18 0', { w: 7, color: '#fff' }) : eye(-19, -12, 7, true) + eye(19, -12, 7, true)) + blush(-31, 8, 8) + blush(31, 8, 8)
      + D('M-9 4 H9 L0 14 Z', INK) + (stamp ? '<path d="M-10 3 H10 L0 14 Z"/>' : '')
      // 노래하는 입
      + (stamp ? `<path d="${oval(0, 29, 10, 11)}"/>` : `<path d="${oval(0, 29, 11, 11)}" fill="#8C2F39" stroke="${INK}" stroke-width="5"/><path d="M-7 34 q7 -8 14 0 q-7 6 -14 0 Z" fill="#FF8FAB"/>`));
    return F('M176 184 C214 190 226 164 212 148 C230 146 238 118 222 100 C222 116 206 116 206 130 C196 128 190 138 194 150 C190 160 180 164 168 162 Z', '#FF9F1C')
      + F('M60 136 C48 180 50 226 70 228 H170 C190 226 192 180 180 136 Z', fur)
      + F('M92 158 C96 190 100 206 120 206 C140 206 144 190 148 158 Z', soft, { w: 5 })
      + F('M66 230 C54 230 54 208 72 208 H92 C106 208 108 230 96 230 Z M144 230 C132 230 134 208 148 208 H168 C186 208 186 230 174 230 Z', fur) + L('M76 220 v8 M88 220 v8 M152 220 v8 M164 220 v8', { w: 4 })
      + head(53, 108, 0.82, -14, true) + head(187, 108, 0.82, 14, true) + head(120, 72, 1.05, 0)
      + F('M84 128 Q120 146 156 128 L160 144 Q120 164 80 144 Z', '#E4572E', { w: 6 })
      // 옛날 마이크
      + L('M120 176 V226', { w: stamp ? 13 : 16, black: true }) + F('M98 230 C98 218 142 218 142 230 Z', '#BCAE9F', { w: 6 })
      + F('M104 158 C104 144 136 144 136 158 V174 C136 188 104 188 104 174 Z', '#FFD166', { w: 6 }) + L('M106 160 H134 M106 171 H134', { w: 4 })
      + note(16, 22, 0.9) + note(212, 14, 0.9);
  },
  // 새 알 (둥지 없이)와 금이 간 알
  egg: () => F('M120 22 C172 22 204 100 204 148 C204 196 168 224 120 224 C72 224 36 196 36 148 C36 100 68 22 120 22 Z', '#D8C6FF')
    + D(`${circle(74, 130, 13)} ${circle(164, 178, 12)}`, '#FFF3D6') + D(circle(160, 126, 10), '#FFD166') + D(circle(90, 184, 10), '#BDE0FE')
    + F('M120 116 l9 19 21 3 -15 15 4 21 -19 -10 -19 10 4 -21 -15 -15 21 -3 Z', '#FFD166', { w: 5 }),
};
ART.crack = () => ART.egg() + L('M46 96 L68 80 L86 102 L104 78 L122 100 L142 76 L160 98 L190 84', { w: 7 });

const BOTH = ['penguin', 'ostrich', 'cerberus'];
const out = path.resolve(process.argv[2] ?? path.join(__dirname, '../../assets'));
(async () => {
  const b = await chromium.launch();
  const shot = async (body, w, h, file, omit) => {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    await p.setContent(`<body style="margin:0;background:transparent">${body}</body>`);
    if (omit) { await p.screenshot({ path: file, omitBackground: true }); return p.close(); }
    // 도장: 검은 정도를 투명도로 (흰 곳은 투명 → 앱에서 잉크 색을 입힘). 그림이 있는 곳만 잘라 가운데에 크게
    const url = await p.evaluate(async ({ w, h }) => {
      const svg = document.querySelector('svg'), img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
      await img.decode();
      const N = 960, c = new OffscreenCanvas(N, N), g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, N, N); g.drawImage(img, 0, 0, N, N);
      const d = g.getImageData(0, 0, N, N); let x0 = N, y0 = N, x1 = 0, y1 = 0;
      for (let i = 0; i < d.data.length; i += 4) {
        const a = 255 - d.data[i]; d.data[i] = d.data[i + 1] = d.data[i + 2] = 0; d.data[i + 3] = a;
        if (a > 40) { const x = (i / 4) % N, y = (i / 4 / N) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      }
      g.putImageData(d, 0, 0);
      const o = document.createElement('canvas'); o.width = w; o.height = h;
      const k = Math.min((w - 12) / (x1 - x0), (h - 12) / (y1 - y0)), q = o.getContext('2d'); q.imageSmoothingQuality = 'high';
      q.drawImage(c, x0, y0, x1 - x0, y1 - y0, (w - (x1 - x0) * k) / 2, (h - (y1 - y0) * k) / 2, (x1 - x0) * k, (y1 - y0) * k);
      return o.toDataURL('image/png');
    }, { w, h });
    require('fs').writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
    return p.close();
  };
  const svg = (g) => `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">${g}</svg>`;
  const jobs = [];
  for (const [name, draw] of Object.entries(ART)) {
    stamp = false; jobs.push(shot(svg(draw()), 240, 240, path.join(out, `pal-${name}.png`), true));
    if (BOTH.includes(name)) { stamp = true; jobs.push(shot(svg(draw()), 360, 300, path.join(out, `stamp-${name}.png`), false)); }
  }
  await Promise.all(jobs);
  await b.close();
})();
