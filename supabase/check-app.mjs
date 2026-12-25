// 앱 쪽에서 본 서버 점검: 로그인 설정과 "로그인 안 한 사람"에게 막혀 있는지 확인해요. (읽기만, 아무것도 바꾸지 않음)
// 쓰는 법: 저장소 폴더에서  node supabase/check-app.mjs   (.env 의 주소와 publishable 키를 읽음)
// 주소와 키는 화면에 찍지 않아요. 그래서 결과를 캡처해서 보여 줘도 괜찮아요.
import { existsSync, readFileSync } from 'node:fs';

const file = process.argv[2] ?? new URL('../.env', import.meta.url);
let bad = 0;
const line = (ok, name, now, todo = '') => {
  if (!ok) bad++;
  console.log(`${ok ? '✅' : '❌'} ${name} — ${now}${ok || !todo ? '' : `\n   할 일: ${todo}`}`);
};
const stop = (name, now, todo) => {
  line(false, name, now, todo);
  process.exit(1);
};

// ① .env 읽기
if (!existsSync(file)) {
  stop('.env 파일', '없음', '터미널에서 cp .env.example .env → .env 에 Supabase 주소와 publishable 키 붙여넣기');
}
const env = Object.fromEntries(
  readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^(["'])(.*)\1$/, '$2')]),
);
const key = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';
let base = '';
try {
  base = new URL(env.EXPO_PUBLIC_SUPABASE_URL).origin;
} catch {
  stop('서버 주소', '비었거나 모양이 틀림', '.env 의 EXPO_PUBLIC_SUPABASE_URL 에 https://….supabase.co 주소 붙여넣기');
}

// ② 키 종류: 공개 키만. 비밀 키면 서버에 보내지도 않고 멈춤
const jwtRole = (k) => {
  try {
    return JSON.parse(Buffer.from(k.split('.')[1], 'base64url').toString()).role ?? '';
  } catch {
    return '';
  }
};
if (!key) stop('앱 키', '비어 있음', '.env 의 EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY 에 publishable 키 붙여넣기');
if (key.startsWith('sb_secret_') || jwtRole(key) === 'service_role') {
  stop('앱 키', '비밀 키가 들어 있어요!', '.env 에서 바로 지우고 publishable 키로 바꾸기. 이 키로 앱을 만든 적이 있다면 대시보드에서 비밀 키를 새로 만들기');
}
line(key.startsWith('sb_publishable_') || jwtRole(key) === 'anon', '앱 키', '공개 키', 'publishable 키가 맞는지 다시 복사하기');

// ③ 서버에 물어보기
async function ask(path, headers = {}, init = {}) {
  try {
    const res = await fetch(base + path, {
      ...init,
      headers: { apikey: key, ...headers },
      signal: AbortSignal.timeout(20000),
    });
    const text = await res.text();
    let body = {};
    try {
      body = JSON.parse(text);
    } catch {
      /* JSON 이 아니면 상태 번호만 봄 */
    }
    return { status: res.status, body };
  } catch (e) {
    return { status: 0, body: {}, error: e?.cause?.code ?? e?.name ?? '알 수 없음' };
  }
}

const auth = await ask('/auth/v1/settings');
if (auth.status === 401 || auth.status === 403) stop('서버 연결', '키를 받아 주지 않음', '주소와 키가 같은 프로젝트 것인지 확인하고 다시 복사하기');
if (auth.status !== 200) {
  stop('서버 연결', `대답 없음 (${auth.error ?? auth.status})`, '인터넷을 확인하고, 대시보드에서 프로젝트가 멈춰(Paused) 있으면 Resume project 누르기');
}
line(true, '서버 연결', '됨');
const signIn = 'Authentication → Sign In / Providers';
line(auth.body.external?.email === true, '이메일 로그인', auth.body.external?.email ? '켜짐' : '꺼짐', `${signIn} → Email 켜기`);
line(auth.body.disable_signup === false, '새 가입 받기', auth.body.disable_signup === false ? '켜짐' : '꺼짐', `${signIn} → Allow new users to sign up 켜기`);
line(auth.body.mailer_autoconfirm === false, '이메일 확인(Confirm email)', auth.body.mailer_autoconfirm === false ? '켜짐' : '꺼짐 (위험)', `${signIn} → Confirm email 켜기. 꺼져 있으면 남의 이메일로 가입할 수 있어요`);
line(auth.body.external?.anonymous_users === false, '익명 로그인', auth.body.external?.anonymous_users === false ? '꺼짐' : '켜짐', `${signIn} → Allow anonymous sign-ins 끄기`);

// ④ 로그인 안 한 사람에게 막혀 있는지 (막혔다는 대답이 와야 좋은 것)
const noSql = (r) => ['PGRST202', 'PGRST205', '42P01'].includes(r.body.code);
const denied = (r) => r.body.code === '42501';
const runSql = 'SQL 4개를 실행했는지 supabase/check.sql 로 확인하기';
const say = (r) => (denied(r) ? '막힘' : noSql(r) ? '아직 없음' : `열려 있거나 이상함 (${r.status} ${r.body.code ?? ''})`);
const table = await ask('/rest/v1/posts?select=id&limit=1');
line(denied(table), '로그인 안 하고 글 표 읽기', say(table), runSql);
const fn = await ask('/rest/v1/rpc/my_sharing_status', { 'content-type': 'application/json' }, { method: 'POST', body: '{}' });
line(denied(fn), '로그인 안 하고 함수 부르기', say(fn), runSql);
const hidden = await ask('/rest/v1/settings?select=key&limit=1', { 'accept-profile': 'private' });
line(hidden.body.code === 'PGRST106', '운영용 자료(private)', hidden.body.code === 'PGRST106' ? '밖에서 안 보임' : `보일 수 있음 (${hidden.status} ${hidden.body.code ?? ''})`,
  'Project Settings → Data API → Exposed schemas 에서 private 빼기');

console.log(bad ? `\n고칠 것이 ${bad}개 있어요.` : '\n✅ 앱 쪽 점검 통과');
process.exitCode = bad ? 1 : 0;
