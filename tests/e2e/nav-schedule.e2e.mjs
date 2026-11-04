// "Ver cronograma" em Configurações — caminho de volta a um cronograma já gerado
// sem regenerar (o item "Cronograma" saiu da barra lateral no commit 94da4e3).
import assert from 'node:assert/strict';
import { open, readLs, test, totalXp, waitForApp } from './harness.mjs';

const TASK = { id: '1', name: 'Matemática', hours: 2, priority: 'alta', difficulty: 'alta', stages: ['leitura', 'revisao'], color: '#e85d75', taskStart: '', deadline: '' };
const BASE = {
  sched_v2: {
    tasks: [TASK],
    cfg: { start: '2026-10-24', exam: '2026-10-30', sessionMins: 25, breakMins: 5, usePomodoro: true },
    player: { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true },
  },
};
const CLOCK = '2026-10-24T10:00:00-03:00';
const VIEW_BTN = '#wiz-existing-sched button:has-text("Ver cronograma")';

const allSessions = s => s.schedule.flatMap(d => d.sessions);

async function reload(page) {
  await page.reload();
  await waitForApp(page, 'ready');
}

async function openConfig(page, mobile) {
  if (mobile) await page.click('#menu-toggle');
  await page.click('#sidebar .nav-item[data-view="config"]');
  await page.click('#config-open-wizard');
}

/** Gera pela UI, conclui a 1ª sessão pelo botão e devolve o que foi gravado. */
async function generateAndComplete(page, mobile = false) {
  await openConfig(page, mobile);
  await page.click('button:has-text("Gerar Cronograma")');
  await page.locator('#sched-view .tick-btn').first().click();
  const saved = await readLs(page, 'sched_v2');
  const doneId = Object.keys(saved.completions).find(id => saved.completions[id] === 'done');
  assert.ok(doneId, 'a sessão concluída foi gravada');
  return { saved, doneId };
}

for (const [label, viewport, mobile] of [['desktop', { width: 1280, height: 900 }, false], ['mobile 390px', { width: 390, height: 844 }, true]]) {
  await test(`${label}: após recarregar, "Ver cronograma" abre o cronograma existente sem alterar nada`, async () => {
    const { ctx, page, errors } = await open({ storage: BASE, clock: CLOCK, viewport });
    const { saved, doneId } = await generateAndComplete(page, mobile);

    await reload(page);
    await openConfig(page, mobile);
    await page.click(VIEW_BTN, { timeout: 3000 });

    assert.ok(await page.locator('#sched-view').isVisible(), 'cronograma visível');
    assert.ok(await page.locator('#wizard').isHidden(), 'assistente escondido');
    // a sessão continua concluída na tela
    assert.match(await page.getAttribute(`#ses-${doneId} .tick-btn`, 'class'), /ticked/);
    // nada mudou no que está gravado: sessões, conclusões, XP, datas
    const after = await readLs(page, 'sched_v2');
    assert.deepEqual(after.schedule, saved.schedule);
    assert.deepEqual(after.completions, saved.completions);
    assert.equal(totalXp(after.player), totalXp(saved.player));
    assert.ok(totalXp(after.player) > 0, 'o XP da conclusão está lá');
    // mesma quantidade de sessões na tela e no disco, sem reposições
    assert.equal(await page.locator('#sched-view .session[id^="ses-"]').count(), allSessions(saved).length);
    assert.equal(allSessions(after).filter(s => s.rescheduled).length, 0);
    assert.equal(await page.locator('#sched-view .rescheduled-s').count(), 0);
    // menu lateral: sem item "Cronograma", Configurações marcado como ativo
    assert.equal(await page.locator('#sidebar .nav-item[data-view="cronograma"]').count(), 0);
    assert.equal(await page.getAttribute('#sidebar .nav-item[data-view="config"]', 'aria-current'), 'page');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

await test('"Ver cronograma" não aparece quando não existe cronograma (perfil com tarefa, sem gerar)', async () => {
  const { ctx, page, errors } = await open({ storage: BASE, clock: CLOCK });
  await openConfig(page);
  assert.ok(await page.locator('#wizard').isVisible());
  assert.equal(await page.locator(VIEW_BTN).isVisible(), false);
  // fluxo atual intacto: Voltar/Próximo e gerar continuam funcionando
  await page.click('button:has-text("← Voltar")');
  await page.click('button:has-text("Próximo →")');
  assert.equal(await page.locator(VIEW_BTN).isVisible(), false);
  await page.click('button:has-text("Gerar Cronograma")');
  assert.ok(await page.locator('#sched-view').isVisible());
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('"Ver cronograma" não aparece em perfil vazio', async () => {
  const { ctx, page } = await open({ clock: CLOCK, storage: { sched_v2: { player: BASE.sched_v2.player } } });
  await openConfig(page);
  assert.equal(await page.locator(VIEW_BTN).isVisible(), false);
  await ctx.close();
});

await test('com cronograma existente, "Gerar Cronograma" continua pedindo confirmação antes de substituir', async () => {
  const { ctx, page } = await open({ storage: BASE, clock: CLOCK });
  const { saved } = await generateAndComplete(page);
  await reload(page);
  await openConfig(page);
  await page.click('button:has-text("Gerar Cronograma")');
  assert.ok(await page.locator('#confirm-modal').isVisible());
  await page.click('#confirm-modal button:has-text("Cancelar")');
  const after = await readLs(page, 'sched_v2');
  assert.deepEqual(after.completions, saved.completions);
  await page.click(VIEW_BTN, { timeout: 3000 });
  assert.ok(await page.locator('#sched-view').isVisible());
  await ctx.close();
});
