# 연습 목표 공유 앱 - 진행 메모 (새 세션에 이 파일을 보여주세요)

## 컨셉
악기 연주자가 그날의 연습 목표(교재/앨범/곡/릭/기타)를 선언하고, 녹음을 업로드하면 다른 이용자가 듣고 좋아요·싫어요로 피드백 (공유는 1.1에서 "곧 업데이트").

## 결정사항
- 앱 이름: 홈 화면 아이콘 밑 이름은 **Practice&P's** (app.json의 name), 그 밖(웹 제목·설정창·메일 등)은 **Practice and peace** (app.json의 web.name, SettingsSheet의 APP_NAME). 2026-12-20 결정. 폴더·저장소·slug·저장 키(practice-app/...)는 그대로 둠 (바꾸면 저장된 목표가 사라짐)
- 언어: 한국어가 원본. 영어·일본어·중국어(간체)·스페인어·러시아어·포르투갈어·힌디어·독일어·프랑스어·네덜란드어·이탈리아어·인도네시아어·태국어 지원. 처음엔 폰 언어를 따라가고(지원 안 하면 한국어), 목표 탭 ⚙️ 설정에서 바꿀 수 있음 (기기에 저장)
- 악기 (이 순서): 베이스 기타, 어쿠스틱 기타, 일렉트릭 기타, 드럼, 피아노, 보컬, 바이올린, 관악기, 기타(=그 밖, 직접입력)
- 목표 종류: 교재, 앨범, 곡, 릭, 기타(직접입력). 옛 데이터의 '서적'은 '교재'로 자동 변환
  - 교재: 교재 이름(필수) + 페이지/챕터 / 앨범: 아티스트+앨범(필수) / 곡: 아티스트+곡(필수), 수록 앨범(선택)
  - 릭: 출처(교재/곡) 선택 + 그 교재 이름 또는 아티스트+곡 (규칙은 src/goals.ts의 validateDetails)
- 녹음 전 메트로놈: BPM 40~240, 4박 또는 8박 센 뒤 녹음 시작. 설정은 기기에 저장 (src/countIn.ts)
- 듣기: 5초 앞뒤 이동, 속도 0.5~1.5배 0.1 단위 (음 높이 유지)
- 완료 표시: ✅ 대신 "일일수련 완료!" 도장
- 디자인: 크레용 느낌(종이 배경, 삐뚤한 테두리, 개구(Gaegu) 글씨체), 동물이 가끔 화면 가장자리에서 빼꼼 (움직임 줄이기 설정이면 꺼짐)
- 화면 구조: 아래 탭 4개 (📒목표 / 🎸튜너 / 🥁메트로놈 / 🎧플레이어). 탭을 바꿔도 메트로놈·노래는 계속 재생 (안 보이는 탭은 숨기기만 함)
- 튜너: 한 줄씩(정확, YIN 방식) / 한 번에(폴리, 줄마다 결과). 기준음 A4 430~450Hz
  - 악기: 6현·7현 기타, 4현·5현 베이스, 우쿨렐레, 아무 음(크로매틱). 튜닝 목록은 src/tuner/tunings.ts
  - 입력: 2채널로 받아 소리 나는 쪽을 자동 선택(src/tuner/channels.ts) → 오디오 인터페이스 2번 입력도 됨. 지금 입력 장치 이름·소리 막대 표시, 장치 2개 이상이면 고르기 칩. 듣는 중 장치를 꽂거나 빼면(소리가 2.5초 끊기거나 입력이 바뀌면) 자동으로 다시 켬 (src/tuner/useMic.ts)
  - 안정화: createPitchSmoother (src/tuner/pitch.ts) — 새 음은 선명도 0.8 이상, 울리던 음은 0.6 이상이면 믿음, 옥타브 실수는 접고, 한 번 튀는 값은 다음 값이 같을 때만 음이 바뀐 걸로 봄
  - 기준음을 누르면 마이크를 잠깐 끄고, 3초 기준음이 끝나면 다시 켬. 사인파는 폰 스피커로 들리게 260Hz 이상으로 옥타브를 올리고 최대 크기 (dsp.ts sineRefFreq)
  - 한계: 다른 앱(멀티이펙터 앱 등)의 소리는 iOS가 막아서 받을 수 없음. 인터페이스 입력(마른 소리)만 들음
  - 기타 튜닝: 표준, 하프 다운, 온음 다운, 드롭 D/C#/C/B, 더블 드롭 D, 오픈 G/D/E/A/C, DADGAD (각각 팁 문구)
  - 폴리 한계: 높은 줄(B·E)은 낮은 줄의 배음(숨은 높은 소리)과 겹쳐 틀릴 수 있음 → 화면에 안내
