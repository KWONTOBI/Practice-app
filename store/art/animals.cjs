// 🥚 내 비둘기·알·알에서 태어나는 동물 그림을 만드는 도구. 앱에는 안 들어가고, 여기서 만든 PNG만 assets/에 들어감.
// 그림체: "몽글몽글 크레용" — 통통한 몸, 같은 색의 진한 테두리, 크레용 결 (2026-12-29 주인이 고름)
// 쓰는 법: node store/art/animals.cjs [내보낼 폴더]  (Playwright의 크로미움이 있어야 함)
// 만드는 것: pet-0~5.png(비둘기), pal-*.png(동물·알) 색칠한 그림 + stamp-*.png(새 동물 도장, 흑백. 흰 곳은 투명)
// 펭귄·타조·케르베로스 도장은 먼저 그린 굵은 선 그림을 그대로 씀 (그 그림의 코드는 깃 기록 75f7150의 이 파일). 괴수 도장은 2026-12-29에 새 괴수로 바꿈
const { chromium } = require('playwright');
const path = require('path');

const K = '#3B2F2F';
let stamp = false; // 도장용(검은 면 + 흰 선)으로 그리는 중인가
const oval = (x, y, a, b) => `M${x - a} ${y} a${a} ${b} 0 1 0 ${2 * a} 0 a${a} ${b} 0 1 0 ${-2 * a} 0 Z`;
const circle = (x, y, r) => oval(x, y, r, r);
const G = (t, x) => `<g transform="${t}">${x}</g>`;
const mirror = (x) => x + G('translate(240 0) scale(-1 1)', x); // 왼쪽 그림을 오른쪽에도

// ── 크레용 재료: 결(알갱이)과 삐뚤빼뚤한 가장자리 ──
let n = 0, seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const REG = 'filterUnits="userSpaceOnUse" x="-120" y="-120" width="400" height="400"';
const grain = (id, f, m, b, s) => `<filter id="${id}" ${REG}><feTurbulence type="fractalNoise" baseFrequency="${f}" numOctaves="2" seed="${s}" result="g"/><feColorMatrix in="g" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${m} ${b}" result="m"/><feComposite in="SourceGraphic" in2="m" operator="in"/></filter>`;
const DEFS = `<defs>${grain('gS', '.32', -6, 4.5, 8)}${grain('gM', '.3', -8, 4.7, 5)}${grain('gL', '.24 .2', -9, 4.7, 11)}`
  + `<filter id="wob" ${REG}><feTurbulence type="fractalNoise" baseFrequency=".05" numOctaves="2" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="6" xChannelSelector="R" yChannelSelector="G"/></filter></defs>`;
