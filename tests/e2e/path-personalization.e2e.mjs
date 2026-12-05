// O4 — personalização visual do Início e das Missões pelo caminho de
// desenvolvimento (prioridades da O1). Só ordem e destaque: nada some, nada é
// gravado, nenhum hábito liga/desliga. Tudo pela interface; perfis isolados.
import assert from 'node:assert/strict';
import { finishOnboarding, open, readLs, test, waitForApp } from './harness.mjs';

const CLOCK = '2026-12-08T19:30:00-03:00';
const ANA   = { name: 'Ana', playerClass: 'mago', level: 7, xp: 340, hasChosenClass: true };
const WATER_OFF = '{"logs":[],"streak":0,"bestStreak":0,"lastCompletedDate":null,"claimedDate":null,"completedDates":[],"progressCheckpointDate":null,"progressCheckpoint":0,"settings":{"enabled":false}}';

// Ordem esperada (O1): prioridades sobem na ordem do caminho; o resto fica como no HTML.
const EXPECT = {
  saude: {
    nav: ['musculacao', 'saude', 'biblioteca', 'missoes'], navPrio: ['musculacao', 'saude'],
    aside: ['player-card', 'inicio-water-card', 'inicio-leitura-card'], asidePrio: ['water'],
    missions: ['water', 'academia', 'creatina', 'leitura'], missionsPrio: ['water', 'academia', 'creatina'],
    badge: /Caminho da Saúde/,
  },
  inteligencia: {
    nav: ['biblioteca', 'musculacao', 'missoes', 'saude'], navPrio: ['biblioteca'],
    aside: ['player-card', 'inicio-leitura-card', 'inicio-water-card'], asidePrio: ['leitura'],
    missions: ['leitura', 'water', 'academia', 'creatina'], missionsPrio: ['leitura'],
    badge: /Caminho da Inteligência/,
  },
  equilibrio: {
    nav: ['biblioteca', 'musculacao', 'missoes', 'saude'], navPrio: [],
    aside: ['player-card', 'inicio-water-card', 'inicio-leitura-card'], asidePrio: [],
    missions: ['water', 'leitura', 'academia', 'creatina'], missionsPrio: [],
    badge: /Caminho do Equilíbrio/,
  },
};
const ORIGINAL = EXPECT.equilibrio;

const navOrder   = page => page.locator('#inicio-view .inicio-nav-grid > .inicio-nav-card').evaluateAll(els => els.map(e => e.dataset.pathKey));
const navPrio    = page => page.locator('#inicio-view .inicio-nav-card.is-path-priority').evaluateAll(els => els.map(e => e.dataset.pathKey));
const navTags    = page => page.locator('#inicio-view .inicio-nav-card .path-tag').count();
const asideOrder = page => page.locator('#inicio-view .inicio-aside > *').evaluateAll(els => els.map(e => e.id));
const asidePrio  = page => page.locator('#inicio-view .inicio-aside .tool-card.is-path-priority').evaluateAll(els => els.map(e => e.dataset.pathKey));
const msnOrder   = page => page.locator('#missions-content .msn-card[data-habit]').evaluateAll(els => els.map(e => e.dataset.habit));
const msnPrio    = page => page.locator('#missions-content .msn-card--path').evaluateAll(els => els.map(e => e.dataset.habit));
const msnTags    = page => page.locator('#missions-content .msn-card[data-habit] .path-tag').count();
/** Todas as chaves do localStorage, como texto (menos a trava de aba tf_owner, Regra #23). */
const snapshot   = page => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter(k => k !== 'tf_owner').sort().map(k => [k, localStorage.getItem(k)])));
const go = (page, view) => page.click(`#sidebar .nav-item[data-view="${view}"]`);

async function openWith(player, extra = {}, opts = {}) {
  const o = await open({ storage: { theme: 'dark', sched_v2: { player }, ...extra }, clock: CLOCK, ...opts });
  o.page.setDefaultTimeout(5000);
  return o;
}
async function reload(page) {
  await page.reload();
  await waitForApp(page, 'ready');
}
async function assertInicio(page, exp, where) {
  assert.deepEqual(await navOrder(page), exp.nav, `${where}: ordem dos cartões do Início`);
  assert.deepEqual(await navPrio(page), exp.navPrio, `${where}: cartões destacados`);
  assert.equal(await navTags(page), exp.navPrio.length, `${where}: etiqueta "Seu caminho" só nos destacados`);
  assert.deepEqual(await asideOrder(page), exp.aside, `${where}: ordem da lateral`);
  assert.deepEqual(await asidePrio(page), exp.asidePrio, `${where}: hábito destacado na lateral`);
  for (const key of ORIGINAL.nav) assert.ok(await page.isVisible(`#inicio-view .inicio-nav-card[data-path-key="${key}"]`), `${where}: cartão ${key} presente`);
  for (const id of ORIGINAL.aside) assert.ok(await page.isVisible(`#${id}`), `${where}: ${id} presente`);
}
async function assertMissions(page, exp, where) {
  assert.deepEqual(await msnOrder(page), exp.missions, `${where}: ordem das missões`);
  assert.deepEqual(await msnPrio(page), exp.missionsPrio, `${where}: missões destacadas`);
  assert.equal(await msnTags(page), exp.missionsPrio.length, `${where}: etiqueta só nas destacadas`);
  const heads = await page.locator('#missions-content .msn-section-head').allTextContents();
  assert.deepEqual(heads.map(h => h.trim()), ['☀️ MISSÕES DIÁRIAS', '🏆 MISSÕES ANUAIS', '📅 MISSÕES MENSAIS'], `${where}: todas as seções`);
}