- 메트로놈: 30~300 BPM, 2/4~7/4, 4분·8분·16분·셋잇단·육연음, 소리 4종(전자음·드럼스틱·우드블록·카우벨), 첫 박 강조, 탭 템포
  - 탭 템포(src/metronome/metronome.ts tapInterval·tapTempo, 버튼 src/components/TapTempoButton.tsx): 손가락이 닿는 순간(onPressIn + 터치 시각)으로 재고, 최근 16번을 직선 맞추기(회귀)로 계산. 한 박 건너뛰면 두 박으로 셈, 손 떨림 두 번 눌림은 무시, 빠르기가 확 바뀌면 새로 잼, 2초 쉬면 처음부터
  - 방식: 한 마디 이상(8초)을 소리 파일로 미리 그려서 끊김 없이 반복 (타이밍이 정확함)
- 플레이어: 노래 파일 불러오기(expo-document-picker), 속도 50~150% 1% 단위(음 높이 유지), A-B 구간 반복(±0.5초 미세조정), 👆 노래에 맞춰 톡톡(탭 템포)으로 박자 재기 → 원래 속도 BPM으로 바꿔 기억(bpmAtOriginal) → 지금 속도에 맞춰 메트로놈 BPM 적용
  - 자동 박자 찾기는 2026-12-21에 뺌 (아이폰에서 계속 안 맞음, 사용자 결정)
- 공개 범위: 나만 / 친구만 / 우리팀만 / 모두
- 피드백: 좋아요·싫어요만 (별점·댓글 없음)
- 규칙: 다른 사용자의 일일수련에 좋아요 10번 → 싫어요 1번 권한. 내 것엔 못 누름 (src/feedbackRule.ts)
- 나이: 누구나 사용 가능. 회원가입은 만 14세 미만이면 부모님 동의 필요 (1.1에서 동의 화면 만들기)
- 플랫폼 (2026-12-20 결정)
  - iPhone·iPad: App Store. iPad는 가로·세로·화면 나누기 모두 지원, 넓은 화면은 가운데 760px 기둥(theme.ts MAX_CONTENT_WIDTH)
  - Mac: 아이패드 앱을 그대로 Mac App Store에 (App Store Connect → 가격 및 사용 가능 여부 → "Apple Silicon Mac" 체크). M1 이상만, 인텔 맥 X
  - Android: Play 스토어 X. EAS로 APK 빌드(`npm run android:apk`) → GitHub Releases에 올림
  - Windows: 스토어 X. 웹 빌드를 Tauri(src-tauri)로 포장 → GitHub Actions(.github/workflows/windows-app.yml)가 v태그에서 .exe/.msi를 Releases 초안에 올림
- 기술: Expo(React Native, TypeScript), 서버는 Supabase
- 로그인: 이메일 6자리 인증번호(비밀번호 없음, 처음이면 자동 가입). 로그인은 공유할 때만 필요 (목표·튜너·메트로놈·플레이어는 로그인 없이 사용)
- 프로필: 닉네임(한글·영문·숫자·_ 2~12자, 대소문자 무시 중복 금지) + 주 악기(위 악기 목록, 기타=직접 입력 20자)
- 로그아웃은 이 기기만. 회원 탈퇴는 서버 함수 delete_my_account (계정+프로필 삭제, 폰의 목표·녹음은 남음)

## 진행 상황
- [x] 1단계: 목표 등록/완료/삭제 화면 (메모리 저장만)
- [x] 2단계: AsyncStorage 저장 + expo-audio 녹음/재생
  - 목표 자동 저장/불러오기 (src/storage.ts, 깨진 데이터 방어는 src/goals.ts)
  - 목표마다 녹음·다시 녹음·듣기 (녹음 파일은 기기 document 폴더, 웹은 녹음 막아둠)
  - 웹에서 새로고침 후 목표 유지 확인함. 휴대폰 실기기 녹음은 아직 미확인
  - 알림창: src/dialog.tsx의 showDialog 사용 (휴대폰=시스템 Alert, 웹=앱 안 알림창). Alert.alert 직접 쓰지 말 것
  - 녹음 파일 정리: 목표 삭제·다시 녹음 시 이전 파일 삭제 (src/recordingFiles.ts, expo-file-system)