/** 왔다 갔다 칠한 줄. box = [가운데 x, 가운데 y, 반지름] */
const zig = ([cx, cy, R], deg, gap) => {
  const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180);
  let d = '', k = 0;
  for (let t = -R; t <= R; t += gap) {
    const e = k++ % 2 ? R : -R;
    for (const [u, half] of [[e, 0], [-e, gap / 2]]) {
      const x = u + (rnd() - 0.5) * 9, y = t + half + (rnd() - 0.5) * 2;
      d += `${d ? 'L' : 'M'}${(cx + x * c - y * s).toFixed(1)} ${(cy + x * s + y * c).toFixed(1)} `;
    }
  }
  return d;
};
const line = (d, c, w, f, o = 1) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" filter="url(#${f})" opacity="${o}"/>`;
const inside = (d, x) => `<clipPath id="q${++n}"><path d="${d}"/></clipPath><g clip-path="url(#q${n})">${x}</g>`;

/** 색칠한 면. c 색, o 테두리 색, box 칠할 자리(작은 그림·돌린 그림은 꼭 줌), tex 결을 넣을지, light 도장에서 하얗게 남길 면 */
const F = (d, c, o, { box = [120, 120, 170], a = 14, w = 7.5, tex = true, light } = {}) => stamp
  ? `<path d="${d}" fill="${light ? '#fff' : '#000'}" stroke="${light ? '#000' : '#fff'}" stroke-width="5.5" stroke-linejoin="round"/>`
  : `<path d="${d}" fill="${c}"/>${inside(d, (tex ? line(zig(box, a, 8), o, 4, 'gL', 0.38) : '') + line(zig(box, a + 3, 13), '#fff', 5, 'gL', 0.4))}${line(d, o, w, 'gS')}`;
/** 얼굴·배처럼 하얀 면 (테두리는 연하게) */
const W = (d, o, c = '#FFFEFA') => stamp ? `<path d="${d}" fill="#fff"/>` : `<path d="${d}" fill="${c}"/>${line(d, o, 3.5, 'gM', 0.55)}`;
/** 선. black: 몸 밖에 있는 선이라 도장에서도 검게 */
const L = (d, c, w = 6, { black } = {}) => (stamp ? `<path d="${d}" fill="none" stroke="${black ? '#000' : '#fff'}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>` : line(d, c, w, 'gS'));
/** 테두리 없는 점·무늬. 도장에서는 on을 준 것만 하얗게 */
const D = (d, c, on) => (stamp && !on ? '' : `<path d="${d}" fill="${stamp ? '#fff' : c}"/>`);
/** 눈. dark: 도장에서 하얀 얼굴 위에 있으면 검은 눈 */
const eye = (x, y, r = 10, dark) => stamp
  ? (dark ? `<circle cx="${x}" cy="${y}" r="${r}"/>` : `<circle cx="${x}" cy="${y}" r="${r + 2}" fill="#fff"/><circle cx="${x}" cy="${y}" r="${r * 0.6}"/>`)
  : `<ellipse cx="${x}" cy="${y}" rx="${r * 0.92}" ry="${r * 1.1}" fill="${K}"/><circle cx="${x - r * 0.28}" cy="${y - r * 0.42}" r="${r * 0.38}" fill="#fff"/><circle cx="${x + r * 0.3}" cy="${y + r * 0.45}" r="${r * 0.17}" fill="#fff"/>`;
const blush = (x, y, a = 14) => (stamp ? '' : `<path d="${oval(x, y, a, a * 0.66)}" fill="#FF9DB4" filter="url(#gM)"/>`);
const PINK = '#F0668A';
const note = (x, y, c = PINK) => L(`M${x} ${y} v-24 q12 2 13 12`, c, 6, { black: true }) + `<path d="${circle(x - 6, y + 1, 8)}" fill="${stamp ? '#000' : c}"/>`;
/** 달걀 모양의 통통한 몸 */
const BODY = 'M120 26 C190 26 214 92 214 142 C214 198 180 216 120 216 C60 216 26 198 26 142 C26 92 50 26 120 26 Z';
const feet = (c, o, y = 219) => F(oval(88, y, 23, 11), c, o) + F(oval(152, y, 23, 11), c, o);
const WOOD = '#8A5430';

const PALS = {
  // ── 🌱 친근한 ──
  penguin: () => {
    const c = '#8FB8F5', o = '#3E6FC9';
    return feet('#FFC067', '#E8862A') + F(BODY, c, o)
      + W('M120 86 C102 58 54 62 52 116 C50 172 78 205 120 205 C162 205 190 172 188 116 C186 62 138 58 120 86 Z', o)
      + eye(86, 116) + eye(154, 116) + blush(67, 137) + blush(173, 137)
      + F('M109 120 Q120 113 131 120 Q129 134 120 134 Q111 134 109 120 Z', '#FFB84D', '#E8862A', { w: 4.5, tex: false })
      + G('translate(117 176) rotate(-24) scale(1.02)', F('M30 -5 H70 V5 H30 Z', '#B98055', WOOD, { box: [50, 0, 24], w: 5, tex: false })
        + F('M-36 0 C-36 -22 -15 -23 -7 -14 C-2 -10 2 -10 7 -14 C15 -23 36 -21 36 0 C36 21 15 23 7 14 C2 10 -2 10 -7 14 C-15 23 -36 22 -36 0 Z', '#FFB877', '#CF7430', { box: [0, 0, 42], w: 6 }) + L('M-20 0 H30', '#FFF6E2', 3.4))
      + L('M76 146 L158 206', WOOD, 5.5)
      + F('M34 130 C12 140 12 172 34 176 C52 178 62 162 64 150', c, o) + F('M206 130 C228 140 228 178 206 191 C186 199 164 193 163 180 C172 170 176 160 177 150', c, o)
      + note(198, 40);
  },
  hoot: () => { // 부엉이
    const c = '#E3BD92', o = '#96653A';
    return mirror(F('M46 84 C34 56 32 30 42 18 C62 20 88 32 100 48 Z', c, o)) + F(BODY.replace('26 C190 26', '34 C190 34').replace('26 120 26', '34 120 34'), c, o)
      + mirror(W(circle(82, 100, 41), o, '#FFF8E8')) + mirror(eye(86, 102, 17, true))
      + F('M108 112 Q120 104 132 112 Q129 131 120 134 Q111 131 108 112 Z', '#FFB84D', '#E8862A', { w: 5, tex: false }) + blush(58, 127, 11) + blush(182, 127, 11)
      + L('M92 152 q7 8 14 0 M134 152 q7 8 14 0 M113 164 q7 8 14 0', o, 5)
      // 장난감 피아노
      + F('M36 172 H204 Q214 172 214 182 V214 Q214 224 204 224 H36 Q26 224 26 214 V182 Q26 172 36 172 Z', '#FF9FB6', '#D0496E')
      + W('M40 184 H200 V213 H40 Z', '#D0496E') + `<path d="M60 185 V212 M80 185 V212 M100 185 V212 M120 185 V212 M140 185 V212 M160 185 V212 M180 185 V212" stroke="${stamp ? '#000' : '#C9A9B4'}" stroke-width="2.6"/>`
      + `<path d="M60 186 V199 M80 186 V199 M120 186 V199 M140 186 V199 M160 186 V199" stroke="${stamp ? '#000' : K}" stroke-width="9" stroke-linecap="round"/>`
      + F('M28 128 C6 142 10 176 38 192 C54 194 62 184 58 174 C64 160 60 146 52 138', c, o) + F('M212 128 C234 142 230 176 202 192 C186 194 178 184 182 174 C176 160 180 146 188 138', c, o)
      + note(20, 40) + note(214, 48);
  },
  pelican: () => { // 부리 주머니가 큰 펠리컨 (왼쪽을 봄)
    const c = '#FFFDF7', o = '#7F9FCB';
    return F(oval(128, 221, 22, 10), '#FFC067', '#E8862A') + F(oval(176, 221, 22, 10), '#FFC067', '#E8862A')
      + F('M206 150 C232 146 238 162 226 170 C238 176 230 194 206 188 Z', '#CFE0F7', o)
      + F('M152 22 C192 22 206 52 202 86 C222 108 226 138 222 162 C216 202 188 218 152 218 C108 218 84 200 82 164 C80 138 92 120 108 106 C98 60 112 22 152 22 Z', c, o)
      + F('M138 26 C132 12 144 4 152 12 C160 2 172 10 166 24', '#CFE0F7', o, { w: 6 })
      // 부리와 주머니
      + F('M122 84 C96 84 72 86 52 92 C58 146 122 150 134 100 Z', '#FFD98A', '#E8962A') + L('M72 104 C82 126 102 130 116 122', '#E8962A', 4.5)
      + F('M130 66 C100 68 66 78 46 90 C44 98 50 101 58 100 C88 94 116 94 136 96 C142 84 140 72 130 66 Z', '#FFB45A', '#E8762A')
      + eye(142, 58, 11) + blush(166, 80, 13)
      // 트럼펫
      + L('M20 98 H52', '#D9981E', 9, { black: true }) + F('M44 90 H52 V106 H44 Z', '#FFE08A', '#D9981E', { w: 4, tex: false, box: [48, 98, 14] })
      + F('M34 98 C22 94 14 82 8 72 C0 88 0 110 8 126 C14 114 22 102 34 98 Z', '#FFDC6B', '#D9981E', { box: [18, 98, 34], w: 6 })
      + F('M24 104 h30 v22 q0 7 -7 7 h-16 q-7 0 -7 -7 Z', '#FFDC6B', '#D9981E', { box: [39, 118, 24], w: 5.5 }) + (stamp ? '' : `<path d="M34 111 h10 v13 h-10 Z" fill="#FFF7E0"/>`)
      + L('M32 96 v-9 M41 96 v-9', '#D9981E', 5, { black: true })
      + F('M112 142 C92 122 62 118 48 126 C42 134 48 142 58 142 C70 160 96 176 122 172', '#DCE9FB', o)
      + F('M168 118 C200 120 212 150 200 180 C182 184 160 172 156 150 Z', '#DCE9FB', o) + L('M176 150 q10 6 20 2 M174 164 q9 6 18 3', o, 4.5)
      + note(28, 48) + note(62, 40);
  },
  // ── ⭐ 멋진 ──
  raptor: () => { // 독수리
    const c = '#C99A6C', o = '#7A4A26';
    return feet('#FFCB57', '#DE8E1C')
      + F('M70 200 L58 226 L88 222 L98 230 L120 214 L142 230 L152 222 L182 226 L170 200 Z', '#FFFDF7', '#A8865F') + feet('#FFCB57', '#DE8E1C', 221)
      + F(BODY, c, o)
      + F('M120 24 C172 24 202 66 206 116 C194 130 184 120 174 134 C162 122 152 138 141 128 C132 140 108 140 99 128 C88 138 78 122 66 134 C56 120 46 130 34 116 C38 66 68 24 120 24 Z', '#FFFDF7', '#A8865F', { light: true })
      + F('M98 30 C92 14 104 6 112 14 C116 0 132 2 132 14 C142 8 150 18 142 30', '#FFFDF7', '#A8865F', { light: true, w: 6 })
      + eye(82, 88, 11, true) + eye(158, 88, 11, true) + (stamp ? `<path d="M62 66 L100 78 M178 66 L140 78" stroke="#000" stroke-width="8" stroke-linecap="round"/>` : L('M66 68 L98 73 M174 68 L142 73', o, 6.5)) + blush(58, 110, 12) + blush(182, 110, 12)
      + F('M100 92 C102 80 138 80 140 92 C143 108 134 116 124 134 C116 130 114 120 110 116 C102 110 98 102 100 92 Z', '#FFCB57', '#DE8E1C', { w: 6 }) + L('M106 104 Q120 110 134 103', '#DE8E1C', 3.6)
      // 번개 같은 일렉트릭 기타
      + G('translate(108 178) rotate(-22) scale(1.05)', F('M30 -6 H104 V6 H30 Z', '#C98F5E', WOOD, { box: [66, 0, 42], w: 5, tex: false }) + F('M100 -11 L126 -16 L122 8 L100 10 Z', '#FF8A78', '#C23A3A', { box: [112, 0, 20], w: 5 })
        + F('M-48 14 C-58 -10 -40 -30 -20 -24 C-6 -20 2 -14 16 -26 C28 -34 38 -24 32 -12 L34 10 C40 24 24 30 12 22 C-2 18 -10 26 -24 30 C-36 32 -44 26 -48 14 Z', '#FF8A78', '#C23A3A', { box: [-6, 0, 50], w: 6.5 })
        + F('M-26 -10 H12 V10 H-26 Z', '#FFFDF7', '#C23A3A', { box: [-6, 0, 24], w: 3.6, tex: false, light: true }) + L('M-20 -3 H112 M-20 3 H112', stamp ? '#fff' : '#8C6A6A', 1.8))
      + F('M32 128 C10 144 12 180 40 190 C58 190 70 174 68 158', c, o) + F('M208 128 C232 144 228 172 206 182 C190 184 176 172 178 158', c, o)
      + L('M210 24 L196 46 H212 L200 68', '#FFC533', 7, { black: true });
  },
  ostrich: () => {
    const c = '#A79FC6', o = '#5C527E', s = '#FFD0D8', so = '#DB7A92';
    return L('M146 176 L150 212 M186 176 L186 212', so, 13, { black: true }) + L('M146 176 L150 212 M186 176 L186 212', s, 5) + F(oval(144, 220, 22, 9), s, so) + F(oval(188, 220, 22, 9), s, so)
      + F('M206 104 C222 84 240 96 232 112 C246 118 242 138 226 138 C230 152 214 158 202 148 Z', '#FFFDF7', '#A79FC6')
      + F('M110 142 C102 118 116 98 134 98 C142 82 170 80 180 94 C202 90 218 108 212 126 C224 144 212 166 194 168 C184 184 156 186 146 176 C126 182 108 164 110 142 Z', c, o)
      + L('M150 118 q8 9 16 0 q8 9 16 0 M156 142 q8 9 16 0 q8 9 16 0', o, 5)
      + F('M116 150 C96 132 94 108 92 84 H122 C122 104 128 116 146 126 Z', s, so)
      + F('M106 12 C142 12 154 34 152 56 C150 82 130 94 104 94 C78 94 58 80 58 54 C58 30 76 12 106 12 Z', s, so)
      + L('M98 12 q-6 -10 -14 -8 M106 11 q0 -8 6 -10 M114 12 q8 -10 16 -6', so, 6, { black: true })
      + eye(80, 46, 11) + eye(126, 46, 11) + blush(68, 66, 10) + blush(140, 66, 10)
      + F('M78 60 Q103 48 128 60 Q126 80 103 80 Q80 80 78 60 Z', '#FFB84D', '#E8862A', { w: 6 }) + L('M84 66 Q103 72 122 66', '#E8862A', 4)
      + F('M12 164 H100 V210 C100 226 12 226 12 210 Z', '#FF8A78', '#C23A3A') + L('M16 178 L34 212 L56 184 L78 212 L96 178', '#FFE08A', 5) + F(oval(56, 164, 44, 13), '#FFF8E8', '#C23A3A', { light: true })
      + L('M124 128 L74 154', WOOD, 6, { black: true }) + F(circle(72, 155, 7), '#FFDC6B', '#D9981E', { w: 4, tex: false, box: [72, 155, 9] }) + L('M22 98 L40 150', WOOD, 6, { black: true }) + F(circle(41, 153, 7), '#FFDC6B', '#D9981E', { w: 4, tex: false, box: [41, 153, 9] })
      + F('M126 112 C146 104 164 116 162 134 C152 150 128 148 116 134 C112 124 116 116 126 112 Z', '#FFFDF7', '#A79FC6') + F('M96 118 C70 112 36 92 20 88 C10 92 12 104 22 108 C44 126 72 140 100 140 Z', '#FFFDF7', '#A79FC6')
      + note(206, 48);
  },
  // ── 💎 귀한 ──
  dodo: () => {
    const c = '#9AD6D0', o = '#3A8C8C';
    return feet('#FFD07A', '#DE8E1C')
      + G('translate(0 42)', F('M190 176 C222 184 238 162 226 146 C238 138 228 120 214 126 C206 114 192 124 192 140 Z', '#FFFDF7', o))
      + F(BODY, c, o)
      + L('M112 28 C98 18 104 4 116 8 M122 27 C120 10 134 2 142 10 M132 30 C140 18 154 18 156 28', o, 6.5, { black: true })
      + W('M120 58 C80 50 54 78 58 108 C62 134 92 146 122 146 C154 146 180 132 182 106 C184 78 160 50 120 58 Z', o)
      + eye(80, 92, 10.5, true) + eye(164, 92, 10.5, true) + blush(72, 116, 11) + blush(172, 116, 11)
      // 크고 굽은 부리
      + F('M98 88 C100 70 140 68 148 86 C156 104 152 128 136 142 C126 150 116 144 120 134 C104 130 94 110 98 88 Z', '#FFE2A6', '#DE8E1C', { w: 6.5 }) + F('M136 112 C150 112 152 128 136 142 C126 150 116 144 120 134 C120 122 126 112 136 112 Z', '#FFB45A', '#DE8E1C', { w: 5, tex: false }) + D(circle(112, 92, 3.4), '#C07F16', true)
      // 통기타
      + G('translate(104 180) rotate(-20) scale(1.02)', F('M30 -6 H92 V6 H30 Z', '#B98055', WOOD, { box: [60, 0, 34], w: 5, tex: false }) + F('M88 -11 H114 V11 H88 Z', '#B98055', WOOD, { box: [100, 0, 18], w: 5, tex: false })
        + F('M-50 0 C-50 -32 -22 -36 -8 -24 C0 -18 6 -18 12 -22 C26 -30 42 -20 42 0 C42 20 26 30 12 22 C6 18 0 18 -8 24 C-22 36 -50 32 -50 0 Z', '#FFC98A', '#CF7430', { box: [-4, 0, 50], w: 6.5 })
        + (stamp ? `<circle cx="10" cy="0" r="10" fill="#fff"/>` : `<circle cx="10" cy="0" r="10.5" fill="#8A5430"/>`) + L('M-30 -10 V10', stamp ? '#fff' : WOOD, 5) + L('M-30 -3 H98 M-30 3 H98', '#FFF6E2', 1.8))
      + F('M34 130 C12 142 14 176 42 184 C58 184 68 170 66 156', c, o) + F('M208 134 C230 146 226 172 204 180 C188 182 176 170 178 156', c, o)
      + note(24, 66);
  },
  monster: () => { // 직접 만든 괴수: 뿔 둘, 분홍 별 등지느러미, 물방울무늬
    const c = '#A9E09B', o = '#419A58', p = '#FFB0C4', po = '#D95A80';
    return F('M190 196 C226 206 240 178 226 158 C222 150 212 154 214 164 C214 172 204 174 194 168 Z', c, o)
      + mirror(F('M40 96 L14 82 L30 112 Z M32 132 L6 128 L26 152 Z', p, po, { w: 6 })) + mirror(F('M62 58 L34 36 L42 74 Z', p, po, { w: 6 }))
      + feet(c, o) + F(BODY, c, o)
      + mirror(F('M78 42 C66 26 66 10 74 4 C88 8 98 20 100 32 Z', '#FFE08A', '#D9981E', { w: 6 }))
      + W('M120 132 C84 132 66 154 70 180 C74 200 96 208 120 208 C144 208 166 200 170 180 C174 154 156 132 120 132 Z', o, '#FFF9DC')
      + D(`${circle(120, 48, 7)} ${circle(100, 58, 4.5)} ${circle(142, 60, 5)}${stamp ? '' : ` ${circle(44, 138, 6)} ${circle(196, 134, 6)}`}`, '#6FBE74', true)
      + eye(84, 88, 12) + eye(156, 88, 12) + blush(62, 112, 13) + blush(178, 112, 13) + D(`${oval(112, 96, 3, 4)} ${oval(128, 96, 3, 4)}`, o, true)
      + (stamp ? `<path d="M88 110 Q120 146 152 110 Z" fill="#fff"/><path d="M98 112 L104 124 L110 114 Z M130 114 L136 124 L142 112 Z"/>` : `<path d="M88 108 Q120 146 152 108 Q120 116 88 108 Z" fill="#E45C74"/>${line('M88 108 Q120 146 152 108 Q120 116 88 108 Z', o, 5, 'gS')}<path d="M96 111 L103 124 L111 113 Z M129 113 L137 124 L144 111 Z" fill="#fff"/>`)
      // 네 줄 베이스
      + G('translate(102 182) rotate(-22) scale(1)', F('M26 -6 H116 V6 H26 Z', '#B98055', WOOD, { box: [70, 0, 50], w: 5, tex: false }) + F('M112 -10 L138 -14 L136 8 L112 10 Z', '#8FB8F5', '#3E6FC9', { box: [124, 0, 20], w: 5 })
        + F('M-46 4 C-52 -18 -34 -30 -16 -24 C-2 -20 6 -18 18 -30 C30 -36 38 -24 32 -12 L36 12 C44 26 28 32 14 22 C0 16 -10 26 -26 28 C-38 28 -44 18 -46 4 Z', '#8FB8F5', '#3E6FC9', { box: [-4, 0, 50], w: 6.5 })
        + L('M-10 -12 V12', '#FFFDF7', 6) + L('M-30 -5 H124 M-30 0 H124 M-30 5 H124', stamp ? '#fff' : '#FFFDF7', 1.6))
      + F('M34 136 C14 148 18 180 44 188 C58 188 66 176 64 164', c, o) + F('M206 134 C228 144 226 170 206 178 C190 180 178 170 180 156', c, o)
      + (stamp ? note(12, 44) : note(22, 58));
  },
  // ── 🔥 전설 ──
  cerberus: () => {
    const c = '#C3A8F0', o = '#7B55BE';
    const head = (x, y, s, r, sing) => G(`translate(${x} ${y}) rotate(${r}) scale(${s})`,
      F('M-32 -24 C-52 -46 -42 -64 -28 -57 C-19 -52 -11 -44 -9 -36 Z M32 -24 C52 -46 42 -64 28 -57 C19 -52 11 -44 9 -36 Z', c, o, { box: [0, -40, 60] })
      + F('M0 -44 C34 -44 52 -24 52 2 C52 32 28 44 0 44 C-28 44 -52 32 -52 2 C-52 -24 -34 -44 0 -44 Z', c, o, { box: [0, 0, 66] })
      + '<ellipse cx="0" cy="20" rx="26" ry="19" fill="#FFFBFF"/>'
      + (sing ? L('M-36 0 q9 -11 18 0 M18 0 q9 -11 18 0', K, 6) : eye(-24, -4, 9.5) + eye(24, -4, 9.5)) + blush(-38, 15, 11) + blush(38, 15, 11)
      + `<ellipse cx="0" cy="8" rx="7" ry="5" fill="${K}"/><path d="M-9 18 Q0 14 9 18 Q9 33 0 33 Q-9 33 -9 18 Z" fill="#EE5F7C"/>`);
    return F('M194 198 C226 198 234 168 221 149 C219 160 212 160 210 152 C210 138 200 128 190 124 C195 140 186 144 184 158 Z', '#FFB25C', '#F06A3C')
      + F('M120 118 C176 118 198 150 198 186 C198 214 170 222 120 222 C70 222 42 214 42 186 C42 150 64 118 120 118 Z', c, o)
      + F(oval(88, 217, 21, 11), '#EFE4FF', o, { tex: false, w: 6 }) + F(oval(152, 217, 21, 11), '#EFE4FF', o, { tex: false, w: 6 })
      + head(56, 104, 0.86, -10, true) + head(184, 104, 0.86, 10, true) + head(120, 82, 1.06, 0)
      + L('M120 162 V208', '#6E5F8C', 9) + F(circle(120, 152, 16), '#FFDC6B', '#D99A1E', { w: 5.5, tex: false }) + L('M107 148 H133 M108 158 H132', '#D99A1E', 3.4)
      + note(20, 54) + note(214, 46);
  },
  centaur: () => { // 월계관을 쓴 켄타우로스 (왼쪽을 봄)
    const c = '#E2B083', o = '#935B34', s = '#FFE0C6', so = '#CC8A60', h = '#9A6844', ho = '#5F3A22';
    return F('M206 136 C234 130 244 160 230 178 C234 192 226 206 214 206 C218 188 206 176 200 164 Z', h, ho)
      + F('M106 186 V218 H128 V190 Z M182 186 V218 H204 V182 Z', '#C98F5E', o)
      + F('M70 142 C98 124 176 122 202 138 C222 152 220 186 202 194 C176 202 116 204 88 198 C64 194 56 160 70 142 Z', c, o)
      + F('M78 186 V218 H102 V192 Z M156 190 V218 H180 V190 Z', c, o) + D('M78 210 H102 V221 H78 Z M156 210 H180 V221 H156 Z M106 211 H128 V221 H106 Z M182 211 H204 V221 H182 Z', ho, true)
      + F('M68 112 C64 140 66 164 82 172 C104 178 124 172 126 150 C128 132 122 116 116 106 Z', s, so)
      + F('M112 104 C126 112 134 140 128 164 C108 178 84 176 74 166 C92 152 108 130 104 104 Z', '#FFFDF7', '#8FB8F5', { light: true })
      + mirrorAt(94, F('M54 58 C40 50 34 40 36 30 C48 32 58 40 62 48 Z', s, so, { w: 6 }))
      + F('M94 18 C132 18 146 44 144 70 C142 98 120 112 94 112 C68 112 46 98 44 70 C42 44 56 18 94 18 Z', s, so)
      + F('M46 72 C36 60 38 44 48 40 C46 24 62 16 72 20 C80 8 100 8 108 18 C122 12 138 22 138 36 C152 42 152 62 142 74 C138 62 128 60 120 50 C112 58 100 58 94 48 C86 58 72 58 64 54 C58 62 50 62 46 72 Z', h, ho)
      + F('M52 42 q10 -12 20 -2 q-6 12 -20 2 Z M74 32 q10 -12 20 -2 q-6 12 -20 2 Z M98 32 q12 -10 20 2 q-10 10 -20 -2 Z M120 42 q12 -8 18 4 q-12 8 -18 -4 Z', '#9BDB8B', '#3F9A56', { w: 4.5, tex: false })
      + eye(74, 76, 10) + eye(114, 76, 10) + blush(60, 93, 11) + blush(128, 93, 11) + (stamp ? L('M86 92 q8 8 16 0', '#000', 5) : `<path d="M85 90 Q94 86 103 90 Q102 102 94 102 Q86 102 85 90 Z" fill="#EE5F7C"/>`)
      // 하프(리라)
      + L('M26 128 C8 148 14 190 42 196 C70 190 76 148 58 128', '#D9981E', 13, { black: true }) + (stamp ? '' : L('M26 128 C8 148 14 190 42 196 C70 190 76 148 58 128', '#FFDC6B', 6.5)) + L('M20 140 H64', '#D9981E', 9, { black: true }) + L('M32 143 V186 M42 143 V190 M52 143 V186', '#B97F1C', 2.8, { black: true })
      + F('M112 124 C104 150 84 164 60 166 C50 164 50 154 58 150 C74 148 84 136 88 120 Z', s, so)
      + note(188, 88) + note(214, 60);
  },
  phoenix: () => {
    const c = '#FFA27A', o = '#D9482F', y = '#FFE08A', yo = '#F0A020';
    return mirror(F('M104 60 C78 44 78 18 92 4 C94 20 106 26 112 40 Z', y, yo) + F('M60 176 C22 190 2 168 8 142 C16 152 24 152 28 148 C10 134 8 108 22 94 C26 108 34 112 42 110 C28 92 34 66 52 58 C52 74 60 80 72 84 Z', y, yo))
      + F('M106 48 C94 28 108 14 120 0 C132 14 146 28 134 48 Z', '#FFB0C4', '#E0507A')
      + mirror(F('M64 168 C36 176 22 158 26 140 C34 148 42 146 46 140 C34 126 38 108 50 100 C52 112 62 116 72 114 Z', c, o))
      + feet(y, yo) + F('M120 40 C182 40 204 98 204 146 C204 198 174 216 120 216 C66 216 36 198 36 146 C36 98 58 40 120 40 Z', c, o)
      + W('M120 98 C104 74 66 78 64 120 C62 172 84 205 120 205 C156 205 178 172 176 120 C174 78 136 74 120 98 Z', yo, '#FFF6D8')
      + L('M88 184 q8 8 16 0 M136 184 q8 8 16 0 M112 194 q8 8 16 0', yo, 5)
      + eye(90, 114, 11, true) + eye(150, 114, 11, true) + (stamp ? '' : L('M78 104 l-8 -6 M81 98 l-5 -8 M162 104 l8 -6 M159 98 l5 -8', K, 3.6)) + blush(76, 134, 12) + blush(164, 134, 12)
      + F('M108 120 Q120 111 132 120 Q129 138 120 140 Q111 138 108 120 Z', '#FFB84D', '#DE7A1C', { w: 5, tex: false })
      // 플루트
      + F('M16 151 L224 141 Q231 147 224 154 L16 164 Q9 157 16 151 Z', '#DCE6F2', '#6F87A8', { box: [120, 152, 100], w: 5.5, tex: false }) + D(`${circle(140, 151, 3.6)} ${circle(154, 150.4, 3.6)} ${circle(168, 149.7, 3.6)} ${circle(108, 152.5, 4.6)}`, '#6F87A8', true)
      + F('M46 128 C28 142 34 176 62 178 C80 176 86 164 80 154 C72 150 62 148 58 140', c, o) + F('M196 126 C214 140 208 172 182 174 C164 172 158 162 164 152 C172 148 180 144 184 138', c, o)
      + note(196, 34) + note(26, 44);
  },
};
function mirrorAt(cx, x) { return x + G(`translate(${2 * cx} 0) scale(-1 1)`, x); }

// ── 내 비둘기가 자라는 모습과 새 알 ──
const EGG = 'M120 20 C168 20 196 88 196 134 C196 178 164 204 120 204 C76 204 44 178 44 134 C44 88 72 20 120 20 Z';
const nest = () => F('M14 172 C24 226 66 230 120 230 C174 230 216 226 226 172 C196 196 158 200 120 200 C82 200 44 196 14 172 Z', '#D9A06B', WOOD) + L('M44 204 L72 214 M92 210 L122 218 M142 212 L176 208 M190 200 L204 192', WOOD, 5);
const eggDots = () => D(`${circle(84, 112, 12)} ${circle(154, 160, 13)}`, '#BDD9FB') + D(circle(148, 78, 9), '#FFD68A') + D(`${circle(88, 164, 9)} ${circle(116, 62, 6)}`, '#FFB5C6');
const chickFace = (y) => eye(92, y, 10) + eye(148, y, 10) + blush(74, y + 17, 12) + blush(166, y + 17, 12) + F(`M108 ${y + 4} Q120 ${y - 4} 132 ${y + 4} Q130 ${y + 18} 120 ${y + 19} Q110 ${y + 18} 108 ${y + 4} Z`, '#FFB45A', '#E8762A', { w: 4.5, tex: false });
const tuft = (y, o) => L(`M114 ${y} C104 ${y - 10} 108 ${y - 22} 118 ${y - 20} M122 ${y} C122 ${y - 14} 134 ${y - 22} 142 ${y - 14}`, o, 6);
const pigeon = (extra = () => '', under = () => '') => { // 왼쪽을 보는 통통한 비둘기
  const c = '#FFFEFA', o = '#7F9FCB', w = '#CFE0F7';
  return L('M106 208 V222 M144 208 V222', PINK, 7) + F(oval(100, 224, 17, 7), '#FFB5C6', PINK, { w: 5.5 }) + F(oval(140, 224, 17, 7), '#FFB5C6', PINK, { w: 5.5 })
    + F('M186 146 L230 126 C236 138 234 146 226 150 C236 158 232 170 222 172 C228 182 218 190 208 188 L180 182 Z', w, o)
    + F('M108 24 C152 24 172 56 170 92 C196 112 208 134 204 162 C200 198 168 212 122 212 C68 212 38 188 40 144 C42 122 48 110 48 92 C46 56 68 24 108 24 Z', c, o)
    + tuft(26, o) + under() + eye(76, 84, 11) + eye(128, 84, 11) + blush(62, 106, 13) + blush(146, 106, 13)
    + F('M88 92 Q102 83 116 92 Q114 109 102 111 Q90 109 88 92 Z', '#FFB45A', '#E8762A', { w: 5, tex: false })
    + F('M128 136 C156 122 196 136 198 162 C186 188 148 192 130 174 C120 162 118 146 128 136 Z', w, o) + L('M150 162 q10 7 20 0 M160 176 q8 5 16 -1', o, 5) + extra();
};
const PETS = [
  () => F(EGG, '#FFF1D2', '#DDA655') + eggDots() + nest(),
  () => F(EGG, '#FFF1D2', '#DDA655') + eggDots() + L('M48 104 L72 90 L90 112 L108 88 L126 110 L146 86 L166 108 L192 92', '#B97F33', 7) + nest(),
  () => F('M120 34 C168 34 190 72 188 112 C188 150 160 170 120 170 C80 170 52 150 52 112 C50 72 72 34 120 34 Z', '#FFE28F', '#E0A02A') + tuft(36, '#E0A02A') + chickFace(94)
    + F('M42 128 L66 146 L86 124 L106 148 L126 124 L148 148 L170 126 L198 130 C200 180 166 208 120 208 C74 208 40 180 42 128 Z', '#FFF1D2', '#DDA655') + D(circle(92, 172, 11), '#BDD9FB') + D(circle(150, 176, 10), '#FFB5C6') + nest(),
  () => L('M98 206 V222 M142 206 V222', '#E8862A', 7) + F(oval(94, 224, 18, 7), '#FFC067', '#E8862A', { w: 5.5 }) + F(oval(146, 224, 18, 7), '#FFC067', '#E8862A', { w: 5.5 })
    + F('M120 32 C184 32 206 88 206 136 C206 190 174 210 120 210 C66 210 34 190 34 136 C34 88 56 32 120 32 Z', '#FFE28F', '#E0A02A') + tuft(34, '#E0A02A') + chickFace(98)
    + F('M42 126 C16 132 12 158 26 168 C46 172 62 162 64 148', '#FFE28F', '#E0A02A') + F('M198 126 C224 132 228 158 214 168 C194 172 178 162 176 148', '#FFE28F', '#E0A02A') + L('M92 168 q7 7 14 0 M134 168 q7 7 14 0 M113 182 q7 7 14 0', '#E0A02A', 5),
  () => pigeon(),
  () => pigeon(
    () => F('M46 118 C76 138 134 138 168 116 L174 134 C142 158 76 158 44 138 Z', '#FF8A78', '#C23A3A') + F('M70 146 L62 188 L86 192 L94 152 Z', '#FF8A78', '#C23A3A') + note(24, 44, '#7B55BE'),
    () => L('M52 74 C50 28 78 14 110 14 C144 14 168 30 166 74', '#7B55BE', 13) + L('M52 74 C50 28 78 14 110 14 C144 14 168 30 166 74', '#C3A8F0', 5) + F('M42 66 C54 60 62 68 62 82 C62 98 54 104 42 98 C34 92 34 72 42 66 Z', '#C3A8F0', '#7B55BE') + F('M176 66 C164 60 154 68 154 82 C154 98 164 104 176 98 C184 92 184 72 176 66 Z', '#C3A8F0', '#7B55BE')),
];
const newEgg = () => F('M120 18 C174 18 206 94 206 146 C206 196 170 224 120 224 C70 224 34 196 34 146 C34 94 66 18 120 18 Z', '#D3BDF8', '#8A62CC')
  + D(`${circle(74, 128, 13)} ${circle(164, 180, 12)}`, '#FFF1D2') + D(circle(160, 122, 10), '#FFD68A') + D(circle(90, 184, 10), '#BDD9FB') + D(circle(118, 60, 8), '#FFB5C6')
  + F('M120 112 l10 20 22 3 -16 16 4 22 -20 -10 -20 10 4 -22 -16 -16 22 -3 Z', '#FFE08A', '#E0A02A', { w: 5, tex: false });
const COLOR = {
  ...Object.fromEntries(PETS.map((f, i) => [`pet-${i}`, f])),
  ...Object.fromEntries(Object.entries(PALS).map(([k, f]) => [`pal-${k}`, f])),
  'pal-egg': newEgg,
  'pal-crack': () => newEgg() + L('M44 98 L66 80 L86 104 L104 78 L124 102 L144 76 L164 100 L194 84', '#5E3E9C', 7),
};
const STAMPS = ['hoot', 'pelican', 'raptor', 'dodo', 'monster', 'centaur', 'phoenix'];
const PX = 400; // 색칠한 그림의 크기 (화면에 가장 크게 보일 때도 흐리지 않게)

module.exports = { COLOR, STAMPS };
if (require.main === module) (async () => {
  const out = path.resolve(process.argv[2] ?? path.join(__dirname, '../../assets'));
  const only = process.argv[3]?.split(',');
  const b = await chromium.launch();
  const svg = (px, g) => `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 240 240">${g}</svg>`;
  const color = async (name) => {
    stamp = false; seed = 7;
    const body = svg(PX, `${DEFS}<g transform="translate(7 7) scale(.942)"><g filter="url(#wob)">${COLOR[name]()}</g></g>`);
    const p = await b.newPage({ viewport: { width: PX, height: PX } });
    await p.setContent(`<body style="margin:0;background:transparent">${body}</body>`);
    await p.screenshot({ path: path.join(out, `${name}.png`), omitBackground: true });
    await p.close();
  };
  const ink = async (name) => { // 도장: 검은 정도를 투명도로 (흰 곳은 투명 → 앱에서 잉크 색을 입힘). 그림이 있는 곳만 잘라 가운데에 크게
    stamp = true;
    const body = svg(240, G('translate(7 7) scale(.942)', PALS[name]())); // 가장자리(꼬리·깃털)가 잘리지 않게 조금 작게
    stamp = false;
    const p = await b.newPage();
    const url = await p.evaluate(async (src) => {
      const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src); await img.decode();
      const N = 960, w = 360, h = 300, c = new OffscreenCanvas(N, N), g = c.getContext('2d');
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
    }, body);
    require('fs').writeFileSync(path.join(out, `stamp-${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
    await p.close();
  };
  const want = (x) => !only || only.includes(x);
  await Promise.all([...Object.keys(COLOR).filter((x) => want(x.replace(/^pal-/, ''))).map(color), ...STAMPS.filter(want).map(ink)]);
  await b.close();
  // 색을 128가지로 줄여 크기를 1/5로 (눈으로는 차이가 안 보임). 파이썬 Pillow가 없으면 큰 채로 둠
  const py = "import sys\nfrom PIL import Image\nfor f in sys.argv[1:]: Image.open(f).convert('RGBA').quantize(128, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(f, optimize=True)";
  try { require('child_process').execFileSync('python3', ['-c', py, ...Object.keys(COLOR).filter((x) => want(x.replace(/^pal-/, ''))).map((x) => path.join(out, `${x}.png`))]); } catch { console.warn('Pillow가 없어서 그림 크기를 줄이지 못했어요'); }
})();
