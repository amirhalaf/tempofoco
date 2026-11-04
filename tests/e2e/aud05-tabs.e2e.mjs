// AUD-05 — duas abas abertas apagavam o progresso uma da outra.
// Todas as abas de um teste compartilham o mesmo perfil (mesmo localStorage e mesmas Web Locks).
import assert from 'node:assert/strict';
import { browser, startServer, test, totalXp } from './harness.mjs';

const PLAYER = { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true };
const TASK = { id: '1', name: 'Matemática', hours: 1, priority: 'alta', difficulty: 'alta', stages: ['leitura', 'revisao'], color: '#e85d75', taskStart: '', deadline: '' };
const SEED = {
  sched_v2: { player: PLAYER, tasks: [TASK], cfg: { start: '2026-10-24', exam: '2026-10-28', sessionMins: 25, breakMins: 5, usePomodoro: true } },
};
const CLOCK = '2026-10-24T10:00:00-03:00';

/** Perfil com dados iniciais gravados uma única vez (vale para todas as abas). */
async function profile({ noWebLocks = false } = {}) {
  await startServer();
  const ctx = await (await browser()).newContext({ timezoneId: 'America/Sao_Paulo', locale: 'pt-BR' });
  await ctx.addInitScript((seed) => {
    if (localStorage.getItem('__seeded')) return;
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, JSON.stringify(v));
    localStorage.setItem('__seeded', '1');
  }, SEED);
  if (noWebLocks) {
    await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, 'locks', { configurable: true, get: () => undefined }));
  }
  return ctx;
}

/** Espera o app terminar de iniciar (ou, no código antigo, só os handlers existirem). */
async function settled(page) {
  await page.waitForFunction(() => {
    const v = document.documentElement.dataset.appState;
    return v ? ['ready', 'locked', 'paused', 'error'].includes(v) : typeof window.navTo === 'function';
  });
}
async function openTab(ctx, { clock = CLOCK, pageInit } = {}) {
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  if (pageInit) await page.addInitScript(pageInit);
  if (clock) await page.clock.install({ time: new Date(clock) });
  await page.goto(await startServer());
  await settled(page);
  return page;
}
const state = page => page.evaluate(() => document.documentElement.dataset.appState ?? 'ready');
const disk = page => page.evaluate(() => JSON.parse(localStorage.getItem('sched_v2')));
const waterOnDisk = page => page.evaluate(() => (JSON.parse(localStorage.getItem('habit_water_v1'))?.logs ?? []).reduce((s, l) => s + l.amount, 0));
/** Tudo o que o app grava, exceto a marca de dono. */
const snapshot = page => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter(k => k !== 'tf_owner').sort().map(k => [k, localStorage.getItem(k)])));
const addWater1L = page => page.locator('#inicio-water-card .wh-preset-btn').nth(2).click();
const heldLocks = page => page.evaluate(async () => (await navigator.locks.query()).held.length);
/**
 * Fechar a aba não solta a trava na hora: o navegador libera depois, e sob carga
 * isso levou até ~6 s. Uma página do mesmo site, sem o app, observa a liberação
 * real. O teto só é atingido se a trava nunca soltar, e aí o teste falha.
 */