- [x] 2.5단계: 꾸미기 + 연습 도구 (목표 상세 입력칸, 메트로놈 카운트인, 앞뒤 이동·속도, 도장, 크레용 테마, 동물)
  - 부품: src/components/ (crayon.tsx 기본 부품, GoalForm, GoalCard, Stamp, PlayerBar, CountIn, PeekingAnimals), 색·글씨는 src/theme.ts
  - 웹(폰 크기 화면)에서 목표 추가·검사 안내·도장·박자 미리 듣기·새로고침 유지 확인함
  - 다음 할 일: 아이폰(Expo Go)에서 카운트인 후 녹음·앞뒤 이동·속도 조절·저장 실제 확인
- [x] 2.6단계: 연습 도구 탭 (튜너·메트로놈·플레이어)
  - 계산 로직: src/tuner/ (notes, tunings, pitch), src/metronome/ (metronome, useMetronome), src/player/practice.ts, src/audio/ (dsp, tempSound)
  - 화면: src/screens/ (GoalsScreen, TunerScreen, MetronomeScreen, PlayerScreen), 탭: src/components/TabBar.tsx
  - 마이크: src/tuner/useMic.ts(폰, expo-audio useAudioStream) / useMic.web.ts(웹, getUserMedia)
  - 웹(폰 크기)에서 확인함: 가짜 마이크 110Hz → A2 딱 맞음, 메트로놈 5/4·셋잇단·드럼스틱 재생, 노래 불러오기·89% 속도·A-B 반복·120 BPM 찾기 → 메트로놈 107 BPM 적용
  - 아이폰 1차 테스트 후 고침:
    - 박자 찾기 실패 → 원인: 아이폰은 소리 조각의 시각이 항상 0으로 옴. 받은 양 ÷ 걸린 시간으로 샘플 속도를 재서 시간 계산 (createStreamCollector). 안드로이드는 시각이 밀리초로 옴
    - 박자 찾기 "✋ 그만 찾기" 버튼 추가
    - 튜너 기준음 안 들림 → 원인: 소리가 너무 낮아 폰 스피커(400Hz 아래 거의 못 냄)로 안 들림. 높은 배음을 많이 넣고 크게 (synthPluck)
  - 2026-12-20 아이폰(Expo Go)에서 잘 작동한다고 사용자 확인함 (맥에서 npx expo login 후 실행)
- [x] 목표 제목 고치기(✏️)·지우기(🗑) 버튼 (길게 누르기 삭제도 유지). 제목은 최대 60자 (src/goals.ts의 cleanTitle, renameGoal)
  - 참고: "호텔 캘리포니아" 같은 목표는 코드에 들어 있지 않음. 폰 Expo Go에 남아 있던 예전 테스트 저장 데이터
- [x] 3단계: Supabase 로그인 (코드 완료, 실제 Supabase 프로젝트 연결은 사용자가 만들고 확인 필요)
  - 서버 SQL: supabase/migrations/20261220000000_profiles.sql (profiles 표, RLS: 로그인한 사람만 보기·내 것만 만들기/고치기, 직접 지우기 불가, 탈퇴 함수). 여러 번 실행해도 안전
    - 로컬 Postgres 16 + auth 흉내로 확인함: 남의 프로필 만들기/고치기/id 바꾸기 막힘, 비로그인 읽기·탈퇴 막힘, 닉네임 규칙·대소문자 중복 막힘, 업서트 OK, 탈퇴 시 프로필 같이 삭제
  - 앱: src/auth/supabase.ts(.env 읽기, 없으면 null → 로그인만 꺼짐), src/auth/AuthProvider.tsx(useAuth), src/auth/profile.ts(검사·오류 한국어, 테스트 src/auth.test.ts), src/components/AccountSheet.tsx(👤 내 계정 창, 목표 탭 오른쪽 위 버튼)
  - 비밀정보: .env 는 .gitignore. 예시는 .env.example (EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY). secret/service_role 키는 앱에 절대 넣지 않기
  - 웹(가짜 Supabase 응답)으로 확인함: 이메일 검사·429 안내·60초 다시 받기·틀린 번호 안내·프로필 만들기·중복 닉네임 안내·새로고침 후 로그인 유지·고치기·로그아웃·탈퇴 확인창. .env 없을 때 안내 문구
  - Supabase 설정 할 일: 이메일 템플릿 2개("Magic link or OTP", "Confirm sign up")에 {{ .Token }} 넣기. 기본 메일 발송은 프로젝트 팀원 이메일로만 가고 시간당 몇 통 제한 → 출시 전 SMTP(Resend 등) 연결 필요
  - 다음 할 일: 사용자가 Supabase 프로젝트 만들고 아이폰에서 실제 메일 로그인 확인
