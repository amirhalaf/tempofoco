// Etapa 10 — Conta (beta): login no Supabase Auth com o modo conta ligado por
// ?conta=1. Tudo pela interface, contra um Supabase Auth FALSO interceptado
// pelo Playwright (nenhuma requisição sai para a rede). No modo local o app
// continua exatamente como antes: sem seção Conta, sem o módulo do Supabase,
// sem rede.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { open, readLs, test, waitForApp, finishOnboarding } from './harness.mjs';

const SB = 'https://tfteste.supabase.co';
const PLAYER = { name: 'Ana', playerClass: 'mago', level: 2, xp: 30, hasChosenClass: true, focusPath: 'saude' };
const LOCAL = { theme: 'dark', sched_v2: { player: PLAYER }, diary_v1: [{ id: 'n1', text: 'nota local', createdAt: '2026-12-01T10:00:00.000Z' }] };
const injectConfig = (cfg) => { globalThis.__TEMPOFOCO_TEST_SUPABASE__ = cfg; };
const CFG = { url: SB, anonKey: 'anon-teste' };

const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (p) => `h.${b64u(p)}.s`;

/** Supabase Auth falso: usuários em memória, links de e-mail capturados. */
function fakeAuth({ offline = false } = {}) {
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
  async function handler(route) {
    const req = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (offline) return route.abort('internetdisconnected');
    const u = new URL(req.url());
    const body = req.postData() ? JSON.parse(req.postData()) : {};
    const auth = req.headers().authorization ?? '';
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
    users, calls, mail, codes, handler,
    confirmed(email, password) { users.set(email, { id: crypto.randomUUID(), password, confirmed: true }); return users.get(email).id; },
    /** Confirmação "pelo e-mail" (o link chega a confirmar a conta). */
    confirmLink(email) { const u = users.get(email); u.confirmed = true; return mail.filter(m => m.email === email && m.type === 'signup').at(-1).url; },
  };
}

/** Abre o app com o modo conta ligado (?conta=1) e o Auth falso. */
async function openAccount({ storage = LOCAL, cfg = CFG, fake = fakeAuth(), path = '?conta=1', viewport } = {}) {
  const o = await open({ storage, initScript: injectConfig, initArg: cfg, viewport });
  o.page.setDefaultTimeout(6000);
  await o.ctx.route(`${SB}/**`, fake.handler);
  await o.page.goto(o.base + path);
  await waitForApp(o.page);
  return { ...o, fake };
}
async function gotoConfig(page) {
  await page.click('#sidebar .nav-item[data-view="config"]');
  await page.waitForSelector('#config-account:not([hidden])');
}
const msg = (page) => page.textContent('#acct-msg');
const scope = (page) => page.evaluate(() => document.documentElement.dataset.storageScope);
const lsRaw = (page, k) => page.evaluate((key) => localStorage.getItem(key), k);
const onlyLocalNet = (o) => o.requests.filter(u => !u.startsWith(o.base) && !u.startsWith('data:'));

