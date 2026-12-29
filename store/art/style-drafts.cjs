// 🎨 새 알 동물의 그림 느낌 시안 4가지 (펭귄·케르베로스). 앱에는 안 들어감. 주인이 고른 느낌만 animals.cjs로 옮기고 이 파일은 지워도 됨.
// soft 말랑 파스텔 / crayon 크레용 / game 멋진 게임 캐릭터 / pixel 옛날 게임 픽셀. 값은 240×240 SVG 안쪽 그림
const K='#3B2F2F';
const oval=(x,y,a,b)=>`M${x-a} ${y} a${a} ${b} 0 1 0 ${2*a} 0 a${a} ${b} 0 1 0 ${-2*a} 0 Z`, circle=(x,y,r)=>oval(x,y,r,r);
const G=(t,x)=>`<g transform="${t}">${x}</g>`;
const S={};
// ── ① 말랑 파스텔: 둥글둥글한 몸, 같은 색의 부드러운 선, 작은 손발
{
  const P=(d,f,s,w=5)=>`<path d="${d}" fill="${f}" stroke="${s}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const ln=(d,s,w=5)=>`<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const eye=(x,y,r=10)=>`<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r*1.15}" fill="#4A3B45"/><circle cx="${x-r*.3}" cy="${y-r*.4}" r="${r*.4}" fill="#fff"/><circle cx="${x+r*.35}" cy="${y+r*.45}" r="${r*.2}" fill="#fff"/>`;
  const bl=(x,y,a=13)=>`<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${a*.62}" fill="#FFA9BC" opacity=".85"/>`;
  const defs=`<defs><linearGradient id="mb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#B4CDF5"/><stop offset="1" stop-color="#8FAEE6"/></linearGradient><linearGradient id="mp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#D3C2F3"/><stop offset="1" stop-color="#B39ADF"/></linearGradient><linearGradient id="mf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFD59A"/><stop offset="1" stop-color="#FF9E8A"/></linearGradient></defs>`;
  const b='#6E8CCB',v='#8E73C2';
  const sh=(x,y,r)=>`<ellipse cx="${x}" cy="${y}" rx="${r}" ry="7" fill="#000" opacity=".08"/>`;
  S.soft={penguin:defs+sh(120,226,82)
    +P(oval(88,218,22,11),'#FFC27A','#E89B4A')+P(oval(152,218,22,11),'#FFC27A','#E89B4A')
    +P('M120 24 C190 24 214 92 214 142 C214 198 180 216 120 216 C60 216 26 198 26 142 C26 92 50 24 120 24 Z','url(#mb)',b)
    +`<path d="M120 84 C102 58 52 62 50 116 C48 172 78 207 120 207 C162 207 192 172 190 116 C188 62 138 58 120 84 Z" fill="#FFFDF8"/>`
    +`<path d="M62 60 q14 -18 34 -22" stroke="#fff" stroke-width="7" stroke-linecap="round" fill="none" opacity=".6"/>`
    +eye(84,118)+eye(156,118)+bl(66,138)+bl(174,138)+P('M111 122 Q120 117 129 122 Q127 133 120 133 Q113 133 111 122 Z','#FFB65C','#E89B4A',4)
    +G('translate(118 176) rotate(-24) scale(.95)',P('M30 -5 H70 V5 H30 Z','#B07A55','#8F5E3D',4)+P('M-34 0 C-34 -21 -14 -22 -7 -13 C-2 -10 2 -10 7 -13 C14 -22 34 -20 34 0 C34 20 14 22 7 13 C2 10 -2 10 -7 13 C-14 22 -34 21 -34 0 Z','#F3B07A','#B9784A',4.5)+ln('M-20 0 H30','#FFF3E0',3))
    +ln('M78 146 L158 206','#B07A55',5)
    +P('M34 130 C14 140 14 170 34 174 C50 176 60 162 62 150','url(#mb)',b)+P('M206 130 C226 140 226 178 206 190 C186 198 166 192 164 180 C172 170 178 160 180 150','url(#mb)',b)
    +ln('M196 30 v22 M196 30 q10 0 12 10','#F28BA8',5)+`<circle cx="190" cy="53" r="7" fill="#F28BA8"/>`,
  cerberus:defs+sh(120,228,84)
    +P('M196 196 C224 196 232 168 220 150 C218 160 212 160 210 152 C210 138 200 130 192 126 C196 140 186 144 184 158 Z','url(#mf)','#E8816A')
    +P('M120 118 C176 118 198 150 198 186 C198 214 170 222 120 222 C70 222 42 214 42 186 C42 150 64 118 120 118 Z','url(#mp)',v)
    +P(oval(92,216,20,11),'#E6DBF9',v)+P(oval(148,216,20,11),'#E6DBF9',v)
    +(()=>{const h=(x,y,s,r,sleep)=>G(`translate(${x} ${y}) rotate(${r}) scale(${s})`,
        P('M-34 -26 C-52 -46 -40 -62 -28 -56 C-20 -52 -12 -44 -10 -36 Z M34 -26 C52 -46 40 -62 28 -56 C20 -52 12 -44 10 -36 Z','url(#mp)',v)
        +P('M0 -44 C34 -44 52 -24 52 2 C52 32 28 44 0 44 C-28 44 -52 32 -52 2 C-52 -24 -34 -44 0 -44 Z','url(#mp)',v)
        +`<ellipse cx="0" cy="20" rx="26" ry="19" fill="#F5EFFF"/>`
        +(sleep?ln('M-36 0 q9 -10 18 0 M18 0 q9 -10 18 0','#4A3B45',5):eye(-24,-4,8.5)+eye(24,-4,8.5))+bl(-38,14,10)+bl(38,14,10)
        +`<ellipse cx="0" cy="8" rx="6.5" ry="4.5" fill="#4A3B45"/>`+`<path d="M-8 18 Q0 14 8 18 Q8 32 0 32 Q-8 32 -8 18 Z" fill="#E86F86"/>`);
      return h(56,104,.86,-10,true)+h(184,104,.86,10,true)+h(120,82,1.06,0)})()
    +P('M112 152 h16 v44 h-16 Z','#9A8FB0','#7A6F92',4)+P(circle(120,150,15),'#FFE08F','#D9A93F',4.5)+ln('M107 146 H133 M108 155 H132','#D9A93F',3)
    +ln('M22 40 v20 M22 40 q10 0 12 9 M214 34 v20 M214 34 q10 0 12 9','#F28BA8',5)+`<circle cx="16" cy="61" r="7" fill="#F28BA8"/><circle cx="208" cy="55" r="7" fill="#F28BA8"/>`};
}
// ── ② 크레용 손그림: 삐뚤빼뚤한 선, 크레용 결
{
  let id=0;
  const defs=`<defs><filter id="wob" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="2" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="9" result="d"/><feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="2" seed="8" result="g"/><feColorMatrix in="g" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -7 4.6" result="m"/><feComposite in="d" in2="m" operator="in"/></filter></defs>`;
  const hatch=(c,a,gap=7,w=6)=>{let s='';for(let i=-260;i<520;i+=gap)s+=`M${i} -20 l${a} 280 `;return `<path d="${s}" stroke="${c}" stroke-width="${w}" fill="none"/>`};
  const C=(d,c,{o=K,w=6,a=150,dark}={})=>{const i='c'+(++id)+Math.random().toString(36).slice(2,6);return `<clipPath id="${i}"><path d="${d}"/></clipPath><g clip-path="url(#${i})"><path d="${d}" fill="${c}" opacity=".55"/><g filter="url(#wob)">${hatch(c,a)}${dark?hatch(dark,-90,19,4):''}</g></g>`+(w?`<path d="${d}" fill="none" stroke="${o}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round" filter="url(#wob)"/>`:'')};
  const l=(d,c=K,w=6)=>`<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round" filter="url(#wob)"/>`;
  const dot=(x,y,r=8)=>`<path d="${circle(x,y,r)}" fill="${K}" filter="url(#wob)"/><circle cx="${x-2}" cy="${y-3}" r="2.6" fill="#fff"/>`;
  const W=(d)=>`<path d="${d}" fill="#FFFDF6"/>`;
  const cheek=(x,y)=>l(`M${x-11} ${y} q5 -7 9 0 q5 7 11 -2`,'#FF7F9E',5);
  const note=(x,y)=>l(`M${x} ${y} v-28 l18 -6 v26`,K,5)+`<path d="${circle(x-6,y,7)} ${circle(x+12,y-6,7)}" fill="${K}" filter="url(#wob)"/>`;
  S.crayon={penguin:defs+C('M70 214 L56 230 H104 L98 212 Z M142 212 L138 230 H186 L170 214 Z','#FFA62B',{a:60})
    +W('M118 20 C176 18 196 70 194 122 C194 178 172 218 120 218 C66 218 46 178 46 122 C44 70 62 22 118 20 Z')
    +C('M118 20 C176 18 196 70 194 122 C194 178 172 218 120 218 C66 218 46 178 46 122 C44 70 62 22 118 20 Z','#4C7BD9',{dark:'#2F58AE'})
    +W('M120 76 C104 52 74 60 74 90 C74 104 80 112 78 126 C68 164 84 204 120 204 C158 204 172 164 162 126 C160 112 168 104 166 90 C166 60 136 52 120 76 Z')+l('M120 76 C104 52 74 60 74 90 C74 104 80 112 78 126 C68 164 84 204 120 204 C158 204 172 164 162 126 C160 112 168 104 166 90 C166 60 136 52 120 76 Z',K,4)
    +dot(98,90)+dot(142,90)+cheek(84,110)+cheek(158,110)+C('M104 100 L138 98 L122 118 Z','#FFA62B',{w:5,a:40})
    +G('translate(110 168) rotate(-32) scale(1.08)',C('M34 -6 H94 V6 H34 Z','#8A5A33',{w:4,a:30})+W('M-44 0 C-44 -26 -20 -28 -11 -17 C-5 -13 1 -13 6 -17 C18 -26 40 -22 40 0 C40 22 18 26 6 17 C1 13 -5 13 -11 17 C-20 28 -44 26 -44 0 Z')+C('M-44 0 C-44 -26 -20 -28 -11 -17 C-5 -13 1 -13 6 -17 C18 -26 40 -22 40 0 C40 22 18 26 6 17 C1 13 -5 13 -11 17 C-20 28 -44 26 -44 0 Z','#F0903A',{w:5,a:70})+l('M-26 0 H36','#FFF6DC',3))
    +l('M58 124 L158 214','#8A5A33',6)
    +C('M50 112 C22 128 14 164 30 180 C48 174 62 154 64 132 Z','#4C7BD9',{w:6,dark:'#2F58AE'})+C('M190 112 C218 130 222 170 202 196 C188 210 166 214 154 208 C152 196 164 190 170 180 C176 166 178 148 176 130 Z','#4C7BD9',{w:6,dark:'#2F58AE'})
    +C('M120 134 L98 122 V148 Z M120 134 L142 122 V148 Z','#EE4B3A',{w:5,a:40}),
  cerberus:defs+C('M176 190 C214 196 232 166 216 146 C232 146 240 118 220 98 C222 116 206 116 206 132 C196 128 190 140 194 152 C190 164 180 168 168 166 Z','#FF8A1F',{a:60,dark:'#FFD23F'})
    +W('M58 136 C44 182 48 226 70 228 H172 C192 226 194 182 182 136 Z')+C('M58 136 C44 182 48 226 70 228 H172 C192 226 194 182 182 136 Z','#8A5FC7',{dark:'#6440A0'})
    +l('M74 228 q2 -20 20 -20 q18 0 18 20 M132 228 q2 -20 20 -20 q18 0 18 20',K,5)
    +(()=>{const h=(x,y,s,r,sl)=>G(`translate(${x} ${y}) rotate(${r}) scale(${s})`,
        C('M-36 -14 L-44 -60 L-8 -38 Z M36 -14 L46 -58 L10 -38 Z','#8A5FC7',{dark:'#6440A0'})+W('M0 -44 C30 -46 46 -20 44 6 C42 34 22 46 0 46 C-24 46 -42 34 -44 6 C-46 -22 -28 -44 0 -44 Z')
        +C('M0 -44 C30 -46 46 -20 44 6 C42 34 22 46 0 46 C-24 46 -42 34 -44 6 C-46 -22 -28 -44 0 -44 Z','#8A5FC7',{dark:'#6440A0'})
        +`<ellipse cx="0" cy="22" rx="25" ry="20" fill="#FFFDF6"/>`+l(oval(0,22,25,20),K,4)
        +(sl?l('M-30 -8 q9 -12 18 0 M12 -8 q9 -12 18 0','#FFFDF6',8)+l('M-30 -8 q9 -12 18 0 M12 -8 q9 -12 18 0',K,4):`<circle cx="-18" cy="-12" r="12" fill="#fff"/><circle cx="18" cy="-12" r="12" fill="#fff"/>`+l(circle(-18,-12,12)+circle(18,-12,12),K,4)+dot(-17,-11,6)+dot(17,-11,6))
        +`<path d="M-8 6 H8 L0 15 Z" fill="${K}" filter="url(#wob)"/>`+C(oval(0,29,10,10),'#EE4B3A',{w:4,a:30}));
      return h(54,110,.82,-14,true)+h(186,110,.82,14,true)+h(120,74,1.05,0)})()
    +C('M80 124 Q120 148 160 124 L164 142 Q120 166 76 142 Z','#EE4B3A',{w:5,a:40})+l('M120 176 V228',K,8)+W(oval(120,162,17,19))+C(oval(120,162,17,19),'#FFD23F',{w:5,a:30})+l('M105 158 H135 M105 168 H135',K,3)+note(20,50)+note(210,44)};
}
// ── ③ 멋진 게임 캐릭터: 날카로운 모양, 두 톤 명암, 빛나는 눈
{
  const P=(d,f,w=5,s='#1B1426')=>`<path d="${d}" fill="${f}" stroke="${s}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const N=(d,f,o=1)=>`<path d="${d}" fill="${f}" opacity="${o}"/>`;
  const ln=(d,s,w)=>`<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const defs=`<defs><filter id="gl" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="5"/></filter><linearGradient id="fl" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#FFE45C"/><stop offset=".45" stop-color="#FF8A1F"/><stop offset="1" stop-color="#F0342C"/></linearGradient><linearGradient id="gb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3C5FA8"/><stop offset="1" stop-color="#1C2C5C"/></linearGradient><linearGradient id="gp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5D4596"/><stop offset="1" stop-color="#2A1D52"/></linearGradient><linearGradient id="gv" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF9A4A"/><stop offset="1" stop-color="#B53A1E"/></linearGradient></defs>`;
  const glow=(d,c)=>`<path d="${d}" fill="${c}" filter="url(#gl)" opacity=".9"/>`;
  S.game={penguin:defs+`<ellipse cx="122" cy="229" rx="78" ry="8" fill="#000" opacity=".2"/>`
    +ln('M20 178 C10 120 40 52 104 30','#7FE3FF',5)+ln('M222 60 C238 104 232 150 212 184','#7FE3FF',4)
    +P('M78 208 L58 230 L110 230 L104 206 Z M140 206 L138 230 L192 230 L166 206 Z','#FFA62B')
    +P('M126 24 C168 26 186 62 186 104 L198 152 C200 194 170 218 122 218 C74 218 50 192 54 150 L66 98 C66 54 88 24 126 24 Z','url(#gb)')
    +N('M150 34 C174 50 180 80 180 106 L192 154 C192 186 172 206 146 212 C170 180 174 130 150 34 Z','#0F1A3E',.55)
    +P('M122 92 C104 66 80 72 82 98 C84 114 88 118 84 134 C74 168 88 204 122 206 C156 204 168 168 160 134 C156 118 160 114 162 98 C164 72 140 66 122 92 Z','#F4F8FF',4)
    +N('M140 80 C158 74 162 86 160 100 C158 114 154 120 158 136 C166 168 154 200 126 204 C146 178 150 130 140 80 Z','#B9CBE8',.8)
    // 노란 눈썹 깃
    +P('M112 78 L74 62 L48 34 L62 72 L92 90 Z M134 78 L170 60 L198 30 L186 70 L154 90 Z','#FFD23F',4)
    +P('M88 88 L114 96 C112 108 94 108 88 88 Z M158 88 L132 96 C134 108 152 108 158 88 Z','#fff',4)+N(circle(104,97,5.5)+circle(142,97,5.5),'#1B1426')+`<circle cx="102" cy="95" r="2" fill="#7FE3FF"/><circle cx="140" cy="95" r="2" fill="#7FE3FF"/>`
    +P('M106 104 L140 104 L124 126 Z','#FFA62B',4)+N('M124 105 L139 105 L125 124 Z','#D9701A')
    +G('translate(112 172) rotate(-34) scale(1.15)',P('M34 -5 H94 V5 H34 Z M90 -10 l18 -2 v24 l-18 -2 Z','#2B1B24',4)+P('M-48 0 L-40 -26 L-14 -20 L-4 -11 L8 -20 L38 -20 L34 0 L38 20 L8 20 L-4 11 L-14 20 L-40 26 Z','url(#gv)',4.5)+ln('M-28 -3 H90 M-28 3 H90','#FFF1C9',1.8)+N('M-40 -22 L-16 -17 L-8 -10 L-38 -8 Z','#FFD9A0',.7))
    +glow('M50 116 L60 108 L172 212 L162 220 Z','#7FE3FF')+ln('M54 112 L166 216','#E9FBFF',6)
    +P('M62 104 L28 138 L20 186 L48 178 L70 136 Z','url(#gb)')+P('M184 104 L216 140 L220 184 L196 210 L158 216 L164 192 L182 178 L184 140 Z','url(#gb)')+N('M206 138 L214 182 L194 206 L172 210 L198 182 Z','#0F1A3E',.55),
  cerberus:defs+`<ellipse cx="120" cy="230" rx="88" ry="8" fill="#000" opacity=".22"/>`
    +glow('M120 8 L150 40 L206 24 L204 70 L236 90 L214 130 L30 130 L4 90 L34 70 L36 24 L90 40 Z','#FF7A2F')
    +P('M120 2 L138 34 L160 12 L168 44 L206 22 L200 62 L234 72 L214 98 L236 128 L200 140 H40 L4 128 L26 98 L6 72 L40 62 L34 22 L72 44 L80 12 L102 34 Z','url(#fl)',4,'#B3261E')
    +P('M66 128 L42 178 L50 230 H98 L104 204 H136 L142 230 H190 L198 178 L174 128 Z','url(#gp)')
    +N('M150 134 L172 134 L192 180 L186 226 H146 L142 200 Z','#170F33',.55)+P('M96 140 L144 140 L136 186 L120 204 L104 186 Z','#8E79C9',4)
    +ln('M60 230 v-10 M74 230 v-10 M166 230 v-10 M180 230 v-10','#F4F0FF',5)
    +(()=>{const h=(x,y,s,r)=>G(`translate(${x} ${y}) rotate(${r}) scale(${s})`,
        P('M-32 -20 L-46 -70 L-10 -40 Z M32 -20 L46 -70 L10 -40 Z','url(#gp)')+N('M-34 -30 L-40 -56 L-20 -38 Z M34 -30 L40 -56 L20 -38 Z','#E0566B')
        +P('M0 -46 L26 -36 L44 -8 L58 8 L42 14 L46 30 L28 28 L18 50 H-18 L-28 28 L-46 30 L-42 14 L-58 8 L-44 -8 L-26 -36 Z','url(#gp)')
        +N('M4 -44 L26 -34 L42 -8 L54 7 L40 12 L43 27 L27 25 L18 46 L8 46 Z','#170F33',.5)
        +glow('M-34 -14 L-8 0 L-12 6 L-28 0 Z M34 -14 L8 0 L12 6 L28 0 Z','#FFE45C')+P('M-34 -14 L-8 0 L-12 6 L-28 0 Z M34 -14 L8 0 L12 6 L28 0 Z','#FFF3A6',3)
        +P('M-16 6 L0 0 L16 6 L24 24 L16 52 L0 60 L-16 52 L-24 24 Z','#8E79C9',4)+N('M-9 5 L9 5 L0 15 Z','#1B1426')
        +P('M-16 24 L16 24 L11 48 L0 54 L-11 48 Z','#5A0F22',3.5)+N('M-15 25 L-6 25 L-10 38 Z M15 25 L6 25 L10 38 Z','#fff')+N('M-7 48 L0 40 L7 48 L0 52 Z','#FF6F86'));
      return h(52,112,.86,-16)+h(188,112,.86,16)+h(120,82,1.08,0)})()
    +ln('M120 176 V230','#1B1426',11)+ln('M120 176 V230','#B9B3C9',4)+P('M102 156 L108 146 H132 L138 156 L134 180 H106 Z','#FFD23F',4.5)+ln('M105 158 H135 M106 169 H134','#1B1426',3)+N('M108 149 h8 v28 h-6 Z','#FFF3A6',.8)};
}
// ── ④ 픽셀 게임: 한 칸씩 찍은 옛날 게임기 그림
{
  const pal={k:'#2B2233',n:'#3F63B5',N:'#2C4688',w:'#FFFFFF',g:'#D5E0F2',o:'#FF9F1C',O:'#D9701A',p:'#FF9DB5',P:'#F2739A',r:'#E4432E',b:'#7A4A22',B:'#E58B3C',L:'#F9BE7C',y:'#FFD23F',Y:'#D99A1E',v:'#7E5FC0',V:'#55398F',l:'#C9B6F0',f:'#FF7A1F',F:'#FFD23F',m:'#B22B3E',s:'#B9B3C9'};
  const draw=(rows,cell,ox,oy)=>rows.map((r,y)=>[...r].map((c,x)=>c==='.'||c===' '?'':`<rect x="${ox+x*cell}" y="${oy+y*cell}" width="${cell+.05}" height="${cell+.05}" fill="${pal[c]}" shape-rendering="crispEdges"/>`).join('')).join('');
  const penguin=[
'.........kkkkkk.........',
'.......kknnnnnnkk.......',
'......knnnnnnnnnnk......',
'.....knnnnnnnnnnnNk.....',
'.....knnwwwnnwwwnNk.....',
'....knnwwwwwwwwwwnNk....',
'....knnwwkwwwwkwwnNk....',
'....knnwkkwwwwkkwnNk....',
'....knnwkkwookkkwnNk....'.replace('wookkkw','woowkkw').slice(0,24),
'....knnppwooOwwppnNk....'.slice(0,24),
'....knnwwwwOwwwwwnNk....'.slice(0,24),
'...knnnnwrwwwrwwnnNkbb..',
'..knnnnwwrrrrrwwwnNkbbk.',
'.knnnnwwwrwwwrwwBbbbNNk.',
'.knnkbwwwwwwwBBbbbwNnNk.',
'.knnkwbwwwBBBBBbwwgkNNk.',
'.knkkwwbBBLBBbBwwwgkNNk.',
'..kk.kwBbLLBBBBwwwgkNNk.',
'.....kwBBbBBBBwwwggkNk..',
'.....kwwBBbBBwwwwgkkk...',
'......kwwwwbwwwwggk.....',
'......kkwwwwbwwggkk.....',
'.....kooookkkkooook.....',
'.....kkkkkk..kkkkkk.....'];
  const cerb=[
'........kk......kk..........',
'.......kvvk....kvvk.........',
'.P.....kvvvkkkkvvvk.....P...',
'.PP....kvvvvvvvvvVk.....PP..',
'.P.....kvwkvvvwkvVk.....P...',
'PP.kk..kvkkvvvkkvVk..kkPP...',
'..kvvk.kvplllllpvVk.kvvk....',
'..kvvvkkvllkkkllvVkkvvVk....',
'..kvvvvkvlkmmmklvVkvvvVk.kf.',
'..kwvvwkvllkrkllvVkwvvwk.kfk',
'..kvwwvkkvllklllVkkvwwVkkffk',
'..kplllpkkvvvvvVkkplllpkfFfk',
'..kvlkklvkkrrrkkkvlkklVkfFfk',
'...kvmmlvkrryrrkvlmmVkkkFFk.',
'....kvvvvkkyyykkvvvVkkkffk..',
'.....kkkkvkyYykvkkkkVVkkk...',
'......kvvvkyyykvvvvVVk......',
'......kvvvkkskkvvvvVVk......',
'......kvvvvkskvvvvVVVk......',
'......kvvvvkskvvvvVVVk......',
'......kvkkvkskvkkvVVVk......',
'......klkllkskllklkVVk......',
'......kkkkkkkkkkkkkkkk......'];
  S.pixel={penguin:draw(penguin,10,0,0),cerberus:draw(cerb,8.5,1,22)};
}
module.exports=S;
