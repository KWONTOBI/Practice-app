# 1.1 나눔(공유) 최종 설계서

> 이 문서는 1.1 "나눔" 기능을 만드는 사람(서버 SQL·TS 로직·화면)이 그대로 따라 만들 **약속 문서**예요.
> 설명은 쉬운 한국어로, 이름·코드·함수 모양은 영어 그대로 적었어요. 2026-12-22 확정.

## 주인용 한눈 요약

| 무엇 | 이렇게 정했어요 |
|---|---|
| 나누는 방법 | 📒 목표 카드에서 녹음한 뒤 **📤 나누기** → 고른 사람들이 🌏 **함께** 탭(5번째 탭)에서 듣고 👍/👎 |
| 공개 범위 | 나눌 때 고르는 칸은 **친구만 / 우리팀만 / 모두**. **나만**은 서버에 안 올림 (폰에만) |
| 만 14세 미만 | **보호자 동의가 먼저**. 보호자가 같은 폰에서 보호자 이메일 인증번호로 동의 → 그다음 아이가 가입. "모두" 공개 불가. 어른이 먼저 친구 요청 못 함. 운영자가 서버 스위치 하나로 미성년 가입을 멈출 수 있음 |
| 좋아요·싫어요 | 지금 남아 있는 좋아요 10개마다 싫어요 1번. 같은 사람에게 싫어요는 7일에 2번까지. 👎 개수는 글쓴이만 봄. 누가 눌렀는지는 아무도 못 봄 |
| 친구 | 닉네임을 정확히 적어 요청 → 상대가 수락 |
| 팀 | 팀 만들기 → 8글자 초대 코드(팀장만 봄) → 코드로 들어오기. 팀장이 나가면 가장 오래된 팀원이 팀장 |
| 신고·차단 | 이유 9가지 중 고르기. 서로 다른 3명이 신고하면 자동 숨김(만 14세 미만 글은 "어린이 안전" 신고 1번에 숨김). 차단하면 서로 안 보임 |
| 녹음 파일 | 비공개 저장소. 30분짜리 임시 주소로만 재생. 나눈 녹음은 못 바꿈(범위 바꾸기·지우기만) |
| 한도 | 하루 10개 나누기, 20MB, 15분, 글 200개, 팀원 50명, 팀 만들기 5개·들어가기 20개 |
| 탈퇴 | 앱이 내 녹음 파일을 먼저 지우고 계정을 지움. 팀은 다음 팀원에게 넘어감. 나눔 준비 중 어느 단계에서도 로그아웃·탈퇴 버튼이 보임 |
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
| 14 | 서명 주소가 재생 중 만료 | **반영**. 1800초, 재사용 10분, 재생 오류 시 새 주소로 1번 재시도 |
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

---

## 2. 핵심 결정 표 (최종)

| # | 주제 | 선택 | 이유 |
|---|---|---|---|
| 1 | 만 14세 미만 순서 | **동의 먼저.** 보호자가 두 번째 클라이언트로 이메일 OTP 인증 → 서버가 30분·1회용 토큰 발급 → 아이가 로그인 후 `register_member`에서 사용. "대기(pending)" 계정 없음 | 동의 전에는 아이 이메일을 처리하지 않음 (privacy.html §7 "동의를 받은 뒤에만") |
| 2 | 나이 저장 위치 | `private.member_status.minor_until date` (14세 이상은 null). 이 값은 태어난 달에서 계산되므로 **문구에 그렇게 밝힘** | 최소 수집 + 정직한 설명 |
| 3 | 보호자 이메일 | sha256 해시 + 가린 형태. 원문 저장 안 함 | 최소 수집. 해시로 철회 요청 조회 가능 |
| 4 | 보호자 임시 계정 | 메타데이터 `guardian_only:true`로 만들어지고 토큰 사용 때 삭제. 남은 것은 매일 정리(1일 지난 것) | 약관 동의 안 한 계정을 남기지 않음 |
| 5 | 아이 이메일 = 보호자 이메일 | 거절 (`guardian_same_email`) | 스스로 보호자 노릇 방지 |
| 6 | profiles 보기 | 본인 줄만. 남의 닉네임은 RPC로만. **000 파일 자체를 고침** | 닉네임 전체 목록(미성년 포함) 빼가기 방지 |
| 7 | 가입 전 프로필 | `private.profiles_guard` 트리거가 `member_status` 없으면 `not_registered` | 정책이 아니라 트리거라서 000을 다시 실행해도 안 풀림 |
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
| 18 | 업로드 방식 | 2단계: `create_post`(상태 `uploading`) → `storage.upload(path, ArrayBuffer, {contentType, upsert:false})` → `finish_post`. 진행 막대 없이 스피너 | 단순, 삽입 정책이 내 초안 경로만 허용 |
| 19 | 저장소 정리 | 휴지통 표 없음. `my_orphan_files()` → 앱이 함께 탭 열 때 지움. 탈퇴: 앱이 폴더 먼저 지우고 RPC. 남은 건 운영자 뷰 | SQL로 storage 파일 못 지움 |
| 20 | 버킷 | `recordings`, 비공개, 20MB, mime `audio/mp4, audio/x-m4a, audio/m4a, audio/aac, audio/webm` | 네이티브 m4a, 웹 mp4(AAC) 또는 webm |
| 21 | 아이폰의 webm | 웹 녹음기는 `audio/mp4;codecs=mp4a.40.2`를 먼저 시도(나눔 켜졌을 때만). 재생 실패 시 부드러운 안내. WAV 변환 없음 | 한 번의 출시에 맞춤. 실기기 확인 |
| 22 | 신고 | 이유 9가지, 글 없음. 서로 다른 3명 → 자동 숨김. 신고한 사람 화면에서는 바로 사라짐. 운영자가 `review_locked`. **예외**: 글쓴이가 만 14세 미만이고 이유가 `child_safety`면 1번에 숨김 | 한 사람이 글을 숨길 수 없게, 단 아동 안전 우선 |
| 23 | 운영자 알림 | 선택: `pg_net` + Vault 웹훅. 없으면 조용히 건너뜀 | 24시간 약속 지키기 |
| 24 | 글자 거르기 | 금칙어: 제목·상세·팀 이름·닉네임. 링크·이메일·전화번호: 제목·상세·팀 이름만 | Apple 1.2 |
| 25 | 1.1에서 뺀 것 | 재가입 막기(이메일 해시), 캡차, 신고자 신뢰도, eTag 중복 검사, 실시간, 푸시, 진행 막대 | 범위 |
| 26 | 에러 모양 | `raise exception '<code>'` (SQLSTATE P0001), 코드는 snake_case 글자 그대로. 횟수 민감한 조회는 예외 대신 상태 문자열 | 예외를 던지면 횟수 기록도 되돌려짐 |
| 27 | 신고·메뉴 화면 | 카드의 `⋯`가 그 자리에서 펼쳐짐. 시트 위에 시트를 절대 안 띄움 | 아이폰 모달 겹침 문제(HANDOFF) |
| 28 | 나이 묻기 | 로그인 전, 중립적인 입력(기본값 없음). 폰에 저장, 화면에서 못 바꿈. 단 14세 이상 답은 가입 성공 후 지움(형제가 같은 폰 쓸 때), 14세 미만 답은 유지. 잘못 골랐으면 문의 메일 안내 | 중립 나이 확인 관례 |
| 29 | 미성년 가입 스위치 | `private.settings('minors_enabled')` = `'on'`. `'off'`면 새 보호자 동의·토큰 사용이 `minors_closed`. 이미 가입한 아이는 그대로 | 법률 확인 결과에 따라 앱 업데이트 없이 멈출 수 있음 |
| 30 | 어른→아이 접촉 | 한쪽만 만 14세 미만이고 **요청 보낸 쪽이 어른**이면 `'not_found'` | 낯선 어른의 접근 차단. 아이는 부모·선생님에게 요청 가능 |

---

## A. 서버 SQL (담당: A)

### A.0 공통 규칙

**파일**

```
supabase/migrations/20261220000000_profiles.sql        -- (고침) 프로필 보기 좁힘, 에러 코드 'not_signed_in', 머리말 경고
supabase/migrations/20261222000100_sharing_base.sql    -- 스키마, 설정, member_status, 보호자, 횟수, 금칙어, 도우미, 가입 RPC, 프로필 트리거
supabase/migrations/20261222000200_sharing_social.sql  -- 친구, 차단, 팀, 글, 반응, 신고, 저장소 버킷·정책, 피드·글·사회 RPC
supabase/migrations/20261222000300_sharing_ops.sql     -- auth.users 삭제 트리거, 정리, 운영 함수, 신고 알림, cron, 마지막 권한 정리
supabase/tests/run.sh
supabase/tests/mock_supabase.sql
supabase/tests/helpers.sql
supabase/tests/sql/01_catalog.sql … 12_rerun.sql
supabase/tests/concurrency.sh
```

