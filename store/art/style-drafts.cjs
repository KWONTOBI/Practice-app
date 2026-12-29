// 🎨 새 알 동물의 그림 느낌 시안: 주인이 고른 '크레용' 느낌의 그림체 4가지 (펭귄·케르베로스). 앱에는 안 들어감.
// → 2026-12-29에 puff(몽글몽글)로 결정. 앱에 쓰는 그림은 animals.cjs가 만들고, 이 파일은 고르지 않은 시안의 기록
// 주인이 고른 그림체만 animals.cjs로 옮기고 이 파일은 지워도 됨. 값은 240×240 SVG 안쪽 그림. 앞선 시안(파스텔·게임·픽셀)은 깃 기록 906676f에 있음
// 크레용 그림체 4가지: neat 또박또박 / puff 몽글몽글 / kid 쓱쓱 낙서 / book 그림책
const K='#3B2F2F';
const oval=(x,y,a,b)=>`M${x-a} ${y} a${a} ${b} 0 1 0 ${2*a} 0 a${a} ${b} 0 1 0 ${-2*a} 0 Z`, circle=(x,y,r)=>oval(x,y,r,r);
const G=(t,x)=>`<g transform="${t}">${x}</g>`;
let n=0,seed=1; const id=()=>'q'+(++n);
const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
/** 크레용으로 왔다 갔다 칠한 줄. box=[가운데x,가운데y,반지름] */
const zig=([cx,cy,R],deg,gap,j=1.5)=>{const a=deg*Math.PI/180,c=Math.cos(a),s=Math.sin(a);let d='',k=0;for(let t=-R;t<=R;t+=gap){const e=(k++%2?1:-1);for(const u of [e*R,-e*R]){const x=u+(rnd()-.5)*j*4,y=t+(rnd()-.5)*j+(u===-e*R?gap*.5:0);d+=(d?'L':'M')+(cx+x*c-y*s).toFixed(1)+' '+(cy+x*s+y*c).toFixed(1)+' ';}}return d};
const reg='filterUnits="userSpaceOnUse" x="-120" y="-120" width="400" height="400"';
const grain=(i,f,m,b,s)=>`<filter id="${i}" ${reg}><feTurbulence type="fractalNoise" baseFrequency="${f}" numOctaves="2" seed="${s}" result="g"/><feColorMatrix in="g" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${m} ${b}" result="m"/><feComposite in="SourceGraphic" in2="m" operator="in"/></filter>`;
const wob=(i,f,sc,s)=>`<filter id="${i}" ${reg}><feTurbulence type="fractalNoise" baseFrequency="${f}" numOctaves="2" seed="${s}" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="${sc}" xChannelSelector="R" yChannelSelector="G"/></filter>`;
const DEFS=`<defs>${grain('gS','.32',-6,4.5,8)}${grain('gM','.3',-8,4.7,5)}${grain('gL','.24 .2',-9,4.7,11)}${wob('w1',.05,7,4)}${wob('w2',.03,11,9)}${wob('w3',.09,5,2)}</defs>`;
const all=[120,120,170];
const clip=(d,x,grow=0)=>{const i=id();return grow?`<mask id="${i}" maskUnits="userSpaceOnUse" x="-120" y="-120" width="400" height="400"><path d="${d}" fill="#fff" stroke="#fff" stroke-width="${grow}"/></mask><g mask="url(#${i})">${x}</g>`:`<clipPath id="${i}"><path d="${d}"/></clipPath><g clip-path="url(#${i})">${x}</g>`};
const S1=(d,c,w,f='gS',o=1)=>`<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" filter="url(#${f})" opacity="${o}"/>`;
const A={};
const wrap=(x,w)=>DEFS+`<g filter="url(#${w})">${x}</g>`;

