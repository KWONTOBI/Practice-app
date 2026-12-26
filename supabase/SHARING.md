# 1.1 응원(공유) 최종 설계서

> 📣 **2026-12-25 이름이 바뀌었어요**: 나눔 → **응원**, 🌏 함께 탭 → **📣 응원** 탭, 📤 나누기 → **📣 응원받기**, 나눔 그만하기 → **응원 그만받기**, 나눔 약속 → **응원 약속**.
> 📣 **2026-12-26 공개 범위 이름**: 모두 → **모두에게**, 친구만 → 없앰, 나만 → 새로 생김(서버에 안 올림).
> 아래 글의 옛 이름은 모두 이 기능을 말해요. 화면 문장의 최신본은 `src/i18n/messages.ts`예요. 서버 SQL·함수 이름은 그대로예요.

> 이 문서는 1.1 "나눔" 기능을 만드는 사람(서버 SQL·TS 로직·화면)이 그대로 따라 만들 **약속 문서**예요.
> 설명은 쉬운 한국어로, 이름·코드·함수 모양은 영어 그대로 적었어요. 2026-12-22 확정.

## 주인용 한눈 요약

| 무엇 | 이렇게 정했어요 |
|---|---|
| 나누는 방법 | 📒 목표 카드에서 녹음한 뒤 **📣 응원받기** → 고른 사람들이 📣 **응원** 탭(5번째 탭)에서 듣고 👍/👎 |
| 공개 범위 | 고르는 칸은 **나만 / 우리팀만 / 모두에게** (2026-12-26 "친구만" 없앰). **나만**은 서버에 안 올림 (폰에만). 올린 글을 "나만"으로 바꾸면 응원 그만받기와 같음. 서버의 `friends` 값은 예전 글 때문에 남겨 둠 |
| 만 14세 미만 | **보호자 동의가 먼저**. 보호자가 같은 폰에서 보호자 이메일 인증번호로 동의 → 그다음 아이가 가입. "모두에게"는 못 고름(우리팀만까지). 어른이 먼저 친구 요청 못 함. 운영자가 서버 스위치 하나로 미성년 가입을 멈출 수 있음 |
| 좋아요·싫어요 | 지금 남아 있는 좋아요 10개마다 싫어요 1번. 같은 사람에게 싫어요는 7일에 2번까지. 👎 개수는 글쓴이만 봄. 누가 눌렀는지는 아무도 못 봄 |
| 친구 | 닉네임을 정확히 적어 요청 → 상대가 수락 |
| 팀 | 팀 만들기 → 8글자 초대 코드(팀장만 봄) → 코드로 들어오기. 팀장이 나가면 가장 오래된 팀원이 팀장 |
| 신고·차단 | 이유 9가지 중 고르기. 서로 다른 3명이 신고하면 자동 숨김(만 14세 미만 글은 "어린이 안전" 신고 1번에 숨김 — 단 같은 신고자는 같은 아이에게 7일에 1번만). 차단하면 서로 안 보이고, **내가** 그 사람 글에 남긴 반응만 지워짐. 신고 기록은 신고당한 사람이 탈퇴해도 닉네임·글 제목만 남겨 1년 보관(만 14세 미만·동의 철회 회원은 닉네임도 지움) |
| 녹음 파일 | 비공개 저장소. 임시 주소로만 재생(기본 30분, 느리게 오래 들으면 최대 1시간). 올린 파일은 덮어쓰지 못함. **새 녹음으로 바꾸기**는 새 글이 다 올라간 순간 옛 글을 지움(그때까지 옛 글이 보임) |
| 한도 | 하루 10개 나누기, **16MB(16MiB)**, 15분, 글 200개, 1년보다 오래된 목표는 못 나눔, 글 없는 내 파일 20개, 팀원 50명, 팀 만들기 5개·들어가기 20개 |
| 탈퇴 | 앱이 내 녹음 파일을 먼저 지우고 계정을 지움. 팀은 다음 팀원에게 넘어감. 나눔 준비 중 어느 단계에서도 로그아웃·탈퇴 버튼이 보임 |
| 앱 업데이트 | 약관·동의서 버전을 올리면 서버가 옛 앱의 가입·동의를 `app_outdated`로 거절 → 앱이 "업데이트해 주세요" 화면 (연습 기능은 그대로). 올리는 순서는 §A.1 |
| 남은 위험 | 고치지 못했거나 주인 확인이 필요한 것은 **§F** |
| 서버 검증 | `bash supabase/tests/run.sh` 한 번으로 이 컨테이너의 PostgreSQL 16에서 전부 검사 (맥에는 Postgres가 없어서 건너뜀) |
| 꼭 해야 할 일 (출시 전) | ① 만 14세 미만 동의 방식 **법률 확인** ② 약관·방침·보호자 안내 7일 전 공지 ③ 메일 템플릿 2개 수정 ④ 앱 개인정보 라벨·나이 등급 다시 답하기 ⑤ 아이폰 한 번에 몰아서 실기기 확인 (§D.8) |

---

## 1. 검토 의견(critic) 반영 기록

| # | 의견 | 결과 |
|---|---|---|
| 1 | 친구 요청 교차 시 교착(deadlock) | **반영**. `private.lock_pair(a,b)` 권고 잠금 + 잠금 순서 규칙(§A.0) |
| 2 | PG 정규식 `\b`는 백스페이스 | **반영**. `\y` 사용 + 테스트 |
| 3 | private 스키마 default privileges 줄은 효과 없음 | **반영**. 그 줄 삭제, 파일 300 끝에서 private 함수 전부 회수 후 2개만 허용 |
| 4 | authenticated에 남는 함수 실행 권한 | **반영**. `from public, anon, authenticated`로 회수, 새 트리거 함수는 전부 `private` |
| 5 | 000 다시 실행하면 1.1 보안이 풀림 | **반영**. 000 자체를 고침(프로필 보기 좁힘, 에러 코드), 가입 확인은 정책이 아니라 private 트리거로, run.sh가 000만 다시 돌린 뒤 검사 |
| 6 | 나눔 준비 단계에서 로그아웃·탈퇴·나눔 그만하기 막힘 | **반영**. AccountSheet 게이트 아래에 항상 `AccountActions`, 관리·삭제는 `gate==='ready'` 불필요 |
| 7 | 대시보드 삭제·동의 철회 때 팀 넘기기 빠짐 | **반영**. `auth.users` BEFORE DELETE 트리거 |
| 8 | 팀장 정보가 두 군데 | **반영**. `team_members.role` 없앰, `teams.owner_id`만, 모든 팀 변경은 `teams` 줄 잠금 |
| 9 | 글 지우면 신고도 사라짐 | **반영**. `reports.post_id on delete set null` + `post_title` 기록 + `kind` 열 |
| 10 | 익명·이메일 없는 계정 가입 | **반영** |
| 11 | `take_rate` 경쟁 상태 | **반영**. (user, action) 권고 잠금 |
| 12 | `to_regproc` 오버로드 시 NULL | **반영**. `pg_proc` 조회 |
| 13 | 가짜(mock)만 검사하는 테스트 | **반영**. `revoke create on schema public` 추가 후 검사 유지 |
| 14 | 서명 주소가 재생 중 만료 | **반영 → 2차 검토에서 바꿈(URL-1)**. 기본 1800초, 앞으로 들을 시간(남은 길이 ÷ 속도)이 길면 그만큼(최대 3600초). 받아 둔 주소는 "앞으로 들을 시간 + 1분"보다 더 남았을 때만 다시 씀. 재생 오류 시 새 주소로 1번 재시도하고 원래 자리로 돌아감 |
| 15 | 웹 Blob 업로드 시 MIME 틀림 (storage-js가 Blob은 FormData로 보내며 `contentType` 무시 — 확인함) | **반영**. 웹도 `ArrayBuffer`로 보냄 |
| 16 | 업로드 타임아웃이 실제로 취소 못 함 | **반영**. 업로드 타임아웃 없앰, 목표별 진행 중 약속(in-flight) 공유, 409 = 이미 올라감 |
| 17 | `removeAllMyFiles` offset 버그 | **반영**. 항상 offset 0, 최대 50번 |
| 18 | Rig 녹음 길이 0 | **반영**. `stop()`이 `durationMs`를 돌려줌 |
| 19 | 긴 상세값 → `invalid_input` 막다른 길 | **반영**. 100자 자르기, `{}` 항상 허용, 입력칸 `maxLength` |
| 20 | 만 14세 미만 막다른 길 4가지 | **모두 반영** |
| 21 | 폰의 나눔 상태가 낡음 | **반영**. `my_post_stats`에 visibility·team_id |
| 22 | 초안 재사용 시 내용 안 바뀜 | **반영** |
| 23 | 커서 시간 정밀도 | **반영**. 서버가 고정폭 UTC 문자열로 돌려주고 그대로 되돌려 보냄 |
| 24 | TS 계약 빈칸 | **반영** |
| 25 | 번역 키 중복 → tsc 실패 | **반영**. 기존 문장 재사용 목록 §C.9 |
| 26 | 안 쓰는 표면 | `posts` 직접 SELECT·정책 **삭제**, `member_status`·`guardian_consents`를 `private`로 **이동**. `report_user`는 **유지**하고 화면을 붙임(닉네임도 사용자 콘텐츠라 Apple 1.2 신고 대상) |
| 27 | 개인정보 문구가 사실과 다름 | **반영**. "제한이 풀리는 날(태어난 달로 계산)", "해시값", "아시아 지역 서버" |
| 28 | 철회 약속 vs 운영 도구 | **반영**. `mod_withdraw_consent`가 자녀 id + 파일 경로를 돌려주고, 7일 안 삭제 절차를 CHECKLIST에 |
| 29 | 웹 녹음 형식 변경이 1.0에 영향 | **반영**. `audio/mp4;codecs=mp4a.40.2`만 시도, `SHARING_ENABLED`일 때만 |
| 30 | 맥에서 run.sh 불가 | **반영**. Postgres 없으면 안내 후 종료 코드 2, CLAUDE.md에 "(리눅스 컨테이너에서)" |
| 31 | 이메일 발송 한도·동의 메일 내용 | **반영** (CHECKLIST, 템플릿에 동의 요약 직접 포함) |
| 32 | 1.1은 만 14세 이상만 받기 권고 | **거절** — 주인 결정("만 14세 미만은 보호자 동의 후 가입")이고 "어려운 것부터" 지시가 있음. 대신 서버 스위치 `minors_enabled`(끄면 `minors_closed`)와 출시 전 법률 확인을 필수 항목으로 |
| 33 | 어른→미성년 접촉 | **반영(일부)**. 어른이 만 14세 미만에게 먼저 친구 요청하면 `'not_found'`(존재도 안 알려 줌), 미성년은 누구에게나 요청 가능(부모·선생님 추가용). 만 14세 미만 글은 `child_safety` 신고 1번에 숨김 |
| 34 | 더 줄이기 | **거절** — 각각 작고(`update_post_audience`, 알림, 코드 새로 만들기) 동시성 (d)(e)는 싸게 검사됨 |

### 1-2. 2차 검토(2026-12-22) 반영 기록

> 주인 대신 정한 기본값(D1~D12)은 **§E**에 "🔄 바뀜"으로 표시했어요. 못 고친 것·남은 위험은 **§F**.

| 묶음 | 검토 번호 | 바뀐 것 | 어디 |
|---|---|---|---|
| 로그인·나이 | GATE-1, AGE-1, D1·D2 | 보호자 단계에 **[이미 가입했어요 → 로그인]** (새 계정 안 만듦, `shouldCreateUser:false`). 보호자 인증 전 "만 14세 이상이에요" 지름길 없앰. 저장된 만 14세 미만 답은 잠김(보호자 화면에 그대로 보여 줌, 고치려면 문의 메일) | §B.3, §C.5 |
| 녹음 바꾸기 | REPL-1 (C1) | `create_post(..., p_replace)` → 옛 글 옆에 초안 → `finish_post`가 새 글 공개와 같은 순간에 옛 글을 지우고 옛 녹음 경로를 돌려줌. 앱은 먼저 지우지 않음 | §A.2, §A.7, §B.5, §C.5 |
| 계정 바뀜 | ACCT-1 (C2) | `my_post_for_goal`로 이 계정이 이 목표로 나눈 글을 다시 찾음. 올리기 진행 중 표시는 계정별 | §A.7, §B.5, §C.5 |
| 버전 | TERMS-1 (C3·C7) | 받아 주는 약관·동의서 버전 목록(설정 2개). 목록에 없는 옛 버전으로 가입·동의 → `app_outdated` (29번째 코드) → 앱 업데이트 화면 | §A.1, §A.8, §B.3, §B.4 |
| 한도 | SR-15 (C4, D10), RLS-7 (C5), DATE-1 | 16MiB(16777216), 15분(폰에서 거절), 글 없는 내 파일 20개면 `rate_limited`(앱이 한 번 정리 후 다시), 1년보다 오래된 목표는 나누기 버튼 숨김 | §A.6, §A.7, §B.3 |
| 글자 거르기 | RLS-3, SR-02, FILT-1, SR-12·RLS-9 (C6, D5) | NFKC로 맞춘 뒤 비교, 안 보이는 글자·방향 바꾸는 글자 거절, 모든 나라 글자 금칙어(`private.find_banned`), 악기 칸도 엄격 검사, 닉네임은 바꿀 때만 + 전화번호 모양 검사(밑줄 빼고) | §A.3, §A.4 |
| 상태 | RLS-4, SR-04, WD-1, RLS-5 (D7) | 동의 철회·정지 중엔 닉네임·악기 못 바꿈. **동의가 한 번이라도 철회되면 만 14세가 지나도 계속 멈춤**. 친구·팀원 목록·팀원 수에서 멈춘 사람 숨김, 멈춘 사람의 요청은 수락해도 친구가 안 됨 | §A.3, §A.7 |
| 팀·차단 | SR-08, SR-09, SR-07 (D4) | 팀원을 내보내면 초대 코드도 새로. 팀장이 나를 차단했으면 코드가 `invalid`. 팀원 목록에서 나를 차단한 사람은 안 보임. 차단은 **내** 반응만 지움 | §A.7 |
| 신고 | SR-05 (D3), RLS-6·SPEC-1 (D6) | 어린이 안전 1번 숨김은 신고자마다 같은 아이에게 7일에 1번. 신고당한 사람이 탈퇴해도 신고 기록 남김(그때 닉네임·글 제목만. 만 14세 미만·동의 철회 회원은 닉네임도 지움), 1년 뒤 삭제. 처리한 신고도 1년 뒤 삭제 | §A.2, §A.7, §A.9 |
| 정리 | RET-1 (D11), LOG-1 (D12), RACE-3 | 만료 보호자 토큰은 새 동의 때도 지움. 로그인 기록(`auth.audit_log_entries`) 90일. 매일 정리는 잡혀 있는 계정을 건너뜀(`skip locked`) | §A.7, §A.9 |
| 잠금·속도 | RACE-1, RACE-2, C03, PERF-1 | 잠금 순서 ⓪ `auth.users` KEY SHARE 먼저. 팀 넘기기도 다음 팀장 계정 줄을 KEY SHARE. 피드 색인 3개 `posts_public_order`·`posts_author_order`·`posts_team_order` | §A.0, §A.2 |
| 배포 | DEPLOY-1, DEPLOY-2, OFF-1, HOSTED-1 | 100·200 파일도 끝에서 자기 함수 권한을 다시 줌(한 파일만 다시 실행해도 앱이 안 멈춤). 100이 1.0의 "프로필 모두 보기" 정책을 지움. 300은 `create or replace trigger` | §A.0, §A.4, §A.9 |
| 대시보드만 | RLS-1·SR-17, LOG-1 | Confirm email·Secure email change 켜기, DB 감사 기록 끄기 → SQL로 못 고쳐서 `store/CHECKLIST.md` 8-2 | §D.6 |
| 화면 | UI-1, UI-2, URL-1, TEAM-1, STATS, PLEDGE-1 | 상태를 모르면 미성년으로 보고 범위 바꾸기 잠금, 숨김 안내는 중립 문장, 계정이 바뀌면 시트 닫음, 재생 주소 다시 받은 뒤 원래 자리로, 팀 만들기 시간 초과 뒤 목록 확인, 반응 순서·재동기화, 약속 화면에 약관 동의 한 줄 | §C.5, §C.9 |

### 1-3. 3차 검토(2026-12-22) 반영 기록

> 고친 앱·서버를 다시 공격하고(서버 읽기·쓰기), 웹으로 처음부터 끝까지 써 보며 찾은 것. 새 테스트는 `15_review_fixes_c.sql`, `concurrency.sh`(q~t, l2), `src/sharing.test.ts`.

| 묶음 | 검토 번호 | 바뀐 것 | 어디 |
|---|---|---|---|
| 글자 거르기 | A-1~A-5, VC-4 | 주소 뒤에 한글·가나 등이 붙어도 거름(`naver.com에서`), 안 보이는 글자 더 넣음, 동그라미·다른 나라 숫자와 두 자리씩 띄운 번호·`+82` 번호, 상세 칸의 줄바꿈·빈칸만 → `invalid_input`. 거꾸로 `BWV 1010 1011 1012`·ISBN·`BPM 82-10-…`은 통과. 앱의 닉네임 검사도 `8210…`까지 서버와 같게 | §A.3, §A.7 |
| 동시 실행 | VB-1~VB-4 | 매일 정리가 막 가입한 계정을 지우던 것(가입 성공이라고 답한 뒤)을 막음. 탈퇴·매일 정리는 한 번에 하나씩(전체 잠금). 상대가 그 순간 탈퇴·팀 삭제하면 외래 키 오류 대신 `not_found`·`not_team_member`·`not_signed_in` | §A.0, §A.7, §A.9 |
| 답을 잃은 올리기 | VC-1, E2E-11 | 서버에서는 끝났는데 답을 못 받으면 물어보고 성공으로. 폰이 옛 글만 알 때 지우기·그만하기를 하면 서버에 있는 글을 찾아 지움(공개된 채 남지 않음). 글을 지우면 같은 목표의 바꾸기 초안도 지움 | §A.7, §B.5, §C.5 |
| 나이·계정 | E2E-1, E2E-2 | 이미 가입한 계정으로 들어온 뒤에도 만 14세 이상 답을 폰에서 지움(동생에게 다시 물어봄). 아이가 보호자 이메일로 로그인한 채 가입하면 `guardian_same_email`(토큰은 남음) + 약속 화면에 지금 이메일과 [로그아웃] | §A.7, §C.3, §C.5 |
| 화면 | E2E-3~E2E-10, E2E-12, E2E-13, VC-3 | 재생 오류 안내는 한 번만, 지워진 글은 `지워졌거나…` + 카드 빼기, 하루 한도 문장, 사라진 사람·요청 문장, 새로고침 오류 줄은 목록 위에, 좁은 화면에서 머리 단추·달 칩·공개 범위 칩이 줄바꿈, 웹 탭 글씨 크기 | §B.5, §C.5 |

---

## 2. 핵심 결정 표 (최종)

| # | 주제 | 선택 | 이유 |
|---|---|---|---|
| 1 | 만 14세 미만 순서 | **동의 먼저.** 보호자가 두 번째 클라이언트로 이메일 OTP 인증 → 서버가 30분·1회용 토큰 발급 → 아이가 로그인 후 `register_member`에서 사용. "대기(pending)" 계정 없음 | 동의 전에는 아이 이메일을 처리하지 않음 (privacy.html §7 "동의를 받은 뒤에만") |
| 2 | 나이 저장 위치 | `private.member_status.minor_until date` (14세 이상은 null). 이 값은 태어난 달에서 계산되므로 **문구에 그렇게 밝힘** | 최소 수집 + 정직한 설명 |
| 3 | 보호자 이메일 | sha256 해시 + 가린 형태. 원문 저장 안 함 | 최소 수집. 해시로 철회 요청 조회 가능 |
| 4 | 보호자 임시 계정 | 메타데이터 `guardian_only:true`로 만들어지고 토큰 사용 때 삭제. 남은 것은 매일 정리(1일 지난 것) | 약관 동의 안 한 계정을 남기지 않음 |
| 5 | 아이 이메일 = 보호자 이메일 | 거절 (`guardian_same_email`) | 스스로 보호자 노릇 방지 |
| 6 | profiles 보기 | 본인 줄만. 남의 닉네임은 RPC로만. **000 파일 자체를 고침** + 100도 1.0의 "로그인한 사람은 프로필을 볼 수 있음" 정책을 지우고 "내 프로필만"을 다시 만듦 (1.0 서버에서 000을 다시 안 돌려도 안전, DEPLOY-2) | 닉네임 전체 목록(미성년 포함) 빼가기 방지 |
| 7 | 가입 전 프로필 | `private.profiles_guard` 트리거가 `member_status` 없으면 `not_registered`. 같은 트리거가 닉네임·악기를 거르고, 본인이 바꿀 때 동의 철회·정지면 막음 (§A.4) | 정책이 아니라 트리거라서 000을 다시 실행해도 안 풀림 |
| 8 | "나만" | **올리지 않음.** 서버 코드는 `friends`, `team`, `public`뿐 | 개인 데이터는 폰에 |
| 9 | 팀 탈퇴·팀 삭제 후 팀 글 | 데이터 변경 없음. 보는 사람과 쓴 사람이 **둘 다** 현재 팀원일 때만 보임. 팀 삭제 시 FK로 `team_id` null → 쓴 사람만 | 트리거 적고 파일 주인 잃지 않음 |
| 10 | 팀장 퇴장 | 가장 먼저 들어온 팀원(동률이면 user_id 순)에게 자동으로 넘김. 혼자면 팀 삭제. 탈퇴·대시보드 삭제도 같음(`auth.users` 트리거). 넘기기 RPC 없음 | 팀이 갑자기 사라지지 않음 |
| 11 | 초대 코드 | 8글자, `ABCDEFGHJKMNPQRSTUVWXYZ23456789`. **팀장만** 보고 새로 만듦. 시도 1시간 10번(실패 포함), `join_team`은 예외를 안 던짐 | 읽어 주기 쉬움, 추측 막기 |
| 12 | 싫어요 규칙 위치 | 불변식은 BEFORE 트리거(사용자별 `member_status` 줄 잠금 + 짝 잠금), 횟수 제한은 RPC | 어떤 경로로 써도 규칙 유지 |
| 13 | 싫어요 예산 | 지금 줄 기준: `floor(이 글 뺀 남의 글 좋아요 / 10) ≥ 이 글 뺀 싫어요 + 1` | 좋아요/취소 반복으로 늘리기 불가. 10번째 좋아요를 싫어요로 바꾸기 불가 |
| 14 | 괴롭힘 한도 | 같은 글쓴이에게 7일 안 싫어요 2개까지 (`dislike_author_limit`) | 단순한 규칙 하나 |
| 15 | 개수 | 저장 안 함. 읽을 때 셈 | 어긋남·교착 없음 |
| 16 | 누가 개수를 보나 | 좋아요: 모두. 싫어요: 글쓴이만. 누가 눌렀는지: 아무도 | — |
| 17 | 만 14세 미만 + "모두" | 서버에서 막음 (`minor_public_not_allowed`) | 아이 목소리 녹음 |
| 18 | 업로드 방식 | 2단계: `create_post`(상태 `uploading`) → `storage.upload(path, ArrayBuffer, {contentType, upsert:false})` → `finish_post`. 진행 막대 없이 스피너. **바꾸기**: `create_post(..., p_replace:=true)`가 옛 글 옆에 초안을 만들고 `finish_post`가 공개하는 순간 옛 글을 지움 (REPL-1) | 단순, 삽입 정책이 내 초안 경로만 허용 |
| 19 | 저장소 정리 | 휴지통 표 없음. `my_orphan_files()` → 앱이 함께 탭 열 때 지움. 탈퇴: 앱이 폴더 먼저 지우고 RPC. 남은 건 운영자 뷰. 글 없는 내 파일이 20개 이상이면 `create_post`가 `rate_limited` (앱이 한 번 정리하고 다시, RLS-7) | SQL로 storage 파일 못 지움 |
| 20 | 버킷 | `recordings`, 비공개, **16MiB(16777216)**, mime `audio/mp4, audio/x-m4a, audio/m4a, audio/aac, audio/webm` | 네이티브 m4a, 웹 mp4(AAC) 또는 webm |
| 21 | 아이폰의 webm | 웹 녹음기는 `audio/mp4;codecs=mp4a.40.2`를 먼저 시도(나눔 켜졌을 때만). 재생 실패 시 부드러운 안내. WAV 변환 없음 | 한 번의 출시에 맞춤. 실기기 확인 |
| 22 | 신고 | 이유 9가지, 글 없음. 서로 다른 3명 → 자동 숨김. 신고한 사람 화면에서는 바로 사라짐. 운영자가 `review_locked`. **예외**: 글쓴이가 만 14세 미만이고 이유가 `child_safety`면 1번에 숨김 — 단 그 신고자가 7일 안에 그 아이를 처음 어린이 안전으로 신고할 때만 (D3). 신고 기록은 신고당한 사람이 탈퇴해도 닉네임·글 제목만 남겨 1년 (D6. 만 14세 미만·동의 철회 회원은 탈퇴할 때 닉네임도 지움) | 한 사람이 글을 숨길 수 없게, 단 아동 안전 우선 |
| 23 | 운영자 알림 | `pg_net` + Vault 웹훅(Discord): 새 신고 때 바로 + 확인 안 한 신고는 하루 두 번 다시. 없으면 조용히 건너뜀 | 24시간 약속 지키기 |
| 24 | 글자 거르기 | 금칙어: 제목·상세·팀 이름·닉네임·악기. 링크·이메일·전화번호(다른 나라 숫자·`+82` 포함): 제목·상세·팀 이름·악기. 닉네임은 전화번호 모양만 더(밑줄 빼고 봄). 먼저 NFKC로 맞추고 `private.find_banned`로 비교(모든 나라 글자. 사칭은 빈칸 무시, 욕설은 낱말 단위 — "매일 베이스"가 안 막히게). 안 보이거나 빈칸처럼 보이는 글자·글 방향 바꾸는 글자는 어느 칸이든 거절 | Apple 1.2 |
| 25 | 1.1에서 뺀 것 | 재가입 막기(이메일 해시), 캡차, 신고자 신뢰도, eTag 중복 검사, 실시간, 푸시, 진행 막대 | 범위 |
| 26 | 에러 모양 | `raise exception '<code>'` (SQLSTATE P0001), 코드는 snake_case 글자 그대로. 횟수 민감한 조회는 예외 대신 상태 문자열 | 예외를 던지면 횟수 기록도 되돌려짐 |
| 27 | 신고·메뉴 화면 | 카드의 `⋯`가 그 자리에서 펼쳐짐. 시트 위에 시트를 절대 안 띄움 | 아이폰 모달 겹침 문제(HANDOFF) |
| 28 | 나이 묻기 | 로그인 전, 중립적인 입력(기본값 없음). 폰에 저장, 화면에서 못 바꿈. 단 14세 이상 답은 **가입했을 때, 이미 가입한 계정으로 로그인했을 때, 로그아웃·탈퇴했을 때** 지움(형제가 같은 폰 쓸 때 다시 물어봄, `ageToKeep`), 14세 미만 답은 유지. 보호자 화면은 저장된 답을 **고칠 수 없게** 보여 줌, 인증 전 "만 14세 이상" 지름길 없음. 가입 뒤 서버의 나이도 앱에서 못 바꿈. 잘못 골랐으면 문의 메일 안내 (AGE-1, D2) | 중립 나이 확인 관례 |
| 29 | 미성년 가입 스위치 | `private.settings('minors_enabled')` = `'on'`. `'off'`면 새 보호자 동의·토큰 사용이 `minors_closed`. 이미 가입한 아이는 그대로 | 법률 확인 결과에 따라 앱 업데이트 없이 멈출 수 있음 |
| 30 | 어른→아이 접촉 | 한쪽만 만 14세 미만이고 **요청 보낸 쪽이 어른**이면 `'not_found'` | 낯선 어른의 접근 차단. 아이는 부모·선생님에게 요청 가능. ⚠️ 남은 위험: 어른이 메일함 2개로 스스로 '아이'가 되면 이 규칙을 넘을 수 있고(SR-01), 닉네임이 있는지 + `not_found`를 합치면 '숨겨진 계정 = 아이·멈춘 사람'을 짐작할 수 있음(SR-14·RLS-8) → §F |

