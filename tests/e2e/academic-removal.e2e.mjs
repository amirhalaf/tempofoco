// O sistema acadêmico saiu da interface: nada leva a ele, e quem tinha dados dele
// abre o app normalmente, com esses dados intactos.
import assert from 'node:assert/strict';
import { finishOnboarding, open, readLs, test, waitForApp } from './harness.mjs';

const PLAYER = { name: 'Ana', playerClass: 'mago', level: 7, xp: 42, hasChosenClass: true };
const VIEWS = {
  dashboard: '#inicio-view', calendario: '#calendar-view', missoes: '#missions-view', saude: '#saude-view',
  biblioteca: '#biblioteca-view', musculacao: '#musculacao-view', perfil: '#perfil-view',
  anotacoes: '#notes-view', config: '#config-view',
};
const REMOVED_ELEMENTS = '#wizard, #sched-view, #sched-aside, #aside-tab, #confirm-modal, .steps, #config-open-wizard';
const REMOVED_HANDLERS = [
  'goStep', 'openSchedule', 'editSched', 'addTask', 'removeTask', 'toggleStage', 'updateSesDur', 'togglePomodoro',
  'generate', 'doGenerate', 'closeModal', 'collapseAll', 'expandAll', 'toggleDay', 'rescheduleAll', 'toggleSession',
  'rescheduleSession', 'startPomodoro', 'stopPomodoro', 'toggleAside',
];
const legacy = {
  player: PLAYER,
  tasks: [{ id: '1', name: 'Artes', hours: 1, priority: 'alta', difficulty: 'alta', stages: ['leitura'], color: '#e85d75', taskStart: '', deadline: '' }],
  routine: [{ id: '2', name: 'Aula' }],
  cfg: { start: '2026-11-01', exam: '2026-11-20', sessionMins: 25, breakMins: 5, usePomodoro: true },
  schedule: [{ date: '2026-11-04', dayName: 'Qua', sessions: [{ id: '6', taskId: '1', xpKey: '1#0', stage: 'leitura', name: 'Artes', start: '08:00', end: '08:25', sessionMins: 25, energy: 'alta', color: '#e85d75' }] }],
  completions: { 6: 'done' },
  schedGenerated: true,
  currentStep: 2,
};

const nav = (page, view) => page.click(`#sidebar .nav-item[data-view="${view}"]`);

async function assertNoAcademicUi(page) {
  assert.equal(await page.locator(REMOVED_ELEMENTS).count(), 0, 'elemento do sistema antigo na página');
  for (const [view, selector] of Object.entries(VIEWS)) {
    await nav(page, view);
    assert.equal(await page.isVisible(selector), true, `${view} não abriu`);
    assert.doesNotMatch(await page.innerText('body'), /Cronograma|Matemática|Gerar|Pomodoro/, `resto do sistema antigo em ${view}`);
  }
}

await test('perfil novo: nada acadêmico é criado nem mostrado', async () => {
  const { ctx, page, errors } = await open({ storage: { sched_v2: { player: PLAYER } } });
  assert.deepEqual(await readLs(page, 'sched_v2'), { player: PLAYER }, 'o boot criou dados acadêmicos');
  await assertNoAcademicUi(page);
  assert.deepEqual(await page.evaluate(names => names.filter(n => n in window), REMOVED_HANDLERS), [], 'handler antigo ainda exposto');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('perfil sem nada salvo: escolher a classe grava só o jogador', async () => {
  const { ctx, page, errors } = await open();
  await finishOnboarding(page, { playerClass: 'arqueiro' });   // O2: primeiro acesso = onboarding
  await page.reload();
  await waitForApp(page, 'ready');
  const saved = await readLs(page, 'sched_v2');
  assert.deepEqual(Object.keys(saved), ['player']);
  assert.equal(saved.player.playerClass, 'arqueiro');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('quem tinha cronograma: o app abre, nada leva a ele, e o boot não mexe nos dados', async () => {
  const { ctx, page, errors } = await open({ storage: { sched_v2: legacy } });
  assert.equal(await page.evaluate(() => localStorage.getItem('sched_v2')), JSON.stringify(legacy), 'o boot reescreveu sched_v2');
  await assertNoAcademicUi(page);
  await page.reload();
  await waitForApp(page, 'ready');
  assert.equal(await page.evaluate(() => localStorage.getItem('sched_v2')), JSON.stringify(legacy), 'navegar reescreveu sched_v2');
  assert.deepEqual(errors, []);
  await ctx.close();
});

for (const [source, taskId, bookId] of [['sched_v2', '3000', '1200'], ['biblioteca_v1', '900', '3000']]) {
  await test(`Regra #11: registro novo nunca reusa o maior ID, guardado em ${source}`, async () => {
    const { ctx, page, errors } = await open({ storage: {
      sched_v2: { ...legacy, tasks: [{ ...legacy.tasks[0], id: taskId }] },
      biblioteca_v1: { books: [{ id: bookId, title: 'Duna', totalPages: 600, pagesRead: 100, status: 'reading' }] },
    } });
    await page.locator('#inicio-water-card .wh-preset-btn').first().click();
    const [log] = (await readLs(page, 'habit_water_v1')).logs;
    // Etapa 4: registro novo recebe UUID v4 (newId) em vez de "maior id + 1".
    // A garantia continua a mesma — nunca reusar um id existente — e é
    // conferida direto: o id novo não aparece em nenhuma outra chave.
    assert.match(log.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const others = await page.evaluate(() => Object.keys(localStorage).filter(k => k !== 'habit_water_v1').map(k => localStorage.getItem(k)).join('\n'));
    assert.ok(!others.includes(log.id), `id ${log.id} colide com um registro existente`);
    assert.ok(![taskId, bookId].includes(log.id));
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}