**모든 파일**
- **여러 번 실행해도 안전**: `create … if not exists`, `create or replace`, 각 `create policy` 앞에 `drop policy if exists`, `drop trigger if exists`, 씨앗 데이터는 `on conflict do nothing`.
- **함수 위생**
  - 모든 함수 `set search_path = ''`, 이름은 전부 스키마까지 (`public.`, `private.`, `auth.`, `storage.`, `extensions.`).
  - 공개 RPC는 전부 `security definer`.
  - 함수마다 바로 뒤에 `revoke all on function … from public, anon, authenticated;` (허용 목록은 파일 300 끝에서 한꺼번에 grant).
  - **트리거 함수는 전부 `private` 스키마** (`private.profiles_guard`, `private.reactions_guard`, `private.notify_new_report`, `private.on_auth_user_delete`). PG는 트리거 실행 때 EXECUTE 권한을 보지 않음.
- **주석**은 기존 000 파일처럼 쉬운 한국어.
- **에러**: 앱에 보이는 에러는 `raise exception '<code>';` 한 가지 모양만, 코드는 §A.8 글자 그대로. B의 테스트가 `supabase/migrations/*.sql`에서 `raise exception '([a-z_]+)'`를 찾아 비교함.

**000 파일 고치기** (A 담당)
- 머리말에 추가: `-- 1.1부터: 이 파일을 다시 실행했다면 20261222000100·200·300도 이어서 다시 실행하세요.`
- 보기 정책: `"로그인한 사람은 프로필을 볼 수 있음"`을 `drop policy if exists`만 하고, 대신 `"내 프로필만 볼 수 있음" for select to authenticated using ((select auth.uid()) = id)`를 만듦 (1.0 앱은 남의 프로필을 읽지 않으니 영향 없음).
- `delete_my_account()`의 `raise exception 'not signed in'` → `raise exception 'not_signed_in'`. 본문은 그대로 `delete from auth.users where id = me` (팀 넘기기는 A.9의 `auth.users` 트리거가 함). 1.1 파일에서 이 함수를 다시 정의하지 않음.
- insert·update 정책은 그대로 (가입 확인은 `private.profiles_guard` 트리거가 함).