for (const path of ['saude', 'inteligencia', 'equilibrio']) {
  await test(`Início e Missões — caminho ${path}: ordem da O1, destaque, selo e nada gravado`, async () => {
    const { ctx, page, errors, externalRequests } = await openWith({ ...ANA, focusPath: path });
    const before = await snapshot(page);
    await assertInicio(page, EXPECT[path], path);
    assert.equal(await page.isVisible('#inicio-path'), true, 'selo do caminho');
    assert.match(await page.textContent('#inicio-path'), EXPECT[path].badge);
    assert.equal(await page.getAttribute('#inicio-path', 'data-path'), path);
    await go(page, 'missoes');
    await assertMissions(page, EXPECT[path], path);
    await go(page, 'dashboard');
    await assertInicio(page, EXPECT[path], `${path} (de volta)`);
    assert.deepEqual(await snapshot(page), before, 'nada gravado só por mostrar');
    assert.deepEqual(errors, []);
    assert.deepEqual(externalRequests(), []);
    await ctx.close();
  });
}

await test('trocar o caminho reflete na hora no Início e nas Missões e persiste; só focusPath muda (XP, nível e livro-razão intactos)', async () => {
  const { ctx, page, errors } = await open({ storage: { theme: 'dark' }, clock: CLOCK });
  page.setDefaultTimeout(5000);
  await finishOnboarding(page, { path: 'equilibrio', playerClass: 'arqueiro' });
  await assertInicio(page, ORIGINAL, 'depois do onboarding (equilíbrio)');
  assert.match(await page.textContent('#inicio-path'), /Caminho do Equilíbrio/);
  let before = await snapshot(page);
  const ledger = before.xp_ledger_v1;
  assert.ok(ledger, 'perfil novo tem livro-razão (F5)');

  for (const path of ['saude', 'inteligencia', 'equilibrio', 'saude']) {
    await go(page, 'config');
    await page.click(`#path-box .path-opt[data-path="${path}"]`);
    await go(page, 'dashboard');
    await assertInicio(page, EXPECT[path], `trocou para ${path}`);
    assert.match(await page.textContent('#inicio-path'), EXPECT[path].badge);
    await go(page, 'missoes');
    await assertMissions(page, EXPECT[path], `trocou para ${path}`);
    const after = await snapshot(page);
    for (const k of Object.keys(before)) if (k !== 'sched_v2') assert.equal(after[k], before[k], `${path}: ${k} intacta`);
    const { focusPath, ...rest } = JSON.parse(after.sched_v2).player;
    const { focusPath: _old, ...restBefore } = JSON.parse(before.sched_v2).player;
    assert.equal(focusPath, path);
    assert.deepEqual(rest, restBefore, `${path}: nome, classe, nível e XP intactos`);
    before = after;
  }

  await reload(page);
  await assertInicio(page, EXPECT.saude, 'depois de recarregar');
  await go(page, 'missoes');
  await assertMissions(page, EXPECT.saude, 'depois de recarregar');
  assert.equal(await page.evaluate(() => localStorage.getItem('xp_ledger_v1')), ledger, 'livro-razão intacto');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('jogador antigo sem caminho: convite discreto, ordem atual e nada gravado; escolhe em Configurações, o convite some e a escolha persiste', async () => {
  const { ctx, page, errors } = await openWith(ANA);
  const initial = await snapshot(page);
  assert.equal(await page.isVisible('#onboarding-modal'), false, 'não é obrigado a escolher');
  assert.ok(await page.isVisible('#inicio-path.inicio-path--invite'), 'convite visível');
  assert.match(await page.textContent('#inicio-path'), /escolha um caminho de desenvolvimento.*opcional/i);
  await assertInicio(page, ORIGINAL, 'sem caminho');
  await go(page, 'missoes');
  await assertMissions(page, ORIGINAL, 'sem caminho');
  await go(page, 'dashboard');
  await reload(page);
  assert.ok(await page.isVisible('#inicio-path.inicio-path--invite'), 'convite continua enquanto não escolher');
  assert.deepEqual(await snapshot(page), initial, 'nenhum dado alterado automaticamente');

  await page.click('#inicio-path .inicio-path-link');
  assert.ok(await page.isVisible('#config-view'), 'o convite leva a Configurações');
  assert.ok(await page.isVisible('#path-box'));
  await page.click('#path-box .path-opt[data-path="inteligencia"]');
  await go(page, 'dashboard');
  assert.equal(await page.locator('#inicio-path.inicio-path--invite').count(), 0, 'convite some depois de escolher');
  assert.match(await page.textContent('#inicio-path'), /Caminho da Inteligência/);
  await assertInicio(page, EXPECT.inteligencia, 'depois de escolher');

  await reload(page);
  assert.equal(await page.locator('#inicio-path.inicio-path--invite').count(), 0, 'convite não volta ao recarregar');
  await assertInicio(page, EXPECT.inteligencia, 'depois de recarregar');
  assert.deepEqual((await readLs(page, 'sched_v2')).player, { ...ANA, focusPath: 'inteligencia' }, 'XP e nível intactos');
  const after = await snapshot(page);
  for (const k of Object.keys(initial)) if (k !== 'sched_v2') assert.equal(after[k], initial[k], `${k} intacta (livro-razão incluído)`);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('hábito desligado continua desligado em qualquer caminho (nada é ligado sozinho)', async () => {
  const { ctx, page, errors } = await openWith({ ...ANA, focusPath: 'saude' }, { habit_water_v1: WATER_OFF });
  const before = await snapshot(page);
  assert.equal(await page.isVisible('#inicio-water-card'), false, 'Água desligada não aparece no Início');
  assert.deepEqual(await asideOrder(page), EXPECT.saude.aside, 'o elemento continua no lugar, só oculto');
  await go(page, 'missoes');
  assert.deepEqual(await msnOrder(page), ['academia', 'creatina', 'leitura'], 'sem a missão da Água, o resto na ordem do caminho');
  await go(page, 'config');
  assert.equal(await page.isChecked('#cfg-water-enabled'), false);
  await page.click('#path-box .path-opt[data-path="inteligencia"]');
  await go(page, 'missoes');
  assert.deepEqual(await msnOrder(page), ['leitura', 'academia', 'creatina']);
  const after = await snapshot(page);
  assert.equal(after.habit_water_v1, before.habit_water_v1, 'hábito da Água intacto');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('teclado: a ordem do Tab segue a ordem da tela, e "Trocar" leva a Configurações com Enter', async () => {
  const { ctx, page, errors } = await openWith({ ...ANA, focusPath: 'saude' });
  // Ordem do DOM = ordem visual (grade 2 colunas: linha a linha)
  const boxes = await page.locator('#inicio-view .inicio-nav-grid > .inicio-nav-card').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.left)]; }));
  const sorted = boxes.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  assert.deepEqual(boxes, sorted, 'ordem do DOM igual à visual');
  await page.focus('#inicio-view .inicio-nav-card[data-path-key="musculacao"]');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.pathKey), 'saude', 'Tab vai do 1º ao 2º cartão priorizado');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.pathKey), 'biblioteca');
  await page.focus('#inicio-path .inicio-path-link');
  assert.match(await page.getAttribute('#inicio-path .inicio-path-link', 'aria-label'), /Configurações/);
  await page.keyboard.press('Enter');
  assert.ok(await page.isVisible('#config-view'), 'Enter em "Trocar" abre Configurações');
  assert.deepEqual(errors, []);
  await ctx.close();
});

