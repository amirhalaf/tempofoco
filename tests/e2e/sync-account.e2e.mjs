// Etapa 11c — a sincronização ligada ao app. Cada "aparelho" é um contexto
// isolado do navegador (localStorage e IndexedDB próprios), todos contra o
// MESMO Supabase falso. Tudo pela interface; nada sai para a rede.
import assert from 'node:assert/strict';
import { open, readLs, test, waitForApp, finishOnboarding } from './harness.mjs';
import { fakeAuth } from './fixtures/fakeSupabaseHttp.mjs';

const SB = 'https://tfteste.supabase.co';
const CFG = { url: SB, anonKey: 'anon-teste' };
const X = 'x@exemplo.com', Y = 'y@exemplo.com', PW = 'senhaForte123';

function cloud() {
  const fake = fakeAuth();
  return { fake, x: fake.confirmed(X, PW), y: fake.confirmed(Y, PW) };
}

/** Um aparelho. `email` null = sem login. `net.down` corta a rede dele. */
async function device(c, email = X, { storage = {}, expectState, query = '?conta=1' } = {}) {
  const net = { down: false };
  const o = await open({
    storage: { theme: 'dark', ...(email ? { tf_auth_v1: c.fake.session(email) } : {}), ...storage },
    initScript: (cfg) => { globalThis.__TEMPOFOCO_TEST_SUPABASE__ = cfg; }, initArg: CFG,
  });
  o.page.setDefaultTimeout(6000);
  await o.ctx.route(`${SB}/**`, (route) => (net.down ? route.abort('internetdisconnected') : c.fake.handler(route)));
  await o.page.goto(o.base + query);
  await waitForApp(o.page, expectState);
  const id = email ? c.fake.users.get(email).id : null;
  return { ...o, net, id, acct: (k) => readLs(o.page, `acct:${id}:${k}`) };
}
const nav = (page, v) => page.click(`#sidebar .nav-item[data-view="${v}"]`);
const chip = (page) => page.textContent('#sync-status');
const phase = (page, p) => page.waitForFunction((v) => document.documentElement.dataset.syncState === v, p);
/** "Sincronizar agora", e espera o resultado. */
async function syncNow(d, expected = 'ok') {
  await nav(d.page, 'config');
  const before = await chip(d.page);
  await d.page.waitForTimeout(1100);                       // o horário do chip tem segundos
  await d.page.click('#acct-sync-now');
  await phase(d.page, expected);
  if (expected === 'ok') await d.page.waitForFunction((b) => document.getElementById('sync-status').textContent !== b, before);
}
async function addNote(d, text) {
  await nav(d.page, 'anotacoes');
  await d.page.fill('#diary-input', text);
  await d.page.click('.diary-add-btn');
}
const notes = async (d) => { await nav(d.page, 'anotacoes'); return d.page.locator('#notes-card .diary-entry-text').allTextContents(); };
async function addBook(d, title) {
  await nav(d.page, 'biblioteca');
  await d.page.locator('[onclick="bibOpenAddForm()"]').first().click();
  await d.page.fill('#bib-form-title', title);
  await d.page.fill('#bib-form-pages', '100');
  await d.page.click('#bib-add-form .btn-primary');
}
async function rename(d, name) {
  await nav(d.page, 'dashboard');
  await d.page.locator('#player-card .player-name').click();
  await d.page.fill('#player-card .player-name-input', name);
  await d.page.press('#player-card .player-name-input', 'Enter');
}
const playerName = (d) => d.page.locator('#player-card .player-name').innerText();
/** Um aparelho já com classe, sincronizado. */
async function ready(c, email = X) {
  const d = await device(c, email);
  await finishOnboarding(d.page, { path: 'saude', playerClass: 'mago' });
  await syncNow(d);
  return d;
}
const keysOf = (page, prefix) => page.evaluate((p) => Object.keys(localStorage).filter((k) => k.startsWith(p)).sort(), prefix);

