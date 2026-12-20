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
| ✅ 스토어 소개 문구 초안 | 이름·부제·설명·키워드 | store/listing.md |

## 2. 출시를 막는 것 (꼭 해야 함) ⬜
| 순서 | 할 일 | 왜 | 비고 |
|---|---|---|---|
| 1 | ⬜ **앱 아이콘 새로 만들기** | 지금은 Expo 기본 아이콘(파란 A). 그대로면 심사에서 거절될 수 있음 | 1024×1024 PNG, 투명 배경 X, 모서리 둥글게 X (애플이 자동으로 깎음). 안드로이드용 전경 이미지도 같이 |
| 2 | ❓ **1.0에 공유 기능을 넣을지** | 지금 앱은 연습 도구만 있음. 처음 안내 4번 카드에 "곧 열려요"라고 적혀 있는데, 애플은 "곧 나와요" 같은 미완성 표시를 싫어함 (심사 기준 2.1) | A) 4·5단계(업로드·별점·**신고·차단**) 끝내고 출시 (추천) / B) 연습 도구 앱으로 먼저 출시하고 "곧 열려요" 문구 빼기 |
| 3 | ⬜ **신고·차단 기능** (공유 기능을 넣는다면) | 다른 사람이 올린 녹음을 보여 주는 앱은 신고·차단·24시간 안 처리가 **필수** (애플 1.2, 구글 UGC 정책) | 5단계에서 만들기 |
| 4 | ⬜ **docs/ 의 [대괄호] 채우기** | 운영자 이름, 문의 이메일, 서버 지역, 시행일 | privacy.html, terms.html, index.html |
| 5 | ⬜ **GitHub Pages 켜기** | 개인정보처리방침 주소가 실제로 열려야 함 | 아래 3번 참고 |
| 6 | ⬜ **Supabase 키를 EAS에 등록** | `.env`는 깃에 안 올라가서 클라우드 빌드가 못 읽음 → 로그인이 꺼진 앱이 만들어짐 | 아래 4번 참고 |
| 7 | ⬜ **심사용 테스트 계정** | 로그인이 이메일 인증번호라서 심사원이 번호를 못 받음 | 심사 전용 Gmail을 하나 만들고, 그 Gmail 주소·비밀번호를 App Store Connect의 "앱 심사 정보 → 메모"에만 적기 (깃·채팅 X) |
| 8 | ⬜ **스크린샷** | 스토어 페이지 사진 | 아이폰 6.9인치(1320×2868) 3~10장. ❓ 아이패드 지원(`supportsTablet: true`)을 켜 두면 아이패드 13인치(2064×2752) 사진도 필요 → 처음엔 끄는 것도 방법 |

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
6. 안드로이드도 같은 방식 (`--platform android`)

## 6. App Store Connect에 적을 답 (개인정보 "영양성분표")
| 데이터 종류 | 수집? | 용도 | 사용자와 연결? | 추적? |
|---|---|---|---|---|
| 연락처 정보 → 이메일 주소 | 예 | 앱 기능 | 예 | 아니요 |
| 식별자 → 사용자 ID | 예 | 앱 기능 | 예 | 아니요 |
| 사용자 콘텐츠 → 기타(닉네임·주 악기) | 예 | 앱 기능 | 예 | 아니요 |
| 사용자 콘텐츠 → 오디오 데이터 | 공유 기능 출시 후 "예" | 앱 기능 | 예 | 아니요 |
| 위치·연락처·사진·사용 데이터·진단·광고 | 아니요 | – | – | – |

- 추적(Tracking): **아니요** → 추적 허락 팝업(ATT) 필요 없음
- 구글 플레이 "데이터 보안" 항목도 같은 내용으로 답하기 (전송 시 암호화: 예, 삭제 요청 가능: 예)

## 7. 그 밖에 확인할 것
- ⬜ 나이 등급 설문: 공유 기능이 있으면 "사용자 생성 콘텐츠: 예" → 보통 13+ 근처. 약관에는 만 14세 이상 가입으로 적어 둠 ❓
- ⬜ 저작권: 남의 곡을 연주한 녹음 공유 → 약관에 "원곡 음원 업로드 금지" 적어 둠. 신고가 오면 지우기
- ⬜ 스토어 이름 "Practice and peace"가 이미 쓰이는지 App Store Connect에서 앱 만들 때 확인 (30자 이내)
- ⬜ 원어민 번역 검토 (앱 화면 + store/listing.md)
- ⬜ 개인정보처리방침은 공유 기능(녹음 업로드·별점)이 나오면 다시 고치기
