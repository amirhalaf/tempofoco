// Etapa 11b — testes da porta do servidor (adapters/driven/supabaseSync.js)
// com um `fetch` falso. Nenhuma rede. Exporta [nome, fn] para o placar de
// tests/domain.test.js.
import assert from 'node:assert/strict';
import { createSupabaseSync, jwtSub, SyncTransportError } from '../../adapters/driven/supabaseSync.js';
import { makeSyncUseCases } from '../../application/useCases/syncUseCases.js';
import { createFakeSupabase } from '../fakes/fakeSupabase.mjs';
import { createMemoryLocal, createMemoryStore } from '../fakes/memorySync.mjs';

export const supabaseSyncTests = [];
const t = (name, fn) => supabaseSyncTests.push([name, fn]);

const URL_ = 'https://proj-teste.supabase.co/';
const KEY = 'sb_publishable_teste';
const A = '11111111-2222-4333-8444-555555555555';
const B = '99999999-2222-4333-8444-555555555555';

const b64url = (s) => Buffer.from(s).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const jwt = (sub) => `${b64url('{"alg":"HS256"}')}.${b64url(JSON.stringify({ sub, role: 'authenticated' }))}.assinatura`;
function storageWith(session) {
  const map = new Map(session === undefined ? [] : [['tf_auth_v1', typeof session === 'string' ? session : JSON.stringify(session)]]);
  const log = [];
  return { map, log, getItem(k) { log.push(k); return map.has(k) ? map.get(k) : null; }, setItem(k, v) { map.set(k, v); }, removeItem(k) { map.delete(k); } };
}
const session = (id, { sub = id, ...extra } = {}) => ({ v: 1, access_token: jwt(sub), refresh_token: 'r', expires_at: 9e9, user: { id, email: 'x@example.invalid' }, ...extra });
const okAuth = () => ({ calls: 0, async refreshIfNeeded() { this.calls++; return { ok: true }; } });
function net(...responses) {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, ...init, body: init.body === undefined ? undefined : JSON.parse(init.body) });
    const r = responses.length > 1 ? responses.shift() : responses[0];
    if (r === 'offline') throw new TypeError('Failed to fetch');
    if (typeof r === 'function') return r(url, init);
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => { if (r.text !== undefined) throw new SyntaxError('json'); return r.body; } };
  };
  return { calls, fetchFn };
}
function port({ storage = storageWith(session(A)), auth = okAuth(), fetchFn, accountId = A } = {}) {
  return createSupabaseSync({ url: URL_, anonKey: KEY, accountId, auth, storage, fetchFn });
}
const row = (table, id, version = 1, fields = {}) => ({ table, id, version, deleted: false, fields });
async function rejectsWith(p, reason) {
  await assert.rejects(p, (e) => { assert.ok(e instanceof SyncTransportError, String(e)); assert.equal(e.reason, reason); return true; });
}

t('servidor: envio chama rpc/tf_apply_changes com a chave publicável e o token do usuário — e só isso', async () => {
  const n = net({ status: 200, body: [{ status: 'applied', row: row('books', 'b1') }] });
  const ops = [{ op_id: 'o1', table: 'books', row_id: 'b1', base_version: null, deleted: false, fields: { title: 'X' } }];
  const res = await port({ fetchFn: n.fetchFn }).apply(ops);
  assert.deepEqual(res, [{ status: 'applied', row: row('books', 'b1') }]);
  assert.equal(n.calls.length, 1);
  const c = n.calls[0];
  assert.equal(c.url, 'https://proj-teste.supabase.co/rest/v1/rpc/tf_apply_changes');
  assert.equal(c.method, 'POST');
  assert.deepEqual(c.headers, { apikey: KEY, Authorization: `Bearer ${jwt(A)}`, 'Content-Type': 'application/json', Accept: 'application/json' });
  assert.deepEqual(c.body, { ops });
});

