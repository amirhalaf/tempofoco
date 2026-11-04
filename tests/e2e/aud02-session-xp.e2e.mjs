// AUD-02 — XP de sessão repetível e reposições duplicadas.
import assert from 'node:assert/strict';
import { open, readLs, test, totalXp } from './harness.mjs';
import { generateSchedule } from '../../domain/services/scheduleGenerator.js';
import { XP_CONFIG } from '../../shared/constants.js';

const TASK = { id: '1', name: 'Matemática', hours: 1, priority: 'alta', difficulty: 'alta', stages: ['leitura', 'revisao'], color: '#e85d75', taskStart: '', deadline: '' };
const CFG = { start: '2026-10-24', exam: '2026-10-28', sessionMins: 25, breakMins: 5, usePomodoro: true };
const PLAYER = { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true };
const CLOCK = '2026-10-24T10:00:00-03:00';
const BASE = { sched_v2: { tasks: [TASK], cfg: CFG, player: PLAYER } };
const BONUS = XP_CONFIG.POMODORO_BONUS;
const ALREADY = 'o XP desta etapa já tinha sido recebido';

const sessionsOf = s => s.schedule.flatMap(d => d.sessions);
const stageXp = s => XP_CONFIG.STAGE[s.stage];
const disk = page => readLs(page, 'sched_v2');
const xpOnDisk = async page => totalXp((await disk(page)).player);

async function generateFromConfig(page, { replace = false } = {}) {
  await page.click('#sidebar .nav-item[data-view="config"]');
  await page.click('#config-open-wizard');
  await page.click('button:has-text("Gerar Cronograma")');
  if (replace) await page.click('#confirm-modal button:has-text("Sim, gerar novo")');
  await page.locator('#sched-view').waitFor();
}

// dias futuros começam recolhidos: abre o cartão do dia, como o usuário faria
async function reveal(page, id) {
  if (!(await page.locator(`#ses-${id}`).isVisible())) {
    await page.locator('.day-card', { has: page.locator(`#ses-${id}`) }).locator('.day-head').click();
  }
}

async function tick(page, id) {
  await reveal(page, id);
  await page.locator(`#ses-${id} .tick-btn`).click();
}

async function completeAllFromUi(page) {
  for (const s of sessionsOf(await disk(page))) {
    const state = (await disk(page)).completions[s.id];
    if (state === 'done') continue;
    if (state === 'missed') await tick(page, s.id);  // missed → pending
    await tick(page, s.id);
  }
}

async function startTimerAndFinish(page, id) {
  await reveal(page, id);
  await page.locator(`#tbtn-${id}`).click();
  await page.clock.runFor((CFG.sessionMins * 60 + 2) * 1000);
}

const toast = page => page.textContent('#toast');

