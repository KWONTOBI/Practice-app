// 앱이 실제로 쓰는 Supabase 주소만 흉내 내는 서버 (npm 설치 없음).
// 규칙(RLS·함수)은 하나도 다시 만들지 않고, 진짜 마이그레이션이 든 Postgres 에
// PostgREST 처럼 authenticator 로 들어가 role + request.jwt.claims 만 바꿔서 실행함.
// 로그인(auth)·파일 보관(storage)의 겉모습만 여기서 만듦.
const http = require('http'); const crypto = require('crypto'); const fs = require('fs'); const path = require('path');
const { Pool } = require('./pg');
const SECRET = 'e2e-only-not-a-real-secret';
const OTP = '123456';
const RUN = path.join(__dirname, 'run');
const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
const hmac = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
const signJwt = (p) => { const h = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64(p); return h + '.' + hmac(h); };
const readJwt = (t) => { const [h, p, s] = String(t).split('.'); if (!s || hmac(h + '.' + p) !== s) return null; return JSON.parse(Buffer.from(p, 'base64url')); };
const now = () => Math.floor(Date.now() / 1000);
const q = (id) => '"' + String(id).replace(/"/g, '""') + '"';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.wasm': 'application/wasm' };

class HttpErr extends Error { constructor(status, body, headers) { super(body?.message ?? String(status)); this.status = status; this.body = body; this.headers = headers; } }
const authErr = (status, code, message) => new HttpErr(status, { code, message });
// 진짜 저장소 API 는 대부분 HTTP 400 + 본문 statusCode 로 답함 (storage/src/http/error-handler.ts)
const stErr = (code, error, message) => new HttpErr(400, { statusCode: String(code), error, message });