---

## A. 서버 SQL (담당: A)

### A.0 공통 규칙

**파일**

```
supabase/migrations/20261220000000_profiles.sql        -- (고침) 프로필 보기 좁힘, 에러 코드 'not_signed_in', 머리말 경고
supabase/migrations/20261222000100_sharing_base.sql    -- 스키마, 설정, member_status, 보호자, 횟수, 금칙어, 도우미, 가입 RPC, 프로필 트리거
supabase/migrations/20261222000200_sharing_social.sql  -- 친구, 차단, 팀, 글, 반응, 신고, 저장소 버킷·정책, 피드·글·사회 RPC
supabase/migrations/20261222000300_sharing_ops.sql     -- auth.users 삭제 트리거, 정리, 운영 함수, 신고 알림, cron, 마지막 권한 정리
supabase/migrations/20261226000100_banned_words.sql    -- 금칙어 목록 (14개 언어, 음악 용어 예외)
supabase/tests/run.sh
supabase/tests/mock_supabase.sql
supabase/tests/helpers.sql
supabase/tests/sql/01_catalog.sql … 12_rerun.sql, 13_review_fixes_a.sql, 14_review_fixes_b.sql, 15_review_fixes_c.sql
supabase/tests/fixtures/profiles_1.0.sql   -- 1.0 때의 000 (1.0 서버에서 올리기 시험용)
supabase/tests/fixtures/hosted.sql         -- 마이그레이션 실행자를 슈퍼유저가 아니게 (호스팅 흉내)
supabase/tests/perf/01_feed_30k.sql        -- (선택) 글 3만 개 피드 시간, PGTEST_PERF=1
supabase/tests/concurrency.sh
```

**모든 파일**
- **여러 번 실행해도 안전**: `create … if not exists`, `create or replace`, 각 `create policy` 앞에 `drop policy if exists`, `drop trigger if exists`, 씨앗 데이터는 `on conflict do nothing`.
- **함수 위생**
  - 모든 함수 `set search_path = ''`, 이름은 전부 스키마까지 (`public.`, `private.`, `auth.`, `storage.`, `extensions.`).
  - 공개 RPC는 전부 `security definer`.
  - 함수마다 바로 뒤에 `revoke all on function … from public, anon, authenticated;` (허용 목록은 파일 300 끝에서 한꺼번에 grant).
  - **파일마다 혼자서도 충분 (DEPLOY-1)**: 100·200도 파일 끝에서 **자기 파일의** 공개 RPC 권한을 다시 줌 (100: `register_member`, `accept_terms`, `create_guardian_consent`, `my_sharing_status` / 200: 공개 RPC 28개 + `private.can_view_audio`·`can_attach_audio`). 운영자가 한 파일만 다시 실행해도 앱이 멈추지 않음. 300 끝의 최종 허용 목록(§A.5)이 기준이고, 100·200이 주는 것은 그 목록 안에 있는 것뿐.
  - **트리거 함수는 전부 `private` 스키마** (`private.profiles_guard`, `private.reactions_guard`, `private.notify_new_report`, `private.on_auth_user_delete`). PG는 트리거 실행 때 EXECUTE 권한을 보지 않음.
- **주석**은 기존 000 파일처럼 쉬운 한국어.
- **에러**: 앱에 보이는 에러는 `raise exception '<code>';` 한 가지 모양만, 코드는 §A.8 글자 그대로. B의 테스트가 `supabase/migrations/*.sql`에서 `raise exception '([a-z_]+)'`를 찾아 비교함.

**000 파일 고치기** (A 담당)
> ⚠️ 1.0 서버에 이미 실행된 000은 **옛것**이에요 (프로필 모두 보기 정책, `'not signed in'`). 100이 프로필 정책은 다시 고치지만(DEPLOY-2, §A.4) `delete_my_account`는 다시 만들지 않으니, 출시 때 **고친 000부터** 차례로 실행 (`store/CHECKLIST.md` 8-2).
- 머리말에 추가: `-- 1.1부터: 이 파일을 다시 실행했다면 20261222000100·200·300도 이어서 다시 실행하세요.`
- 보기 정책: `"로그인한 사람은 프로필을 볼 수 있음"`을 `drop policy if exists`만 하고, 대신 `"내 프로필만 볼 수 있음" for select to authenticated using ((select auth.uid()) = id)`를 만듦 (1.0 앱은 남의 프로필을 읽지 않으니 영향 없음).
- `delete_my_account()`의 `raise exception 'not signed in'` → `raise exception 'not_signed_in'`. 본문은 전체 잠금 `pg_advisory_xact_lock(hashtextextended('delete_my_account', 0))` 뒤 `delete from auth.users where id = me` (탈퇴는 한 번에 한 명씩, VB-2. 팀 넘기기는 A.9의 `auth.users` 트리거가 함). 1.1 파일에서 이 함수를 다시 정의하지 않음.
- insert·update 정책은 그대로 (가입 확인은 `private.profiles_guard` 트리거가 함).

**잠금 순서** (교착 방지, 모든 함수가 이 순서만 따름)
- **맨 앞 (탈퇴·매일 정리만)**: `delete_my_account`와 `private.purge_all`은 다른 줄을 잡기 전에 같은 전체 권고 잠금 `hashtextextended('delete_my_account', 0)`을 잡음 → 계정 지우기는 한 번에 하나씩 (VB-1·VB-2: 신고·친구·팀으로 이어진 두 사람이 서로의 줄을 거꾸로 잠그지 않게). 나머지 함수는 이 잠금을 안 잡아서 기다리지 않음
0. `auth.users` 줄 `FOR KEY SHARE` (RACE-1·2): W 게이트와 `delete_post`는 내 계정 줄, `report_post`는 글쓴이 계정 줄(글 줄보다 먼저), `hand_over_team`은 다음 팀장 계정 줄(`for key share of u`, 건너뛰지 않고 기다림). 탈퇴(`delete from auth.users`)가 같은 줄을 먼저 잡으므로 순서가 맞음. KEY SHARE라서 로그인 갱신(UPDATE)과는 안 부딪힘. 매일 정리는 반대로 `for update of u skip locked`(잡혀 있는 계정은 다음 날)
1. 내 `private.member_status` 줄 `FOR UPDATE` (W 게이트, `delete_post`, 반응 트리거)
2. `take_rate`의 (user, action) 권고 잠금
3. `private.lock_pair(a, b)` 짝 권고 잠금
4. `public.teams` 줄 `FOR UPDATE`
5. `public.posts` 줄 `FOR UPDATE`
6. 그 밖의 줄

> 앱의 탈퇴끼리, 탈퇴와 매일 정리는 이제 교착이 없음 (VB-2. 예전 C03도 이걸로 풀림).
> **남은 경우(C03)**: 운영자가 대시보드·SQL로 `auth.users`를 직접 지우는 것은 이 잠금을 안 잡음 → 바로 그 순간 그 사람과 이어진 다른 사람이 탈퇴하면 한쪽이 교착 에러(40P01)를 받을 수 있음. 아주 드물고 다시 하면 됨 (§F).

### A.1 스키마와 설정 (파일 100)

```sql
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;              -- Data API에 노출 안 됨
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;   -- 저장소 정책이 private 함수 2개를 부름
-- (default privileges 줄은 쓰지 않음: 효과가 없음. 파일 300 끝에서 정리)

create table if not exists private.settings (key text primary key, value text not null);
insert into private.settings values
  ('terms_version','1.1'), ('consent_version','guardian-1'),
  ('report_hide_threshold','3'), ('minors_enabled','on')
on conflict (key) do nothing;
-- (선택, 씨앗 없음) 'terms_versions_accepted', 'consent_versions_accepted': 지금 버전 말고 더 받아 줄 버전 (쉼표로)
```

**약관·동의서 버전 올리기 (TERMS-1)**
- 받아 주는 버전 = 지금 버전(`terms_version` / `consent_version`) + 목록 설정(`terms_versions_accepted` / `consent_versions_accepted`, 쉼표로 구분, 없으면 지금 버전 하나). 판단은 `private.terms_accepted(v)`·`private.consent_accepted(v)` 하나로 (§A.3).
- 목록에 없는 버전으로 **가입·재동의·보호자 동의**(`register_member`, `accept_terms`, `create_guardian_consent`)를 하면 `app_outdated` → 앱이 "업데이트해 주세요" 화면 (§B.3 `update_app`). 이미 가입한 사람의 **읽기**는 그대로 `terms_outdated` (다시 동의 화면).
- 순서 (예: 약관 1.1 → 1.2) — **앱 먼저 → 목록에 추가 → 지금 버전 바꾸기 → 나중에 옛 버전 빼기**
  1. 약관 1.2를 아는 새 앱(`TERMS_VERSION = '1.2'`)을 만들어 심사까지 통과 (출시 버튼은 2번 바로 뒤에)
  2. SQL Editor에서 목록에 새 버전 추가 → 옛 앱(1.1)·새 앱(1.2) 모두 받아 줌. 그다음 새 앱 출시
     `insert into private.settings values ('terms_versions_accepted', '1.1,1.2') on conflict (key) do update set value = excluded.value;`
     ⚠️ 2번 전에 새 앱이 사용자에게 가면 새 앱의 가입·동의가 `app_outdated`로 막혀요
  3. 새 앱이 충분히 퍼지면 지금 버전을 바꿈: `update private.settings set value = '1.2' where key = 'terms_version';`
     → 1.1에 동의한 회원은 1.1이 목록에 있는 동안 그대로 씀. 옛 앱의 새 가입(1.1)도 아직 됨
  4. 나중에 목록에서 1.1을 뺌: `update private.settings set value = '1.2' where key = 'terms_versions_accepted';`
     → 1.1 회원은 `terms_outdated` (새 앱: 다시 동의 화면 / 옛 앱: 서버 약관이 더 새것이라 `update_app` 화면), 옛 앱의 새 가입은 `app_outdated`
- 동의서(`consent_version`, 지금 `guardian-1`)도 같은 순서. 바꾸기 전 `node src/sharing.test.ts`가 씨앗·목록에 앱의 버전이 들어 있는지 검사함

### A.2 표

모든 표는 `enable row level security`. 따로 적지 않으면 정책도 grant도 없음 (RPC로만 접근). **`public` 표도 authenticated가 직접 읽을 수 없음** (posts 포함).

**파일 100**

```sql
private.member_status (
  user_id uuid primary key references auth.users(id) on delete cascade,
  minor_until date,                                   -- 만 14세 미만만: 이 날부터 제한 풀림 (태어난 달로 계산). 14세 이상은 null
  terms_version text not null,
  terms_accepted_at timestamptz not null default now(),
  suspended_until timestamptz,                        -- 'infinity' = 영구
  suspend_reason text check (char_length(suspend_reason) <= 200),
  created_at timestamptz not null default now())
  -- index member_status_suspended (suspended_until) where suspended_until is not null   -- get_feed 가 씀

private.guardian_tokens (
  token_hash bytea primary key,                       -- sha256(토큰). 원문 저장 안 함
  guardian_id uuid not null,                          -- FK 없음 (임시 계정이 먼저 지워질 수 있음)
  guardian_email_hash text not null,
  guardian_email_masked text not null,
  minor_until date not null,
  consent_version text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null)                    -- now() + 30 minutes

private.guardian_consents (
  child_id uuid primary key references auth.users(id) on delete cascade,
  guardian_email_hash text not null,
  guardian_email_masked text not null,
  consent_version text not null,
  method text not null default 'email_otp_in_app',
  consented_at timestamptz not null default now(),
  withdrawn_at timestamptz)
  -- index (guardian_email_hash), index guardian_consents_withdrawn (child_id) where withdrawn_at is not null (get_feed 가 씀)

private.rate_events (
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  at timestamptz not null default now())
  -- index (user_id, action, at)

private.banned_terms (
  term text primary key check (term = lower(term) and char_length(term) between 1 and 30),
  how text not null default 'loose' check (how in ('loose','part','word','allow','off')))
-- loose: 띄어쓰기·기호를 무시하고 문장 어디든 ('운영자', '관리자' 사칭. 저장 모양 private.norm_text)
-- part: 한 낱말 안 어디든 · word: 낱말 전체가 같을 때만 · allow: 예외(먼저 빼 둠) · off: 꺼 둠 (저장 모양 private.norm_words)
-- 14개 언어 목록: 20261226000100_banned_words.sql (이미 있는 줄은 안 바꿈 → 운영자가 바꾼 것이 남음)
```

**파일 200**

```sql
public.friend_requests (
  from_id uuid references auth.users on delete cascade,
  to_id   uuid references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (from_id, to_id), check (from_id <> to_id))
  -- index (to_id)

public.friendships (
  user_a uuid references auth.users on delete cascade,
  user_b uuid references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_a, user_b), check (user_a < user_b))
  -- index (user_b)

public.blocks (
  blocker_id uuid references auth.users on delete cascade,
  blocked_id uuid references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id), check (blocker_id <> blocked_id))
  -- index (blocked_id)

public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 20 and name !~ '[[:cntrl:]]'),
  owner_id uuid not null references auth.users on delete cascade,   -- 팀장은 여기에만 저장
  invite_code text not null unique check (invite_code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$'),
  created_at timestamptz not null default now())
  -- index (owner_id)

public.team_members (                                   -- role 열 없음. 팀장도 한 줄 (역할은 teams.owner_id로 계산)
  team_id uuid references public.teams on delete cascade,
  user_id uuid references auth.users on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id))
  -- index (user_id), index (team_id, joined_at, user_id)

public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users on delete cascade,
  client_goal_id text not null check (client_goal_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  title text not null check (char_length(title) between 1 and 60 and title !~ '[[:cntrl:]]'),
  goal_type text not null check (goal_type in ('교재','앨범','곡','릭','기타')),
  details jsonb not null default '{}'
    check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 2048),
  instrument text not null check (char_length(btrim(instrument)) between 1 and 20),
  practice_date date not null,
  visibility text not null check (visibility in ('friends','team','public')),
  team_id uuid references public.teams on delete set null,
  status text not null default 'uploading' check (status in ('uploading','ready')),
  audio_path text not null unique,                    -- '{author_id}/{id}.{ext}' 서버가 만듦
  audio_ext text not null check (audio_ext in ('m4a','webm')),
  audio_mime text,
  audio_bytes bigint,
  duration_sec int check (duration_sec between 1 and 900),
  hidden_at timestamptz,
  hidden_reason text check (hidden_reason in ('reports','moderator')),
  review_locked boolean not null default false,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  replaces_post_id uuid,                              -- 바꾸기 초안이면 바꿀 ready 글 id (FK 없음: 옛 글이 먼저 지워져도 됨)
  check (visibility = 'team' or team_id is null),     -- ⚠️ 'team ⇔ team_id not null'로 쓰지 말 것 (팀 삭제 set null과 충돌)
  check (status = 'uploading' or (audio_mime is not null and audio_bytes is not null and published_at is not null)),
  constraint posts_replaces_draft_only check (replaces_post_id is null or status = 'uploading'))
  -- 목표 하나에 ready 글 하나 + 올리는 중 초안 하나 (예전 unique (author_id, client_goal_id) 제약은 지움, REPL-1)
  --   unique index posts_goal_ready     (author_id, client_goal_id) where status = 'ready'
  --   unique index posts_goal_uploading (author_id, client_goal_id) where status = 'uploading'
  -- indexes:
  --   posts_public_order (published_at desc, id desc) where status = 'ready' and visibility = 'public' and hidden_at is null
  --   posts_author_order (author_id, visibility, published_at desc, id desc) where status = 'ready'   -- 내 글(숨긴 것도)·친구 글
  --   posts_team_order   (team_id, published_at desc, id desc) where status = 'ready' and visibility = 'team'
  --     셋 다 get_feed 가 갈래마다 하나씩 씀 (§A.7). 예전 posts_feed·posts_ready_order 는 지움
  --   (author_id, created_at desc)
  --   (team_id) where team_id is not null

public.reactions (
  post_id uuid not null references public.posts on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  post_author_id uuid not null,                       -- 트리거가 posts에서 채움
  kind text not null check (kind in ('like','dislike')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (post_id, user_id),
  check (user_id <> post_author_id))
  -- indexes: (user_id, kind), (post_id), (user_id, post_author_id, updated_at) where kind = 'dislike'

public.reports (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('post','user','avatar')),
  reporter_id uuid references auth.users on delete set null,
  post_id uuid references public.posts on delete set null,     -- 글이 지워져도 신고 기록은 남음
  post_title text,                                             -- 신고 당시 제목 (증거용)
  target_user_id uuid references auth.users on delete set null,   -- 신고당한 사람이 탈퇴하면 null (기록은 남음, D6)
  target_nickname text,                                        -- 신고 당시 닉네임 (증거용. 탈퇴 때 비어 있으면 트리거가 채움)
  target_deleted_at timestamptz,                               -- 신고당한 사람이 탈퇴한 시각 (300의 탈퇴 트리거가 적음)
  reason text not null check (reason in ('spam','abuse','hate','sexual','violence',
                                         'privacy','copyright','child_safety','other')),
  status text not null default 'open' check (status in ('open','actioned','dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz)
  -- unique index (reporter_id, post_id) where post_id is not null   -- 같은 글 중복 신고 막기
  -- index (post_id) where status = 'open'
  -- index (target_user_id, status)
```

> 주의: `post_id`가 null이 될 때 유일 인덱스가 부분 인덱스라서 충돌하지 않음. `kind='user'` 중복은 `report_user`가 "열린 신고가 이미 있으면 그냥 끝" 으로 막음.
> 신고 보관 (RLS-6·SPEC-1, D6): 신고당한 사람이 탈퇴해도 신고 줄은 남고(닉네임·글 제목 스냅샷만, 이메일·녹음 없음. **탈퇴할 때 만 14세 미만이거나 보호자 동의가 철회된 회원은 닉네임 스냅샷도 비움** — 보호자 안내의 "7일 안에 지워요"와 맞게) 탈퇴 1년 뒤 `purge_all`이 지움(열린 신고여도). 처리한(`actioned`·`dismissed`) 신고는 처리 1년 뒤 지움. 예전 서버는 100·200을 다시 실행하면 `not null`·`cascade`가 풀림.

### A.3 private 도우미 함수

따로 적지 않으면 `stable security definer set search_path=''`.

| 함수 | 약속 |
|---|---|
| `private.setting(p_key text) returns text` | `private.settings` 읽기 |
| `private.version_accepted(p_current_key text, p_list_key text, v text) returns bool` | `v`가 비어 있지 않고, 지금 버전(`setting(p_current_key)`)이거나 목록 설정(`setting(p_list_key)`, 쉼표로 나눠 앞뒤 공백 정리)에 있으면 true (TERMS-1) |
| `private.terms_accepted(v text) returns bool` | `version_accepted('terms_version', 'terms_versions_accepted', v)`. **모든 약관 판단이 이것 하나** (`can_read`, `require_reader`, `my_sharing_status.terms_ok`, `register_member`, `accept_terms`) |
| `private.consent_accepted(v text) returns bool` | `version_accepted('consent_version', 'consent_versions_accepted', v)` (`create_guardian_consent`) |
| `private.minor_until_from(p_birth_ym text) returns date` (immutable) | `^\d{4}-(0[1-9]\|1[0-2])$` 아니면 null. 맞으면 `(to_date(p_birth_ym\|\|'-01','YYYY-MM-DD') + interval '14 years 1 month')::date`. 생일 달 내내 13세로 보는 보수적 계산 |
| `private.email_hash(p text) returns text` (immutable) | `encode(extensions.digest(convert_to(lower(btrim(p)),'UTF8'),'sha256'),'hex')` |
| `private.mask_email(p text) returns text` (immutable) | `'kim@gmail.com'` → `'k***@g***.com'` |
| `private.require_user() returns uuid` (plpgsql) | `auth.uid()`가 null이거나 `coalesce((auth.jwt()->>'is_anonymous')::boolean, false)`면 `not_signed_in` |
| `private.is_minor(u uuid) returns bool` | `member_status.minor_until > current_date` |
| `private.is_active(u uuid) returns bool` | `member_status` 있음 AND (`suspended_until` null 또는 ≤ now()) AND (`minor_until` null 또는 ≤ current_date, 또는 `withdrawn_at` null인 `guardian_consents` 있음) AND **`withdrawn_at`이 채워진 `guardian_consents`가 없음** (WD-1: 한 번 철회되면 만 14세가 지나도 멈춤. 다시 쓰려면 운영자가 그 동의 줄을 지우거나 계정 삭제, `store/CHECKLIST.md` 8-6) |
| `private.can_read(u uuid) returns bool` | `is_active(u)` AND `terms_accepted(terms_version)` AND 프로필 있음 |
| `private.require_reader() returns uuid` (plpgsql, 잠금 없음) | `require_user` 후 처음 실패하는 것을 이 순서로: `not_registered`, `consent_withdrawn`(살아 있는 동의 없는 미성년 **또는** 철회된 동의가 있음), `suspended`, `terms_outdated`(`terms_accepted` 아님), `no_profile` |
| `private.require_writer() returns uuid` (plpgsql, volatile) | 먼저 내 `auth.users` 줄 `FOR KEY SHARE`(잠금 순서 ⓪, RACE-1), 그다음 `select … from private.member_status where user_id = me for update` (없으면 `not_registered`), 그다음 `require_reader`와 같은 검사 |
| `private.take_rate(p_user uuid, p_action text, p_max int, p_window interval) returns boolean` (volatile) | 먼저 `pg_advisory_xact_lock(hashtextextended(p_user::text\|\|':'\|\|p_action, 0))`. 창 안 개수 ≥ p_max면 false(아무것도 안 넣음), 아니면 기록 넣고 true |
| `private.lock_pair(a uuid, b uuid) returns void` (volatile) | `pg_advisory_xact_lock(hashtextextended(least(a,b)::text\|\|greatest(a,b)::text, 0))` |
| `private.norm_text(p text) returns text` (plpgsql) | 금칙어 비교용 다듬기 (RLS-3·FILT-1): NFKC(전각 → 반각, 따로 쓴 한글 자모 → 한 글자) → `lower` → 기호·문장부호·빈칸·결합 부호·안 보이는 글자·이모지 구역을 뺌 → 다시 NFKC. **모든 나라 글자(한글·키릴·가나·한자·태국·데바나가리 등)와 숫자는 남김**. `[:alnum:]` 대신 뺄 글자 구역을 직접 적어 서버 언어 설정과 상관없게 함. NFKC는 DB가 UTF8일 때만 (`getdatabaseencoding()`) |
| `private.norm_words(p text) returns text` (plpgsql) | 낱말 단위로 견주는 다듬기: NFKC → `lower` → 안 보이는 글자·결합 부호는 빼고 기호·숫자는 빈칸 하나로 → 한 글자씩 띄어 쓴 것은 다시 붙임(`f u c k` → `fuck`) → 다시 NFKC |
| `private.find_banned(p text) returns table (term, how)` (plpgsql) | 문장에 걸리는 금칙어. `allow` 말을 먼저 빼고 `part`·`word`는 `norm_words`로, `loose`는 `norm_text`로 비교. 운영자가 왜 막혔는지 볼 때도 씀 |
| `private.check_text(p text, p_strict boolean) returns void` (plpgsql) | 먼저 NFKC(UTF8일 때). **어느 칸이든**: 안 보이는 글자·글 방향 바꾸는 글자·빈칸처럼 보이는 글자(U+00AD, U+034F, U+061C, U+115F·1160, U+17B4·17B5, U+180B–180F, U+200B–200F, U+202A–202E, U+2060–206F, U+2800, U+3164, U+FEFF, U+FFA0, U+FFF0–FFFC, 태그 글자 등 — 정확한 목록은 100 파일)와, 맨 앞·빈칸 뒤에 있거나 이어진 모양 고르기 글자(U+FE00–FE0F) → `text_not_allowed`. 글자는 있는데 보이는 글자가 하나도 없으면 `invalid_input`. `private.find_banned(s)`에 하나라도 나오면 `text_not_allowed`. **`p_strict`면** 다른 나라 숫자(٠, ०, ๐ …)·동그라미 숫자(➀ ⓵ …)를 0–9로, 고리점(。)을 점으로 바꾸고 숫자에 덧붙은 모양 글자를 뺀 뒤, 아래 중 하나라도 맞으면 `text_not_allowed` — **주소** `(?i)(https?://\|www\.\|[a-z0-9-]+\.(com\|net\|org\|kr\|io\|ly\|me\|gg\|xyz\|link)(?![a-z0-9À-ɏ]))` (뒤에 한글·가나가 붙은 `naver.com에서`도 걸림. `\y`는 한글도 낱말로 봐서 안 씀), **이메일** `[^\s@]+@[^\s@]+\.[a-z]{2,}`, **휴대폰**: 바로 앞이 숫자가 아닌 `01[016789]` + 3–4자리 + 4자리(사이에 빈칸·기호·그림글자·줄 모양 글자를 몇 개 끼워도), `010`을 두 자리씩 네 번 띄운 것(`010-12-34-56-78`), `+82`·`0082` 뒤의 휴대폰 번호, 앞에 +가 없는 `82` 뒤의 `10` 번호만. `BWV 1010 1011 1012`, ISBN, `BPM 82-10-100-1000`은 통과. **`\b` 금지** (PG에서는 백스페이스) |
| `private.valid_details(p_type text, d jsonb) returns boolean` (immutable) | `{}`는 **모든 종류에서 허용**. 그 밖에는 종류별 허용 키의 부분집합: 교재 {book, bookPart}; 앨범 {artist, album}; 곡 {artist, album, song}; 릭 {lickFrom} + (lickFrom='교재'면 book, bookPart / '곡'이면 artist, song) — 릭에서 다른 키가 있으면 lickFrom 필수; 기타 {}만. 값은 전부 1–100자 문자열. `lickFrom`은 '교재' 또는 '곡' |
| `private.are_friends(a uuid, b uuid) returns bool` | `least`/`greatest`로 `friendships` 조회 |
| `private.blocked_between(a uuid, b uuid) returns bool` | 양방향 |
| `private.in_team(u uuid, t uuid) returns bool` | 팀원인지 |
| `private.can_view_post_as(p public.posts, viewer uuid) returns bool` (파일 200) | 아래 규칙 |
| `private.can_view_audio(p_name text) returns bool` | `exists(select 1 from public.posts p where p.audio_path = p_name and private.can_view_post_as(p, auth.uid()))`. **authenticated 실행 허용** |
| `private.can_attach_audio(p_name text) returns bool` | `audio_path = p_name`, `author_id = auth.uid()`, `status='uploading'`, `created_at > now() - interval '24 hours'`인 글이 있고 `is_active(auth.uid())`. **authenticated 실행 허용** |
| `private.hand_over_team(p_team uuid, p_user uuid) returns void` (plpgsql, 파일 200) | `teams` 줄 `FOR UPDATE`. `owner_id <> p_user`면 아무것도 안 함. 다른 팀원 중 `joined_at, user_id` 가장 빠른 사람을 `auth.users`와 이어서 고르고 그 계정 줄을 `for key share of u`(건너뛰지 않고 기다림, RACE-2) → `owner_id`. 그 사람이 막 탈퇴 중이면 탈퇴가 끝난 뒤 다음 사람. 없으면 팀 삭제 |
| `private.hand_over_teams(p_user uuid) returns void` (plpgsql, 파일 200) | `p_user`가 팀장인 팀마다 `hand_over_team` |