**잠금 순서** (교착 방지, 모든 함수가 이 순서만 따름)
1. 내 `private.member_status` 줄 `FOR UPDATE` (W 게이트, 반응 트리거)
2. `take_rate`의 (user, action) 권고 잠금
3. `private.lock_pair(a, b)` 짝 권고 잠금
4. `public.teams` 줄 `FOR UPDATE`
5. `public.posts` 줄 `FOR UPDATE`
6. 그 밖의 줄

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
```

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
  -- index (guardian_email_hash)

private.rate_events (
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  at timestamptz not null default now())
  -- index (user_id, action, at)

private.banned_terms (
  term text primary key check (term = lower(term) and char_length(term) between 2 and 30))
-- 씨앗: '운영자', '관리자'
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
  check (visibility = 'team' or team_id is null),     -- ⚠️ 'team ⇔ team_id not null'로 쓰지 말 것 (팀 삭제 set null과 충돌)
  check (status = 'uploading' or (audio_mime is not null and audio_bytes is not null and published_at is not null)),
  unique (author_id, client_goal_id))
  -- indexes:
  --   (published_at desc, id desc) where status = 'ready' and hidden_at is null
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
  kind text not null check (kind in ('post','user')),
  reporter_id uuid references auth.users on delete set null,
  post_id uuid references public.posts on delete set null,     -- 글이 지워져도 신고 기록은 남음
  post_title text,                                             -- 신고 당시 제목 (증거용)
  target_user_id uuid not null references auth.users on delete cascade,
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

### A.3 private 도우미 함수

따로 적지 않으면 `stable security definer set search_path=''`.

| 함수 | 약속 |
|---|---|
| `private.setting(p_key text) returns text` | `private.settings` 읽기 |
| `private.minor_until_from(p_birth_ym text) returns date` (immutable) | `^\d{4}-(0[1-9]\|1[0-2])$` 아니면 null. 맞으면 `(to_date(p_birth_ym\|\|'-01','YYYY-MM-DD') + interval '14 years 1 month')::date`. 생일 달 내내 13세로 보는 보수적 계산 |
| `private.email_hash(p text) returns text` (immutable) | `encode(extensions.digest(convert_to(lower(btrim(p)),'UTF8'),'sha256'),'hex')` |
| `private.mask_email(p text) returns text` (immutable) | `'kim@gmail.com'` → `'k***@g***.com'` |
| `private.require_user() returns uuid` (plpgsql) | `auth.uid()`가 null이거나 `coalesce((auth.jwt()->>'is_anonymous')::boolean, false)`면 `not_signed_in` |
| `private.is_minor(u uuid) returns bool` | `member_status.minor_until > current_date` |
| `private.is_active(u uuid) returns bool` | `member_status` 있음 AND (`suspended_until` null 또는 ≤ now()) AND (`minor_until` null 또는 ≤ current_date, 또는 `withdrawn_at` null인 `guardian_consents` 있음) |
| `private.can_read(u uuid) returns bool` | `is_active(u)` AND `terms_version = setting('terms_version')` AND 프로필 있음 |
| `private.require_reader() returns uuid` (plpgsql, 잠금 없음) | `require_user` 후 처음 실패하는 것을 이 순서로: `not_registered`, `consent_withdrawn`, `suspended`, `terms_outdated`, `no_profile` |
| `private.require_writer() returns uuid` (plpgsql) | 먼저 `select … from private.member_status where user_id = me for update` (없으면 `not_registered`), 그다음 `require_reader`와 같은 검사 |
| `private.take_rate(p_user uuid, p_action text, p_max int, p_window interval) returns boolean` (volatile) | 먼저 `pg_advisory_xact_lock(hashtextextended(p_user::text\|\|':'\|\|p_action, 0))`. 창 안 개수 ≥ p_max면 false(아무것도 안 넣음), 아니면 기록 넣고 true |
| `private.lock_pair(a uuid, b uuid) returns void` (volatile) | `pg_advisory_xact_lock(hashtextextended(least(a,b)::text\|\|greatest(a,b)::text, 0))` |
| `private.check_text(p text, p_strict boolean) returns void` (plpgsql) | `n := lower(regexp_replace(coalesce(p,''),'[^0-9A-Za-z가-힣ㄱ-ㅎㅏ-ㅣ]','','g'))`. 금칙어가 n 안에 있으면 `text_not_allowed`. `p_strict`면 아래 중 하나라도 맞으면 `text_not_allowed`: `(?i)(https?://\|www\.\|[a-z0-9-]+\.(com\|net\|org\|kr\|io\|ly\|me\|gg\|xyz\|link)\y)`, 이메일 `[^\s@]+@[^\s@]+\.[a-z]{2,}`, 휴대폰 `01[016789][- .]?[0-9]{3,4}[- .]?[0-9]{4}`. **`\b` 금지** (PG에서는 백스페이스) |
| `private.valid_details(p_type text, d jsonb) returns boolean` (immutable) | `{}`는 **모든 종류에서 허용**. 그 밖에는 종류별 허용 키의 부분집합: 교재 {book, bookPart}; 앨범 {artist, album}; 곡 {artist, album, song}; 릭 {lickFrom} + (lickFrom='교재'면 book, bookPart / '곡'이면 artist, song) — 릭에서 다른 키가 있으면 lickFrom 필수; 기타 {}만. 값은 전부 1–100자 문자열. `lickFrom`은 '교재' 또는 '곡' |
| `private.are_friends(a uuid, b uuid) returns bool` | `least`/`greatest`로 `friendships` 조회 |
| `private.blocked_between(a uuid, b uuid) returns bool` | 양방향 |
| `private.in_team(u uuid, t uuid) returns bool` | 팀원인지 |
| `private.can_view_post_as(p public.posts, viewer uuid) returns bool` (파일 200) | 아래 규칙 |
| `private.can_view_audio(p_name text) returns bool` | `exists(select 1 from public.posts p where p.audio_path = p_name and private.can_view_post_as(p, auth.uid()))`. **authenticated 실행 허용** |
| `private.can_attach_audio(p_name text) returns bool` | `audio_path = p_name`, `author_id = auth.uid()`, `status='uploading'`, `created_at > now() - interval '24 hours'`인 글이 있고 `is_active(auth.uid())`. **authenticated 실행 허용** |
| `private.hand_over_team(p_team uuid, p_user uuid) returns void` (plpgsql, 파일 200) | `teams` 줄 `FOR UPDATE`. `owner_id <> p_user`면 아무것도 안 함. 다른 팀원이 있으면 `joined_at, user_id` 가장 빠른 사람이 `owner_id`. 없으면 팀 삭제 |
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
  - `private.check_text(new.nickname, false)`.
- `drop trigger if exists profiles_guard on public.profiles; create trigger …`
- 000의 insert·update 정책은 그대로 둠 (트리거가 대신 막으니 000을 다시 실행해도 안전).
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
grant execute on function <§A.7 허용 목록 32개, 정확한 인자 모양> to authenticated;
grant execute on function private.can_view_audio(text), private.can_attach_audio(text) to authenticated;
-- supabase_realtime 발행에 아무 표도 넣지 않음
```

### A.6 저장소 (파일 200)

```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recordings','recordings', false, 20971520,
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
| `register_member(p_terms_version text, p_consent_token text default null)` | U | 내 `auth.users.email`이 null이면 `not_signed_in`. `p_terms_version <> setting('terms_version')`: `terms_outdated`. member_status 있으면 `already_registered`. 토큰 null → `minor_until=null`로 넣음. 토큰 있으면: `setting('minors_enabled') <> 'on'`이면 `minors_closed`; `extensions.digest(convert_to(p_consent_token,'UTF8'),'sha256')`로 **FOR UPDATE** 조회; 없음·만료·`guardian_id = me`면 `consent_invalid`; `email_hash(내 이메일) = token.guardian_email_hash`면 `guardian_same_email`; 아니면 member_status(토큰의 `minor_until`) + guardian_consents(해시·가린 이메일·버전 복사) 넣고 토큰 삭제. 그다음 `delete from auth.users u where u.id = token.guardian_id and u.id <> me and u.raw_user_meta_data->>'guardian_only' = 'true'` — 그 사람에게 member_status도 프로필도 없을 때만 | `void` |
| `accept_terms(p_version text)` | U | 줄 없음 `not_registered`, 버전 다름 `terms_outdated`, 아니면 버전·시각 갱신 | `void` |
| `create_guardian_consent(p_child_birth_ym text, p_consent_version text)` | U (보호자 세션) | `minors_enabled <> 'on'`: `minors_closed`. 버전 ≠ `setting('consent_version')`: `invalid_input`. `mu := minor_until_from(...)`; null 또는 1900년 이전 `invalid_input`; `mu <= current_date`면 `not_minor`. 호출자가 `minor_until > current_date`인 회원이면 `guardian_is_minor`. 호출자 이메일 null이면 `invalid_input`. `take_rate(me,'guardian',5,'1 day')` false면 `rate_limited`. 토큰 = `encode(extensions.gen_random_bytes(24),'hex')`, `expires_at = now() + interval '30 minutes'`로 해시 저장 | `text` (토큰, 한 번만) |
| `my_sharing_status()` | U | | `jsonb`: `registered bool, minor bool, minor_until text\|null ('YYYY-MM-DD'), terms_ok bool, current_terms text, has_profile bool, suspended_until text\|null (ISO), consent_ok bool, guardian_email_masked text\|null` |

**글 (파일 200)**

| 모양 | 게이트 | 동작 | 돌려줌 |
|---|---|---|---|
| `create_post(p_client_goal_id text, p_title text, p_goal_type text, p_details jsonb, p_instrument text, p_practice_date date, p_visibility text, p_team_id uuid, p_audio_ext text, p_duration_sec int)` | W | 1) 내 `uploading` 글 중 24시간 지난 것 삭제. 2) 검사 — `invalid_input`: 다듬은 제목 1–60자 밖, goal_type, `valid_details`, 다듬은 악기 1–20자 밖, practice_date가 `[current_date-366, current_date+1]` 밖, ext가 m4a·webm 아님, duration이 null 아닌데 1–900 밖, visibility가 friends·team·public 아님, team이 아닌데 `p_team_id` 있음. team인데 팀 null: `team_required`. 팀원 아님: `not_team_member`. 미성년 + public: `minor_public_not_allowed`. `check_text(title,true)`, 상세 값마다 `check_text(value,true)`. 3) `(me, client_goal_id)` 줄이 있으면: `ready`면 `already_shared`; `uploading`이고 ext 같으면 **제목·종류·상세·악기·날짜·길이·범위·팀을 새 값으로 고치고** 그 id·path 돌려줌(횟수 안 씀); ext 다르면 삭제하고 계속. 4) `take_rate(me,'post',10,'1 day')` false: `rate_limited`. 5) 내 글 200개 이상: `too_many_posts`. 6) `v_id := gen_random_uuid()`, `audio_path := me::text\|\|'/'\|\|v_id::text\|\|'.'\|\|ext`, 넣기 | `table(post_id uuid, audio_path text)` (한 줄; supabase-js에서는 **배열** `data[0]`) |
| `finish_post(p_post_id uuid)` | W | 글 FOR UPDATE. 없음·남의 것 `not_found`. 이미 ready면 끝. `storage.objects`(`bucket_id='recordings' and name=audio_path`) 없으면 `upload_missing`. `(metadata->>'size')::bigint > 20971520` 또는 mime이 ext와 안 맞으면 `upload_invalid` (m4a: audio/mp4, audio/x-m4a, audio/m4a, audio/aac; webm: audio/webm; `;` 앞부분만 비교). 성공: `status='ready'`, `published_at=now()`, `audio_mime`, `audio_bytes` | `void` |
| `update_post_audience(p_post_id uuid, p_visibility text, p_team_id uuid)` | W | 글쓴이만(아니면 `not_found`). `create_post`와 같은 범위·팀·미성년 검사 | `void` |
| `delete_post(p_post_id uuid)` | U | 글쓴이만(아니면 `not_found`). 줄 삭제(반응은 cascade, 신고는 post_id null) | `text` (audio_path; 앱이 파일 삭제) |
| `my_orphan_files()` | U | `recordings`에서 첫 폴더가 `me::text`이고 그 경로의 글이 없는 객체 이름. 100개까지 | `setof text` |
| `get_feed(p_scope text, p_team_id uuid default null, p_before_published text default null, p_before_id uuid default null, p_limit int default 20)` | R | 범위: `all`(볼 수 있는 ready 글 전부, 내 글 포함), `friends`(친구가 쓴 글), `team`(`visibility='team'`이고 팀 = `p_team_id`, null이면 내 모든 팀), `mine`(내 ready 글, **숨김 포함**). 모르는 범위 `invalid_input`. 내 글이 아닌 줄은 전부 `can_view_post_as(p, me)` 통과. 정렬 `(published_at desc, id desc)`. 커서: `(published_at, id) < (p_before_published::timestamptz, p_before_id)`. limit는 1..50으로 자름 | `table(id uuid, author_id uuid, nickname text, author_instrument text, title text, goal_type text, details jsonb, instrument text, practice_date date, visibility text, team_id uuid, team_name text, audio_path text, audio_ext text, duration_sec int, like_count int, dislike_count int /* is_mine 아니면 null */, my_reaction text /* 'like'\|'dislike'\|null */, is_mine boolean, hidden boolean, published_at text /* to_char(published_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') 고정폭 */)` |
| `my_post_stats(p_post_ids uuid[])` | U | 내 글만, id 200개까지(넘으면 `invalid_input`) | `table(post_id uuid, status text, visibility text, team_id uuid, like_count int, dislike_count int, hidden boolean)` |
| `set_reaction(p_post_id uuid, p_kind text)` | kind null: U, 아니면 W | null: 내 줄 삭제(절대 안 막음). 아니면: like·dislike 아니면 `invalid_input`; `take_rate(me,'react',300,'1 hour')` false면 `rate_limited`; `select kind … for update`: 같으면 아무것도 안 함, 있으면 `update set kind`, 없으면 `insert`. **ON CONFLICT 쓰지 않음.** 나머지는 트리거가 검사 | `jsonb {like_count int, my_reaction text\|null, likes_given int, dislikes_used int}` |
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
| `send_friend_request(p_nickname text)` | R | `text`. **게이트 뒤로는 예외 없음.** 순서: `take_rate(me,'friend',20,'1 day')` false → `'limit'`. `lower(nickname) = lower(btrim(p_nickname))`이고 `is_active`인 프로필 없음 → `'not_found'`. 나 자신 → `'self'`. **상대만 미성년이고 나는 아님** → `'not_found'`. 내가 차단 → `'blocked_by_me'`. 상대가 나를 차단 → `'sent'`(아무것도 저장 안 함). `lock_pair(me, 상대)`. 이미 친구 → `'already_friends'`. 반대 요청 있음 → 친구 넣고 양쪽 요청 삭제 → `'accepted'`. 내 요청 이미 있음 → `'already_sent'`. 보낸 요청 50개 이상 또는 친구 500명 이상 → `'limit'`. 넣기 → `'sent'` |
| `respond_friend_request(p_from uuid, p_accept boolean)` | 수락 R+pair, 거절 U+pair | `p_from → me` 요청 없으면 `not_found`. 거절: 삭제. 수락: 양쪽 차단 중 하나라도 있으면 그냥 삭제; 아니면 친구 넣기(`on conflict do nothing`) + 양쪽 요청 삭제. `void` |
| `cancel_friend_request(p_to uuid)` | U+pair | `void` |
| `remove_friend(p_user uuid)` | U+pair | `void` |
| `list_friends()` | U | `table(user_id uuid, nickname text, instrument text, state text /* 'friend'\|'incoming'\|'outgoing' */, since timestamptz)`, 차단 관계 제외 |