t('servidor: recebimento chama rpc/tf_pull_changes com since/lim e devolve linhas e cursor', async () => {
  const n = net({ status: 200, body: { rows: [row('books', 'b1', 2), row('notes', 'n1')], cursor: 42 } });
  const page = await port({ fetchFn: n.fetchFn }).pull(10, 7);
  assert.equal(n.calls[0].url, 'https://proj-teste.supabase.co/rest/v1/rpc/tf_pull_changes');
  assert.deepEqual(n.calls[0].body, { since: 10, lim: 7 });
  assert.deepEqual(page, { rows: [row('books', 'b1', 2), row('notes', 'n1')], cursor: 42 });
});

t('servidor: token de outra conta, sessão de outra conta, sem sessão ou expirada → nenhuma requisição sai', async () => {
  const cases = [
    [storageWith(session(A, { sub: B })), 'mismatch'],        // token de B com a conta A aberta
    [storageWith(session(B)), 'mismatch'],                    // sessão inteira de B
    [storageWith({ ...session(A), access_token: 'lixo' }), 'mismatch'],
    [storageWith(undefined), 'no_session'],
    [storageWith('{quebrado'), 'no_session'],
    [storageWith(session(A, { expired: true })), 'expired'],
  ];
  for (const [storage, reason] of cases) {
    const n = net({ status: 200, body: [] });
    const p = port({ storage, fetchFn: n.fetchFn });
    await rejectsWith(p.apply([]), reason);
    await rejectsWith(p.pull(0, 10), reason);
    assert.equal(n.calls.length, 0, reason);
    assert.equal(p.lastError().reason, reason);
  }
});

t('servidor: renova o token antes de cada requisição e usa o renovado; renovação recusada ou sem rede não envia', async () => {
  const storage = storageWith(session(A));
  const novo = { ...session(A), access_token: `${jwt(A)}novo` };
  const auth = { calls: 0, async refreshIfNeeded() { this.calls++; storage.map.set('tf_auth_v1', JSON.stringify(novo)); return { ok: true, refreshed: true }; } };
  const n = net({ status: 200, body: [] });
  await port({ storage, auth, fetchFn: n.fetchFn }).apply([]);
  assert.equal(auth.calls, 1);
  assert.equal(n.calls[0].headers.Authorization, `Bearer ${novo.access_token}`);
  for (const [r, reason] of [[{ ok: false, expired: true }, 'expired'], [{ ok: false, offline: true }, 'offline']]) {
    const n2 = net({ status: 200, body: [] });
    await rejectsWith(port({ auth: { async refreshIfNeeded() { return r; } }, fetchFn: n2.fetchFn }).apply([]), reason);
    assert.equal(n2.calls.length, 0);
  }
});

t('servidor: 401, sem rede, erro HTTP e resposta fora do formato lançam (o motor não tira nada da fila)', async () => {
  const ops = [{ op_id: 'o1', table: 'books', row_id: 'b1', base_version: null, deleted: false, fields: {} }];
  const cases = [
    [{ status: 401, body: { code: 'PGRST301' } }, 'expired', (p) => p.apply(ops)],
    ['offline', 'offline', (p) => p.apply(ops)],
    [{ status: 500, body: {} }, 'http', (p) => p.apply(ops)],
    [{ status: 403, body: { code: '42501' } }, 'http', (p) => p.apply(ops)],
    [{ status: 200, text: 'não é json' }, 'bad_response', (p) => p.apply(ops)],
    [{ status: 200, body: [] }, 'bad_response', (p) => p.apply(ops)],                      // menos resultados
    [{ status: 200, body: [null] }, 'bad_response', (p) => p.apply(ops)],
    [{ status: 200, body: { rows: [], cursor: 5 } }, 'bad_response', (p) => p.pull(9, 10)], // cursor voltou
    [{ status: 200, body: { rows: [{ ...row('books', 'b1'), version: '2' }], cursor: 9 } }, 'bad_response', (p) => p.pull(0, 10)],
    [{ status: 200, body: { rows: [{ ...row('books', 'b1'), fields: [] }], cursor: 9 } }, 'bad_response', (p) => p.pull(0, 10)],
    [{ status: 200, body: { rows: 'x', cursor: 9 } }, 'bad_response', (p) => p.pull(0, 10)],
  ];
  for (const [resp, reason, call] of cases) {
    const p = port({ fetchFn: net(resp).fetchFn });
    await rejectsWith(call(p), reason);
    assert.equal(p.lastError().reason, reason);
  }
  // uma resposta boa limpa o último erro
  const n = net({ status: 500, body: {} }, { status: 200, body: { rows: [], cursor: 0 } });
  const p = port({ fetchFn: n.fetchFn });
  await rejectsWith(p.pull(0, 10), 'http');
  await p.pull(0, 10);
  assert.equal(p.lastError(), null);
});