await test('múltiplos cliques no botão: XP da etapa pago uma vez só e aviso de XP já recebido', async () => {
  const { ctx, page, errors } = await open({ storage: BASE, clock: CLOCK });
  await generateFromConfig(page);
  const s = sessionsOf(await disk(page))[0];
  await tick(page, s.id);                       // done
  assert.equal(await xpOnDisk(page), stageXp(s));
  await tick(page, s.id); await tick(page, s.id); await tick(page, s.id); // missed → pending → done
  assert.equal(await xpOnDisk(page), stageXp(s));
  assert.match(await toast(page), new RegExp(ALREADY));
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('reposição: no máximo uma por sessão, e concluí-la não paga de novo', async () => {
  const { ctx, page } = await open({ storage: BASE, clock: CLOCK });
  await generateFromConfig(page);
  const s = sessionsOf(await disk(page))[0];
  await tick(page, s.id); await tick(page, s.id);          // done → missed (reposição)
  await tick(page, s.id); await tick(page, s.id); await tick(page, s.id); // → missed de novo
  let reps = sessionsOf(await disk(page)).filter(x => x.reschedFromId === s.id);
  assert.equal(reps.length, 1, 'uma reposição só');
  assert.equal(await page.locator(`#ses-${s.id} .resched-btn`).count(), 0, 'sem "Tentar novamente" quando já há reposição');
  await tick(page, reps[0].id);
  assert.equal(await xpOnDisk(page), stageXp(s));
  assert.match(await toast(page), new RegExp(ALREADY));
  await ctx.close();
});

await test('timer → botão: timer paga base + bônus; botão depois não repaga', async () => {
  const { ctx, page } = await open({ storage: BASE, clock: CLOCK });
  await generateFromConfig(page);
  const s = sessionsOf(await disk(page))[0];
  await startTimerAndFinish(page, s.id);
  assert.equal((await disk(page)).completions[s.id], 'done');
  assert.equal(await xpOnDisk(page), stageXp(s) + BONUS);
  await tick(page, s.id); await tick(page, s.id); await tick(page, s.id);
  assert.equal(await xpOnDisk(page), stageXp(s) + BONUS);
  await ctx.close();
});

await test('botão → timer: botão paga a base; timer na sessão concluída paga só o bônus', async () => {
  const { ctx, page } = await open({ storage: BASE, clock: CLOCK });
  await generateFromConfig(page);
  const s = sessionsOf(await disk(page))[0];
  await tick(page, s.id);
  await startTimerAndFinish(page, s.id);
  assert.equal(await xpOnDisk(page), stageXp(s) + BONUS);
  await startTimerAndFinish(page, s.id);
  assert.equal(await xpOnDisk(page), stageXp(s) + BONUS);
  await ctx.close();
});

await test('regenerar o cronograma e concluir tudo de novo não repaga XP', async () => {
  const { ctx, page } = await open({ storage: BASE, clock: CLOCK });
  await generateFromConfig(page);
  await completeAllFromUi(page);
  const xp = await xpOnDisk(page);
  assert.ok(xp > 0);
  await generateFromConfig(page, { replace: true });
  assert.deepEqual((await disk(page)).completions, {});
  await completeAllFromUi(page);
  assert.equal(await xpOnDisk(page), xp);
  await ctx.close();
});

await test('falha ao gravar: a conclusão não aparece salva, o XP não muda na tela e nada vai pro disco', async () => {
  const { ctx, page } = await open({
    storage: BASE, clock: CLOCK,
    // simula armazenamento cheio só para sched_v2 enquanto __failSched estiver ligado
    initScript: () => {
      const orig = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (k === 'sched_v2' && window.__failSched) throw new DOMException('cheio', 'QuotaExceededError');
        return orig.call(this, k, v);
      };
    },
  });
  await generateFromConfig(page);
  const [s, s2] = sessionsOf(await disk(page));
  await page.evaluate(() => { window.__failSched = true; });

  await tick(page, s.id);
  assert.doesNotMatch(await page.getAttribute(`#ses-${s.id} .tick-btn`, 'class'), /ticked/, 'botão não ficou "Feito"');
  assert.match(await toast(page), /salvar/i);
  await startTimerAndFinish(page, s2.id);
  assert.doesNotMatch(await page.getAttribute(`#ses-${s2.id} .tick-btn`, 'class'), /ticked/, 'timer não marcou "Feito"');
  assert.deepEqual((await disk(page)).completions, {});
  await page.click('#sidebar .nav-item[data-view="dashboard"]');
  assert.match(await page.textContent('#player-card .player-xp-label'), /^0\s/, 'XP na tela continua 0');

  // armazenamento volta: concluir agora paga uma vez e grava tudo junto
  await page.evaluate(() => { window.__failSched = false; });
  await page.click('#sidebar .nav-item[data-view="config"]');
  await page.click('#config-open-wizard');
  await page.click('#wiz-existing-sched button');
  await tick(page, s.id);
  const after = await disk(page);
  assert.equal(after.completions[s.id], 'done');
  assert.equal(totalXp(after.player), stageXp(s));
  assert.ok(Object.values(after.xpAwarded).some(e => e.base));
  await ctx.close();
});

// Cronograma no formato antigo (sem xpKey nem xpAwarded), gerado pelo próprio domínio.
function legacySeed() {
  const cfg = { ...CFG, start: '2026-10-26', exam: '2026-10-29' };
  const schedule = generateSchedule({ tasks: [TASK], routine: [], energy: [], cfg });
  for (const d of schedule) d.sessions = d.sessions.map(({ xpKey, unitIndex, ...rest }) => rest);
  const all = schedule.flatMap(d => d.sessions);
  const completions = { [all[0].id]: 'done', [all[1].id]: 'missed' };
  return { seed: { sched_v2: { tasks: [TASK], cfg, player: { ...PLAYER, xp: 30 }, schedule, completions, schedGenerated: true } }, all, paid: [all[0], all[1]] };
}

await test('dados antigos: concluídas/perdidas contam como pagas; regenerar paga só o que faltava', async () => {
  const { seed, all, paid } = legacySeed();
  const { ctx, page, errors } = await open({ storage: seed, clock: CLOCK });
  const migrated = await disk(page);
  assert.equal(Object.keys(migrated.xpAwarded ?? {}).length, 2, 'registro criado a partir das 2 sessões antigas');
  assert.equal(totalXp(migrated.player), 30, 'migração não mexe no XP');

  await generateFromConfig(page, { replace: true });
  await completeAllFromUi(page);
  const owed = all.reduce((sum, s) => sum + stageXp(s), 0) - paid.reduce((sum, s) => sum + stageXp(s), 0);
  assert.equal(await xpOnDisk(page), 30 + owed);
  assert.deepEqual(errors, []);
  await ctx.close();
});