**팀** (팀을 바꾸는 함수는 전부 `teams` 줄 `FOR UPDATE` 먼저)

| 모양 | 게이트 | 돌려줌 / 동작 |
|---|---|---|
| `create_team(p_name text)` | W | 다듬은 이름 2–20자 아니면 `invalid_input`. `check_text(name,true)`. `take_rate(me,'team_create',3,'1 day')` false → `rate_limited`. 팀장인 팀 5개 이상 또는 소속 20개 이상 → `too_many_teams`. `extensions.gen_random_bytes`로 8글자 코드, unique_violation이면 다시. 팀 + 팀장 팀원 줄 넣기. `table(team_id uuid, invite_code text)` (배열 `data[0]`) |
| `join_team(p_code text)` | W (예외는 게이트에서만) | `jsonb {status, team_id, team_name}`. `take_rate(me,'team_join',10,'1 hour')` false → `'rate_limited'`. 대문자로, `[A-Z0-9]` 밖 글자 빼기. 8글자·알파벳 아님 또는 그런 팀 없음 → `'invalid'`. 팀 줄 잠금. 이미 팀원 → `'already'`. 소속 20개 이상 → `'too_many_teams'`. 팀원 50명 이상 → `'full'`. 넣기 → `'joined'` |
| `leave_team(p_team_id uuid)` | U | 팀 줄 잠금. 팀원 아님 → `not_team_member`. 팀장이면 `hand_over_team(p_team_id, me)`. 그다음 내 줄 삭제(팀이 지워졌으면 이미 없음). `void` |
| `remove_team_member(p_team_id uuid, p_user_id uuid)` | U | 팀 줄 잠금. 팀장 아니면 `not_team_owner`. `p_user_id = me` → `invalid_input`. `void` |
| `rotate_team_code(p_team_id uuid)` | U | 팀장만. `text` (새 코드) |
| `delete_team(p_team_id uuid)` | U | 팀장만. 팀 글은 FK로 `team_id` null. `void` |
| `list_my_teams()` | U | `table(team_id uuid, name text, role text /* owner_id = me ? 'owner' : 'member' */, member_count int, invite_code text /* 팀장만, 아니면 null */, joined_at timestamptz)` |
| `list_team_members(p_team_id uuid)` | U | 팀원만(아니면 `not_team_member`). 양방향 차단 제외. `table(user_id uuid, nickname text, instrument text, role text, joined_at timestamptz)` |

**안전**

| 모양 | 게이트 | 돌려줌 / 동작 |
|---|---|---|
| `block_user(p_user uuid)` | U | 나 자신 → `invalid_input`. `take_rate(me,'block',30,'1 day')` false → `rate_limited`. `lock_pair(me, p_user)`. `on conflict do nothing`으로 넣기. 친구, 양방향 요청, 양방향 반응(`user_id=me and post_author_id=p_user`와 반대) 삭제. 팀 소속은 그대로. `void` |
| `unblock_user(p_user uuid)` | U | `void` |
| `list_blocked()` | U | `table(user_id uuid, nickname text, blocked_at timestamptz)` |
| `report_post(p_post_id uuid, p_reason text)` | R | 모르는 이유 → `invalid_input`. `take_rate(me,'report',20,'1 day')` false → `rate_limited`. 글 FOR UPDATE. 없음·안 보임 → `not_found`. 내 글 → `own_post`. `(kind='post', reporter_id, post_id, post_title=title, target_user_id=author, reason)` 넣기(`on conflict do nothing`). 숨김 조건: `hidden_at is null and not review_locked` 이고 ① 열린 신고의 서로 다른 신고자 수 ≥ `setting('report_hide_threshold')::int` 또는 ② `reason='child_safety' and private.is_minor(author)` → `hidden_at=now()`, `hidden_reason='reports'`. `void` |
| `report_user(p_user uuid, p_reason text)` | R | 같은 이유 검사, 같은 `'report'` 횟수. 나 자신 → `invalid_input`. 상대가 없으면 `not_found`. 내가 이 사람에게 연 `kind='user'` 신고가 있으면 그냥 끝. `void` |

**운영 (파일 000)**: `delete_my_account()` — U, `delete from auth.users where id = me`. 팀 넘기기·파일 주인 정리는 A.9 트리거가 함.

**허용 목록 (authenticated에게 딱 이 32개)**
`register_member, accept_terms, create_guardian_consent, my_sharing_status, create_post, finish_post, update_post_audience, delete_post, my_orphan_files, get_feed, my_post_stats, set_reaction, my_reaction_stats, send_friend_request, respond_friend_request, cancel_friend_request, remove_friend, list_friends, create_team, join_team, leave_team, remove_team_member, rotate_team_code, delete_team, list_my_teams, list_team_members, block_user, unblock_user, list_blocked, report_post, report_user, delete_my_account`

### A.8 에러 코드 (글자 그대로; B의 `SERVER_ERROR_CODES`와 같은 순서·같은 값)

`not_signed_in, not_registered, already_registered, terms_outdated, no_profile, suspended, consent_withdrawn, consent_invalid, guardian_same_email, guardian_is_minor, not_minor, invalid_input, text_not_allowed, rate_limited, not_found, own_post, dislike_not_allowed, dislike_author_limit, already_shared, too_many_posts, upload_missing, upload_invalid, minor_public_not_allowed, team_required, not_team_member, not_team_owner, too_many_teams, minors_closed` (28개)

상태 문자열 (에러 아님)
- `send_friend_request`: `sent | accepted | already_friends | already_sent | not_found | self | blocked_by_me | limit`
- `join_team`: `joined | already | invalid | full | too_many_teams | rate_limited`

### A.9 운영: 계정 삭제 트리거, 정리, 운영 함수, 알림, cron (파일 300)

**`private.on_auth_user_delete()`** — `BEFORE DELETE ON auth.users FOR EACH ROW`, security definer, `returns old`.
- `private.hand_over_teams(old.id)`
- `update storage.objects set owner = null, owner_id = null where bucket_id = 'recordings' and owner = old.id` (예전 프로젝트의 `owner` FK 대비. UPDATE는 삭제 금지 장치에 안 걸림)
- 앱 탈퇴, 대시보드 삭제, 동의 철회 후 운영자 삭제, 보호자 임시 계정 삭제 모두 이 길을 지남.

**`private.purge_all() returns jsonb`** (지운 개수) — 지우는 것:
- 24시간 지난 `uploading` 글
- 만료된 `guardian_tokens`
- 2일 지난 `rate_events`
- member_status·프로필 없는 `auth.users` 중: `guardian_only`이면 1일 지난 것, 아니면 7일 지난 것

**운영 함수** (`private`, grant 없음, 운영자가 SQL Editor에서 postgres로 실행)
- 뷰 `private.mod_open_reports`: 신고 대상(글 id 또는 null), kind, 글쓴이 닉네임, 제목(`post_title`), audio_path, 신고자 수, 이유들, 가장 오래된 신고 시각, 글쓴이 미성년 여부; 오래된 순
- `private.mod_hide_post(p_post uuid, p_hide boolean)`: 숨김 해제는 `review_locked=true`, `hidden_at` 비움, 열린 신고 `dismissed`; 숨김은 `hidden_reason='moderator'`, 신고 `actioned`
- `private.mod_delete_post(p_post uuid) returns text`: 경로를 돌려줌 (운영자가 Storage 화면에서 파일 삭제)
- `private.mod_suspend(p_user uuid, p_until timestamptz, p_reason text)`
- `private.mod_withdraw_consent(p_guardian_email text) returns table(child_id uuid, files text[])`: 그 해시의 자녀 전부 `withdrawn_at` 설정, 자녀별 `recordings/{child_id}/` 파일 이름 목록을 돌려줌. 절차(CHECKLIST): 파일 삭제 → `delete from auth.users where id = …` (7일 안)
- `private.mod_add_banned_term(p_term text)`
- 뷰 `private.mod_orphan_files`: 1일 지난, 글 없는 `recordings` 객체

