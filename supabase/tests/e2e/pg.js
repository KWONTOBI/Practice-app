// 아주 작은 Postgres 연결기 (유닉스 소켓, trust 인증). npm 패키지 없이 쓰려고 직접 만듦.
const net = require('net');

class PgError extends Error {
  constructor(f) { super(f.M); this.severity = f.S; this.code = f.C; this.detail = f.D ?? null; this.hint = f.H ?? null; this.where = f.W ?? null; }
}

class Conn {
  constructor(opts) { this.opts = opts; this.buf = Buffer.alloc(0); this.queue = []; this.cur = null; this.notices = []; }
  connect() {
    return new Promise((resolve, reject) => {
      const s = this.sock = net.connect(`${this.opts.dir}/.s.PGSQL.${this.opts.port}`);
      s.on('error', (e) => { this.dead = e; if (this.cur) { this.cur.reject(e); this.cur = null; } reject(e); });
      s.on('close', () => { this.dead ??= new Error('pg connection closed'); if (this.cur) { this.cur.reject(this.dead); this.cur = null; } });
      s.on('data', (d) => this._data(d));
      s.on('connect', () => {
        const kv = ['user', this.opts.user, 'database', this.opts.database, 'client_encoding', 'UTF8', 'application_name', 'e2e'].map((x) => x + '\0').join('') + '\0';
        const b = Buffer.alloc(8 + Buffer.byteLength(kv));
        b.writeInt32BE(b.length, 0); b.writeInt32BE(196608, 4); b.write(kv, 8);
        this.cur = { rows: [], cols: [], resolve: () => resolve(this), reject };
        s.write(b);
      });
    });
  }
  _data(d) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    while (this.buf.length >= 5) {
      const len = this.buf.readInt32BE(1);
      if (this.buf.length < len + 1) return;
      const t = String.fromCharCode(this.buf[0]); const m = this.buf.subarray(5, len + 1);
      this.buf = this.buf.subarray(len + 1); this._msg(t, m);
    }
  }
  _msg(t, m) {
    const c = this.cur;
    if (t === 'T') {
      const n = m.readInt16BE(0); let p = 2; c.cols = [];
      for (let i = 0; i < n; i++) { const e = m.indexOf(0, p); c.cols.push(m.toString('utf8', p, e)); p = e + 19; }
    } else if (t === 'D') {
      const n = m.readInt16BE(0); let p = 2; const row = [];
      for (let i = 0; i < n; i++) { const l = m.readInt32BE(p); p += 4; if (l < 0) row.push(null); else { row.push(m.toString('utf8', p, p + l)); p += l; } }
      c.rows.push(row);
    } else if (t === 'C') { c.tag = m.toString('utf8', 0, m.length - 1); }
    else if (t === 'E' || t === 'N') {
      const f = {}; let p = 0;
      while (m[p]) { const k = String.fromCharCode(m[p]); const e = m.indexOf(0, p + 1); f[k] = m.toString('utf8', p + 1, e); p = e + 1; }
      if (t === 'E') { if (c) c.err ??= new PgError(f); } else this.notices.push(f.M);
    } else if (t === 'Z') {
      this.tx = String.fromCharCode(m[0]); this.cur = null;
      if (c) (c.err ? c.reject(c.err) : c.resolve({ rows: c.rows, cols: c.cols, tag: c.tag }));
    }
  }
  /** 값($1..)은 글자(text)로 보냄. 한 연결에서 한 번에 하나만 */
  query(sql, params) {
    if (this.dead) return Promise.reject(this.dead);
    if (this.cur) return Promise.reject(new Error('busy connection'));
    return new Promise((resolve, reject) => {
      this.cur = { rows: [], cols: [], resolve, reject };
      const msg = (t, body) => { const b = Buffer.alloc(5); b.write(t, 0); b.writeInt32BE(body.length + 4, 1); return Buffer.concat([b, body]); };
      const z = (s) => Buffer.from(s + '\0');
      if (!params) { this.sock.write(msg('Q', z(sql))); return; }
      const i16 = (n) => { const b = Buffer.alloc(2); b.writeInt16BE(n); return b; }; const i32 = (n) => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
      const vals = params.map((v) => { if (v === null || v === undefined) return i32(-1); const b = Buffer.from(String(v)); return Buffer.concat([i32(b.length), b]); });
      this.sock.write(Buffer.concat([
        msg('P', Buffer.concat([z(''), z(sql), i16(0)])),
        msg('B', Buffer.concat([z(''), z(''), i16(0), i16(params.length), ...vals, i16(0)])),
        msg('D', Buffer.concat([Buffer.from('P'), z('')])),
        msg('E', Buffer.concat([z(''), i32(0)])), msg('S', Buffer.alloc(0)),
      ]));
    });
  }
  end() { this.dead ??= new Error('ended'); this.sock.end(Buffer.from([0x58, 0, 0, 0, 4])); }
}

class Pool {
  constructor(opts, max = 6) { this.opts = opts; this.max = max; this.idle = []; this.n = 0; this.wait = []; }
  async _get() {
    const c = this.idle.pop(); if (c && !c.dead) return c;
    if (c) this.n--;
    if (this.n < this.max) { this.n++; try { return await new Conn(this.opts).connect(); } catch (e) { this.n--; throw e; } }
    return new Promise((r) => this.wait.push(r));
  }
  _put(c) { const w = this.wait.shift(); if (w && !c.dead) w(c); else this.idle.push(c); }
  /** 트랜잭션 안에서 실행. 실패하면 rollback 하고 그대로 던짐 */
  async tx(fn, rollback = false) {
    const c = await this._get();
    try {
      await c.query('begin');
      try { const r = await fn(c); await c.query(rollback ? 'rollback' : 'commit'); return r; }
      catch (e) { if (!c.dead) await c.query('rollback'); throw e; }
    } finally { this._put(c); }
  }
  async query(sql, params) { const c = await this._get(); try { return await c.query(sql, params); } finally { this._put(c); } }
  end() { for (const c of this.idle) c.end(); this.idle = []; }
}
module.exports = { Pool, Conn, PgError };
