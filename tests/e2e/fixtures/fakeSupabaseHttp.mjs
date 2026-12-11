// Supabase falso para o navegador, interceptado pelo Playwright (nada sai para
// a rede): Auth (Etapa 10) e as RPCs da sincronização (Etapa 11c).
import { createHash } from 'node:crypto';
import { createFakeSupabase } from '../../fakes/fakeSupabase.mjs';

const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const jwt = (p) => `h.${b64u(p)}.s`;

/** Supabase Auth falso: usuários em memória, links de e-mail capturados. */
export function fakeAuth({ offline = false } = {}) {
  const users = new Map();     // email → { id, password, confirmed }
  const refresh = new Map();   // refresh_token → email
  const calls = [];
  const mail = [];             // links "enviados"
  const codes = new Map();     // PKCE: code → { email, challenge, type }
  let n = 0;
  const tokens = (email) => {
    const u = users.get(email);
    const rt = `rt-${++n}`;
    refresh.set(rt, email);
    return { access_token: jwt({ sub: u.id, email, exp: Math.floor(Date.now() / 1000) + 3600 }), refresh_token: rt, expires_in: 3600, token_type: 'bearer', user: { id: u.id, email } };
  };
  // PKCE: o link leva só um código; a sessão sai da troca com o segredo certo
  const link = (redirect, email, type, challenge) => {
    const code = `code-${++n}`;
    codes.set(code, { email, challenge, type });
    mail.push({ email, type, url: `${redirect}&code=${code}` });
  };
  // Sincronização (Etapa 11c): um servidor por usuário, escolhido pelo token —
  // como a RLS, uma conta nunca alcança as linhas de outra.
  const data = new Map();      // id do usuário → servidor falso da Etapa 8
  const rpcs = [];             // toda chamada: { name, sub, apikey, body }
  const dataOf = (id) => { if (!data.has(id)) data.set(id, createFakeSupabase()); return data.get(id); };
  async function rpc(u, body, auth, req, route, cors) {
    const name = u.pathname.split('/').pop();
    const sub = JSON.parse(Buffer.from(auth.replace('Bearer ', '').split('.')[1] ?? '', 'base64url').toString() || '{}').sub;
    rpcs.push({ name, sub, apikey: req.headers().apikey, body });
    const json = (status, d) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(d) });
    if (rpcStatus.value) return json(rpcStatus.value, { code: 'erro' });
    if (![...users.values()].some((x) => x.id === sub)) return json(401, { code: 'PGRST301' });
    if (name === 'tf_apply_changes') return json(200, await dataOf(sub).apply(body.ops));
    if (name === 'tf_pull_changes') return json(200, await dataOf(sub).pull(body.since, body.lim));
    return json(404, {});
  }
  const rpcStatus = { value: 0 };   // ≠ 0: as RPCs respondem com este erro HTTP
  async function handler(route) {
    const req = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (offline) return route.abort('internetdisconnected');
    const u = new URL(req.url());
    const body = req.postData() ? JSON.parse(req.postData()) : {};
    const auth = req.headers().authorization ?? '';
    if (u.pathname.startsWith('/rest/v1/rpc/')) return rpc(u, body, auth, req, route, cors);
    calls.push({ path: u.pathname, method: req.method(), query: Object.fromEntries(u.searchParams), body, apikey: req.headers().apikey });
    const json = (status, data) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(data) });
    if (u.pathname === '/auth/v1/signup') {
      if (!users.has(body.email)) users.set(body.email, { id: crypto.randomUUID(), password: body.password, confirmed: false });
      if (!users.get(body.email).confirmed) link(u.searchParams.get('redirect_to'), body.email, 'signup', body.code_challenge);
      return json(200, { id: crypto.randomUUID(), email: body.email });          // resposta "ofuscada", igual nos dois casos
    }
    if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'password') {
      const usr = users.get(body.email);
      if (!usr || usr.password !== body.password) return json(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      if (!usr.confirmed) return json(400, { error_code: 'email_not_confirmed', msg: 'Email not confirmed' });
      return json(200, tokens(body.email));
    }
    if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'refresh_token') {
      const email = refresh.get(body.refresh_token);
      if (!email) return json(400, { error_code: 'refresh_token_not_found' });
      return json(200, tokens(email));
    }
    if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'pkce') {
      const c = codes.get(body.auth_code);
      const ok = c && body.code_verifier && createHash('sha256').update(body.code_verifier).digest('base64url') === c.challenge;
      if (!ok) return json(400, { error_code: 'flow_state_not_found', msg: 'invalid flow state' });
      codes.delete(body.auth_code);
      if (c.type === 'signup') users.get(c.email).confirmed = true;
      return json(200, tokens(c.email));
    }
    if (u.pathname === '/auth/v1/recover') {
      if (users.has(body.email)) link(u.searchParams.get('redirect_to'), body.email, 'recovery', body.code_challenge);
      return json(200, {});
    }
    if (u.pathname === '/auth/v1/user' && req.method() === 'PUT') {
      const sub = JSON.parse(Buffer.from(auth.replace('Bearer ', '').split('.')[1] ?? '', 'base64url').toString() || '{}').sub;
      const entry = [...users.entries()].find(([, v]) => v.id === sub);
      if (!entry) return json(401, { msg: 'invalid JWT' });
      if (entry[1].password === body.password) return json(422, { error_code: 'same_password' });
      entry[1].password = body.password;
      entry[1].confirmed = true;
      return json(200, { id: sub, email: entry[0] });
    }
    if (u.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: cors });
    return json(404, {});
  }
  return {
    users, calls, mail, codes, handler, rpcs, rpcStatus, dataOf,
    /** Sessão pronta de um usuário (o que o app grava depois de entrar). */
    session(email) { const t = tokens(email); return { v: 1, access_token: t.access_token, refresh_token: t.refresh_token, expires_at: Math.floor(Date.now() / 1000) + 3600, user: t.user }; },
    confirmed(email, password) { users.set(email, { id: crypto.randomUUID(), password, confirmed: true }); return users.get(email).id; },
    /** Confirmação "pelo e-mail" (o link chega a confirmar a conta). */
    confirmLink(email) { const u = users.get(email); u.confirmed = true; return mail.filter(m => m.email === email && m.type === 'signup').at(-1).url; },
  };
}