**보는 규칙** (유일한 규칙. 저장소, 피드, 반응 트리거, 신고가 모두 이것만 씀)

```sql
select viewer is not null and (
  p.author_id = viewer
  or ( p.status = 'ready' and p.hidden_at is null
   and private.can_read(viewer) and private.is_active(p.author_id)
   and not private.blocked_between(viewer, p.author_id)
   and not exists (select 1 from public.reports r where r.reporter_id = viewer and r.post_id = p.id)
   and case p.visibility
         when 'public'  then true
         when 'friends' then private.are_friends(viewer, p.author_id)
         when 'team'    then p.team_id is not null and private.in_team(viewer, p.team_id)
                             and private.in_team(p.author_id, p.team_id)
         else false end))
```

### A.4 프로필 (파일 100)

- `private.profiles_guard()` 트리거: `BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW`.
  - `new.id`의 `member_status`가 없으면 `not_registered`.
  - **본인이** 만들거나 닉네임·악기를 바꿀 때(`auth.uid() = new.id`): 읽기 게이트와 같은 순서로 `consent_withdrawn` → `suspended` (RLS-4·SR-04). 운영자(postgres, `auth.uid()` 없음)는 통과.
  - 닉네임: **만들 때와 바꿀 때만** 검사 (예전 닉네임 때문에 악기 고치기가 막히지 않게). 형식(`^[가-힣A-Za-z0-9_]{2,12}$`)에 맞으면 밑줄을 뺀 값으로 `check_text(…, true)` (금칙어 + 전화번호·링크·이메일 → `0101234_5678`도 걸림, SR-12·RLS-9). 형식이 틀리면 `check_text(new.nickname, false)`만 하고 형식 오류는 000의 표 검사(23514)가 알림.
  - 악기: 만들 때와 바꿀 때만. 제어 문자면 `invalid_input`, 아니면 `check_text(new.instrument, true)`.
- `drop trigger if exists profiles_guard on public.profiles; create trigger …`
- 000의 insert·update 정책은 그대로 둠 (트리거가 대신 막으니 000을 다시 실행해도 안전).
- **보기 정책도 100에서 다시 (DEPLOY-2·OFF-1)**: `drop policy if exists "로그인한 사람은 프로필을 볼 수 있음"` + `drop policy if exists "내 프로필만 볼 수 있음"` → `create policy "내 프로필만 볼 수 있음" … for select to authenticated using ((select auth.uid()) = id)`. 1.0 서버에서 000을 다시 안 돌려도 남의 프로필이 안 보임 (`run.sh`의 1.0 올리기 단계가 검사).
- 1.0 앱은 계정 창을 숨기고 있어서(`SHARING_ENABLED`) 이 트리거의 영향이 없음.

### A.5 권한 정리 (파일 300 맨 끝, "마지막 권한 정리")

```sql
revoke create on schema public from public, anon, authenticated;
revoke all on all tables in schema public from anon;
-- 1.1 새 public 표 각각: revoke all … from anon, authenticated  (grant 없음)
-- profiles는 authenticated에 select, insert, update 유지
revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema public  from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function <§A.7 허용 목록 39개, 정확한 인자 모양> to authenticated;
grant execute on function private.can_view_audio(text), private.can_attach_audio(text) to authenticated;
-- supabase_realtime 발행에 아무 표도 넣지 않음
```

### A.6 저장소 (파일 200)

```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recordings','recordings', false, 16777216,       -- 16MiB (15분 × 128kbps ≈ 14.4MB, D10)
        array['audio/mp4','audio/x-m4a','audio/m4a','audio/aac','audio/webm'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists recordings_insert on storage.objects;
create policy recordings_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'recordings'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and private.can_attach_audio(name));
drop policy if exists recordings_select on storage.objects;
create policy recordings_select on storage.objects for select to authenticated
  using (bucket_id = 'recordings'
         and ((storage.foldername(name))[1] = (select auth.uid())::text or private.can_view_audio(name)));
drop policy if exists recordings_delete on storage.objects;
create policy recordings_delete on storage.objects for delete to authenticated
  using (bucket_id = 'recordings' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- UPDATE 정책 없음 (덮어쓰기·이동·녹음 바꿔치기 불가)
```

- 어떤 마이그레이션·함수·트리거도 `storage.objects`에 `DELETE`를 하지 않음.
- `finish_post`, `my_orphan_files`, 운영 뷰는 definer(postgres)로 `storage.objects`를 읽음. 호스팅에서 postgres가 RLS를 우회하지 못하면 대비책: `create policy recordings_owner_read on storage.objects for select to postgres using (bucket_id='recordings')` (CHECKLIST 확인 항목. 그때는 01 테스트의 정책 목록에 추가).

### A.7 RPC 목록

전부 `public`, `security definer`, `set search_path=''`, authenticated만 실행.

**게이트 기호**
- **U** = `require_user`
- **R** = `require_reader`
- **W** = `require_writer` (내 줄 잠금 + 모든 검사)
- **+pair** = 게이트 다음 `take_rate`(있으면) → `lock_pair(me, 상대)`

떠나는 행동은 W로 막지 않음: 글·계정 지우기, 요청 거절·취소, 친구 끊기, 팀 나가기, 차단·차단 풀기, 반응 지우기.

**가입과 동의 (파일 100)**

| 모양 | 게이트 | 동작 | 돌려줌 |
|---|---|---|---|
| `register_member(p_terms_version text, p_consent_token text default null)` | U | 내 `auth.users.email`이 null이면 `not_signed_in`. `not terms_accepted(p_terms_version)`(지금 버전도 목록에도 없음): **`app_outdated`** (TERMS-1). member_status 있으면 `already_registered`. 토큰 null → `minor_until=null`로 넣음. 토큰 있으면: `setting('minors_enabled') <> 'on'`이면 `minors_closed`; `extensions.digest(convert_to(p_consent_token,'UTF8'),'sha256')`로 **FOR UPDATE** 조회; 없음·만료면 `consent_invalid`; `guardian_id = me`이거나 `email_hash(내 이메일) = token.guardian_email_hash`면 `guardian_same_email`(토큰은 남음 → 아이가 로그아웃하고 자기 이메일로 다시 하면 됨, E2E-2); 아니면 member_status(토큰의 `minor_until`) + guardian_consents(해시·가린 이메일·버전 복사) 넣고 토큰 삭제. 그다음 `delete from auth.users u where u.id = token.guardian_id and u.id <> me and u.raw_user_meta_data->>'guardian_only' = 'true'` — 그 사람에게 member_status도 프로필도 없을 때만. 지우기 전에 그 계정 줄을 먼저 잠그고 확인(보호자도 바로 그 순간 가입 중이면 기다렸다가 안 지움, VB-1). 바로 그 순간 내 계정이 지워졌으면(탈퇴·매일 정리) `not_signed_in` | `void` |
| `accept_terms(p_version text)` | U | 내 줄 FOR UPDATE. 줄 없음 `not_registered`, `not terms_accepted(p_version)`이면 **`app_outdated`**, 아니면 버전·시각 갱신 | `void` |
| `create_guardian_consent(p_child_birth_ym text, p_consent_version text)` | U (보호자 세션) | `minors_enabled <> 'on'`: `minors_closed`. `not consent_accepted(버전)`: **`app_outdated`** (예전엔 `invalid_input`). `mu := minor_until_from(...)`; null 또는 1900년 이전·아직 안 온 달 `invalid_input`; `mu <= current_date`면 `not_minor`. 호출자가 `minor_until > current_date`인 회원이면 `guardian_is_minor`. 호출자 이메일 null이면 `invalid_input`. `take_rate(me,'guardian',5,'1 day')` false면 `rate_limited`. **만료된 토큰을 여기서도 지움** (매일 정리를 기다리지 않게, RET-1·D11. 잡혀 있는 토큰은 건너뜀 `skip locked`). 토큰 = `encode(extensions.gen_random_bytes(24),'hex')`, `expires_at = now() + interval '30 minutes'`로 해시 저장 | `text` (토큰, 한 번만) |
| `my_sharing_status()` | U | `terms_ok = terms_accepted(내 버전)`. `consent_ok = (미성년 아님 또는 살아 있는 동의) and 철회된 동의 없음` (WD-1: 만 14세가 지나도 철회면 false). `current_terms`는 서버의 지금 버전 (앱이 자기 버전보다 새것이면 `update_app`) | `jsonb`: `registered bool, minor bool, minor_until text\|null ('YYYY-MM-DD'), terms_ok bool, current_terms text, has_profile bool, suspended_until text\|null (ISO), consent_ok bool, guardian_email_masked text\|null` |

**글 (파일 200)**

| 모양 | 게이트 | 동작 | 돌려줌 |
|---|---|---|---|
| `create_post(p_client_goal_id text, p_title text, p_goal_type text, p_details jsonb, p_instrument text, p_practice_date date, p_visibility text, p_team_id uuid, p_audio_ext text, p_duration_sec int, p_replace boolean default false)` (11개 인자. 예전 10개 인자 함수는 지움 — 둘 다 있으면 PostgREST가 못 고름) | W | 1) 내 `uploading` 글 중 24시간 지난 것 삭제. 2) 검사 — `invalid_input`: 다듬은 제목 1–60자 밖·제어 문자, goal_type, `valid_details`, 상세 값에 제어 문자(줄바꿈·탭 등)·빈칸만(A-4), 다듬은 악기 1–20자 밖·제어 문자, practice_date가 `[current_date-366, current_date+1]` 밖, ext가 m4a·webm 아님, duration이 null 아닌데 1–900 밖(**null은 허용**: 길이를 모르는 1.0 녹음), visibility가 friends·team·public 아님, team이 아닌데 `p_team_id` 있음. team인데 팀 null: `team_required`. 팀원 아님(그 순간 팀이 지워진 것도, FK 대신): `not_team_member`. 미성년 + public: `minor_public_not_allowed`. `check_text(title,true)`, `check_text(악기,true)`(RLS-3), 상세 값마다 `check_text(value,true)`. 3) 같은 목표의 `ready` 글을 FOR UPDATE: 있는데 `p_replace`가 아니면 `already_shared`; `p_replace`면 그 id를 `v_old`로 기억(옛 글은 그대로 보임). 같은 목표의 `uploading` 초안을 FOR UPDATE: ext 같으면 **제목·종류·상세·악기·날짜·길이·범위·팀·`replaces_post_id=v_old`를 새 값으로 고치고** 그 id·path 돌려줌(횟수 안 씀, 경로도 같음); ext 다르면 삭제하고 계속. 4) **글이 없는 내 파일**(`recordings/<me>/…` 중 `audio_path`가 어느 글에도 없는 것)이 20개 이상이면 `rate_limited` (횟수를 쓰기 전에 검사 → 앱이 `my_orphan_files`로 지우고 1번 다시, RLS-7·C5). 5) `take_rate(me,'post',10,'1 day')` false: `rate_limited`. 6) 내 글(바꿀 `v_old`는 빼고) 200개 이상: `too_many_posts`. 7) `v_id := gen_random_uuid()`, `audio_path := me::text\|\|'/'\|\|v_id::text\|\|'.'\|\|ext`, `replaces_post_id = v_old`로 넣기 | `table(post_id uuid, audio_path text)` (한 줄; supabase-js에서는 **배열** `data[0]`) |
| `finish_post(p_post_id uuid)` | W | 글 FOR UPDATE. 없음·남의 것 `not_found`. 이미 ready면 `null`로 끝(다시 불러도 안전). **바꾸기 초안**(`replaces_post_id` 있음)이면 그 ready 글(내 것, 같은 목표)을 지우고 그 `audio_path`를 기억 (반응은 cascade, 신고는 제목과 함께 남음. 이미 지워졌으면 그냥 넘어감). 같은 목표에 다른 ready 글이 아직 있으면 `already_shared`. `storage.objects`(`bucket_id='recordings' and name=audio_path`) 없으면 `upload_missing`. size가 1–16777216(16MiB) 밖 또는 mime이 ext와 안 맞으면 `upload_invalid` (m4a: audio/mp4, audio/x-m4a, audio/m4a, audio/aac; webm: audio/webm; `;` 앞부분만 비교). 에러면 트랜잭션 전체가 취소되어 **옛 글은 그대로 남음**. 성공: `status='ready'`, `published_at=now()`, `audio_mime`, `audio_bytes`, `replaces_post_id=null`. 예전 `void` 함수가 있으면 지우고 다시 만듦 | `text` — 지운 옛 글의 녹음 경로(앱이 그 파일을 지움). 바꾸기가 아니었거나, 옛 글이 이미 없었거나, 두 번째 부름이면 `null` |
| `my_post_for_goal(p_client_goal_id text)` | U | 이 계정이 이 목표로 만든 글: `ready`를 먼저, 없으면 `uploading` 초안 (ACCT-1·C2). 목표 id 모양이 틀리면 0줄. 한 기기에서 계정을 바꿨을 때 폰의 연결 기록을 다시 맞추는 데 씀 | `table(post_id uuid, status text, visibility text, team_id uuid)` (0 또는 1줄) |
| `update_post_audience(p_post_id uuid, p_visibility text, p_team_id uuid)` | W | 글쓴이만(아니면 `not_found`). `create_post`와 같은 범위·팀·미성년 검사 (그 순간 팀이 지워지면 `not_team_member`) | `void` |
| `delete_post(p_post_id uuid)` | U | 글쓴이만(아니면 `not_found`). 먼저 내 계정·`member_status` 줄을 잠금(쓰기와 같은 순서, 상태 검사는 안 함 → 정지 중에도 지울 수 있음). 줄 삭제(반응은 cascade, 신고는 post_id null). **지운 글이 `ready`면 같은 목표의 `uploading` 초안도 지움** — 올리던 중인 다른 기기의 바꾸기가 나중에 끝나 글이 다시 나타나지 않게 (E2E-11. 그 기기의 `finish_post`는 `not_found`) | `text` (audio_path; 앱이 파일 삭제) |
| `my_orphan_files()` | U | `recordings`에서 첫 폴더가 `me::text`이고 그 경로의 글이 없는 객체 이름. 100개까지 | `setof text` |
| `get_feed(p_scope text, p_team_id uuid default null, p_before_published text default null, p_before_id uuid default null, p_limit int default 20)` | R | 범위: `all`(볼 수 있는 ready 글 전부, 내 글 포함), `friends`(친구가 쓴 글), `team`(`visibility='team'`이고 팀 = `p_team_id`, null이면 내 모든 팀), `mine`(내 ready 글, **숨김 포함**). 모르는 범위 `invalid_input`. 내 글이 아닌 줄은 전부 `can_view_post_as(p, me)` 통과. **속도**: 네 갈래(내 글·남의 모두 공개·친구 글·팀 글)를 색인으로 모아 순서대로 `can_view_post_as`에 물어보고 limit개가 차면 멈춤 → 전체 글 수에 끌려가지 않음. 갈래 조건은 후보를 줄이는 것뿐이고 보여 줄지는 `can_view_post_as` 하나로만 정함 (⚠️ 보는 규칙을 **넓히면** 갈래도 같이 넓힐 것). 모양·결과는 그대로. 정렬 `(published_at desc, id desc)`. 커서: `(published_at, id) < (p_before_published::timestamptz, p_before_id)`. limit는 1..50으로 자름 | `table(id uuid, author_id uuid, nickname text, author_instrument text, title text, goal_type text, details jsonb, instrument text, practice_date date, visibility text, team_id uuid, team_name text, audio_path text, audio_ext text, duration_sec int, like_count int, dislike_count int /* is_mine 아니면 null */, my_reaction text /* 'like'\|'dislike'\|null */, is_mine boolean, hidden boolean, published_at text /* to_char(published_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') 고정폭 */)` |
| `my_post_stats(p_post_ids uuid[])` | U | 내 글만, id 200개까지(넘으면 `invalid_input`) | `table(post_id uuid, status text, visibility text, team_id uuid, like_count int, dislike_count int, hidden boolean)` |
| `set_reaction(p_post_id uuid, p_kind text)` | kind null: U, 아니면 W | null: 내 줄 삭제(절대 안 막음). 아니면: like·dislike 아니면 `invalid_input`; `take_rate(me,'react',300,'1 hour')` false면 `rate_limited`; `select kind … for update`: 같으면 아무것도 안 함, 있으면 `update set kind`, 없으면 `insert`. **ON CONFLICT 쓰지 않음.** 나머지는 트리거가 검사. 그 사이 글이 지워졌으면 `not_found` (FK 오류 23503이 앱에 보이지 않게) | `jsonb {like_count int, my_reaction text\|null, likes_given int, dislikes_used int}` |
| `my_reaction_stats()` | U | 내 현재 줄 개수 | `jsonb {likes_given int, dislikes_used int}` |

**반응 트리거** `private.reactions_guard()`: `BEFORE INSERT OR UPDATE ON public.reactions`, plpgsql, security definer.
1. UPDATE가 `post_id`나 `user_id`를 바꾸면 `invalid_input`.
2. `perform 1 from private.member_status where user_id = new.user_id for update`; 없으면 `not_registered`.
3. 글 읽기. 없거나 `can_view_post_as(post, new.user_id)` 아니면 `not_found`. 글쓴이 = 사용자면 `own_post`.
4. `private.lock_pair(new.user_id, post.author_id)` (차단과 순서 맞춤) 후 `blocked_between`이면 `not_found`.
5. `new.post_author_id := post.author_id`.
6. `new.kind='dislike'`이고 (INSERT 또는 `old.kind <> 'dislike'`)이면:
   - `user_id = new.user_id and post_id <> new.post_id`인 좋아요 L, 싫어요 D. `D + 1 > L / 10`(정수 나눗셈)이면 `dislike_not_allowed`.
   - `user_id = new.user_id and post_author_id = post.author_id and post_id <> new.post_id and kind='dislike' and updated_at > now() - interval '7 days'` 개수 ≥ 2면 `dislike_author_limit`.
7. `new.updated_at := now()`.

**친구**

| 모양 | 게이트 | 돌려줌 / 동작 |
|---|---|---|
| `send_friend_request(p_nickname text)` | R | `text`. **게이트 뒤로는 예외 없음.** 순서: `take_rate(me,'friend',20,'1 day')` false → `'limit'`. `lower(nickname) = lower(btrim(p_nickname))`이고 `is_active`인 프로필 없음 → `'not_found'`. 나 자신 → `'self'`. **상대만 미성년이고 나는 아님** → `'not_found'`. 내가 차단 → `'blocked_by_me'`. 상대가 나를 차단 → `'sent'`(아무것도 저장 안 함). `lock_pair(me, 상대)`. 이미 친구 → `'already_friends'`. 반대 요청 있음 → 친구 넣고 양쪽 요청 삭제 → `'accepted'`. 내 요청 이미 있음 → `'already_sent'`. 보낸 요청 50개 이상(**상대가 `is_active`인 요청만 셈**, SR-04) 또는 친구 500명 이상 → `'limit'`. 넣기 → `'sent'`. 그 순간 상대가 탈퇴했으면 `'not_found'` (외래 키 오류를 내보내지 않음, VB-3) |
| `respond_friend_request(p_from uuid, p_accept boolean)` | 수락 R+pair, 거절 U+pair | `p_from → me` 요청 없으면 `not_found`. 거절: 삭제. 수락: 양쪽 차단 중 하나라도 있거나 **보낸 사람이 `is_active` 아님(정지·동의 철회)**이면 친구 없이 요청만 삭제 (RLS-5·D7); 아니면 친구 넣기(`on conflict do nothing`) + 양쪽 요청 삭제. 그 순간 상대가 탈퇴했으면 `not_found` (VB-3). `void` |
| `cancel_friend_request(p_to uuid)` | U+pair | `void` |
| `remove_friend(p_user uuid)` | U+pair | `void` |
| `list_friends()` | U | `table(user_id uuid, nickname text, instrument text, state text /* 'friend'\|'incoming'\|'outgoing' */, since timestamptz)`, 차단 관계 제외, **`is_active` 아닌 사람 숨김** (D7. 줄은 지우지 않으니 풀리면 다시 보임) |

**팀** (팀을 바꾸는 함수는 전부 `teams` 줄 `FOR UPDATE` 먼저)

| 모양 | 게이트 | 돌려줌 / 동작 |
|---|---|---|
| `create_team(p_name text)` | W | 다듬은 이름 2–20자 아니면 `invalid_input`. `check_text(name,true)`. `take_rate(me,'team_create',3,'1 day')` false → `rate_limited`. 팀장인 팀 5개 이상 또는 소속 20개 이상 → `too_many_teams`. `extensions.gen_random_bytes`로 8글자 코드, unique_violation이면 다시. 팀 + 팀장 팀원 줄 넣기. `table(team_id uuid, invite_code text)` (배열 `data[0]`) |
| `join_team(p_code text)` | W (예외는 게이트에서만) | `jsonb {status, team_id, team_name}`. `take_rate(me,'team_join',10,'1 hour')` false → `'rate_limited'`. 대문자로, `[A-Z0-9]` 밖 글자 빼기. 8글자·알파벳 아님 또는 그런 팀 없음 → `'invalid'`. 팀 줄 잠금. **팀장이 나를 차단했으면 `'invalid'`** (없는 코드와 똑같이, SR-09). 이미 팀원 → `'already'`. 소속 20개 이상 → `'too_many_teams'`. 팀원 50명 이상 → `'full'`. 넣기 → `'joined'` |
| `leave_team(p_team_id uuid)` | U | 팀 줄 잠금. 팀원 아님 → `not_team_member`. 팀장이면 `hand_over_team(p_team_id, me)`. 그다음 내 줄 삭제(팀이 지워졌으면 이미 없음). `void` |
| `remove_team_member(p_team_id uuid, p_user_id uuid)` | U | 팀 줄 잠금. 팀장 아니면 `not_team_owner`. `p_user_id = me` 또는 null → `invalid_input`. 줄 삭제. **실제로 내보냈으면 초대 코드도 새로** (내보낸 사람이 아는 코드로 다시 못 들어오게, SR-08. 팀원들이 받은 옛 코드도 못 씀). `void` |
| `rotate_team_code(p_team_id uuid)` | U | 팀장만. `text` (새 코드) |
| `delete_team(p_team_id uuid)` | U | 팀장만. 팀 글은 FK로 `team_id` null. `void` |
| `list_my_teams()` | U | `table(team_id uuid, name text, role text /* owner_id = me ? 'owner' : 'member' */, member_count int /* 나 + is_active 팀원 (D7) */, invite_code text /* 팀장만, 아니면 null */, joined_at timestamptz)` |
| `list_team_members(p_team_id uuid)` | U | 팀원만(아니면 `not_team_member`). 숨김: 나를 차단한 사람, 내가 차단한 사람(**내가 팀장이면 보임** — 내보낼 수 있게, SR-09), `is_active` 아닌 사람(나는 늘 보임, D7). `table(user_id uuid, nickname text, instrument text, role text, joined_at timestamptz)` |

**안전**

| 모양 | 게이트 | 돌려줌 / 동작 |
|---|---|---|
| `block_user(p_user uuid)` | U | 나 자신 → `invalid_input`. `take_rate(me,'block',30,'1 day')` false → `rate_limited`. `lock_pair(me, p_user)`. `on conflict do nothing`으로 넣기. 대상 계정 없으면 `not_found`. 친구, 양방향 요청, **내가 그 사람 글에 남긴 반응만**(`user_id=me and post_author_id=p_user`) 삭제 (SR-07·D4. 그 사람이 내 글에 남긴 반응은 그대로 — 지우면 차단→통계→차단 풀기로 누가 싫어요를 눌렀는지 알아낼 수 있어서. 새 반응은 서로 못 남김). 팀 소속은 그대로. `void` |
| `unblock_user(p_user uuid)` | U | `void` |
| `list_blocked()` | U | `table(user_id uuid, nickname text, blocked_at timestamptz)` |
| `report_post(p_post_id uuid, p_reason text)` | R | 모르는 이유 → `invalid_input`. `take_rate(me,'report',20,'1 day')` false → `rate_limited`. **글쓴이의 `auth.users` 줄을 글 줄보다 먼저 KEY SHARE** (잠금 순서 ⓪, RACE-1). 글 FOR UPDATE. 없음(그 사이 지워진 것도) → `not_found`. 내 글 → `own_post`. 이미 신고함 → 그냥 끝. 안 보임 → `not_found`. `(kind='post', reporter_id, post_id, post_title=title, target_user_id=author, target_nickname=신고 당시 닉네임, reason)` 넣기(`on conflict do nothing`). 숨김 조건: `hidden_at is null and not review_locked` 이고 ① 열린 신고의 서로 다른 신고자 수 ≥ `setting('report_hide_threshold')::int` 또는 ② `reason='child_safety' and private.is_minor(author)` **이고 이 신고자가 7일 안에 이 글쓴이를 어린이 안전으로 신고한 적이 없음**(이번 글은 빼고, 사람 신고도 셈. SR-05·D3. 한 사람이 아이 글을 하나씩 다 숨기지 못하게) → `hidden_at=now()`, `hidden_reason='reports'`. `void` |
| `report_user(p_user uuid, p_reason text)` | R | 같은 이유 검사, 같은 `'report'` 횟수. 나 자신 → `invalid_input`. 상대가 없으면 `not_found`. 내가 이 사람에게 연 `kind='user'` 신고가 있으면 그냥 끝. `target_nickname`(신고 당시 닉네임)도 넣음. `void` |

**운영 (파일 000)**: `delete_my_account()` — U, `delete from auth.users where id = me`. 팀 넘기기·파일 주인 정리·신고 기록 표시는 A.9 트리거가 함.

**허용 목록 (authenticated에게 딱 이 39개)**
`register_member, accept_terms, create_guardian_consent, my_sharing_status, create_post, finish_post, my_post_for_goal, update_post_audience, delete_post, my_orphan_files, get_feed, my_post_stats, set_reaction, my_reaction_stats, send_friend_request, respond_friend_request, cancel_friend_request, remove_friend, list_friends, create_team, join_team, leave_team, remove_team_member, rotate_team_code, delete_team, list_my_teams, list_team_members, block_user, unblock_user, list_blocked, report_post, report_user, delete_my_account, start_avatar_photo, set_avatar, clear_avatar, my_avatar, get_avatars, report_avatar`

### A.8 에러 코드 (글자 그대로; B의 `SERVER_ERROR_CODES`와 같은 순서·같은 값)

`not_signed_in, not_registered, already_registered, terms_outdated, no_profile, suspended, consent_withdrawn, consent_invalid, guardian_same_email, guardian_is_minor, not_minor, invalid_input, text_not_allowed, rate_limited, not_found, own_post, dislike_not_allowed, dislike_author_limit, already_shared, too_many_posts, upload_missing, upload_invalid, minor_public_not_allowed, team_required, not_team_member, not_team_owner, too_many_teams, minors_closed, app_outdated, minor_photo_not_allowed` (30개)

- `app_outdated` (29번째, TERMS-1): 앱이 보낸 약관·동의서 버전을 서버가 더 이상 받지 않음 (`register_member`, `accept_terms`, `create_guardian_consent`). 앱은 이 코드를 한 번 들으면 그 실행 동안 계속 기억하고 `update_app` 단계로 감 (§B.4). 이미 가입한 사람의 읽기는 여전히 `terms_outdated`.

상태 문자열 (에러 아님)
- `send_friend_request`: `sent | accepted | already_friends | already_sent | not_found | self | blocked_by_me | limit`
- `join_team`: `joined | already | invalid | full | too_many_teams | rate_limited`

### A.9 운영: 계정 삭제 트리거, 정리, 운영 함수, 알림, cron (파일 300)

