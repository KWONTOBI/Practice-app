# 🚀 앱스토어·플레이스토어 등록 준비 체크리스트

> 쉬운 말 사전: **빌드**(폰에 설치할 앱 파일 만들기) · **심사**(애플/구글이 앱을 검사) · **번들 ID**(앱 고유 이름표, 못 바꿈)
> ✅ = 코드에 이미 해 둠 · ⬜ = 직접 해야 함 · ❓ = 결정 필요

## 1. 이미 해 둔 것 ✅
| 항목 | 내용 | 위치 |
|---|---|---|
| ✅ 번들 ID | `com.kwontobi.practiceandpeace` (iOS·안드로이드 같음, **절대 못 바꿈**) | app.json |
| ✅ 홈 화면 이름 | Practice&P's (14개 언어 모두 같은 이름) | app.json, native-strings/ |
| ✅ 마이크 권한 안내문 | 연습 녹음·튜너·Rig에 쓴다고 14개 언어로 (쓰는 곳을 빠뜨리면 심사 거절 사유) | native-strings/*.json |
| ✅ 수출 규정(암호화) 질문 | 자동으로 "특별한 암호화 안 씀" 답변 | app.json `usesNonExemptEncryption: false` |
| ✅ 애플 개인정보 매니페스트 | 기기 저장(AsyncStorage) 사용 이유 신고 | app.json `privacyManifests` |
| ✅ 안 쓰는 권한 빼기 | 백그라운드 재생은 Rig만 (메트로놈·노래는 앱을 안 보면 멈춤), 안드로이드 저장소·다른 앱 위에 그리기 권한 제거 | app.json |
| ✅ 계정 삭제 | 앱 안에서 바로 탈퇴 가능 (애플 필수 규칙) | 👤 내 계정 |
| ✅ 빌드 설정 | EAS 빌드 설정, 빌드 번호 자동 증가 | eas.json |
| ✅ 개인정보처리방침·이용약관·지원 페이지 | 한국어+영어 초안 | docs/ (GitHub Pages) |
| ✅ 처음 안내·만든 이유·약관 링크 | 설정 ⚙️ 안 | 앱 |
| ✅ 스토어 소개 문구 | 이름·부제·설명·키워드·심사 메모 (1.0 기능 기준) | store/listing.md |
| ✅ 스토어 자동 입력 파일 | 문구와 사진을 명령 한 줄로 올림. `node store/make-config.cjs`가 글자 수·사진 크기를 검사하고 만듦 | store.config.json |
| ✅ 앱 아이콘 | 시안 A(공책+음표+빨간 도장). 아이폰·안드로이드(동그라미·단색 테마 아이콘)·웹 | assets/, 원본 store/icon-drafts/ |
| ✅ 1.0 범위 결정 | **연습 도구 + 혼자 기록**으로 먼저 출시. 공유(로그인·공개 범위·피드·좋아요·싫어요)는 1.1 | src/features.ts |
| ✅ 오픈소스 라이선스 화면 | 앱에 쓴 공개 코드의 저작권 표시 (꼭 필요). 패키지를 바꾸면 `store/make-licenses.cjs`로 다시 만들기 | ⚙️ 설정 → 약관 및 정책 |
| ✅ 기록 백업·되살리기 | 목표·도장·연습 기록을 파일 하나로 (녹음 파일은 빠짐) | ⚙️ 설정 → 💾 기록 백업 |
| ✅ 녹음 내보내기·다시 넣기 | 하나씩(아이폰은 공유 창) 또는 모두(고른 폴더에). 새 폰에서는 백업을 되살린 뒤 그 폴더를 골라 다시 넣음. 1.0.0 (2) 빌드에는 없고 **그다음 빌드부터** 들어감 | 녹음 듣는 칸, ⚙️ 설정 |
| ✅ Rig 이펙터·내 톤 | 기본 이펙터 6가지, 소리를 이름 붙여 저장, 목표에 연결. 1.0.0 (3) 빌드에는 없고 **그다음 빌드부터** 들어감 | 목표 탭 → 🎸 Rig |
| ✅ 1.0 새 기능 | ⏱ 연습 타이머, 📅 연습 기록(🔥 연속 기록·달력), 🆚 처음 vs 지금 녹음 비교, ⏰ 연습 알림 | 목표 탭, ⚙️ 설정 |

### 공유 기능 스위치 (`EXPO_PUBLIC_SHARING`)
| 어디서 | 값 | 결과 |
|---|---|---|
| 내 맥의 `.env` (`.env.example` 복사) | `on` | 로그인·공개 범위 보임 → 폰에서 Gmail 로그인 시험 가능 |
| 스토어 빌드(EAS) | 넣지 않음 | 로그인·공개 범위 숨김 → 1.0 |

## 2. 출시를 막는 것 (꼭 해야 함) ⬜
| 순서 | 할 일 | 왜 | 비고 |
|---|---|---|---|
| 1 | ✅ **docs/ 빈칸 채우기** | 운영자·문의 메일·서버 지역·시행일 | YOUNGDAE KWON / everypracticeandpeace@gmail.com / 아시아 / 2026-12-20 |
| 2 | ✅ **GitHub Pages 켜기** | 개인정보처리방침 주소가 실제로 열려야 함 | 2026-12-25 열리는 것 확인. ⚠️ `docs/`를 고쳐 올리면 **바로 공개**돼요 |
| 3 | ✅ **스크린샷** | 스토어 페이지 사진 | `store/screenshots/{ko,en}/` 언어마다 7장씩, 아이폰 6.9인치(1320×2868)·6.3인치(1206×2622)·아이패드 13인치(2064×2752) (2026-12-25 새로 찍음, 🎸 Rig 추가). 맥 앱스토어는 아이패드 사진을 같이 씀. 화면이 바뀌면 `store/screenshots/make-shots.cjs`로 다시 찍기 |
| 4 | ⬜ **폰에서 새 기능 확인** | 알림·타이머·비교는 웹에서 다 못 봄 | 아래 "새 TestFlight 빌드"와 "폰 확인 목록" |
| 5 | ✅ **심사 제출** (2026-12-25) → ✅ **통과** (2026-12-27 메일 확인) | ✅ App Store Connect에서 **이 버전 출시** 누르기 (**5-1 ⑥**, 2026-12-27 스토어에 나옴) | 누른 뒤 스토어에 보이기까지 최대 24시간 |

### 새 빌드 올리기 (GitHub의 맥에서 무료로, 2026-12-25부터)
Expo 무료 요금제는 아이폰 빌드가 **한 달 15번**이라 2026년 12월 것을 다 썼어요(1월 1일에 다시 채워짐). 그래서 GitHub가 빌려주는 맥에서 만들어요. 공개 저장소라 무료이고 횟수 제한도 없어요. 설정 파일은 `.github/workflows/ios-app.yml`.

**처음 한 번만: 열쇠(토큰) 넣기** ✅ (2026-12-25 끝) — 토큰은 "내 Expo 계정에서 빌드해도 돼"라는 긴 비밀번호예요. **채팅·코드·스크린샷에 남기지 않기**
1. https://expo.dev/accounts/kwontobis-team/settings/access-tokens 열기 → **Robot users**에서 로봇 사용자 만들기 (이름 예: github-build, 역할 **Developer**) → 그 로봇의 토큰 만들기 → 복사 (한 번만 보여 줘요)
2. https://github.com/KWONTOBI/Practice-app/settings/secrets/actions/new 열기 → Name에 `EXPO_TOKEN`, Secret에 붙여넣기 → **Add secret**
- 토큰이 새어 나간 것 같으면 1번 화면에서 지우고 새로 만들면 돼요

**빌드할 때마다**: Claude에게 "새 빌드 올려줘"라고 하기 (GitHub의 '아이폰 앱' 작업을 시작해 줘요). 진행 상황은 https://github.com/KWONTOBI/Practice-app/actions
- 처음 돌린 결과(2026-12-25): 앱 만들기부터 TestFlight에 올리기까지 약 11분. GitHub 맥이 붐비면 15분쯤 기다리다 취소될 수 있어요 → 다시 돌리면 돼요
- 나중에 이 브랜치를 main에 합치면 그 화면에 **Run workflow** 버튼이 생겨서 직접 누를 수도 있어요
- Expo 횟수가 남아 있을 땐 예전 방법(맥 터미널)도 그대로 돼요
   ```bash
   cd ~/Practice-app && git pull && npx eas-cli@latest build --platform ios --profile production --auto-submit
   ```

### 새 TestFlight 빌드 확인
1. ✅ **1.0.0 (11)** 올림 (2026-12-25, 새 크로매틱 튜너가 든 첫 빌드). 빌드 번호는 자동으로 올라가요
   - ✅ **1.0.0 (12)** 올림 (2026-12-26, 커밋 `72e1d76`, 백킹트랙을 녹음에 같이 넣기 + 같이 시작). **시험용이에요. 심사 중인 것은 11 그대로** → App Store Connect에서 빌드를 바꾸지 말 것
   - ✅ **1.0.0 (13)** 올림 (2026-12-26, 커밋 `1043748`, 노래와 녹음할 때 메트로놈 없이 바로 시작 + 재생 속도 미리 고르기). 이것도 **시험용**
   - 스토어용 빌드에는 응원·로그인이 꺼져 있어서 프로필 이모지·사진과 공개 범위는 여기서 안 보여요 (맥 웹에서 확인)
2. ✅ (2026-12-29 아이폰·맥 확인) **1.0.1 (15) 확인 목록** — TestFlight에서 업데이트한 뒤 한 번에 (10분쯤). 위에서부터가 중요한 순서. (14)는 맥 문제를 고치기 전 것이라 확인하지 않아도 돼요
   - 맥에서 볼 것은 따로 있어요 → 5-3 ②
   | 확인 | 이렇게 | 괜찮으면 |
   |---|---|---|
   | ⬜ 켜지는지 | 앱 열기 → 네 탭 한 번씩 | 하얀 화면·꺼짐 없음 (Xcode 27로 만든 첫 빌드) |
   | ⬜ 기록 그대로 | 📒 목표, 📖 도장 앨범, 예전 녹음 듣기 | 전부 남아 있음 |
   | ⬜ 노래와 같이 녹음 | **유선 이어폰 끼고** 🎧에 노래 올리기 → 📒에서 녹음 → 듣기 | 노래와 연주가 박자에 맞게 같이 들림 |
   | ⬜ 에어팟으로도 | 에어팟이 있으면: Rig 끄고 노래와 20초 녹음 → 듣기 | 노래도 들어 있음 (무선은 소리가 조금 늦게 와서 박자가 살짝 어긋날 수 있음) |
   | ⬜ **화면이 안 꺼짐** | 아이폰 설정 → 디스플레이 및 밝기 → 자동 잠금 **30초** → Rig 끄고 노래와 1분 녹음, 화면 안 만지기 | 끝까지 화면이 켜져 있음. 녹음을 멈춘 뒤에는 30초 뒤 저절로 꺼짐 |
   | ⬜ **중간에 잠그기** | **유선 이어폰 끼고, Rig 끄고** 노래와 녹음하는 중에 옆 버튼으로 잠갔다 10초 뒤 풀고 → 멈추기 (이어폰이 없으면 마이크가 노래를 이미 들어서 노래가 남는 게 맞음) | "녹음이 중간에 끊겼어요" 안내, 듣기에는 연주만 |
   | ⬜ **느린 노래** | 🎧에서 70%로 틀고 → 다른 앱 갔다 오기. 📒 녹음 듣기도 0.5배로 틀고 똑같이 | 계속 느린 속도 |
   | ⬜ 노래 불러오기 | 🎧 → 보관함 → 파일 넣기 → 노래 하나 | 들어오고 재생됨 (넣을 때 노래 파일인지 검사하는 것이 새로 생김) |
   | ⬜ 오디오 인터페이스 | 인터페이스가 있으면: 음량을 낮추고 소리 켜기, 입력 채널 '자동' | 악기 소리만 들림. 3번부터 꽂았으면 "3번 입력에서 소리가 나요"처럼 알려 줌 → 그 번호를 직접 고르기 |
   | ⬜ Rig 소리 | 소리 켜기 → 외부 이펙트(TONEX·TH-U) → 유튜브 보면서·화면 잠그고 치기 | 안 끊김 |
   | ⬜ 버전 | ⚙️ 설정 맨 아래 | 1.0.1 (15) |
3. ⬜ **1.0.2 (16) 확인 목록** — 새 알·크레용 동물·동물 공연 (5분쯤). 소리·녹음 쪽은 15와 같아서 한 번씩만 보면 돼요. **시험용이라 App Store Connect에서 고르지 않기** (심사 중인 것은 1.0.1 (15) 그대로)
   | 확인 | 이렇게 | 괜찮으면 |
   |---|---|---|
   | ⬜ 기록 그대로 | 📒 목표, 📖 도장 앨범, 예전 녹음 듣기 | 전부 남아 있음 |
   | ⬜ 비둘기 새 그림 | 📒 목표 화면 맨 위, 톡 눌러 보기 | 통통한 크레용 그림, 폴짝 뛰고 말함 |
   | ⬜ 내 친구들 | 📖 도장 앨범 → 🥚 내 친구들 | 비둘기와 동물 10칸. 못 만난 동물은 그림자와 "?" |
   | ⬜ 도장 찍기 | 목표 하나 완료 | 도장이 찍히고, 앨범에도 붙음 |
   | ⬜ 비밀 도장 도감 | 📖 도장 앨범 → 🤫 비밀 도장 도감 (숨은 도장을 하나라도 찾았을 때만 보임) | 묶음 5개. 예전에 받은 괴수도 새 그림으로 보임 |
   | ⬜ 소리 | 녹음 한 번, Rig 소리 켜기 한 번 | 15와 똑같음 |
   | ⬜ 버전 | ⚙️ 설정 맨 아래 | 1.0.2 (16) |
   - 알이 오는 것(연습한 날 30일)·태어나는 것(그 뒤 10일)·동물 공연(동물 도장 10개)은 폰에서 바로 볼 수 없어요. 브라우저에서 날짜를 꾸며 확인했어요 (2026-12-29)
4. 그 밖의 확인 (예전 빌드부터 이어진 목록)
   - ⬜ 맥 서버 없이 앱이 혼자 켜지는지 (개발용 앱과 달리 서버 고르는 화면이 없어야 함)
   - ⬜ 마이크를 처음 물을 때 Rig가 들어간 새 문구인지 (이미 허락한 폰은 안 물어봄)
   - ✅ 🎸 Rig → 외부 이펙트 목록에 TONEX·TH-U가 나오고 불러와지는지 (2026-12-25 TestFlight에서 확인)
   - ✅ 🎸 Rig 창을 닫아도 소리가 계속 나는지 (2026-12-25 사용자 확인)
   - ⬜ 🎸 Rig **소리 켜기** → 다른 탭 → 메트로놈·노래 틀고 끄기 → 녹음하고 멈추기: 기타 소리가 한 번도 안 끊기는지 (NAM·IR·외부 이펙트 각각)
   - ✅ 🎸 소리를 켠 채 유튜브를 보면서 기타 치기, 화면을 잠그고 기타 치기 (2026-12-25 사용자 확인. 위쪽 주황색 점은 마이크를 쓴다는 정상 표시)
   - ⬜ 🎼 **크로매틱 튜너** (2026-12-25 새로 바뀜, 새 빌드 필요): 튜너 탭을 열면 '크로매틱'이 켜져 있는지, 기타 줄마다 음 이름이 맞는지, 노래(보컬)도 잡히는지, 음 버튼을 누르면 기준음이 나고 3초 뒤 다시 듣는지, '줄 맞추기'로 바꿨다 껐다 켜도 그대로인지
   - ⬜ 튜너를 켜도 기타 소리(효과)가 그대로 나면서 음이 잡히는지, 튜너가 듣는 중에 Rig를 끄고 켜도 되는지, 앱을 껐다 켜도 저절로 나는지
   - ✅ TONEX 소리가 나는지 (2026-12-25 사용자 확인)
   - ✅ 🎧 **백킹트랙 녹음 + 같이 시작** (2026-12-26, 빌드 12로 확인: "나머지는 다 잘되")
   - ✅ 🎧 **노래와 녹음할 때 메트로놈 없이 바로 시작 + 🎧 칸에서 재생 속도 고르기** (2026-12-26, 빌드 13으로 사용자 확인)
   - ⬜ 외부 이펙트 목록에 ToneBridge가 안 나오는지 (쓸모없어서 뺌)
   - ⬜ 🎛 기본 이펙터 6가지를 하나씩 켜 보기 (딜레이 2종·리버브 3종 포함). 다 켜도 지지직거리지 않는지
   - ⬜ 🎚 내 톤을 2개 저장하고 번갈아 누르기 → 소리가 바로 바뀌는지 (TONEX·TH-U를 쓰는 톤은 그 앱 안의 노브까지)
   - ⬜ 목표 카드 🎚로 톤 연결 → Rig 소리를 끄고 **연습 시작** → 그 톤으로 소리가 켜지고, 녹음에도 그 소리가 들어가는지
   - ✅ 🎧 이어폰을 끼고 플레이어에서 노래를 튼 채 목표에서 녹음 → 듣기에 노래도 들어 있는지 (2026-12-26, 빌드 12로 확인)
   - ✅ 전에 만든 목표·도장·녹음이 그대로인지 (2026-12-25 사용자 확인)
   - ⬜ ⚙️ 설정 맨 아래에 버전(빌드 번호)이 나오는지 → TestFlight 번호와 같아야 새 빌드
- 스토어용 빌드에서는 개발용 "로컬 네트워크" 문구가 자동으로 빠짐 (expo-dev-launcher의 빌드 단계, 2026-12-25 확인)

### 1.1(공유 기능)에서 할 일
> 응원(공유) 설계가 확정됐어요(`supabase/SHARING.md`). 자세한 순서·명령은 아래 **8. 1.1(공유)에서 할 일**을 따라 주세요.
- ⬜ 4단계 녹음 업로드·피드, 5단계 좋아요·싫어요(서버 규칙 검사)
- ⬜ **신고·차단 기능** (애플 1.2·구글 UGC 정책 필수, 24시간 안 처리)
- ⬜ Supabase 키를 EAS에 등록 + `EXPO_PUBLIC_SHARING=on` 등록 (아래 5-4의 3단계)
- ⬜ 심사용 테스트 계정 (심사 전용 Gmail. 주소·비밀번호는 App Store Connect 심사 메모에만)
- ⬜ App Privacy 답을 아래 "1.1" 표로 바꾸기, 나이 등급 다시 답하기

### 폰 확인 목록 (Expo Go)
- ⬜ ⏱ 연습 시작 → 앱 나갔다 와도 시간이 계속 흐르는지 → 멈추면 카드에 시간 표시
- ⬜ 🔥 도장 찍으면 "1일 연속", 📅 달력에 도장
- ⬜ 같은 곡으로 목표를 2개 만들고 둘 다 녹음 → 나중 카드에 🆚 처음과 비교
- ⬜ ⚙️ 연습 알림 켜기 → 권한 허용 → 알림 시각을 1~2분 뒤로 못 바꾸니, 시험할 땐 오늘 연습하지 않은 상태로 다음 정각 시각 선택
- ⬜ 녹음해 둔 뒤 앱을 새 버전으로 업데이트 → 옛 녹음이 그대로 들리는지
- ⬜ ⚙️ 💾 기록 백업 저장 → 다른 폰에서 되살리기 → 목표·도장·연속 기록이 보이는지
- ⬜ 녹음 듣기 → 📦 녹음 내보내기 → "파일에 저장" → 파일 앱에서 재생되는지 (안드로이드는 폴더 고르기)
- ⬜ ⚙️ 📦 녹음 모두 내보내기 → 폴더 고르기 → `Practice and peace 날짜` 폴더에 개수만큼 있는지, 한글 이름이 맞는지 (`recordings.json`은 다시 넣을 때 쓰는 목록이라 정상)
- ⬜ 녹음 다시 넣기: 다른 폰(또는 앱을 새로 깐 폰)에서 백업 되살리기 → ⚙️ 내보낸 녹음 다시 넣기 → 폴더 고르기 → 목표에서 소리가 나고, 앱을 껐다 켜도 남는지
- ⬜ ⚙️ 약관 및 정책 → 오픈소스 라이선스 열고 닫기
- ⬜ 아이콘은 Expo Go에선 안 보임 (스토어/TestFlight 빌드에서 보임)

## 3. GitHub Pages 켜는 법 (개인정보처리방침 주소 만들기)
1. 브라우저에서 https://github.com/KWONTOBI/Practice-app → **Settings** → 왼쪽 **Pages**
2. Source: **Deploy from a branch**
3. Branch: `main` (지금 작업 브랜치를 main에 합친 뒤) 또는 `claude/magical-bardeen-0cxqer`, 폴더: **/docs** → **Save**
4. 1~2분 뒤 열리는 주소:
   - 지원: https://kwontobi.github.io/Practice-app/
   - 개인정보처리방침: https://kwontobi.github.io/Practice-app/privacy.html
   - 이용약관: https://kwontobi.github.io/Practice-app/terms.html