await test('conta nova: primeira sincronização antes do onboarding; perfil só sobe depois da classe', async () => {
  const c = cloud();
  const d = await device(c);
  assert.ok(await d.page.isVisible('#onboarding-modal'));
  assert.equal(c.fake.rpcs.find((r) => r.name === 'tf_pull_changes')?.sub, c.x, 'já buscou a conta');
  assert.equal(c.fake.dataOf(c.x).row('profile', 'me'), null, 'nenhum perfil padrão no servidor');
  await finishOnboarding(d.page, { path: 'saude', playerClass: 'arqueiro' });
  await phase(d.page, 'ok');
  await d.page.waitForFunction(() => /Sincronizado às/.test(document.getElementById('sync-status').textContent));
  await syncNow(d);
  const p = c.fake.dataOf(c.x).row('profile', 'me').fields;
  assert.deepEqual([p.playerClass, p.focusPath, p.hasChosenClass], ['arqueiro', 'saude', true]);
  assert.ok(!('level' in p) && !('xp' in p));
  assert.ok(c.fake.rpcs.every((r) => r.apikey === 'anon-teste' && r.sub === c.x));
  assert.deepEqual(d.errors, []);
  await d.ctx.close();
});

await test('dois aparelhos: água, XP, livro, nota e nome de um aparecem no outro, sem onboarding; e de volta', async () => {
  const c = cloud();
  const a = await ready(c);
  await rename(a, 'Ana');
  await a.page.locator('#inicio-water-card .wh-preset-btn').nth(2).click();   // +1 L
  await a.page.locator('#inicio-water-card .wh-preset-btn').nth(2).click();   // meta: 2 L
  await addBook(a, 'Duna');
  await addNote(a, 'nota de A');
  await syncNow(a);
  const xp = (await a.acct('sched_v2')).player;
  assert.ok(xp.xp > 0);

  const b = await device(c);                                // aparelho novo, mesma conta
  assert.equal(await b.page.isVisible('#onboarding-modal'), false, 'não passa pelo onboarding');
  assert.equal(await playerName(b), 'Ana');
  assert.match(await b.page.textContent('#inicio-water-card'), /2[.,]?000/);
  assert.deepEqual([(await b.acct('sched_v2')).player.level, (await b.acct('sched_v2')).player.xp], [xp.level, xp.xp]);
  assert.equal(await b.page.isVisible('#xpmig-banner'), false, 'sem pedido de revisão do XP');
  assert.deepEqual(await notes(b), ['nota de A']);
  await nav(b.page, 'biblioteca');
  assert.match(await b.page.textContent('#biblioteca-view'), /Duna/);

  await addNote(b, 'nota de B');                            // a gravação dispara a sincronização sozinha
  await b.page.waitForFunction(() => document.documentElement.dataset.syncState === 'waiting' || document.documentElement.dataset.syncState === 'syncing');
  await phase(b.page, 'ok');
  await nav(a.page, 'anotacoes');
  await a.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));   // voltou para a aba
  await a.page.waitForFunction(() => document.querySelectorAll('#notes-card .diary-entry-text').length === 2);
  assert.deepEqual((await a.page.locator('#notes-card .diary-entry-text').allTextContents()).sort(), ['nota de A', 'nota de B']);
  assert.equal(c.fake.dataOf(c.x).maxApplyCount(), 1);
  for (const d of [a, b]) { assert.deepEqual(d.errors, []); await d.ctx.close(); }
});

await test('sem internet: o app funciona, mostra "Sem conexão", nada se perde nem com a aba fechada; a rede volta e tudo sobe uma vez', async () => {
  const c = cloud();
  const a = await ready(c);
  a.net.down = true;
  await addNote(a, 'offline 1');
  await phase(a.page, 'offline');
  await addNote(a, 'offline 2');
  await syncNow(a, 'offline');
  await a.page.waitForFunction(() => /Sem conexão · \d+ alteraç/.test(document.getElementById('sync-status').textContent));
  await a.page.reload();                                    // fecha e abre sem rede
  await waitForApp(a.page, 'ready');
  assert.deepEqual((await notes(a)).sort(), ['offline 1', 'offline 2']);
  assert.ok(!c.fake.dataOf(c.x).rows().some((r) => r.table === 'notes'), 'nada chegou ao servidor');
  a.net.down = false;
  await a.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await phase(a.page, 'ok');
  assert.deepEqual(c.fake.dataOf(c.x).rows().filter((r) => r.table === 'notes').map((r) => r.fields.text).sort(), ['offline 1', 'offline 2']);
  assert.equal(c.fake.dataOf(c.x).maxApplyCount(), 1);
  assert.deepEqual(a.errors, []);
  await a.ctx.close();
});