- [x] 번역(다국어) + ⚙️ 설정창 (2026-12-20)
  - 직접 만든 작은 모듈: src/i18n/ (messages.ts = 한국어 원문 목록이자 번역 키, locales/xx.ts = 언어별 번역, I18nProvider.tsx = useI18n()의 t()/tx(), languages.ts = 언어 목록·폰 언어 고르기)
  - 화면 문장은 t('한국어 원문'), 저장된 값(악기·목표 종류·공개 범위)은 tx(값)으로 보여 줌. 저장 값 자체는 한국어 그대로
  - 새 문장 추가 순서: 화면에 t('…') → messages.ts에 추가 → 13개 locales 파일에 번역 추가 (빠지면 npx tsc가 알려 줌) → node src/i18n.test.ts
  - 폰 언어 읽기: expo-localization. 선택은 practice-app/language/v1 에 'auto' 또는 언어 코드로 저장
  - 번역은 기계 초안 → 원어민 검토 필요. 개구 글씨체는 한글·영문만 있어서 다른 글자는 폰 기본 글씨로 보임
  - 닉네임 규칙은 아직 한글·영문·숫자·_ 만 (일본어·중국어 등 닉네임 불가). 바꾸려면 앱+서버 SQL 같이 고쳐야 함
  - 메일 발송: Gmail SMTP로 연결 예정 (사용자가 Supabase 대시보드에서 설정, 앱 비밀번호는 대시보드에만)