## 4. 계정·비용
| 할 일 | 비용 | 비고 |
|---|---|---|
| ⬜ Apple Developer Program 가입 | 연 $99 | 개인으로 가입하면 스토어에 **본명**이 판매자로 표시됨. 사업자면 D-U-N-S 번호 필요 |
| ⬜ Google Play Console 가입 | 1회 $25 | 새 개인 계정은 정식 출시 전에 **테스터 12명이 14일 동안** 비공개 테스트해야 함 (정책이 바뀔 수 있으니 가입 때 확인) |
| ⬜ Supabase 요금제 확인 | 무료 / Pro 월 $25 | 무료는 1주일 동안 아무도 안 쓰면 프로젝트가 잠듦 → 출시 후엔 Pro 고려 |
| ⬜ 메일 발송 한도 | Gmail 무료 | Gmail 일반 계정은 하루 약 500통까지. 사용자가 늘면 Resend 같은 메일 서비스로 교체 |

## 5. 빌드·제출 순서

### 5-1. 1.0 심사 제출 (이 순서대로) ✅ 2026-12-25 제출 → 2026-12-27 통과. 남은 것은 ⑥의 "스토어에 내보내기"
> ⏳ 심사하는 동안은 소개 글·사진을 다시 올리지 않기. 큰 문제를 찾으면 App Store Connect → 앱 심사에서 제출을 취소하고, 새 빌드를 올려 다시 내면 돼요
> 쉬운 말: **App Store Connect**(애플의 앱 관리 웹사이트, https://appstoreconnect.apple.com) · ④의 메뉴 이름은 2026-12-25 애플 한국어 도움말에서 옮겼고, "콘텐츠 권한"과 ⑤의 이름은 도움말에서 못 찾아 화면과 조금 다를 수 있어요. 막히면 화면을 캡처해서 물어보기 (전화번호·주소는 가리고)

**① 새 빌드 올리기** ✅ 1.0.0 (11): 위 "새 빌드 올리기" (GitHub의 맥, 무료)

**② TestFlight로 확인**: 위 2번의 "새 TestFlight 빌드" 목록. 특히 **새 크로매틱 튜너**
- ⚠️ 심사에는 **꼭 이 새 빌드**를 고르기. 예전 빌드는 튜너 화면이 달라서 스토어 사진·글과 안 맞아요
- ✅ 다른 앱을 볼 때·화면을 잠갔을 때 기타 소리가 남 (2026-12-25 사용자 확인). 새 빌드에서 혹시 끊기면 **제출하지 말고 먼저 고치기**. 심사원에게 "Rig는 다른 앱을 볼 때도 소리가 난다"고 적어 내는데, 안 되면 거절될 수 있어요 (심사 지침 2.5.4)

**③ 소개 글·사진 올리기** ✅ (2026-12-25 한국어·영어 모두 채움. 이름·부제·설명·키워드·카테고리·저작권·사진 42장)
- 글을 고쳤으면 Claude에게 "소개 글 다시 올려줘"라고 하기 (GitHub의 '아이폰 앱' 작업 → 할 일 `store-text`, 1분쯤). 맥 터미널은 안 써도 돼요
- ⚠️ 아무 때나 하면 안 돼요: 앞 버전이 **배포 준비됨**이 된 뒤, 새 버전을 심사에 내기 전에만 (5-2의 ④)
- **심사에 내지 않아요**. 칸만 채워요. 웹사이트를 열어 둔 채였다면 **새로고침**해야 보여요
- 소개 글에 이모지(그림글자)를 넣으면 설명·키워드·지원 URL이 통째로 비어요 (겪은 일. 이제 미리 검사함)
- 이름 때문에 실패하면(누가 이미 쓰는 이름) 멈추고 물어보기
- 웹사이트에서 글을 직접 고쳤다면 이 명령이 다시 덮어써요 → 글은 `store/listing.md`에서 고치기

**④ 웹사이트에서 직접 채우기**: App Store Connect → **앱** → 우리 앱
| 어디 | 할 일 |
|---|---|
| 왼쪽 **앱 정보** → 연령 등급 → **연령 등급 설정** | 아래 "나이 등급 답" 표대로 → 4+ |
| 왼쪽 **앱 정보** → 콘텐츠 권한 | 남의 콘텐츠가 들어 있나요? → **아니요** (그림·소리는 직접 만들었고, 노래·NAM·IR은 사용자가 자기 파일을 넣음) |
| 왼쪽 **앱 정보** → App Store 규정 및 허가 → **디지털 서비스법** | 유럽에서 "거래자"인지 **내가 직접** 답하는 법적 신고. 돈을 벌지 않는 취미 앱이면 보통 "거래자 아님". 거래자로 답하면 주소·전화번호·이메일이 유럽 스토어에 공개돼요. 안 보이면 왼쪽 **앱 규정 준수(App Compliance)** 또는 맨 위 **비즈니스** → 계약 → 규정 준수 |
| 왼쪽 **앱이 수집하는 개인정보** → 시작하기 | **아니요, 이 앱에서 데이터를 수집하지 않습니다** → 저장 → **게시** (6번 참고) |
| 같은 화면 → 개인정보 처리방침 | 주소가 들어 있는지 확인 (③이 채움) |
| 왼쪽 **가격 및 사용 가능 여부** → 가격 추가 | 기준 국가 대한민국, **0원(무료)** |
| 같은 화면 → **사용 가능 여부 설정** | 특정 국가 또는 지역 → 전부 고른 뒤 **중국 본토만 빼기** 추천 (중국은 ICP라는 별도 등록 번호를 요구할 수 있음. 나중에 켤 수 있어요) |
| 같은 화면 → Apple Silicon Mac에서 iPhone 및 iPad 앱 사용 | **사용 가능한 앱으로 변경** 체크 → 저장. 맥에서 TestFlight로 먼저 실행해 보고, 이상하면 체크를 빼고 내기 |

**⑤ 버전 화면 마무리**: 왼쪽 **iOS 앱 → 1.0.0**
1. 사진과 글이 한국어·영어로 들어갔는지 눈으로 보기 (오른쪽 위에서 언어 바꾸기)
2. **빌드** 칸 → ②에서 확인한 빌드 번호 고르기
3. **앱 심사 정보**: "로그인 필요" 체크 **빼기**, 내 이름·전화번호·이메일 적기 (심사원만 봐요. 깃·채팅에는 적지 않기)
4. **참고**(또는 메모) 칸에 `store/listing.md`의 "📝 심사원에게 남길 메모" 첫 번째 상자를 그대로 붙여넣기
5. 출시 방식이 **수동으로 버전 출시**인지 확인 → **저장**

**⑥ 내기**: 오른쪽 위 **심사에 추가** → **심사를 위해 제출**
- 빠진 칸이 있으면 빨간 글씨로 알려 줘요 → 채우고 다시 누르기
- 결과는 메일로 와요. ✅ 1.0.0은 통과 (2026-12-27)
- ✅ **스토어에 내보내기** (2026-12-27 스토어에 나옴): App Store Connect → 앱 → 우리 앱 → 왼쪽에서 1.0.0 ("개발자 출시 대기 중") → 오른쪽 위 **이 버전 출시** → **확인**. 최대 24시간 안에 보여요. 30일 넘게 안 누르면 애플이 메일로 알려 줘요 ([애플 도움말](https://developer.apple.com/kr/help/app-store-connect/manage-your-apps-availability/select-an-app-store-version-release-option))
- 통과한 뒤의 새 빌드는 **버전 숫자를 올려야** 해요 (1.0.0 → 1.0.1). TestFlight의 1.0.0 (12)·(13)은 스토어 업데이트로 못 써요
- 거절돼도 괜찮아요. 흔한 일이에요. 이유가 적힌 글을 그대로 가져와서 같이 고치기 (버전 1.0.0은 그대로, 빌드만 새로)

#### 나이 등급 답 (1.0)
| 질문 묶음 | 답 |
|---|---|
| 앱 내 제어: 자녀 보호 기능, 나이 확인 | 모두 아니요 |
| 기능: 제한 없는 웹 접근, 사용자 생성 콘텐츠, 소셜 미디어, 메시지·채팅, 위치 공유, 광고 | 모두 아니요 |
| 성인용 주제: 욕설·저속한 유머, 공포, 술·담배·약물, 데이트·관계 | 모두 없음 |
| 의료·건강: 의료·치료 정보, 건강·웰빙 | 없음 / 아니요 |
| 성적 내용·노출 | 모두 없음 |
| 폭력: 만화·판타지, 사실적, 잔인함, 총기·무기 | 모두 없음 (괴수·벌꿀오소리 도장은 귀여운 그림이고 싸우는 장면이 없음) |
| 확률: 도박, 모의 도박, 대회, 루트 박스 | 모두 없음 / 아니요 (비밀 도장은 확률로 나오지만 **돈 내고 사는 것이 아니라서** 루트 박스가 아님) |
| 연령 카테고리 및 재정의 | 해당 없음 |

> 1.1(공유)에서는 "사용자 생성 콘텐츠"가 예로 바뀌니 다시 답해야 해요 (7번).

### 5-2. 1.0.1 업데이트 내기 (노래와 같이 녹음하기) — 이 순서대로
> 순서가 중요해요. 애플은 **앞 버전(1.0.0)이 스토어에 나온 뒤에 올린 빌드**만 새 버전에 고를 수 있게 해요 ([애플 도움말](https://developer.apple.com/kr/help/app-store-connect/manage-builds/choose-a-build-to-submit)). 1.0.0은 2026-12-27 12:09(UTC)에 나왔고 14번은 그 뒤 13:10에 올라갔어요

| 순서 | 누가 | 할 일 |
|---|---|---|
| ① ✅ | 나 | App Store Connect → 앱 → 우리 앱 → 1.0.0 → **이 버전 출시** → **확인** (5-1 ⑥) (2026-12-27) |
| ② | 나 | ✅ 1.0.0 옆이 **배포 준비됨**(초록)으로 바뀔 때까지 기다리기 (2026-12-27). ✅ TestFlight의 1.0.1 (15)를 폰에서 확인 (2026-12-29) (위 "새 TestFlight 빌드 확인") |
| ③ ✅ | Claude | 심사에 낼 빌드: **1.0.1 (15)** (2026-12-28 올림. 맥 문제를 고친 것. 14는 쓰지 않기). 확인에서 고칠 것이 또 나오면 "심사용 빌드 올려줘" (11분쯤 + 애플이 처리하는 데 5~30분) |
| ④ ✅ | 나 → Claude | iOS 앱 옆 **(+)** → **새 버전** → `1.0.1` → **생성**. 그다음 Claude에게 "소개 글 올려줘" → "이 버전에서 업데이트된 사항"·설명이 채워짐 (2026-12-29 채움) |
| ⑤ ✅ | 나 | 1.0.1 화면 → **빌드** 칸에서 **번호가 가장 큰 빌드** 고르기. 칸이 비어 있으면 애플이 아직 처리하는 중이니 조금 뒤 새로고침 |
| ⑥ ✅ | 나 | **앱 심사 정보**: "로그인 필요" 체크 **빼기**, 이름·전화번호·이메일 확인, **참고**(메모) 칸은 지우고 `store/listing.md`의 "📝 심사원에게 남길 메모" 첫 번째 상자로 **통째로 바꾸기** (새 기능 설명이 들어 있어요) |
| ⑦ ✅ | 나 | **수동으로 버전 출시** 고르기 → **저장** |
| ⑧ | 나 | **앱 정보 → 연령 등급**에 새 질문이 떠 있는지 한 번 보기 (있으면 위 "나이 등급 답"대로. 애플 기한 **2027-01-12**) |
| ⑨ ✅ | 나 | **심사에 추가** → **심사를 위해 제출**. 결과가 나올 때까지 소개 글을 다시 올리지 않기 (2026-12-29 제출함) |
| ⑩ ⬜ | 나 | 통과 메일이 오면 1.0.1 화면 → **이 버전 출시** → **확인**. 스토어에 나온 뒤 5-3 ③·④ (맥 최소 버전, 호환성 확인) |

- 가격·나라·개인정보 답·맥 사용 체크는 1.0.0 것이 그대로 이어져서 다시 안 해도 돼요
- 쓰던 사람이 업데이트해도 목표·도장·녹음·설정은 그대로예요 (2026-12-27 진짜 1.0.0 코드로 만든 기록을 1.0.1로 열어 확인)
- 안드로이드·윈도우 1.0.1: ✅ [공개됨](https://github.com/KWONTOBI/Practice-app/releases/tag/v1.0.1) (2026-12-29) (아래 "안드로이드·윈도우 새 버전")

**날짜가 정해진 일**
- **2027-01-12까지**: 연령 등급의 새 질문에 답하기 (⑧)
- **2027년 4월부터**: 아이폰 앱을 Xcode 27로 만들어야 올릴 수 있음 → ✅ 1.0.1부터 GitHub의 `xcode-27` 맥으로 만듦
- **2027년 4월부터**: 접는 아이폰(iPhone Duo) 스크린샷이 필요함 → ⬜ 그 전에 찍기 (`store/screenshots/make-shots.cjs`)

### 5-3. 맥 앱스토어 (M1 이상 맥)
✅ **이미 나와 있어요** (2026-12-27 확인): 5-1 ④의 맥 체크 덕분에 1.0.0이 나올 때 같이 등록됐어요. 스토어에는 "iPad용으로 디자인됨"이라고 나와요. 따로 만들 빌드·심사·맥 사진은 없고, 1.0.1이 나오면 맥도 같이 업데이트돼요. 인텔 맥에서는 안 돼요

⚠️ 2026-12-27 스토어의 1.0.0을 맥에서 처음 써 보고 세 가지를 찾았어요: 노래 불러오기가 안 됨, 소리 켜기를 누르면 아주 큰 잡음, 외부 이펙트 목록이 비어 있음. → **1.0.1 (15)** 에서 고침 (까닭은 `HANDOFF.md`). 그전까지 1.0.0에서는 입력 채널을 '자동' 대신 **1번**(악기를 꽂은 번호)으로 고르고 음량을 낮춘 뒤 소리를 켜기

남은 일은 이 순서로:

| 순서 | 할 일 |
|---|---|
| ✅ ① | 맥 앱스토어에서 **TestFlight** 앱 받기 → 아이폰 TestFlight와 같은 애플 계정으로 로그인 → 1.0.1 (15) 설치. 안 보이면 App Store Connect → 앱 → TestFlight → 왼쪽 그룹 → 설정 → "Apple Silicon Mac에서 iPhone 및 iPad 앱 테스트" → **활성화** ([애플 도움말](https://developer.apple.com/kr/help/app-store-connect/test-a-beta-version/test-iphone-and-ipad-apps-on-macs-with-apple-silicon)) |
| ✅ ② | 맥에서 확인 (아래 표) (2026-12-29) |
| ⬜ ③ | App Store Connect → 앱 → **가격 및 사용 가능 여부** → "Apple Silicon Mac에서 iPhone 및 iPad 앱 사용" → 최소 macOS 버전을 **13.3 이상**으로 → **저장**. 지금은 스토어에 "macOS 12.0 이상"이라고 나오는데, 앱은 iOS 16.4(macOS 13.3과 같은 세대)부터라 12에서는 안 열릴 수 있어요. 12.0은 Expo 기본 틀에 적힌 값 |
| ⬜ ④ | ②가 다 잘되면 같은 화면의 **호환성 확인** → **확인**. 스토어의 "macOS용으로는 확인되지 않음" 문구가 없어져요. ⚠️ 한 번 누르면 이 단추가 사라지니 꼭 ② 뒤에 ([애플 도움말](https://developer.apple.com/kr/help/app-store-connect/manage-your-apps-availability/manage-availability-of-iphone-and-ipad-apps-on-macs-with-apple-silicon)) |

**② 맥에서 볼 것** (10분쯤, 위에서부터가 중요한 순서)

| 확인 | 이렇게 | 괜찮으면 |
|---|---|---|
| ⬜ 소리 켜기 | **스피커·헤드폰 음량을 아주 낮게** → 🎸 Rig → 입력 채널 '자동' → 소리 켜기 → 조금씩 올리기 | 악기 소리만 들림. 채널 단추에 이름이 보임 (예: 3 · MON L) |
| ⬜ 노래 불러오기 | 🎧 → 보관함 → 파일 넣기 → 노래 고르기 | 들어오고 재생됨. 안 되면 까닭이 화면에 나옴 → 그 화면을 캡처 |
| ⬜ NAM·IR 불러오기 | Rig → NAM·IR 고르기 → 파일 넣기 | 예전처럼 됨 |
| ⬜ 외부 이펙트 | Rig → 외부 이펙트 불러오기 | 비어 있으면 까닭이 나옴. 시험용 무료 앱: [BYOD](https://apps.apple.com/kr/app/byod/id1595313287)를 맥에 설치 → 한 번 열기 → 목록 다시 열기 |
| ⬜ 저장하기 | ⚙️ → 기록 백업 저장, 📒 녹음 하나 내보내기, 녹음 모두 내보내기 | 저장할 곳을 고르는 창이 뜨고 파일이 생김 |
| ⬜ 창 숨기기 | 노래를 틀고(그리고 녹음 중에) ⌘H | 노래와 녹음이 안 끊김 |
| ⬜ 나머지 | 창 크기 바꾸기 · 마이크 허용 뒤 튜너 · 헤드폰 끼고 노래와 녹음 · 껐다 켜기 | 화면이 괜찮고 기록이 남아 있음 |

- ②에서 크게 잘못된 것이 나오면: ③ 화면의 **사용 가능한 앱으로 변경** 체크를 잠시 빼면 맥 스토어에서만 내려가요 (아이폰·아이패드는 그대로)

### 5-4. 처음 한 번만 하는 준비 (1·2·4·5는 끝남, 3은 1.1 때)
> `npx eas-cli` 는 설치 없이 바로 실행돼요. 처음 실행할 때 내려받을지 물으면 `y`.

1. Expo 로그인
   ```bash
   npx eas-cli login
   ```
2. 프로젝트 연결 (처음 한 번)
   ```bash
   npx eas-cli init
   ```
3. ⚠️ **1.0에서는 하지 않기** (1.1 공유 때): Supabase 주소·공개 키를 EAS에 등록 (값은 `.env`에 있는 것, publishable 키만! secret 키 절대 X)
   ```bash
   npx eas-cli env:create --name EXPO_PUBLIC_SUPABASE_URL --environment production --visibility plaintext
   ```
   ```bash
   npx eas-cli env:create --name EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY --environment production --visibility plaintext
   ```
4. 아이폰 앱 빌드 (애플 로그인·인증서는 EAS가 안내)
   ```bash
   npx eas-cli build --platform ios --profile production
   ```
5. 애플에 올리기 → TestFlight로 내 아이폰에서 먼저 테스트
   ```bash
   npx eas-cli submit --platform ios
   ```
6. **맥 앱스토어에도 올리기**: ✅ 1.0.0과 함께 이미 나와 있음 → 남은 일은 5-3

### 안드로이드·윈도우 새 버전 (GitHub Releases로 배포, 스토어 X)
GitHub가 **안드로이드 APK**(`android-app.yml`)와 **윈도우 설치 파일**(`windows-app.yml`)을 만들어 Releases에 **초안**(주인만 보임)으로 올려요. **아이폰 앱은 여기서 만들지 않아요** → 위 "새 빌드 올리기" 참고

1. `app.json`·`package.json`의 `version` 올리기 (예: 1.0.2) → `store/release-notes.md`를 새 버전 글로 고치기 → 커밋·푸시
2. Claude에게 "안드로이드랑 윈도우 설치파일 만들어줘". 직접 하려면: GitHub → Actions → **Windows 앱** → Run workflow → 브랜치 고르기 → `release` 체크 → 실행. **안드로이드 앱**도 똑같이
3. 15~20분 기다리면 초안에 파일 3개(.apk, .exe, .msi)가 다 올라옴 → [Releases](https://github.com/KWONTOBI/Practice-app/releases)의 초안에서 ✏️ → **Publish release** (이때 버전 태그도 저절로 생김. 태그를 따로 올릴 필요 없음)

- 안드로이드 서명 열쇠는 Expo가 보관해요. 1.0.0과 같은 열쇠여야 쓰던 앱 위에 그대로 업데이트돼서, 빌드할 때마다 서명이 같은지 자동으로 확인해요
- GitHub가 안 될 때의 예비 방법: `npm run android:apk` (Expo 서버, 한 달 15번까지) → 받은 .apk를 초안에 끌어다 놓기
- 윈도우 설치 파일은 코드 서명이 없어서 처음 실행 때 "Windows의 PC 보호" 경고가 떠요 → "추가 정보 → 실행" (안내 문구는 `store/release-notes.md`에서 Releases 본문으로 들어감). 경고를 없애려면 코드 서명 인증서(연 수십만 원)가 필요
- expo.dev와 이 저장소의 연결, 아이폰 첫 빌드·첫 제출은 끝나 있음 (2026-12-21)

## 6. App Store Connect에 적을 답 (개인정보 "영양성분표")
**1.0 (지금)**: 모든 기록이 폰 안에만 저장되고 서버로 보내지 않음 → **"데이터를 수집하지 않음(Data Not Collected)"**
- 알림도 폰 안에서만 예약(푸시 서버 없음). 추적(Tracking): 아니요
- 구글 플레이 "데이터 보안": 수집·공유 없음

**1.1 (공유 기능 켠 뒤)**
| 데이터 종류 | 수집? | 용도 | 사용자와 연결? | 추적? |
|---|---|---|---|---|
| 연락처 정보 → 이메일 주소 | 예 | 앱 기능 | 예 | 아니요 |
| 식별자 → 사용자 ID | 예 | 앱 기능 | 예 | 아니요 |
| 사용자 콘텐츠 → 기타(닉네임·주 악기·프로필 이모지) | 예 | 앱 기능 | 예 | 아니요 |
| 사용자 콘텐츠 → 오디오 데이터 | 예 | 앱 기능 | 예 | 아니요 |
| 사용자 콘텐츠 → 사진 또는 비디오 (프로필 사진) | 예 | 앱 기능 | 예 | 아니요 |
| 위치·연락처·사용 데이터·진단·광고 | 아니요 | – | – | – |

> 응원(공유) 설계 확정 뒤의 최종 답은 **8-5**의 표를 따르기 (나이대·기타 사용자 콘텐츠 추가).

## 7. 그 밖에 확인할 것
- ⬜ 나이 등급 설문: 1.0은 5-1의 표대로 → 4+. 1.1(공유)부터 "사용자 생성 콘텐츠: 예" → 보통 13+ 근처. 약관: 나이 제한 없이 누구나 사용, 만 14세 미만 회원가입은 부모님 동의 필요
- ⬜ 저작권: 남의 곡을 연주한 녹음 공유 → 약관에 "원곡 음원 업로드 금지" 적어 둠. 신고가 오면 지우기
- ⬜ 스토어 이름 "Practice and peace"를 쓸 수 있는지: 5-1 ③에서 이름이 바뀌면 통과 (지금 App Store Connect의 이름은 Practice&P's)
- ⬜ 원어민 번역 검토 (앱 화면 + store/listing.md)
- ⬜ 개인정보처리방침은 공유 기능(녹음 업로드·좋아요·싫어요)이 나오면 다시 고치기

## 8. 1.1(공유)에서 할 일
> 설계: `supabase/SHARING.md` (§D·§E). 위에서부터 차례로. **법률 확인**과 **문서 7일 전 공개**가 가장 오래 걸려요.
> 쉬운 말: **SQL Editor**(Supabase 대시보드의 SQL 입력 창) · **버킷**(파일 저장 폴더) · **웹훅**(알림을 받을 주소)

### 8-1. 법률 확인 (가장 먼저) ⬜ 진행 중 (2026-12-26 질문지 완성)
- ✅ **질문지**: 주인의 Claude 문서 "만 14세 미만 보호자 동의 방식 질문지" (탭 2개: 질문지 A4 2쪽, 물어볼 곳). 보내기 전에 이름만 적기
- ⬜ **물어보기** (2026-12-27에 다시 확인함. 지금은 1번 전화부터, 2번은 1월에)
  | 순서 | 곳 | 알아둘 점 |
  |---|---|---|
  | 1 | [개인정보보호위원회](https://pipc.go.kr/np/default/page.do?mCode=H010000000) 법령해석지원센터 | 전화 02-2100-3043 (평일 9~18시, 공휴일 제외). 답은 날짜와 함께 적어 두기. **글로 된 답**은 [국민신문고](https://www.epeople.go.kr)에서 기관을 "개인정보보호위원회"로 골라 질문 → 개인도 되고, 14일 안이 원칙(늦어질 수 있음). 법적 효력은 없는 의견이지만 물어본 기록이 남음 |
  | 2 | [스타트업 원스톱 지원센터](https://www.k-startup.go.kr/onestop) 변호사 상담(심화상담) | ⚠️ **2026년은 예산이 다 써져서 마감. 2027년 1월에 다시 열릴 예정** (누리집 알림창). 14일 안에 자문서(글)로 답. 상담료는 나라에서 냄(건당 최대 100만 원). 사업자 등록 전인 예비창업자도 [2026년 수정 공고](https://www.mss.go.kr/site/smba/ex/bbs/View.do?cbIdx=310&bcIdx=1067632&parentSeq=1067632)로 대상이 됐지만, 누리집 FAQ는 사업자등록증이 필수라 하고 이용 매뉴얼은 지원사업에 뽑힌 예비창업자만 된다고 해서 **공식 안내끼리 다름**. "기술창업"이어야 하는 것은 같음 → 사업자 등록 전·무료 앱도 되는지 1357 → 4에 먼저 묻기. 누리집은 12월 30일 18시~1월 4일 9시에 쉼. 지금 열린 "일반상담"(3일 안팎)은 짧은 질문용이고, 신청할 때 **비공개**를 고르기 |
  | 3 | [개인정보위 혁신지원 원스톱 서비스](https://www.pipc.go.kr/np/default/page.do?mCode=I010010000) | 신청서를 메일로, 근무일 5일 안에 첫 답변. 사업체·기관용이고 단순히 법 뜻만 묻는 질문은 안 받음. 동의서 문장 검토도 안 해 줌 |
  | 4 | [미국 FTC COPPA](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions) | 영어 메일. 미국 규칙만 |
- ℹ️ 왜 묻나: 보호자 동의 없이 만 14세 미만의 정보를 쓰면 [개인정보 보호법](https://www.law.go.kr/lsInfoP.do?lsId=011357) 제71조 제3호(최대 징역 5년·벌금 5천만 원), 제64조의2(과징금)에 걸림. 변호사 상담 자체는 이 법의 의무가 아님. 1.0.0은 가입·공유가 없어서 이 동의 절차 자체가 없음 → 1.1을 열기 전에만 필요
- ⬜ 1.1을 열기 전에 법이 바뀌었는지 다시 보기 (개인정보위가 2026-12-24에 [아동·청소년 개인정보 제도개선 계획](https://eiec.kdi.re.kr/policy/materialView.do?num=292026&topic=L)을 발표함. 아직 계획)
- ⬜ **만 14세 미만 동의 방식**: "같은 폰에서 보호자 이메일 인증번호 + 체크 2개"가 [시행령 제17조의2](https://www.law.go.kr/법령/개인정보보호법시행령/제17조의2) 제1항으로 인정되는지 확인
  - 제5호가 전자우편 방법인데, 보호자가 **동의한다는 메일을 보내와야** 함. 우리 앱은 답장을 안 받아서 제5호나 제7호("준하는 방법")로 볼 수 있는지가 핵심 질문
  - 부족하다는 답이면 고를 것: 보호자 답장 메일(제5호) · 동의 확인 문자(제1호) · 휴대전화 본인인증(제3호). 답을 받고 주인이 정한 뒤에 만들기
- 확인 전이거나 문제가 있으면 SQL Editor에서 아래 한 줄 → 앱 업데이트 없이 **만 14세 미만 새 가입만** 멈춰요 (이미 가입한 아이는 그대로). 다시 열 때는 `'off'` 대신 `'on'`
  ```sql
  update private.settings set value='off' where key='minors_enabled';
  ```
- ⬜ 같이 물어볼 것
  - 이메일 인증은 아이가 두 번째 메일함으로 흉내 낼 수 있는 약한 방법이에요
  - 해외: 독일·네덜란드 등은 16세 기준. **미국 COPPA(만 13세 미만)** 는 아이 목소리 녹음을 다른 사람에게 보여 주는 경우 이메일 확인만으로는 부족할 수 있어요 → 안 되면 출시 나라를 줄이거나 `minors_enabled` 끄기
  - 약관·방침 변경 공지를 7일 전으로 충분한지 (새 정보를 모으는 "중요한 변경"은 30일 전 공지를 권하는 안내서도 있어요)

### 8-2. 서버 준비 (Supabase 대시보드) ⬜ 진행 중 (2026-12-25 시작)
> **SQL Editor에 붙여넣기 3번 → 점검표로 확인 → 로그인 설정** 순서예요. 경고창이 뜨면 실행을 눌러도 괜찮아요 (옛 규칙·함수를 새 것으로 바꾸는 문장 때문. 회원 자료를 지우는 문장은 없음)
> 프로젝트가 멈춰(Paused) 있으면 **Resume project** 먼저. 무료 요금제는 1주일쯤 안 쓰면 멈추고, 1년 안에는 되살릴 수 있어요

0. ✅ **서버 위치**: 서울(ap-northeast-2)에 새 프로젝트 `practice-seoul` (2026-12-25). 문서·메일의 "아시아 지역 서버"와 맞음. 예전 유럽 프로젝트 `practice-app`은 쓰지 않음
1. ✅ **서버 SQL 한 번에** (2026-12-25에 4개. 2026-12-26에 금칙어 파일이 늘어 5개 → 7번에서 한 번 더 실행): 맥 터미널에서 아래를 실행(복사됨) → SQL Editor에 붙여넣고(⌘V) **Run** → "Success"
   ```bash
   cd ~/Practice-app && git pull && cat supabase/migrations/*.sql | pbcopy
   ```
   - 한 덩어리로 실행돼서 하나라도 실패하면 **아무것도 안 바뀐 채로** 멈춰요. 여러 번 실행해도 안전해요
   - 2026-10-30부터 Supabase가 새 표를 앱에 자동으로 열어 주지 않아요. 우리 SQL은 권한을 직접 주게 되어 있어서 괜찮아요 (`run.sh`의 "새 기본 권한" 묶음이 확인)
2. ✅ **매일 자동 정리 켜기** (2026-12-25): 같은 방법으로 → 아래에 두 줄(`pp-purge-daily`, `pp-remind-reports`)이 나오면 성공
   ```bash
   cd ~/Practice-app && pbcopy < supabase/enable-cron.sql
   ```
   - 매일 정리가 하는 일: 올리다 만 글(24시간), 시간이 지난 보호자 토큰, 횟수 기록(2일), 가입 안 마친 계정, **신고 기록(1년)**, **로그인 기록(90일)**
3. ✅ **점검표** (2026-12-25, 28줄에 ❌ 없음): 같은 방법으로 → ✅/❌ 표가 나와요. ❌가 없어야 해요 (개인정보는 안 나와서 캡처해도 괜찮아요)
   ```bash
   cd ~/Practice-app && pbcopy < supabase/check.sql
   ```
4. ✅ (2026-12-27 진짜 서버에서 Discord로 시험 알림 도착) **신고 알림 켜기**: 누가 신고하면 내 폰의 Discord로 바로 알려 줘요. 확인 안 한 신고가 남아 있으면 아침 9시·밤 9시에 다시 알려 줘요 ("24시간 안에 확인" 약속을 지키려고)
   1. ✅ **Discord에서 주소 만들기**: 나만 있는 서버를 하나 만들기(무료) → 채널 이름 옆 ⚙️(채널 편집) → **연동** → **웹후크 만들기** (이미 하나 있으면 웹후크 보기 → 새 웹후크) → 만들어진 웹후크를 눌러 펼치기 → **웹후크 URL 복사**. 하나만 만들면 돼요
      - ⚠️ 이 주소는 비밀번호와 같아요. 코드·깃·채팅·SQL Editor에 적지 말고, 캡처할 때도 가리기
   2. ✅ **Supabase에 넣기**: Integrations → **Vault** → **Secrets** → **Add new secret** → Name은 `report_webhook_url`, Secret은 복사한 주소 → 저장
   3. ✅ **켜기**: 터미널에서 아래를 실행 → **"✅ 복사됨"이 보이면** SQL Editor에 붙여넣고 **Run** → ✅ 3줄이 나오고, 10초쯤 뒤 Discord에 "시험 알림"이 오면 성공 (주소는 화면에 안 나와요)
      ```bash
      cd ~/Practice-app && git pull && cat supabase/migrations/*.sql supabase/enable-alerts.sql | pbcopy && echo "✅ 복사됨" || echo "❌ 복사 안 됨: 붙여넣지 마세요"
      ```
   - 시험 알림이 1분 안에 안 오면: SQL Editor에서 **Run을 한 번 더** 누르기. 그래도 안 오면 위 3번의 점검표를 다시 실행 → "마지막 알림이 Discord 에 도착" 줄에 까닭이 나와요 (결과는 6시간만 남아요)
   - 폰에서 Discord 앱의 알림을 켜 두기. 알림에는 종류(글/사람/프로필 이모지·사진)와 이유만 있고, 제목·닉네임·이메일은 없어요
   - 주소가 새어 나갔으면: Discord에서 그 웹후크를 지우고 새로 만들어 Vault의 값만 바꾸기
5. ⬜ Authentication 설정
   - ⬜ Rate Limits: **이메일 발송 한도 올리기** (보호자 흐름은 메일이 2통: 보호자 + 아이). Gmail 하루 약 500통 한도도 함께 생각 (4번 표)
   - ✅ 이메일 인증번호(Email OTP) 만료: **600초(10분) 이하**, 길이: **6자리** (앱 화면과 메일에 "6자리"라고 적혀 있음)
   - ✅ **익명 로그인(Anonymous sign-ins) 꺼짐**
   - ✅ **Sign In / Providers** (2026-12-25 `check-app.mjs` 9줄 모두 ✅): 화면 위쪽 User Signups의 **Confirm email 켜짐**, Email을 펼친 곳의 **Secure email change 켜짐** (꺼져 있으면 남의 부모 이메일로 확인 없이 계정을 만들어 보호자 동의를 흉내 낼 수 있어요 — SQL로는 못 막음, RLS-1)
     - 확인: `.env`에 주소와 publishable 키를 넣은 뒤 아래를 실행 → 모두 ✅ (주소·키는 화면에 안 나와요)
       ```bash
       cd ~/Practice-app && node supabase/check-app.mjs
       ```
   - ✅ (2026-12-26 로그인 기록 **0줄** 확인. 로그인을 몇 번 한 뒤에도 0줄이면 꺼진 것이 확실함) **Audit Logs → "Write audit logs to the database" 끄기** (로그인 기록에 이메일이 그대로 남아서, 계정을 지워도 남아요 — LOG-1). 끈 뒤 **이미 쌓인 기록을 한 번 지우기**:
     ```sql
     delete from auth.audit_log_entries;
     ```
     권한 오류가 나면 `select has_table_privilege('postgres','auth.audit_log_entries','DELETE');` 결과를 적어 두고 (false면 매일 정리도 이 기록을 못 지워요) Supabase에 문의
   - ✅ (2026-12-25 저장함) **메일 보내기(SMTP)**: Authentication → Emails → SMTP Settings → 서버 `smtp.gmail.com`, 포트 `587`, 사용자·보내는 주소는 앱 공용 Gmail, 비밀번호는 Gmail **앱 비밀번호**(2단계 인증을 켜야 만들 수 있음. 깃·문서·채팅에 적지 않기). 켜면 한도가 시간당 30통으로 시작 → Rate Limits에서 올리기
6. ✅ (2026-12-26 진짜 메일에서 6자리 번호 확인) **메일 템플릿 2개**(Magic link or OTP, Confirm sign up) **둘 다** `supabase/templates/otp-email.html` 새 내용으로 바꾸기
   - ⚠️ 제목을 복사하면 앞에서 복사한 메일 글이 사라져서 본문에 제목이 들어가요(2026-12-26에 겪음). **제목을 먼저 넣고**, 그다음 `pbcopy < supabase/templates/otp-email.html && pbpaste | head -1` → 터미널에 `<!-- Supabase 대시보드`가 보이면 복사 성공 → 본문에 붙여넣고 Save → **새로고침(⌘R)해도 첫 줄이 그대로**면 저장 성공. 메일 글 자체는 Go 템플릿으로 만들어 보니 번호가 잘 나옴(2026-12-26)
   - 지메일은 제목이 같은 메일을 한 묶음으로 보여 줘요 → **맨 아래 것이 새 메일**
   - ⏱️ **저장한 뒤 10분 넘게 기다렸다가** 메일 받기: 로그인 서버(supabase/auth)가 메일 글을 기본 10분 동안 기억해 둬서, 바로 받으면 예전 글이 올 수 있어요. 새 글에 문법 오류가 있을 때도 예전 글이나 기본 글이 나가요 → 대시보드 Logs의 Auth Logs에서 확인
   - 🌐 **브라우저 자동 번역 끄기**: 번역이 켜져 있으면 코드까지 번역돼 보여서(`end`→"끝") 맞게 들어갔는지 알 수 없고, 버튼이 고장 날 수도 있어요
   - ✅ (2026-12-26) 시험 ⓪: 맥 웹에서 진짜 이메일로 로그인 2번 (첫 번째는 Confirm sign up, 로그아웃 뒤 두 번째는 Magic link 메일) → 둘 다 우리 글과 6자리 번호가 보이는지
   - ✅ (2026-12-26 사용자가 지메일에서 확인) 시험 ①: 한 번도 안 쓴 이메일로 보호자 흐름 → 메일에 노란 "보호자 동의" 상자(동의 내용 요약)가 보이는지
   - ✅ (2026-12-26 사용자 확인) 시험 ②: 보통 로그인 메일에는 노란 상자가 없고, 맨 아래 "자녀의 가입 동의를 위해…" 한 줄만 있는지
   - 시험 ①·② 하는 법 (맥 웹, 약 10분): Chrome **시크릿 창**에서 `http://localhost:8081` (보통 창은 예전 나이 답이 남아 있어서 안 됨) → 📣 응원 탭 → 만 14세 미만 나이 → **보호자가 왔어요** → 보호자 이메일 `아이디+parent@gmail.com` → 메일 ① → 체크 2개 + **동의하기** → **자녀에게 돌려주기** → 30분 안에 `아이디+kid@gmail.com`으로 로그인 → 메일 ② → **약속할게요** → 프로필 저장. 별칭(`+parent`, `+kid`)은 새 주소로 치지만 메일은 같은 편지함으로 와요. 여기서 "아이디"는 앱 닉네임이 아니라 **지메일 주소의 @ 앞 영어 부분** (한글을 넣으면 "이메일 주소를 다시 확인해 주세요"가 나옴, 2026-12-26에 겪음)
7. ✅ (2026-12-26 실제 서버에서 **975개** 확인) **금칙어 목록을 서버에 넣기** (Apple 1.2 "걸러 내는 방법", FILT-1): 1번의 명령을 **한 번 더** 실행하면 됨 (`git pull` → 복사 → SQL Editor에 붙여넣고 Run). 그다음 `check.sql`에서 "금칙어"가 975개 ✅
   - ✅ (2026-12-26) 14개 언어 목록 초안: `supabase/migrations/20261226000100_banned_words.sql` — 심한 욕·혐오 표현·노골적인 성 표현·"죽어라" 같은 말만. 음악 용어·곡 제목이 막히지 않게 일부러 뺀 말도 파일 맨 위에 적음
   - ⬜ 주인이 목록 훑어보기 (더하거나 뺄 말). 나라별로 그 언어를 쓰는 사람에게 한 번 보여 주면 더 좋음
   - 낱말을 더하거나 뺄 때 (SQL Editor에서 한 줄씩. 모양 맞추기·소문자는 함수가 알아서):
   ```sql
   select private.mod_add_banned_term('나쁜말', 'part');   -- 막기 (뒤에 글자가 붙어도)
   select private.mod_add_banned_term('짧은말', 'word');   -- 그 낱말만 따로 썼을 때 막기
   select private.mod_add_banned_term('멀쩡한말', 'allow'); -- 이 말은 막지 않기
   select private.mod_add_banned_term('낱말', 'off');      -- 금칙어에서 빼기
   select * from private.find_banned('막힌 제목');          -- 왜 막혔는지 보기
   ```
   - 못 잡는 것: 숫자나 별표로 바꿔 쓴 말(`sh1t`, `f*ck`), 목록에 없는 새 말 → 신고·차단이 맡음
   - DB 글자 설정(다른 나라 글자 비교)은 점검표의 "글자 설정"이 확인해요

8. ⬜ (2026-12-26 새로 생김) **프로필 이모지·사진을 서버에 넣기** — SQL은 넣음, 메일 템플릿과 두 계정 시험이 남음
   - ✅ (2026-12-26 사용자 확인, 사진 보관함 1개) 1번의 명령을 **한 번 더** 실행 (`git pull` → 복사 → SQL Editor에 붙여넣고 Run). 표 `avatars`와 사진 보관함 `avatars`가 생김. 원래 있던 자료는 그대로
   - ⬜ 메일 템플릿 2개를 6번 방법으로 **한 번 더** 붙여넣기 (보호자 메일의 "모으는 정보"에 "프로필 이모지"가 늘었음)
   - ⬜ 맥 웹에서 계정 둘로: 사진을 "모두에게"로 → 다른 계정의 응원 카드에 보이는지 → "나만"으로 바꾸면 사라지는지

### 8-3. 호스팅에서만 확인할 수 있는 것 ⬜ (이 컨테이너 시험으로는 못 봄)
**점검표(`check.sql`)와 앱 쪽 점검(`check-app.mjs`)이 대신 봐 주는 것**: 표·함수·권한, 저장소 버킷과 규칙, 자동 정리 예약과 마지막 결과, 로그인 기록을 지울 권한, 계정 줄 잠금 권한, 함수 주인의 권한(`storage.objects`를 읽을 수 있는지), 요청 시간 제한, `private` 스키마가 밖에서 안 보이는지, 올린 녹음의 `size`·`mimetype` 기록, 녹음이 남은 계정도 지울 수 있는지, 신고 알림이 켜졌고 Discord에 도착했는지, 다시 알림 예약

**손으로 볼 것**
- ✅ (2026-12-26 맥 웹에서 "모두로 올리기 → 듣기·좋아요 → 친구만으로 바꾸면 안 보임" 확인. 팀·남의 폴더는 컨테이너의 서버 시험으로만 확인) 계정 둘로 저장소 정책: 남의 폴더에 못 올리는지, 고른 범위(친구·팀·모두)의 사람만 들을 수 있는지
  - 쉬운 방법: 맥에서 보통 창(계정 1) + 시크릿 창(계정 2). 계정 2는 지메일 별칭(`아이디+2@gmail.com`)을 쓰면 같은 편지함으로 번호가 와요. 1이 "모두"로 올림 → 2가 듣고 👍 → 1이 "나만"으로 바꿈(응원 그만받기와 같음) → 2에게 안 보이면 ✅
- ✅ (2026-12-26 사용자가 "잘 됐다"고 함. 개수 표는 같이 못 봄) 앱에서 회원 탈퇴(`delete_my_account`)가 되는지
  - 앱에서 탈퇴하는 시험: 보호자 시험에서 만든 아이 계정으로 짧은 녹음 1개를 **우리팀만**으로 올림(팀을 먼저 하나 만들기) → 아래 SQL 실행(탈퇴 전) → 목표 탭의 👤 닉네임 → **회원 탈퇴** → **탈퇴하기** → 같은 SQL 다시 실행. 계정·보호자 동의·올린 연습·녹음 파일이 **1씩 줄고**, "보호자 임시 계정"과 "주인 없는 녹음"은 **0**이면 ✅ (개수만 나와서 캡처해도 괜찮아요)
    ```sql
    select
      (select count(*) from auth.users) as "계정",
      (select count(*) from auth.users where raw_user_meta_data ->> 'guardian_only' = 'true') as "보호자 임시 계정",
      (select count(*) from private.guardian_consents) as "보호자 동의",
      (select count(*) from public.posts) as "올린 연습",
      (select count(*) from storage.objects where bucket_id = 'recordings') as "녹음 파일",
      (select count(*) from storage.objects o where o.bucket_id = 'recordings'
         and not exists (select 1 from auth.users u where u.id::text = split_part(o.name, '/', 1))) as "주인 없는 녹음";
    ```
- ✅ (2026-12-26) Advisors → **Security Advisor**: 오류 0 · 경고 34 · 알림 14 — **모두 일부러 그렇게 만든 것, 고칠 것 없음**. 그날 저녁에 프로필 이모지·사진을 더해서 **지금은 경고 40 · 알림 15쯤**이 맞아요 (시험용 서버에서 센 수)
  - 경고 39개 "Signed-In Users Can Execute SECURITY DEFINER Function": 앱이 부르는 함수 39개와 정확히 같음 (프로필 이모지·사진 전에는 33개). 모두 첫 줄에서 로그인·권한을 검사하고, 로그인 안 한 사람은 못 부름 (`01_catalog.sql`이 확인)
  - 경고 1개 "Leaked Password Protection": 비밀번호를 안 쓰고 6자리 번호로만 로그인해서 상관없음 (유료 기능)
  - 알림 15개 "RLS Enabled No Policy": 앱이 표를 직접 못 보게 일부러 닫아 둔 표 15개 (전에는 14개). 함수로만 씀
  - 나중에 볼 때: **Errors가 생겼거나 처음 보는 종류의 경고가 있으면** 확인하기. 수만 조금 다르면 점검표에 ❌가 없는지 보면 돼요 (점검표가 함수 목록과 표 잠금을 하나하나 봐요)
- ⬜ 신고 알림을 켠 뒤, 녹음을 하나 "우리팀만"이나 "모두에게"로 **올려 둔 채로** 점검표를 다시 실행: ❌가 없고 "올린 녹음의 크기·형식 기록"·"녹음이 남은 계정도 지울 수 있음"·"신고 알림(Discord)"이 ✅
- 📋 **짧은 점검** (터미널 없이 SQL Editor에 바로 붙여넣기. 금칙어·로그인 기록·자동 정리만 봄):
  ```sql
  select '금칙어 (975면 좋아요)' as "점검", count(*)::text as "결과" from private.banned_terms where how not in ('allow', 'off')
  union all
  select '로그인 기록 (0이면 좋아요)', count(*)::text from auth.audit_log_entries
  union all
  select '자동 정리 (succeeded면 좋아요)', coalesce((select status || ' ' || to_char(start_time at time zone 'Asia/Seoul', 'MM-DD HH24:MI') from cron.job_run_details join cron.job using (jobid) where jobname = 'pp-purge-daily' order by start_time desc limit 1), '아직 안 돌았음');
  ```
- ✅ (2026-12-26 새벽 3시 23분 `succeeded` 확인) 다음 날 자동 정리가 도는지
- ✅ (2026-12-26) 템플릿에서 `guardian_only` 표시가 보임(보호자 메일에만 노란 상자), 처음 받는 사용자는 Confirm sign up 메일
- ⬜ (급하지 않음) `signInWithOtp`의 data가 사용자를 처음 만들 때만 저장되는지
- ✅ (2026-12-26 [요금표](https://supabase.com/pricing) 확인) 무료 요금제의 한도. 우리 녹음은 1분에 약 1MB(128kbps)

  | | 무료 | Pro (월 $25) |
  |---|---|---|
  | 녹음 보관 | 1GB → 3분짜리 약 330개 | 100GB → 약 33,000개 |
  | 한 달 전송량(듣기) | 5GB → 3분짜리 약 1,700번 | 250GB → 약 83,000번 |
  | 회원 정보 등 표 | 500MB | 8GB |
  | 한 달 이용자 | 50,000명 | 100,000명 |
  | 1주일 안 쓰면 | 잠듦 | 안 잠듦 |

  → 시험은 무료로 충분. **1.1을 여는 날 Pro로** 바꾸는 것을 추천 (잠들면 아무도 로그인을 못 하고, 신고 알림도 멈춰요)
- ⬜ 크롬(윈도우)에서 `audio/mp4`로 녹음해 올린 것이 아이폰에서 재생되는지
- ✅ (2026-12-26, 리눅스 컨테이너) 성능 확인: `PGTEST_PERF=1 bash supabase/tests/run.sh` — 글 3만 개일 때 응원 목록 한 쪽이 가장 느려도 약 0.1초

### 8-4. 출시 7일 전: 문서 공개 (D-7) ⬜
> 개인정보처리방침 10번·약관 15번 약속: "시행 7일 전에 알려 드립니다". 출시가 늦어져도 괜찮지만(응원 기능이 꺼져 있으면 서버로 가는 정보가 없음), **출시가 시행일보다 빠르면 안 돼요.**

1. ⬜ 시행일 정하기 = 1.1 출시일 (심사 통과 뒤 공개할 날)
2. ⬜ 이전 버전 보관: `docs/privacy.html` → `docs/privacy-1.0.html`, `docs/terms.html` → `docs/terms-1.0.html` 로 이름 바꾸기 (새 문서 맨 아래 "이전 방침/약관" 링크가 이 이름을 가리킴)
3. ⬜ 초안을 진짜 이름으로: `docs/privacy-1.1.html` → `docs/privacy.html`, `docs/terms-1.1.html` → `docs/terms.html` (앱의 링크 주소는 그대로라 앱을 고칠 필요 없음)
4. ⬜ 두 파일에서 맨 위 📝 "초안" 카드 지우기, "[1.1 출시일 — 출시 7일 전에 날짜 적기]"·"[1.1 release date — fill in 7 days before release]" 자리에 날짜 적기
5. ⬜ `docs/guardian.html`도: 한국어·영어 맨 위 📝 "초안" 카드 **2개 지우기** (DOC-1), 시행일 자리 2곳에 같은 날짜 적기. 링크는 `privacy.html`·`terms.html` 그대로 (3번 뒤에는 이 이름이 1.1 문서)
6. ⬜ `docs/index.html` 고치기 (아래 붙여넣을 HTML)
7. ⬜ 커밋·푸시 → 1~2분 뒤 https://kwontobi.github.io/Practice-app/privacy.html · terms.html · guardian.html 이 열리는지 확인

**① 한국어 부분 맨 위 (`<section id="ko">` 바로 아래)에 넣기 — 출시 뒤 30일쯤 지나면 지워도 돼요**
```html
<div class="card"><p>📢 <b>[날짜]부터 이용약관과 개인정보처리방침이 바뀌어요.</b> 응원(연습 녹음 공유) 기능이 생기면서 바뀌는 내용이에요. <a href="terms.html">새 이용약관</a> · <a href="privacy.html">새 개인정보처리방침</a> · <a href="guardian.html">보호자 동의 안내</a></p></div>
```

**② 한국어 소개 카드의 "🌏 … 곧 업데이트될 예정이에요." 줄을 이것으로 바꾸기**
```html
<p>📣 <b>응원</b>: 고른 연습 녹음을 우리 팀이나 모두에게 공유하고, 서로 듣고 👍 좋아요·👎 싫어요로 응원해요. 만 14세 미만은 보호자 동의 뒤에 쓸 수 있어요.</p>
```

**③ 한국어 `<h2>🙋 자주 묻는 질문</h2>`부터 `<h2>📮 문의</h2>` 바로 앞까지를 통째로 바꾸기** ("곧 업데이트" 문구도 함께 사라짐)
```html
<h2>🙋 자주 묻는 질문</h2>
<h3>로그인 인증번호 메일이 안 와요</h3>
<p>스팸함을 확인해 주세요. 1분쯤 뒤에 "다시 받기"를 누를 수 있어요. 인증번호는 받을 때마다 새로 만들어지고, 잠시 뒤 만료돼요.</p>
<h3>회원 탈퇴는 어떻게 하나요? 올린 녹음도 지워지나요?</h3>
<p>앱의 목표 탭 오른쪽 위 👤 → 회원 탈퇴. 응원 준비 중 어느 단계에서도 할 수 있어요. 계정·프로필과 서버에 올린 녹음·글·좋아요·싫어요·친구·팀 정보가 지워지고 되돌릴 수 없어요. 녹음 파일은 앱이 먼저 지우고, 남은 파일이 있으면 운영자가 7일 안에 지워요. 신고받은 적이 있으면 그 기록은 닉네임·글 제목과 함께 1년 남아요 (만 14세 미만은 닉네임도 지워요). 폰에 있는 목표·녹음은 그대로 남아요.</p>
<h3>언어는 어떻게 바꾸나요?</h3>
<p>목표 탭 오른쪽 위 ⚙️ 설정 → 언어. 처음엔 폰 언어를 따라가요.</p>
<h3>부적절한 글이나 사람을 신고·차단하고 싶어요</h3>
<p>📣 응원 탭에서 글의 ⋯ → 🚩 신고를 누르고 이유를 골라 주세요. 사람은 👥 친구나 🎺 팀 목록의 ⋯ → 🚩 이 사람 신고로 신고할 수 있어요. 신고한 글은 내 화면에서 바로 사라지고, 운영자가 24시간 안에 확인해요. 🚫 차단하면 서로의 글이 안 보이고 친구 관계가 끊기며, 상대에게는 알리지 않아요. 차단은 👥 친구 → 🚫 차단한 사람에서 풀 수 있어요. 아래 이메일로 알려 주셔도 돼요.</p>
<h3>내 글이 숨겨졌다고 나와요</h3>
<p>서로 다른 3명이 신고한 글은 자동으로 숨겨져요 (만 14세 미만의 글은 "어린이 안전 위협" 신고 1번에 숨겨져요). 운영자가 24시간 안에 확인해서 문제가 없으면 다시 보이게 하고, 그 뒤로는 신고만으로 다시 숨겨지지 않아요. 생각이 다르면 아래 이메일로 알려 주세요.</p>
<h3>보호자 동의를 철회하고 싶어요</h3>
<p>동의할 때 쓴 보호자 이메일로 아래 주소에 "보호자 동의 철회"라고 보내 주세요. 확인하면 자녀의 응원 기능을 바로 멈추고(자녀가 그사이 만 14세가 지났어도 같아요), 7일 안에 자녀의 계정과 녹음을 지워요. 폰의 목표·녹음은 그대로예요. 자세한 내용: <a href="guardian.html">보호자 동의 안내</a></p>
<h3>나이를 잘못 골랐어요</h3>
<p>아이가 다시 고르지 못하게 앱에서는 나이를 바꿀 수 없어요. 아래 이메일로 알려 주시면 확인한 뒤 방법을 안내해 드려요. 만 14세 미만인데 14세 이상으로 가입했다면 보호자께서 알려 주세요. 계정을 지우거나 보호자 동의를 받도록 도와드려요.</p>
```

**④ 한국어 맨 아래 링크 줄 바꾸기**
```html
<p><a href="privacy.html">개인정보처리방침</a> · <a href="terms.html">이용약관</a> · <a href="guardian.html">보호자 동의 안내</a></p>
```

**⑤ 영어 부분 맨 위 (`<section id="en" lang="en">` 바로 아래)에 넣기**
```html
<div class="card"><p>📢 <b>Our Terms of Use and Privacy Policy change on [date].</b> The changes come with the new Sharing feature (sharing practice recordings). <a href="terms.html">New Terms</a> · <a href="privacy.html">New Privacy Policy</a> · <a href="guardian.html">Guardian Consent</a></p></div>
```

**⑥ 영어 소개 카드의 "🌏 Sharing, … is coming soon." 줄을 이것으로 바꾸기**
```html
<p>📣 <b>Sharing (Cheers tab)</b>: share the practice recordings you choose with your team or everyone, listen to each other and cheer with 👍 likes and 👎 dislikes. Children under 14 can join after a guardian consents.</p>
```

**⑦ 영어 `<h2>🙋 FAQ</h2>`부터 `<h2>📮 Contact</h2>` 바로 앞까지를 통째로 바꾸기**
```html
<h2>🙋 FAQ</h2>
<h3>I didn't get the log-in code email</h3>
<p>Check your spam folder. You can tap "Resend" after about a minute. Each code is new and expires shortly.</p>
<h3>How do I delete my account? Are my shared recordings deleted too?</h3>
<p>Goals tab → 👤 (top right) → Delete account. You can do this at any step of Sharing setup. Your account, profile, and the recordings, posts, likes and dislikes, friends and team information on the server are deleted and can't be restored. The app deletes your recording files first, and the operator deletes anything left within 7 days. If you were ever reported, that record stays for 1 year with your nickname and the post title (for under-14s, the nickname is deleted too). Goals and recordings on your phone stay.</p>
<h3>How do I change the language?</h3>
<p>Goals tab → ⚙️ Settings → Language. By default the app follows your phone's language.</p>
<h3>How do I report or block a post or a person?</h3>
<p>In the 📣 Cheers tab, tap ⋯ on a post → 🚩 Report and choose a reason. To report a person, tap ⋯ next to them in 👥 Friends or 🎺 Teams. A post you report disappears from your screen right away, and we review reports within 24 hours. 🚫 Block hides your posts from each other and ends your friendship; the other person is not told. You can unblock in 👥 Friends → 🚫 Blocked people. You can also email us.</p>
<h3>My post says it is hidden</h3>
<p>A post reported by 3 different people is hidden automatically (a post by a child under 14 is hidden after one "Threat to child safety" report). We review it within 24 hours and show it again if there is no problem; after that, reports alone won't hide it again. If you disagree, email us.</p>
<h3>I want to withdraw guardian consent</h3>
<p>From the guardian email you used to consent, send "Withdraw guardian consent" to the address below. Once we confirm, we stop your child's sharing right away (even if the child has turned 14 since) and delete the child's account and recordings within 7 days. Goals and recordings on the phone stay. Details: <a href="guardian.html">Guardian Consent</a></p>
<h3>I chose the wrong age</h3>
<p>So that children can't change it, the age can't be changed in the app. Email us and we'll help. If a child under 14 signed up as 14 or older, a guardian should let us know; we'll delete the account or help get guardian consent.</p>
```

**⑧ 영어 맨 아래 링크 줄 바꾸기**
```html
<p><a href="privacy.html">Privacy Policy</a> · <a href="terms.html">Terms of Use</a> · <a href="guardian.html">Guardian Consent</a></p>
```

### 8-5. 스토어·심사 ⬜
- ⬜ **심사용 데모 계정**: 심사 전용 Gmail로 미리 가입 (나이는 **만 14세 이상**으로 골라야 보호자 단계 없이 바로 들어가요). 닉네임·글 몇 개·친구·팀을 만들어 두면 심사자가 응원 탭을 바로 볼 수 있어요. 주소·비밀번호는 **App Store Connect 심사 메모에만** (깃·문서·채팅 X)
  - ⚠️ 로그인은 이메일 인증번호라서 심사자가 그 Gmail을 열어야 해요. Google이 낯선 곳 로그인을 추가 확인으로 막으면 심사가 멈출 수 있으니, 심사 기간에는 폰의 Google 알림을 살펴 주세요
- ⬜ **심사 메모** (영어로 붙여넣기; 화면 이름은 영어 번역이 확정되면 맞추기)
  ```text
  Sharing (user-generated content) is in the 📣 Cheers tab (5th tab).
  - Log in: Goals tab → 👤 (top right) → enter the demo email → the 6-digit code arrives in that Gmail inbox (login details below).
  - Report a post: 📣 Cheers tab → ⋯ on a post → 🚩 Report → choose a reason. Report a person: 👥 Friends or 🎺 Teams → ⋯ → 🚩 Report. Report a profile emoji/photo: ⋯ → 🚩 Report emoji/photo (hidden from the reporter right away).
  - Block: ⋯ → 🚫 Block. Their posts disappear right away. Unblock in 👥 Friends.
  - The Terms of Use (zero tolerance for objectionable content) are accepted with the 🤝 Sharing pledge before sharing; also linked in ⚙️ Settings.
  - Reports are reviewed within 24 hours. Contact: everypracticeandpeace@gmail.com
  - Account deletion: 👤 → Delete account (available at every step).
  - Easter eggs: the completion stamp sometimes shows another picture instead of a dove, with a short animation: rock star dove (1 in 30), monster (1 in 50), honey badger (1 in 80), golden dove (1 in 300), owl (11 pm-4 am, 1 in 5), a dove playing the goal's own instrument (1 in 6), holiday doves (Jan 1, Lunar New Year, Chuseok, Oct 31, Dec 25), and a crowned animal every 50 stamps. Stamp color is chosen in Settings; 1 in 8 stamps uses a color not in the list (black, yellow, mint, silver). All stamps are kept in Goals tab → Stamp album; completing a set of hidden stamps plays a short dove concert there. The Goals tab also shows a small dove that grows with days practiced, and animals that peek from the screen edge laugh when tapped. Cosmetic only; no purchase, currency or reward.
  ```
- ⬜ **App Privacy 라벨** (1.1, 위 6번 표를 대신함)

| 데이터 종류 | 무엇 | 용도 | 사용자와 연결? | 추적? |
|---|---|---|---|---|
| 연락처 정보 → 이메일 주소 | 로그인 이메일, 보호자 이메일(가린 형태·해시) | 앱 기능 | 예 | 아니요 |
| 식별자 → 사용자 ID | 회원 고유번호 | 앱 기능 | 예 | 아니요 |
| 사용자 콘텐츠 → 오디오 데이터 | 올린 녹음(목소리) | 앱 기능 | 예 | 아니요 |
| 사용자 콘텐츠 → 기타 사용자 콘텐츠 | 닉네임·주 악기·프로필 이모지, 목표 제목·상세, 팀 이름, 좋아요·싫어요, 신고 | 앱 기능 | 예 | 아니요 |
| 기타 데이터 → 기타 데이터 유형 | 나이대 (만 14세 미만 여부·제한이 풀리는 날) | 앱 기능 | 예 | 아니요 |
| 사용 데이터 → 제품 상호작용 | 요청 횟수 기록 (2일 뒤 삭제, 남용 방지) — 애매하면 밝히는 쪽이 안전 | 앱 기능 | 예 | 아니요 |
| 사용자 콘텐츠 → 사진 또는 비디오 | 닉네임 옆 프로필 사진 ("우리팀만"·"모두에게"로 고른 것만. "나만"은 폰에만) | 앱 기능 | 예 | 아니요 |
| 위치·연락처·진단·광고 | 수집 안 함 | – | – | – |

- ⬜ **나이 등급 다시 답하기**: 사용자 생성 콘텐츠 "예". **Kids 카테고리는 고르지 않기**
- ⬜ 실기기: 웹(윈도우)에서 mp4/webm으로 녹음해 올린 것이 아이폰에서 재생되는지
- ⬜ EAS 환경 변수 `EXPO_PUBLIC_SHARING=on`은 **1.1 출시 빌드 때만** 넣기 (그 전 1.0.x 업데이트 빌드에는 넣지 않기)

### 8-6. 출시 뒤 운영 (SQL Editor) ⬜
**매일 — 신고 확인 (24시간 약속)**
```sql
select * from private.mod_open_reports;
```
신고 알림을 켰으면(8-2의 4번) 새 신고가 올 때, 그리고 확인 안 한 신고가 남아 있으면 아침 9시·밤 9시에 Discord로 알려 줘요. 신고가 한꺼번에 몰리면 10분에 6번까지만 알려요 (어린이 안전 신고는 따로 세요. 신고는 모두 저장돼요). **목록에서 사라져야** 다시 알림도 멈춰요 → 숨기기·다시 보이기·지우기·신고 닫기 중 하나로 꼭 마무리하기. **정지만으로는 안 사라져요**

| 할 일 | SQL |
|---|---|
| 숨기기 (파일은 그대로 둠 — 다시 보이게 할 수 있어서. 이미 나간 재생 링크는 최대 1시간 안에 끊김) | `select private.mod_hide_post('<글 id>', true);` |
| 문제없음 → 다시 보이기 (그 뒤로 신고만으로 자동 숨김 안 됨) | `select private.mod_hide_post('<글 id>', false);` |
| 글 지우기 → 나온 경로의 파일을 Storage → recordings에서 지우기 | `select private.mod_delete_post('<글 id>');` |
| 프로필 이모지·사진 숨기기 (새로 골라도 계속 숨김. 신고 줄의 `kind`가 `avatar`) | `select private.mod_hide_avatar('<사용자 id>', true);` |
| 프로필 이모지·사진 문제없음 → 다시 보이기 | `select private.mod_hide_avatar('<사용자 id>', false);` |
| 프로필 이모지·사진 없애기 → 경로가 나오면 그 파일을 Storage → **avatars**에서 지우기 | `select private.mod_delete_avatar('<사용자 id>');` |
| **신고 닫기** — 숨기거나 지울 것이 없는 줄(사람 신고, 글쓴이가 이미 지운 글, 이미 바꾼 이모지·사진). 아직 숨길 것이 있으면 어떤 함수를 쓸지 알려 주고 멈춰요. `report_id` 열의 숫자를 넣기. 정지 같은 조치를 했으면 `true`, 문제없으면 `false` | `select private.mod_close_report(신고번호, true);` |
| 정지 7일 (30일은 `'30 days'`) → 그다음 신고 목록 정리도 하기 | `select private.mod_suspend('<사용자 id>', now() + interval '7 days', '이유');` |
| 영구 정지 → 그다음 신고 목록 정리도 하기 | `select private.mod_suspend('<사용자 id>', 'infinity', '이유');` |

- 제재 단계(약관 10번): 글 삭제 → 7일 → 30일 → 영구. 심각하면 단계를 건너뛸 수 있음
- 권리 침해(임시조치, 최대 30일)·저작권 요청: 먼저 숨기기 → 요청한 사람과 글쓴이에게 메일. 글쓴이가 다시 보이게 해 달라고 하면 검토

**매주 — 남은 녹음·사진 파일 지우기**
```sql
select * from private.mod_orphan_files;
```
→ 나온 파일들을 Storage → `bucket_id` 열에 적힌 곳(recordings 또는 avatars)에서 지우기

**보호자 동의 철회 (메일 받은 날부터 7일 안)**
1. 메일이 동의에 쓴 보호자 주소에서 왔는지 확인 (아니면 답장으로 확인)
2. 자녀 찾기 + 응원 기능 바로 멈추기
   ```sql
   select * from private.mod_withdraw_consent('보호자@메일');
   ```
3. 나온 `files`를 Storage → recordings → `<child_id>` 폴더에서 지우기. 앞에 `avatars/`가 붙은 것은 Storage → avatars에서 (이미 받아 간 재생 링크는 최대 1시간 동안 살아 있어서, 파일을 지워야 바로 멈춰요 — RLS-2)
4. 계정 지우기 (팀은 자동으로 다음 팀원에게 넘어감)
   ```sql
   delete from auth.users where id = '<child_id>';
   ```
5. 보호자에게 끝났다고 답장

- 철회는 자녀가 만 14세가 지나도 계속 응원 기능을 막아요 (WD-1). **계정을 아직 안 지웠는데, 이제 만 14세가 지난 본인이 계속 쓰고 싶다고 하면**: 본인 이메일에서 온 요청인지 확인한 뒤 철회 기록을 지우기 (만 14세 미만이면 하지 말 것 — 보호자 동의가 다시 필요)
  ```sql
  select minor_until from private.member_status where user_id = '<child_id>';   -- 오늘보다 앞선 날짜인지 확인
  delete from private.guardian_consents where child_id = '<child_id>';
  ```

**약관·보호자 동의서 버전을 올릴 때 (예: 1.1 → 1.2)** — 순서가 바뀌면 옛 앱 사용자가 갇혀요. 자세히: `supabase/SHARING.md` §A.1
1. 새 버전을 아는 앱을 먼저 만들어 심사·배포 준비 (`TERMS_VERSION`)
2. **앱을 내기 전에** 서버가 두 버전을 다 받게 하기
   ```sql
   insert into private.settings (key, value) values ('terms_versions_accepted', '1.1,1.2')
     on conflict (key) do update set value = excluded.value;
   ```
   (이 줄 없이 새 앱을 내면 새 앱의 가입·동의가 "앱을 최신 버전으로 업데이트해 주세요"로 막혀요)
3. 새 앱이 퍼진 뒤 지금 버전 바꾸기: `update private.settings set value='1.2' where key='terms_version';` → 화면은 아직 안 바뀌어요: 1.1에 동의한 회원과 옛 앱은 1.1이 목록에 있는 동안 그대로 써요 (새 앱의 새 가입은 1.2)
4. 한참 뒤 옛 버전 빼기: `update private.settings set value='1.2' where key='terms_versions_accepted';` → 1.1 회원은 다시 동의 화면, 옛 앱은 "업데이트해 주세요" 화면 (연습 기능은 그대로). **이걸 해야 모두가 새 약관에 동의해요**
- 보호자 동의서는 같은 순서로 `consent_version` / `consent_versions_accepted`
- 문서(`docs/terms.html` 등)도 7일 전 공지 (8-4와 같게)

- ❓ **나이 정정 문의를 어떻게 처리할지 정하기**: 앱에서는 나이를 다시 고를 수 없어요(보호자 화면에서도 잠김). 가입 전에는 나이가 폰에만 있어서 운영자가 못 바꿔요. 가입 뒤에는 `private.member_status.minor_until`을 고칠 수 있지만, 본인·보호자 확인 방법이 필요해요