**`private.on_auth_user_delete()`** — `BEFORE DELETE ON auth.users FOR EACH ROW`, security definer, `returns old`.
- `private.hand_over_teams(old.id)`
- `update storage.objects set owner = null, owner_id = null where bucket_id in ('recordings', 'avatars') and owner = old.id` (예전 프로젝트의 `owner` FK 대비. UPDATE는 삭제 금지 장치에 안 걸림)
- **이 사람을 향한 신고**: `reports.target_deleted_at = now()`, `target_nickname`이 비어 있으면 지금 닉네임으로 채움 (RLS-6·D6). **단, 만 14세 미만이거나 보호자 동의가 철회된 회원이면 `target_nickname`을 비움** (보호자에게 약속한 삭제, DOCV-4). 그 뒤 FK `on delete set null`이 `target_user_id`를 비움 → 신고 기록은 닉네임(미성년·철회는 없음)과 글 제목(`post_title`)만 남은 채 1년 보관.
- 트리거는 `create or replace trigger` (300을 다시 실행해도 안전).
- 앱 탈퇴, 대시보드 삭제, 동의 철회 후 운영자 삭제, 보호자 임시 계정 삭제 모두 이 길을 지남.

**`private.purge_all() returns jsonb`** (지운 개수: `{drafts, guardian_tokens, rate_events, users, reports, audit_logs}`) — 맨 앞에서 탈퇴와 같은 전체 잠금을 잡음(§A.0). 지우는 것:
- 24시간 지난 `uploading` 글
- 만료된 `guardian_tokens` (`skip locked`)
- 2일 지난 `rate_events`
- member_status·프로필 없는 `auth.users` 중: `guardian_only`이면 1일 지난 것, 아니면 7일 지난 것. **`for update of u skip locked`** — 지금 막 가입 중이라 잠겨 있는 계정은 건너뛰고 다음 날 다시 봄 (RACE-1, 동시 실행 (l)). **고르기(잠그기)와 지우기를 두 문장으로** 나눠서, 잠근 뒤에 회원이 됐는지 다시 봄 → 가입됐다고 답한 계정이 지워지지 않음 (VB-1, (l2))
- **신고** (RLS-6·D6): ① 대상이 탈퇴했고(`target_user_id is null`) 탈퇴(없으면 신고) 뒤 1년 지난 것 ② 처리가 끝났고(`status <> 'open'`) 처리(없으면 신고) 뒤 1년 지난 것. 열린 신고와 대상이 살아 있는 신고는 남김.
- **로그인 기록** (LOG-1): `auth.audit_log_entries`가 있을 때만, 90일 지난 줄과 `actor_id`가 지운 계정인 줄. 표가 없거나 지우다 실패하면 `audit_logs: null`로 돌려주고 나머지 정리는 그대로 (조용히 건너뜀 → CHECKLIST 8-3에서 확인).

**운영 함수** (`private`, grant 없음, 운영자가 SQL Editor에서 postgres로 실행)
- 뷰 `private.mod_open_reports`: 신고 대상(글 id 또는 null), kind, 글쓴이 닉네임(**지금 닉네임, 탈퇴했으면 신고 당시 닉네임** `target_nickname`), 제목(`post_title`), audio_path, 신고자 수, 이유들, 가장 오래된 신고 시각, 글쓴이 미성년 여부, **`target_deleted_at`**(탈퇴 시각); 오래된 순. 탈퇴한 대상은 한 사람씩 따로 묶임
- `private.mod_hide_post(p_post uuid, p_hide boolean)`: 숨김 해제는 `review_locked=true`, `hidden_at` 비움, 열린 신고 `dismissed`; 숨김은 `hidden_reason='moderator'`, 신고 `actioned`. 녹음 파일은 그대로 둠(다시 보이게 할 수 있어서). 새 재생 주소는 바로 안 나가고, 이미 나간 주소는 최대 1시간 안에 끊김
- `private.mod_delete_post(p_post uuid) returns text`: 경로를 돌려줌 (운영자가 Storage 화면에서 파일 삭제)
- `private.mod_suspend(p_user uuid, p_until timestamptz, p_reason text)`
- `private.mod_withdraw_consent(p_guardian_email text) returns table(child_id uuid, files text[])`: 그 해시의 자녀 전부 `withdrawn_at` 설정, 자녀별 `recordings/{child_id}/` 파일 이름 목록을 돌려줌 (프로필 사진이 있으면 앞에 `avatars/`가 붙음). 철회 순간부터 아이 글·프로필은 남에게 안 보이고 쓰기·읽기 막힘 (WD-1: 만 14세가 지나도 철회 기록이 있는 동안 계속). 절차(CHECKLIST 8-6): **파일 삭제**(RLS-2: 서명 링크는 시간이 지나면 끊기지만 파일 자체는 운영자가 지워야 함) → `delete from auth.users where id = …` (7일 안)
- `private.mod_add_banned_term(p_term text, p_how text default 'loose')`: 비교와 같은 모양으로 다듬어 넣음. 이미 있으면 방법만 바꿈 (`'off'` = 끄기). `loose`는 2–30자, 나머지는 1–30자(영어 한 글자는 안 됨), 방법이 다섯 가지가 아니면 `invalid_input`
- 뷰 `private.mod_orphan_files`: 1일 지난, 글 없는 `recordings` 객체와 아무도 안 쓰는 `avatars` 객체 (어느 버킷인지는 `bucket_id` 열)

- `private.mod_close_report(p_report bigint, p_actioned boolean) returns int`: 숨기거나 지울 것이 없는 줄(사람 신고, 이미 지운 글, 신고 뒤에 바뀐 이모지·사진)을 닫음. `p_report` = 뷰의 `report_id`(맨 끝 열, 묶인 신고 중 가장 최근 번호). 뷰의 한 줄에 묶인 신고가 같이 닫히고 그 개수를 돌려줌. 목록을 본 뒤에 들어온 신고(더 큰 번호)는 안 닫고 목록에 남김. 글이나 신고당한 그 그림이 아직 있거나, 그림이 바뀌었어도 자동 숨김이 남아 있으면 거절(숨김 상태까지 같이 정리해야 해서 `mod_hide_post`·`mod_hide_avatar`로)

**신고 알림** (켜는 법 = `supabase/enable-alerts.sql`, CHECKLIST 8-2의 4번)
- `private.send_operator_alert(p_text text) returns bigint`: `net.http_post`(pg_net)와 `vault.decrypted_secrets`가 둘 다 있고 비밀 `report_webhook_url`이 `https://`로 시작할 때만 `{"content": …}`를 보냄(5초 기다림). 앞뒤 빈칸·줄바꿈은 떼어 내고, `User-Agent`는 Discord가 정한 모양(`DiscordBot (주소, 버전)`)으로. 못 보내거나 오류가 나면 `null` → 부른 쪽은 멈추지 않음. pg_net은 저장이 끝난(commit) 뒤에 보내고, 결과는 `net._http_response`에 6시간만 남음(점검표가 읽음)
- `private.notify_new_report()`: `AFTER INSERT ON public.reports`. 종류와 이유의 한국어 이름만 보냄(앱의 `REPORT_REASONS`와 같은지 `src/sharing.test.ts`가 비교). `child_safety`는 🚨 "지금 바로". 신고가 몰리면 최근 10분에 5번까지만 하나씩, 6번째는 "한꺼번에 많이" 한 줄, 그 뒤로는 조용히(Discord가 막으면 진짜 급한 알림까지 사라지므로). `child_safety`는 따로 셈. 신고는 모두 저장됨. **제목·닉네임·이메일·번호는 넣지 않음**
- `private.remind_open_reports()`: `mod_open_reports`의 줄 수와 가장 오래된 신고가 몇 시간 전인지. 24시간이 지났으면 경고 한 줄, `child_safety`가 섞여 있으면 맨 앞에 🚨와 줄 수. 열린 신고가 없으면 안 보냄 (처음 알림은 한 번뿐이라, 못 받았거나 잊었을 때를 위해)
- 웹훅 주소는 Vault에만. SQL 결과·점검표에는 "맞음/이상함"만 나옴

**cron** (pg_cron이 켜져 있을 때만)
```sql
perform cron.schedule('pp-purge-daily', '23 18 * * *', 'select private.purge_all()');                 -- 한국 시간 새벽 3시 23분
perform cron.schedule('pp-remind-reports', '0 0,12 * * *', 'select private.remind_open_reports()');   -- 한국 시간 아침 9시, 밤 9시
```

### A.9-2 프로필 이모지·사진 (파일 200 ⑧-2, 2026-12-26)

닉네임 옆 그림. 사용자 결정: 보이는 범위는 **나만 / 우리팀만 / 모두**.
- **나만은 서버에 없음** (기기의 AsyncStorage에만, 키에 회원 번호). 서버 `audience`는 `team`·`all` 둘뿐. `team` = 나와 팀을 하나라도 같이 하는 사람, `all` = 응원을 쓸 수 있는 사람 모두(차단 제외)
- **이모지는 정해진 100개만** (`private.avatar_emoji_ok` = 앱의 `AVATAR_EMOJI`, `src/avatar.test.ts`가 비교). 놀리는 뜻의 이모지와 옛 폰에서 안 보이는 이모지를 막으려고
- **사진**: 앱이 가운데를 네모로 잘라 256×256 JPEG로 다시 저장(찍은 장소가 빠짐) → `avatars` 버킷(비공개, 200KB, JPEG만). UPDATE 정책 없음
- **만 14세 미만**: 이모지는 `team`까지(`minor_public_not_allowed`), 사진은 서버에 못 올림(`minor_photo_not_allowed`, 저장소 정책도 막음)
- 보는 규칙은 `private.can_see_avatar_as` 하나뿐 (목록·사진 파일·신고가 모두 이것을 씀)

| 모양 | 게이트 | 동작 |
|---|---|---|
| `start_avatar_photo()` | W | 올릴 경로 `<내 id>/<무작위>.jpg`를 줌 (1시간 동안만). 하루 20번 |
| `set_avatar(p_emoji, p_photo_path, p_audience)` | W | 둘 중 하나만. 사진은 방금 올린 것이나 지금 쓰는 것만(크기·종류 검사). 같은 것이면 범위만 바뀜. 하루 100번. 옛 파일은 앱이 지움 |
| `clear_avatar()` | U | 서버에서 내림 (정지 중에도 됨). 숨겨진 상태는 남음 |
| `my_avatar()` | U | 내 것 + 숨겨졌는지 |
| `get_avatars(p_user_ids)` | U | 100명까지, 내가 볼 수 있는 것만 |
| `report_avatar(p_user, p_reason)` | R | 신고한 사람에게는 바로 안 보임. 서로 다른 3명이면 숨김, 사진을 `child_safety`로 신고하면 1번에 숨김(한 사람이 하루 한 번). 숨겨지면 새로 골라도 계속 숨김 → 운영자만 풂 |

운영: `private.mod_hide_avatar(사용자, true/false)`, `private.mod_delete_avatar(사용자)` (사진이면 지울 파일 경로를 돌려줌). `mod_open_reports`의 `kind='avatar'` 줄: `title`은 신고 당시 것, `avatar_now`는 지금 것.
앱: `src/avatar/` (규칙 `avatar.ts`, 서버 `api.ts`, 사진 고르기 `pickPhoto.ts`, 나눠 주기 `AvatarProvider.tsx`), 화면 `Avatar.tsx`·`AvatarEditor.tsx`.

### A.10 시험 장치

**`supabase/tests/run.sh`** (`set -euo pipefail`, 명령 하나: `bash supabase/tests/run.sh`)
- 프로그램 위치: `/usr/lib/postgresql/16/bin`, 없으면 `$(pg_config --bindir)`. **둘 다 없으면** `⏭ Postgres 16 없음 — 리눅스 컨테이너에서 실행하세요` 출력 후 `exit 2`.
- `D=$(mktemp -d /tmp/pp-sqltest.XXXXXX)` (`/tmp` 사용: root 소유 700 폴더 아래에선 postgres로 initdb 실패).
- root로 실행 중이면 `chown postgres "$D"`, `initdb`·`pg_ctl`·`psql`은 `runuser -u postgres --`로.
- `initdb -A trust`. 시작 옵션 `-o "-k $D -p 54329 -c listen_addresses=''"`.
- `trap`이 서버 중지 + `rm -rf "$D"`.
- **SQL은 전부 표준입력으로** (`psql -X -q -v ON_ERROR_STOP=1 -h "$D" -p 54329 -U postgres -d postgres < file`) — postgres 사용자가 저장소를 읽을 필요 없음.
- 순서:
  1. `mock_supabase.sql`
  2. `../migrations/*.sql` 정렬 순서대로 (000 포함)
  3. 같은 마이그레이션 **한 번 더** (여러 번 실행 안전 증명)
  4. **000만 한 번 더** (000 단독 재실행 후에도 1.1 보안이 유지되는지; 이후 테스트가 이 상태를 검사)
  5. `helpers.sql`
  6. 여기까지 만든 DB를 복사해 **다섯 묶음을 동시에** 실행 (출력은 묶음별로 모아 차례로 보여 줌. 하나라도 실패하면 종료 코드 1)
     - `sql`: **100만 한 번 더 → `01_catalog`**, **200만 한 번 더 → `01_catalog`** (파일마다 혼자서도 권한이 맞는지, DEPLOY-1) → `sql/[0-9][0-9]_*.sql` 각각
     - `slow`: 오래 걸리는 `15_review_fixes_c.sql`
     - `conc`: `bash concurrency.sh "$D"`
     - `upgrade` — **1.0 서버에서 올리기**: 별도 DB `pp_old`에 가짜 Supabase → 1.0 때의 000(`fixtures/profiles_1.0.sql`) → 1.0 회원 2명 → 100·200·300만 (000 다시 실행 안 함). 프로필 정책·트리거·기존 회원이 맞는지 확인 (UPG-1)
     - `hosted` — **호스팅 흉내**: `fixtures/hosted.sql`로 `auth`·`storage` 표의 주인을 따로 두고, 슈퍼유저가 아닌 `pp_dash`로 마이그레이션을 두 번 실행 → 01·02·04·09·10·11 테스트 (슈퍼유저만 되는 문장이 들어가면 여기서 실패, HOSTED-1)
- 선택 (환경 변수):
  - `PGTEST_PORT=포트` (기본 54329. 여러 개를 동시에 돌릴 때)
  - `PGTEST_PERF=1`: `perf/*.sql` (글 3만 개 피드 시간, PERF-1). 오래 걸려서 기본 실행에는 없음
  - `PGTEST_EXTRA=폴더`: 그 폴더의 `*.sql`을 이름 순서로 더 실행. `PGTEST_ONLY_EXTRA=1`이면 기본 테스트는 건너뜀
- 끝에 `✅ SQL 테스트 통과`, exit 0. 실패는 0이 아닌 값.

**`mock_supabase.sql`** (주석에 실제와 다른 점 적기)
- 역할 `anon`, `authenticated`, `service_role` (nologin; `service_role`은 bypassrls), `authenticator` (login noinherit, 셋의 멤버).
- `grant usage on schema public to anon, authenticated, service_role`; `grant create on schema public to anon, authenticated` (실제보다 느슨하게 해서 파일 300의 revoke를 검사).
- **Supabase 기본 권한 흉내** (revoke 빠뜨리면 잡히게): `alter default privileges for role postgres in schema public grant all on tables, sequences, functions to anon, authenticated, service_role`.
- `auth` 스키마:
  - `auth.users(id uuid pk default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}', is_anonymous boolean not null default false, created_at timestamptz default now())`
  - `auth.uid()` = `nullif(coalesce(current_setting('request.jwt.claim.sub',true), current_setting('request.jwt.claims',true)::jsonb->>'sub'),'')::uuid`
  - `auth.role()`, `auth.jwt()` (`coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb`)
  - 세 역할에 `auth` usage
- `extensions` 스키마.
- `storage` 스키마:
  - `buckets(id text pk, name text unique, owner uuid, public bool default false, file_size_limit bigint, allowed_mime_types text[], created_at, updated_at)`
  - `objects(id uuid pk default gen_random_uuid(), bucket_id text references storage.buckets, name text, owner uuid, owner_id text, created_at timestamptz default now(), updated_at, last_accessed_at, metadata jsonb, user_metadata jsonb, version text, unique(bucket_id,name))` — **auth.users FK 없음**
  - objects에 RLS, `grant all on storage.objects to anon, authenticated, service_role`
  - `storage.foldername(text) returns text[]` (마지막 빼고 전부), `storage.filename`, `storage.extension`
  - objects·buckets에 문장 단위 BEFORE DELETE 트리거 `protect_delete`: `current_setting('storage.allow_delete_query', true) = 'true'`가 아니면 `direct deletion from storage tables is not allowed`
- `storage_mock` 스키마 (invoker 함수, anon·authenticated에 실행 허용):
  - `upload(p_bucket text, p_path text, p_mime text, p_size bigint, p_upsert boolean default false)`: 크기 초과 `storage_413`, 허용 안 된 mime `storage_415`. `owner = auth.uid()`, `owner_id = auth.uid()::text`, `metadata = {size, mimetype, eTag: md5(p_path||p_size)}`로 넣기. upsert면 `on conflict (bucket_id,name) do update` — UPDATE 정책이 없어서 실패해야 함.
  - `can_sign(p_bucket, p_path) returns bool`: RLS 아래 `exists`.
  - `remove(p_bucket, p_paths text[]) returns int`: 플래그를 local로 켜고 RLS 아래 삭제, 개수 반환.
  - `list(p_bucket, p_prefix) returns setof text`.
- `auth.audit_log_entries(instance_id, id, payload json, created_at, ip_address)` — 꼭 필요한 열만 (purge_all의 로그인 기록 정리 시험용).
- pg_cron, pg_net, vault 없음 (조건부 코드가 건너뜀).

**`helpers.sql`** (스키마 `test`, invoker 함수, anon·authenticated에 usage·execute)
- `test.user(name text) returns uuid`: 없으면 id `md5(name)::uuid`, 이메일 `name@example.com`으로 `auth.users` 만듦.
- `test.member(name text, minor_until date default null) returns uuid`: 관리자로 user, member_status(현재 약관), 프로필(닉네임 = name, 악기 '드럼'). 미성년이면 guardian_consents도.
- `test.login(name text)`: `set_config('request.jwt.claims', json_build_object('sub', md5(name)::uuid, 'role','authenticated')::text, true)` 후 `execute 'set local role authenticated'`.
- `test.login_anon_user(name text)`: 위와 같지만 claims에 `'is_anonymous', true`.
- `test.anon()`, `test.admin()` (`reset role` + claims 비우기).
- `test.ok(cond boolean, label text)`: false면 `FAIL: label`.
- `test.throws(sql text, msg text, label text)`: 하위 블록에서 실행; 에러가 없거나 메시지가 다르면 실패.
- `test.post(author text, vis text, team uuid default null) returns uuid`: 로그인 → `create_post` → `storage_mock.upload`(`audio/mp4`, 1000바이트) → `finish_post`.

테스트 파일은 각각 `begin; … rollback;`.

**필수 테스트** (각 항목 assertion 하나 이상)
1. **`01_catalog`**
   - public·private의 모든 표에 RLS.
   - anon: public·private에 표 권한 없음, 함수 실행 없음.
   - authenticated가 실행할 수 있는 public 함수 = 허용 목록 정확히(`touch_updated_at` 포함 그 밖 없음); private = 정확히 `can_view_audio(text)`, `can_attach_audio(text)`.
   - 트리거 함수(`prorettype = 'trigger'::regtype`) 중 1.1 것은 전부 `private`.
   - public·private의 모든 `prosecdef` 함수의 `proconfig`에 `search_path=""`.
   - `storage.objects` 정책 = 정확히 `recordings_insert`, `recordings_select`, `recordings_delete`, `avatars_insert`, `avatars_select`, `avatars_delete`.
   - authenticated: 1.1 표에 SELECT·INSERT·UPDATE·DELETE 없음; `select from public.posts`와 `insert into public.reactions`가 42501.
   - authenticated가 public에 `create table` 못 함.
2. **`02_members_consent`**
   - W RPC 전부 가입 전 `not_registered`.
   - 14세 이상 가입 성공; 두 번째 `already_registered`; 모르는 약관 버전·null → `app_outdated`.
   - 익명 사용자(`is_anonymous`)의 `register_member`, `create_guardian_consent` → `not_signed_in`; 이메일 null 사용자 `register_member` → `not_signed_in`.
   - 보호자 흐름: 토큰 1회 성공; 재사용·만료 `consent_invalid`; 같은 이메일·같은 사용자 `guardian_same_email`(토큰은 남아 다른 계정으로 다시 됨); 미성년 회원이 보호자 `guardian_is_minor`; 14세 이상 생년월 `not_minor`; 하루 6번째 토큰 `rate_limited`.
   - `minors_enabled='off'`: `create_guardian_consent`와 토큰 있는 `register_member` → `minors_closed`; 토큰 없는 가입은 성공.
   - 보호자 전용 계정은 사용 후 삭제; 이미 회원인 보호자는 유지.
   - `consent_withdrawn`이 쓰기를 막고 아이 글을 숨김.
   - `suspended`는 읽기·쓰기 막지만 `delete_post`, `block_user`, `delete_my_account`는 됨.
   - 약관이 낡으면 `accept_terms` 전까지 쓰기 막힘.
   - `minor_until_from('2012-12') = '2027-01-01'`.
3. **`03_profiles`**
   - member_status 없이 프로필 넣기 → `not_registered`.
   - B가 A의 프로필을 SELECT 못 함 (0줄).
   - 닉네임 형식·대소문자 무시 유일성 그대로.
   - 금칙어 닉네임 → `text_not_allowed`.
4. **`04_posts_storage`**
   - `invalid_input` 경우 전부 (긴 제목, 틀린 종류, 틀린 상세 키, 100자 넘는 상세 값, 미래 날짜, 틀린 ext, friends인데 team_id).
   - 모든 종류에서 `details = {}` 성공; 릭 `{book:'x'}`(lickFrom 없음) → `invalid_input`.
   - `team_required`, `not_team_member`, `minor_public_not_allowed`.
   - `text_not_allowed`: 제목 `'x.com 공부'`, `'abc.io'`, `'https://a.b'`, `'a@b.com'`, `'010-1234-5678'`; `'x.comic 연습'`은 통과.
   - 11번째 글 `rate_limited`.
   - 같은 `client_goal_id`로 `create_post` 다시: 같은 id, 제목이 새 값으로 바뀜; ready 뒤에는 `already_shared`.
   - `finish_post`: `upload_missing`, 틀린 mime `upload_invalid`, 남의 글 `not_found`.
   - 저장소 넣기 거절: 남의 폴더, 초안 없는 경로, ready 뒤, 24시간 지난 초안, 두 번째 객체, upsert, 허용 안 된 mime(`storage_415`), 크기 초과(`storage_413`).
   - 남의 객체 지우기 → 0줄.
   - `delete_post`가 경로를 돌려줌 → `my_orphan_files`에 나옴 → 지울 수 있음.
   - 어떤 함수도 `protect_delete`를 건드리지 않음.
5. **`05_visibility`**
   - 표: {public, friends, team} × {글쓴이, 친구, 낯선 사람, 팀원, 팀 나간 글쓴이, 글쓴이가 차단한 사람, 글쓴이를 차단한 사람, 신고자, 정지된 글쓴이, 미가입자, anon}.
   - 각 칸에서 `get_feed('all')`과 `storage_mock.can_sign`이 `private.can_view_post_as`(관리자로 계산)와 같음.
   - 친구 끊으면 friends 글 안 보임; 팀 삭제하면 글쓴이만.
   - 숨김·업로드 중 글은 글쓴이만.
   - `get_feed('mine')`에 숨김 글 포함.
   - 남의 줄 `dislike_count`는 null.
   - 커서 넘기기: 같은 `published_at`(마이크로초까지 같음) 글이 여러 개여도 중복·누락 없음; `published_at` 문자열이 고정폭 `Z` 형식.
6. **`06_reactions`**
   - `own_post`.
   - 좋아요 9 → 싫어요 `dislike_not_allowed`; 10이면 1번 가능; 두 번째 `dislike_not_allowed`.
   - 10번째 좋아요를 싫어요로 바꾸기 `dislike_not_allowed`.
   - 늘리기(좋아요 10, 싫어요 1, 좋아요 10 취소, 다시 10, 새 싫어요) 거절.
   - 적자 상태에서 좋아요 취소는 됨.
   - 관리자 직접 insert로 예산 깨기 거절 (postgres에서도 트리거 유지).
   - 같은 글쓴이에게 7일 안 세 번째 싫어요 `dislike_author_limit`.
   - 안 보이는·업로드 중·숨김·차단·없는 글 → `not_found`.
   - 같은 종류 다시 누르기는 변화 없음.
   - `set_reaction` 반환 모양.
7. **`07_friends_blocks`**
   - `send_friend_request`의 모든 상태.
   - 교차 요청 → `accepted`.
   - 나에게 온 게 아닌 요청 수락 → `not_found`.
   - 제3자가 친구 관계 못 지움.
   - 21번째 요청 → `'limit'`.
   - 어른 → 만 14세 미만 요청: `'not_found'`, 줄 없음; 만 14세 미만 → 어른 요청: `'sent'`; 어른이 수락하면 친구.
   - 차단 뒤: 친구·요청·**내가 그 사람 글에 남긴 반응** 없어짐(상대가 내 글에 남긴 반응은 남음); 차단당한 쪽의 새 요청은 `'sent'`인데 줄 없음.
   - `list_*`에서 차단 사용자 빠짐.
8. **`08_teams`**
   - 코드 형식.
   - 틀린 코드 → `'invalid'`인데 횟수 소모; 11번째는 맞는 코드라도 `'rate_limited'`.
   - 50명이면 `'full'`.
   - 팀장 아니면 내보내기·코드 새로·지우기에서 `not_team_owner`.
   - 팀장 아니면 `invite_code` null.
   - 팀원 아니면 `list_team_members` → `not_team_member`.
   - 팀장이 나가면 가장 오래된 팀원이 팀장(`list_my_teams.role`이 'owner'); 혼자면 팀 삭제.
9. **`09_reports_moderation`**
   - 내 글 신고 → `own_post`.
   - 중복 신고는 두 번 안 셈.
   - 서로 다른 3번째 신고자가 숨김.
   - 신고자 화면에서는 바로 안 보임.
   - 만 14세 미만 글쓴이 + `child_safety` 1번 → 숨김; 어른 글쓴이 + `child_safety` 1번 → 안 숨김.
   - `mod_hide_post(false)` → `review_locked`, 이후 신고로 다시 안 숨김.
   - 글쓴이가 신고받은 글을 지워도 신고 줄 남음(`post_id` null, `post_title` 유지, `mod_open_reports`에 보임).
   - `report_user` 두 번 → 열린 신고 1줄.
   - authenticated가 mod 함수 실행 → 42501.
   - pg_net 없어도 신고 insert 성공.
10. **`10_account_deletion`**
    - 팀원이 있는 팀의 팀장이고, 남의 반응·신고를 받은 글이 있고, 다른 팀에도 속하고, 차단·친구·요청이 있고, 동의받은 아이인 사용자를 지워도 **에러 없음**.
    - 모든 것이 정한 대로 사라지고, 팀은 넘어가고, 그 사람의 `reports.reporter_id`는 null.
    - `delete_my_account()`와 **관리자 `delete from auth.users`** 둘 다 팀을 넘김.
    - 지운 사용자의 남은 `storage.objects` 줄은 `owner` null.
11. **`11_purge`**
    - `purge_all()`이 낡은 초안, 만료 토큰, 오래된 횟수 기록, 8일 된 미가입 사용자, 2일 된 `guardian_only` 사용자를 지움.
    - 프로필 있는 사용자는 남김.
12. **`12_rerun`**
    - (run.sh 4단계 뒤의 상태에서) profiles 보기 정책은 `"내 프로필만 볼 수 있음"` 하나뿐; `profiles_guard` 트리거 있음; `delete_my_account`가 `not_signed_in`을 던짐(anon 상태 아님, claims 없는 authenticated).
