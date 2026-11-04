// AUD-08 — Configurações não abria sem uma tarefa válida (e o tema ficava inacessível).
import assert from 'node:assert/strict';
import { open, readLs, test } from './harness.mjs';

const TASK = { id: '1', name: 'Matemática', hours: 2, priority: 'alta', difficulty: 'alta', stages: ['leitura'], color: '#e85d75', taskStart: '', deadline: '' };
const SEED = {
  sched_v2: {
    tasks: [TASK],
    cfg: { start: '2026-10-24', exam: '2026-11-07', sessionMins: 25, breakMins: 5, usePomodoro: true },
    player: { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true },
  },
};

async function openApp() {
  const opened = await open({ storage: SEED });
  opened.page.setDefaultTimeout(5000);
  return opened;
}
const nav = (page, view) => page.click(`#sidebar .nav-item[data-view="${view}"]`);
const toast = async page => ({ text: await page.textContent('#toast'), cls: await page.getAttribute('#toast', 'class') });

/** Vai para a etapa 1 pelo próprio fluxo (Configurações → Voltar). */
async function toTasks(page) {
  await nav(page, 'config');
  await page.click('#config-open-wizard');
  await page.click('#panel-2 button:has-text("← Voltar")');
}

await test('sem nenhuma tarefa, Configurações abre com o seletor de tema e sem erro', async () => {
  const { ctx, page, errors } = await openApp();
  await toTasks(page);
  await page.click('#task-list .del-btn');
  assert.equal((await readLs(page, 'sched_v2')).tasks.length, 0);
  await nav(page, 'dashboard');
  await nav(page, 'config');
  assert.ok(await page.locator('#config-view').isVisible(), 'tela de Configurações');
  assert.ok(await page.locator('input[name="cfg-theme"]').first().isVisible(), 'seletor de tema');
  assert.doesNotMatch((await toast(page)).text ?? '', /Adicione pelo menos uma tarefa/);
  // e o tema funciona
  const other = (await page.getAttribute('html', 'data-theme')) === 'dark' ? 'light' : 'dark';
  await page.locator(`input[name="cfg-theme"][value="${other}"]`).check();
  assert.equal(await page.getAttribute('html', 'data-theme'), other);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('com uma tarefa inválida (nome apagado), Configurações abre e a edição não se perde', async () => {
  const { ctx, page } = await openApp();
  await toTasks(page);
  await page.locator('#task-list .task-name-in').first().fill('');
  await nav(page, 'dashboard');
  await nav(page, 'config');
  assert.ok(await page.locator('#config-view').isVisible());
  await page.click('#config-open-wizard');
  assert.ok(await page.locator('#panel-2').isVisible());
  assert.equal((await readLs(page, 'sched_v2')).tasks[0].name, '', 'edição em andamento gravada (AUD-03)');
  await ctx.close();
});

await test('"Próximo →" continua exigindo uma tarefa válida', async () => {
  const { ctx, page } = await openApp();
  await toTasks(page);
  await page.click('#task-list .del-btn');
  await page.click('#panel-1 button:has-text("Próximo →")');
  assert.ok(await page.locator('#panel-1').isVisible(), 'continua na etapa 1');
  assert.match((await toast(page)).text, /Adicione pelo menos uma tarefa/);
  await ctx.close();
});

await test('"Gerar Cronograma" sem tarefa válida continua recusando, sem gerar nada', async () => {
  const { ctx, page } = await openApp();
  await toTasks(page);
  await page.click('#task-list .del-btn');
  await nav(page, 'config');
  await page.click('#config-open-wizard');
  await page.click('#panel-2 button:has-text("Gerar Cronograma")');
  assert.match((await toast(page)).cls, /toast-err/);
  assert.equal(await page.locator('#sched-view').isVisible(), false);
  const saved = await readLs(page, 'sched_v2');
  assert.ok(!saved.schedGenerated, 'nenhum cronograma gerado');
  await ctx.close();
});