**신고 알림** `private.notify_new_report()`: `AFTER INSERT ON public.reports`, `returns null`. 안쪽은 `begin … exception when others then null; end`.
- 조건: `exists(select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname='net' and p.proname='http_post')` 그리고 `to_regclass('vault.decrypted_secrets') is not null`.
- 동적 실행: `execute 'select net.http_post(url := (select decrypted_secret from vault.decrypted_secrets where name = ''report_webhook_url''), body := $1)' using jsonb_build_object('content', '새 신고 · 사유 '||new.reason||' · 대시보드 확인')`.
- 본문에 제목·닉네임 없음.

**cron**
```sql
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('pp-purge-daily', '23 18 * * *', 'select private.purge_all()');
  end if;
end $$;
```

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
  6. `sql/[0-9][0-9]_*.sql` 각각
  7. `bash concurrency.sh "$D"`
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
   - `storage.objects` 정책 = 정확히 `recordings_insert`, `recordings_select`, `recordings_delete`.
   - authenticated: 1.1 표에 SELECT·INSERT·UPDATE·DELETE 없음; `select from public.posts`와 `insert into public.reactions`가 42501.
   - authenticated가 public에 `create table` 못 함.
2. **`02_members_consent`**
   - W RPC 전부 가입 전 `not_registered`.
   - 14세 이상 가입 성공; 두 번째 `already_registered`; 틀린 버전 `terms_outdated`.
   - 익명 사용자(`is_anonymous`)의 `register_member`, `create_guardian_consent` → `not_signed_in`; 이메일 null 사용자 `register_member` → `not_signed_in`.
   - 보호자 흐름: 토큰 1회 성공; 재사용·만료 `consent_invalid`; 같은 이메일 `guardian_same_email`; 같은 사용자 `consent_invalid`; 미성년 회원이 보호자 `guardian_is_minor`; 14세 이상 생년월 `not_minor`; 하루 6번째 토큰 `rate_limited`.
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
   - 차단 뒤: 친구·요청·양방향 반응 없어짐; 차단당한 쪽의 새 요청은 `'sent'`인데 줄 없음.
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

**`concurrency.sh "$D"`**: 버리는 DB에 고정 데이터를 커밋해 두고, 경우마다 `psql` 두 개(또는 세 개)를 백그라운드로. 첫 번째는 `begin; …; select pg_sleep(1.5); commit;`, 두 번째는 0.3초 뒤 시작, `wait` 후 확인. 어느 세션도 40P01(교착)로 끝나면 실패.
- (a) 예산 1인데 싫어요 두 번 동시 → 정확히 1개.
- (b) A→B, B→A 요청 동시 → 친구 1, 요청 0, 교착 없음.
- (c) 신고자 3명 동시 → 숨김.
- (d) 49명 팀에 두 명 동시 가입 → 50명.
- (e) 같은 `client_goal_id`로 `create_post` 두 번 동시 → 1줄.
- (f) A가 B 차단 + B가 A 글에 좋아요 동시 → 결과적으로 둘 사이 반응 0.
- (g) 팀장 나가기 + 가장 오래된 팀원 나가기 동시 → 팀장이 현재 팀원이거나 팀이 지워짐.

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
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;   // = 20971520
export const MAX_DURATION_SEC = 900;
export const DETAIL_VALUE_MAX = 100;
export const INSTRUMENT_SERVER_MAX = 20;
export const FEED_PAGE = 20;
export const SIGNED_URL_SEC = 1800;
export const URL_REUSE_MS = 10 * 60 * 1000;          // 10분 + 녹음 15분 < 30분
export const RPC_TIMEOUT_MS = 15000;                 // 업로드에는 타임아웃 없음
export const CONSENT_TOKEN_MS = 30 * 60 * 1000;
export const LOCAL_AGE_KEY = 'practice-app/share-age/v1';
export const CONSENT_TOKEN_KEY = 'practice-app/share-consent/v1';
export const CONTACT_EMAIL = 'everypracticeandpeace@gmail.com';

export type ShareVisibility = '친구만' | '우리팀만' | '모두';
export type ServerVisibility = 'friends' | 'team' | 'public';
export const SHARE_CHOICES: readonly ShareVisibility[];             // ['친구만','우리팀만','모두']
export function toServerVisibility(v: string): ServerVisibility | null;   // '나만'·모르는 값 → null
export function fromServerVisibility(v: string): ShareVisibility | null;
export function allowedChoices(minor: boolean): ShareVisibility[];  // minor → ['친구만','우리팀만']
export function defaultChoice(goalVisibility: string, minor: boolean): ShareVisibility; // 목표 값이 허용되면 그것, 아니면 '친구만'

// 나이 (SQL minor_until_from 과 똑같이)
export function cleanBirthYm(year: string, month: number, today: string): string | null; // 'YYYY-MM'; 1900~올해, 미래 X
export function minorUntil(birthYm: string): string | null;         // '2012-12' → '2027-01-01'
export function isMinorOn(minorUntil: string | null, today: string): boolean; // today < minorUntil
export type LocalAge = { minorUntil: string | null; savedAt: string };
export function parseLocalAge(raw: string | null): LocalAge | null;
export type StoredToken = { token: string; expiresAt: string };      // ISO
export function parseStoredToken(raw: string | null, now: string): StoredToken | null; // 깨졌거나 만료면 null

// 녹음 파일 형식
export type AudioKind = { ext: 'm4a' | 'webm'; mime: 'audio/mp4' | 'audio/webm' };
export function audioKind(uriOrMime: string): AudioKind | null;
// '.m4a'·'.mp4'·'.aac' 경로 또는 'audio/mp4…'·'audio/x-m4a'·'audio/m4a'·'audio/aac' → {m4a, audio/mp4}
// 'audio/webm…'·'.webm' → {webm, audio/webm} ; 그 밖 null  (매개변수 ';codecs=…'는 무시)

// 서버로 보낼 값 (폰 경로·practiceSec·done·doneAt 은 절대 안 보냄)
export type CreatePostArgs = { p_client_goal_id: string; p_title: string; p_goal_type: string;
  p_details: GoalDetails | Record<string, never>; p_instrument: string; p_practice_date: string;
  p_visibility: ServerVisibility; p_team_id: string | null; p_audio_ext: 'm4a' | 'webm'; p_duration_sec: number | null };
export function postArgs(goal: Goal, choice: ShareVisibility, teamId: string | null, kind: AudioKind): CreatePostArgs | Msg;
// Msg 반환: recordingUri 없음 → '녹음을 찾을 수 없어요. 다시 녹음해 주세요' / 우리팀만인데 teamId 없음 → '어느 팀에 보여 줄지 골라 주세요'
// details = cleanDetails(type, details) ?? {} 후 값마다 trim·100자 자르기(빈 값은 뺌)
// title: trim·60자 ; instrument: trim·20자 ; duration = goal.recordingSec (1~900 아니면 null)
// teamId는 우리팀만일 때만, 아니면 null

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
export type GateStep = 'server_off' | 'loading' | 'error' | 'age' | 'guardian' | 'login' | 'register' | 'terms'
  | 'profile' | 'suspended' | 'consent_withdrawn' | 'ready';
export function sharingGate(i: { configured: boolean; authReady: boolean; signedIn: boolean; status: SharingStatus | null;
  statusError: boolean; localAge: LocalAge | null; consentToken: string | null; today: string; now: string }): GateStep;
```

**게이트 순서**
1. 설정 안 됨 → `server_off`
2. `!authReady` → `loading`
3. 로그인 안 함, 또는 로그인했는데 `status?.registered === false`:
   - 나이 없음 → `age`
   - 나이가 미성년(`isMinorOn`)이고 토큰 없음 → `guardian`
   - 로그인 안 함 → `login`
   - 그 밖 → `register`
4. 로그인 + `statusError` → `error`
5. 로그인 + status null → `loading`
6. `suspendedUntil > now` → `suspended`
7. `!consentOk` → `consent_withdrawn`
8. `!termsOk` → `terms`
9. `!hasProfile` → `profile`
10. 그 밖 → `ready`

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
export function optimistic(p: FeedPost, next: Reaction | null): FeedPost; // likeCount·myReaction 갱신

// 목표 카드 상태
export function goalShareState(goal: Goal, userId: string | null): 'none' | 'uploading' | 'shared' | 'stale';
// share 없음 또는 ownerId≠userId → 'none'; status 'uploading' → 'uploading'; recordingUri 다름 → 'stale'; 아니면 'shared'
export function canManageShare(goal: Goal, userId: string | null): boolean;    // share 있고 ownerId === userId (게이트 ready 불필요)
export function applyServerStats(goal: Goal, s: { visibility: string; teamId: string | null } | undefined): Goal;
// s 없음(지워진 글) → share 제거 ; 있으면 share.visibility = fromServerVisibility(s.visibility) ?? 그대로, teamId 갱신
export function urlFresh(e: { url: string; at: number } | undefined, now: number): boolean; // now - at < URL_REUSE_MS

export type ReportReason = 'spam'|'abuse'|'hate'|'sexual'|'violence'|'privacy'|'copyright'|'child_safety'|'other';
export const REPORT_REASONS: readonly { id: ReportReason; label: Msg }[];
// 라벨: 스팸·광고 / 욕설·괴롭힘 / 혐오·차별 / 성적인 내용 / 폭력·위협 / 개인정보 노출 / 저작권 침해(남의 녹음·음원) / 어린이 안전 위협 / 기타
```