13. **`13_review_fixes_a`** (2차 검토 A)
    - 옛 피드 색인(`posts_feed`·`posts_ready_order`) 없음 (지금 색인 3개는 15가 검사).
    - 한 명령으로 두 계정을 지워도 남은 팀원이 팀장.
    - 글자 거르기: 여러 나라 금칙어, 전각 숫자, 첫가끝 자모, 보이지 않는 글자.
    - 악기 칸도 거름 (글·프로필).
    - 정지·동의 철회된 사람은 내 닉네임·악기를 못 바꿈 (관리자는 됨).
    - 동의 철회는 만 14세가 지나도 계속 멈춤.
    - 정지·동의 철회된 사람은 친구·팀원 목록에서 빠짐.
    - 글 없는 내 파일 20개 → 새 글 못 만듦 → 지우면 다시 됨.
    - 내보내면 초대 코드 바뀜; 팀장이 차단한 사람은 못 들어옴; 팀장은 자기가 차단한 팀원도 봄.
    - 16MiB 정확히는 통과, +1바이트는 거절 (버킷·finish_post 같음).
14. **`14_review_fixes_b`** (2차 검토 B)
    - 녹음 바꾸기(REPL-1): 바꾸는 동안 옛 글이 보임, 끝내면 옛 글이 지워지고 경로를 돌려줌, 두 번째 부름은 null, 실패하면 옛 글 남음. 나눈 글을 지우면 같은 목표의 바꾸기 초안도 지워짐, 초안만 지우면 나눈 글은 그대로 (E2E-11).
    - `my_post_for_goal` (ACCT-1): 남의 목표·이상한 id → 0줄, 가입 전에도 0줄, 로그인 안 하면 실행 불가.
    - 약관·동의서 버전 목록 (TERMS-1): 목록에 있는 옛 버전은 받고 없는 버전은 `app_outdated`.
    - 보호자 동의를 만들 때 만료 토큰도 지움 (RET-1).
    - 어린이 안전 신고: 한 사람은 7일에 한 번만 아이 글을 바로 숨김 (SR-05).
    - 차단은 내가 남긴 반응만 지움 (SR-07).
    - 전화번호 같은 닉네임은 만들 때·바꿀 때만 거름 (SR-12).
    - 신고당한 사람이 탈퇴해도 신고 기록이 남음 (RLS-6).
15. **`15_review_fixes_c`** (3차 검토)
    - 피드 색인 3개가 있고 `get_feed`가 예전 방식(글마다 `can_view_post_as`)과 **줄 전체가 같음**: 회원 24명·팀 6개·글 300개를 섞고 친구 끊기·팀 나가기·차단·신고·정지·철회·탈퇴 뒤, 10명 × 모든 범위를 끝까지 넘겨 비교.
    - 안 보이는 글이 앞에 많아도 다음 묶음으로 이어 가 그 뒤의 글이 나옴.
    - 글자 거르기: 안 보이는 글자, 보이는 글자가 없는 글, 띄어 쓴·다른 나라 숫자·동그라미 숫자·`+82` 전화번호, 조사가 붙은 주소. 평범한 연습 글과 14개 언어·그림글자는 통과. 상세 칸의 줄바꿈·빈칸만은 `invalid_input`.
    - 지워진 글에 좋아요·신고 → `not_found`.
    - 신고당한 사람이 탈퇴할 때 만 14세 미만·동의 철회면 닉네임을 비움 (D6).
    - 아이가 보호자 이메일로 로그인한 채 가입 → `guardian_same_email`, 토큰은 남음.
    - 동의가 철회되면 만 14세가 지나도 닉네임·악기를 못 바꿈.
- 바뀐 기존 테스트: `01`(허용 목록 39개, 16MiB 버킷, 에러 코드 30개), `02`(틀린 버전 `app_outdated`, 철회는 만 14세 뒤에도), `04`(16MiB 경계), `07`(차단 뒤 상대 반응은 남음), `08`(내보내면 코드 바뀜), `10`(탈퇴한 사람을 향한 신고가 닉네임과 함께 남음), `11`(신고 1년·로그인 기록 90일 정리, 표가 없거나 지우기 실패면 `audit_logs: null`).
- `perf/01_feed_30k.sql` (`PGTEST_PERF=1`일 때만): 글 3만 개에서 피드 첫 쪽·다음 쪽 시간. 네 가지 자료(대부분 보임 / 200개에 하나만 보임 / 하나도 안 보임 / 앞쪽 글쓴이를 거의 다 차단)와 친구 499명·팀 20개인 회원까지.

**`concurrency.sh "$D"`**: 버리는 DB(`pp_conc`)에 고정 데이터를 커밋해 두고, 경우마다 `psql`을 여러 개 백그라운드로. 첫 세션은 `begin; …;`로 잠금을 잡은 채 멈춰 있고, 뒤 세션들이 **잠금을 기다리거나 끝난 것을 확인한 다음** 첫 세션을 놓아줌(정해진 시간을 쉬지 않음 → 빠르고 순서가 늘 같음). 서로 다른 사람·글을 쓰는 다섯 묶음을 동시에 돌리고, 탈퇴·정리가 든 경우는 한 묶음에 모음(전체 잠금 때문). 어느 세션도 40P01(교착)로 끝나면 실패.
- (a) 예산 1인데 싫어요 두 번 동시 → 정확히 1개 (서버 함수로도, 표에 바로 넣어도).
- (b) A→B, B→A 요청 동시 → 친구 1, 요청 0, 교착 없음.
- (c) 신고자 3명 동시 → 숨김.
- (d) 49명 팀에 두 명 동시 가입 → 50명.
- (e) 같은 `client_goal_id`로 `create_post` 두 번 동시 → 1줄.
- (f) A가 B 차단 + B가 A 글에 좋아요 동시 → 결과적으로 둘 사이 반응 0.
- (g) 팀장 나가기 + 가장 오래된 팀원 나가기 동시 → 팀장이 현재 팀원이거나 팀이 지워짐.
- (h) 팀 가입 + 글쓴이 탈퇴 + 그 글 신고 동시 (신고가 글쓴이 계정 줄을 글 줄보다 먼저 잠금).
- (i) 팀 가입 + 내 탈퇴 + 내 다른 기기의 글쓰기 동시 (쓰기 게이트가 계정 줄을 먼저 잠금).
- (j) 다음 팀장이 될 팀원 탈퇴 + 팀장 나가기 동시.
- (k) 다음 팀장이 될 팀원 탈퇴 + 팀장 탈퇴 동시.
- (l) 막 가입 중인 오래된 계정 + 매일 정리 동시 (정리는 잡혀 있는 계정을 건너뜀).
- (m) 팀원 계정 줄이 잠깐 잠겨 있을 때 팀장 나가기 (건너뛰지 않고 기다림).
- (l2) 거꾸로: 정리가 지울 계정을 고른 바로 뒤에 그 사람이 가입 → 가입은 `not_signed_in` (성공이라고 답한 계정이 지워지지 않음).
- (n) 녹음 바꾸기 끝내기(옛 글 지움) + 옛 글에 좋아요·신고 동시 (두 순서).
- (o) 글 지우기 + 그 글에 좋아요·신고 동시 → `not_found`.
- (p) 탈퇴 + 그 사람 글에 좋아요·신고, 그 사람 신고·차단 동시 → 모두 `not_found`.
- (q) 보호자도 가입하는 중에 아이가 그 보호자의 토큰으로 가입 → 둘 다 회원, 보호자 계정이 지워지지 않음.
- (r) 신고로 이어진 두 사람이 동시에 탈퇴 → 둘 다 성공.
- (s1·s2) 친구 요청·수락 + 상대 탈퇴 동시 → `not_found`. (s3) 팀에 나누기·범위 바꾸기 + 팀 삭제 동시 → `not_team_member`.
- (t) 한 사람이 아이 한 명의 글 두 개를 "어린이 안전"으로 동시에 신고 → 바로 숨는 글은 하나.

---

## B. TS 로직 (담당: B)

순수 파일은 상대 경로 import에 `.ts`를 붙이고 react-native를 import하지 않음.

### B.1 `src/goals.ts` 추가

```ts
export type GoalShare = {
  postId: string; ownerId: string;                 // 나눈 사람(로그인 계정) id
  visibility: '친구만' | '우리팀만' | '모두'; teamId: string | null;
  recordingUri: string;                             // 나눌 때의 녹음 (바뀌면 '새 녹음' 상태)
  status: 'uploading' | 'ready'; sharedAt: string;  // ISO
};
// Goal에 추가: recordingSec?: number; share?: GoalShare;
export function toDetails(v: unknown): GoalDetails | undefined;   // 지금 private → export 만 추가 (동작 그대로)
export const DETAIL_MAX = 100;                                    // 상세 입력칸 최대 글자 (서버 valid_details와 같음)
```

`toGoal`은 둘 다 방어적으로 읽음: `recordingSec`은 유한한 양수 → 반올림; `share`는 모든 필드가 맞는 타입일 때만(아니면 버림). `src/goals.test.ts`에 테스트 추가.

### B.2 `src/feedbackRule.ts` 추가

기존 함수·테스트는 그대로 (`likesToNextDislike`는 1.0 화면용으로 남김).

```ts
/** 이 글에 이미 누른 내 반응을 뺀 통계 (좋아요→싫어요로 바꾸면 그 좋아요는 사라짐) */
export function statsWithout(s: ReactionStats, mine: Reaction | null): ReactionStats;
/** 싫어요 1번이 새로 생기려면 좋아요가 몇 번 더 필요한지 (이미 남은 게 있으면 "그다음" 기준)
 *  = (max(dislikesUsed, floor(likes/10)) + 1) * 10 - likes */
export function likesNeededForNextDislike(s: ReactionStats): number;
```

테스트:
- `statsWithout({likesGiven:10,dislikesUsed:0},'like')` → `canReact(…,'dislike')` false.
- `likesNeededForNextDislike`: `{37,1}` → 3; `{5,1}` → 15; `{10,0}` → 10.

### B.3 `src/sharing/rules.ts` (순수)

```ts
export const TERMS_VERSION = '1.1';            // = private.settings terms_version
export const CONSENT_VERSION = 'guardian-1';   // = consent_version
export const BUCKET = 'recordings';
export const MAX_UPLOAD_BYTES = 16 * 1024 * 1024;   // = 16777216 (서버 버킷·finish_post 와 같음, C4)
export const MAX_DURATION_SEC = 900;                 // 15분 (넘으면 폰에서 거절)
export const MAX_GOAL_AGE_DAYS = 365;                // 이보다 오래된 목표는 못 나눔 (서버는 UTC 기준 366일 → 하루 여유, DATE-1)
export const DETAIL_VALUE_MAX = 100;
export const INSTRUMENT_SERVER_MAX = 20;
export const FEED_PAGE = 20;
export const FEED_MAX_LIMIT = 50;                    // 서버 get_feed 가 한 번에 주는 최대 개수
export const SIGNED_URL_SEC = 1800;                  // 재생 주소 기본 30분
export const MAX_SIGNED_URL_SEC = 3600;              // 0.5배속으로 15분 녹음을 들어도 끊기지 않게, 필요하면 1시간까지 (URL-1)
export const URL_MARGIN_SEC = 60;                    // 받아 둔 주소는 "앞으로 들을 시간 + 1분"이 남아야 다시 씀
export const RPC_TIMEOUT_MS = 15000;                 // 업로드에는 타임아웃 없음
export const CONSENT_TOKEN_MS = 30 * 60 * 1000;
export const LOCAL_AGE_KEY = 'practice-app/share-age/v1';
export const CONSENT_TOKEN_KEY = 'practice-app/share-consent/v1';
export const CONTACT_EMAIL = 'everypracticeandpeace@gmail.com';

export type ShareVisibility = '친구만' | '우리팀만' | '모두';
export type ServerVisibility = 'friends' | 'team' | 'public';
export type ShareChoice = '나만' | '우리팀만' | '모두';                // 화면에서 고르는 칸 ('모두'는 "모두에게"로 보임)
export const SHARE_CHOICES: readonly ShareChoice[];                 // ['나만','우리팀만','모두']
export function toServerVisibility(v: string): ServerVisibility | null;   // '나만'·모르는 값 → null
export function fromServerVisibility(v: string): ShareVisibility | null;
export function allowedChoices(minor: boolean): ShareChoice[];  // minor → ['나만','우리팀만']
export function defaultChoice(goalVisibility: string, minor: boolean): ShareChoice; // 목표 값이 허용되면 그것, 아니면 '나만'

// 나이 (SQL minor_until_from 과 똑같이)
export function cleanBirthYm(year: string, month: number, today: string): string | null; // 'YYYY-MM'; 1900~올해, 미래 X
export function minorUntil(birthYm: string): string | null;         // '2012-12' → '2027-01-01'
export function birthYmFromMinorUntil(minorUntil: string): string | null; // 거꾸로: '2027-01-01' → '2012-12' (보호자 화면에서 생년월을 잠글 때, AGE-1)
export function isMinorOn(minorUntil: string | null, today: string): boolean; // today < minorUntil
export type LocalAge = { minorUntil: string | null; savedAt: string };
export function parseLocalAge(raw: string | null): LocalAge | null;
export type StoredToken = { token: string; expiresAt: string };      // ISO
export function parseStoredToken(raw: string | null, now: string): StoredToken | null; // 깨졌거나 만료면 null
export function registerToken(localAge: LocalAge | null, token: StoredToken | null, today: string, nowMs: number):
  { token: string | null } | { error: 'consent_invalid' | 'age_missing' };
// 가입 때 보낼 보호자 토큰 (AGE-2). 나이 답 없음 → age_missing.
// 만 14세 미만 답: 저장된 토큰을 그대로 보냄(만료 판단은 서버), 토큰이 없으면 consent_invalid — **절대 null로 가입하지 않음** (서버는 토큰이 없으면 어른으로 만듦)
// 만 14세 이상 답: 아직 유효한 토큰만, 없으면 null

// 녹음 파일 형식
export type AudioKind = { ext: 'm4a' | 'webm'; mime: 'audio/mp4' | 'audio/webm' };
export function audioKind(uriOrMime: string): AudioKind | null;
// '.m4a'·'.mp4'·'.aac' 경로 또는 'audio/mp4…'·'audio/x-m4a'·'audio/m4a'·'audio/aac' → {m4a, audio/mp4}
// 'audio/webm…'·'.webm' → {webm, audio/webm} ; 그 밖 null  (매개변수 ';codecs=…'는 무시)

// 서버로 보낼 값 (폰 경로·practiceSec·done·doneAt 은 절대 안 보냄)
export type CreatePostArgs = { p_client_goal_id: string; p_title: string; p_goal_type: string;
  p_details: GoalDetails | Record<string, never>; p_instrument: string; p_practice_date: string;
  p_visibility: ServerVisibility; p_team_id: string | null; p_audio_ext: 'm4a' | 'webm'; p_duration_sec: number | null;
  p_replace: boolean };   // 이미 나눈 글을 새 녹음으로 바꾸기 (REPL-1)
export function canShareGoalDate(date: string, today: string): boolean;   // 오늘보다 365일 넘게 오래되면 false. today를 모르면 true(서버가 판단)
export function postArgs(goal: Goal, choice: ShareVisibility, teamId: string | null, kind: AudioKind,
  today: string, replace = false): CreatePostArgs | Msg;   // today = 폰의 오늘 (dayKey)
// Msg 반환: recordingUri 없음 → '녹음을 찾을 수 없어요. 다시 녹음해 주세요' / 우리팀만인데 teamId 없음 → '어느 팀에 보여 줄지 골라 주세요'
//           날짜가 1년보다 오래됨 → '1년보다 오래된 목표는 나눌 수 없어요'
//           녹음이 15분 넘음 → '녹음이 너무 길어요 (15분까지). 조금 짧게 다시 녹음해 주세요'
// details = cleanDetails(type, details) ?? {} 후 값마다 trim·100자 자르기(빈 값은 뺌)
// title: trim·60자 ; instrument: trim·20자 ; 직접 입력한 종류는 '기타'로
// duration = goal.recordingSec 반올림: 900 넘으면 위 Msg, 1 미만·모름(1.0 녹음)은 null
// teamId는 우리팀만일 때만, 아니면 null ; p_replace = replace

// 팀·초대 코드·닉네임
export const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function cleanInviteCode(raw: string): string | null;  // 대문자, [A-Z0-9] 말고 다 빼고, 8글자·알파벳 안이면 그 값
export function formatInviteCode(code: string): string;        // 'ABCD-EFGH'
export function cleanTeamName(raw: string): string | null;     // 공백 정리, 2~20자
export function cleanNicknameQuery(raw: string): string | null; // trim, 2~12자

// 나눔 준비 단계
export type SharingStatus = { registered: boolean; minor: boolean; minorUntil: string | null; termsOk: boolean;
  currentTerms: string; hasProfile: boolean; suspendedUntil: string | null; consentOk: boolean; guardianEmailMasked: string | null };
export function parseSharingStatus(row: unknown): SharingStatus | null;
export type GateStep = 'server_off' | 'loading' | 'update_app' | 'error' | 'age' | 'guardian' | 'login' | 'register' | 'terms'
  | 'profile' | 'suspended' | 'consent_withdrawn' | 'ready';
export function compareVersions(a: string, b: string): number;   // '1.10' > '1.9' (점으로 나눠 숫자끼리는 숫자로). 음수·0·양수
export function sharingGate(i: { configured: boolean; authReady: boolean; appOutdated: boolean; signedIn: boolean;
  status: SharingStatus | null; statusError: boolean; localAge: LocalAge | null; consentToken: string | null;
  today: string; now: string }): GateStep;
// appOutdated = 이번 실행에서 서버가 'app_outdated'라고 한 적 있음 (errors.ts appOutdatedSeen)
```

**게이트 순서**
1. 설정 안 됨 → `server_off`
2. `!authReady` → `loading`
3. **`appOutdated` → `update_app`** (TERMS-1: 이 앱의 약관·동의서 버전을 서버가 더 안 받음)
4. 로그인 안 함, 또는 로그인했는데 `status?.registered === false`:
   - 나이 없음 → `age`
   - 나이가 미성년(`isMinorOn`)이고 토큰 없음 → `guardian`
   - 로그인 안 함 → `login`
   - 그 밖 → `register`
   (로그인했고 서버가 "가입함"이라고 하면 폰의 나이 답·토큰과 상관없이 아래 회원 단계로 감 — 가입한 아이가 새 폰에서 다시 로그인하는 경우)
5. 로그인 + `statusError` → `error`
6. 로그인 + status null → `loading`
7. `suspendedUntil > now` → `suspended` (`'infinity'`처럼 날짜로 못 읽으면 정지로 봄)
8. `!consentOk` → `consent_withdrawn`
9. `!termsOk` → 서버의 `currentTerms`가 이 앱의 `TERMS_VERSION`보다 **새것**이면 `update_app`, 아니면 `terms`
10. `!hasProfile` → `profile`
11. 그 밖 → `ready`

**폰에 남길 나이 답**: `ageToKeep(age, today)` — 만 14세 미만 답은 그대로, 만 14세 이상 답은 `null`(지움). 가입했을 때, 이미 가입한 계정으로 로그인했을 때, 로그아웃·탈퇴했을 때 `ShareProvider`가 부름 (E2E-1).

**피드·반응·나머지**

```ts
export type FeedScope = 'all' | 'friends' | 'team' | 'mine';
export type FeedPost = { id: string; authorId: string; nickname: string | null; authorInstrument: string | null; title: string;
  goalType: string; details?: GoalDetails; instrument: string; practiceDate: string; visibility: ServerVisibility;
  teamId: string | null; teamName: string | null; audioPath: string; audioExt: 'm4a' | 'webm'; durationSec: number | null;
  likeCount: number; dislikeCount: number | null; myReaction: Reaction | null; isMine: boolean; hidden: boolean;
  publishedAt: string };   // 서버의 고정폭 UTC 문자열 그대로 (Date로 바꾸지 않음)
export function parseFeedRow(row: unknown): FeedPost | null;     // 깨진 줄 null, details는 goals의 toDetails로 방어
export type FeedCursor = { publishedAt: string; id: string };    // publishedAt은 받은 문자열 그대로
export function nextCursor(page: FeedPost[], limit: number): FeedCursor | null; // 덜 찼으면 null
export function mergePosts(old: FeedPost[], incoming: FeedPost[]): FeedPost[];  // id 중복 제거(새 값 우선), (publishedAt 문자열, id) 내림차순

// 반응 (서버 트리거와 같은 계산; 7일 같은 글쓴이 한도는 서버만 앎)
export function reactionPlan(s: ReactionStats, mine: Reaction | null, next: Reaction | null, isOwn: boolean):
  { ok: boolean; reason: 'own_post' | 'dislike_not_allowed' | null; needLikes: number };
  // isOwn && next !== null → own_post
  // next==='dislike' && mine!=='dislike' → ok = canReact(statsWithout(s, mine),'dislike'); needLikes = likesNeededForNextDislike(statsWithout(s,mine))
export function statsAfter(s: ReactionStats, mine: Reaction | null, next: Reaction | null): ReactionStats;
export type ReactionChange = { from: Reaction | null; to: Reaction | null };
export function statsWithChanges(base: ReactionStats, changes: readonly ReactionChange[]): ReactionStats;
// 겹쳐 보낸 반응들까지 반영한 통계. 실패한 요청은 to 를 그 글의 실제 값으로 고쳐 다시 셈 (STATS-1)
export function optimistic(p: FeedPost, next: Reaction | null): FeedPost; // likeCount·myReaction 갱신

// 목표 카드 상태
export function goalShareState(goal: Goal, userId: string | null): 'none' | 'uploading' | 'shared' | 'stale';
// share 없음 또는 ownerId≠userId → 'none'; status 'uploading' → 'uploading'; recordingUri 다름 → 'stale'; 아니면 'shared'
export function relinkedShare(found: { postId; visibility; teamId }, ownerId: string, uri: string, old: GoalShare | null, sharedAt: string): GoalShare;
// already_shared 뒤 서버 글로 다시 이을 때 (ACCT-1): recordingUri = 'server:'+postId → 늘 'stale' ([새 녹음으로 바꾸기]가 보임)
// 폰이 바로 그 글로 바로 이 녹음을 올리던 중이었을 때만(old 의 postId·recordingUri 가 같음) 지금 녹음으로 적음
export function canManageShare(goal: Goal, userId: string | null): boolean;    // share 있고 ownerId === userId (게이트 ready 불필요)
export function applyServerStats(goal: Goal, s: { visibility: string; teamId: string | null } | undefined): Goal;
// s 없음(지워진 글) → share 제거 ; 있으면 share.visibility = fromServerVisibility(s.visibility) ?? 그대로, teamId 갱신
export type CachedUrl = { url: string; expiresAt: number };   // 끝나는 시각(ms)
export function urlUsable(e: CachedUrl | undefined, nowMs: number, needSec?: number): boolean;
// 받아 둔 주소를 다시 써도 되나: 남은 시간 ≥ (needSec + 60)초. needSec = 앞으로 들을 실제 시간(남은 길이 ÷ 속도), 모르면 900
export function signedUrlSec(needSec?: number): number;   // min(3600, max(1800, ceil(needSec) + 120)) (URL-1)

export type ReportReason = 'spam'|'abuse'|'hate'|'sexual'|'violence'|'privacy'|'copyright'|'child_safety'|'other';
export const REPORT_REASONS: readonly { id: ReportReason; label: Msg }[];
// 라벨: 스팸·광고 / 욕설·괴롭힘 / 혐오·차별 / 성적인 내용 / 폭력·위협 / 개인정보 노출 / 저작권 침해(남의 녹음·음원) / 어린이 안전 위협 / 기타
```

### B.4 `src/sharing/errors.ts` (순수)

```ts
export const SERVER_ERROR_CODES = [/* §A.8의 30개, 같은 순서 (마지막 'minor_photo_not_allowed') */] as const;
export type ServerErrorCode = (typeof SERVER_ERROR_CODES)[number];
export function serverErrorCode(err: unknown): ServerErrorCode | null;  // err.message 가 정확히 코드일 때
export function isNoAccountError(err: unknown): boolean;   // 가입한 계정으로만 로그인(createUser:false)인데 계정이 없음 (code 'otp_disabled' 또는 'Signups not allowed for otp')
// 앱 업데이트 알림 (TERMS-1): api.ts·guardian.ts가 서버 오류마다 noteServerError를 부름
export function noteServerError(err: unknown): void;       // 'app_outdated'면 이번 실행 동안 기억하고 듣는 쪽에 알림
export function appOutdatedSeen(): boolean;
export function onAppOutdated(f: () => void): () => void;  // 되돌려 준 함수로 해제 (ShareProvider가 듣고 게이트에 appOutdated 전달)
export function sharingErrorMessage(err: unknown): Msg;
// 순서: ① 서버 코드 표
//       ② storage 오류: status === 413 또는 statusCode === '413' → 너무 큼 / 415 → upload_invalid 문구
//       ③ Error.message 'recording_missing' / 'recording_too_big' / 'unsupported_audio' / 'timeout'
//       ④ 그 밖 authErrorMessage(err) (src/auth/profile.ts)
export function personErrorMessage(err: unknown): Msg;   // 사람에 대한 일(친구 요청 답하기·차단·사람 신고)의 오류: 'not_found' → '취소된 요청이거나 지금은 찾을 수 없는 사람이에요' (VC-3), 그 밖은 위와 같음
export function isFileGone(err: unknown): boolean;       // 저장소가 "그 파일이 없거나 볼 수 없음"이라고 함 (버킷이 없는 설정 실수는 아님)
export type FriendResult = 'sent'|'accepted'|'already_friends'|'already_sent'|'not_found'|'self'|'blocked_by_me'|'limit';
export function friendResultMessage(r: FriendResult): Msg;
export type JoinStatus = 'joined'|'already'|'invalid'|'full'|'too_many_teams'|'rate_limited';
export function joinResultMessage(r: JoinStatus, teamName: string | null): { msg: Msg; params?: Record<string, string> };
// 'joined' → { msg: '{team} 팀에 들어왔어요! 🎉', params: { team: teamName ?? '' } }
```

정확한 문장은 §B.6.

### B.5 클라이언트 연결과 플랫폼 파일

**`src/auth/supabase.ts`**: `export function createGuardianClient(): SupabaseClient | null` 추가. 설정 안 됐으면 null, 아니면 `createClient(url, key, {auth:{persistSession:false, autoRefreshToken:false, detectSessionInUrl:false, storageKey:'practice-app/guardian'}})`.

**`src/auth/AuthProvider.tsx`**
- `Auth`에 `userId: string | null` 공개.
- `sendCode(email, o?: { createUser?: boolean })` → `signInWithOtp({ email, options: { shouldCreateUser: o?.createUser ?? true } })`. 나눔의 "이미 가입했어요 → 로그인"은 `createUser:false` (AGE-1: 나이를 다시 고르지 않고 기존 계정으로 들어감. 계정이 없으면 `isNoAccountError`).
- `deleteAccount`에서 RPC 전에 `if (SHARING_ENABLED) await removeAllMyFiles().catch(() => {})`. 최선 노력; 실패해도 탈퇴는 진행.

**`src/recordingFiles.ts` / `.web.ts`**: 둘 다 `export async function readRecordingBlob(uri: string): Promise<Blob | null>` 추가. 네이티브는 null. 웹은 `idb:` 키면 IndexedDB의 blob, 그 밖은 `fetch(uri).blob()`.

**`src/sharing/upload.ts`** (네이티브) / **`upload.web.ts`**