await test('aparelho novo sem internet: avisa, não abre o onboarding, não grava nada; "Tentar de novo" funciona', async () => {
  const c = cloud();
  const a = await ready(c);
  await a.ctx.close();
  const b = await device(c, X, { query: '' });              // abre local; a conta vem com a rede já caída
  b.net.down = true;
  await b.page.goto(`${b.base}?conta=1`);
  await waitForApp(b.page, 'error');
  assert.match(await b.page.textContent('#tab-lock-text'), /Confira a internet e tente de novo/);
  assert.equal(await b.page.isVisible('#onboarding-modal'), false);
  assert.equal(await b.acct('sched_v2'), null);
  b.net.down = false;
  await b.page.click('#tab-lock-btn:has-text("Tentar de novo")');
  await b.page.waitForFunction(() => document.documentElement.dataset.appState === 'ready');
  assert.equal(await b.page.isVisible('#onboarding-modal'), false);
  assert.equal((await b.acct('sched_v2')).player.hasChosenClass, true);
  assert.deepEqual(b.errors, []);
  await b.ctx.close();
});

await test('troca de conta no mesmo navegador: Y não vê nem recebe nada de X, nem o que X deixou pendente; X volta intacto', async () => {
  const c = cloud();
  const d = await ready(c);
  await addNote(d, 'segredo de X');
  await syncNow(d);
  d.net.down = true;
  await addNote(d, 'pendente de X');
  await phase(d.page, 'offline');
  d.net.down = false;
  // sai e entra com Y, pela interface
  await nav(d.page, 'config');
  const xKeys = await keysOf(d.page, `acct:${c.x}:`);
  const from = c.fake.rpcs.length;
  d.net.down = true;                                        // garante que o pendente não sobe antes de sair
  await d.page.click('#acct-signout');
  await d.page.waitForFunction(() => document.documentElement.dataset.storageScope === 'local' && document.documentElement.dataset.appState === 'ready');
  d.net.down = false;
  if (await d.page.isVisible('#onboarding-modal')) await finishOnboarding(d.page);
  await nav(d.page, 'config');
  await d.page.fill('#acct-email', Y);
  await d.page.fill('#acct-password', PW);
  await d.page.click('#acct-submit');
  await d.page.waitForFunction(() => document.documentElement.dataset.storageScope === 'account' && document.documentElement.dataset.appState === 'ready');
  assert.ok(await d.page.isVisible('#onboarding-modal'), 'Y começa do zero');
  await finishOnboarding(d.page, { playerClass: 'guerreiro' });
  assert.deepEqual(await notes(d), []);
  await addNote(d, 'de Y');
  await syncNow(d);
  assert.ok(c.fake.rpcs.slice(from).every((r) => r.sub === c.y), 'depois de sair, só o token de Y');
  assert.ok(!JSON.stringify(c.fake.dataOf(c.y).rows()).includes('de X'));
  assert.ok(!JSON.stringify(c.fake.dataOf(c.x).rows()).match(/de Y|pendente/));
  assert.deepEqual(await keysOf(d.page, `acct:${c.x}:`), xKeys, 'a cópia de X continua no aparelho');
  const dbs = await d.page.evaluate(async () => (await indexedDB.databases()).map((x) => x.name).sort());
  assert.deepEqual(dbs.filter((n) => n.startsWith('tempofoco-sync:')), [c.x, c.y].sort().map((i) => `tempofoco-sync:${i}`));
  // X entra de novo: o pendente dele sobe com o token dele
  await d.page.click('#acct-signout');
  await d.page.waitForFunction(() => document.documentElement.dataset.storageScope === 'local' && document.documentElement.dataset.appState === 'ready');
  await nav(d.page, 'config');
  await d.page.fill('#acct-email', X);
  await d.page.fill('#acct-password', PW);
  await d.page.click('#acct-submit');
  await d.page.waitForFunction(() => document.documentElement.dataset.storageScope === 'account' && document.documentElement.dataset.appState === 'ready');
  await phase(d.page, 'ok');
  assert.deepEqual((await notes(d)).sort(), ['pendente de X', 'segredo de X']);
  assert.ok(JSON.stringify(c.fake.dataOf(c.x).rows()).includes('pendente de X'));
  assert.deepEqual(d.errors, []);
  await d.ctx.close();
});