async function waitLockReleased(ctx) {
  const probe = await ctx.newPage();
  await probe.goto(new URL('package.json', await startServer()).href);
  await probe.evaluate(async () => {
    const deadline = Date.now() + 15000;
    while ((await navigator.locks.query()).held.length > 0) {
      if (Date.now() > deadline) throw new Error('a trava nunca foi liberada');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  });
  await probe.close();
}
async function takeOver(page) {
  await page.click('#tab-lock button:has-text("Usar nesta aba")');
  await page.waitForFunction(() => document.documentElement.dataset.appState === 'ready');
}
/** Uma aba sem controle tenta gravar por todos os caminhos (inclusive chamando os handlers direto). */
async function tryEveryWrite(page) {
  await page.evaluate(() => {
    const calls = [
      () => waterAdd(1000), () => waterClaim(), () => habitClaim('academia'), () => leituraAdd(20),
      () => selectClass('guerreiro'), () => setTheme('light'), () => addTask('Invasora', 'alta', 'alta', 3),
    ];
    for (const c of calls) { try { c(); } catch { /* o que interessa é o disco */ } }
  });
}

await test('R1 · aba aberta depois fica bloqueada e não grava nada (nem chamando os handlers)', async () => {
  const ctx = await profile();
  const A = await openTab(ctx);
  await addWater1L(A);                                        // A: +20 XP
  const before = await snapshot(A);
  const B = await openTab(ctx);
  await tryEveryWrite(B);
  assert.deepEqual(await snapshot(A), before, 'B gravou sem ter o controle');
  assert.equal(totalXp((await disk(A)).player), 20, 'XP de A preservado');
  assert.equal(await state(B), 'locked', 'B deveria ficar bloqueada');
  assert.ok(await B.locator('#tab-lock').isVisible());
  assert.match(await B.textContent('#tab-lock'), /aberto em outra aba/);
  await ctx.close();
});

await test('R2 · "Usar nesta aba": B assume com o estado atual, A pausa e para de gravar', async () => {
  const ctx = await profile();
  const A = await openTab(ctx);
  await addWater1L(A);                                        // A: +20 XP, 1000 ml
  const B = await openTab(ctx);
  await takeOver(B);
  assert.match(await B.textContent('#player-card .player-xp-label'), /^20\s/, 'B carregou o XP gravado por A');
  await addWater1L(B);                                        // B: +20 XP, 2000 ml
  assert.equal(totalXp((await disk(B)).player), 40, 'nenhum XP perdido');
  assert.equal(await waterOnDisk(B), 2000);
  await A.waitForFunction(() => document.documentElement.dataset.appState === 'paused');
  assert.match(await A.textContent('#tab-lock'), /pausada/);
  const before = await snapshot(B);
  await tryEveryWrite(A);
  assert.deepEqual(await snapshot(B), before, 'A gravou depois de perder o controle');
  await ctx.close();
});

await test('ambas leram o mesmo estado: a gravação da aba antiga é recusada pela cerca, sem perder o que a nova gravou', async () => {
  const ctx = await profile();
  const A = await openTab(ctx);
  const B = await openTab(ctx);                               // A e B leram o mesmo disco
  // Simula o callback atrasado: A grava ANTES de processar o aviso de perda da trava.
  await A.evaluate(() => { window.__lateWrite = () => waterAdd(1000); });
  await takeOver(B);
  await addWater1L(B);
  const afterB = await snapshot(B);
  await A.evaluate(() => window.__lateWrite());
  assert.deepEqual(await snapshot(B), afterB);
  assert.equal(totalXp((await disk(B)).player), 20);
  await ctx.close();
});

await test('timer: Pomodoro em andamento na aba que perde o controle não conclui nem grava', async () => {
  const ctx = await profile();
  const A = await openTab(ctx);
  await A.click('#sidebar .nav-item[data-view="config"]');
  await A.click('#config-open-wizard');
  await A.click('button:has-text("Gerar Cronograma")');
  const sid = await A.evaluate(() => JSON.parse(localStorage.getItem('sched_v2')).schedule[0].sessions[0].id);
  await A.click(`#tbtn-${sid}`);
  const B = await openTab(ctx);
  await takeOver(B);
  const before = await snapshot(B);
  await A.clock.runFor(26 * 60_000);                          // o Pomodoro de A "terminaria" aqui
  assert.deepEqual(await snapshot(B), before, 'o timer de A gravou');
  assert.equal((await disk(B)).completions[sid], undefined);
  assert.equal(await state(A), 'paused');
  await ctx.close();
});

await test('fechar a aba dona libera o controle: a outra assume sem roubar, e uma aba nova inicia direto', async () => {
  const ctx = await profile();
  const A = await openTab(ctx);
  const B = await openTab(ctx);
  assert.equal(await state(B), 'locked');
  await A.close();
  await takeOver(B);
  assert.equal(await heldLocks(B), 1, 'mais de uma aba com a trava');
  await addWater1L(B);
  assert.equal(await waterOnDisk(B), 1000);
  await B.close();
  await waitLockReleased(ctx);
  const C = await openTab(ctx);
  assert.equal(await state(C), 'ready', 'trava liberada ao fechar');
  assert.equal(await heldLocks(C), 1, 'mais de uma aba com a trava');
  await ctx.close();
});

await test('recarregar a aba dona mantém o controle nela', async () => {
  const ctx = await profile();
  const A = await openTab(ctx);
  const B = await openTab(ctx);
  await A.reload();
  await settled(A);
  assert.equal(await state(A), 'ready');
  assert.equal(await state(B), 'locked');
  await addWater1L(A);
  assert.equal(await waterOnDisk(A), 1000);
  await ctx.close();
});

await test('aba suspensa e retomada depois não grava com estado antigo', async () => {
  const ctx = await profile();
  const A = await openTab(ctx);
  const cdp = await ctx.newCDPSession(A);
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
  const B = await openTab(ctx);
  await takeOver(B);
  await addWater1L(B);
  const afterB = await snapshot(B);
  await cdp.send('Page.setWebLifecycleState', { state: 'active' });
  await tryEveryWrite(A);
  assert.deepEqual(await snapshot(B), afterB, 'A retomada gravou com estado antigo');
  await A.waitForFunction(() => document.documentElement.dataset.appState === 'paused');
  await ctx.close();
});

await test('erro na inicialização libera o controle para as outras abas', async () => {
  const ctx = await profile();
  const A = await openTab(ctx, {
    // quebra o init() só nesta aba: window.navTo('dashboard') lança
    pageInit: () => Object.defineProperty(window, 'navTo', { configurable: true, set() {}, get: () => () => { throw new Error('falha de init simulada'); } }),
  });
  assert.equal(await state(A), 'error');
  const B = await openTab(ctx);
  assert.equal(await state(B), 'ready', 'a trava ficou presa na aba com erro');
  await ctx.close();
});

await test('aba bloqueada não roda migração de XP nem recuperação da Academia; ao assumir, roda com o estado atual', async () => {
  const ctx = await profile();
  const A = await openTab(ctx);
  // Estado "antigo" gravado direto no disco (fora do app): sem registro de XP e com treino pendente.
  await A.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('sched_v2'));
    delete s.xpAwarded;
    localStorage.setItem('sched_v2', JSON.stringify(s));
    localStorage.setItem('musculacao_sessoes_v1', JSON.stringify({ sessions: [{ id: 's1', planName: 'Livre', date: '2026-10-24', status: 'finalizado', entries: [], academiaHabitClaimed: false }] }));
  });
  const before = await snapshot(A);
  const B = await openTab(ctx);
  assert.equal(await state(B), 'locked');
  assert.deepEqual(await snapshot(B), before, 'aba bloqueada gravou na inicialização');
  await A.close();
  await takeOver(B);
  const after = await disk(B);
  assert.ok(after.xpAwarded && typeof after.xpAwarded === 'object', 'migração rodou ao assumir');
  const sessions = await B.evaluate(() => JSON.parse(localStorage.getItem('musculacao_sessoes_v1')).sessions);
  assert.equal(sessions[0].academiaHabitClaimed, true, 'recuperação da Academia rodou ao assumir');
  await ctx.close();
});

