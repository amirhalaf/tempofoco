// Etapa 11d — testes contra um Supabase DE VERDADE (só o projeto de testes).
// Nunca roda no `npm test` nem no `npm run test:e2e`. Uso:
//
//   SUPABASE_TEST_URL=https://<ref>.supabase.co SUPABASE_TEST_KEY=sb_publishable_… \
//     node tests/supabase/real.mjs
//
// Exige autoconfirmação de e-mail ligada (nenhum e-mail é enviado). Cria dois
// usuários novos por execução; eles ficam no projeto de testes, porque apagar
// exigiria a chave de serviço, que nunca é usada aqui.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { SUPABASE_URL } from '../../shared/supabaseConfig.js';
import { createSupabaseAuth } from '../../adapters/driven/supabaseAuth.js';
import { createSupabaseSync } from '../../adapters/driven/supabaseSync.js';
import { open, openMusculacao, test, waitForApp, finishOnboarding, readLs, results, shutdown } from '../e2e/harness.mjs';

const url = (process.env.SUPABASE_TEST_URL ?? '').replace(/\/+$/, '');
const anonKey = process.env.SUPABASE_TEST_KEY ?? '';
const stop = (why) => { console.error(`Parado: ${why}`); process.exit(2); };
if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)) stop('SUPABASE_TEST_URL ausente ou inválida');
if (url === SUPABASE_URL.replace(/\/+$/, '')) stop('esta é a URL do projeto PRINCIPAL — só o de testes');
if (!anonKey.startsWith('sb_publishable_')) stop('SUPABASE_TEST_KEY tem de ser a chave publicável');
const settings = await (await fetch(`${url}/auth/v1/settings`, { headers: { apikey: anonKey } })).json();
if (settings.mailer_autoconfirm !== true) stop('a autoconfirmação de e-mail está desligada neste projeto (enviaria e-mails)');

const run = Date.now().toString(36);
const PW = `Teste-${randomUUID()}`;
const mail = (who) => `tf-${who}-${run}@example.com`;