### B.4 `src/sharing/errors.ts` (순수)

```ts
export const SERVER_ERROR_CODES = [/* §A.8의 28개, 같은 순서 */] as const;
export type ServerErrorCode = (typeof SERVER_ERROR_CODES)[number];
export function serverErrorCode(err: unknown): ServerErrorCode | null;  // err.message 가 정확히 코드일 때
export function sharingErrorMessage(err: unknown): Msg;
// 순서: ① 서버 코드 표
//       ② storage 오류: status === 413 또는 statusCode === '413' → 너무 큼 / 415 → upload_invalid 문구
//       ③ Error.message 'recording_missing' / 'recording_too_big' / 'unsupported_audio' / 'timeout'
//       ④ 그 밖 authErrorMessage(err) (src/auth/profile.ts)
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
- `deleteAccount`에서 RPC 전에 `if (SHARING_ENABLED) await removeAllMyFiles().catch(() => {})`. 최선 노력; 실패해도 탈퇴는 진행.

**`src/recordingFiles.ts` / `.web.ts`**: 둘 다 `export async function readRecordingBlob(uri: string): Promise<Blob | null>` 추가. 네이티브는 null. 웹은 `idb:` 키면 IndexedDB의 blob, 그 밖은 `fetch(uri).blob()`.

**`src/sharing/upload.ts`** (네이티브) / **`upload.web.ts`**

```ts
export type UploadBody = { body: ArrayBuffer; kind: AudioKind; size: number };   // 둘 다 ArrayBuffer (Blob은 FormData로 가서 contentType이 무시됨)
export async function readRecording(uri: string): Promise<UploadBody>;
// 네이티브: const f = new File(uri)  (expo-file-system 58)
//           !f.exists → Error('recording_missing') ; f.size > MAX_UPLOAD_BYTES → Error('recording_too_big')
//           kind = audioKind(uri) ?? { ext:'m4a', mime:'audio/mp4' } ; body = await f.arrayBuffer()
//           (참고: 20MB면 다리(bridge)로 약 27MB가 오가요. 1.1에서는 받아들임)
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
- **업로드에는 타임아웃 없음.** 같은 목표의 `sharePost`가 진행 중이면 새로 시작하지 않고 그 약속을 돌려줌 (모듈 안 `Map<goalId, Promise>`).
- `table(...)`을 돌려주는 RPC(`create_post`, `create_team`)는 `data[0]`.

