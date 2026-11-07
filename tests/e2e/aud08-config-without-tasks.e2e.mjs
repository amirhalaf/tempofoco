// AUD-08 — Configurações não abria sem uma tarefa válida (e o tema ficava inacessível).
// As tarefas saíram do app, mas quem as tinha continua com elas salvas em sched_v2.
import assert from 'node:assert/strict';
import { open, readLs, test } from './harness.mjs';

const TASK = { id: '1', name: '', hours: 2, priority: 'alta', difficulty: 'alta', stages: ['leitura'], color: '#e85d75', taskStart: '', deadline: '' };
const PLAYER = { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true };

await test('com uma tarefa antiga inválida salva, Configurações abre, o tema funciona e a tarefa fica como estava', async () => {
  const { ctx, page, errors } = await open({ storage: { sched_v2: { player: PLAYER, tasks: [TASK] } } });
  page.setDefaultTimeout(5000);
  await page.click('#sidebar .nav-item[data-view="config"]');
  assert.ok(await page.locator('#config-view').isVisible(), 'tela de Configurações');
  assert.ok(await page.locator('input[name="cfg-theme"]').first().isVisible(), 'seletor de tema');
  assert.doesNotMatch(await page.textContent('#toast') ?? '', /Adicione pelo menos uma tarefa/);

  const other = (await page.getAttribute('html', 'data-theme')) === 'dark' ? 'light' : 'dark';
  await page.locator(`input[name="cfg-theme"][value="${other}"]`).check();
  assert.equal(await page.getAttribute('html', 'data-theme'), other);
  assert.deepEqual((await readLs(page, 'sched_v2')).tasks, [TASK]);
  assert.deepEqual(errors, []);
  await ctx.close();
});