await test('digitando: o que chega de outro aparelho não apaga o texto; aparece quando a pessoa termina', async () => {
  const c = cloud();
  const a = await ready(c);
  const b = await device(c);
  await nav(b.page, 'anotacoes');
  await b.page.fill('#diary-input', 'texto pela metade');
  await b.page.locator('#sidebar .sidebar-logo').click();   // tira o foco: continua sem salvar
  await addNote(a, 'nota de A');
  await syncNow(a);
  await b.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await b.page.waitForFunction((k) => (localStorage.getItem(k) ?? '').includes('nota de A'), `acct:${b.id}:diary_v1`);
  await b.page.waitForTimeout(1500);
  assert.equal(await b.page.inputValue('#diary-input'), 'texto pela metade');
  await b.page.click('.diary-add-btn');
  assert.deepEqual((await b.acct('diary_v1')).map((n) => n.text).sort(), ['nota de A', 'texto pela metade'], 'salvar não apaga a que chegou');
  for (const d of [a, b]) { assert.deepEqual(d.errors, []); await d.ctx.close(); }
});

await test('jogador em memória: nome que chegou de outro aparelho não é desfeito pela próxima ação', async () => {
  const c = cloud();
  const a = await ready(c);
  const b = await device(c);
  await rename(a, 'Nome novo');
  await syncNow(a);
  await nav(b.page, 'dashboard');
  await b.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await b.page.waitForFunction(() => document.querySelector('#player-card .player-name')?.textContent.includes('Nome novo'));
  await b.page.locator('#inicio-water-card .wh-preset-btn').nth(2).click();   // ganha XP: regrava o jogador
  await syncNow(b);
  assert.equal((await b.acct('sched_v2')).player.name, 'Nome novo');
  assert.equal(c.fake.dataOf(c.x).row('profile', 'me').fields.name, 'Nome novo');
  for (const d of [a, b]) { assert.deepEqual(d.errors, []); await d.ctx.close(); }
});

await test('XP: a mesma missão concluída nos dois aparelhos sem internet paga uma vez só', async () => {
  const c = cloud();
  const a = await ready(c);
  const b = await device(c);
  for (const d of [a, b]) {
    d.net.down = true;
    await nav(d.page, 'dashboard');
    for (let i = 0; i < 2; i++) await d.page.locator('#inicio-water-card .wh-preset-btn').nth(2).click();
    await nav(d.page, 'missoes');
    await d.page.locator('#missions-content .msn-card[data-habit="water"] button').first().click();
  }
  for (const d of [a, b]) d.net.down = false;
  await syncNow(a); await syncNow(b); await syncNow(a);
  const L = (d) => d.acct('xp_ledger_v1').then((l) => l.events.map((e) => `${e.key}=${e.amount}`).sort());
  const la = await L(a), lb = await L(b);
  assert.deepEqual(la, lb, 'o mesmo livro-razão nos dois');
  assert.equal(new Set(la.map((e) => e.split('=')[0])).size, la.length, 'nenhuma chave repetida');
  const pa = (await a.acct('sched_v2')).player, pb = (await b.acct('sched_v2')).player;
  assert.deepEqual([pa.level, pa.xp], [pb.level, pb.xp]);
  for (const d of [a, b]) { await d.page.reload(); await waitForApp(d.page, 'ready'); assert.equal(await d.page.isVisible('#xpmig-banner'), false); assert.deepEqual(d.errors, []); await d.ctx.close(); }
});

