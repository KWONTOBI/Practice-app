// 서버만 빠르게 확인: 진짜 supabase-js 로 가입 → 글 → 저장소 → 탈퇴
const { startServer } = require('./server');
const { createClient } = require(`@supabase/supabase-js`);
(async () => {
  const S = await startServer({ apiPort: 47818, webPort: 47819, db: 'e2e_smoke' }); let bad = 0;
  const eq = (n, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) bad++; console.log(ok ? 'ok ' : 'BAD', n, ok ? '' : JSON.stringify(a) + ' != ' + JSON.stringify(b)); };
  const mk = () => createClient('http://127.0.0.1:47818', 'sb_publishable_e2e_fake', { auth: { persistSession: false, autoRefreshToken: false } });
  const c = mk(); const email = 'smoke@example.com';
  let r = await c.auth.signInWithOtp({ email, options: { shouldCreateUser: false } }); eq('모르는 메일', [r.error?.status, r.error?.code], [422, 'otp_disabled']);
  r = await c.auth.signInWithOtp({ email }); eq('otp', r.error, null);
  r = await c.auth.verifyOtp({ email, token: '000000', type: 'email' }); eq('틀린 번호', [r.error?.status, r.error?.code], [403, 'otp_expired']);
  r = await c.auth.verifyOtp({ email, token: '123456', type: 'email' }); eq('맞는 번호', !!r.data.session, true); const me = r.data.user.id;
  r = await c.rpc('my_sharing_status'); eq('status', [r.error, typeof r.data], [null, 'object']); console.log('   ', JSON.stringify(r.data));
  r = await c.rpc('register_member', { p_terms_version: '1.1' }); eq('register', r.error, null);
  r = await c.from('profiles').select('nickname, instrument').eq('id', me).maybeSingle(); eq('프로필 없음', [r.data, r.error], [null, null]);
  r = await c.from('profiles').upsert({ id: me, nickname: '스모크', instrument: '드럼' }, { onConflict: 'id' }).select('nickname, instrument').single(); eq('프로필', [r.data, r.error, r.status], [{ nickname: '스모크', instrument: '드럼' }, null, 201]);
  r = await c.rpc('no_such_fn'); eq('없는 함수', [r.status, r.error?.code], [404, 'PGRST202']);
  r = await mk().rpc('my_sharing_status'); eq('익명 거절', [r.status, r.error?.code], [401, '42501']);
  r = await c.rpc('list_my_teams'); eq('팀 없음', r.data, []);
  r = await c.rpc('my_orphan_files'); eq('고아 파일', r.data, []);
  r = await c.storage.from('recordings').upload(`${me}/x.webm`, new Uint8Array([1, 2, 3]).buffer, { contentType: 'audio/webm' }); eq('초안 없는 업로드 거절', [r.error?.statusCode, r.error?.message], ['403', 'new row violates row-level security policy']);
  r = await c.storage.from('recordings').upload(`${me}/x.webm`, new Uint8Array(16777217).buffer, { contentType: 'audio/webm' }); eq('16MB 초과', r.error?.statusCode, '413');
  r = await c.storage.from('recordings').list(me, { limit: 10 }); eq('목록', r.data, []);
  r = await c.storage.from('recordings').createSignedUrl(`${me}/x.webm`, 60); eq('서명 거절', r.error?.statusCode, '404');
  r = await c.auth.refreshSession(); eq('새 토큰', !!r.data.session, true);
  r = await c.rpc('delete_my_account'); eq('탈퇴', [r.status, r.error], [204, null]);
  r = await c.auth.getUser(); eq('탈퇴 뒤', r.error?.code, 'user_not_found');
  await S.close(); console.log(bad ? `${bad}개 실패` : '모두 통과'); process.exit(bad ? 1 : 0);
})();