await test('modo local (sem ?conta=1): sem seção Conta, sem o módulo do Supabase, sem rede, sem violação de CSP', async () => {
  const o = await open({ storage: LOCAL, initScript: () => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', e => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  } });
  o.page.setDefaultTimeout(6000);
  for (const v of ['saude', 'missoes', 'biblioteca', 'musculacao', 'perfil', 'anotacoes', 'calendario', 'config', 'dashboard']) {
    await o.page.click(`#sidebar .nav-item[data-view="${v}"]`);
  }
  await o.page.click('#sidebar .nav-item[data-view="config"]');
  assert.equal(await o.page.locator('#config-account').isVisible(), false);
  assert.equal(await scope(o.page), 'local');
  assert.ok(!o.requests.some(u => u.includes('supabaseAuth.js')), 'o módulo do Supabase não é carregado');
  assert.deepEqual(onlyLocalNet(o), []);
  assert.equal(await lsRaw(o.page, 'tf_auth_v1'), null);
  assert.deepEqual(await o.page.evaluate(() => window.__csp), []);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('?conta=1 sem projeto configurado: a seção avisa que contas não estão disponíveis; app local normal, sem rede', async () => {
  const o = await openAccount({ cfg: { url: '', anonKey: '' } });
  await gotoConfig(o.page);
  assert.match(await o.page.textContent('#config-account'), /Contas ainda não estão disponíveis/);
  assert.equal(await scope(o.page), 'local');
  assert.ok(!o.requests.some(u => u.includes('supabaseAuth.js')));
  assert.deepEqual(onlyLocalNet(o), []);
  await o.ctx.close();
});

await test('?conta=1: seção Conta aparece; abrir não faz requisição nem grava; o resto de Configurações igual', async () => {
  const o = await openAccount();
  const before = await o.page.evaluate(() => JSON.stringify(Object.fromEntries(Object.keys(localStorage).filter(k => k !== 'tf_owner').map(k => [k, localStorage.getItem(k)]))));
  await gotoConfig(o.page);
  assert.match(await o.page.textContent('#config-account'), /Você está usando o TempoFoco só neste aparelho/);
  assert.ok(await o.page.locator('#acct-email').isVisible());
  assert.ok(await o.page.locator('#path-box').isVisible());
  assert.ok(await o.page.locator('#xpmig-box').count());
  assert.equal(o.fake.calls.length, 0);
  assert.equal(await o.page.evaluate(() => JSON.stringify(Object.fromEntries(Object.keys(localStorage).filter(k => k !== 'tf_owner').map(k => [k, localStorage.getItem(k)])))), before);
  assert.equal(await scope(o.page), 'local');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('criar conta: mensagem neutra (e-mail novo ou já cadastrado), sem entrar e sem gravar sessão', async () => {
  const o = await openAccount();
  o.fake.confirmed('ja@exemplo.com', 'senhaAntiga1');
  await gotoConfig(o.page);
  for (const email of ['nova@exemplo.com', 'ja@exemplo.com']) {
    await o.page.click('#config-account .acct-link:has-text("Criar conta")');
    await o.page.fill('#acct-email', email);
    await o.page.fill('#acct-password', 'senhaForte123');
    await o.page.click('#acct-submit');
    await o.page.waitForSelector('#acct-sent');
    assert.match(await o.page.textContent('#acct-sent'), new RegExp(`Se o e-mail ${email.replace('.', '\\.')} puder receber, enviamos um link`));
    await o.page.click('#config-account .acct-link:has-text("Voltar para entrar")');
  }
  const signup = o.fake.calls.filter(c => c.path === '/auth/v1/signup');
  assert.equal(signup.length, 2);
  assert.ok(signup.every(c => c.query.redirect_to === `${o.base}?conta=1` && c.apikey === 'anon-teste'));
  assert.equal(await lsRaw(o.page, 'tf_auth_v1'), null);
  assert.equal(await scope(o.page), 'local');
  await o.ctx.close();
});

await test('criar conta com senha curta ou e-mail inválido: erro no formulário, nada vai para a rede', async () => {
  const o = await openAccount();
  await gotoConfig(o.page);
  await o.page.click('#config-account .acct-link:has-text("Criar conta")');
  await o.page.fill('#acct-email', 'ana@exemplo.com');
  await o.page.fill('#acct-password', '1234567');
  await o.page.click('#acct-submit');
  await o.page.waitForFunction(() => /pelo menos 8/.test(document.getElementById('acct-msg')?.textContent ?? ''));
  assert.equal(await o.page.inputValue('#acct-email'), 'ana@exemplo.com', 'o e-mail digitado continua');
  await o.page.fill('#acct-email', 'sem-arroba');
  await o.page.fill('#acct-password', 'senhaForte123');
  await o.page.click('#acct-submit');
  await o.page.waitForFunction(() => /e-mail válido/.test(document.getElementById('acct-msg')?.textContent ?? ''));
  assert.equal(o.fake.calls.length, 0);
  await o.ctx.close();
});

await test('entrar com senha errada ou e-mail não confirmado: mensagens neutras; continua local, nada gravado', async () => {
  const o = await openAccount();
  o.fake.confirmed('ana@exemplo.com', 'senhaCerta123');
  o.fake.users.set('pendente@exemplo.com', { id: crypto.randomUUID(), password: 'senhaCerta123', confirmed: false });
  await gotoConfig(o.page);
  for (const [email, pw, re] of [['ana@exemplo.com', 'errada', /E-mail ou senha incorretos/], ['ninguem@exemplo.com', 'qualquer1', /E-mail ou senha incorretos/], ['pendente@exemplo.com', 'senhaCerta123', /Confirme seu e-mail/]]) {
    await o.page.fill('#acct-email', email);
    await o.page.fill('#acct-password', pw);
    await o.page.click('#acct-submit');
    await o.page.waitForFunction((r) => new RegExp(r).test(document.getElementById('acct-msg')?.textContent ?? ''), re.source);
  }
  assert.equal(await lsRaw(o.page, 'tf_auth_v1'), null);
  assert.equal(await scope(o.page), 'local');
  assert.equal(await o.page.getAttribute('#acct-msg', 'role'), 'alert');
  await o.ctx.close();
});

await test('confirmar pelo link do e-mail: volta já na conta; o endereço perde o token; dados locais intactos e separados', async () => {
  const o = await openAccount();
  const localBefore = await lsRaw(o.page, 'sched_v2');
  const diaryBefore = await lsRaw(o.page, 'diary_v1');
  await gotoConfig(o.page);
  await o.page.click('#config-account .acct-link:has-text("Criar conta")');
  await o.page.fill('#acct-email', 'nova@exemplo.com');
  await o.page.fill('#acct-password', 'senhaForte123');
  await o.page.click('#acct-submit');
  await o.page.waitForSelector('#acct-sent');
  const linkUrl = o.fake.confirmLink('nova@exemplo.com');
  await o.page.goto(linkUrl);
  await waitForApp(o.page, 'ready');
  assert.equal(await scope(o.page), 'account');
  assert.equal(new URL(o.page.url()).hash, '', 'o token não fica na barra de endereço');
  assert.equal(new URL(o.page.url()).search, '?conta=1');
  const id = o.fake.users.get('nova@exemplo.com').id;
  assert.equal((await readLs(o.page, 'tf_auth_v1')).user.id, id);
  // conta nova: o app começa do zero (onboarding); os dados locais não são tocados
  await finishOnboarding(o.page, { path: 'saude', playerClass: 'guerreiro' });
  assert.equal((await readLs(o.page, `acct:${id}:sched_v2`)).player.playerClass, 'guerreiro');
  assert.equal(await lsRaw(o.page, 'sched_v2'), localBefore);
  assert.equal(await lsRaw(o.page, 'diary_v1'), diaryBefore);
  await gotoConfig(o.page);
  assert.equal(await o.page.textContent('#acct-user'), 'nova@exemplo.com');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('entrar recarrega na conta; sair volta ao modo local com tudo como estava (nada apagado)', async () => {
  const o = await openAccount();
  const id = o.fake.confirmed('ana@exemplo.com', 'senhaCerta123');
  const localBefore = await lsRaw(o.page, 'sched_v2');
  await gotoConfig(o.page);
  await o.page.fill('#acct-email', 'ana@exemplo.com');
  await o.page.fill('#acct-password', 'senhaCerta123');
  await Promise.all([o.page.waitForEvent('load'), o.page.click('#acct-submit')]);
  await waitForApp(o.page, 'ready');
  assert.equal(await scope(o.page), 'account');
  await finishOnboarding(o.page);
  const acctBefore = await lsRaw(o.page, `acct:${id}:sched_v2`);
  assert.ok(acctBefore);
  await gotoConfig(o.page);
  assert.equal(await o.page.textContent('#acct-user'), 'ana@exemplo.com');
  await Promise.all([o.page.waitForEvent('load'), o.page.click('#acct-signout')]);
  await waitForApp(o.page, 'ready');
  assert.equal(await scope(o.page), 'local');
  assert.equal(await lsRaw(o.page, 'tf_auth_v1'), null);
  assert.equal(await lsRaw(o.page, 'sched_v2'), localBefore, 'dados locais iguais');
  assert.equal(await lsRaw(o.page, `acct:${id}:sched_v2`), acctBefore, 'a cópia da conta no aparelho fica (D7)');
  assert.match(await o.page.textContent('#player-card'), /Ana/);
  assert.ok(o.fake.calls.some(c => c.path === '/auth/v1/logout'));
  await o.ctx.close();
});

await test('esqueci a senha: resposta neutra; o link abre a tela de nova senha; depois entra com a senha nova', async () => {
  const o = await openAccount();
  o.fake.confirmed('ana@exemplo.com', 'senhaVelha123');
  await gotoConfig(o.page);
  await o.page.click('#config-account .acct-link:has-text("Esqueci minha senha")');
  // PKCE: cada pedido troca o segredo — só o link do pedido mais recente vale
  for (const email of ['ninguem@exemplo.com', 'ana@exemplo.com']) {
    await o.page.fill('#acct-email', email);
    await o.page.click('#acct-submit');
    await o.page.waitForSelector('#acct-sent');
    await o.page.click('#config-account .acct-link:has-text("Voltar para entrar")');
    await o.page.click('#config-account .acct-link:has-text("Esqueci minha senha")');
  }
  assert.equal(o.fake.mail.filter(m => m.type === 'recovery').length, 1, 'só o e-mail cadastrado recebe, mas a tela é igual');
  await o.page.goto(o.fake.mail.find(m => m.type === 'recovery').url);
  await waitForApp(o.page, 'ready');
  await o.page.waitForSelector('#acct-new-password');
  assert.ok(await o.page.locator('#config-view').isVisible(), 'abre direto em Configurações');
  await o.page.fill('#acct-new-password', 'senhaVelha123');
  await o.page.click('#acct-submit');
  await o.page.waitForFunction(() => /diferente da atual/.test(document.getElementById('acct-msg')?.textContent ?? ''));
  await o.page.fill('#acct-new-password', 'senhaNova456');
  await o.page.click('#acct-submit');
  await o.page.waitForFunction(() => /Senha alterada/.test(document.getElementById('toast').textContent));
  assert.equal(o.fake.users.get('ana@exemplo.com').password, 'senhaNova456');
  // a conta ainda não tem dados neste aparelho: o onboarding obrigatório volta
  assert.ok(await o.page.locator('#onboarding-modal').isVisible(), 'onboarding reaberto depois da troca');
  await o.ctx.close();
});

await test('link inválido ou expirado: aviso em Configurações, nada gravado, continua local', async () => {
  const o = await openAccount();
  await o.page.goto(`${o.base}?conta=1#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid`);
  await waitForApp(o.page, 'ready');
  await o.page.waitForFunction(() => /inválido ou expirou/.test(document.getElementById('acct-msg')?.textContent ?? ''));
  assert.equal(await lsRaw(o.page, 'tf_auth_v1'), null);
  assert.equal(await scope(o.page), 'local');
  assert.equal(new URL(o.page.url()).hash, '');
  await o.ctx.close();
});

await test('sessão expirada (renovação recusada): continua na conta, aviso para entrar de novo; dados da conta intactos', async () => {
  const id = '11111111-2222-4333-8444-555555555555';
  const acct = JSON.stringify({ player: { ...PLAYER, name: 'Conta' } });
  const expired = JSON.stringify({ v: 1, access_token: jwt({ sub: id, email: 'ana@exemplo.com', exp: 1 }), refresh_token: 'rt-desconhecido', expires_at: 1, user: { id, email: 'ana@exemplo.com' } });
  const o = await openAccount({ storage: { ...LOCAL, tf_auth_v1: expired, [`acct:${id}:sched_v2`]: acct } });
  assert.equal(await scope(o.page), 'account');
  await o.page.waitForFunction(() => JSON.parse(localStorage.getItem('tf_auth_v1')).expired === true);
  await gotoConfig(o.page);
  assert.match(await o.page.textContent('[data-acct-state="expired"]'), /Sua sessão expirou/);
  assert.equal(await o.page.inputValue('#acct-email'), 'ana@exemplo.com');
  assert.equal(await lsRaw(o.page, `acct:${id}:sched_v2`), acct);
  assert.match(await o.page.textContent('#player-card'), /Conta/);
  await o.ctx.close();
});

await test('sem conexão: entrar mostra aviso de conexão; nada gravado', async () => {
  const o = await openAccount({ fake: fakeAuth({ offline: true }) });
  await gotoConfig(o.page);
  await o.page.fill('#acct-email', 'ana@exemplo.com');
  await o.page.fill('#acct-password', 'senhaCerta123');
  await o.page.click('#acct-submit');
  await o.page.waitForFunction(() => /Não foi possível falar com o servidor/.test(document.getElementById('acct-msg')?.textContent ?? ''));
  assert.equal(await lsRaw(o.page, 'tf_auth_v1'), null);
  assert.equal(await o.page.isDisabled('#acct-submit'), false, 'o botão volta a funcionar');
  await o.ctx.close();
});

await test('e-mail com HTML vindo da sessão aparece como texto (XSS); teclado: Enter envia o formulário', async () => {
  const id = '11111111-2222-4333-8444-555555555555';
  const evil = '<img src=x onerror="window.__xss=1">@x.com';
  const s = JSON.stringify({ v: 1, access_token: jwt({ sub: id, exp: 9999999999 }), refresh_token: 'r', expires_at: 9999999999, user: { id, email: evil } });
  const o = await openAccount({ storage: { ...LOCAL, tf_auth_v1: s, [`acct:${id}:sched_v2`]: { player: PLAYER } } });
  await gotoConfig(o.page);
  assert.equal(await o.page.textContent('#acct-user'), evil);
  assert.equal(await o.page.evaluate(() => window.__xss), undefined);
  assert.equal(await o.page.locator('#config-account img').count(), 0);
  await o.ctx.close();
  // Enter no campo de senha envia o login
  const k = await openAccount();
  k.fake.confirmed('ana@exemplo.com', 'senhaCerta123');
  await gotoConfig(k.page);
  await k.page.fill('#acct-email', 'ana@exemplo.com');
  await k.page.focus('#acct-password');
  await k.page.keyboard.type('errada');
  await k.page.keyboard.press('Enter');
  await k.page.waitForFunction(() => /incorretos/.test(document.getElementById('acct-msg')?.textContent ?? ''));
  await k.ctx.close();
});

await test('sessão gravada ilegível com ?conta=1: o app não abre a conta (bloqueado); sem ?conta=1 abre o local normal', async () => {
  const o = await openAccount({ storage: { ...LOCAL, tf_auth_v1: '{"v":1,"quebrado":' } });
  assert.equal(await o.page.evaluate(() => document.documentElement.dataset.appState), 'error');
  assert.equal(await scope(o.page), 'blocked');
  assert.equal(await lsRaw(o.page, 'tf_auth_v1'), '{"v":1,"quebrado":', 'preservada como estava');
  await o.page.goto(o.base);
  await waitForApp(o.page, 'ready');
  assert.equal(await scope(o.page), 'local');
  assert.match(await o.page.textContent('#player-card'), /Ana/);
  await o.ctx.close();
});

await test('PKCE: link de cadastro aberto em OUTRO navegador não entra na conta (contra login forjado)', async () => {
  const fake = fakeAuth();
  const a = await openAccount({ fake });
  await gotoConfig(a.page);
  await a.page.click('#config-account .acct-link:has-text("Criar conta")');
  await a.page.fill('#acct-email', 'atacante@exemplo.com');
  await a.page.fill('#acct-password', 'senhaForte123');
  await a.page.click('#acct-submit');
  await a.page.waitForSelector('#acct-sent');
  const evilLink = fake.mail.at(-1).url;
  await a.ctx.close();
  // a "vítima" abre o link num navegador que não pediu nada
  const v = await openAccount({ fake });
  const victimLocal = await lsRaw(v.page, 'sched_v2');
  assert.ok(evilLink.startsWith(v.base), 'mesmo servidor de testes nos dois navegadores');
  await v.page.goto(evilLink);
  await waitForApp(v.page, 'ready');
  await v.page.waitForFunction(() => /mesmo navegador/.test(document.getElementById('acct-msg')?.textContent ?? ''));
  assert.equal(await scope(v.page), 'local');
  assert.equal(await lsRaw(v.page, 'tf_auth_v1'), null);
  assert.equal(await lsRaw(v.page, 'sched_v2'), victimLocal);
  assert.equal(new URL(v.page.url()).search, '?conta=1', 'o código sai da barra de endereço');
  assert.ok(!fake.calls.some(c => c.query.grant_type === 'pkce'), 'sem o segredo, nem tenta a troca');
  await v.ctx.close();
});

await test('link no formato implícito (#access_token=…) é recusado: não entra em conta nenhuma', async () => {
  const o = await openAccount();
  const id = '11111111-2222-4333-8444-555555555555';
  const tok = jwt({ sub: id, email: 'x@exemplo.com', exp: 9999999999 });
  await o.page.goto(`${o.base}?conta=1#access_token=${tok}&refresh_token=r&expires_in=3600&token_type=bearer&type=signup`);
  await waitForApp(o.page, 'ready');
  await o.page.waitForFunction(() => /inválido ou expirou/.test(document.getElementById('acct-msg')?.textContent ?? ''));
  assert.equal(await scope(o.page), 'local');
  assert.equal(await lsRaw(o.page, 'tf_auth_v1'), null);
  assert.equal(new URL(o.page.url()).hash, '');
  await o.ctx.close();
});

await test('celular: a seção Conta cabe na tela, sem rolagem lateral', async () => {
  const o = await openAccount({ viewport: { width: 375, height: 800 } });
  await o.page.click('#menu-toggle');
  await o.page.click('#sidebar .nav-item[data-view="config"]');
  await o.page.waitForSelector('#config-account:not([hidden])');
  await o.page.locator('#acct-submit').scrollIntoViewIfNeeded();
  assert.ok(await o.page.locator('#acct-submit').isVisible());
  const overflow = await o.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `rolagem lateral de ${overflow}px`);
  await o.ctx.close();
});