```ts
export async function getSharingStatus(): Promise<SharingStatus>;
export async function registerMember(consentToken: string | null): Promise<void>;   // p_terms_version: TERMS_VERSION
export async function acceptTerms(): Promise<void>;
export async function sharePost(goal: Goal, choice: ShareVisibility, teamId: string | null,
  o?: { onCreated?: (postId: string) => void }): Promise<{ postId: string }>;
// 1) body = await readRecording(goal.recordingUri)  2) args = postArgs(...) (Msg면 Error(msg))
// 3) rpc('create_post', args) → data[0] {post_id, audio_path}; onCreated(post_id)
// 4) storage.from(BUCKET).upload(audio_path, body.body, { contentType: body.kind.mime, upsert: false })
//    오류가 status 409 / statusCode '409' / 메시지에 'Duplicate' 또는 'already exists' = 이미 올라감 → 계속
// 5) rpc('finish_post', {p_post_id})
export async function changeAudience(postId: string, choice: ShareVisibility, teamId: string | null): Promise<void>;
export async function deletePost(postId: string): Promise<void>; // rpc delete_post → storage.remove([path]) (remove 실패는 무시: 다음 정리 때)
export async function cleanupMyFiles(): Promise<number>;         // my_orphan_files → remove
export async function removeAllMyFiles(): Promise<void>;
// userId 폴더를 list(userId, {limit:100, offset:0}) → 이름들 remove → 빈 목록이 나올 때까지, 최대 50번 (offset 늘리지 않음)
export async function getFeed(scope: FeedScope, o?: { teamId?: string | null; before?: FeedCursor | null; limit?: number }):
  Promise<{ posts: FeedPost[]; next: FeedCursor | null }>;
export async function getMyPostStats(postIds: string[]): Promise<Record<string, { status: 'uploading' | 'ready';
  visibility: ServerVisibility; teamId: string | null; likeCount: number; dislikeCount: number; hidden: boolean }>>;
export async function getAudioUrl(path: string, o?: { fresh?: boolean }): Promise<string>;
// createSignedUrl(path, SIGNED_URL_SEC), 메모리 캐시(urlFresh). fresh면 캐시 무시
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
| upload_invalid | 올릴 수 없는 녹음 파일이에요 (20MB까지, m4a·webm) |
| minor_public_not_allowed | 만 14세 미만은 "모두"에게 나눌 수 없어요. 친구나 팀을 골라 주세요 |
| team_required | 어느 팀에 보여 줄지 골라 주세요 |
| not_team_member | 그 팀의 팀원이 아니에요 |
| not_team_owner | 팀장만 할 수 있어요 |
| too_many_teams | 팀은 만들기 5개, 들어가기 20개까지예요 |
| minors_closed | 지금은 만 14세 미만의 나눔 가입을 받지 않아요. 연습 기능은 그대로 쓸 수 있어요 |

**그 밖**

| 경우 | 문장 |
|---|---|
| storage 413 / recording_too_big | 녹음이 너무 커요 (20MB까지). 조금 짧게 다시 녹음해 주세요 |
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
- `goalShareState`: 다른 주인 → `'none'`; 녹음 바뀜 → `'stale'`. `canManageShare`. `applyServerStats`(없음 → share 제거, 범위 갱신). `urlFresh`.
- `joinResultMessage('joined','A')`의 params.
- **SQL 계약 검사** (`node:fs`로 파일 읽기):
  - `supabase/migrations/*.sql`의 모든 `raise exception '<code>'`가 `SERVER_ERROR_CODES` 안에 있고, 모든 코드에 문장이 있음
  - 씨앗 `terms_version` = `TERMS_VERSION`, `consent_version` = `CONSENT_VERSION`
  - `20971520`이 마이그레이션에 있고 `MAX_UPLOAD_BYTES`와 같음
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
  register(): Promise<void>;          // registerMember(consentToken) → 토큰 지움 → 나이가 미성년이 아니면 localAge 지움 → refresh
                                      // consent_invalid / minors_closed 면 토큰 지움 (guardian 단계로 돌아감)
  acceptTerms(): Promise<void>;
};
export function ShareProvider({ children }: { children: ReactNode }): JSX.Element;
export function useShare(): Sharing;
```

- `auth.userId`가 바뀔 때, AppState가 `active`가 될 때, 함께 탭을 열 때 refresh.
- 사용자가 바뀌면 팀·통계를 비우고 `clearAudioUrls()` (토큰은 유지: 아이가 로그인하는 순간이 바로 사용자 변경이므로).
- 게이트는 B의 `sharingGate`로 계산.

### C.4 컴포넌트·화면 (새 파일)

| 파일 | props | 역할 |
|---|---|---|
| `src/components/SharingGate.tsx` | `{ notify: Notify; children: ReactNode; compact?: boolean; footer?: ReactNode }` | `useShare().gate`에 맞는 단계 화면, `ready`면 `children`. AccountSheet에서 export한 `LoginSteps`, `ProfileForm`, `NotConfigured`와 `GuardianPanel`을 안에 넣음. 로그인 상태이고 ready가 아니면 `footer`를 아래에 그림. 모달 겹치기 없음 |
| `src/components/GuardianPanel.tsx` | `{ birthYm: string \| null; onDone: (token: string) => void; onCancel: () => void; onNotMinor: () => void; notify: Notify }` | 보호자 화면. `createGuardianClient()`와 `guardian.ts` 사용. `birthYm` 없으면 자녀 생년월 입력을 보여 줌 |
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
  - 활성이고 게이트 `ready`일 때, `share.ownerId === userId`인 목표만 모아 `getMyPostStats` → `applyServerStats`로 범위·팀 갱신, 결과에 없으면 `share` 제거.
  - 삭제 대화창(아래 C.5).

### C.5 흐름

**나눔 준비** (`SharingGate`, FeedScreen·ShareSheet·AccountSheet에서 같음)
1. `age`
   - 태어난 해: 숫자 4자리 입력, 기본값 없음. 태어난 달: 1–12 칩, 기본값 없음.
   - [다음] → `cleanBirthYm` → `saveLocalAge({minorUntil: 미성년이면 minorUntil(ym) 아니면 null, savedAt})`.
   - `birthYm`은 보호자 화면용으로 컴포넌트 상태에만. 저장 안 함.
   - 아래에 `나이를 잘못 골랐나요? 문의: {email}` 줄 (age·guardian 단계 둘 다).
2. `guardian`
   - 아이 화면: [보호자가 왔어요] → `GuardianPanel`; [나중에 할게요] → 닫기.
   - 앱이 다시 켜져 `birthYm`을 잃었으면 `GuardianPanel`에서 보호자가 자녀 생년월을 다시 입력.
3. `GuardianPanel`
   1. 동의 내용 (C.9 보호자 문장).
   2. 보호자 이메일 → [인증번호 받기] → `sendGuardianCode`. 60초 다시 보내기 타이머(`resendLeft` 재사용).
   3. 6자리 코드 + 체크박스 2개(둘 다 필수).
   4. [동의하기] → `confirmGuardianConsent` → `setConsentToken(token)`(30분 저장). 에러가 `not_minor`면 `onNotMinor()` → `saveLocalAge({minorUntil:null,…})` (보호자 말이 우선) 후 안내. `minors_closed`면 안내 후 닫기.
   5. 완료 화면 → [자녀에게 돌려주기].
4. `login`: 기존 `LoginSteps` + 미성년이면 안내 한 줄.
5. `register`: 약속 화면. [약속할게요] → `register()`.
6. `terms`: 다시 동의 화면 → `acceptTerms()`.
7. `profile`: 기존 `ProfileForm` + 제목.
8. `suspended`, `consent_withdrawn`, `error`, `loading`, `server_off`: 안내 화면.

**목표 나누기** (GoalCard `📤 나누기`)
- **보이는 조건**: 스위치 켜짐, 녹음 있음, 녹음·카운트인 중 아님, `shareState === 'none'`.
- **시트**는 게이트가 ready가 아니면 게이트를 그 자리에. ready면:
  1. 미리 보기: 제목, `describeGoal`, 악기, 종류, 날짜, 길이.
  2. `allowedChoices(status.minor)` 칩, 기본값 `defaultChoice`.
  3. 우리팀만: 팀 2개 이상이면 팀 칩, 1개면 자동 선택, 0개면 안내.
  4. 개인정보 안내.
  5. [📤 올리기]
     - `sharePost` 호출, `onCreated`에서 `goal.share = {…status:'uploading'}` 저장.
     - 성공: `status:'ready'`, `goal.visibility` = 고른 값.
     - 스피너, 버튼 잠금, 자동 재시도 없음.
     - 실패: 문장 표시, 카드에 `⚠️ 이어서 올리기` → `sharePost` 다시(서버가 같은 초안 재사용, 진행 중이면 그 약속에 합류).
- **관리 모드** (`shared` 또는 `stale`; **게이트 ready 불필요**, `canManageShare`만 확인)
  - 개수·숨김 안내 (개수는 게이트 ready일 때만 불러옴)
  - [공개 범위 바꾸기] → 칩 → [저장] → `changeAudience` (W 게이트라 정지 등이면 서버 에러 문장)
  - [나눔 그만하기] → 확인 → `deletePost` → `goal.share` 제거
  - stale: [🔄 새 녹음으로 바꾸기] → 확인 → `deletePost` → 같은 범위로 `sharePost`
- **나눈 목표 지우기**: `canManageShare`면 대화창 [폰에서만 지우기] / [나눈 글까지 지우기](먼저 `deletePost`) / [취소]. 다른 계정으로 나눈 목표면 `다른 계정으로 나눈 글이라 폰에서만 지울 수 있어요` + [폰에서만 지우기] / [취소].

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
  - 재생 오류면 `getAudioUrl(path, {fresh:true})`로 **한 번만** 다시; 또 실패하면 `이 녹음을 재생하지 못했어요`
  - `PlayerBar` 재사용(5초 이동, 0.5–1.5배)
  - 탭을 떠나면(`active` false) 멈춤
- 반응
  - 같은 버튼 다시 누르면 취소, 다른 버튼이면 바꾸기
  - 먼저 `reactionPlan`; 안 되면 `needLikes`로 대화창
  - 낙관적 갱신 → `setReaction` → 서버 값으로 교체 + `setStats`; 에러면 되돌림
  - 바쁠 때 버튼 잠금
- 내 글: 버튼 대신 개수 줄, 숨김이면 숨김 안내.
- `⋯`
  - 남의 글: [🚩 신고] (그 자리 이유 칩 → [신고하기] → 목록에서 뺌) / [🚫 차단] (확인 → `blockUser` → 그 사람 글 전부 뺌)
  - 내 글: [🌏 공개 범위] / [🗑 나눔 그만하기]

**친구·팀** (문장은 C.9). 확인은 전부 `Sheet` overlay 대화창.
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
- 자녀: 이메일, 닉네임·주 악기, 제한이 풀리는 날(태어난 달로 계산), 나누기로 고른 녹음과 목표 내용, 좋아요·싫어요, 친구·팀, 신고·차단 기록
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
- 🙈 신고가 여러 번 들어와 잠시 숨겨졌어요. 운영자가 24시간 안에 확인할게요.
- 공개 범위 바꾸기
- 나눔 그만하기
- 나눔을 그만할까요?
- 서버에 올린 녹음과 받은 좋아요·싫어요가 지워져요. 폰의 목표와 녹음은 그대로예요.
- 그만하기
- 녹음을 새로 했어요. 새 녹음으로 바꿀까요?
- 좋아요·싫어요는 처음부터 다시 시작해요.
- 🔄 새 녹음으로 바꾸기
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
- 팀 나가기
- 팀을 나갈까요?
- 팀장이 나가면 가장 먼저 들어온 팀원이 팀장이 돼요. 혼자면 팀이 지워져요.
- 팀 지우기
- 팀을 지울까요?
- 이 팀에 나눈 글은 쓴 사람만 볼 수 있게 바뀌어요.
- 아직 팀이 없어요. 팀을 만들거나 초대 코드로 들어가 봐요.

**계정**
- 보호자 동의: {email}
- 닉네임·프로필과 나눈 녹음·좋아요·친구·팀이 서버에서 지워지고 되돌릴 수 없어요.\n이 폰에 저장된 목표·녹음은 그대로 남아요.

  (지금의 탈퇴 확인 문장을 대신함. 옛 문장은 다른 곳에서 안 쓸 때만 `messages.ts`에서 지움.)

**그리고 §B.6의 모든 문장** (신고 이유 라벨 포함).

---

## D. 문서·규정 (담당: A)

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
   - §2 보관: 올리다 만 글 24시간, 보호자 토큰 30분, 가입 안 마친 계정 7일(보호자 확인용 임시 계정 1일), 횟수 기록 2일, 그 밖은 삭제 때까지. 탈퇴하면 녹음 파일 삭제, 남은 파일은 운영자가 7일 안에 삭제. 신고 기록은 신고된 사람이 탈퇴할 때까지. Supabase 로그·백업은 Supabase 보관 기간.
   - §3: 다른 이용자가 내가 나눈 것을 녹음할 수 있음.
   - §4: Supabase가 녹음 저장; 신고 알림에는 개인정보 없음.
   - §6: 보호자 권리.
   - §7: 만 14세 미만 절차, "모두" 제한, 어른의 먼저 친구 요청 금지, 이메일로 철회 → 7일 안 삭제.
   - §8: 비공개 저장소 + 30분짜리 링크.
   - 새 시행일.
2. **`docs/terms.html`** (한국어·영어)
   - "곧" 삭제.
   - 약속 화면과 다시 동의.
   - 만 14세 미만 동의, "모두" 제한, 어른의 먼저 친구 요청 금지. 운영자가 미성년 신규 가입을 멈출 수 있음.
   - 나눈 녹음은 바꿀 수 없음; 범위 바꾸기·삭제만.
   - 신고 이유; 3명 신고 시 자동 숨김(만 14세 미만 글은 어린이 안전 신고 1번); 24시간 안 검토; 제재 단계(삭제, 7일, 30일, 영구); 이의는 이메일. 글을 지워도 신고 기록은 남음.
   - 차단 효과(조용히, 양방향).
   - 정보통신망법 제44조의2 임시조치; 저작권법 제103조 요청 시 삭제.
   - 싫어요 규칙: 좋아요 누른 글이 사라지면 권한도 줄어듦; 싫어요 개수는 글쓴이만; 같은 사람에게 7일 2번.
   - 친구·팀 새 조항(팀장 넘기기, 팀 삭제 시 글은 쓴 사람만), 한도(하루 10개, 20MB, 15분, 200개, 팀원 50명).
   - 탈퇴하면 녹음도 삭제.
3. **`docs/index.html`**: FAQ(신고·차단, 숨겨진 글, 보호자 동의 철회, 탈퇴 시 녹음 삭제, 나이를 잘못 골랐을 때). "곧 업데이트" 삭제.
4. **새 `docs/guardian.html`** (버전 `guardian-1`, 한국어·영어): `GuardianPanel`과 같은 글 + 철회 절차(이메일 → 7일 안 계정·녹음 삭제).
5. **`supabase/templates/otp-email.html`**
   - `{{ if .Data.guardian_only }}` 블록: "자녀의 Practice and peace 나눔 가입에 대한 보호자 동의 확인 번호예요." + **동의 내용 요약을 메일 본문에 직접** (모으는 정보, 목적, 보관 기간, 동의하지 않을 권리, "모두" 제한) + 전문 링크 `https://kwontobi.github.io/Practice-app/guardian.html` + "동의하지 않으시면 번호를 입력하지 마세요." `{{ end }}`.
   - 모든 메일에 한 줄: "자녀의 가입 동의를 위해 받은 번호라면 위 동의 내용을 먼저 읽어 주세요."
   - HANDOFF에 "대시보드 템플릿 2개(Magic Link, Confirm signup) 모두 이 줄 필요" 적기.
6. **`store/CHECKLIST.md`** 새 절 "1.1(공유)에서 할 일"
   - **법률 확인**: 만 14세 미만 동의 방식(시행령 제17조의2 "준하는 방법") 확인 전이면 `update private.settings set value='off' where key='minors_enabled';`
   - SQL Editor에서 000(고친 것) → 100 → 200 → 300 차례로 실행.
   - `pg_cron` 켜고 300 다시 실행.
   - 선택: `pg_net` + Vault 비밀 `report_webhook_url`(Discord), 시험 신고 1번.
   - 버킷 확인.
   - Auth: Rate Limits에서 이메일 발송 한도 올리기(보호자 흐름은 메일 2배), OTP 만료 600초 이하, 익명 로그인 꺼짐.
   - 메일 템플릿 2개.
   - `private.banned_terms` 씨앗 더 넣기.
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

1. **만 14세 미만 가입 순서**: 보호자 동의가 먼저예요. 보호자가 같은 폰에서 보호자 이메일 인증번호로 확인하고 동의하면, 아이가 자기 이메일로 가입해요. 동의 전에는 아이 정보를 서버에 하나도 보내지 않아요. 보호자의 임시 로그인 계정은 바로 지우고, 보호자 이메일은 가려진 형태와 해시값(되돌리기 어려운 값)으로만 남겨요. 법적으로 '준하는 방법'(시행령 제17조의2)에 해당한다고 보지만 **출시 전 법률 확인이 꼭 필요해요**. 문제가 있으면 서버 스위치(`minors_enabled`)를 끄면 앱 업데이트 없이 만 14세 미만 신규 가입만 멈춰요. 이메일 인증은 아이가 두 번째 메일함으로 흉내 낼 수 있는 약한 방법이고, 독일·네덜란드 등은 16세 기준이라 해외 위험이 남아요.
2. **보호자 이메일 ≠ 아이 이메일**: 같으면 가입이 막혀요.
3. **나이**: 태어난 해·달은 폰에서만 쓰고, 서버에는 "만 14세 미만이면 제한이 풀리는 날"만 저장해요(생일 달까지는 13세로 봄). 이 날짜로 태어난 달을 알 수 있어서 방침에 그대로 적어요. 처음 고른 나이는 앱에서 못 바꿔요(아이가 다시 고르는 것 방지). 잘못 골랐으면 문의 메일. 14세 이상 답은 가입 뒤 폰에서 지워요(형제가 같은 폰을 쓸 때). 보호자가 입력한 나이가 14세 이상이면 그 말을 따라요.
4. **만 14세 미만은 '모두' 공개 불가**, 그리고 **어른이 먼저 친구 요청을 못 보내요**(아이는 부모·선생님에게 보낼 수 있음). 아이 글은 "어린이 안전 위협" 신고 1번에 숨겨요.
5. **'나만'은 서버에 올리지 않아요.**
6. **프로필은 본인만 직접 볼 수 있어요.** 남의 닉네임은 피드·친구·팀에서만 보여요. 금칙어(처음엔 '운영자', '관리자')를 추가로 막아요. 나이 단계 전에는 닉네임을 못 만들어요.
7. **싫어요 규칙**: "지금 남아 있는 좋아요" 기준. 좋아요를 취소하면 권한도 줄어요. 딱 10개일 때 하나를 싫어요로 바꾸기는 안 돼요. 같은 사람에게 7일에 2번까지. 👎 개수는 글쓴이만, 누가 눌렀는지는 아무도 몰라요.
8. **신고**: 9가지 이유 중 고르기. 서로 다른 3명이면 자동 숨김, 신고한 사람 화면에서는 바로 사라짐. 글쓴이가 글을 지워도 신고 기록은 남아요(피하기 방지). 사람(닉네임)도 신고할 수 있어요. 운영자가 매일 확인(24시간 약속). Discord 알림은 선택.
9. **차단**: 양쪽 다 안 보이고, 친구·요청·서로의 좋아요·싫어요를 지우고, 상대에게 알리지 않아요.
10. **팀**: 초대 코드 8글자(0·O·1·I·L 뺌), 팀장만 보고 새로 만듦. 팀장이 나가거나 탈퇴하거나 운영자가 지워도 가장 먼저 들어온 팀원이 팀장, 혼자면 팀 삭제. 팀을 나가면 그 사람의 팀 글은 남에게 안 보이고, 팀이 지워지면 쓴 사람만 봐요. 팀원 50명, 만들기 5개, 들어가기 20개, 코드 시도 1시간 10번.
11. **나눈 녹음은 못 바꿔요**(범위 바꾸기·지우기만). 새로 녹음하면 "새 녹음으로 바꾸기", 좋아요는 처음부터.
12. **한도**: 하루 10개, 20MB, 15분, 글 200개, 반응 바꾸기 1시간 300번, 친구 요청 하루 20번, 신고 하루 20번, 차단 하루 30번.
13. **녹음 파일**: 비공개 저장소, **30분짜리** 임시 주소로만 재생(10분까지 재사용, 오류 나면 새 주소로 한 번 더). 탈퇴 때 앱이 먼저 지우고, 남은 파일은 운영자가 주 1회(방침에 "7일 이내").
14. **웹·윈도우 녹음**: 나눔이 켜졌을 때만 AAC mp4를 먼저 시도하고, 안 되면 webm. 1.0(나눔 꺼짐)은 지금 그대로. webm은 아이폰에서 안 될 수 있어 실기기 확인.
15. **자동 정리(pg_cron)**: 끝나지 않은 업로드 24시간, 보호자 임시 계정 1일, 가입 안 마친 계정 7일. 대시보드에서 pg_cron 켜기.
16. **준비 중 어느 단계에서도 로그아웃·탈퇴 가능**, 정지되거나 동의가 철회돼도 내 나눈 글은 지울 수 있어요.
17. **1.1에서 뺀 것**: 캡차, 재가입 막기, 신고자 신뢰도, 실시간 알림·푸시, 업로드 진행 막대. 검토 의견 중 "1.1은 14세 이상만" 제안은 주인 결정(14세 미만 보호자 동의)을 따르느라 받지 않고, 대신 스위치를 넣었어요.
18. **출시 전 할 일**: 법률 확인, 약관·방침·보호자 안내 7일 전 공지, 앱 개인정보 라벨 바꾸기, 나이 등급 다시 답하기, 심사용 계정(전용 Gmail), 메일 템플릿 2개, 이메일 발송 한도 올리기.

---

## 메모리

`kwontobi/practice-app`의 메모 `feedback_batch_iphone_testing`(주인은 여러 기능을 앞서 만들고 아이폰으로 한 번에 확인하는 걸 좋아함)만 썼어요. §D.8의 "한 번에 몰아서 확인할 목록"을 만드는 데만 영향을 줬어요.
