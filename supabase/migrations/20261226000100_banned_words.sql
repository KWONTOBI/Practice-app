-- 금칙어 목록 (14개 언어). ⚠️ 욕설·혐오 표현이 그대로 적혀 있어요 — 닉네임·제목·팀 이름에서 막으려고 모은 낱말이에요.
-- 실행 순서: 000 → 100 → 200 → 300 → 이 파일. 여러 번 실행해도 안전해요.
--   이미 있는 낱말은 그대로 두므로, 운영자가 바꾼 것(특히 'off'로 꺼 둔 것)은 다시 실행해도 살아 있어요.
--
-- 비교하는 방법 (자세히: 100 의 banned_terms 설명)
--   part  한 낱말 안 어디든 → 뒤에 글자가 붙는 말, 띄어 쓰지 않는 언어
--   word  그 낱말만 따로 썼을 때 → 다른 낱말 속에 우연히 들어 있을 수 있는 짧은 말
--   allow 막지 않는 말 → 금칙어가 우연히 들어 있는 멀쩡한 말
-- 고른 기준: 심한 욕, 혐오·차별 표현, 노골적인 성 표현, "죽어라" 같은 괴롭힘만. 가벼운 투덜거림은 신고·차단에 맡겨요.
-- 새 낱말은 이 파일보다 SQL Editor 에서 넣는 게 쉬워요:  select private.mod_add_banned_term('낱말', 'part');
--
-- 🎵 음악 앱이라서 일부러 뺀 말 (다시 넣지 말 것 — 멀쩡한 연습 제목이 막혀요)
--   영어    cum(라틴어 성가 Cum Sancto Spiritu) · fag(코드 F-A-G) · ass · dick · cock · sex(Sex Pistols, Sex Machine) · rape(Rape Me)
--           bollocks(Never Mind the Bollocks) · gypsy(집시 재즈) · fingering(운지법) · tranny(트랜지스터 앰프) · retard(늦추기) · kkk(ㅋㅋㅋ) · kike(스페인 별명)
--   한국어  보지·자지("해 보지", "자지 않고") · 일베(part 로는 "매일베이스") · 게이(노이즈 게이트) · 새끼(새끼손가락) · 애자 · 야동(part 로는 "분야동아리")
--   일본어  ポルノ(밴드 포르노 그라피티) · チョン(한국 성씨 정) · セックス(섹스 피스톨즈) · 援交("支援交流") · 中出し("途中出し") · シネ(영화) · 部落民(중국어 "部落民谣" = 부족 민요)
--   중국어  几把("几把吉他" = 기타 몇 대) · 做爱("叫做爱情") · 色情("特色情歌") · 口交("出口交易") · 杂种("复杂种类") · 尼哥("安东尼哥哥")
--   유럽말  con(con brio) · corno(호른) · bocchino(마우스피스) · pijpen(파이프) · sega(톱 연주) · polla(La Polla Records) · baiser(요정의 입맞춤)
--           huren(네덜란드어 "빌리다", 연습실 huren) · boquete(파나마 재즈 축제 도시) · vagabunda("떠돌이", 노래 제목) · negre(카탈루냐어 "검정") · kut(한국 전통 음악 "굿") · bamboula(고트샬크) · Zigeuner(집시의 노래) · Mongo(몽고 산타마리아) · Troia(트로이) · fica(포르투갈어 "남아") · crioulo(크리올)
--   그 밖   tmd(턱관절 장애 — 관악기·바이올린 연주자에게 흔함) · lund·lauda(룬드, Lauda Sion) · randi(이름) · suka(인도네시아어 "좋아") · asu(일본어 "내일") · anjing(개) · หี(หีบเพลง 아코디언) · แม่ง(แม่งาน) · команда 속 манда

