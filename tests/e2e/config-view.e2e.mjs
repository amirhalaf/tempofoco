// Configurações é uma tela própria: tema e hábitos não dependem do wizard acadêmico.
import assert from 'node:assert/strict';
import { open, readLs, test, waitForApp } from './harness.mjs';

const PLAYER = { name: 'Ana', playerClass: 'mago', level: 7, xp: 42, hasChosenClass: true };
const HABITS = { water: 'habit_water_v1', leitura: 'habit_leitura_v1', academia: 'habit_academia_v1', creatina: 'habit_creatina_v1' };
const VIEWS = {
  dashboard: '#inicio-view', calendario: '#calendar-view', missoes: '#missions-view', saude: '#saude-view',
  biblioteca: '#biblioteca-view', musculacao: '#musculacao-view', perfil: '#perfil-view', anotacoes: '#notes-view',
};

const nav = (page, view) => page.click(`#sidebar .nav-item[data-view="${view}"]`);
const openApp = (storage = {}) => open({ storage: { sched_v2: { player: PLAYER }, ...storage } });
const reload = async page => { await page.reload(); await waitForApp(page, 'ready'); };

async function assertOnlyConfigVisible(page) {
  assert.equal(await page.isVisible('#config-view'), true, 'Configurações não apareceu');
  assert.equal(await page.isVisible('#wizard'), false, 'wizard aberto junto');
  assert.equal(await page.isVisible('.steps'), false, 'etapas do wizard em Configurações');
  for (const selector of Object.values(VIEWS)) {
    assert.equal(await page.isVisible(selector), false, `${selector} aberta junto`);
  }
}

for (const [theme, saved] of [['light', 'dark'], ['dark', 'light']]) {
  await test(`tema ${theme === 'light' ? 'claro' : 'escuro'}: aplica na hora, persiste e o radio acompanha`, async () => {
    const { ctx, page, errors } = await openApp({ theme: saved });
    assert.equal(await page.getAttribute('html', 'data-theme'), saved, 'preferência salva ignorada');
    await nav(page, 'config');
    assert.equal(await page.isChecked(`input[name="cfg-theme"][value="${saved}"]`), true);

    await page.check(`input[name="cfg-theme"][value="${theme}"]`);
    assert.equal(await page.getAttribute('html', 'data-theme'), theme);
    await reload(page);
    assert.equal(await page.getAttribute('html', 'data-theme'), theme);
    assert.equal(await page.evaluate(() => localStorage.getItem('theme')), theme);
    await nav(page, 'config');
    assert.equal(await page.isChecked(`input[name="cfg-theme"][value="${theme}"]`), true);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

for (const [id, key] of Object.entries(HABITS)) {
  await test(`hábito ${id}: desligar e religar persiste e preserva os dados do hábito`, async () => {
    const log = { id: '20', date: '2026-10-01', amount: 1, createdAt: '2026-10-01T12:00:00.000Z' };
    const data = { logs: [log], streak: 5, bestStreak: 8, settings: { enabled: true } };
    const { ctx, page, errors } = await openApp({ [key]: data });
    const toggle = `#cfg-${id}-enabled`;

    await nav(page, 'config');
    assert.equal(await page.isChecked(toggle), true);
    await page.uncheck(toggle);
    await reload(page);
    assert.equal((await readLs(page, key)).settings.enabled, false);
    await nav(page, 'config');
    assert.equal(await page.isChecked(toggle), false, 'desligado não persistiu');

    await page.check(toggle);
    await reload(page);
    await nav(page, 'config');
    assert.equal(await page.isChecked(toggle), true, 'religado não persistiu');
    // O repositório acrescenta campos padrão ao gravar; o que o usuário tinha não muda.
    const { logs, streak, bestStreak, settings } = await readLs(page, key);
    assert.deepEqual({ logs, streak, bestStreak, settings }, data);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

await test('navegação: ir e voltar entre Configurações e cada tela mostra só a tela certa', async () => {
  const { ctx, page, errors } = await openApp();
  for (const [view, selector] of Object.entries(VIEWS)) {
    await nav(page, 'config');
    await assertOnlyConfigVisible(page);
    assert.equal(await page.getAttribute('#sidebar .nav-item[data-view="config"]', 'aria-current'), 'page');

    await nav(page, view);
    assert.equal(await page.isVisible(selector), true, `${view} não abriu`);
    assert.equal(await page.isVisible('#config-view'), false, `Configurações continua aberta em ${view}`);
  }
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('sem cronograma salvo: abre sem aviso, sem wizard e sem gravar no estado', async () => {
  const { ctx, page, errors } = await openApp();
  const before = await page.evaluate(() => localStorage.getItem('sched_v2'));
  await nav(page, 'config');
  await assertOnlyConfigVisible(page);
  assert.equal(await page.evaluate(() => localStorage.getItem('sched_v2')), before, 'abrir Configurações gravou no estado');
  assert.doesNotMatch(await page.getAttribute('#toast', 'class'), /show/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('sem #wizard na página: todas as telas continuam navegando', async () => {
  const { ctx, page, errors } = await openApp();
  await page.evaluate(() => document.getElementById('wizard').remove());
  for (const [view, selector] of Object.entries(VIEWS)) {
    await nav(page, 'config');
    assert.equal(await page.isVisible('#config-view'), true);
    await nav(page, view);
    assert.equal(await page.isVisible(selector), true, `${view} não abriu`);
  }
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('hábito desligado em outra tela aparece desmarcado ao abrir Configurações', async () => {
  const { ctx, page, errors } = await openApp();
  await nav(page, 'config');
  assert.equal(await page.isChecked('#cfg-water-enabled'), true);

  await nav(page, 'saude');
  await page.click('#saude-water-card .tool-card-head-btn');
  await page.uncheck('#water-settings-enabled');
  await page.click('button[onclick="waterSaveSettings()"]');

  await nav(page, 'config');
  assert.equal(await page.isChecked('#cfg-water-enabled'), false, 'controle fora de sincronia');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('convivência com o wizard: controles em um só lugar e ida e volta sem misturar telas', async () => {
  const { ctx, page, errors } = await openApp();
  assert.equal(await page.locator('[name="cfg-theme"]').count(), 2, 'radios de tema duplicados');
  for (const id of Object.keys(HABITS)) {
    assert.equal(await page.locator(`[id="cfg-${id}-enabled"]`).count(), 1, `controle ${id} duplicado`);
  }
  assert.equal(await page.locator('#wizard [name="cfg-theme"], #wizard [id$="-enabled"]').count(), 0, 'controle dentro do wizard');

  await nav(page, 'config');
  await page.click('#config-open-wizard');
  assert.equal(await page.isVisible('#panel-2'), true, 'wizard não abriu');
  assert.equal(await page.isVisible('#config-view'), false, 'Configurações aberta junto do wizard');
  assert.equal(await page.isVisible('.steps'), true, 'etapas sumiram do wizard');
  assert.equal(await page.getAttribute('#sidebar .nav-item[data-view="config"]', 'aria-current'), 'page');

  await nav(page, 'config');
  await assertOnlyConfigVisible(page);
  assert.deepEqual(errors, []);
  await ctx.close();
});
