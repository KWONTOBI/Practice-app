# 🚀 앱스토어·플레이스토어 등록 준비 체크리스트

> 쉬운 말 사전: **빌드**(폰에 설치할 앱 파일 만들기) · **심사**(애플/구글이 앱을 검사) · **번들 ID**(앱 고유 이름표, 못 바꿈)
> ✅ = 코드에 이미 해 둠 · ⬜ = 직접 해야 함 · ❓ = 결정 필요

## 1. 이미 해 둔 것 ✅
| 항목 | 내용 | 위치 |
|---|---|---|
| ✅ 번들 ID | `com.kwontobi.practiceandpeace` (iOS·안드로이드 같음, **절대 못 바꿈**) | app.json |
| ✅ 홈 화면 이름 | Practice&P's (14개 언어 모두 같은 이름) | app.json, native-strings/ |
| ✅ 마이크 권한 안내문 | "연습 녹음과 튜너에 마이크를 사용해요" 14개 언어 | native-strings/*.json |
| ✅ 수출 규정(암호화) 질문 | 자동으로 "특별한 암호화 안 씀" 답변 | app.json `usesNonExemptEncryption: false` |
| ✅ 애플 개인정보 매니페스트 | 기기 저장(AsyncStorage) 사용 이유 신고 | app.json `privacyManifests` |
| ✅ 안 쓰는 권한 빼기 | 백그라운드 재생 끔(앱을 안 보면 소리 멈춤), 안드로이드 저장소·다른 앱 위에 그리기 권한 제거 | app.json |
| ✅ 계정 삭제 | 앱 안에서 바로 탈퇴 가능 (애플 필수 규칙) | 👤 내 계정 |
| ✅ 빌드 설정 | EAS 빌드 설정, 빌드 번호 자동 증가 | eas.json |
| ✅ 개인정보처리방침·이용약관·지원 페이지 | 한국어+영어 초안 | docs/ (GitHub Pages) |
| ✅ 처음 안내·만든 이유·약관 링크 | 설정 ⚙️ 안 | 앱 |
| ✅ 스토어 소개 문구 초안 | 이름·부제·설명·키워드 (1.0 기능 기준) | store/listing.md |
| ✅ 앱 아이콘 | 시안 A(공책+음표+빨간 도장). 아이폰·안드로이드(동그라미·단색 테마 아이콘)·웹 | assets/, 원본 store/icon-drafts/ |
| ✅ 1.0 범위 결정 | **연습 도구 + 혼자 기록**으로 먼저 출시. 공유(로그인·공개 범위·피드·좋아요·싫어요)는 1.1 | src/features.ts |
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
| 2 | ⬜ **GitHub Pages 켜기** | 개인정보처리방침 주소가 실제로 열려야 함 | 아래 3번 참고 |
| 3 | ✅ **스크린샷** | 스토어 페이지 사진 | `store/screenshots/{ko,en}/` 아이폰 6.9인치(1320×2868) 5장 + 아이패드 13인치(2064×2752) 5장. 맥 앱스토어는 아이패드 사진을 같이 씀. 화면이 바뀌면 `store/screenshots/make-shots.cjs`로 다시 찍기 |
| 4 | ⬜ **폰에서 새 기능 확인** | 알림·타이머·비교는 웹에서 다 못 봄 | 아래 "폰 확인 목록" |

### 1.1(공유 기능)에서 할 일
- ⬜ 4단계 녹음 업로드·피드, 5단계 좋아요·싫어요(서버 규칙 검사)
- ⬜ **신고·차단 기능** (애플 1.2·구글 UGC 정책 필수, 24시간 안 처리)
- ⬜ Supabase 키를 EAS에 등록 + `EXPO_PUBLIC_SHARING=on` 등록 (아래 5번 3단계)
- ⬜ 심사용 테스트 계정 (심사 전용 Gmail. 주소·비밀번호는 App Store Connect 심사 메모에만)
- ⬜ App Privacy 답을 아래 "1.1" 표로 바꾸기, 나이 등급 다시 답하기

### 폰 확인 목록 (Expo Go)
- ⬜ ⏱ 연습 시작 → 앱 나갔다 와도 시간이 계속 흐르는지 → 멈추면 카드에 시간 표시
- ⬜ 🔥 도장 찍으면 "1일 연속", 📅 달력에 도장
- ⬜ 같은 곡으로 목표를 2개 만들고 둘 다 녹음 → 나중 카드에 🆚 처음과 비교
- ⬜ ⚙️ 연습 알림 켜기 → 권한 허용 → 알림 시각을 1~2분 뒤로 못 바꾸니, 시험할 땐 오늘 연습하지 않은 상태로 다음 정각 시각 선택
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

## 5. 빌드·제출 순서 (맥 터미널, 계정 준비 후)
> `npx eas-cli` 는 설치 없이 바로 실행돼요. 처음 실행할 때 내려받을지 물으면 `y`.

1. Expo 로그인
   ```bash
   npx eas-cli login
   ```
2. 프로젝트 연결 (처음 한 번)
   ```bash
   npx eas-cli init
   ```
3. Supabase 주소·공개 키를 EAS에 등록 (값은 `.env`에 있는 것, publishable 키만! secret 키 절대 X)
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
6. **맥 앱스토어에도 올리기**: App Store Connect → 앱 → 가격 및 사용 가능 여부 → "iPhone 및 iPad 앱을 Apple Silicon Mac에서 사용 가능" 체크 (따로 빌드 X). 맥에서 TestFlight로 먼저 실행해 보기

### 자동화: Expo Workflows (`.eas/workflows/release.yml`)
버전 태그(`v1.0.1` 등)를 올리면 Expo 서버가 **안드로이드 APK 빌드 + 아이폰 빌드 + TestFlight 제출**을 알아서 해요. (윈도우는 GitHub Actions가 같은 태그로 만듦)

처음 한 번만 준비 (맥 터미널 / 브라우저):
1. expo.dev → kwontobis-team → practice-app → **Project settings → GitHub** → 저장소 `KWONTOBI/Practice-app` 연결 (GitHub 앱 설치 허락)
2. ✅ 아이폰 첫 빌드를 직접 실행 → 애플 로그인, 인증서·번들 ID를 EAS가 만들어 보관
   ```bash
   npx eas-cli build --platform ios --profile production
   ```
3. ✅ 첫 제출을 직접 실행 → App Store Connect에 앱이 없으면 만들어 주고, **API 키 만들기**에 Y → TestFlight에 올라감
   ```bash
   npx eas-cli submit --platform ios --latest
   ```
4. ✅ ascAppId `6850186433`을 `eas.json` submit에 넣음 (2026-12-21, 첫 빌드 1.0.0(1) TestFlight 제출 완료)

그 뒤 새 버전 낼 때:
1. `app.json`의 `version` 올리기 (예: 1.0.1) → 커밋·푸시
2. 태그 올리기: `git tag v1.0.1` → `git push origin v1.0.1`
3. 기다리기: 윈도우 설치 파일(GitHub Releases 초안), APK·아이폰 빌드(expo.dev → Workflows), TestFlight(메일 알림)
4. APK를 expo.dev에서 받아 Releases 초안에 올리고 Publish, App Store Connect에서 심사 제출

⚠️ 무료 요금제는 한 달 빌드 횟수 제한이 있어요. 태그를 올릴 때만 빌드되게 해 둠 (코드 올릴 때마다 X)

### 안드로이드·윈도우 (GitHub Releases로 배포, 스토어 X)
1. 버전 태그 올리기 → GitHub가 윈도우 설치 파일을 만들어 Releases에 **초안**으로 올림 (10~20분)
   ```bash
   git tag v1.0.0
   ```
   ```bash
   git push origin v1.0.0
   ```
2. 안드로이드 APK 만들기 (EAS 클라우드, 서명 열쇠는 EAS가 보관)
   ```bash
   npm run android:apk
   ```
3. 끝나면 EAS가 주는 링크에서 .apk를 내려받아 → GitHub 저장소 → Releases → 초안 편집 → 파일 끌어다 놓기 → **Publish release**
4. 주의: 윈도우 설치 파일은 코드 서명이 없어서 처음 실행 때 "Windows의 PC 보호" 경고가 뜸 → "추가 정보 → 실행" (안내 문구는 Releases 본문에 자동으로 들어감). 경고를 없애려면 코드 서명 인증서(연 수십만 원)가 필요

## 6. App Store Connect에 적을 답 (개인정보 "영양성분표")
**1.0 (지금)**: 모든 기록이 폰 안에만 저장되고 서버로 보내지 않음 → **"데이터를 수집하지 않음(Data Not Collected)"**
- 알림도 폰 안에서만 예약(푸시 서버 없음). 추적(Tracking): 아니요
- 구글 플레이 "데이터 보안": 수집·공유 없음

**1.1 (공유 기능 켠 뒤)**
| 데이터 종류 | 수집? | 용도 | 사용자와 연결? | 추적? |
|---|---|---|---|---|
| 연락처 정보 → 이메일 주소 | 예 | 앱 기능 | 예 | 아니요 |
| 식별자 → 사용자 ID | 예 | 앱 기능 | 예 | 아니요 |
| 사용자 콘텐츠 → 기타(닉네임·주 악기) | 예 | 앱 기능 | 예 | 아니요 |
| 사용자 콘텐츠 → 오디오 데이터 | 예 | 앱 기능 | 예 | 아니요 |
| 위치·연락처·사진·사용 데이터·진단·광고 | 아니요 | – | – | – |

## 7. 그 밖에 확인할 것
- ⬜ 나이 등급 설문: 1.0은 사용자 생성 콘텐츠 없음 → 4+. 1.1(공유)부터 "사용자 생성 콘텐츠: 예" → 보통 13+ 근처. 약관: 나이 제한 없이 누구나 사용, 만 14세 미만 회원가입은 부모님 동의 필요
- ⬜ 저작권: 남의 곡을 연주한 녹음 공유 → 약관에 "원곡 음원 업로드 금지" 적어 둠. 신고가 오면 지우기
- ⬜ 스토어 이름 "Practice and peace"가 이미 쓰이는지 App Store Connect에서 앱 만들 때 확인 (30자 이내)
- ⬜ 원어민 번역 검토 (앱 화면 + store/listing.md)
- ⬜ 개인정보처리방침은 공유 기능(녹음 업로드·좋아요·싫어요)이 나오면 다시 고치기
