# 연습 목표 공유 앱 - 진행 메모 (새 세션에 이 파일을 보여주세요)

## 컨셉
악기 연주자가 그날의 연습 목표(서적/곡/릭/기타)를 선언하고, 녹음을 업로드하면 다른 이용자가 듣고 별점으로 피드백.

## 결정사항
- 악기: 어쿠스틱 기타, 일렉 기타, 베이스, 드럼, 피아노, 보컬, 바이올린, 관악기, 기타(=그 밖, 직접입력)
- 목표 종류: 서적, 곡, 릭, 기타(직접입력)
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
  - 남은 일: 목표 삭제 시 녹음 파일도 지우기(expo-file-system 필요), 웹에서 화면 왼쪽·오른쪽 여백이 없는 문제(SafeAreaView 관련 추정)
- [ ] 3단계: Supabase 로그인
- [ ] 4단계: 녹음 업로드 + 피드
- [ ] 5단계: 별점(서버에서도 규칙 검사), 신고·차단
- [ ] 데스크톱: Tauri 포장

## 실행
npm install → npx expo start (w = 웹) / 테스트: node src/feedbackRule.test.ts && node src/goals.test.ts