async function startServer({ db = 'e2e', apiPort = 47800, webPort = 47801, web = path.join(__dirname, 'web'), quiet = true } = {}) {
  const dir = fs.readFileSync(path.join(RUN, 'pgdir'), 'utf8').trim(); const port = fs.readFileSync(path.join(RUN, 'pgport'), 'utf8').trim();
  const maint = new Pool({ dir, port, user: 'postgres', database: 'postgres' }, 1);
  const S = {
    apiPort, webPort, db, log: [], faults: [], otpLog: [],
    cfg: { accessTtl: 3600, otpCooldown: 0, delay: 0 },
    files: new Map(), pending: new Map(), refresh: new Map(), sessions: new Set(), otpAt: new Map(), confirmed: new Set(),
  };
  let admin, api, fns;
  async function openDb() {
    await maint.query(`drop database if exists ${q(db)} with (force)`);
    await maint.query(`create database ${q(db)} template e2e_tpl`);
    admin = new Pool({ dir, port, user: 'postgres', database: db }, 3);
    api = new Pool({ dir, port, user: 'authenticator', database: db }, 8);
    // PostgREST 의 schema cache 처럼 public 함수의 인자·결과 모양을 미리 읽음
    const r = await admin.query(`select p.oid::text, p.proname, p.proretset, t.typtype, t.typname, p.prorettype = 'void'::regtype,
        coalesce((select jsonb_agg(jsonb_build_object('n', p.proargnames[i], 't', format_type(p.proargtypes[i-1], null), 'd', i > p.pronargs - p.pronargdefaults) order by i) from generate_series(1, p.pronargs) i), '[]')::text,
        p.provolatile, p.proargmodes is not null and 't' = any (p.proargmodes::text[])
      from pg_proc p join pg_type t on t.oid = p.prorettype where p.pronamespace = 'public'::regnamespace and t.typname <> 'trigger'`);
    fns = r.rows.map((x) => ({ oid: x[0], name: x[1], set: x[2] === 't', composite: x[3] === 'c' || x[8] === 't', isVoid: x[5] === 't', args: JSON.parse(x[6]), vol: x[7] }));
    S.files.clear(); S.pending.clear(); S.refresh.clear(); S.sessions.clear(); S.otpAt.clear(); S.confirmed.clear(); S.log.length = 0; S.faults.length = 0;
  }
  await openDb();
  S.reset = async () => { admin.end(); api.end(); await openDb(); };
  S.sql = async (sql, params) => { const r = await admin.query(sql, params); return r.rows.map((row) => Object.fromEntries(r.cols.map((c, i) => [c, row[i]]))); };

  // ── 역할 정하기 (게이트웨이 + PostgREST 의 JWT 확인)
  function who(req) {
    const m = /^Bearer (.+)$/i.exec(req.headers.authorization ?? '');
    if (!req.headers.apikey && !m) throw new HttpErr(401, { message: 'No API key found in request', hint: 'No `apikey` request header or url param was found.' });
    if (!m || m[1].startsWith('sb_')) return { role: 'anon', claims: { role: 'anon' } };
    const c = readJwt(m[1]);
    if (!c) throw new HttpErr(401, { code: 'PGRST301', details: null, hint: null, message: 'No suitable key or wrong key type' });
    if (c.exp <= now()) throw new HttpErr(401, { code: 'PGRST303', details: null, hint: null, message: 'JWT expired' });
    return { role: c.role, claims: c };
  }
  const asRole = (w, fn, rollback) => api.tx(async (c) => {
    await c.query(`select set_config('role', $1, true), set_config('request.jwt.claims', $2, true), set_config('search_path', '"public", "extensions"', true), set_config('statement_timeout', $3, true)`,
      [w.role, JSON.stringify(w.claims), w.role === 'anon' ? '3s' : '8s']);
    return fn(c);
  }, rollback);
  // PostgREST 의 오류 → HTTP 상태 (docs.postgrest.org/en/stable/references/errors.html)
  function pgHttp(e, w) {
    const c = e.code ?? '';
    let st = 400;
    if (/^PT\d{3}$/.test(c)) st = Number(c.slice(2));
    else if (c === '42501') st = w.role === 'anon' ? 401 : 403;
    else if (c === '23503' || c === '23505') st = 409;
    else if (c === '25006') st = 405;
    else if (c === '42883' || c === '42P01') st = 404;
    else if (c === '42P17' || c === '57014') st = 500;
    else if (/^(08|53)/.test(c)) st = 503;
    else if (/^(09|0L|0P|28)/.test(c)) st = c.startsWith('28') || c.startsWith('0L') || c.startsWith('0P') ? 403 : 500;
    else if (/^(25|2D|38|39|3B|40|54|55|57|58|F0|HV|P0|XX)/.test(c)) st = c === 'P0001' ? 400 : 500;
    return new HttpErr(st, { code: c, details: e.detail, hint: e.hint, message: e.message });
  }

  // ── auth/v1
  const uidOf = async (email) => (await admin.query('select id from auth.users where email = $1', [email])).rows[0]?.[0] ?? null;
  async function userJson(id) {
    const r = await admin.query('select id, email, raw_user_meta_data::text, created_at from auth.users where id = $1', [id]);
    if (!r.rows[0]) return null;
    const [uid, email, meta, at] = r.rows[0]; const iso = new Date(at).toISOString();
    return { id: uid, aud: 'authenticated', role: 'authenticated', email, email_confirmed_at: iso, phone: '', confirmed_at: iso, last_sign_in_at: new Date().toISOString(),
      app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: JSON.parse(meta ?? '{}'), identities: [], created_at: iso, updated_at: iso, is_anonymous: false };
  }
  async function session(id, sid = crypto.randomUUID()) {
    const user = await userJson(id); const exp = now() + S.cfg.accessTtl; const refresh_token = crypto.randomBytes(9).toString('base64url');
    S.sessions.add(sid); S.refresh.set(refresh_token, { id, sid, used: false });
    return { access_token: signJwt({ iss: `http://127.0.0.1:${apiPort}/auth/v1`, sub: id, aud: 'authenticated', exp, iat: now(), email: user.email, phone: '', app_metadata: user.app_metadata, user_metadata: user.user_metadata, role: 'authenticated', aal: 'aal1', amr: [{ method: 'otp', timestamp: now() }], session_id: sid, is_anonymous: false }),
      token_type: 'bearer', expires_in: S.cfg.accessTtl, expires_at: exp, refresh_token, user };
  }
  async function bearer(req) {
    const c = readJwt((/^Bearer (.+)$/i.exec(req.headers.authorization ?? '') ?? [])[1]);
    if (!c || c.exp <= now()) throw authErr(403, 'bad_jwt', 'invalid JWT: unable to parse or verify signature, token is expired');
    if (!(await userJson(c.sub))) throw authErr(403, 'user_not_found', 'User from sub claim in JWT does not exist');
    if (!S.sessions.has(c.session_id)) throw authErr(403, 'session_not_found', 'Session from session_id claim in JWT does not exist');
    return c;
  }
  async function auth(req, url, body) {
    const p = url.pathname.slice('/auth/v1'.length); const m = req.method;
    if (p === '/otp' && m === 'POST') {
      const email = String(body.email ?? '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw authErr(400, 'validation_failed', 'Unable to validate email address: invalid format');
      let id = await uidOf(email);
      if (!id && body.create_user === false) throw authErr(422, 'otp_disabled', 'Signups not allowed for otp');
      const left = S.cfg.otpCooldown - (Date.now() - (S.otpAt.get(email) ?? 0)) / 1000;
      if (left > 0) throw authErr(429, 'over_email_send_rate_limit', `For security purposes, you can only request this after ${Math.ceil(left)} seconds.`);
      if (!id) { // GoTrue 는 인증번호를 보낼 때 이미 auth.users 줄을 만듦 (data 는 처음 만들 때만 저장)
        id = crypto.randomUUID();
        const meta = { ...(body.data ?? {}), sub: id, email, email_verified: false, phone_verified: false };
        await admin.query('insert into auth.users (id, email, raw_user_meta_data, is_anonymous) values ($1, $2, $3::jsonb, false)', [id, email, JSON.stringify(meta)]);
      }
      S.otpAt.set(email, Date.now()); S.pending.set(email, OTP); S.otpLog.push({ email, create: body.create_user !== false, data: body.data ?? null });
      return { message_id: null };
    }
    if (p === '/verify' && m === 'POST') {
      const email = String(body.email ?? '').trim().toLowerCase();
      const id = await uidOf(email);
      if (!id || S.pending.get(email) !== String(body.token)) throw authErr(403, 'otp_expired', 'Token has expired or is invalid');
      S.pending.delete(email); S.confirmed.add(id);
      return session(id);
    }
    if (p === '/token' && m === 'POST' && url.searchParams.get('grant_type') === 'refresh_token') {
      const r = S.refresh.get(body.refresh_token);
      if (!r || !(await userJson(r.id)) || !S.sessions.has(r.sid)) throw authErr(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found');
      if (r.used && Date.now() - r.used > 10000) throw authErr(400, 'refresh_token_already_used', 'Invalid Refresh Token: Already Used');
      r.used ||= Date.now();
      return session(r.id, r.sid);
    }
    if (p === '/user') {
      const c = await bearer(req);
      if (m === 'PUT' && body.data) await admin.query("update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}') || $2::jsonb where id = $1", [c.sub, JSON.stringify(body.data)]);
      return userJson(c.sub);
    }
    if (p === '/logout' && m === 'POST') { const c = await bearer(req); S.sessions.delete(c.session_id); return undefined; }
    throw new HttpErr(404, { code: 'not_found', message: `e2e: auth ${m} ${p} 는 안 만듦` });
  }

  // ── rest/v1
  function single(req, rows) {
    if (!/vnd\.pgrst\.object/.test(req.headers.accept ?? '')) return rows;
    if (rows.length !== 1) throw new HttpErr(406, { code: 'PGRST116', details: `The result contains ${rows.length} rows`, hint: null, message: 'Cannot coerce the result to a single JSON object' });
    return rows[0];
  }
  async function rest(req, url, body, w) {
    const p = decodeURIComponent(url.pathname.slice('/rest/v1/'.length));
    if (p.startsWith('rpc/')) {
      const name = p.slice(4); const keys = Object.keys(body ?? {});
      if (req.method !== 'POST') throw new HttpErr(405, { code: 'PGRST101', message: 'e2e: POST 만', details: null, hint: null });
      const f = fns.find((x) => x.name === name && keys.every((k) => x.args.some((a) => a.n === k)) && x.args.every((a) => a.d || keys.includes(a.n)));
      if (!f) throw new HttpErr(404, { code: 'PGRST202', details: `Searched for the function public.${name} with parameters ${keys.join(', ')}`, hint: null, message: `Could not find the function public.${name}(${keys.join(', ')}) in the schema cache` });
      const used = f.args.filter((a) => keys.includes(a.n));
      const from = used.length ? `json_to_record($1::json) as a(${used.map((a) => `${q(a.n)} ${a.t}`).join(', ')}), lateral ` : '';
      const call = `public.${q(name)}(${used.map((a) => `${q(a.n)} := a.${q(a.n)}`).join(', ')})`;
      const sql = f.isVoid ? `select 1 from ${used.length ? from.replace(/, lateral $/, '') + `, lateral (select ${call}) v` : `(select ${call}) v`}`
        : f.composite || f.set ? `select coalesce(json_agg(${f.composite ? 'r' : 'r.v'}), '[]')::text from ${from}${call} as r${f.composite ? '' : '(v)'}`
          : `select to_json(r.v)::text from ${from}${call} as r(v)`;
      const out = await asRole(w, (c) => c.query(sql, used.length ? [JSON.stringify(body)] : []));
      if (f.isVoid) return undefined;
      const v = JSON.parse(out.rows[0][0] ?? 'null');
      if (f.set) return single(req, v);
      return f.composite ? v[0] ?? null : v;
    }
    // 표: 앱이 쓰는 select / eq / upsert 만
    const table = `public.${q(p)}`; const sel = (url.searchParams.get('select') ?? '*').split(',').map((c) => (c === '*' ? '*' : q(c))).join(', ');
    const where = []; const params = [];
    for (const [k, v] of url.searchParams) {
      if (['select', 'on_conflict', 'columns', 'order', 'limit', 'offset'].includes(k)) continue;
      if (!v.startsWith('eq.')) throw new HttpErr(400, { code: 'PGRST100', message: `e2e: 필터 ${k}=${v} 는 안 만듦`, details: null, hint: null });
      params.push(v.slice(3)); where.push(`${q(k)} = $${params.length}`);
    }
    const cond = where.length ? ` where ${where.join(' and ')}` : ''; const lim = url.searchParams.get('limit') ? ` limit ${Number(url.searchParams.get('limit'))}` : '';
    const wrap = (sql) => `with r as (${sql}) select coalesce(json_agg(r), '[]')::text from r`;
    const prefer = req.headers.prefer ?? ''; const repr = /return=representation/.test(prefer);
    if (req.method === 'GET') { const r = await asRole(w, (c) => c.query(wrap(`select ${sel} from ${table}${cond}${lim}`), params)); return single(req, JSON.parse(r.rows[0][0])); }
    if (req.method === 'POST') {
      const list = Array.isArray(body) ? body : [body]; const cols = Object.keys(list[0]);
      const conf = /resolution=(merge|ignore)-duplicates/.exec(prefer);
      const tgt = (url.searchParams.get('on_conflict') ?? 'id').split(',').map(q).join(', ');
      const sql = `insert into ${table} (${cols.map(q).join(', ')}) select ${cols.map((c) => 'b.' + q(c)).join(', ')} from json_populate_recordset(null::${table}, $1::json) b`
        + (conf ? ` on conflict (${tgt}) do ${conf[1] === 'merge' ? `update set ${cols.map((c) => `${q(c)} = excluded.${q(c)}`).join(', ')}` : 'nothing'}` : '');
      const r = await asRole(w, async (c) => { const o = await c.query(repr ? wrap(`${sql} returning ${sel}`) : sql, [JSON.stringify(list)]); return repr ? single(req, JSON.parse(o.rows[0][0])) : undefined; });
      return r === undefined ? undefined : { __status: 201, body: r };
    }
    if (req.method === 'PATCH') {
      const cols = Object.keys(body); params.push(JSON.stringify(body)); const n = params.length;
      const sql = `update ${table} set ${cols.map((c) => `${q(c)} = (json_populate_record(null::${table}, $${n}::json)).${q(c)}`).join(', ')}${cond}`;
      const o = await asRole(w, (c) => c.query(repr ? wrap(`${sql} returning ${sel}`) : sql, params)); return repr ? single(req, JSON.parse(o.rows[0][0])) : undefined;
    }
    throw new HttpErr(405, { code: 'e2e', message: `e2e: ${req.method} ${p}`, details: null, hint: null });
  }

  // ── storage/v1
  async function storage(req, url, raw, w, res) {
    const p = decodeURIComponent(url.pathname.slice('/storage/v1/object/'.length)); const m = req.method; const json = () => (raw.length ? JSON.parse(raw) : {});
    if (m === 'POST' && /^sign\/[^/]+$/.test(p)) { // 여러 개 한 번에 (createSignedUrls): 못 보는 것은 error 로
      const bucket = p.slice(5); const { paths, expiresIn } = json(); const out = [];
      for (const name of paths) {
        const ok = (await asRole(w, (c) => c.query('select storage_mock.can_sign($1, $2)', [bucket, name]))).rows[0][0] === 't';
        out.push(ok ? { path: name, error: null, signedURL: `/object/sign/${bucket}/${encodeURI(name)}?token=${signJwt({ url: `${bucket}/${name}`, iat: now(), exp: now() + Number(expiresIn) })}` }
          : { path: name, error: 'Either the object does not exist or you do not have access to it', signedURL: null });
      }
      return out;
    }
    if (m === 'POST' && p.startsWith('sign/')) {
      const [, bucket, name] = /^sign\/([^/]+)\/(.+)$/.exec(p);
      const ok = await asRole(w, (c) => c.query('select storage_mock.can_sign($1, $2)', [bucket, name]));
      if (ok.rows[0][0] !== 't') throw stErr(404, 'not_found', 'Object not found');
      const token = signJwt({ url: `${bucket}/${name}`, iat: now(), exp: now() + Number(json().expiresIn) });
      return { signedURL: `/object/sign/${bucket}/${encodeURI(name)}?token=${token}` };
    }
    if (m === 'POST' && p.startsWith('list/')) {
      const o = json(); const bucket = p.slice(5); const pre = o.prefix ? o.prefix.replace(/\/$/, '') + '/' : '';
      const r = await asRole(w, (c) => c.query(`select coalesce(json_agg(json_build_object('name', substr(o.name, length($2) + 1), 'id', o.id, 'updated_at', now(), 'created_at', now(), 'last_accessed_at', now(), 'metadata', o.metadata) order by o.name), '[]')::text from storage.objects o where o.bucket_id = $1 and o.name = any (array(select storage_mock.list($1, $2)))`, [bucket, pre]));
      const all = JSON.parse(r.rows[0][0]); const off = o.offset ?? 0; return all.slice(off, off + (o.limit ?? 100));
    }
    if (m === 'DELETE') {
      const bucket = p.replace(/\/$/, ''); const names = json().prefixes ?? [];
      const before = await asRole(w, (c) => c.query('select name from storage.objects where bucket_id = $1 and name = any (select json_array_elements_text($2::json))', [bucket, JSON.stringify(names)]));
      await asRole(w, (c) => c.query('select storage_mock.remove($1, array(select json_array_elements_text($2::json)))', [bucket, JSON.stringify(names)]));
      const gone = before.rows.map((r) => r[0]); for (const n of gone) S.files.delete(`${bucket}/${n}`);
      return gone.map((name) => ({ name, bucket_id: bucket }));
    }
    if (m === 'POST') {
      const [, bucket, name] = /^([^/]+)\/(.+)$/.exec(p); const mime = req.headers['content-type'] ?? 'application/octet-stream';
      if (/multipart/.test(mime)) throw stErr(400, 'e2e', 'e2e: multipart 업로드는 안 만듦 (앱은 ArrayBuffer 를 보냄)');
      try { await asRole(w, (c) => c.query('select storage_mock.upload($1, $2, $3, $4, $5)', [bucket, name, mime, raw.length, req.headers['x-upsert'] === 'true'])); }
      catch (e) {
        if (e.message === 'storage_404') throw stErr(404, 'Bucket not found', 'Bucket not found');
        if (e.message === 'storage_413') throw stErr(413, 'Payload too large', 'The object exceeded the maximum allowed size');
        if (e.message === 'storage_415') throw stErr(415, 'invalid_mime_type', `mime type ${mime} is not supported`);
        if (e.code === '23505') throw stErr(409, 'Duplicate', 'The resource already exists');
        if (e.code === '42501') throw stErr(403, 'Unauthorized', 'new row violates row-level security policy');
        throw e;
      }
      S.files.set(`${bucket}/${name}`, { data: raw, mime });
      return { Key: `${bucket}/${name}`, Id: crypto.randomUUID() };
    }
    throw stErr(404, 'e2e', `e2e: storage ${m} ${p} 는 안 만듦`);
  }
  async function serveSigned(req, url, res, extra) {
    const key = decodeURIComponent(url.pathname.slice('/storage/v1/object/sign/'.length)); const c = readJwt(url.searchParams.get('token') ?? '');
    if (!c || c.url !== key) throw stErr(400, 'InvalidSignature', 'The signature is invalid');
    if (c.exp <= now()) throw stErr(400, 'InvalidJWT', '"exp" claim timestamp check failed');
    const [b, ...n] = key.split('/'); const row = await admin.query('select 1 from storage.objects where bucket_id = $1 and name = $2', [b, n.join('/')]);
    const f = S.files.get(key); if (!f || !row.rows.length) throw stErr(404, 'not_found', 'Object not found');
    const h = { ...extra, 'content-type': f.mime, 'accept-ranges': 'bytes', 'cache-control': 'max-age=3600', etag: '"e2e"' };
    const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (!r) { res.writeHead(200, { ...h, 'content-length': f.data.length }); return res.end(req.method === 'HEAD' ? undefined : f.data); }
    const size = f.data.length; let a = r[1] ? Number(r[1]) : Math.max(0, size - Number(r[2])); let z = r[1] && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
    if (a >= size) { res.writeHead(416, { ...h, 'content-range': `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { ...h, 'content-range': `bytes ${a}-${z}/${size}`, 'content-length': z - a + 1 }); res.end(f.data.subarray(a, z + 1));
  }

  const cors = (req) => ({
    'access-control-allow-origin': req.headers.origin ?? '*', 'access-control-allow-credentials': 'true', vary: 'Origin',
    'access-control-allow-methods': 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS', 'access-control-max-age': '3600',
    'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*',
    'access-control-expose-headers': 'X-Total-Count, Link, X-Supabase-Api-Version, Content-Range, Content-Encoding, Content-Location, Content-Length, Accept-Ranges',
  });
  const onApi = async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${apiPort}`); const extra = cors(req);
    if (req.method === 'OPTIONS') { res.writeHead(200, extra); return res.end(); }
    const entry = { t: Date.now(), m: req.method, p: url.pathname, st: 0 }; S.log.push(entry);
    const send = (st, body, h = {}) => { entry.st = st; if (st >= 400) entry.err = body; if (res.headersSent) return; if (body === undefined) { res.writeHead(st, { ...extra, ...h }); return res.end(); }
      res.writeHead(st, { ...extra, 'content-type': 'application/json; charset=utf-8', ...h }); res.end(JSON.stringify(body)); if (!quiet) console.log(st, req.method, url.pathname, st >= 400 ? JSON.stringify(body) : ''); };
    try {
      const parts = []; for await (const c of req) parts.push(c); const raw = Buffer.concat(parts);
      entry.req = raw.length && /json/.test(req.headers['content-type'] ?? '') ? raw.toString().slice(0, 500) : raw.length || undefined;
      const fault = S.faults.find((f) => f.times > 0 && (!f.method || f.method === req.method) && new RegExp(f.path).test(url.pathname));
      if (fault?.after) { fault.times--; entry.fault = true; res.writeHead = () => res; res.end = () => { entry.st = -1; req.socket.destroy(); return res; }; } // 서버 일은 다 하고 답만 잃어버림
      else if (fault) { fault.times--; entry.fault = true; if (fault.delay) await new Promise((r) => setTimeout(r, fault.delay)); if (fault.drop) { entry.st = -1; return req.socket.destroy(); } if (fault.status) return send(fault.status, fault.body ?? { message: 'e2e fault' }); }
      if (S.cfg.delay) await new Promise((r) => setTimeout(r, S.cfg.delay));
      const parse = () => { try { return raw.length ? JSON.parse(raw) : {}; } catch { throw new HttpErr(400, { code: 'PGRST102', message: 'Empty or invalid json', details: null, hint: null }); } };
      if (url.pathname.startsWith('/auth/v1/')) { const b = await auth(req, url, parse()); return send(b === undefined ? 204 : 200, b, { 'x-supabase-api-version': '2024-01-01' }); }
      if (url.pathname.startsWith('/rest/v1/')) {
        const w = who(req);
        try { const b = await rest(req, url, parse(), w); if (b && b.__status) return send(b.__status, b.body); return send(b === undefined ? (req.method === 'POST' && !url.pathname.includes('/rpc/') ? 201 : 204) : 200, b); }
        catch (e) { if (e instanceof HttpErr) throw e; if (e.code) throw pgHttp(e, w); throw e; }
      }
      if (url.pathname.startsWith('/storage/v1/object/sign/') && req.method !== 'POST') { entry.st = req.headers.range ? 206 : 200; entry.range = req.headers.range; return await serveSigned(req, url, res, extra); }
      if (url.pathname.startsWith('/storage/v1/object/')) return send(200, await storage(req, url, raw, who(req), res));
      if (url.pathname === '/__e2e/sql') { const b = parse(); return send(200, await S.sql(b.sql, b.params)); }
      if (url.pathname === '/__e2e/reset') { await S.reset(); return send(200, { ok: true }); }
      if (url.pathname === '/__e2e/config') { Object.assign(S.cfg, parse()); return send(200, S.cfg); }
      if (url.pathname === '/__e2e/fault') { S.faults.push({ times: 1, ...parse() }); return send(200, S.faults); }
      if (url.pathname === '/__e2e/log') return send(200, S.log);
      send(404, { message: 'e2e: 없는 주소' });
    } catch (e) {
      if (e instanceof HttpErr) return send(e.status, e.body, { ...(url.pathname.startsWith('/auth/') ? { 'x-supabase-api-version': '2024-01-01' } : {}), ...e.headers });
      console.error('서버 오류', req.method, req.url, e); send(500, { message: String(e.message), code: e.code });
    }
  };
  const onWeb = (req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); let f = path.join(web, path.normalize(p));
    if (!f.startsWith(web) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(web, 'index.html');
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(res);
  };
  const listen = (h, pt) => new Promise((ok, no) => { const s = http.createServer(h); s.on('error', no); s.listen(pt, '127.0.0.1', () => ok(s)); });
  const s1 = await listen(onApi, apiPort); const s2 = await listen(onWeb, webPort);
  S.close = async () => { s1.closeAllConnections(); s2.closeAllConnections(); s1.close(); s2.close(); admin.end(); api.end(); await maint.query(`drop database if exists ${q(db)} with (force)`).catch(() => {}); maint.end(); };
  return S;
}
module.exports = { startServer, OTP };
if (require.main === module) {
  const apiPort = Number(process.env.E2E_HTTP_PORT ?? 47800); const webPort = Number(process.env.E2E_WEB_PORT ?? 47801);
  startServer({ apiPort, webPort, db: 'e2e_live', quiet: false }).then(() => console.log(`서버 http://127.0.0.1:${apiPort}  앱 http://127.0.0.1:${webPort}  인증번호 ${OTP}`));
}