await test('sem Web Locks: aviso explícito, a aba mais nova assume e a anterior não grava (nem retomada de suspensão)', async () => {
  const ctx = await profile({ noWebLocks: true });
  const A = await openTab(ctx);
  assert.ok(await A.locator('#tab-unprotected').isVisible(), 'aviso de proteção parcial');
  const cdp = await ctx.newCDPSession(A);
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
  const B = await openTab(ctx);
  assert.equal(await state(B), 'ready');
  assert.ok(await B.locator('#tab-unprotected').isVisible());
  await addWater1L(B);
  const afterB = await snapshot(B);
  await cdp.send('Page.setWebLifecycleState', { state: 'active' });
  await tryEveryWrite(A);
  assert.deepEqual(await snapshot(B), afterB, 'aba antiga gravou sem Web Locks');
  await A.waitForFunction(() => document.documentElement.dataset.appState === 'paused');
  await ctx.close();
});

await test('uma única aba: tudo continua funcionando e gravando normalmente', async () => {
  const ctx = await profile();
  const A = await openTab(ctx);
  assert.equal(await state(A), 'ready');
  assert.equal(await A.locator('#tab-lock').isVisible(), false);
  assert.equal(await A.locator('#tab-unprotected').isVisible(), false);
  await addWater1L(A);
  await A.click('#inicio-water-card .wh-preset-btn >> nth=2');
  await A.click('#inicio-water-card .wh-claim-btn');
  assert.equal(totalXp((await disk(A)).player), 40 + 15);
  await ctx.close();
});