// ── A. 또박또박 크레용: 진한 갈색 테두리 + 꽉 채운 색 ──
{
  const F=(d,c,dk,{box=all,a=68,w=7}={})=>`<path d="${d}" fill="${c}"/>`+clip(d,(dk?S1(zig(box,a,9),dk,4.5,'gM',.55):'')+S1(zig(box,a,11),'#fff',2.4,'gM',.32))+(w?S1(d,K,w):'');
  const L=(d,c=K,w=6)=>S1(d,c,w);
  const eye=(x,y,r=9)=>`<path d="${circle(x,y,r)}" fill="${K}"/><circle cx="${x-r*.3}" cy="${y-r*.35}" r="${r*.38}" fill="#fff"/>`;
  const ck=(x,y,a=12)=>clip(oval(x,y,a,a*.68),S1(zig([x,y,a+3],60,5),'#FF7F9E',4.5,'gS'));
  const note=(x,y,c=K)=>L(`M${x} ${y} v-27 l18 -6 v26`,c,5)+`<path d="${circle(x-6,y,7.5)} ${circle(x+12,y-6,7.5)}" fill="${c}"/>`;
  const violin=G('translate(108 168) rotate(-32) scale(1.12)',F('M34 -6 H94 V6 H34 Z','#8A5A33','',{box:[60,0,40],w:5})+F('M-46 0 C-46 -27 -21 -29 -11 -18 C-5 -13 1 -13 6 -18 C18 -27 41 -23 41 0 C41 23 18 27 6 18 C1 13 -5 13 -11 18 C-21 29 -46 27 -46 0 Z','#F39A45','#D9742A',{box:[0,0,55],a:20,w:6})+L('M-26 0 H36','#FFF6DC',3.4));
  const penguin=()=>F('M74 212 L54 230 H106 L102 210 Z M138 210 L134 230 H186 L166 212 Z','#FFA62B','#E8821A')
    +F('M118 18 C174 16 194 68 194 122 C194 180 172 218 120 218 C66 218 46 180 46 122 C44 70 62 20 118 18 Z','#5B8DEF','#2F5FC4')
    +F('M120 76 C104 50 72 58 72 90 C72 106 80 112 77 126 C67 164 84 205 120 205 C158 205 173 164 163 126 C160 112 168 106 168 90 C168 58 136 50 120 76 Z','#FFFDF6','',{w:5})
    +eye(96,87)+eye(144,87)+ck(82,108)+ck(158,108)+F('M107 104 Q120 97 133 104 L120 120 Z','#FFA62B','',{w:5})
    +violin+L('M56 122 L158 214','#7A4A22',6.5)
    +F('M50 110 C22 126 12 162 28 180 C48 176 62 154 64 130 Z','#5B8DEF','#2F5FC4')+F('M190 110 C220 128 224 170 204 196 C190 212 166 216 152 208 C150 196 164 190 170 180 C176 166 178 148 176 128 Z','#5B8DEF','#2F5FC4')
    +F('M120 132 L96 118 V148 Z M120 132 L144 118 V148 Z','#F0563F','',{w:5.5});
  const head=(x,y,s,r,sl)=>G(`translate(${x} ${y}) rotate(${r}) scale(${s})`,
    F('M-38 -12 L-46 -60 L-8 -38 Z M38 -12 L46 -60 L8 -38 Z','#A57FE0','#7349B8',{box:[0,-30,60]})
    +F('M0 -44 C30 -46 46 -20 44 6 C42 34 22 46 0 46 C-24 46 -42 34 -44 6 C-46 -22 -28 -44 0 -44 Z','#A57FE0','#7349B8',{box:[0,0,62]})
    +`<ellipse cx="0" cy="22" rx="25" ry="20" fill="#FFFDF6"/>`+L(oval(0,22,25,20),K,4.5)
    +(sl?L('M-31 -8 q9 -12 18 0 M13 -8 q9 -12 18 0',K,6):eye(-19,-10,8.5)+eye(19,-10,8.5))+ck(-33,10,9)+ck(33,10,9)
    +`<path d="M-8 6 H8 L0 15 Z" fill="${K}" stroke="${K}" stroke-width="3" stroke-linejoin="round"/>`+F(oval(0,29,10,10),'#F0563F','',{box:[0,29,14],w:4.5}));
  const cerberus=()=>F('M176 192 C214 198 232 168 216 148 C232 148 240 120 220 100 C222 118 206 118 206 134 C196 130 190 142 194 154 C190 166 180 170 168 168 Z','#FF9A2E','#F0501F')
    +F('M58 136 C44 182 48 226 70 228 H172 C192 226 194 182 182 136 C166 100 74 100 58 136 Z','#A57FE0','#7349B8')
    +L('M72 226 q2 -20 21 -20 q19 0 19 20 M130 226 q2 -20 21 -20 q19 0 19 20',K,5.5)
    +head(53,110,.83,-14,1)+head(187,110,.83,14,1)+head(120,74,1.05,0)
    +F('M80 126 Q120 148 160 126 L163 142 Q120 165 77 142 Z','#F0563F','',{w:5.5})
    +L('M120 178 V224',K,8)+F(oval(120,164,17,19),'#FFD447','',{w:6})+L('M105 160 H135 M105 170 H135',K,3.4)+note(20,50)+note(212,44);
  A.neat={penguin:()=>wrap(penguin(),'w1'),cerberus:()=>wrap(cerberus(),'w1')};
}
// ── B. 몽글몽글 크레용: 같은 색의 진한 테두리 + 통통한 몸 ──
{
  const F=(d,c,o,{box=all,a=14,w=7.5,tex=1}={})=>`<path d="${d}" fill="${c}"/>`+clip(d,(tex?S1(zig(box,a,8,2.5),o,4,'gL',.38):'')+S1(zig(box,a+3,13,2),'#fff',5,'gL',.4))+(w?S1(d,o,w):'');
  const L=(d,c,w=6)=>S1(d,c,w);
  const eye=(x,y,r=10)=>`<ellipse cx="${x}" cy="${y}" rx="${r*.92}" ry="${r*1.1}" fill="${K}"/><circle cx="${x-r*.28}" cy="${y-r*.42}" r="${r*.38}" fill="#fff"/>`;
  const ck=(x,y,a=14)=>`<path d="${oval(x,y,a,a*.66)}" fill="#FF9DB4" filter="url(#gM)"/>`;
  const note=(x,y,c)=>L(`M${x} ${y} v-24 q12 2 13 12`,c,6)+`<path d="${circle(x-6,y+1,8)}" fill="${c}"/>`;
  const b='#8FB8F5',bo='#3E6FC9',v='#C3A8F0',vo='#7B55BE';
  const penguin=()=>F(oval(88,219,23,11),'#FFC067','#E8862A')+F(oval(152,219,23,11),'#FFC067','#E8862A')
    +F('M120 26 C190 26 214 92 214 142 C214 198 180 216 120 216 C60 216 26 198 26 142 C26 92 50 26 120 26 Z',b,bo)
    +`<path d="M120 86 C102 58 54 62 52 116 C50 172 78 205 120 205 C162 205 190 172 188 116 C186 62 138 58 120 86 Z" fill="#FFFEFA"/>`+S1('M120 86 C102 58 54 62 52 116 C50 172 78 205 120 205 C162 205 190 172 188 116 C186 62 138 58 120 86 Z',bo,3.5,'gM',.55)
    +eye(86,116)+eye(154,116)+ck(67,137)+ck(173,137)+F('M109 120 Q120 113 131 120 Q129 134 120 134 Q111 134 109 120 Z','#FFB84D','#E8862A',{w:4.5,tex:0})
    +G('translate(117 176) rotate(-24) scale(1.02)',F('M30 -5 H70 V5 H30 Z','#B98055','#8A5430',{box:[50,0,24],w:5,tex:0})+F('M-36 0 C-36 -22 -15 -23 -7 -14 C-2 -10 2 -10 7 -14 C15 -23 36 -21 36 0 C36 21 15 23 7 14 C2 10 -2 10 -7 14 C-15 23 -36 22 -36 0 Z','#FFB877','#CF7430',{box:[0,0,42],w:6})+L('M-20 0 H30','#FFF6E2',3.4))
    +L('M76 146 L158 206','#8A5430',5.5)
    +F('M34 130 C12 140 12 172 34 176 C52 178 62 162 64 150',b,bo)+F('M206 130 C228 140 228 178 206 191 C186 199 164 193 163 180 C172 170 176 160 177 150',b,bo)
    +note(198,40,'#F0668A');
  const head=(x,y,s,r,sl)=>G(`translate(${x} ${y}) rotate(${r}) scale(${s})`,
    F('M-32 -24 C-52 -46 -42 -64 -28 -57 C-19 -52 -11 -44 -9 -36 Z M32 -24 C52 -46 42 -64 28 -57 C19 -52 11 -44 9 -36 Z',v,vo,{box:[0,-40,60]})
    +F('M0 -44 C34 -44 52 -24 52 2 C52 32 28 44 0 44 C-28 44 -52 32 -52 2 C-52 -24 -34 -44 0 -44 Z',v,vo,{box:[0,0,66]})
    +`<ellipse cx="0" cy="20" rx="26" ry="19" fill="#FFFBFF"/>`
    +(sl?L('M-36 0 q9 -11 18 0 M18 0 q9 -11 18 0',K,6):eye(-24,-4,9)+eye(24,-4,9))+ck(-38,15,11)+ck(38,15,11)
    +`<ellipse cx="0" cy="8" rx="7" ry="5" fill="${K}"/><path d="M-9 18 Q0 14 9 18 Q9 33 0 33 Q-9 33 -9 18 Z" fill="#EE5F7C"/>`);
  const cerberus=()=>F('M194 198 C226 198 234 168 221 149 C219 160 212 160 210 152 C210 138 200 128 190 124 C195 140 186 144 184 158 Z','#FFB25C','#F06A3C')
    +F('M120 118 C176 118 198 150 198 186 C198 214 170 222 120 222 C70 222 42 214 42 186 C42 150 64 118 120 118 Z',v,vo)
    +F(oval(90,217,21,11),'#EFE4FF',vo,{tex:0,w:6})+F(oval(150,217,21,11),'#EFE4FF',vo,{tex:0,w:6})
    +head(56,104,.86,-10,1)+head(184,104,.86,10,1)+head(120,82,1.06,0)
    +L('M120 160 V204','#6E5F8C',9)+F(circle(120,151,16),'#FFDC6B','#D99A1E',{w:5.5,tex:0})+L('M107 147 H133 M108 157 H132','#D99A1E',3.4)
    +note(20,54,'#F0668A')+note(214,46,'#F0668A');
  A.puff={penguin:()=>wrap(penguin(),'w1'),cerberus:()=>wrap(cerberus(),'w1')};
}
// ── C. 쓱쓱 낙서: 선 밖으로 삐져나온 색칠, 아이가 그린 모양 ──
{
  const scr=(d,c,{box=all,a=-52,g=8,w=6,grow=8}={})=>`<path d="${d}" fill="#FFFDF6"/>`+`<path d="${d}" fill="${c}" opacity=".28"/>`+clip(d,S1(zig(box,a,g,4),c,w,'gS'),grow);
  const L=(d,c=K,w=5)=>S1(d,c,w)+G('translate(1.6 -1.4)',S1(d,c,w*.55,'gM',.8));
  const F=(d,c,o={})=>scr(d,c,o)+(o.line===0?'':L(d,K,o.lw??5));
  const dot=(x,y,r=7)=>`<path d="${circle(x,y,r)}" fill="${K}"/>`;
  const swirl=(x,y,s=1)=>L(`M${x} ${y} m${-3*s} 0 a${4*s} ${4*s} 0 1 1 ${5*s} ${3*s} a${8*s} ${7*s} 0 1 1 ${2*s} ${-9*s} a${10*s} ${9*s} 0 0 1 ${3*s} ${13*s}`,'#FF6F94',3.6);
  const note=(x,y,c=K)=>L(`M${x} ${y} v-28 l17 -5 v26`,c,4.5)+`<path d="${circle(x-6,y,7)} ${circle(x+11,y-6,7)}" fill="${c}"/>`;
  const penguin=()=>L('M88 206 V222 M88 222 l-18 7 M88 222 l0 9 M88 222 l17 7 M150 206 V222 M150 222 l-17 7 M150 222 l0 9 M150 222 l18 7','#FF9417',6.5)
    +F('M56 112 C34 122 14 146 12 172 C32 172 54 156 66 142 Z','#3F7BE8',{a:20,box:[40,140,50]})
    +F('M122 20 C172 20 190 74 188 126 C186 184 162 212 118 211 C72 210 52 178 52 126 C52 72 72 20 122 20 Z','#3F7BE8')
    +F('M120 66 C96 46 72 64 76 92 C78 104 84 110 80 124 C70 160 84 198 120 198 C156 198 170 160 160 124 C156 110 164 104 165 92 C168 62 142 46 120 66 Z','#FFFDF6',{g:40,w:.1})
    +dot(100,84)+dot(140,84)+swirl(84,106)+swirl(156,106)+F('M108 99 Q121 93 134 99 L121 115 Z','#FF9417',{a:10,g:5,w:4,box:[120,102,22],grow:4,lw:4.5})
    +G('translate(110 168) rotate(-30) scale(1.12)',L('M38 -3 H92 M38 4 H92 M92 -9 v20','#8A5A33',4.5)+F('M-24 -20 a21 20 0 1 0 0.1 40 C-10 20 -8 12 0 12 C6 12 8 17 20 17 a17 17 0 1 0 0 -34 C8 -17 6 -12 0 -12 C-8 -12 -10 -20 -24 -20 Z','#F58A2B',{a:70,g:7,w:5,box:[0,0,50],grow:5})+L('M-28 0 H38',K,2.6))
    +L('M62 120 L160 214','#8A5A33',5.5)
    +F('M186 112 C212 126 220 166 202 192 C188 208 166 208 154 200 C158 190 170 186 174 176 C180 160 178 146 178 132 Z','#3F7BE8',{a:20,box:[186,160,56]})
    +F('M120 132 L97 119 L98 147 Z M120 132 L143 118 L143 147 Z','#EE4030',{a:80,g:5,w:4,box:[120,132,28],grow:4,lw:4.5})+note(206,52,K);
  const head=(x,y,s,r,sl)=>G(`translate(${x} ${y}) rotate(${r}) scale(${s})`,
    F('M-37 -16 L-42 -62 L-10 -40 Z M37 -16 L44 -60 L10 -40 Z','#8E5BD6',{box:[0,-36,58],a:40,g:7,grow:6})
    +F('M2 -43 C30 -44 45 -20 43 6 C41 32 22 44 0 44 C-24 44 -42 32 -43 4 C-44 -22 -26 -42 2 -43 Z','#8E5BD6',{box:[0,0,64]})
    +`<ellipse cx="0" cy="22" rx="23" ry="18" fill="#FFFDF6"/>`+L(oval(0,22,23,18),K,3.6)
    +(sl?L('M-30 -6 q8 -13 17 0 M13 -6 q8 -13 17 0',K,5):`<path d="${circle(-17,-11,12)} ${circle(17,-11,12)}" fill="#FFFDF6"/>`+L(circle(-17,-11,12)+circle(17,-11,12),K,3.6)+dot(-15,-9,6)+dot(15,-9,6))
    +dot(0,9,5.5)+`<path d="${oval(0,27,8.5,9)}" fill="#EE4030"/>`+L(oval(0,27,8.5,9),K,3.4));
  const cerberus=()=>F('M176 196 L206 200 L200 178 L226 176 L212 154 L236 138 L208 132 L214 104 L190 124 L184 150 Z','#FF8A1F',{a:-70,g:6,box:[205,150,56]})
    +L('M78 196 V230 M78 230 h-12 M104 200 V230 M104 230 h-12 M140 200 V230 M140 230 h12 M166 196 V230 M166 230 h12',K,6)
    +F('M62 138 C50 170 54 206 76 208 C104 212 140 212 166 208 C188 204 190 170 180 138 C164 102 78 102 62 138 Z','#8E5BD6')
    +head(52,108,.84,-13,1)+head(188,108,.84,13,1)+head(120,74,1.06,0)
    +F('M82 124 Q120 146 158 124 L161 138 Q120 162 79 139 Z','#EE4030',{a:0,g:5,w:4,box:[120,142,46],grow:4,lw:4.5})
    +L('M121 172 L120 228 M104 230 H137',K,6)+F(circle(120,162,16),'#FFCB2E',{a:30,g:5,w:4,box:[120,162,22],grow:4})+L('M108 157 H133 M107 167 H132',K,2.6)
    +note(20,48)+note(212,42);
  A.kid={penguin:()=>wrap(penguin(),'w2'),cerberus:()=>wrap(cerberus(),'w2')};
}
// ── D. 그림책: 테두리 없이 색을 겹겹이 문지른 크레용 ──
{
  const F=(d,c,lt,dk,{box=all,a=38}={})=>{const u=id(),v=id();const [x,y,R]=box;
    const gr=(i,col,flip)=>`<linearGradient id="${i}" gradientUnits="userSpaceOnUse" x1="${x-R*.5}" y1="${y-R*.7}" x2="${x+R*.5}" y2="${y+R*.7}"><stop offset="${flip?.45:0}" stop-color="${col}" stop-opacity="${flip?0:1}"/><stop offset="${flip?1:.6}" stop-color="${col}" stop-opacity="${flip?1:0}"/></linearGradient>`;
    return gr(u,lt)+gr(v,dk,1)+`<path d="${d}" fill="${c}"/>`+S1(d,c,4,'gM')+clip(d,S1(zig(box,a,8,3),`url(#${v})`,7,'gL',.95)+S1(zig(box,a+8,10,3),`url(#${u})`,6,'gL',.9))};
  const L=(d,c=K,w=5)=>S1(d,c,w);
  const ck=(x,y,a=13)=>`<path d="${oval(x,y,a,a*.72)}" fill="#F58C8C" filter="url(#gL)" opacity=".9"/>`;
  const dot=(x,y,r=6.5)=>`<path d="${circle(x,y,r)}" fill="#2C2430"/>`;
  const note=(x,y,c)=>L(`M${x} ${y} v-26 l16 -5 v25`,c,5.5)+`<path d="${circle(x-6,y,8)} ${circle(x+10,y-6,8)}" fill="${c}" filter="url(#gS)"/>`;
  const penguin=()=>F('M72 216 C56 216 50 232 64 232 H110 C114 222 106 212 96 212 Z M134 212 C124 212 122 226 128 232 H178 C188 230 180 214 164 214 Z','#EFA23A','#FFC76B','#C9701F',{box:[120,222,70]})
    +F('M190 112 C214 132 224 168 210 196 C200 206 184 200 180 186 Z','#2C4A7C','#4A6FA8','#16294D',{box:[196,160,50]})
    +F('M116 40 C164 34 190 84 194 134 C198 188 172 220 122 220 C70 220 44 190 48 136 C52 86 74 44 116 40 Z','#35578F','#6C93CC','#1B3260',{box:[120,130,100]})
    +F('M116 100 C82 104 66 146 74 176 C80 200 98 210 122 210 C148 210 166 196 170 172 C174 140 152 98 116 100 Z','#FBF3E2','#FFFFFF','#E0CFB2',{box:[122,156,58]})
    // 살짝 기울여 바이올린에 볼을 댄 얼굴
    +G('rotate(-9 116 70)',F('M116 14 C152 12 170 42 166 72 C162 98 144 110 116 110 C88 110 70 98 68 72 C66 42 82 14 116 14 Z','#35578F','#7BA2D8','#1F3868',{box:[116,62,54]})
      +F('M116 60 C106 44 82 48 82 72 C82 94 98 102 116 102 C134 102 150 94 150 72 C150 48 126 44 116 60 Z','#FBF3E2','#FFFFFF','#EAD9BC',{box:[116,74,38]})
      +L('M91 74 q8 -10 16 0 M125 74 q8 -10 16 0','#2C2430',5)+ck(91,88,10)+ck(141,88,10)+F('M106 80 Q116 74 126 80 L116 95 Z','#EFA23A','#FFC76B','#C9701F',{box:[116,85,14]}))
    +F('M72 110 C96 126 140 124 162 104 L168 120 C144 142 96 144 70 126 Z M84 126 L74 160 L94 164 L102 134 Z','#D9483B','#F27B62','#A32A28',{box:[118,130,52]})
    +G('translate(122 166) rotate(-28) scale(1.06)',F('M32 -6 H92 V6 H32 Z M88 -10 h14 v20 h-14 Z','#7A4A2A','#A87144','#4F2C16',{box:[66,0,40]})+F('M-46 0 C-46 -27 -21 -29 -11 -18 C-5 -13 1 -13 6 -18 C18 -27 41 -23 41 0 C41 23 18 27 6 18 C1 13 -5 13 -11 18 C-21 29 -46 27 -46 0 Z','#D9822B','#FFB65C','#A3541A',{box:[0,0,50]})+L('M-26 -2 H60 M-26 3 H60','#FFF1D0',2)+L('M-20 -12 q-5 4 0 8 M-20 12 q5 -4 0 -8','#5A2E14',3.4))
    +L('M66 132 L172 212','#5A3A22',5.5)
    +F('M56 128 C32 142 28 172 46 186 C62 186 76 166 78 146 Z','#2C4A7C','#5C82BA','#16294D',{box:[54,156,40]});
  const head=(x,y,s,r,sl)=>G(`translate(${x} ${y}) rotate(${r}) scale(${s})`,
    F('M-38 -10 C-48 -34 -48 -56 -40 -64 C-26 -58 -12 -46 -8 -36 Z M38 -10 C48 -34 48 -56 40 -64 C26 -58 12 -46 8 -36 Z','#5E4585','#8C6DBA','#382558',{box:[0,-36,50]})
    +F('M0 -44 C28 -44 44 -22 43 2 C42 30 24 46 0 46 C-24 46 -42 30 -43 2 C-44 -22 -28 -44 0 -44 Z','#6B5096','#A98BD4','#422C68',{box:[0,0,52]})
    +F('M0 -2 C18 -4 30 10 28 26 C24 42 10 46 0 46 C-10 46 -24 42 -28 26 C-30 10 -18 -4 0 -2 Z','#EBDDF2','#FFFFFF','#CDB6DF',{box:[0,22,28]})
    +(sl?L('M-31 -8 q9 -11 18 0 M13 -8 q9 -11 18 0','#231833',5.6):`<path d="${circle(-19,-9,9)} ${circle(19,-9,9)}" fill="#FFF7E6"/>`+dot(-18,-8,6)+dot(18,-8,6))
    +ck(-32,11,9)+ck(32,11,9)+`<path d="M-9 4 Q0 0 9 4 Q6 13 0 13 Q-6 13 -9 4 Z" fill="#2C2430"/><path d="${oval(0,29,10,11)}" fill="#8E2B3A"/><path d="${oval(0,35,6.5,4.5)}" fill="#F58C8C"/>`);
  const cerberus=()=>F('M172 198 C216 204 236 170 218 148 C234 146 240 116 218 94 C222 114 204 116 206 132 C196 126 186 138 190 152 C188 164 180 170 168 168 Z','#F07A24','#FFD35C','#C93A1E',{box:[204,150,56],a:70})
    +F('M64 130 C46 176 46 224 70 230 H170 C194 224 194 176 176 130 C160 98 80 98 64 130 Z','#6B5096','#9A7CC8','#3E2A62',{box:[120,180,72]})
    +F('M92 156 C94 192 104 208 120 208 C136 208 146 192 148 156 Z','#EBDDF2','#FFFFFF','#CDB6DF',{box:[120,182,34]})
    +F('M64 232 C52 226 58 208 78 208 C100 208 106 226 96 232 Z M144 232 C134 226 140 208 162 208 C184 208 188 226 176 232 Z','#7E62AC','#B79CDE','#4A3274',{box:[120,220,66]})
    +head(53,108,.83,-14,1)+head(187,108,.83,14,1)+head(120,74,1.06,0)
    +F('M80 124 Q120 148 160 124 L164 141 Q120 166 76 141 Z','#D9483B','#F27B62','#A32A28',{box:[120,142,46]})
    +L('M120 176 V230','#3A3040',8)+F(oval(120,164,17,19),'#F2B632','#FFE48A','#C07F16',{box:[120,164,20]})+L('M106 160 H134 M106 170 H134','#8A5A14',3)
    +note(20,50,'#D9483B')+note(214,44,'#EFA23A');
  A.book={penguin:()=>wrap(penguin(),'w3'),cerberus:()=>wrap(cerberus(),'w3')};
}
module.exports=Object.fromEntries(Object.entries(A).map(([k,v])=>[k,Object.fromEntries(Object.entries(v).map(([a,f])=>{seed=7;return [a,f()]}))]));