```ts
export type UploadBody = { body: ArrayBuffer; kind: AudioKind; size: number };   // 둘 다 ArrayBuffer (Blob은 FormData로 가서 contentType이 무시됨)
export async function readRecording(uri: string): Promise<UploadBody>;
// 네이티브: const f = new File(uri)  (expo-file-system 58)
//           !f.exists → Error('recording_missing') ; f.size > MAX_UPLOAD_BYTES → Error('recording_too_big')
//           kind = audioKind(uri) ?? { ext:'m4a', mime:'audio/mp4' } ; body = await f.arrayBuffer()
//           (참고: 16MB면 다리(bridge)로 약 21MB가 오가요. 1.1에서는 받아들임)
// 웹: blob = await readRecordingBlob(uri) ; 없으면 Error('recording_missing')
//     blob.size > MAX → Error('recording_too_big')
//     kind = audioKind(blob.type) ?? audioKind(uri) ; 모르면 Error('unsupported_audio')
//     body = await blob.arrayBuffer()
```

**`src/sharing/guardian.ts`**

```ts
export async function sendGuardianCode(g: SupabaseClient, email: string): Promise<void>;
// g.auth.signInWithOtp({ email, options: { shouldCreateUser: true, data: { guardian_only: true } } })  — 에러면 throw
export async function confirmGuardianConsent(g: SupabaseClient, email: string, code: string, childBirthYm: string): Promise<string>;
// verifyOtp({email, token: code, type: 'email'}) → rpc('create_guardian_consent', {p_child_birth_ym, p_consent_version: CONSENT_VERSION})
// finally: await g.auth.signOut({ scope: 'local' }).catch(() => {})   // 절대 'global' 아님
```

**`src/sharing/api.ts`** (주 `supabase` 클라이언트 사용; 모든 함수는 에러면 throw)
- RPC마다 `withTimeout(RPC_TIMEOUT_MS)`: AbortController + setTimeout, `.abortSignal(signal)`로 전달, 시간 초과는 `Error('timeout')`.
- RPC 오류는 던지기 전에 `noteServerError`로 알림 (`app_outdated` 기억).
- **업로드에는 타임아웃 없음.** 같은 계정이 같은 목표의 `sharePost`를 진행 중이면 새로 시작하지 않고 그 약속을 돌려줌 (모듈 안 `Map<'계정 id:목표 id', Promise>` — 계정을 바꾸면 다른 계정의 올리기에 합류하지 않음, ACCT-1).
- `table(...)`을 돌려주는 RPC(`create_post`, `create_team`)는 `data[0]`.

```ts
export async function getSharingStatus(): Promise<SharingStatus>;
export async function registerMember(consentToken: string | null): Promise<void>;   // p_terms_version: TERMS_VERSION
export async function acceptTerms(): Promise<void>;
export function sharePost(goal: Goal, choice: ShareVisibility, teamId: string | null,
  o: { userId: string; replace?: boolean; onCreated?: (postId: string) => void }): Promise<{ postId: string }>;
// 1) body = await readRecording(goal.recordingUri)  2) args = postArgs(goal, choice, teamId, body.kind, 오늘, o.replace === true) (Msg면 Error(msg))
//    → 서버에 묻기 전에 크기·형식·길이·날짜를 검사, 안 되면 서버는 아무것도 안 바뀜
// 3) createDraft: rpc('create_post', args) → data[0] {post_id, audio_path}
//    'rate_limited'면 cleanupMyFiles()로 글 없는 내 파일을 지우고, **하나라도 지웠을 때만** 1번 다시 (RLS-7)
//    지울 게 없었거나 다시 해도 막히면 하루 한도 → Error('나누기는 하루에 10개까지예요. 내일 다시 해 주세요') (E2E-9, goalPost.ts createWithCleanup)
//    onCreated(post_id) (화면 쪽 기록이 실패해도 계속)
// 4) storage.from(BUCKET).upload(audio_path, body.body, { contentType: body.kind.mime, upsert: false })
//    오류가 status 409 / statusCode '409' / 메시지에 'Duplicate' 또는 'already exists' = 예전 시도의 파일이 그 경로에 있음
//    → 지금 녹음인지 알 수 없으니 storage.remove([audio_path]) 뒤 1번 다시 올림 (UPDATE 정책이 없어 upsert 불가)
// 5) oldPath = rpc('finish_post', {p_post_id}) — 바꾸기였으면 서버가 지운 옛 글의 녹음 경로
//    oldPath가 있고 새 경로와 다르면 storage.remove([oldPath]) (실패는 무시: 다음 정리 때)
//    답을 못 받았으면(서버 코드가 아닌 오류) myPostForGoal로 물어봄 → 바로 그 글이 ready면 성공 (VC-1, finishedAnyway)
// ※ 바꾸기 전에 deletePost를 부르지 않음 — 새 녹음이 다 올라갈 때까지 옛 글이 그대로 보임 (REPL-1)
export async function myPostForGoal(clientGoalId: string): Promise<{ postId: string; status: 'uploading' | 'ready';
  visibility: ShareVisibility; teamId: string | null } | null>;
// rpc('my_post_for_goal') 첫 줄. 없으면 null. 폰이 모르는 글(다른 기기·다른 계정 기록)을 다시 찾을 때 (ACCT-1)
export async function changeAudience(postId: string, choice: ShareVisibility, teamId: string | null): Promise<void>;
export async function deletePost(postId: string): Promise<void>; // rpc delete_post → storage.remove([path]) (remove 실패는 무시: 다음 정리 때)
export async function cleanupMyFiles(): Promise<number>;         // my_orphan_files → remove
export async function removeAllMyFiles(): Promise<void>;
// userId 폴더를 list(userId, {limit:100, offset:0}) → 이름들 remove → 빈 목록이 나올 때까지, 최대 50번 (offset 늘리지 않음)
export async function getFeed(scope: FeedScope, o?: { teamId?: string | null; before?: FeedCursor | null; limit?: number }):
  Promise<{ posts: FeedPost[]; next: FeedCursor | null }>;
export async function getMyPostStats(postIds: string[]): Promise<Record<string, { status: 'uploading' | 'ready';
  visibility: ServerVisibility; teamId: string | null; likeCount: number; dislikeCount: number; hidden: boolean }>>;
export async function getAudioUrl(path: string, o?: { fresh?: boolean; needSec?: number }): Promise<string>;
// 캐시가 urlUsable(…, needSec)이면 그대로, 아니면 createSignedUrl(path, signedUrlSec(needSec)).
// 끝나는 시각은 요청을 보낸 때부터 셈. fresh면 캐시 무시 (재생 오류 때). 파일이 없거나 볼 수 없으면(isFileGone) Error('not_found')
export function clearAudioUrls(): void;
export async function setReaction(postId: string, next: Reaction | null): Promise<{ likeCount: number; myReaction: Reaction | null; stats: ReactionStats }>;
export async function getReactionStats(): Promise<ReactionStats>;
export type Friend = { userId: string; nickname: string; instrument: string; state: 'friend' | 'incoming' | 'outgoing'; since: string };
export async function listFriends(): Promise<Friend[]>;
export async function sendFriendRequest(nickname: string): Promise<FriendResult>;
export async function respondFriendRequest(fromId: string, accept: boolean): Promise<void>;
export async function cancelFriendRequest(toId: string): Promise<void>;
export async function removeFriend(userId: string): Promise<void>;
export type Team = { id: string; name: string; role: 'owner' | 'member'; memberCount: number; inviteCode: string | null; joinedAt: string };
export type TeamMember = { userId: string; nickname: string; instrument: string; role: 'owner' | 'member'; joinedAt: string };
export async function listMyTeams(): Promise<Team[]>;
export async function createTeam(name: string): Promise<{ teamId: string; inviteCode: string }>;
export async function joinTeam(code: string): Promise<{ status: JoinStatus; teamId: string | null; teamName: string | null }>;
export async function leaveTeam(teamId: string): Promise<void>;
export async function removeTeamMember(teamId: string, userId: string): Promise<void>;
export async function rotateTeamCode(teamId: string): Promise<string>;
export async function deleteTeam(teamId: string): Promise<void>;
export async function listTeamMembers(teamId: string): Promise<TeamMember[]>;
export async function blockUser(userId: string): Promise<void>;
export async function unblockUser(userId: string): Promise<void>;
export async function listBlocked(): Promise<{ userId: string; nickname: string; blockedAt: string }[]>;
export async function reportPost(postId: string, reason: ReportReason): Promise<void>;
export async function reportUser(userId: string, reason: ReportReason): Promise<void>;
```

**`src/sharing/goalPost.ts`** (순수. 서버 부르기를 밖에서 넣어 줌 → node 테스트): 폰이 아는 글과 서버의 글이 어긋났을 때 (VC-1)

```ts
export type FoundPost = { postId: string; status: 'uploading' | 'ready'; visibility: ShareVisibility; teamId: string | null };
export async function deleteGoalPost(server: { remove; find }, goalId: string, postId: string): Promise<void>;
// 나눔 그만하기·목표와 함께 지우기: 폰이 아는 글이 not_found면 my_post_for_goal로 찾은 글을 지움. 정말 없을 때만 조용히 끝, 못 물어봤으면 오류
export function relinkMissing(goal: Goal, found: FoundPost | null | undefined, ownerId: string): Goal;
// 폰이 아는 글이 서버에 없을 때: 찾은 글 → 그 글로 다시 이음('stale') / null → share 제거 / undefined(못 물어봄) → 그대로
export async function finishedAnyway(find, goalId: string, postId: string, err: unknown): Promise<boolean>;
export async function createWithCleanup<T>(create: () => Promise<T>, cleanup: () => Promise<number>): Promise<T>;
```

### B.6 B가 쓰는 한국어 문장 (C가 `messages.ts`와 13개 언어에 글자 그대로 추가)

**서버 코드**

| 코드 | 문장 |
|---|---|
| not_signed_in | 로그인이 필요해요 |
| not_registered | 나눔 준비를 먼저 마쳐 주세요 |
| already_registered | 이미 나눔 준비가 끝난 계정이에요 |
| terms_outdated | 바뀐 나눔 약속(이용약관)에 먼저 동의해 주세요 |
| no_profile | 먼저 닉네임과 주 악기를 정해 주세요 |
| suspended | 규칙 위반으로 나눔이 잠시 막혔어요. 문의 메일로 알려 주세요 |
| consent_withdrawn | 보호자 동의가 철회되어 나눔을 쓸 수 없어요 |
| consent_invalid | 보호자 동의 시간이 지났거나 이미 쓰였어요. 보호자 동의를 처음부터 다시 해 주세요 |
| guardian_same_email | 보호자 이메일과 내 이메일은 달라야 해요 |
| guardian_is_minor | 보호자는 만 14세 이상이어야 해요 |
| not_minor | 만 14세 이상이면 보호자 동의 없이 가입할 수 있어요 |
| invalid_input | 입력한 내용을 다시 확인해 주세요 |
| text_not_allowed | 쓸 수 없는 말(욕설·링크·연락처 등)이 들어 있어요 |
| rate_limited | 요청이 너무 많아요. 잠시 뒤에 다시 해 주세요 |
| not_found | 지워졌거나 볼 수 없는 연습이에요 |
| own_post | 내 연습에는 누를 수 없어요 |
| dislike_not_allowed | 싫어요를 지금은 쓸 수 없어요. 다른 사람 연습에 좋아요를 더 눌러 주세요 |
| dislike_author_limit | 같은 사람에게는 싫어요를 7일에 2번까지 누를 수 있어요 |
| already_shared | 이미 나눈 목표예요 |
| too_many_posts | 나눈 글이 너무 많아요 (200개까지). 예전 글을 정리해 주세요 |
| upload_missing | 녹음이 다 올라가지 않았어요. 다시 올려 주세요 |
| upload_invalid | 올릴 수 없는 녹음 파일이에요 (16MB까지, m4a·webm) |
| minor_public_not_allowed | 만 14세 미만은 "모두에게" 올릴 수 없어요. "우리팀만"을 골라 주세요 |
| team_required | 어느 팀에 보여 줄지 골라 주세요 |
| not_team_member | 그 팀의 팀원이 아니에요 |
| not_team_owner | 팀장만 할 수 있어요 |
| too_many_teams | 팀은 만들기 5개, 들어가기 20개까지예요 |
| minors_closed | 지금은 만 14세 미만의 나눔 가입을 받지 않아요. 연습 기능은 그대로 쓸 수 있어요 |
| app_outdated | 앱을 최신 버전으로 업데이트해 주세요 |

**그 밖**

| 경우 | 문장 |
|---|---|
| storage 413 / recording_too_big | 녹음이 너무 커요 (16MB까지). 조금 짧게 다시 녹음해 주세요 |
| 녹음 15분 넘음 (postArgs) | 녹음이 너무 길어요 (15분까지). 조금 짧게 다시 녹음해 주세요 |
| 목표 날짜 1년 넘음 (postArgs) | 1년보다 오래된 목표는 나눌 수 없어요 |
| storage 415 / unsupported_audio | `upload_invalid` 문장 |
| recording_missing | 녹음을 찾을 수 없어요. 다시 녹음해 주세요 |
| timeout | 인터넷이 느려요. 다시 해 볼까요? |

**친구 결과**

| 결과 | 문장 |
|---|---|
| sent | 요청을 보냈어요 |
| accepted | 친구가 되었어요! 🎉 |
| already_friends | 이미 친구예요 |
| already_sent | 이미 요청을 보냈어요 |
| not_found | 그 닉네임을 찾지 못했어요. 글자를 정확히 확인해 주세요 |
| self | 나에게는 친구 요청을 보낼 수 없어요 |
| blocked_by_me | 차단한 사람이에요. 차단을 먼저 풀어 주세요 |
| limit | 요청이 너무 많아요. 내일 다시 해 주세요 |

**팀 들어가기 결과**

| 상태 | 문장 |
|---|---|
| joined | {team} 팀에 들어왔어요! 🎉 |
| already | 이미 들어가 있는 팀이에요 |
| invalid | 초대 코드가 맞지 않아요. 다시 확인해 주세요 |
| full | 팀 인원이 가득 찼어요 (최대 50명) |
| too_many_teams | `too_many_teams` 문장 |
| rate_limited | 시도가 너무 많아요. 1시간 뒤에 다시 해 주세요 |

**신고 이유 라벨**: §B.3 `REPORT_REASONS`.

### B.7 `src/sharing.test.ts`

CLAUDE.md 체크리스트에 `node src/sharing.test.ts` 추가. 다루는 것:
- 범위 왕복; '나만'·모르는 값 → null. `allowedChoices(true)`; `defaultChoice`.
- `cleanBirthYm`: 미래·1899·13월 거절.
- `minorUntil('2012-12')` = `'2027-01-01'`; `isMinorOn`: 2026-12-31 true, 2027-01-01 false.
- `parseLocalAge`, `parseStoredToken`(만료·깨짐 → null).
- `audioKind`: `file:///…/a.m4a`, `audio/webm;codecs=opus`, `audio/mp4`, `audio/mp4;codecs=mp4a.40.2`, `.wav` → null.
- `postArgs`: 결과에 `recordingUri`·`practiceSec`·`done` 없음; 상세 정리; 101자 상세 값 → 100자; 릭인데 lickFrom 없는 옛 목표 → `{}`; 21자 악기 → 20자; 나만 거절; 우리팀만 + 팀 없음 → Msg; 길이 범위 밖 → null.
- 초대 코드: `' abcd-efgh '` → `'ABCDEFGH'`; O·0·I·1·L 포함, 7·9글자 → null. `formatInviteCode`. `cleanTeamName`.
- `sharingGate` 표 12개 이상: 새 14세 이상, 새 미성년(토큰 있음·없음), member_status 없는 1.0 계정, 정지, 철회, 약관 낡음, 프로필 없음, 서버 꺼짐, loading, error, ready.
- `parseSharingStatus`·`parseFeedRow` 좋은 줄·깨진 줄. `mergePosts`(같은 밀리초·다른 마이크로초 문자열 순서 유지). `nextCursor`(받은 문자열 그대로).
- `reactionPlan`: (L10, D0, mine like) → dislike는 `ok=false, needLikes=1` (`statsWithout`으로 L9가 되므로); 같은 경우 L11 → ok; null → like 항상 ok; dislike → null 항상 ok; 내 글 거절.
- `statsWithChanges`: 실패하면 누르기 전 통계로, 겹친 요청은 실패한 것만 빠짐.
- `goalShareState`: 다른 주인 → `'none'`; 녹음 바뀜 → `'stale'`; 다시 이은 글(`relinkedShare`) → `'stale'`, 저장했다 읽어도 같음. `canManageShare`. `applyServerStats`(없음 → share 제거, 범위 갱신). `urlUsable`·`signedUrlSec`.
- `registerToken`(미성년 + 토큰 없음 → `consent_invalid`, 만료 토큰도 그대로 보냄; 어른 + 만료 → null), `canShareGoalDate`, `compareVersions`, `birthYmFromMinorUntil`.
- `postArgs`: 15분 넘는 녹음·1년 넘은 날짜 → Msg; `p_replace` 기본 false.
- `ageToKeep`, `personErrorMessage`, `isFileGone`, `deleteGoalPost`(폰이 모르는 새 글까지 지움, 못 물어보면 오류), `relinkMissing`, `finishedAnyway`, `createWithCleanup`.
- `sharingGate`: `appOutdated` → `update_app`; 서버 약관이 더 새것 → `update_app`, 아니면 `terms`.
- `noteServerError`·`onAppOutdated`·`appOutdatedSeen`, `isNoAccountError`.
- `joinResultMessage('joined','A')`의 params.
- **SQL 계약 검사** (`node:fs`로 파일 읽기):
  - `supabase/migrations/*.sql`의 모든 `raise exception '<code>'`가 `SERVER_ERROR_CODES` 안에 있고, 모든 코드에 문장이 있음
  - 씨앗 `terms_version` = `TERMS_VERSION`, `consent_version` = `CONSENT_VERSION`
  - `16777216`이 마이그레이션에 있고 `MAX_UPLOAD_BYTES`와 같음; 옛 `20971520`은 없음
  - 약관·동의서 버전 목록(`terms_versions_accepted`, `consent_versions_accepted`)이 씨앗에 있으면 이 앱의 버전이 들어 있음
  - `my_post_for_goal(p_client_goal_id text)`, `p_replace boolean default false`, `finish_post(p_post_id uuid) returns text`가 SQL에 있음
  - 000의 `'not signed in'`이 `'not_signed_in'`으로 고쳐져 있음; 서버가 던지는 코드 = 앱이 아는 코드 (양쪽 다)
  - 이 문서 §A.8 줄 = `SERVER_ERROR_CODES` (30개, 같은 순서)
  - 초대 알파벳 문자열이 SQL에 있음
  - 마이그레이션 SQL에 `\b`가 없음 (PG 정규식 함정)

---

## C. 화면 (담당: C)

### C.1 `SHARING_ENABLED` 스위치

꺼져 있으면 1.0과 **완전히 같게** 동작. 아래는 전부 `SHARING_ENABLED`(`src/features.ts`) 뒤에.
- **TabBar**: `TabId = 'goals'|'tuner'|'metronome'|'player'|'feed'`. `TABS = SHARING_ENABLED ? [...BASE, {id:'feed', icon:'🌏', label: msg('함께')}] : BASE`.
- **App.tsx**
  - `<ShareProvider>`는 `<AuthProvider>` 안. 항상 붙어 있지만 `enabled = SHARING_ENABLED && isConfigured`, 꺼져 있으면 아무 호출도 안 함.
  - `{SHARING_ENABLED && <View style={screen('feed')}><FeedScreen active={tab==='feed'} /></View>}`.
  - 배지: `feed: incomingRequests > 0 ? String(incomingRequests) : undefined`.
- **GoalCard**: 나눔 버튼은 스위치 켜졌을 때만.
- **AccountSheet**: 나눔 게이트는 스위치 켜졌을 때만.
- **GoalsScreen**: 나눔 시트·3버튼 삭제 대화창은 스위치 켜졌을 때만.
- **웹 녹음 형식**(C.2)도 스위치 켜졌을 때만.

### C.2 녹음 바꾸기

- **`useToneRecorder.ts`**: `stop()`의 반환에 `durationMs: number` 추가.
  - Rig 녹음: `Date.now() - toneStart` (toneStart를 null로 만들기 **전에** 계산)
  - expo 녹음: `recMs.current`, 0이면 시작 시각부터 지난 시간
- **GoalsScreen**: 멈출 때 새 `recordingUri`와 함께 `recordingSec: Math.round(durationMs/1000)` 저장 (0이면 저장 안 함). 새 녹음은 `share`를 그대로 두고, URI가 달라서 `stale`로 보임.
- **`live.web.ts`**: 스위치 켜짐이면 형식 순서 `['audio/mp4;codecs=mp4a.40.2', 'audio/webm']`, 꺼짐이면 지금 그대로 `['audio/webm', 'audio/mp4']`.
- **`useToneRecorder.ts`** 웹 프리셋: 스위치 켜짐이면 `web: { mimeType: pickWebMime(), bitsPerSecond: 128000 }` — `pickWebMime()`은 위 목록에서 `typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(...)`인 첫 값, 없으면 `'audio/webm'`.
- **GoalForm** 상세 입력칸에 `maxLength={DETAIL_MAX}` (100).

### C.3 `src/sharing/ShareProvider.tsx`

```ts
type Sharing = {
  enabled: boolean; gate: GateStep; status: SharingStatus | null; statusError: boolean;
  localAge: LocalAge | null; saveLocalAge(a: LocalAge | null): Promise<void>;   // AsyncStorage LOCAL_AGE_KEY (loadSetting/saveSetting), null이면 지움
  consentToken: string | null; setConsentToken(t: string | null): Promise<void>; // AsyncStorage CONSENT_TOKEN_KEY {token, expiresAt}, 만료 시 자동 null
  stats: ReactionStats | null; setStats(s: ReactionStats): void;
  teams: Team[]; incomingRequests: number;
  refresh(): Promise<void>;           // status → (ready면) stats·teams·친구 요청 수
  register(): Promise<void>;          // registerToken(localAge, 저장된 토큰, 오늘, 지금)으로 보낼 토큰을 정함 (미성년 답인데 토큰 없음 → consent_invalid로 멈춤, AGE-2)
                                      // → registerMember(token) → 토큰 지움 → 어른 답이면 localAge 지움(ageToKeep) → refresh
                                      // consent_invalid / minors_closed 면 토큰 지움 (guardian 단계로 돌아감)
  acceptTerms(): Promise<void>;
};
export function ShareProvider({ children }: { children: ReactNode }): JSX.Element;
export function useShare(): Sharing;
```

- `auth.userId`가 바뀔 때, AppState가 `active`가 될 때, 함께 탭을 열 때 refresh.
- 사용자가 바뀌면 팀·통계를 비우고 `clearAudioUrls()` (토큰은 유지: 아이가 로그인하는 순간이 바로 사용자 변경이므로).
- 서버가 "가입함"이라고 하면(이미 가입한 계정으로 로그인), 그리고 로그아웃·탈퇴하면 만 14세 이상 나이 답을 지움 (E2E-1). 만 14세 미만 답은 남김.
- 게이트는 B의 `sharingGate`로 계산. `appOutdated`는 `appOutdatedSeen()`으로 시작하고 `onAppOutdated`로 들음 (TERMS-1).
- 저장된 보호자 토큰은 읽을 때 만료됐으면 버림 (그래서 앱을 30분 넘게 껐다 켜면 보호자 동의를 다시 해야 함).

### C.4 컴포넌트·화면 (새 파일)

| 파일 | props | 역할 |
|---|---|---|
| `src/components/SharingGate.tsx` | `{ notify: Notify; children: ReactNode; compact?: boolean; footer?: ReactNode }` | `useShare().gate`에 맞는 단계 화면, `ready`면 `children`. AccountSheet에서 export한 `LoginSteps`, `ProfileForm`, `NotConfigured`와 `GuardianPanel`을 안에 넣음. 로그인 상태이고 ready가 아니면 `footer`를 아래에 그림. 모달 겹치기 없음 |
| `src/components/GuardianPanel.tsx` | `{ birthYm: string \| null; onDone: (token: string) => void; onCancel: () => void; onNotMinor: () => void; notify: Notify }` | 보호자 화면. `createGuardianClient()`와 `guardian.ts` 사용. `birthYm`은 SharingGate가 **저장된 나이 답(`minorUntil`)에서 다시 계산해 넘김**(`birthYmFromMinorUntil`) → 있으면 고칠 수 없게 보여 주기만 하고 `나이를 잘못 골랐나요? 문의: {email}` 줄 (AGE-1). 없을 때만 입력칸. `onNotMinor`는 보호자 인증번호 확인 **뒤** 서버가 `not_minor`라고 했을 때만 |
| `src/components/ShareSheet.tsx` | `{ visible; goal: Goal \| null; onClose; onSaved: (g: Goal) => void }` | 목표 하나 나누기·관리. `Sheet` + `overlay={dialogView}` |
| `src/screens/FeedScreen.tsx` | `{ active: boolean }` | 🌏 함께 탭, 게이트를 그 자리에 |
| `src/components/FeedCard.tsx` | `{ post: FeedPost; playing: boolean; player: PlayerState; onPlay; onSkip; onRate; onReact: (next: Reaction \| null) => void; onReport: (r: ReportReason) => void; onBlock; onAudience; onStopSharing; stats: ReactionStats \| null; busy: boolean }` | 글 하나. `⋯`가 그 자리에서 펼쳐지고 신고 이유도 그 자리에서 |
| `src/components/FriendsSheet.tsx` | `{ visible; onClose }` | FeedScreen에서만 엶 |
| `src/components/TeamsSheet.tsx` | `{ visible; onClose }` | FeedScreen에서만 엶; 팀 자세히는 같은 시트 안에서 펼침 |

**바뀌는 파일**
- **AccountSheet**
  - `LoginSteps`, `ProfileForm`, `NotConfigured`, `type Notify`, 그리고 새 `AccountActions`(로그아웃 + 회원 탈퇴 확인; 지금 `MyInfo`에 있는 버튼을 떼어 냄) export.
  - 스위치 켜짐이면 본문을 `<SharingGate notify={notify} footer={<AccountActions notify={notify} />}>`로 감싸고 children은 `MyInfo`. → **어느 단계에서도 로그아웃·탈퇴 가능** (Apple 5.1.1(v), 개인정보 삭제권).
  - `MyInfo`에 미성년이면 `보호자 동의: {email}` 줄.
  - 탈퇴 확인 문장 교체 (C.9).
- **GoalCard**: 새 props `shareState: 'none'|'uploading'|'shared'|'stale'`, `likeCount: number | null`, `onShare: () => void`.
- **GoalsScreen**
  - `ShareSheet` 상태를 가짐.
  - 활성이고 게이트 `ready`일 때, `share.ownerId === userId`인 목표만 모아 `getMyPostStats` → `applyServerStats`로 범위·팀 갱신, 결과에 없으면 `myPostForGoal`로 한 번 더 물어보고 `relinkMissing` (서버에 다른 글이 있으면 그 글로 다시 이음, 정말 없을 때만 `share` 제거, VC-1).
  - 머리 단추(📅 👤 🎸 ⚙️)는 좁은 화면에서 줄바꿈 (E2E-3)
  - 삭제 대화창(아래 C.5).

### C.5 흐름

**나눔 준비** (`SharingGate`, FeedScreen·ShareSheet·AccountSheet에서 같음)
1. `age`
   - 태어난 해: 숫자 4자리 입력, 기본값 없음. 태어난 달: 1–12 칩, 기본값 없음.
   - [다음] → `cleanBirthYm` → `saveLocalAge({minorUntil: 미성년이면 minorUntil(ym) 아니면 null, savedAt})`.
   - `birthYm`은 보호자 화면용으로 컴포넌트 상태에만. 저장 안 함.
   - 아래에 `나이를 잘못 골랐나요? 문의: {email}` 줄 (age·guardian 단계 둘 다).
   - **한 번 고른 나이는 앱에서 다시 고를 수 없음** (AGE-1·D2: 아이가 나이를 바꿔 보호자 동의를 건너뛰지 못하게). 잘못 골랐으면 문의 메일 → 운영자가 고침.