await test('sem login ou sem ?conta=1: nenhuma requisição de sincronização, nenhum banco, sem o estado na tela', async () => {
  const c = cloud();
  for (const [email, query] of [[null, '?conta=1'], [X, '']]) {
    const d = await device(c, email, { query });
    if (await d.page.isVisible('#onboarding-modal')) await finishOnboarding(d.page);
    await addNote(d, 'local');
    await d.page.waitForTimeout(2500);
    assert.equal(await d.page.evaluate(() => document.documentElement.dataset.storageScope), 'local');
    assert.equal(await d.page.isVisible('#sync-status'), false);
    assert.deepEqual(await d.page.evaluate(async () => (await indexedDB.databases()).map((x) => x.name)), []);
    await d.ctx.close();
  }
  assert.equal(c.fake.rpcs.length, 0);
});

await test('dados da conta ilegíveis neste aparelho: não abre, não sincroniza e não grava por cima', async () => {
  const c = cloud();
  const key = `acct:${c.x}:sched_v2`;
  const d = await device(c, X, { storage: { [key]: '{"player": ' }, expectState: 'error' });
  assert.match(await d.page.textContent('#tab-lock-text'), /Para não apagar nada/);
  assert.equal(await d.page.evaluate((k) => localStorage.getItem(k), key), '{"player": ');
  assert.equal(c.fake.rpcs.length, 0);
  await d.ctx.close();
});

await test('erro do servidor nunca aparece como sincronizado; sessão recusada pede para entrar; depois volta ao normal', async () => {
  const c = cloud();
  const a = await ready(c);
  for (const [status, ph, text] of [[500, 'error', /Não sincronizado/], [401, 'expired', /entre de novo/]]) {
    c.fake.rpcStatus.value = status;
    await addNote(a, `com ${status}`);
    await phase(a.page, ph);
    assert.match(await chip(a.page), text);
  }
  assert.ok(!c.fake.dataOf(c.x).rows().some((r) => r.table === 'notes'));
  c.fake.rpcStatus.value = 0;
  await syncNow(a);
  assert.equal(c.fake.dataOf(c.x).rows().filter((r) => r.table === 'notes').length, 2);
  assert.deepEqual(a.errors, []);
  await a.ctx.close();
});

await test('segunda aba assume: a primeira pausa e para de sincronizar', async () => {
  const c = cloud();
  const a = await ready(c);
  const p2 = await a.ctx.newPage();
  await p2.goto(`${a.base}?conta=1`);
  await waitForApp(p2, 'locked');
  await p2.click('#tab-lock-btn');
  await waitForApp(a.page, 'paused');
  await p2.waitForFunction(() => document.documentElement.dataset.appState === 'ready');
  await p2.waitForFunction(() => document.documentElement.dataset.syncState === 'ok');
  const n = c.fake.rpcs.length;
  await a.page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('online')); });
  await a.page.waitForTimeout(2500);
  assert.equal(c.fake.rpcs.length, n, 'a aba pausada não fez requisição');
  await a.ctx.close();
});

await test('texto malicioso vindo do servidor aparece como texto (XSS)', async () => {
  const c = cloud();
  const a = await ready(c);
  const evil = '<img src=x onerror="window.__xss=1">';
  c.fake.dataOf(c.x).serverWrite('notes', 'n-mal', false, { text: evil, createdAt: '2026-12-10T10:00:00.000Z' });
  c.fake.dataOf(c.x).serverWrite('books', "b');window.__xss=1;//", false, { title: evil, author: evil, totalPages: 10, pagesRead: 0, status: 'reading' });
  await syncNow(a);
  assert.deepEqual(await notes(a), [evil]);
  await nav(a.page, 'biblioteca');
  await nav(a.page, 'dashboard');
  await a.page.waitForTimeout(300);
  assert.equal(await a.page.evaluate(() => window.__xss), undefined);
  assert.deepEqual(a.errors, []);
  await a.ctx.close();
});