for (const [name, theme] of [['celular, tema escuro', 'dark'], ['celular, tema claro', 'light']]) {
  await test(`${name}: Início e Missões personalizados cabem na tela, sem rolagem horizontal`, async () => {
    const { ctx, page, errors } = await openWith({ ...ANA, focusPath: 'saude' }, { theme }, { viewport: { width: 375, height: 740 } });
    await assertInicio(page, EXPECT.saude, name);
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(await overflow() <= 0, 'Início sem rolagem horizontal');
    const badge = await page.locator('#inicio-path').boundingBox();
    assert.ok(badge.x >= 0 && badge.x + badge.width <= 375, 'selo dentro da tela');
    await page.click('#menu-toggle');
    await go(page, 'missoes');
    await assertMissions(page, EXPECT.saude, name);
    assert.ok(await overflow() <= 0, 'Missões sem rolagem horizontal');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

await test('tema claro, desktop: convite do jogador antigo visível e legível, sem caminho escolhido', async () => {
  const { ctx, page, errors } = await openWith(ANA, { theme: 'light' });
  assert.ok(await page.isVisible('#inicio-path.inicio-path--invite'));
  const [fg, bg] = await page.locator('#inicio-path .inicio-path-link').evaluate(e => [getComputedStyle(e).color, getComputedStyle(e.parentElement).backgroundColor]);
  assert.notEqual(fg, bg, 'texto do link com cor diferente do fundo');
  await assertInicio(page, ORIGINAL, 'tema claro');
  assert.deepEqual(errors, []);
  await ctx.close();
});
