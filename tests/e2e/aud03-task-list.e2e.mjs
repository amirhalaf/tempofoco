// AUD-03 — lista de tarefas vazia ao voltar para a etapa 1 do assistente.
import assert from 'node:assert/strict';
import { open, readLs, test, waitForApp } from './harness.mjs';

const T1 = { id: '1', name: 'Matemática', hours: 6, priority: 'alta', difficulty: 'alta', stages: ['leitura', 'revisao'], color: '#e85d75', taskStart: '2026-10-24', deadline: '2026-11-07' };
const T2 = { id: '2', name: 'História', hours: 3, priority: 'baixa', difficulty: 'media', stages: ['leitura'], color: '#4ea8de', taskStart: '2026-10-24', deadline: '2026-11-07' };
const SEED = {
  sched_v2: {
    tasks: [T1, T2],
    cfg: { start: '2026-10-24', exam: '2026-11-07', sessionMins: 25, breakMins: 5, usePomodoro: true },
    player: { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true },
  },
};
const CLOCK = '2026-10-24T10:00:00-03:00';

async function openFast() {
  const opened = await open({ storage: SEED, clock: CLOCK });
  opened.page.setDefaultTimeout(5000);
  return opened;
}

const rows = page => page.locator('#task-list .task-row');
const row = (page, i) => rows(page).nth(i);

/** O que a etapa 1 mostra de cada linha, lido do DOM. */
async function shownTasks(page) {
  return rows(page).evaluateAll(els => els.map(r => ({
    name:     r.querySelector('.task-name-in').value,
    priority: r.querySelector('.sel-priority').value,
    hours:    r.querySelector('.inp-hours').value,
    stages:   [...r.querySelectorAll('.stage-tag.on')].map(t => t.dataset.stage),
  })));
}

async function openConfig(page) {
  await page.click('#sidebar .nav-item[data-view="config"]');
  await page.click('#config-open-wizard');
}
const back = page => page.click('#panel-2 button:has-text("← Voltar")');
const next = page => page.click('#panel-1 button:has-text("Próximo →")');

await test('Configurações → Voltar mostra as tarefas salvas', async () => {
  const { ctx, page, errors } = await openFast();
  await openConfig(page);
  await back(page);
  assert.ok(await page.locator('#panel-1').isVisible());
  assert.deepEqual((await shownTasks(page)).map(t => t.name), ['Matemática', 'História']);
  assert.deepEqual((await readLs(page, 'sched_v2')).tasks.map(t => t.id), ['1', '2'], 'nenhuma tarefa apagada');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('editar tarefa → Configurações → Voltar preserva as edições (tela e disco)', async () => {
  const { ctx, page } = await openFast();
  await openConfig(page);
  await back(page);
  await row(page, 0).locator('.task-name-in').fill('Cálculo II');
  await row(page, 0).locator('.sel-priority').selectOption('media');
  await row(page, 0).locator('.inp-hours').fill('8');
  await row(page, 0).locator('.stage-tag[data-stage="escrita"]').click();
  await next(page);
  await back(page);
  const shown = await shownTasks(page);
  assert.deepEqual(shown[0], { name: 'Cálculo II', priority: 'media', hours: '8', stages: ['leitura', 'escrita', 'revisao'] });
  assert.equal(shown[1].name, 'História');
  const saved = (await readLs(page, 'sched_v2')).tasks;
  assert.equal(saved.length, 2);
  assert.equal(saved[0].name, 'Cálculo II');
  assert.equal(saved[0].hours, 8);
  await ctx.close();
});

await test('edição em andamento sobrevive a sair pelo menu e voltar (Início → Configurações → Voltar)', async () => {
  const { ctx, page } = await openFast();
  await openConfig(page);
  await back(page);
  await row(page, 1).locator('.task-name-in').fill('História do Brasil');
  await page.click('#sidebar .nav-item[data-view="dashboard"]');
  await openConfig(page);
  await back(page);
  assert.deepEqual((await shownTasks(page)).map(t => t.name), ['Matemática', 'História do Brasil']);
  await ctx.close();
});

await test('recarregar a página e voltar para a etapa 1 mostra as tarefas salvas', async () => {
  const { ctx, page } = await openFast();
  await openConfig(page);
  await back(page);
  await row(page, 0).locator('.task-name-in').fill('Álgebra');
  await next(page);                                   // grava
  await page.reload();
  await waitForApp(page, 'ready');
  await openConfig(page);
  await back(page);
  assert.deepEqual((await shownTasks(page)).map(t => t.name), ['Álgebra', 'História']);
  await ctx.close();
});

// Os dois testes abaixo desenham as linhas pelo próprio "+ Nova tarefa" (que já
// redesenha a lista), para isolar a perda de edição do problema da etapa 1.
const addTaskBtn = page => page.click('#panel-1 button:has-text("+ Nova tarefa")');

await test('"+ Nova tarefa" não apaga o que estava sendo digitado nas outras linhas', async () => {
  const { ctx, page } = await openFast();
  await openConfig(page);
  await back(page);
  await addTaskBtn(page);                             // 3 linhas na tela
  await row(page, 0).locator('.task-name-in').fill('Geometria');
  await row(page, 1).locator('.inp-hours').fill('4.5');
  await addTaskBtn(page);
  const shown = await shownTasks(page);
  assert.equal(shown.length, 4);
  assert.equal(shown[0].name, 'Geometria');
  assert.equal(shown[1].hours, '4.5');
  await ctx.close();
});

await test('remover uma tarefa não apaga o que estava sendo digitado nas outras', async () => {
  const { ctx, page } = await openFast();
  await openConfig(page);
  await back(page);
  await addTaskBtn(page);                             // 3 linhas na tela
  await row(page, 1).locator('.task-name-in').fill('Geografia');
  await row(page, 0).locator('.del-btn').click();
  assert.deepEqual((await shownTasks(page)).map(t => t.name).slice(0, 1), ['Geografia']);
  assert.deepEqual((await readLs(page, 'sched_v2')).tasks.slice(0, 1).map(t => [t.id, t.name]), [['2', 'Geografia']]);
  await ctx.close();
});

await test('ir e voltar várias vezes não duplica nem apaga tarefas', async () => {
  const { ctx, page } = await openFast();
  await openConfig(page);
  for (let i = 0; i < 3; i++) { await back(page); await next(page); }
  await back(page);
  assert.equal(await rows(page).count(), 2);
  assert.deepEqual((await readLs(page, 'sched_v2')).tasks.map(t => t.id), ['1', '2']);
  await ctx.close();
});
