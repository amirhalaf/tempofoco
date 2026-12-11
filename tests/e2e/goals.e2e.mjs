// Metas personalizadas: água por dia e livros por ano — botões prontos, valor
// livre, validação, e todas as telas acompanhando.
import assert from 'node:assert/strict';
import { open, readLs, waitForApp, test } from './harness.mjs';

const PLAYER = { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true };
const nav = (page, v) => page.click(`#sidebar .nav-item[data-view="${v}"]`);
const boot = (storage = {}, opts = {}) => open({ storage: { sched_v2: { player: PLAYER }, ...storage }, ...opts });
const toast = (page) => page.textContent('#toast');
const width = (page, sel) => page.$eval(sel, (e) => e.style.width);
const CARDS = { dashboard: '#inicio-water-card', saude: '#saude-water-card' };
async function saveWater(page, card) { await page.click(`${card} [onclick="waterSaveSettings()"]`); }

for (const [view, card] of Object.entries(CARDS)) {
  await test(`água (${view}): cada meta pronta e um valor livre são gravados, e a barra, as mensagens e as Missões acompanham`, async () => {
    const { ctx, page, errors } = await boot();
    await page.locator('#inicio-water-card .wh-preset-btn').nth(2).click();   // 1.000 ml
    await page.locator('#inicio-water-card .wh-preset-btn').nth(1).click();   // + 500
    for (const goal of [2000, 2500, 3000, 1750]) {
      await nav(page, view);
      await page.click(`${card} .wh-goal-edit`);
      if (goal === 1750) await page.fill(`${card}-goal`, '1750');
      else await page.click(`${card} .goal-preset[data-goal="${goal}"]`);
      assert.deepEqual(await page.locator(`${card} .goal-preset[aria-pressed="true"]`).evaluateAll((e) => e.map((x) => +x.dataset.goal)), goal === 1750 ? [] : [goal]);
      await saveWater(page, card);
      const txt = goal.toLocaleString('pt-BR');
      assert.equal((await readLs(page, 'habit_water_v1')).settings.goalAmount, goal);
      assert.match(await page.textContent(card), new RegExp(`1\\.500 / ${txt} ml`));
      assert.match(await page.textContent(`${card} .wh-goal-pending`), new RegExp(`faltam ${(goal - 1500).toLocaleString('pt-BR')} ml`));
      assert.equal(await width(page, `${card} .wh-progress-fill`), `${Math.round((1500 / goal) * 100)}%`);
      await nav(page, 'missoes');
      const m = page.locator('.msn-card[data-habit="water"]');
      assert.match(await m.textContent(), new RegExp(`1\\.500 / ${txt} ml`));
      for (const v of ['dashboard', 'saude']) { await nav(page, v); assert.match(await page.textContent(CARDS[v]), new RegExp(`Meta diária: ${txt} ml`)); }
    }
    // a meta vira 1.500: batida → a missão fica pronta
    await nav(page, view);
    await page.click(`${card} .wh-goal-edit`);
    await page.click(`${card} .goal-preset[data-goal="1500"]`);
    await saveWater(page, card);
    assert.ok(await page.isVisible(`${card} .wh-claim-btn`));
    await page.reload(); await waitForApp(page, 'ready');
    assert.match(await page.textContent(CARDS.dashboard), /1\.500 \/ 1\.500 ml/, 'continua depois de recarregar');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

await test('água: meta inválida é recusada com aviso, o formulário fica aberto e nada é gravado', async () => {
  const { ctx, page, errors } = await boot();
  await page.click('#inicio-water-card .tool-card-head-btn');
  for (const [v, msg] of [['', /Digite a meta/], ['2000.5', /número inteiro/], ['0', /entre 250 e 10\.000 ml/], ['-5', /entre 250/], ['249', /entre 250/], ['10001', /entre 250 e 10\.000/]]) {
    await page.fill('#inicio-water-card-goal', v);
    await saveWater(page, '#inicio-water-card');
    assert.match(await toast(page), msg, v);
    assert.equal(await page.getAttribute('#inicio-water-card-goal', 'aria-invalid'), 'true');
    assert.equal(await readLs(page, 'habit_water_v1'), null);
  }
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('água: formulário aberto no Início não grava o valor errado quando a meta é mudada em Saúde (defeito corrigido)', async () => {
  const { ctx, page, errors } = await boot();
  await page.click('#inicio-water-card .wh-goal-edit');
  await page.fill('#inicio-water-card-goal', '1500');       // aberto e abandonado
  await nav(page, 'saude');
  await page.click('#saude-water-card .wh-goal-edit');
  await page.fill('#saude-water-card-goal', '3000');
  await saveWater(page, '#saude-water-card');
  assert.equal((await readLs(page, 'habit_water_v1')).settings.goalAmount, 3000);
  await nav(page, 'dashboard');
  assert.equal(await page.locator('#inicio-water-card-goal').count(), 0, 'o formulário abandonado fechou');
  assert.match(await page.textContent('#inicio-water-card'), /Meta diária: 3\.000 ml/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('água: meta antiga fora dos limites continua valendo; mudar só "Hábito ativo" não a altera; XP e registros intactos', async () => {
  const logs = [{ id: 'l1', date: '2026-01-05', amount: 100, createdAt: '2026-01-05T15:00:00.000Z' }];
  const { ctx, page, errors } = await boot({ habit_water_v1: { logs, completedDates: ['2026-01-05'], streak: 0, bestStreak: 4, lastCompletedDate: '2026-01-05', settings: { goalAmount: 100, enabled: true } } });
  await nav(page, 'saude');
  await page.click('#saude-water-card .wh-goal-edit');
  await page.uncheck('#saude-water-card-enabled');
  await saveWater(page, '#saude-water-card');
  const h = await readLs(page, 'habit_water_v1');
  assert.deepEqual(h.settings, { goalAmount: 100, enabled: false });
  assert.deepEqual([h.logs, h.bestStreak, h.completedDates], [logs, 4, ['2026-01-05']]);
  assert.equal((await readLs(page, 'sched_v2')).player.xp, 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('água: aumentar a meta depois de concluir a missão não desfaz nem paga de novo', async () => {
  const { ctx, page, errors } = await boot();
  for (let i = 0; i < 2; i++) await page.locator('#inicio-water-card .wh-preset-btn').nth(2).click();
  await page.click('#inicio-water-card .wh-claim-btn');
  const p0 = (await readLs(page, 'sched_v2')).player;
  const hoje = async () => (await page.locator('.inicio-stat-card', { hasText: 'Hábitos hoje' }).locator('.inicio-stat-value').textContent());
  assert.equal(await hoje(), '1/4');
  await page.click('#inicio-water-card .wh-goal-edit');
  await page.click('#inicio-water-card .goal-preset[data-goal="3000"]');
  await saveWater(page, '#inicio-water-card');
  assert.match(await page.textContent('#inicio-water-card'), /Missão concluída hoje/);
  assert.equal(await hoje(), '1/4', 'o hábito concluído continua contando');
  assert.equal(await page.locator('#inicio-water-card .wh-claim-btn').count(), 0);
  assert.deepEqual((await readLs(page, 'sched_v2')).player, p0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('livros: cada meta pronta e um valor livre são gravados, e Biblioteca, Perfil e Missões acompanham', async () => {
  const year = new Date().getFullYear();
  const done = { id: 'b1', title: 'Duna', totalPages: 100, pagesRead: 100, status: 'done', completedAt: `${year}-01-02T15:00:00.000Z`, xpBonusClaimed: true };
  const { ctx, page, errors } = await boot({ biblioteca_v1: { books: [done], annualGoal: 12, goalBooksByYear: { [year]: ['b1'] } } });
  for (const goal of [6, 20, 24, 30, 12, 17, 1]) {
    await nav(page, 'biblioteca');
    await page.click('[onclick="bibOpenAnnualEdit()"]');
    if ([17, 1].includes(goal)) await page.fill('#bib-annual-goal', String(goal));
    else await page.click(`.goal-preset[data-goal-for="bib-annual-goal"][data-goal="${goal}"]`);
    await page.click('[onclick="bibSaveAnnualGoal()"]');
    const d = await readLs(page, 'biblioteca_v1');
    assert.equal(d.annualGoal, goal);
    assert.deepEqual(d.goalBooksByYear, { [year]: ['b1'] });
    assert.deepEqual([d.books[0].id, d.books[0].status], ['b1', 'done']);
    const card = page.locator('.bib-summary-card', { hasText: 'Meta Anual' });
    assert.match(await card.textContent(), new RegExp(`${goal} ${goal === 1 ? 'livro' : 'livros'} em ${year}[\\s\\S]*1 / ${goal} concluídos`));
    assert.equal(await card.locator('.wh-progress-fill').evaluate((e) => e.style.width), `${Math.round(100 / goal)}%`);
    await nav(page, 'perfil');
    assert.match(await page.textContent('#perfil-content'), new RegExp(`1 / ${goal} livros`));
    await nav(page, 'missoes');
    assert.match(await page.textContent('#missions-content'), new RegExp(`Ler ${goal} ${goal === 1 ? 'livro' : 'livros'} em ${year}`));
  }
  await page.reload(); await waitForApp(page, 'ready');
  await nav(page, 'perfil');
  assert.match(await page.textContent('#perfil-content'), /1 \/ 1 livros/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('livros: meta inválida é recusada com aviso, o formulário fica aberto e a meta não muda', async () => {
  const { ctx, page, errors } = await boot({ biblioteca_v1: { books: [], annualGoal: 24 } });
  const raw = await page.evaluate(() => localStorage.getItem('biblioteca_v1'));
  await nav(page, 'biblioteca');
  await page.click('[onclick="bibOpenAnnualEdit()"]');
  for (const [v, msg] of [['', /Digite a meta/], ['2.5', /número inteiro/], ['0', /entre 1 e 999 livros/], ['1000', /entre 1 e 999/]]) {
    await page.fill('#bib-annual-goal', v);
    await page.click('[onclick="bibSaveAnnualGoal()"]');
    assert.match(await toast(page), msg, v);
    assert.ok(await page.isVisible('#bib-annual-goal'));
  }
  assert.equal(await page.evaluate(() => localStorage.getItem('biblioteca_v1')), raw);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('metas: os formulários cabem no celular, sem rolagem lateral', async () => {
  const { ctx, page, errors } = await boot({}, { viewport: { width: 360, height: 740 } });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  await page.click('#inicio-water-card .wh-goal-edit');
  assert.ok(await fits(), 'água');
  await page.click('#menu-toggle'); await nav(page, 'biblioteca');
  await page.click('[onclick="bibOpenAnnualEdit()"]');
  assert.ok(await fits(), 'livros');
  await page.click('#menu-toggle'); await nav(page, 'treino');
  assert.ok(await fits(), 'treino');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Treino: substitui Musculação no menu e no Início; fichas, treinos e exercícios antigos ficam guardados byte a byte', async () => {
  const old = {
    musculacao_fichas_v1: { plans: [{ id: 'p1', name: 'Treino A', exercises: [{ exerciseId: 'seed-supino-reto', targetSets: 3, targetReps: 10 }], createdAt: '2026-01-01T12:00:00.000Z', updatedAt: '2026-01-01T12:00:00.000Z' }] },
    musculacao_exercicios_v1: { custom: [] },
    musculacao_sessoes_v1: { sessions: [] },
  };
  const { ctx, page, errors } = await boot(old);
  const raw = () => page.evaluate((ks) => ks.map((k) => localStorage.getItem(k)), Object.keys(old));
  const before = await raw();
  assert.equal(await page.getByText('Musculação').count(), 0);
  assert.equal(await page.locator('[onclick*="musculacao"]').count(), 0);
  await page.click('.inicio-nav-card[data-path-key="treino"]');
  assert.equal(await page.getAttribute('#sidebar .nav-item[data-view="treino"]', 'aria-current'), 'page');
  // Academia: registro, ofensiva, XP e missão
  await page.click('#treino-academia-card .wh-claim-btn');
  assert.match(await page.textContent('#treino-academia-card'), /Missão concluída hoje/);
  assert.equal((await readLs(page, 'sched_v2')).player.xp, 20);
  await nav(page, 'missoes');
  assert.match(await page.textContent('.msn-card[data-habit="academia"]'), /Missão concluída hoje/);
  // Academia desligada some do Treino; o Cardio fica
  await nav(page, 'config');
  await page.uncheck('#cfg-academia-enabled');
  await nav(page, 'treino');
  assert.equal(await page.isVisible('#treino-academia-card'), false);
  assert.ok(await page.isVisible('#treino-cardio'));
  assert.deepEqual(await raw(), before);
  assert.deepEqual(errors, []);
  await ctx.close();
});