- [x] 처음 안내 + 설정 메뉴 확장 + 앱스토어 준비 파일 (2026-12-20)
  - 처음 안내: 넘기는 카드 4장 (src/onboarding.ts 내용, src/components/Onboarding.tsx 화면). 처음 실행 때 1번만, 건너뛰기 가능. 본 기록은 practice-app/onboarding/v1
  - ⚙️ 설정: 언어 / 📖 처음 안내 다시 보기 / 💛 이 앱을 만든 이유(사용자 글, 맞춤법만 고침 → src/onboarding.ts의 PURPOSE) / 📄 개인정보처리방침·이용약관·문의 링크
  - 앱 ID: iOS·Android 둘 다 com.kwontobi.practiceandpeace (스토어에 올린 뒤에는 못 바꿈)
  - app.json: 암호화 없음 신고, 개인정보 매니페스트(UserDefaults CA92.1), 필요 없는 안드로이드 권한 막기, 마이크 안내 문구 14개 언어(native-strings/*.json)
  - 백그라운드 재생 끔(enableBackgroundPlayback false): 앱을 나가면 소리가 멈춤. 필요하면 나중에 다시 켜기
  - eas.json: 스토어 빌드 설정. .env는 깃에 없으니 EAS 환경 변수로 따로 등록해야 함
  - docs/: GitHub Pages용 개인정보처리방침(privacy.html)·이용약관(terms.html)·지원 페이지(index.html). [운영자 이름] [문의 이메일] [서버 지역] [시행일] 채우고 Pages 켜야 함
  - supabase/templates/otp-email.html: 인증번호 메일 디자인 (제목 "Practice and peace 인증번호 · Verification code"). 인증번호는 Supabase가 매번 자동으로 만드는 6자리({{ .Token }})
  - store/CHECKLIST.md(출시 전 할 일), store/listing.md(스토어 설명 문구 한/영)
  - 앱 아이콘 시안 3개(A 공책+도장 / B P&P 손글씨 / C 기타 피크) 중 A로 결정. B·C 시안 파일은 삭제함(깃 기록엔 남아 있음)
  - 남은 결정: 아이패드 지원(supportsTablet) 유지 여부
- [x] 1.0 범위 확정 + 연습 기록 기능 5가지 (2026-12-20, 사용자가 "싹 다 진행" 승인)
  - 앱 아이콘 A(공책+도장) 적용: assets/ 아이콘·안드로이드 적응형(배경 #FFF7E2)·흑백·스플래시·파비콘. 다시 만들기: NODE_PATH=$(npm root -g) node store/icon-drafts/render-a.cjs (+ PIL로 크기 맞춤)
  - 1.0 = 도구 + 개인 기록만. 공유(로그인·공개 범위)는 1.1. 스위치: src/features.ts의 SHARING_ENABLED (EXPO_PUBLIC_SHARING=on 일 때만 켜짐). 로컬에서 로그인 시험하려면 .env에 EXPO_PUBLIC_SHARING=on (.env.example 참고). 스토어 빌드(EAS)엔 안 넣음
  - 계산 로직: src/practice.ts (테스트 src/practice.test.ts) — 날짜 키(폰 시간 기준), 연습 시간 기록, 타이머, 연속·최고 기록, 달력, 같은 곡 찾기(pieceKey), 알림 일정
  - ⏱ 연습 타이머: 목표 카드 버튼. 한 번에 하나만. 최대 4시간. 시간은 목표(practiceSec)와 날짜별 기록(practice-app/practice-log/v1)에 쌓임. 실행 중 타이머는 practice-app/timer/v1 (앱 껐다 켜도 이어짐)
  - 🔥 연속 기록 + 📅 도장 달력: 목표 탭 위 버튼 → src/components/RecordSheet.tsx. 연습한 날 = 타이머를 쓴 날 또는 도장 받은 날(doneAt, 옛 데이터는 date)
  - 🆚 처음 vs 지금: 같은 악기+같은 곡/앨범/교재(대소문자·띄어쓰기 무시)의 첫 녹음과 나란히 듣기 → src/components/CompareSheet.tsx
  - ⏰ 연습 알림: expo-notifications(사용자 승인 후 npx expo install). src/reminders.ts. ⚙️ 설정에서 켜기·시각 선택(practice-app/reminder/v1). 14일치 알림을 미리 예약, 오늘 이미 연습했으면 오늘 알림은 건너뜀. 웹에선 숨김
  - 고친 버그: 새 목표 날짜를 UTC가 아니라 폰 시간 기준으로 (GoalForm, 한국 아침 9시 전엔 어제 날짜로 들어가던 문제)
  - 처음 안내 카드 3·4 문구를 1.0 기능에 맞게 바꿈. 번역 403문장
  - 웹(폰 크기, 예시 데이터)에서 확인함: 연속 기록 버튼, 타이머 시작·멈춤·시간 쌓임, 달력 도장·이번 달 합계, 처음 vs 지금 창. 폰에서 알림·비교 재생은 아직 미확인
  - 스토어 문구(store/listing.md)·체크리스트도 1.0 기준으로 고침. 1.0 개인정보 = "데이터 수집 안 함"
- [x] 아이폰 2차 피드백 고침 (2026-12-20)
  - 목표 카드 버튼: 윗줄 녹음·듣기 / 아랫줄 ⏱ 타이머(최소 폭 고정)·🆚 비교·✏️·🗑 → 타이머 글자가 바뀌어도 줄이 왔다 갔다 하지 않음
  - 듣기 속도: 0.5~1.5배를 −0.1 / +0.1 버튼으로 (가운데 숫자 누르면 1.0배). src/components/PlayerBar.tsx의 stepRate
  - 도장 문구 "참 잘했어요" → "과업 완료!" (Stamp, 처음 안내 카드, 스토어 문구, 13개 언어)
  - 카운트인 소리가 끊기던 문제: 박마다 소리를 따로 틀던 방식 → 카운트인 전체를 소리 파일 하나로 미리 그려 한 번만 재생 (src/countIn.ts renderCountIn, src/useCountIn.ts). 소리는 메트로놈 'beep'. 예전 assets/sounds/click*.wav는 삭제함(사용자 승인)
  - 목표 추가 후 입력칸: 확실히 비우고(formKey로 새로 만듦), 안내 글씨(placeholder)를 흐리게 (colors.hint) → 직접 쓴 글씨와 헷갈리지 않게
  - 🆚 비교: 같은 곡 녹음이 3개 이상이면 처음·직전·지금 3개를 나란히 (practice.ts previousRecordingFor)
  - 참고: 파란 톱니 버튼과 검은 메뉴는 Expo Go 개발 도구(Tools button). 정식 앱엔 없음. 메뉴 안 "Tools button" 스위치로 숨길 수 있음
  - 앱 이름: 앱 화면 안은 이미 모두 Practice and peace. Practice&P's는 홈 화면 아이콘 이름이라 iOS가 마이크 권한 팝업·알림 맨 위·설정 앱에서도 이 이름을 씀(iOS 규칙, 따로 못 바꿈)
- [x] 출시 준비 3차 (2026-12-20)
  - 문서(docs/): 문의 메일 everypracticeandpeace@gmail.com, 서버 지역 아시아, 시행일 2026-12-20. 운영자 YOUNGDAE KWON
  - 시작 화면: expo-splash-screen(사용자 승인 설치). 공책 아이콘 + 종이색 배경, 글꼴·설정 다 읽으면 숨김 (App.tsx)
  - 아이패드·맥: 넓은 화면 가운데 정렬, 기울인 제목이 아래 줄과 겹치던 문제(alignSelf), 웹에서 종이 무늬 한 칸만 깔리던 문제
  - 웹·윈도우 녹음: 이제 웹에서도 녹음됨. 녹음은 IndexedDB에 'idb:이름'으로 보관 (src/recordingFiles.web.ts). 휴대폰은 recordingFiles.ts(그대로 파일). 크롬 가짜 마이크로 녹음→새로고침→재생 확인
  - 윈도우: src-tauri (Tauri 2), 창 이름·설치 이름 Practice and peace. 로컬(리눅스)에선 빌드 못 함 → GitHub Actions 윈도우에서 빌드
  - 웹·윈도우에 없는 것: 연습 알림(REMINDERS_SUPPORTED), 플레이어 '지금 위치부터 박자 찾기'(웹은 파일 전체로 찾음)
- [x] **첫 배포 v1.0.0 (2026-12-21)**: 맥 코드 최신화, v1.0.0 태그를 최신 코드로 옮김 → 윈도우 설치 파일(exe·msi) 자동 생성, `npm run android:apk`로 APK 생성(Expo 계정 kwontobis-team / 프로젝트 practice-app, 서명 열쇠는 Expo 보관) → Releases 초안에 3개 파일 모두 올라감. 초안 문구의 "App Store에서 받으세요" → "App Store 출시 준비 중"으로 자동 빌드 설정도 고침
  - ⚠️ 교훈: 터미널 명령 전에 꼭 `cd ~/Practice-app` + 프롬프트가 `Practice-app %`인지 확인 (한 번 rig-archive 폴더에서 실행해 그쪽 v1.0.0 태그가 바뀌었음 → 정리 완료, rig-archive 배포판 1.0.0은 무사)
- [x] **아이폰 3차 피드백 (2026-12-21)**
  - 도장 문구 "과업 완료!" → "일일수련 완료!" (Stamp, GoalCard, 처음 안내, 스토어 문구, 13개 언어)
  - 플레이어 박자 찾기 새로 만듦: 소리 크기 대신 "음이 새로 시작되는 순간"(스펙트럼 변화)을 찾아 자기상관으로 템포 계산 (src/player/practice.ts onsetEnvelope·detectBpm). 듣는 시간 12→15초. 실제 곡 6개 × 8구간 시험: 맞힘 24/48 → 38/48
  - ÷2·×2 버튼은 그대로 둠: 자동 박자 찾기가 절반·두 배로 잡는 일(8분음표 하이햇이면 72→144)을 한 번에 고치는 버튼
  - 튜너: 작은 기타 소리도 잡히게 조용함 기준 SILENCE_RMS 0.008→0.0015 (src/tuner/pitch.ts), 대신 틀린 음 방지로 선명도 기준 0.8→0.85. 기준음 소리 4가지(줄 튕기기·사인파·바이올린·더블베이스, src/audio/dsp.ts synthRef), 튜너 설정에 저장(tone)
  - 연습 알림: 시(±1)·분(±1, ±10) 버튼으로 몇 시 몇 분까지 맞춤 (practice.ts shiftReminderTime)
  - 악기 순서·이름: 베이스 기타, 어쿠스틱 기타, 일렉트릭 기타, … 예전 저장값('베이스', '일렉 기타')은 읽을 때 자동으로 새 이름으로 (goals.ts currentInstrumentName)
  - 별점 → 좋아요·싫어요 규칙 (src/feedbackRule.ts: 좋아요 10번 → 싫어요 1번, 내 것엔 못 누름). 아직 화면엔 없음(1.1)
  - 약관·개인정보·지원 페이지(docs/): 나이 제한 없앰(만 14세 미만 가입만 부모님 동의), 댓글 관련 금지 행위 정리, 계정은 본인 것 하나만, 공개·공유 관련은 모두 "곧 업데이트 예정", 지원 페이지에서 "만든 이유" 뺌. 시행일 2026-12-21
  - "이 앱을 만든 이유"(설정) 문구를 부드럽고 재미있게 4문단으로 (src/onboarding.ts PURPOSE), 스토어 문구도 같이
- [x] **아이폰 4차 피드백 (2026-12-21)**
  - 자동 박자 찾기 삭제 → 플레이어에 "👆 노래에 맞춰 톡톡" (사용자: "개선 안 되면 삭제")
  - 탭 템포 새로 만듦: 옛 방식(손 뗄 때 + Date.now + 간격 가운데 값) → 손 닿는 순간 + 회귀. 흔들림 ±20ms일 때 평균 오차 120BPM 1.03→0.17, 160BPM 2.06→0.44
  - 튜너: 오디오 인터페이스 채널 자동 선택, 입력 이름·소리 막대·장치 고르기, 장치 바뀌면 자동 재시작, 음 안정화, 기준음 뒤 마이크 자동 재시작
  - 사인파 기준음: 옥타브 올림(≥260Hz) + 크게(0.98)
  - Expo Go 오른쪽 톱니바퀴(Tools button)는 진짜 앱엔 없음: 눌러서(또는 폰 흔들기) 개발 메뉴 → Tools button 끄기
- [ ] **다음에 이어서 할 일** (2026-12-21 기준)
  1. ✅ app.json(EAS projectId) 커밋, v1.0.0 공개 완료 → https://github.com/KWONTOBI/Practice-app/releases/tag/v1.0.0 (맥 git 이메일은 GitHub 가림 주소로 바꿈)
  2. ✅ 스토어 스크린샷 20장 (`store/screenshots/`, 한국어·영어 × 아이폰 6.9"·아이패드 13", 웹 화면을 자동 촬영 `make-shots.cjs`)
  3. Expo Workflows 준비 (`.eas/workflows/release.yml` 만들어 둠, 태그 v*.*.* → APK + 아이폰 빌드 + TestFlight 제출). ✅ 아이폰 첫 빌드 1.0.0(1) → TestFlight 제출 완료(2026-12-21), ascAppId 6850186433을 eas.json에 넣음. App Store Connect 앱 이름이 "Practice&P's"로 만들어져서 "Practice and peace"로 바꿔야 함. expo.dev ↔ GitHub 연결 완료(2026-12-21, 사용자 확인)
  4. GitHub Pages 켜기(Settings → Pages → 브랜치 claude/magical-bardeen-0cxqer, /docs. 나중에 main에 합치면 main으로 바꿈), 실제 기기 확인(아이패드·맥·윈도우·안드로이드), Apple 개발자 가입 → App Store Connect에 앱 만들기 → `eas build -p ios` → TestFlight
- [ ] 4단계: 녹음 업로드 + 피드
- [ ] 5단계: 좋아요·싫어요(서버에서도 규칙 검사), 신고·차단, 만 14세 미만 가입 시 부모님 동의 화면

## 실행
폰 테스트: 폰에 Expo Go 설치 → 컴퓨터에서 npx expo start → QR 코드 찍기 (같은 와이파이, 안 되면 --tunnel). 아이폰은 Expo 계정 로그인 필요: 맥에서 npx expo login + Expo Go 앱에서도 같은 계정 로그인
npm install → npx expo start (w = 웹) / 테스트: node src/feedbackRule.test.ts && node src/goals.test.ts && node src/countIn.test.ts && node src/tuner.test.ts && node src/metronome.test.ts && node src/player.test.ts && node src/auth.test.ts && node src/i18n.test.ts && node src/practice.test.ts