2. `guardian`
   - 아이 화면: [보호자가 왔어요] → `GuardianPanel`; [나중에 할게요] → 닫기.
   - 생년월은 저장된 답에서 다시 계산해 잠근 채로 보여 줌 (앱이 다시 켜져도 같음). 저장된 답에서 계산할 수 없을 때만 보호자가 입력.
   - [이미 가입했어요 → 로그인]: 이미 가입한 아이가 로그아웃했거나 기기를 바꿨을 때. `sendCode(email, {createUser:false})` — **새 계정은 안 만듦**, 없는 이메일이면 `이 이메일로 가입한 계정이 없어요`. 로그인 뒤에는 서버의 가입 상태로 다음 단계가 정해짐 (탈퇴도 할 수 있게).
3. `GuardianPanel`
   1. 동의 내용 (C.9 보호자 문장).
   2. 보호자 이메일 → [인증번호 받기] → `sendGuardianCode`. 60초 다시 보내기 타이머(`resendLeft` 재사용).
   3. 6자리 코드 + 체크박스 2개(둘 다 필수).
   4. [동의하기] → `confirmGuardianConsent` → `setConsentToken(token)`(30분 저장). 에러가 `not_minor`(인증번호 확인 뒤 서버가 판단, 폰에서 먼저 판단하지 않음)면 `onNotMinor()` → `saveLocalAge({minorUntil:null,…})` (서버가 잠긴 생년월로 다시 계산한 결과 — 보호자가 나이를 새로 입력할 수 없음, D2) 후 안내. `minors_closed`면 안내 후 닫기. `app_outdated`(동의서 버전이 낡음)면 `update_app` 단계로.
   5. 완료 화면 → [자녀에게 돌려주기].
4. `login`: 기존 `LoginSteps` + 미성년이면 안내 한 줄.
5. `register`: 약속 화면. 버튼 위에 `[약속할게요]를 누르면 이용약관(불쾌한 콘텐츠·괴롭힘 무관용)과 개인정보처리방침에 동의하는 거예요.` + 두 문서 링크. [약속할게요] → `register()`. 함께 탭·나눔 시트처럼 `footer`가 없는 곳에서는 아래에 `이메일: {지금 로그인한 이메일}` + [로그아웃] — 보호자 이메일로 들어온 아이가 여기서 나가 자기 이메일로 다시 로그인할 수 있게 (E2E-2).
6. `terms`: 다시 동의 화면 → `acceptTerms()`.
7. `profile`: 기존 `ProfileForm` + 제목.
8. `update_app`: `📲 앱을 최신 버전으로 업데이트해 주세요` + `나눔 약속이 바뀌어서 이 버전의 앱으로는 나눔을 쓸 수 없어요. 목표·녹음·튜너 같은 연습 기능은 그대로 쓸 수 있어요.` + 문의 줄 (TERMS-1).
9. `suspended`, `consent_withdrawn`, `error`, `loading`, `server_off`: 안내 화면.

**목표 나누기** (GoalCard `📤 나누기`)
- **보이는 조건**: 스위치 켜짐, 녹음 있음, 녹음·카운트인 중 아님, `shareState === 'none'`, **목표 날짜가 1년 안** (`canShareGoalDate`, DATE-1. 오래된 목표는 시트에서 `1년보다 오래된 목표는 나눌 수 없어요`).
- **시트**는 게이트가 ready가 아니면 게이트를 그 자리에. ready면:
  1. 미리 보기: 제목, `describeGoal`, 악기, 종류, 날짜, 길이.
  2. `allowedChoices(status.minor)` 칩, 기본값 `defaultChoice`.
  3. 우리팀만: 팀 2개 이상이면 팀 칩, 1개면 자동 선택, 0개면 안내.
  4. 개인정보 안내.
  5. [📤 올리기]
     - 우리팀만인데 고른 팀에서 이미 나갔으면 서버에 묻기 전에 멈춤 (TEAM-1: 옛 글이 그대로 남게).
     - `sharePost(…, {userId, replace, onCreated})` 호출, `onCreated`에서 `goal.share = {…status:'uploading'}` 저장 (바꾸기 중에는 저장 안 함 — 실패하면 옛 글을 계속 관리할 수 있게).
     - 성공: `status:'ready'`, `goal.visibility` = 고른 값.
     - 스피너, 버튼 잠금, 자동 재시도 없음.
     - 실패: 문장 표시, 카드에 `⚠️ 이어서 올리기` → `sharePost` 다시(서버가 같은 초안 재사용, 진행 중이면 그 약속에 합류).
     - `already_shared`(서버에는 이미 다 올라간 글이 있음: 올린 뒤 앱이 꺼졌거나 폰의 기록이 사라짐) → `myPostForGoal`로 그 글을 찾아 폰 기록을 다시 이음(`relinkedShare`) + `이미 나눈 목표예요` (ACCT-1). 서버의 녹음이 지금 녹음인지 모르므로 카드는 `stale` → [🔄 새 녹음으로 바꾸기]가 보임.
     - 이미 하루 10개를 나눴으면 `나누기는 하루에 10개까지예요. 내일 다시 해 주세요`.
     - **다른 계정으로 나눈 목표**면 먼저 `다른 계정으로 나눈 목표예요. 이 계정으로 새로 나눌까요?` → [📤 올리기]/[취소] (ACCT-1: 그 계정의 기록을 덮으니까).
- **관리 모드** (`shared` 또는 `stale`; **게이트 ready 불필요**, `canManageShare`만 확인)
  - 개수·숨김 안내 (개수는 게이트 ready일 때만 불러옴)
  - [공개 범위 바꾸기] → 칩 → [저장] → `changeAudience` (W 게이트라 정지 등이면 서버 에러 문장)
  - [나눔 그만하기] → 확인 → `deleteGoalPost`(폰이 아는 글이 없으면 서버에 있는 이 목표의 글까지 지움) → `goal.share` 제거. 못 물어봤으면 오류를 보이고 기록을 남김
  - stale: [🔄 새 녹음으로 바꾸기] → 확인(`좋아요·싫어요는 처음부터 다시 시작해요.` + `새 녹음이 다 올라갈 때까지 예전 녹음이 그대로 보여요.`) → 같은 범위로 `sharePost(…, {replace: true})`. **`deletePost`를 먼저 부르지 않음** — 서버가 새 글이 공개되는 순간 옛 글을 지우고(`finish_post`) 앱이 옛 파일을 지움. 중간에 실패하면 옛 글이 그대로 (REPL-1).
    - 녹음이 바뀐 뒤의 **초안**(`uploading`)이었으면: `myPostForGoal`로 서버 상태를 먼저 봄. 서버에서는 이미 ready면 바꾸기로, 아니면 그 초안(과 폰이 모르는 다른 초안)을 지우고 새로 (예전 녹음 파일이 다시 쓰이지 않게).
- **나눈 목표 지우기**: `canManageShare`면 대화창 [폰에서만 지우기] / [나눈 글까지 지우기](먼저 `deleteGoalPost`, 실패하면 목표도 안 지움) / [취소]. 다른 계정으로 나눈 목표면 `다른 계정으로 나눈 글이라 폰에서만 지울 수 있어요` + [폰에서만 지우기] / [취소].

**피드** (`FeedScreen`)
- 머리
  - `🌏 함께`
  - 버튼 [👥 친구 •n] [🎺 팀] [🔄]
  - 연락 줄 `🚩 신고·문의: everypracticeandpeace@gmail.com` (`mailto:`)
- `stats`로 통계 줄.
- 범위 칩 [전체] [친구] [팀] [내 글]. 팀은 팀 2개 이상이면 팀 칩.
- 목록
  - `getFeed` 20개씩, `FlatList` + `onEndReached` + [더 보기] 대비 버튼
  - 네이티브는 당겨서 새로고침, 🔄는 항상 보임
  - 탭을 열 때마다 한 번 `cleanupMyFiles()` (조용히)
  - 글은 메모리에만, 저장 안 함
- 재생
  - `useAudioPlayer` 하나. ▶️ → `getAudioUrl(path)` → `player.replace({uri})` → `play`
  - 주소는 `getAudioUrl(path, {needSec})` — needSec = (길이 − 지금 위치) ÷ 재생 속도, 길이를 모르면 15분 (URL-1)
  - 재생 오류면 `getAudioUrl(path, {fresh:true, needSec})`로 **한 번만** 다시 받아 **멈춘 위치부터** 이어서 (다 불러온 뒤 `seekTo`); 또 실패하면 `이 녹음을 재생하지 못했어요` (웹이 실패 하나를 두 번 알려 줘도 안내는 한 번, E2E-4). 주소를 받는데 파일이 없다고 하면(그사이 지워짐·범위가 바뀜) `지워졌거나 볼 수 없는 연습이에요` + 카드를 뺌 (E2E-10). 멈췄다 다시 누를 때도 남은 시간이 모자라면 새 주소로 같은 위치부터
  - `PlayerBar` 재사용(5초 이동, 0.5–1.5배)
  - 탭을 떠나면(`active` false) 멈춤
- 반응
  - 같은 버튼 다시 누르면 취소, 다른 버튼이면 바꾸기
  - 먼저 `reactionPlan`; 안 되면 `needLikes`로 대화창
  - 낙관적 갱신 → `setReaction` → 서버 값으로 교체 + `setStats`; 에러면 글과 통계를 함께 되돌림(`statsWithChanges` — 인터넷이 끊겨 통계를 다시 못 받아도 안 된 좋아요가 남지 않음, STATS-1)
  - 요청이 겹치면(빠르게 여러 번 누름) 늦게 온 예전 답이 덮지 않게, 다 끝난 뒤 `getReactionStats`로 한 번만 서버 값으로 맞춤. 답이 늦어 못 받으면 그 글의 지금 상태를 다시 받음
  - 바쁠 때 버튼 잠금
- 새로고침(첫 쪽)에 실패했는데 예전 글이 남아 있으면 오류 줄 + [다시]를 **목록 맨 위**(범위 칩 아래)에 (E2E-5).
- 그 사이 사라진 글(`not_found`): 재생·반응·신고·범위 바꾸기에서 `지워졌거나 볼 수 없는 연습이에요`를 띄우고 카드를 목록에서 뺌. [나눔 그만하기]면 이미 지워진 것이니 말없이 뺌
- 내 글: 버튼 대신 개수 줄, 숨김이면 `🙈 이 글은 지금 다른 사람에게 숨겨져 있어요. 문의: {email}` (신고·운영자·동의 철회 어느 경우든 같은 문장).
- `⋯`
  - 남의 글: [🚩 신고] (그 자리 이유 칩 → [신고하기] → 목록에서 뺌) / [🚫 차단] (확인 → `blockUser` → 그 사람 글 전부 뺌. 그사이 탈퇴한 사람이면 `취소된 요청이거나 지금은 찾을 수 없는 사람이에요` + 글을 뺌)
  - 내 글: [🌏 공개 범위] / [🗑 나눔 그만하기]

**친구·팀** (문장은 C.9). 확인은 전부 `Sheet` overlay 대화창.
- 요청 답하기·차단·사람 신고에서 `not_found`(그사이 취소·탈퇴)면 `personErrorMessage` 문장 + 목록 다시 받기 (VC-3). 팀에서 `not_team_owner`·`not_team_member`·`not_found`면 팀 목록을 다시 받음.
- 친구 목록·받은 요청·팀원 줄마다 `⋯` → [🚩 이 사람 신고](그 자리 이유 칩 → [신고하기] → `reportUser`) / [차단].
- 초대 코드: `<Text selectable>`. [📨 코드 보내기]는 RN `Share.share({message})`; 웹에서 `navigator.share`가 없으면 `navigator.clipboard.writeText` 후 `코드를 복사했어요`.

### C.6 접근성

- 좋아요 버튼: `accessibilityLabel` "좋아요 {n}개", `accessibilityState.selected`.
- 싫어요 버튼: 라벨 "싫어요", 힌트 "남은 싫어요 {n}번".
- `⋯`: 라벨 "더 보기 (신고·차단)".
- 반응 버튼은 보통 크기(`small` 아님), 최소 44pt.
- 선택 상태는 굵은 글씨 + 진한 테두리 (색만으로 표시 안 함).
- 범위 라벨은 아이콘 + 글자.
- 새 애니메이션 없음.

### C.7 네트워크

- RPC 15초 타임아웃, 업로드는 타임아웃 없음(진행 중 합류).
- 자동 업로드 재시도 없음.
- 실시간·푸시 없음.

### C.8 플랫폼

- 웹은 당겨서 새로고침이 없어 🔄 항상 표시.
- 웹은 앱 안 대화창(`useDialog`) 사용.
- 웹 좁은 창: 아래 탭 이름의 글씨 크기를 탭 한 칸의 실제 너비로 계산 (`adjustsFontSizeToFit`가 웹에서 안 됨, E2E-13). 태어난 달·공개 범위 칩은 줄바꿈 (E2E-6·7·8).
- 보호자 클라이언트는 모든 플랫폼에서 메모리 전용 (토큰만 AsyncStorage에 30분).

### C.9 새로 보이는 문장 전부 (`t()` 원문; `messages.ts`와 13개 언어에 글자 그대로)

**이미 있는 문장 재사용 (새로 넣지 말 것 — 넣으면 Dict 키 중복으로 tsc 실패)**: 확인, 취소, 닫기, 저장, 다음, 듣기, 전체, 기타, 친구만, 우리팀만, 모두, 로그아웃, 회원 탈퇴, 인증번호 받기, 이용약관, 개인정보처리방침. 범위 라벨은 코드에서 `` `👥 ${t('친구만')}` ``로 만듦. **C는 추가 전에 `KO_MESSAGES`와 대조하는 중복 검사(작은 node 스크립트)를 돌릴 것.**

**게이트**
- 함께
- 🎂 태어난 해와 달을 알려 주세요
- 만 14세 미만이면 보호자 동의가 먼저 필요해서 물어봐요. 서버에는 만 14세 미만일 때만 제한이 풀리는 날(태어난 달로 계산)을 저장해요.
- 태어난 해 (예: 2010)
- 태어난 달
- 태어난 해를 숫자 4자리로 적어 주세요
- 태어난 달을 골라 주세요
- 아직 오지 않은 날짜예요
- 나이를 잘못 골랐나요? 문의: {email}
- 👨‍👩‍👧 보호자 동의가 먼저 필요해요
- 만 14세 미만은 나눔을 쓰려면 부모님 등 보호자의 동의가 필요해요. 보호자에게 폰을 건네주세요.
- 보호자가 왔어요
- 나중에 할게요
- 동의하지 않아도 목표·녹음·튜너·메트로놈·플레이어는 그대로 쓸 수 있어요.
- 이제 내 이메일로 로그인해요. 보호자 이메일과 달라야 해요.
- 🤝 나눔 약속
- 다른 사람을 아프게 하는 말·녹음은 올리지 않아요.
- 남의 녹음·원곡 음원을 내 것처럼 올리지 않아요.
- 이름·학교·전화번호 같은 개인정보는 올리지 않아요.
- 신고가 많은 글은 숨겨지고, 규칙을 어기면 나눔이 막힐 수 있어요.
- 약속할게요
- [약속할게요]를 누르면 이용약관(불쾌한 콘텐츠·괴롭힘 무관용)과 개인정보처리방침에 동의하는 거예요.
- 이미 가입했어요 → 로그인
- 이미 가입한 이메일로만 들어갈 수 있어요. 메일로 오는 숫자 6자리를 적어 주세요.
- 이 이메일로 가입한 계정이 없어요
- 앱을 최신 버전으로 업데이트해 주세요  (화면 제목은 앞에 `📲 `를 코드에서 붙임; 같은 문장이 `app_outdated` 에러 문장)
- 나눔 약속이 바뀌어서 이 버전의 앱으로는 나눔을 쓸 수 없어요. 목표·녹음·튜너 같은 연습 기능은 그대로 쓸 수 있어요.
- 전화번호처럼 보이는 닉네임은 쓸 수 없어요  (`src/auth/profile.ts` validateNickname, SR-12)
- 이용약관이 바뀌었어요. 다시 읽고 약속해 주세요.
- 나눔에 쓸 닉네임과 주 악기를 정해 주세요
- 규칙 위반으로 {date}까지 나눔이 막혔어요.
- 문의: {email}
- 보호자 동의가 철회되어 나눔을 쓸 수 없어요.
- 준비 중…
- 나눔 정보를 불러오지 못했어요
- 다시 시도

**보호자**
- 보호자 동의
- 안녕하세요. 자녀가 Practice and peace의 나눔(연습 녹음 공유) 기능을 쓰려고 해요. 아래 내용을 읽고 동의해 주세요.
- 모으는 정보
- 자녀: 이메일, 닉네임·주 악기·프로필 이모지, 제한이 풀리는 날(태어난 달로 계산), 나누기로 고른 녹음과 목표 내용, 좋아요·싫어요, 친구·팀, 신고·차단 기록
- 보호자: 이메일 (동의 확인용. 가려진 형태와 해시값(되돌리기 어려운 값)으로만 보관)
- 목적: 연습 녹음 나눔과 피드백, 안전한 운영(신고·차단)
- 보관 기간: 자녀가 탈퇴할 때까지. 동의를 철회하면 7일 안에 자녀 계정과 녹음을 지워요.
- 저장 위치: Supabase (미국 회사, 아시아 지역 서버)
- 동의하지 않을 권리: 동의하지 않아도 연습 기능은 모두 쓸 수 있고, 나눔만 못 해요.
- 만 14세 미만은 "모두" 공개를 쓸 수 없고 친구·팀에게만 나눌 수 있어요. 어른이 먼저 친구 요청을 보낼 수도 없어요.
- 동의 철회·문의: {email}
- 보호자 안내 전문 보기
- 자녀가 알려 준 태어난 해·달: {ym}
- 자녀의 태어난 해와 달을 적어 주세요
- 보호자 이메일
- 보호자 이메일로 받은 숫자 6자리를 적어 주세요
- 위 내용을 읽고 자녀의 개인정보 수집·이용에 동의해요
- 저는 이 자녀의 법정대리인(부모님 등)이에요
- 동의하기
- 두 가지 모두 체크해 주세요
- ✅ 동의가 끝났어요. 이제 폰을 자녀에게 돌려주세요.
- 30분 안에 자녀의 이메일로 로그인해 주세요.
- 자녀에게 돌려주기
- 보호자가 알려 준 나이로는 만 14세 이상이에요. 보호자 동의 없이 가입할 수 있어요.

**나눔 시트·목표 카드**
- 📤 연습 나누기
- 📤 나누기
- 이 연습 나누기
- 누구에게 보여 줄까요?
- 친구가 된 사람만 들을 수 있어요
- 고른 팀의 팀원만 들을 수 있어요
- 로그인한 모든 이용자가 들을 수 있어요
- 만 14세 미만은 "모두"를 고를 수 없어요
- 아직 팀이 없어요. 🌏 함께 탭 → 🎺 팀에서 만들거나 초대 코드로 들어가 주세요.
- 어느 팀에 보여 줄까요?
- 녹음과 제목에 이름·학교·연락처를 넣지 마세요.
- 📤 올리기
- 올리는 중… 앱을 켜 둔 채로 기다려 주세요
- 🎉 나눴어요! 🌏 함께 탭에서 볼 수 있어요
- 올리지 못했어요
- ⚠️ 이어서 올리기
- 나눈 연습 관리 (좋아요 {n}개)
- 👍 {likes} · 👎 {dislikes} (👎는 나만 보여요)
- 🙈 이 글은 지금 다른 사람에게 숨겨져 있어요. 문의: {email}  (예전 "🙈 신고가 여러 번 들어와 잠시 숨겨졌어요…"는 지움 — 숨김 이유가 신고만이 아님)
- 공개 범위 바꾸기
- 나눔 그만하기
- 나눔을 그만할까요?
- 서버에 올린 녹음과 받은 좋아요·싫어요가 지워져요. 폰의 목표와 녹음은 그대로예요.
- 그만하기
- 녹음을 새로 했어요. 새 녹음으로 바꿀까요?
- 좋아요·싫어요는 처음부터 다시 시작해요.
- 새 녹음이 다 올라갈 때까지 예전 녹음이 그대로 보여요.
- 🔄 새 녹음으로 바꾸기
- 다른 계정으로 나눈 목표예요. 이 계정으로 새로 나눌까요?
- 이미 나눈 목표예요
- 나누기는 하루에 10개까지예요. 내일 다시 해 주세요
- 1년보다 오래된 목표는 나눌 수 없어요
- 녹음이 너무 길어요 (15분까지). 조금 짧게 다시 녹음해 주세요
- 나눈 목표예요
- 폰에서만 지울까요, 나눈 글까지 지울까요?
- 폰에서만 지우기
- 나눈 글까지 지우기
- 다른 계정으로 나눈 글이라 폰에서만 지울 수 있어요

**피드**
- 👥 친구
- 🎺 팀
- 새로고침
- 🚩 신고·문의: {email}
- 👍 {likes}번 응원했어요 · 👎 {left}번 쓸 수 있어요
- 좋아요 {n}번 더 → 👎 1번 더
- 친구
- 팀
- 내 글
- 아직 올라온 연습이 없어요. 📒 목표에서 녹음하고 📤 나누기로 첫 연습을 올려 봐요! 🐣
- 친구를 추가하면 친구의 연습이 여기 보여요.
- 팀에 들어가면 팀 연습이 여기 보여요.
- 아직 나눈 연습이 없어요.
- 📡 인터넷 연결을 확인해 주세요
- 다시
- 더 보기
- {date} 연습
- 알 수 없는 사용자
- 이 녹음을 재생하지 못했어요
- 좋아요 {n}
- 싫어요
- 좋아요 {n}개
- 남은 싫어요 {n}번
- 싫어요를 지금은 쓸 수 없어요
- 싫어요는 다른 사람 연습에 좋아요를 10번 누를 때마다 1번 쓸 수 있어요. 앞으로 좋아요 {n}번 더!
- 더 보기 (신고·차단)
- 🚩 신고
- 🚫 차단
- 🌏 공개 범위
- 🗑 나눔 그만하기
- 무엇이 문제인가요?
- 신고하기
- 신고했어요. 운영자가 24시간 안에 확인할게요. 이 글은 이제 안 보여요.
- 이 사람도 차단
- {nickname}님을 차단할까요?
- 서로의 글이 안 보이고, 친구 관계가 끊기고, 친구 요청·좋아요·싫어요도 막혀요. 상대에게는 알리지 않아요.
- 차단하기
- 차단했어요

**친구**
- 닉네임으로 친구 요청
- 친구 닉네임 (정확히)
- 요청 보내기
- 받은 요청
- 보낸 요청
- 내 친구 ({n})
- 🚫 차단한 사람
- 수락
- 거절
- 친구 끊기
- 차단
- 차단 풀기
- 🚩 이 사람 신고
- 신고했어요. 운영자가 24시간 안에 확인할게요.
- 아직 친구가 없어요. 친구의 닉네임을 정확히 적어 요청을 보내 봐요.
- 취소된 요청이거나 지금은 찾을 수 없는 사람이에요
- {nickname}님과 친구를 끊을까요?
- 서로의 친구만 글이 더 이상 안 보여요.

**팀**
- 팀 만들기
- 팀 이름 (2~20자)
- 만들기
- 초대 코드로 들어가기
- 초대 코드 8글자
- 들어가기
- {name} · {n}명
- 👑 팀장
- 초대 코드
- 📨 코드 보내기
- 코드 새로 만들기
- 코드를 새로 만들까요?
- 예전 코드로는 더 이상 들어올 수 없어요.
- 초대 코드는 팀장에게 물어보세요.
- Practice and peace에서 우리 팀에 들어와요! 초대 코드: {code}
- 코드를 복사했어요
- 팀원
- 내보내기
- {nickname}님을 팀에서 내보낼까요?
- 초대 코드도 새로 바뀌어요. 예전 코드로는 더 이상 들어올 수 없어요.  (내보내기 확인 창 설명, SR-08)
- 팀 나가기
- 팀을 나갈까요?
- 팀장이 나가면 가장 먼저 들어온 팀원이 팀장이 돼요. 혼자면 팀이 지워져요.
- 팀 지우기
- 팀을 지울까요?
- 이 팀에 나눈 글은 쓴 사람만 볼 수 있게 바뀌어요.
- 아직 팀이 없어요. 팀을 만들거나 초대 코드로 들어가 봐요.

**계정**
- 보호자 동의: {email}
- 닉네임·프로필과 나눈 녹음·좋아요·친구·팀이 서버에서 지워지고 되돌릴 수 없어요.\n신고받은 적이 있으면 그 기록은 닉네임·글 제목과 함께 1년 남아요 (만 14세 미만은 닉네임도 지워요).\n이 폰에 저장된 목표·녹음은 그대로 남아요.

  (지금의 탈퇴 확인 문장을 대신함. 옛 문장은 다른 곳에서 안 쓸 때만 `messages.ts`에서 지움.)

**그리고 §B.6의 모든 문장** (신고 이유 라벨 포함).

---

## D. 문서·규정 (담당: A)

> **2차 검토 뒤 (2026-12-22)**: 1.1 문서는 초안 파일 `docs/privacy-1.1.html`, `docs/terms-1.1.html`, `docs/guardian.html`에 있어요 (D-7에 `privacy.html`·`terms.html`로 옮김, CHECKLIST 8-4). 세 파일 모두 맨 위에 📝 초안 카드가 있고 D-7에 지워요. 아래 1–4의 내용에 더해 2차 검토에서 바뀐 것:
> - 보관: 기간이 끝난 것은 **하루 안에 자동 삭제**(매일 정리), 올리다 만 글의 녹음 파일은 **다음에 함께 탭을 열 때, 늦어도 7일 안에**(RET-1). 신고 기록은 **신고된 사람이 탈퇴한 뒤 1년까지 닉네임(과 글 제목)만** 남기고(탈퇴할 때 만 14세 미만이거나 동의가 철회된 회원은 닉네임도 지움 → 보호자 안내·동의 글은 그대로 `guardian-1`), 처리가 끝난 신고는 처리 1년 뒤 삭제(D6). 로그인 기록은 Supabase 로그 보관 기간(요금제별), DB 감사 로그는 끄고, 남은 로그인 기록은 90일 뒤 삭제(LOG-1·D12).
> - §8: 재생 링크는 시간이 지나면 끊김(보통 30분, 긴 녹음은 최대 1시간). **숨긴 글은 그 순간부터 새 링크를 안 주고** 이미 나간 링크는 시간이 지나면 끊김(파일은 다시 보이게 할 수 있게 둠). 검토 뒤 글을 지우거나 동의가 철회되면 운영자가 파일도 지움. 이미 받아 간 사람이 복사해 둔 것은 지울 수 없음(RLS-2).
> - 동의 철회는 만 14세가 지나도 계속 나눔을 멈춤 (WD-1). 계속 쓰려면 문의.
> - 한도 16MB·15분 (D10). 나이 답은 앱에서 못 바꿈, 문의 메일로 (AGE-1·D2).
> - 영어 방침에 "5. How we destroy data"를 넣고 6–10 번호를 한국어와 맞춤 (DOC-2).
> - 약관 §7·§10: 팀원을 내보내면 초대 코드가 바뀜, 어린이 안전 신고는 한 사람이 같은 아이에게 7일에 1번만 바로 숨김(D3), 차단하면 **내가 상대 글에 남긴 반응만** 지워짐(D4), 신고 기록 1년(D6). 싫어요 문장은 그대로(§E.7 주인 확인 전).
> - 보호자 안내: §2에 토큰·임시 계정 "만료 후 하루 안에 자동 삭제", §3에 D3, §5에 WD-1·파일 삭제(RLS-2). **§1 "동의 내용"은 앱 화면 글과 글자 그대로 같아야 해서 손대지 않음** (바꾸면 `guardian-2`).