/** Um usuário, pelo adaptador de login do próprio app. */
async function user(who) {
  const map = new Map();
  const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
  const auth = createSupabaseAuth({ url, anonKey, storage, location: { origin: 'http://127.0.0.1', pathname: '/' }, history: {}, events: {} });
  const r = await auth.signUp(mail(who), PW);
  assert.ok(r.ok && r.signedIn, `cadastro de ${who}: ${r.message ?? 'sem sessão'}`);
  const s = JSON.parse(map.get('tf_auth_v1'));
  return { who, email: mail(who), id: s.user.id, token: s.access_token, storage, auth, map, server: createSupabaseSync({ url, anonKey, accountId: s.user.id, auth, storage }) };
}
const rest = (path, { token, method = 'GET', body } = {}) => fetch(`${url}/rest/v1/${path}`, {
  method, headers: { apikey: anonKey, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: body === undefined ? undefined : JSON.stringify(body),
});
const op = (table, row_id, fields, base_version = null, extra = {}) => ({ op_id: randomUUID(), table, row_id, base_version, deleted: false, fields, ...extra });

console.log(`\n[Supabase real: ${new URL(url).hostname}]`);
let A, B;
await test('cadastro e login reais; senha errada é recusada', async () => {
  A = await user('a');
  B = await user('b');
  assert.notEqual(A.id, B.id);
  assert.equal((await A.auth.signIn(A.email, 'senha-errada-123')).ok, false);
  assert.equal((await A.auth.signIn(A.email, PW)).ok, true);
});
if (!A || !B) { await shutdown(); console.error('sem usuários, os demais testes não rodam'); process.exit(1); }

await test('gravação e leitura reais: versão do servidor, reenvio idempotente, conflito por versão', async () => {
  const id = randomUUID();
  const first = op('books', id, { title: 'Duna', totalPages: 600 });
  const [r1] = await A.server.apply([first]);
  assert.equal(r1.status, 'applied');
  assert.equal(r1.row.version, 1);
  assert.equal((await A.server.apply([first]))[0].status, 'duplicate', 'o mesmo op_id não aplica de novo');
  assert.equal((await A.server.apply([op('books', id, { title: 'Duna 2' }, 1)]))[0].row.version, 2);
  const [velho] = await A.server.apply([op('books', id, { title: 'velho' }, 1)]);
  assert.equal(velho.status, 'conflict');
  assert.equal(velho.row.fields.title, 'Duna 2');
  const page = await A.server.pull(0, 500);
  assert.equal(page.rows.find((r) => r.id === id).fields.title, 'Duna 2');
});

await test('isolamento: B não lê, não recebe e não altera nada de A; nem trocando o id do usuário', async () => {
  const id = randomUUID();
  await A.server.apply([op('notes', id, { text: 'segredo de A' })]);
  assert.ok(!JSON.stringify(await B.server.pull(0, 500)).includes('segredo de A'));
  const seen = await (await rest(`sync_rows?user_id=eq.${A.id}&select=*`, { token: B.token })).json();
  assert.deepEqual(seen, []);
  const all = await (await rest('sync_rows?select=user_id', { token: B.token })).json();
  assert.ok(all.every((r) => r.user_id === B.id));
  // mesmo id de linha: vira uma linha de B, e a de A fica como estava
  assert.equal((await B.server.apply([op('notes', id, { text: 'de B' })]))[0].status, 'applied');
  assert.equal((await A.server.pull(0, 500)).rows.find((r) => r.id === id).fields.text, 'segredo de A');
});

await test('segurança: gravação direta, função interna, visitante e token adulterado são recusados', async () => {
  const body = { user_id: A.id, tbl: 'notes', row_id: 'x', fields: {} };
  for (const token of [A.token, B.token, undefined]) {
    assert.ok([401, 403].includes((await rest('sync_rows', { token, method: 'POST', body })).status), 'INSERT direto');
    assert.ok([401, 403].includes((await rest(`sync_rows?user_id=eq.${A.id}`, { token, method: 'PATCH', body: { fields: {} } })).status), 'UPDATE direto');
    assert.ok([401, 403].includes((await rest(`sync_rows?user_id=eq.${A.id}`, { token, method: 'DELETE' })).status), 'DELETE direto');
    assert.ok([401, 403].includes((await rest('rpc/tf_apply_one', { token, method: 'POST', body: { op: {}, uid: A.id } })).status), 'tf_apply_one');
  }
  assert.ok([401, 403].includes((await rest('sync_rows?select=*')).status), 'visitante lendo');
  const [h, , s] = A.token.split('.');
  const p = JSON.parse(Buffer.from(A.token.split('.')[1], 'base64url').toString());
  const forged = `${h}.${Buffer.from(JSON.stringify({ ...p, sub: B.id })).toString('base64url')}.${s}`;
  assert.equal((await rest('rpc/tf_pull_changes', { token: forged, method: 'POST', body: { since: 0, lim: 1 } })).status, 401, 'token adulterado');
  // o próprio app: sessão de B com a conta de A aberta → nenhuma requisição
  const wrong = createSupabaseSync({ url, anonKey, accountId: A.id, auth: B.auth, storage: B.storage });
  await assert.rejects(() => wrong.pull(0, 1), (e) => e.reason === 'mismatch');
});

await test('regras do banco: ofensiva nunca cai, dia concluído não muda, id inválido e tabela acadêmica recusados', async () => {
  const day = 'water:2026-12-09';
  assert.equal((await A.server.apply([op('habit_settings', 'water', { streak: 5, bestStreak: 9, lastCompletedDate: '2026-12-09' })]))[0].status, 'applied');
  const [r] = await A.server.apply([op('habit_settings', 'water', { streak: 1, bestStreak: 2, lastCompletedDate: '2026-12-09' }, 1)]);
  assert.deepEqual([r.row.fields.streak, r.row.fields.bestStreak], [5, 9]);
  await A.server.apply([op('habit_days', day, {})]);
  await A.server.apply([op('habit_days', day, { x: 1 }, 1, { deleted: true })]);
  const d = (await A.server.pull(0, 500)).rows.find((x) => x.id === day);
  assert.deepEqual([d.deleted, d.fields], [false, {}]);
  assert.equal((await A.server.apply([op('profile', 'outro', {})]))[0].status, 'error');
  assert.equal((await A.server.apply([op('sched_v2', 'x', { tasks: [] })]))[0].status, 'error');
});

await test('concorrência real: gravações simultâneas na mesma linha → uma vence, as outras viram conflito; XP paga uma vez', async () => {
  const id = randomUUID();
  await A.server.apply([op('books', id, { title: 'v1' })]);
  const rs = (await Promise.all(Array.from({ length: 8 }, (_, i) => A.server.apply([op('books', id, { title: `sim ${i}` }, 1)])))).map((r) => r[0].status);
  assert.deepEqual([rs.filter((s) => s === 'applied').length, rs.filter((s) => s === 'conflict').length], [1, 7]);
  const key = `habit:water:claim:${run}`;
  const xp = (await Promise.all(Array.from({ length: 8 }, () => A.server.apply([op('xp_events', randomUUID(), { key, amount: 15, source: 'habit_claim', createdAt: new Date().toISOString() })])))).map((r) => r[0].status);
  assert.deepEqual([xp.filter((s) => s === 'applied').length, xp.filter((s) => s === 'rejected').length], [1, 7]);
  const same = op('notes', randomUUID(), { text: 'mesmo op' });
  const dup = (await Promise.all(Array.from({ length: 8 }, () => A.server.apply([same])))).map((r) => r[0].status);
  assert.deepEqual([dup.filter((s) => s === 'applied').length, dup.filter((s) => s === 'duplicate').length], [1, 7]);
  // ofensiva: oito envios ao mesmo tempo nunca derrubam o recorde
  const v = (await A.server.pull(0, 500)).rows.find((r) => r.table === 'habit_settings').version;
  await Promise.all(Array.from({ length: 8 }, (_, i) => A.server.apply([op('habit_settings', 'water', { streak: i, bestStreak: i, lastCompletedDate: '2026-12-09' }, v)])));
  assert.equal((await A.server.pull(0, 500)).rows.find((r) => r.table === 'habit_settings').fields.bestStreak, 9);
});

// ── O site de verdade, no navegador, com o Supabase de verdade ───────────────
const phase = (page, p) => page.waitForFunction((v) => document.documentElement.dataset.syncState === v, p, { timeout: 30000 });
const nav = (page, v) => page.click(`#sidebar .nav-item[data-view="${v}"]`);
async function site(query = '?conta=1') {
  const o = await open({ storage: { theme: 'dark' }, initScript: (cfg) => { globalThis.__TEMPOFOCO_TEST_SUPABASE__ = cfg; }, initArg: { url, anonKey } });
  const warnings = [];
  o.page.on('console', (m) => { if (m.type() === 'error') warnings.push(m.text()); });
  await o.page.goto(o.base + query);
  await waitForApp(o.page, 'ready');
  return { ...o, warnings };
}
async function login(d, email, { signup = false } = {}) {
  if (await d.page.isVisible('#onboarding-modal')) await finishOnboarding(d.page);   // perfil local deste aparelho
  await nav(d.page, 'config');
  if (signup) await d.page.click('#config-account .acct-link:has-text("Criar conta")');
  await d.page.fill('#acct-email', email);
  await d.page.fill('#acct-password', PW);
  await d.page.click('#acct-submit');
  await d.page.waitForFunction(() => document.documentElement.dataset.storageScope === 'account' && document.documentElement.dataset.appState === 'ready', null, { timeout: 30000 });
}
const cloudRows = async (d) => d.page.evaluate(async ({ u, k }) => {
  const s = JSON.parse(localStorage.getItem('tf_auth_v1'));
  const r = await fetch(`${u}/rest/v1/sync_rows?select=tbl,row_id,fields,deleted`, { headers: { apikey: k, Authorization: `Bearer ${s.access_token}` } });
  return r.json();
}, { u: url, k: anonKey });
async function addNote(d, text) { await nav(d.page, 'anotacoes'); await d.page.fill('#diary-input', text); await d.page.click('.diary-add-btn'); }
const noteTexts = async (d) => { await nav(d.page, 'anotacoes'); return d.page.locator('#notes-card .diary-entry-text').allTextContents(); };

await test('SITE + SUPABASE: cria a conta pela tela, usa o app, e o segundo navegador recebe tudo', async () => {
  const email = mail('site');
  const a = await site();
  await login(a, email, { signup: true });
  await finishOnboarding(a.page, { path: 'saude', playerClass: 'arqueiro' });
  await nav(a.page, 'dashboard');
  await a.page.locator('#inicio-water-card .wh-preset-btn').nth(2).click();
  await a.page.locator('#inicio-water-card .wh-preset-btn').nth(2).click();
  await addNote(a, 'gravada no navegador A');
  await a.page.waitForTimeout(2500);
  await phase(a.page, 'ok');
  // a prova está no BANCO, lida fora do motor
  const rows = await cloudRows(a);
  assert.ok(rows.some((r) => r.tbl === 'notes' && r.fields.text === 'gravada no navegador A'), 'a nota está no Supabase');
  assert.equal(rows.find((r) => r.tbl === 'profile').fields.playerClass, 'arqueiro');
  assert.ok(rows.some((r) => r.tbl === 'habit_logs' && r.fields.habit === 'water'));
  assert.ok(rows.some((r) => r.tbl === 'xp_events' && r.fields.amount > 0));

  const b = await site();
  await login(b, email);
  assert.equal(await b.page.isVisible('#onboarding-modal'), false, 'sem onboarding: o perfil veio do Supabase');
  assert.deepEqual(await noteTexts(b), ['gravada no navegador A']);
  await nav(b.page, 'dashboard');
  assert.match(await b.page.textContent('#inicio-water-card'), /2[.,]?000/);
  const id = await a.page.evaluate(() => JSON.parse(localStorage.getItem('tf_auth_v1')).user.id);
  const [pa, pb] = [(await readLs(a.page, `acct:${id}:sched_v2`)).player, (await readLs(b.page, `acct:${id}:sched_v2`)).player];
  assert.deepEqual([pb.level, pb.xp, pb.playerClass], [pa.level, pa.xp, 'arqueiro']);

  // volta: B grava, A recebe
  await addNote(b, 'gravada no navegador B');
  await b.page.waitForTimeout(2500);
  await phase(b.page, 'ok');
  await nav(a.page, 'config');
  await a.page.click('#acct-sync-now');
  await a.page.waitForFunction((k) => (localStorage.getItem(k) ?? '').includes('navegador B'), `acct:${id}:diary_v1`, { timeout: 30000 });
  assert.deepEqual((await noteTexts(a)).sort(), ['gravada no navegador A', 'gravada no navegador B']);

  // sem internet → volta
  await a.ctx.setOffline(true);
  await addNote(a, 'gravada sem internet');
  await phase(a.page, 'offline');
  await a.ctx.setOffline(false);
  await phase(a.page, 'ok');
  assert.ok((await cloudRows(a)).some((r) => r.fields.text === 'gravada sem internet'));

  for (const d of [a, b]) {
    assert.deepEqual(d.errors, [], 'erro de JavaScript');
    assert.deepEqual(d.warnings.filter((w) => !/ERR_INTERNET_DISCONNECTED/.test(w)), [], 'erro no console');
    await d.ctx.close();
  }
});

await test('SITE + SUPABASE: outra conta no mesmo navegador começa vazia; a primeira volta com os dados dela', async () => {
  const e1 = mail('troca1'), e2 = mail('troca2');
  const d = await site();
  await login(d, e1, { signup: true });
  await finishOnboarding(d.page);
  await addNote(d, 'da conta 1');
  await d.page.waitForTimeout(2500);
  await phase(d.page, 'ok');
  const out = async () => {
    await nav(d.page, 'config');
    await d.page.click('#acct-signout');
    await d.page.waitForFunction(() => document.documentElement.dataset.storageScope === 'local' && document.documentElement.dataset.appState === 'ready');
  };
  await out();
  await login(d, e2, { signup: true });
  await finishOnboarding(d.page);
  assert.deepEqual(await noteTexts(d), []);
  await addNote(d, 'da conta 2');
  await d.page.waitForTimeout(2500);
  await phase(d.page, 'ok');
  const rows = await cloudRows(d);
  assert.deepEqual(rows.filter((r) => r.tbl === 'notes').map((r) => r.fields.text), ['da conta 2'], 'o banco só mostra o da conta 2');
  await out();
  await login(d, e1);
  assert.deepEqual(await noteTexts(d), ['da conta 1']);
  assert.deepEqual(d.errors, []);
  await d.ctx.close();
});

// ── Metas personalizadas ─────────────────────────────────────────────────────
await test('METAS: água e livros mudam num navegador, chegam ao Supabase, aparecem no outro, voltam e não vazam para outra conta', async () => {
  const email = mail('metas');
  const a = await site();
  await login(a, email, { signup: true });
  await finishOnboarding(a.page);
  const id = await a.page.evaluate(() => JSON.parse(localStorage.getItem('tf_auth_v1')).user.id);
  const year = String(new Date().getFullYear());
  const setGoals = async (d, water, books) => {
    await nav(d.page, 'saude');
    await d.page.click('#saude-water-card .wh-goal-edit');
    await d.page.fill('#saude-water-card-goal', String(water));
    await d.page.click('#saude-water-card [onclick="waterSaveSettings()"]');
    await nav(d.page, 'biblioteca');
    await d.page.click('[onclick="bibOpenAnnualEdit()"]');
    await d.page.fill('#bib-annual-goal', String(books));
    await d.page.click('[onclick="bibSaveAnnualGoal()"]');
    await d.page.waitForTimeout(2500);
    await phase(d.page, 'ok');
  };
  const inCloud = async (d, water, books) => {
    const rows = await cloudRows(d);
    assert.equal(rows.find((r) => r.tbl === 'habit_settings' && r.row_id === 'water').fields.settings.goalAmount, water, 'água no banco');
    assert.equal(rows.find((r) => r.tbl === 'reading_goals' && r.row_id === year).fields.goal, books, 'livros no banco');
  };
  const onScreen = async (d, water, books) => {
    const w = water.toLocaleString('pt-BR');
    await nav(d.page, 'dashboard');
    assert.ok((await d.page.textContent('#inicio-water-card')).includes(`/ ${w} ml`), 'Início');
    await nav(d.page, 'saude');
    assert.ok((await d.page.textContent('#saude-water-card')).includes(`/ ${w} ml`), 'Saúde');
    await nav(d.page, 'missoes');
    const m = await d.page.textContent('#missions-content');
    assert.ok(m.includes(`/ ${w} ml`) && m.includes(`Ler ${books} livros em ${year}`), 'Missões');
    await nav(d.page, 'biblioteca');
    assert.ok((await d.page.textContent('#biblioteca-content')).includes(`${books} livros em ${year}`), 'Biblioteca');
    await nav(d.page, 'perfil');
    assert.ok((await d.page.textContent('#perfil-content')).includes(`/ ${books} livros`), 'Perfil');
  };
  const receive = async (d, water, books) => {
    await nav(d.page, 'config');
    await d.page.click('#acct-sync-now');
    await d.page.waitForFunction(({ id, water, books }) => {
      const g = (k) => JSON.parse(localStorage.getItem(`acct:${id}:${k}`) ?? '{}');
      return g('habit_water_v1').settings?.goalAmount === water && g('biblioteca_v1').annualGoal === books;
    }, { id, water, books }, { timeout: 30000 });
  };

  await setGoals(a, 2500, 24);
  await inCloud(a, 2500, 24);
  const b = await site();
  await login(b, email);
  await onScreen(b, 2500, 24);

  // volta, com valores livres: B muda, A (já aberto) recebe
  await setGoals(b, 1750, 17);
  await inCloud(b, 1750, 17);
  await receive(a, 1750, 17);
  await onScreen(a, 1750, 17);

  // sem internet: a meta fica pendente e sobe ao voltar
  await a.ctx.setOffline(true);
  await nav(a.page, 'saude');
  await a.page.click('#saude-water-card .wh-goal-edit');
  await a.page.click('#saude-water-card .goal-preset[data-goal="3000"]');
  await a.page.click('#saude-water-card [onclick="waterSaveSettings()"]');
  await phase(a.page, 'offline');
  await a.ctx.setOffline(false);
  await phase(a.page, 'ok');
  await inCloud(a, 3000, 17);
  await receive(b, 3000, 17);

  // recarregar mantém; outra conta no mesmo navegador começa com o padrão
  await b.page.reload();
  await waitForApp(b.page, 'ready');
  await onScreen(b, 3000, 17);
  await nav(b.page, 'config');
  await b.page.click('#acct-signout');
  await b.page.waitForFunction(() => document.documentElement.dataset.storageScope === 'local' && document.documentElement.dataset.appState === 'ready');
  await login(b, mail('metas2'), { signup: true });
  await finishOnboarding(b.page);
  await onScreen(b, 2000, 12);

  for (const d of [a, b]) {
    assert.deepEqual(d.errors, [], 'erro de JavaScript');
    assert.deepEqual(d.warnings.filter((w) => !/ERR_INTERNET_DISCONNECTED/.test(w)), [], 'erro no console');
    await d.ctx.close();
  }
});

// ── Auditoria: cada módulo do site com a sincronização ligada ────────────────
await test('AUDITORIA: todos os módulos funcionam com o Supabase ligado e chegam iguais ao segundo navegador; console limpo', async () => {
  const email = mail('auditoria');
  const a = await site();
  const { page } = a;
  page.setDefaultTimeout(10000);
  await login(a, email, { signup: true });
  await finishOnboarding(page, { path: 'inteligencia', playerClass: 'mago' });
  const id = await page.evaluate(() => JSON.parse(localStorage.getItem('tf_auth_v1')).user.id);
  const doc = (d, k) => readLs(d.page, `acct:${id}:${k}`);
  // Início: nome, água manual, classe
  await nav(page, 'dashboard');
  await page.click('#player-card .player-name');
  await page.fill('#player-card .player-name-input', 'Ana Souza');
  await page.press('#player-card .player-name-input', 'Enter');
  await page.fill('#inicio-water-card-custom-amt', '2000');
  await page.click('#inicio-water-card .wh-custom-btn');
  await page.getByRole('button', { name: /Trocar classe/ }).first().click();
  await page.click('#class-picker-modal .class-option:has-text("Guerreiro")');
  // Missões: resgate
  await nav(page, 'missoes');
  await page.click(`[onclick="missionClaim('water')"]`);
  // Saúde: creatina e cardio
  await nav(page, 'saude');
  await page.click('#saude-creatina-card .wh-claim-btn');
  // Treino: cardio e Academia
  await nav(page, 'treino');
  await page.click('#treino-academia-card .wh-claim-btn');
  await page.fill('#cardio-distance', '5,25');
  await page.fill('#cardio-minutes', '27');
  await page.click('#cardio-submit');
  await page.waitForSelector('#cardio-history .cardio-item');
  // Biblioteca: livro, conclusão (+100 XP), meta anual
  await nav(page, 'biblioteca');
  await page.getByRole('button', { name: '+ Adicionar Livro' }).click();
  await page.fill('#bib-form-title', 'O Pequeno Príncipe');
  await page.fill('#bib-form-author', 'Saint-Exupéry');
  await page.fill('#bib-form-pages', '96');
  await page.locator('#bib-add-form button', { hasText: 'Salvar' }).click();
  await page.click('.bib-shelf-card:has-text("O Pequeno Príncipe")');
  const bookId = (await doc(a, 'biblioteca_v1')).books[0].id;
  await page.fill(`#bib-pages-${bookId}`, '96');
  await page.click(`#bib-pages-${bookId} ~ button:has-text("Adicionar")`);
  await page.getByRole('button', { name: /Voltar à estante/ }).click();
  await page.click(`[onclick="bibSetTab('meta')"]`);
  await page.getByRole('button', { name: '+ Adicionar livro à meta' }).click();
  await page.click('.bib-goal-picker-item:has-text("O Pequeno Príncipe")');
  // Musculação (fora do menu, dados preservados): ficha, treino com séries, finalizar (marca a Academia)
  await openMusculacao(page);
  await page.getByRole('button', { name: '+ Nova ficha' }).click();
  await page.fill('#msc-plan-name', 'Treino A');
  await page.locator('#msc-plan-editor button', { hasText: /Adicionar exerc/ }).click();
  await page.locator('#msc-exercise-picker .msc-picker-item', { hasText: 'Supino reto' }).getByRole('button', { name: 'Selecionar' }).click();
  await page.locator('#msc-plan-editor button', { hasText: 'Salvar ficha' }).click();
  const planId = (await doc(a, 'musculacao_fichas_v1')).plans[0].id;
  await page.locator('#musculacao-content').getByRole('button', { name: /Treino$/ }).click();
  await page.click(`[onclick="mscStartSessionFromPlan('${planId}')"]`);
  await page.fill('#msc-set-new-load-0', '40');
  await page.fill('#msc-set-new-reps-0', '10');
  await page.getByRole('button', { name: '+ Série' }).click();
  await page.getByRole('button', { name: /Finalizar treino/ }).click();
  // Calendário
  await nav(page, 'calendario');
  await page.click('.calv-cell--today');
  await page.click('[onclick^="calVOpenAdd"]');
  await page.fill('#calv-f-title', 'Apresentação do PDS');
  await page.click('[onclick^="calVSaveForm"]');
  // Anotações e Configurações
  await addNote(a, 'nota da auditoria');
  await nav(page, 'config');
  await page.click('#path-box .path-opt[data-path="saude"]');
  await nav(page, 'perfil');
  await page.waitForTimeout(3000);
  await phase(page, 'ok');

  // Segundo navegador: só login, e tudo tem de estar lá
  const b = await site();
  b.page.setDefaultTimeout(10000);
  await login(b, email);
  assert.equal(await b.page.isVisible('#onboarding-modal'), false);
  const see = async (view, sel, re) => { await nav(b.page, view); assert.match(await b.page.textContent(sel), re, view); };
  await see('dashboard', '#inicio-view', /Ana Souza/);
  await see('dashboard', '#inicio-water-card', /2[.,]?000/);
  await see('missoes', '#missions-view', /Missão concluída hoje/);
  await see('treino', '#cardio-history', /5,25 km/);
  await see('treino', '#treino-academia-card', /Missão concluída hoje/);
  await see('biblioteca', '#biblioteca-view', /O Pequeno Príncipe/);
  await b.page.click(`[onclick="bibSetTab('meta')"]`);
  assert.match(await b.page.textContent('.bib-goal-shelf'), /1 \/ 1 selecionados concluídos/);
  await openMusculacao(b.page);
  assert.match(await b.page.textContent('#musculacao-content'), /Treino A/);
  await b.page.getByRole('button', { name: /Evolução/ }).click();
  assert.match(await b.page.textContent('#musculacao-content'), /Supino reto/);
  await nav(b.page, 'calendario');
  await b.page.click('.calv-cell--today');
  assert.match(await b.page.textContent('#calendar-view'), /Apresentação do PDS/);
  await see('anotacoes', '#notes-view', /nota da auditoria/);
  await see('perfil', '#perfil-view', /Guerreiro/);
  const [pa, pb] = [(await doc(a, 'sched_v2')).player, (await doc(b, 'sched_v2')).player];
  for (const k of ['name', 'playerClass', 'focusPath', 'level', 'xp', 'hasChosenClass']) assert.deepEqual(pb[k], pa[k], k);
  assert.ok(pa.level >= 2, 'ganhou nível');
  for (const k of ['biblioteca_v1', 'musculacao_fichas_v1', 'musculacao_sessoes_v1', 'calendar_v1', 'diary_v1', 'cardio_v1']) {
    const strip = (x) => JSON.parse(JSON.stringify(x));
    assert.deepEqual(strip(await doc(b, k)), strip(await doc(a, k)), k);
  }
  const keys = (d) => doc(d, 'xp_ledger_v1').then((l) => l.events.map((e) => e.key).sort());
  assert.deepEqual(await keys(b), await keys(a), 'o mesmo XP nos dois');

  // As 9 telas, no computador e no celular, nos dois temas: sem erro e sem rolagem lateral
  const shots = process.env.E2E_SHOTS;
  for (const [name, vp] of [['desktop', { width: 1366, height: 768 }], ['celular', { width: 390, height: 844 }]]) {
    await b.page.setViewportSize(vp);
    for (const v of ['dashboard', 'calendario', 'missoes', 'saude', 'treino', 'biblioteca', 'perfil', 'anotacoes', 'config']) {
      if (name === 'celular') await b.page.click('#menu-toggle');
      await nav(b.page, v);
      await b.page.waitForTimeout(400);
      assert.ok(await b.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `rolagem lateral em ${v} (${name})`);
      if (shots) await b.page.screenshot({ path: `${shots}/${name}-${v}.png` });
    }
  }
  await b.page.reload();
  await waitForApp(b.page, 'ready');
  await phase(b.page, 'ok');
  for (const d of [a, b]) {
    assert.deepEqual(d.errors, [], 'erro de JavaScript');
    assert.deepEqual(d.warnings, [], 'erro no console');
    await d.ctx.close();
  }
});

await shutdown();
const { passed, failed } = results();
console.log(`\n${passed + failed} testes no Supabase real: ${passed} ✓  ${failed} ✗`);
process.exit(failed ? 1 : 0);
