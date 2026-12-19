# 연습 목표 공유 앱 - 진행 메모 (새 세션에 이 파일을 보여주세요)

## 컨셉
악기 연주자가 그날의 연습 목표(교재/앨범/곡/릭/기타)를 선언하고, 녹음을 업로드하면 다른 이용자가 듣고 별점으로 피드백.

## 결정사항
- 악기: 어쿠스틱 기타, 일렉 기타, 베이스, 드럼, 피아노, 보컬, 바이올린, 관악기, 기타(=그 밖, 직접입력)
- 목표 종류: 교재, 앨범, 곡, 릭, 기타(직접입력). 옛 데이터의 '서적'은 '교재'로 자동 변환
  - 교재: 교재 이름(필수) + 페이지/챕터 / 앨범: 아티스트+앨범(필수) / 곡: 아티스트+곡(필수), 수록 앨범(선택)
  - 릭: 출처(교재/곡) 선택 + 그 교재 이름 또는 아티스트+곡 (규칙은 src/goals.ts의 validateDetails)
- 녹음 전 메트로놈: BPM 40~240, 4박 또는 8박 센 뒤 녹음 시작. 설정은 기기에 저장 (src/countIn.ts)
- 듣기: 5초 앞뒤 이동, 속도 0.5/0.75/1/1.25/1.5배 (음 높이 유지)
- 완료 표시: ✅ 대신 "참 잘했어요" 도장
- 디자인: 크레용 느낌(종이 배경, 삐뚤한 테두리, 개구(Gaegu) 글씨체), 동물이 가끔 화면 가장자리에서 빼꼼 (움직임 줄이기 설정이면 꺼짐)
- 공개 범위: 나만 / 친구만 / 우리팀만 / 모두
- 피드백: 별점만 (좋아요·싫어요 없음)
- 별점 규칙: 5점을 전체 합산 10번 줄 때마다 낮은 별점(1~2점) 1회 권한. 3~5점은 자유 (src/feedbackRule.ts)
- 플랫폼: iOS, Android (Expo) + macOS, Windows (웹 빌드 → Tauri로 포장 예정)
- 기술: Expo(React Native, TypeScript), 서버는 Supabase 예정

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
- [ ] 3단계: Supabase 로그인
- [ ] 4단계: 녹음 업로드 + 피드
- [ ] 5단계: 별점(서버에서도 규칙 검사), 신고·차단
- [ ] 데스크톱: Tauri 포장

## 실행
폰 테스트: 폰에 Expo Go 설치 → 컴퓨터에서 npx expo start → QR 코드 찍기 (같은 와이파이, 안 되면 --tunnel). 아이폰은 Expo 계정 로그인 필요: 맥에서 npx expo login + Expo Go 앱에서도 같은 계정 로그인
npm install → npx expo start (w = 웹) / 테스트: node src/feedbackRule.test.ts && node src/goals.test.ts && node src/countIn.test.ts