t('servidor: linhas de tabelas que esta versão não conhece são puladas e contadas', async () => {
  const p = port({ fetchFn: net({ status: 200, body: { rows: [row('books', 'b1'), row('tabela_do_futuro', 'z')], cursor: 3 } }).fetchFn });
  const page = await p.pull(0, 10);
  assert.deepEqual(page.rows.map((r) => r.table), ['books']);
  assert.equal(page.cursor, 3);
  assert.equal(p.skipped(), 1);
});

t('servidor: só lê a sessão (tf_auth_v1) do armazenamento e nunca grava nada nele', async () => {
  const storage = storageWith(session(A));
  const before = new Map(storage.map);
  await port({ storage, fetchFn: net({ status: 200, body: [] }).fetchFn }).apply([]);
  assert.deepEqual([...new Set(storage.log)], ['tf_auth_v1']);
  assert.deepEqual(storage.map, before);
});

t('servidor: exige url, chave, conta aberta e auth', () => {
  assert.throws(() => createSupabaseSync({ anonKey: KEY, accountId: A, auth: okAuth() }));
  assert.throws(() => createSupabaseSync({ url: URL_, accountId: A, auth: okAuth() }));
  assert.throws(() => createSupabaseSync({ url: URL_, anonKey: KEY, auth: okAuth() }));
  assert.throws(() => createSupabaseSync({ url: URL_, anonKey: KEY, accountId: A }));
  assert.equal(jwtSub(jwt(A)), A);
  assert.equal(jwtSub('a.b'), null);
  assert.equal(jwtSub(undefined), null);
});

// ── Motor + porta do servidor sobre um "Supabase" falso por HTTP ─────────────
function httpServer(fake, { online = () => true } = {}) {
  return async (url, init) => {
    if (!online()) throw new TypeError('Failed to fetch');
    const body = JSON.parse(init.body);
    const data = url.endsWith('/tf_apply_changes') ? await fake.apply(body.ops) : await fake.pull(body.since, body.lim);
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(data)) };
  };
}

t('servidor + motor: sem rede a fila fica intacta (50 alterações) e esvazia quando a rede volta', async () => {
  const fake = createFakeSupabase();
  let up = false;
  const local = createMemoryLocal();
  const store = createMemoryStore();
  let n = 0;
  const engine = makeSyncUseCases({ store, local, server: port({ fetchFn: httpServer(fake, { online: () => up }) }), newId: () => `op-${++n}`, now: () => 'x' });
  for (let i = 0; i < 50; i++) local.edit('notes', `n${i}`, (r) => { r.fields = { text: `nota ${i}` }; });
  const off = await engine.sync();
  assert.equal(off.ok, false);
  assert.equal((await engine.getStatus()).pending, 50);
  assert.equal(fake.rows().length, 0);
  up = true;
  const on = await engine.sync();
  assert.equal(on.ok, true);
  assert.equal((await engine.getStatus()).pending, 0);
  assert.equal(fake.rows().length, 50);
  assert.equal(fake.maxApplyCount(), 1);
});

t('servidor + motor: a fila da conta A nunca sai com o token da conta B', async () => {
  const fake = createFakeSupabase();
  const n = { calls: 0 };
  const fetchFn = async (...a) => { n.calls++; return httpServer(fake)(...a); };
  const local = createMemoryLocal();
  const store = createMemoryStore();
  let k = 0;
  const engine = makeSyncUseCases({ store, local, server: port({ storage: storageWith(session(B)), fetchFn }), newId: () => `op-${++k}`, now: () => 'x' });
  local.edit('books', 'b1', (r) => { r.fields = { title: 'de A' }; });
  const r = await engine.sync();
  assert.equal(r.ok, false);
  assert.equal(n.calls, 0);
  assert.equal((await engine.getStatus()).pending, 1);
  assert.equal(fake.rows().length, 0);
});