1. **`docs/privacy.html`** (한국어·영어; 방침 §10에 따라 1.1 **7일 전** 공개)
   - "회원가입·공유 기능이 없어서" 안내 교체. Supabase 줄의 "(곧 업데이트 예정)" 삭제.
   - §1 항목
     - 만 14세 미만 여부와 "제한이 풀리는 날(태어난 달로 계산)". 생년월 자체는 저장 안 하지만 이 날짜로 태어난 달을 알 수 있음을 밝힘
     - 보호자 이메일(해시값과 가린 형태), 동의 시각·방법·버전
     - 나눈 녹음(목소리 포함 가능), 목표 내용, 공개 범위
     - 친구·팀
     - 반응(남에게는 개수만)
     - 신고(신고 당시 글 제목 포함)·차단·정지
     - 요청 횟수 기록
   - "내가 고른 녹음만 올라가요."
   - §2 보관: 올리다 만 글 24시간(녹음 파일은 다음에 함께 탭을 열 때, 늦어도 7일 안), 보호자 토큰 30분, 가입 안 마친 계정 7일(보호자 확인용 임시 계정 1일), 횟수 기록 2일 — 모두 만료 후 하루 안에 자동 삭제. 그 밖은 삭제 때까지. 탈퇴하면 녹음 파일 삭제, 남은 파일은 운영자가 7일 안에 삭제. 신고 기록은 신고된 사람이 탈퇴한 뒤 1년까지(닉네임·글 제목만, 만 14세 미만·동의 철회 회원은 닉네임도 지움), 처리 끝난 신고는 처리 1년 뒤. 로그인 기록 90일. Supabase 로그·백업은 Supabase 보관 기간.
   - §3: 다른 이용자가 내가 나눈 것을 녹음할 수 있음.
   - §4: Supabase가 녹음 저장; 신고 알림에는 개인정보 없음.
   - §6: 보호자 권리.
   - §7: 만 14세 미만 절차, "모두" 제한, 어른의 먼저 친구 요청 금지, 이메일로 철회 → 7일 안 삭제.
   - §8: 비공개 저장소 + 시간이 지나면 끊기는 링크(보통 30분, 최대 1시간). 숨김: 새 링크 바로 중단, 나간 링크는 시간이 지나면 끊김. 검토 뒤 글 삭제·동의 철회 때 운영자가 파일 삭제. 이미 받아 간 사람의 사본은 못 지움.
   - 새 시행일.
2. **`docs/terms.html`** (한국어·영어)
   - "곧" 삭제.
   - 약속 화면과 다시 동의.
   - 만 14세 미만 동의, "모두" 제한, 어른의 먼저 친구 요청 금지. 운영자가 미성년 신규 가입을 멈출 수 있음.
   - 나눈 녹음은 바꿀 수 없음; 범위 바꾸기·삭제만.
   - 신고 이유; 3명 신고 시 자동 숨김(만 14세 미만 글은 어린이 안전 신고 1번, 한 사람은 같은 아이에게 7일에 1번까지); 24시간 안 검토; 제재 단계(삭제, 7일, 30일, 영구); 이의는 이메일. 글을 지워도 신고 기록은 남음(처리 1년 뒤, 신고된 사람이 탈퇴하면 닉네임·글 제목만 남기고 1년 뒤 삭제. 만 14세 미만·동의 철회 회원은 닉네임도 지움).
   - 차단 효과(조용히, 양방향으로 안 보임, 새 반응 못 남김. 지우는 반응은 내가 상대 글에 남긴 것만).
   - 정보통신망법 제44조의2 임시조치; 저작권법 제103조 요청 시 삭제.
   - 싫어요 규칙: 좋아요 누른 글이 사라지면 권한도 줄어듦; 싫어요 개수는 글쓴이만; 같은 사람에게 7일 2번.
   - 친구·팀 새 조항(팀장 넘기기, 팀 삭제 시 글은 쓴 사람만), 한도(하루 10개, **16MB**, 15분, 200개, 팀원 50명).
   - 탈퇴하면 녹음도 삭제.
3. **`docs/index.html`**: FAQ(신고·차단, 숨겨진 글, 보호자 동의 철회, 탈퇴 시 녹음 삭제, 나이를 잘못 골랐을 때). "곧 업데이트" 삭제.
4. **새 `docs/guardian.html`** (버전 `guardian-1`, 한국어·영어): `GuardianPanel`과 같은 글 + 철회 절차(이메일 → 철회 즉시 나눔 멈춤 → 7일 안 계정·녹음 삭제). 맨 위 📝 초안 카드(DOC-1, D-7에 지움).
5. **`supabase/templates/otp-email.html`**
   - `{{ if .Data.guardian_only }}` 블록: "자녀의 Practice and peace 나눔 가입에 대한 보호자 동의 확인 번호예요." + **동의 내용 요약을 메일 본문에 직접** (모으는 정보, 목적, 보관 기간, 동의하지 않을 권리, "모두" 제한) + 전문 링크 `https://kwontobi.github.io/Practice-app/guardian.html` + "동의하지 않으시면 번호를 입력하지 마세요." `{{ end }}`.
   - 모든 메일에 한 줄: "자녀의 가입 동의를 위해 받은 번호라면 위 동의 내용을 먼저 읽어 주세요."
   - HANDOFF에 "대시보드 템플릿 2개(Magic Link, Confirm signup) 모두 이 줄 필요" 적기.
6. **`store/CHECKLIST.md`** 새 절 "1.1(공유)에서 할 일"
   - **법률 확인**: 만 14세 미만 동의 방식(시행령 제17조의2 제1항 제5호 전자우편 또는 제7호 "준하는 방법") 확인 전이면 `update private.settings set value='off' where key='minors_enabled';`
   - SQL Editor에서 000(고친 것) → 100 → 200 → 300 차례로 실행. (파일마다 혼자서도 권한이 맞아서, 하나만 다시 실행해도 됨. 1.0 서버에 예전에 돌린 000은 낡았으니 고친 000을 다시 실행)
   - `pg_cron` 켜고 300 다시 실행.
   - 1.1을 열기 전: Vault 비밀 `report_webhook_url`(Discord) → `supabase/enable-alerts.sql` → 시험 알림이 오는지.
   - 버킷 확인.
   - Auth: Rate Limits에서 이메일 발송 한도 올리기(보호자 흐름은 메일 2배), OTP 만료 600초 이하, 익명 로그인 꺼짐, **Confirm email 켜짐·Secure email change 켜짐**(`/auth/v1/settings`의 `mailer_autoconfirm` false, RLS-1), **"Write audit logs to the database" 끄기**(LOG-1).
   - 메일 템플릿 2개.
   - `private.banned_terms` 목록 넣기 (언어별로, FILT-1) → 초안은 `20261226000100_banned_words.sql` (2026-12-26). 주인이 훑어보기. `select datctype, pg_encoding_to_char(encoding) from pg_database where datname = current_database();`가 UTF-8 로캘·`UTF8`인지 (`show lc_ctype`은 PG16부터 없음, A-6).
   - 매일 `select * from private.mod_open_reports;`, 매주 `private.mod_orphan_files`.
   - 동의 철회 절차: `select * from private.mod_withdraw_consent('보호자@메일');` → Storage 화면에서 `files` 삭제 → `delete from auth.users where id = '<child_id>';` (7일 안).
   - 호스팅 확인: 계정 둘로 저장소 정책; `delete_my_account` 동작; 파일이 남은 사용자를 지워도 실패 안 함(`storage.objects.owner` FK); `private`가 Data API에 안 보임; Security Advisor 깨끗; postgres로 `finish_post`·`my_orphan_files`가 `storage.objects`를 읽음(못 읽으면 §A.6 대비 정책).
   - Apple 심사: 전용 Gmail의 데모 계정; 심사 메모에 신고·차단·약관·문의 위치.
   - App Privacy 라벨: Audio Data, Other User Content, Email, User ID, 나이대.
   - 나이 등급 다시 답하기(UGC 있음). Kids 카테고리 아님.
   - 실기기: 웹 mp4/webm 녹음이 아이폰에서 재생되는지.
   - EAS 환경 `EXPO_PUBLIC_SHARING=on`은 출시 때만.
   - **호스팅에서만 확인 가능한 것** (여기서 못 검사): `storage.objects.metadata` 키(`size`, `mimetype`); 삭제 금지 GUC 이름; postgres의 `storage.objects` RLS 우회 여부; 템플릿에서 `{{ .Data.guardian_only }}`가 보이는지와 처음 OTP 사용자가 받는 템플릿; `signInWithOtp` data는 사용자 생성 때만 저장되는지; 요금제의 pg_cron·pg_net·Vault; 무료 요금제 저장·전송 한도; 크롬 `audio/mp4` 녹음이 아이폰에서 재생되는지; 익명 JWT의 `is_anonymous` 클레임 이름.
7. **CLAUDE.md 체크리스트**
   - 기존 node 줄 끝에 `&& node src/sharing.test.ts` 추가.
   - 새 줄: `- [ ] bash supabase/tests/run.sh (서버 SQL 테스트, 리눅스 컨테이너에서 — 맥은 건너뜀)`.
8. **HANDOFF.md**: 1.1 절, §E 결정 요약, 마지막에 **아이폰 한 번에 몰아서 확인할 목록** (메모: 주인은 여러 기능을 앞서 만들고 아이폰으로 한 번에 확인하는 걸 좋아함):
   - 나이 → 보호자 → 아이 로그인(메일 앱 다녀와도 토큰 유지) → 약속 → 프로필
   - 목표 녹음(Rig·일반) → 길이 표시 → 📤 나누기 → 함께 탭에서 재생·5초 이동·속도
   - 15분짜리 녹음 끝까지 재생(서명 주소 만료 없음)
   - 웹(윈도우)에서 녹음해 나눈 것을 아이폰에서 재생; 웹 📒 목표에서 웹 녹음 재생·이동
   - 좋아요 10번 → 싫어요 1번; 10번째 좋아요를 싫어요로 바꾸기 거절 대화창
   - 친구 요청·수락, 팀 만들기·코드 보내기·들어가기·팀장 넘기기
   - 신고 → 목록에서 사라짐, 차단 → 그 사람 글 사라짐
   - 나눔 그만하기, 새 녹음으로 바꾸기, 나눈 목표 지우기 3버튼
   - 준비 단계 중간에서 로그아웃·탈퇴 버튼 보임, 탈퇴 후 파일 사라짐
   - 시트 위에 시트가 안 뜨는지

---

## E. 주인 대신 정한 것 (주인에게 한국어로 보고)

> **🔄 바뀜** = 2차 검토(2026-12-22)에서 기본값을 바꾼 항목. 주인 확인이 필요해요.
> 2차 검토에서 주인 대신 정한 기본값(D 번호):
>
> | 번호 | 정한 것 | 이 절 |
> |---|---|---|
> | D1 | 이미 가입한 아이는 [이미 가입했어요 → 로그인]으로 새 계정 없이 로그인 | E.3 |
> | D2 | 고른 나이는 앱에서 못 바꿈 (보호자 화면에서도 잠김), 문의 메일로 | E.3 |
> | D3 | 아이 글을 "어린이 안전 위협" 1번에 숨기는 건 한 신고자당 7일에 1번 | E.4 |
> | D4 | 차단은 내가 그 사람 글에 남긴 반응만 지움 | E.9 |
> | D5 | 전화번호 같은 닉네임은 만들 때·바꿀 때만 거름 (이미 있는 닉네임은 그대로) | E.6 |
> | D6 | 신고 기록: 대상이 탈퇴해도 닉네임·글 제목만 1년(만 14세 미만·동의 철회 회원은 닉네임도 지움), 처리된 신고는 처리 1년 뒤 삭제 | E.8 |
> | D7 | 정지·동의 철회된 사람은 친구·팀원 목록·팀 인원 수에서 빠짐 | E.10 |
> | D10 | 한도 16MB·15분, 길이를 모르는 옛 녹음도 올릴 수 있음 | E.12 |
> | D11 | 시간이 지난 보호자 토큰은 새 동의를 만들 때마다 지움 (+ 매일 정리) | E.15 |
> | D12 | 로그인 기록(auth 감사 로그)은 90일, 지운 계정 것은 바로 | E.15 |
>
> (D8·D9는 받은 보고서에 내용이 없어 여기 적지 않았어요.)

1. **만 14세 미만 가입 순서**: 보호자 동의가 먼저예요. 보호자가 같은 폰에서 보호자 이메일 인증번호로 확인하고 동의하면, 아이가 자기 이메일로 가입해요. 동의 전에는 아이 정보를 서버에 하나도 보내지 않아요. 보호자의 임시 로그인 계정은 바로 지우고, 보호자 이메일은 가려진 형태와 해시값(되돌리기 어려운 값)으로만 남겨요. 법적으로 '준하는 방법'(시행령 제17조의2)에 해당한다고 보지만 **출시 전 법률 확인이 꼭 필요해요**. 문제가 있으면 서버 스위치(`minors_enabled`)를 끄면 앱 업데이트 없이 만 14세 미만 신규 가입만 멈춰요. 이메일 인증은 아이가 두 번째 메일함으로 흉내 낼 수 있는 약한 방법이고, 독일·네덜란드 등은 16세 기준이라 해외 위험이 남아요. 🔄 반대로 **어른이 두 번째 메일함으로 '아이'로 가입하면** 어른 제한(먼저 친구 요청 금지)을 피해 아이에게 먼저 요청을 보낼 수 있어요 (SR-01, §F). 제안: 아이끼리의 친구 요청도 같은 팀에서만 — 주인 결정 필요.
2. **보호자 이메일 ≠ 아이 이메일**: 같으면 가입이 막혀요.
3. **나이**: 태어난 해·달은 폰에서만 쓰고, 서버에는 "만 14세 미만이면 제한이 풀리는 날"만 저장해요(생일 달까지는 13세로 봄). 이 날짜로 태어난 달을 알 수 있어서 방침에 그대로 적어요. 처음 고른 나이는 앱에서 못 바꿔요(아이가 다시 고르는 것 방지). 잘못 골랐으면 문의 메일. 🔄 **보호자 화면에서도 생년월이 잠겨요**(저장된 답에서 다시 계산, D2). 이미 가입한 아이가 새 폰에서 들어올 땐 [이미 가입했어요 → 로그인] — 새 계정은 안 만들어요 (D1). 운영자가 고치는 방법은 CHECKLIST 8-6. 14세 이상 답은 가입·로그인·로그아웃 뒤 폰에서 지워요(형제가 같은 폰을 쓸 때 다시 물어보려고).
4. **만 14세 미만은 '모두' 공개 불가**, 그리고 **어른이 먼저 친구 요청을 못 보내요**(아이는 부모·선생님에게 보낼 수 있음). 아이 글은 "어린이 안전 위협" 신고 1번에 숨겨요. 🔄 단, **한 사람은 같은 아이에게 7일에 1번만** 바로 숨길 수 있어요(그 사람의 다른 신고는 3명 기준으로 셈). 한 사람이 아이 글을 하나씩 다 숨기는 괴롭힘을 막으려고요 (D3).
5. **'나만'은 서버에 올리지 않아요.**
6. **프로필은 본인만 직접 볼 수 있어요.** 남의 닉네임은 피드·친구·팀에서만 보여요. 금칙어(사칭 2개 + 14개 언어 욕설·혐오 표현 목록)를 추가로 막아요. 나이 단계 전에는 닉네임을 못 만들어요. 🔄 금칙어는 모양을 맞춰 비교해요(전각·첫가끝 자모·기호 섞기·대소문자). 보이지 않거나 빈칸처럼 보이는 글자는 거절, **악기 칸도** 거름, **전화번호 같은 닉네임**은 만들 때·바꿀 때만 거름 (D5). 정지·동의 철회된 사람은 닉네임·악기를 못 바꿔요.
7. **싫어요 규칙** ⚠️ **주인 확인 필요 (SR-16)**: CLAUDE.md는 "전체 합산 10번"이라고 적혀 있는데, 서버는 "지금 남아 있는 좋아요(이 글에 누른 것은 빼고)" 기준이에요. 어느 쪽이 맞는지 정해 주세요. 지금 동작: "지금 남아 있는 좋아요" 기준. 좋아요를 취소하면 권한도 줄어요. 딱 10개일 때 하나를 싫어요로 바꾸기는 안 돼요. 같은 사람에게 7일에 2번까지. 👎 개수는 글쓴이만, 누가 눌렀는지는 아무도 몰라요.
8. **신고**: 9가지 이유 중 고르기. 서로 다른 3명이면 자동 숨김, 신고한 사람 화면에서는 바로 사라짐. 글쓴이가 글을 지워도 신고 기록은 남아요(피하기 방지). 🔄 **신고된 사람이 탈퇴해도** 신고 기록은 닉네임·글 제목만 남긴 채 1년 보관, 처리가 끝난 신고는 처리 1년 뒤 자동 삭제 (D6). 단 만 14세 미만이거나 보호자 동의가 철회된 회원은 탈퇴할 때 닉네임도 지워요(보호자에게 약속한 대로). 탈퇴 확인 창에도 이 내용이 한 줄 나와요. 사람(닉네임)도 신고할 수 있어요. 운영자가 매일 확인(24시간 약속). Discord 알림은 선택.
9. **차단** 🔄: 양쪽 다 안 보이고, 친구·요청을 지우고, **내가 그 사람 글에 남긴 좋아요·싫어요만** 지워요(그 사람이 내 글에 남긴 것은 그대로 — 지우면 "차단 → 개수 보기 → 풀기"로 누가 싫어요를 눌렀는지 알 수 있어서, D4). 새 반응은 서로 못 남겨요. 상대에게 알리지 않아요.
10. **팀**: 초대 코드 8글자(0·O·1·I·L 뺌), 팀장만 보고 새로 만듦. 팀장이 나가거나 탈퇴하거나 운영자가 지워도 가장 먼저 들어온 팀원이 팀장, 혼자면 팀 삭제. 팀을 나가면 그 사람의 팀 글은 남에게 안 보이고, 팀이 지워지면 쓴 사람만 봐요. 팀원 50명, 만들기 5개, 들어가기 20개, 코드 시도 1시간 10번. 🔄 **팀원을 내보내면 초대 코드가 바뀌어요**(내보낸 사람이 다시 못 들어오게 — 남은 팀원이 가진 옛 코드도 못 씀). **팀장이 차단한 사람**은 코드가 있어도 못 들어와요("코드가 맞지 않아요"와 같은 답). 정지·동의 철회된 사람은 친구·팀원 목록과 인원 수에서 빠져요(풀리면 다시 보임, D7).
11. **나눈 녹음 자체는 고칠 수 없어요**(범위 바꾸기·지우기만). 새로 녹음하면 "새 녹음으로 바꾸기", 좋아요는 처음부터. 🔄 **새 녹음이 다 올라간 뒤에 옛 글이 지워져요**(그 전에 실패하면 옛 글이 그대로, REPL-1). 다른 계정으로 나눈 목표는 먼저 물어봐요 (ACCT-1).
12. **한도** 🔄: 하루 10개, **16MB**(20MB에서 줄임, D10), 15분(넘으면 폰에서 거절; 길이를 모르는 옛 녹음은 허용), **1년보다 오래된 목표는 못 나눔**, **글 없는 내 파일 20개면 새 글 못 만듦**(앱이 정리 후 1번 다시), 글 200개, 반응 바꾸기 1시간 300번, 친구 요청 하루 20번, 신고 하루 20번, 차단 하루 30번.
13. **녹음 파일** 🔄: 비공개 저장소, 임시 주소로만 재생. 주소는 **보통 30분, 느리게 듣는 긴 녹음은 최대 1시간**. 받아 둔 주소는 "앞으로 들을 시간 + 1분"이 남았을 때만 다시 쓰고, 오류 나면 새 주소로 한 번 더(멈춘 위치부터) (URL-1). 탈퇴 때 앱이 먼저 지우고, 남은 파일은 운영자가 주 1회(방침에 "7일 이내").
14. **웹·윈도우 녹음**: 나눔이 켜졌을 때만 AAC mp4를 먼저 시도하고, 안 되면 webm. 1.0(나눔 꺼짐)은 지금 그대로. webm은 아이폰에서 안 될 수 있어 실기기 확인.
15. **자동 정리(pg_cron)** 🔄: 끝나지 않은 업로드 24시간, 보호자 임시 계정 1일, 가입 안 마친 계정 7일(지금 가입 중인 계정은 건너뜀), **신고 1년**(D6), **로그인 기록 90일**(D12), 시간이 지난 보호자 토큰(새 동의 때마다도, D11). 대시보드에서 pg_cron 켜기. pg_cron이 없으면 로그인 기록 정리도 안 돼요.
16. **준비 중 어느 단계에서도 로그아웃·탈퇴 가능**, 정지되거나 동의가 철회돼도 내 나눈 글은 지울 수 있어요.
17. **1.1에서 뺀 것**: 캡차, 재가입 막기, 신고자 신뢰도, 실시간 알림·푸시, 업로드 진행 막대. 검토 의견 중 "1.1은 14세 이상만" 제안은 주인 결정(14세 미만 보호자 동의)을 따르느라 받지 않고, 대신 스위치를 넣었어요.
18. **출시 전 할 일**: 법률 확인, 약관·방침·보호자 안내 7일 전 공지, 앱 개인정보 라벨 바꾸기, 나이 등급 다시 답하기, 심사용 계정(전용 Gmail), 메일 템플릿 2개, 이메일 발송 한도 올리기. 🔄 + Confirm email·Secure email change 켜기, DB 감사 로그 끄기, 언어별 금칙어 넣기, 세 문서의 초안 카드 지우기 (CHECKLIST §8).
19. 🔄 **약관이 바뀌면 (TERMS-1)**: 새 앱을 먼저 내고 → 서버의 "받아 주는 버전 목록"에 새 버전을 더한 뒤 → 지금 버전을 바꿔요. 목록에 없는 옛 앱은 나눔 화면에서 "앱을 최신 버전으로 업데이트해 주세요"를 보여 주고, 연습 기능은 그대로 써요. 순서는 §A.1.
20. 🔄 **보호자 동의 철회는 만 14세가 지나도 계속 나눔을 멈춰요** (WD-1). 계속 쓰려면 문의 → 운영자가 철회 기록을 지움 (CHECKLIST 8-6).

---

## F. 남은 위험 (2차 검토 뒤에도 남은 것 — 알고 받아들이거나 주인이 정할 것)

| 번호 | 위험 | 지금 상태 | 할 수 있는 것 |
|---|---|---|---|
| SR-01 | 어른이 두 번째 메일함으로 "만 14세 미만"으로 가입하면 아이에게 먼저 친구 요청을 보낼 수 있음 (보호자 동의도 그 어른이 함) | 막지 못함. 신고·차단·운영자 확인에 기댐 | 아이끼리의 친구 요청도 같은 팀에서만 (주인 결정, §E.1) |
| SR-14 / RLS-8 | 닉네임 만들기의 "이미 있는 닉네임"(23505)과 친구 요청의 `not_found`를 비교하면, 남에게 숨겨진 계정(아이·정지·철회)의 닉네임이 있다는 걸 알 수 있음 | 받아들임 (닉네임 유일성 때문에 피할 수 없음) | 닉네임만 알 수 있고 글·프로필은 안 보임 |
| C03 | 앱의 탈퇴끼리는 이제 교착이 없음(전체 잠금). 운영자가 대시보드·SQL로 계정을 직접 지우는 바로 그 순간, 이어진 사람이 탈퇴하면 드물게 교착(40P01) | 드묾. 한쪽이 실패하고 다시 하면 됨 | 앱은 오류 문장을 보여 줌, 다시 하면 됨 |
| OFF-2 | 나눔 스위치를 꺼도(1.0) 앱 묶음이 +632KB(압축 +130KB) 커짐, 대부분 번역 문장 | 받아들임 | 나중에 번역을 따로 불러오기 |
| SR-16 | CLAUDE.md "전체 합산 10번" ↔ 서버 "지금 남아 있는 좋아요(이 글 제외)" | 서버 기준으로 동작 | 주인 확인 (§E.7) |

**그 밖에 알아 둘 것**
- 보이지 않거나 빈칸처럼 보이는 글자(ZWJ·ZWNJ·한글 채움 문자 등)를 거절해서 이모지 이어 붙이기(👨‍👩‍👧)와 힌디어·페르시아어 일부 글자가 제목·닉네임에 안 들어가요.
- 금칙어 비교의 소문자 바꾸기(`lower()`)는 DB의 `LC_CTYPE`에 따라 달라요 → `supabase/check.sql`의 "글자 설정"이 확인.
- 글자 거르기가 **못 잡는 것**: 전화번호를 한 자리씩 다 띄운 것 중 일부(`0 1 0 1 2 3…`), 한자·한글로 읽어 쓴 숫자(`〇一〇…`, `공일공…`). 신고로 처리.
- 글자 거르기가 **해가 없는데 막는 것**: 휴대폰 번호와 모양이 같은 숫자(`No.016 1200 2400`), 주소처럼 보이는 점(`Stand.by.me`, `feat.GG`, `Lesson1。Me too`), 잉글랜드 깃발 이모지(안 보이는 태그 글자로 만들어짐). 띄어 쓰거나 점을 빼면 됨.
- 팀 인원 수(`list_my_teams`)와 보이는 팀원 수(`list_team_members`)가 다르면, 팀원 중 나를 차단한 사람이 있다는 걸 짐작할 수 있어요 (누구인지는 작은 팀이면 알 수 있음. 받아들임).
- 나이를 만 14세 이상으로 고르고 **로그인은 안 한 채** 폰을 넘기면 그 답이 남아 있어요 (로그인·가입·로그아웃 때 지움).
- 바꾸기의 마지막 답을 못 받으면 옛 녹음 파일은 글 없이 남았다가, 다음에 함께 탭을 열 때(`cleanupMyFiles`) 지워져요.
- 동의 철회(WD-1)는 운영자가 철회 기록을 지울 때까지 영구히 막아요.
- 팀 인원 수(`member_count`)는 숨겨진 팀원을 빼고 세서, 인원 수 변화로 누가 정지·철회됐는지 짐작할 수 있어요.
- 팀원을 내보내면 초대 코드가 바뀌어, 이미 나눠 준 코드도 못 써요 (내보내기 확인 창에 "초대 코드도 새로 바뀌어요…"로 안내).
- 1.0 서버에서 고친 000을 다시 실행하지 않으면 `delete_my_account`가 옛 오류 문장(`'not signed in'`)을 그대로 던져요.
- 어린이 안전 7일 규칙(SR-05)은 사람 신고(`kind='user'`)도 셈 (한 번 사람을 신고하면 그 아이 글을 바로 숨기지 못함).
- 같은 형식(ext)의 초안을 다시 쓰면 녹음 경로가 같아요 → 앱은 409(이미 있음)를 받으면 그 파일을 지우고 지금 녹음을 다시 올림 (예전 녹음이 공개되지 않게, 대신 이어 올리기도 처음부터 다시 올림).
- 반응·신고하는 순간 그 글이 지워지면 서버가 `not_found`를 돌려주고, 앱은 안내한 뒤 그 카드를 목록에서 빼요.
- 숨긴 글의 재생 링크 중 이미 나간 것은 최대 1시간 더 들릴 수 있어요 (파일은 글을 지우거나 동의가 철회될 때만 지움).
- 닉네임의 `_`: 앱과 서버 모두 `_`를 뺀 뒤 전화번호 모양을 봐요 → `0101234_5678`은 앱에서 먼저 막힘.
- 보호자 토큰은 30분이 지나면 앱을 다시 켤 때 버려요 → 그 뒤에는 보호자 동의를 다시 해야 함.

---

## 메모리

`kwontobi/practice-app`의 메모 `feedback_batch_iphone_testing`(주인은 여러 기능을 앞서 만들고 아이폰으로 한 번에 확인하는 걸 좋아함)만 썼어요. §D.8의 "한 번에 몰아서 확인할 목록"을 만드는 데만 영향을 줬어요.