insert into private.banned_terms (term, how)
select distinct on (q.t) q.t, q.how
from (
  select private.norm_words(x) as t, v.how
  from (values

  -- ───────── 한국어 ─────────
  ('part', $w$씨발 | 씨이발 | 씨빨 | 씨팔 | 씨펄 | 씨뻘 | 쒸발 | 쒸펄 | 씌발 | 쓰발 | 쓰벌 | 시발놈 | 시발년 | 시발새끼 | 시발것 | 시팔놈 | 시팔년 | 시부랄 | 씨부랄 | 씨부럴
    | 개새끼 | 개새키 | 개세끼 | 개색끼 | 개색기 | 개쉐이 | 개쉐키 | 개자식 | 개잡놈 | 개잡년 | 잡년 | 십새끼 | 십새기 | 씹새끼 | 씹쌔끼 | 씹세끼 | 씹년 | 씹놈 | 씹할 | 씹창 | 미친새끼 | 미친년 | 미친놈
    | 좆 | 좇같 | 좇까 | 존나 | 엿먹어 | 엿쳐먹 | 썅 | 쌍년 | 쌍놈 | 병신 | 븅신 | 지랄 | 또라이 | 호로새끼 | 호로자식 | 후레자식 | 후레아들 | 화냥년
    | 느금마 | 느금맘 | 니애미 | 니에미 | 니미럴 | 니기미 | 애미뒤진 | 애비뒤진 | ㅅㅂ | ㅆㅂ | ㅄ$w$),
  ('part', $w$뒈져라 | 뒤져라 | 뒤질래 | 뒈질래 | 나가죽어 | 나가뒤져 | 자살해라 | 자살하세요 | 자살추천
    | 창녀 | 걸레년 | 보지년 | 개보지 | 빽보지 | 보지털 | 자지털 | 육변기 | 섹파 | 섹스하 | 섹스할 | 섹스해 | 딸딸이 | 사까시 | 빠구리 | 조건만남 | 몸캠 | 강간범 | 강간하 | 강간해 | 강간당 | 로리콘
    | 깜둥이 | 짱깨 | 짱개 | 쪽바리 | 쪽발이 | 똥남아 | 전라디언 | 홍어새끼 | 개쌍도 | 일베충 | 한남충 | 맘충 | 틀딱 | 급식충 | 김치녀 | 된장녀 | 똥꼬충 | 호모새끼 | 게이새끼 | 애자새끼 | 장애새끼 | 찐따$w$),
  ('word', $w$시발 | 시팔 | 시벌 | 씨벌 | 씨바 | 씹 | 니미 | 엠창 | 엄창 | 조까 | 이새끼 | 저새끼 | 그새끼 | 새끼야 | 개 새끼 | 개 새끼야 | 씨 발놈 | 미친 새끼 | 미친 새끼야
    | 왕자지 | 야동 | 야설 | 강간 | 몰카 | 포르노 | 일베 | ㅂㅅ | ㅈㄹ | ㅈㄴ | ㄱㅅㄲ$w$),
  ('allow', $w$새끼손가락 | 새끼발가락 | 솜씨발 | 날씨발 | 글씨발 | 아저씨발 | 아가씨발 | 아저씨팔 | 솜씨빨 | 글씨빨 | 씨발라드 | 씨발표 | 씨발성 | 씨발음 | 씨발매
    | 쪽바리톤 | 또라이브 | 존나잇 | 존나이트 | 생존나 | 공존나 | 맘충전 | 맘충분 | 틀딱정 | 찐따뜻 | 에섹스 | 서섹스 | 미들섹스 | 병신춤$w$),

  -- ───────── 영어 ─────────
  ('part', $w$fuck | phuck | nigger | nigga | faggot | asshole | arsehole | dickhead | cocksuck | bullshit | dipshit | shithead | shithole | dumbass | whore | douchebag | sonofabitch | motherfck
    | raghead | towelhead | wetback | chinky | porch monkey | jigaboo | shemale | blowjob | handjob | gangbang | cumshot | creampie | deepthroat | dildo | masturbat | pornhub | xvideos | xnxx | onlyfans | pedophil | paedophil$w$),
  ('word', $w$cunt | cunts | rimjob | rimjobs | fck | fcking | fuk | fuking | mofo | shit | shits | shitty | shitting | shite | bitch | bitches | son of a bitch | slut | sluts | slutty | twat | twats | wank | wanker | wankers | tits | boobs | penis | vagina | pussy | pussies
    | jizz | porn | hentai | milf | suck my dick | rapist | rape you | fags | retarded | chink | chinks | gook | gooks | spic | spics | kikes | paki | pakis | beaner | beaners | darkie | darkies | japs
    | kill yourself | go kill yourself | kys | hang yourself | i will kill you | white power | gas the jews | heil hitler | sieg heil$w$),
  ('allow', $w$scunthorpe | snigger | niggard | bitches brew | pussy riot$w$),

  -- ───────── 일본어 ─────────
  ('part', $w$死ねよ | 死ねや | 死ねカス | 死ねクズ | 死ね死ね | 自殺しろ | 首吊れ | 殺すぞ | ぶっ殺 | ぶっころす | クソ野郎 | くそ野郎 | 糞野郎 | クソガキ | クソ女 | クソアマ | クソビッチ | キチガイ | 気違い
    | ファックユー | ファッキュー | ファッキン | マザーファッカー | サノバビッチ | おまんこ | オマンコ | ヤリマン | ヤリチン | キンタマ | フェラチオ | クンニ | オナニー | 手コキ | 顔射 | ハメ撮り
    | セフレ募集 | 援助交際 | パパ活 | 売春 | 買春 | 強姦 | 輪姦 | 児童ポルノ | ポルノ動画 | エロ動画 | エロ画像 | ロリコン | 巨乳 | 爆乳 | アバズレ
    | 支那人 | チャンコロ | チョン公 | バカチョン | クソチョン | 糞チョン | 穢多$w$),
  ('word', $w$死ね | しね | 氏ね | まんこ | マンコ | ちんこ | チンコ | ちんぽ | チンポ | ペニス | ファック | ビッチ | レイプ | セフレ | ニガー | ガイジ | 土人 | 売女 | きちがい | やりまん | やりちん | きんたま$w$),
  ('allow', $w$下手くそ | 下手クソ | へたくそ | ヘタクソ | ランチョン | 死ね死ね団 | パパ活動 | パパ活躍$w$),

  -- ───────── 중국어 (간체·번체) ─────────
  ('part', $w$傻逼 | 傻屄 | 傻b | 煞笔 | 煞筆 | 屄 | 肏 | 操你妈 | 操你媽 | 操你娘 | 操你大爷 | 操你大爺 | 操你祖宗 | 操你全家 | 草你妈 | 草你媽 | 艹你 | 我日你 | 干你娘 | 幹你娘 | 干你妈 | 幹你媽 | 妈逼 | 媽逼 | 他妈的 | 他媽的 | 屌你 | 仆街 | 撲街 | 冚家
    | 狗日的 | 狗娘养 | 狗娘養 | 狗杂种 | 狗雜種 | 王八蛋 | 王八羔子 | 婊子 | 臭婊 | 贱人 | 賤人 | 贱货 | 賤貨 | 骚货 | 騷貨 | 骚逼 | 騷逼 | 荡妇 | 蕩婦 | 鸡巴 | 雞巴 | 去死吧 | 死全家 | 全家死 | 自杀吧 | 自殺吧 | 脑残 | 腦殘 | 弱智 | 智障
    | 肛交 | 轮奸 | 輪姦 | 强奸 | 強姦 | 约炮 | 約炮 | 裸聊 | 卖淫 | 賣淫 | 嫖娼 | 妓女 | 招嫖 | 儿童色情 | 兒童色情 | 黑鬼 | 支那猪 | 支那豬 | 支那人 | 高丽棒子 | 高麗棒子 | 死基佬$w$),
  ('word', $w$cnm | nmsl$w$),
  ('allow', $w$智障碍 | 智障礙 | 鸡巴士 | 雞巴士$w$),

  -- ───────── 스페인어 ─────────
  ('part', $w$hijoputa | hijaputa | hijueputa | gilipollas | jilipollas | chupapollas | comepollas | soplapollas | conchetumadre | conchatumadre | mamaguevo | mamagüevo | mamahuevo$w$),
  ('word', $w$puta | putas | puto | putos | putita | mierda | mierdas | coño | cabrón | cabron | cabrones | cabrona | pendejo | pendejos | pendeja | pendejas | culero | culeros | chinga | chingada | chingado | chingar
    | a la verga | mi verga | chúpame la polla | chupame la polla | maricón | maricon | maricones | follar | follada | jódete | jodete | concha de tu madre | malparido | malparida | malparidos | mamada | mamadas | tetas | culiao | culiado
    | sudaca | sudacas | negrata | negratas | subnormal | mongólico | mongolico | retrasado mental | bollera | travelo | mátate | matate | te voy a matar$w$),

  -- ───────── 러시아어 ─────────
  ('part', $w$нахуй | похуй | нихуя | дохуя | хуйн | хуев | хуёв | хуесос | хуеплет | хуеплёт | хуило | хуйло | охуе | охуё | охуи | пизд | бляд | долбоеб | долбоёб | ебанут | ебанат | еблан | заеб | заёб | уебок | уёбок | уебан | уёбищ | уебищ | выеб | выёб | наеб | наёб
    | мудак | мудач | мудил | мудозвон | гандон | гондон | залуп | шлюх | пидор | пидарас | пидрил | педераст | ублюд | говнюк | дерьмо | мандавош | дроч | изнасил | черномаз | ниггер | порнух | зиг хайль | хайль гитлер | убей себя | выпились$w$),
  ('word', $w$ебаный | ёбаный | ебаная | ёбаная | ебаное | ебаные | ебаного | ебанный | пидар | хуй | хуя | хую | хуем | хуи | хуё | блять | бля | ебать | ебал | ебет | ебёт | ебу | еби | ебут | ебло | ебало | сука | суки | суку | сукой | суке | сучка | сучара | сукин сын | пидр | манда | жопа | жопу | жопе | жопы | говно | говна | говном | срать | насрать | обосрать
    | мразь | чмо | гомик | минет | целка | сдохни | сдохните | жид | жиды | жидов | хач | хачи | чурка | чурки | blyat | cyka | pizda | pidor | pidoras | nahui | nahuy$w$),

  -- ───────── 포르투갈어 ─────────
  ('part', $w$caralho | buceta | punheta | punheteir | arrombad | viadinho | viadagem$w$),
  ('word', $w$porra | foda | fode | foder | fodase | fodido | fodida | merda | merdas | fdp | vtnc | pqp | tomar no cu | pau no cu | cuzão | cuzao | cuzona | viado | viados | boceta | xoxota | xereca | paneleiro | paneleiros
    | retardado | retardada | mongoloide | vai se matar | vou te matar | vou te estuprar | estuprador$w$),

  -- ───────── 힌디어 (데바나가리·로마자) ─────────
  ('part', $w$मादरचोद | माँदरचोद | मादरचोत | बहनचोद | बहिनचोद | बेहनचोद | भेनचोद | भैनचोद | भोसड़ी | भोसडी | चूतिया | चुतिया | चूतिये | चुतिये | हरामखोर | हरामजाद | हरामज़ाद
    | madarchod | maderchod | behenchod | bhenchod | bhainchod | bhosdik | bhosadik | bhosdiwal | chutiya | chutiye$w$),
  ('word', $w$गांडू | गाँडू | गांडु | गांड | गाँड | लौड़ा | लौडा | लोड़ा | लोडा | लंड | लण्ड | रंडी | रण्डी | चूत | झांट | झाँट | भड़वा | भडवा | कुत्ते की औलाद | चमार | भंगी
    | bhen chod | behen chod | madar chod | gandu | gaand | jhant | maa ki chut | randi ki aulad | kutte ki aulad$w$),

  -- ───────── 독일어 ─────────
  ('part', $w$arschloch | arschlöcher | arschfick | fotze | hurensohn | hurensöhne | hurentochter | hurenkind | missgeburt | mißgeburt | wichser | nuttensohn | mutterficker | kinderficker | schwanzlutscher | schwuchtel
    | scheiß | scheiss | fettsau | drecksau | hackfresse | judensau | untermensch | vergewaltig | sieg heil | heil hitler$w$),
  ('word', $w$fick | ficken | ficker | fickt | gefickt | verfickt | verfickte | fick dich | schlampe | schlampen | hure | nutte | nutten | titten | kanake | kanaken | neger | negerin | spast | spasti | spacko | krüppel | verpiss dich | bring dich um | bringt euch um | ich bring dich um | häng dich auf$w$),

  -- ───────── 프랑스어 ─────────
  ('part', $w$enculé | enculer | enculeur | connard | pouffiasse | bougnoul | niakoué | niakoue | chinetoque | trouduc | tarlouze$w$),
  ('word', $w$putain | putains | pute | putes | encule | enculee | conard | conards | connasse | connasses | conasse | salope | salopes | salaud | salauds | nique | niquer | nique ta mère | nique ta mere | couilles | merde | merdes | va te faire foutre | allez vous faire foutre | suce ma bite | grosse bite
    | pédé | pédés | gouine | gouines | nègre | nègres | négro | négros | bicot | bicots | youpin | youpins | sale arabe | sale juif | sale noir | branler | branleur | branleurs | branlette | trou du cul | pétasse | petasse | pétasses | violeur | suicide toi | ta gueule$w$),
  ('allow', $w$petit nègre$w$),

  -- ───────── 네덜란드어 ─────────
  ('part', $w$klootzak | hoerenzoon | hoerenjong | hoerenkind | kutwijf | kuthoer | kutzooi | kankerlijer | kankerhoer | kankerzooi | kankerkind | kankerhond | kankerwijf | teringlijer | teringwijf | tyfuslijer | lulhannes | godverdomme | godverdomde | verkrachter | bosneger$w$),
  ('word', $w$hoer | hoeren | neuken | neuk | geneukt | flikker | flikkers | nikker | nikkers | neger | negers | slet | sletten | mongool | krijg kanker | pleur op | hang jezelf op | maak jezelf dood | pleeg zelfmoord$w$),

  -- ───────── 이탈리아어 ─────────
  ('part', $w$vaffanculo | fanculo | succhiacazzi | leccaculo | rottinculo | culattone$w$),
  ('word', $w$cazzo | cazzi | cazzata | stronzo | stronza | stronzi | stronze | stronzata | puttana | puttane | zoccola | mignotta | bagascia | coglione | coglioni | minchia | frocio | froci | ricchione | ricchioni | pompino | pompini | sborra | sborrare | fottiti | fottere | fottuto | fottuta | inculare | rotto in culo | merda
    | porco dio | dio porco | dio cane | porca madonna | dio merda | terrone | terroni | mongoloide | ammazzati | ucciditi | stupratore | ti stupro$w$),

  -- ───────── 인도네시아어 ─────────
  ('part', $w$kontol | ngentot | jancok | jancuk | dancok | cukimai | pukimak | pelacur | bokep | goblok$w$),
  ('word', $w$memek | entot | ngewe | bangsat | bajingan | keparat | tolol | perek | lonte | pecun | jablay | bencong | banci | itil | kimak | cuki mai | puki mak | colmek | open bo | anjing lo | anjing lu | anjing kau | babi lo | babi lu | bunuh diri lo | bunuh diri lu | mampus lo | mampus lu$w$),

  -- ───────── 태국어 ─────────
  ('part', $w$ควย | เย็ด | เหี้ย | ไอ้สัส | อีสัส | ไอ้สัตว์ | อีสัตว์ | แม่มึง | พ่อมึงตาย | กระหรี่ | อีดอก | อีตัว | อีควาย | ไอ้ควาย | ส้นตีน | หน้าตัวเมีย | เงี่ยน | ตอแหล | ระยำ | อีหี | รูหี | เลียหี | หีแม่ | หนังโป๊ | คลิปโป๊ | ไปตายซะ | ฆ่าตัวตายซะ | ไอ้เจ๊ก$w$),
  ('word', $w$แตด$w$),
  ('allow', $w$หีบ | เหี้ยม | เหี้ยน$w$),

  -- ───────── 여러 언어의 예외 (밴드·곡 이름) ─────────
  ('word', $w$porno$w$),
  ('allow', $w$porno graffitti | porno graffiti | porno for pyros$w$)

  ) as v(how, words), regexp_split_to_table(v.words, '\s*\|\s*') as x
) q
where char_length(q.t) between 1 and 30
order by q.t, q.how
on conflict (term) do nothing;
