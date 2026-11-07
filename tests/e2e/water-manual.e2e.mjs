// Lançamento manual de água: Início e Saúde ficam no DOM ao mesmo tempo, e o
// campo com id repetido fazia o valor digitado na Saúde ser ignorado sem aviso.
import assert from 'node:assert/strict';
import { open, readLs, test, waitForApp } from './harness.mjs';

const PLAYER = { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true };
const SURFACES = [
  ['Início', 'dashboard', '#inicio-water-card'],
  ['Saúde', 'saude', '#saude-water-card'],
];

const openApp = () => open({ storage: { sched_v2: { player: PLAYER } } });
const nav = (page, view) => page.click(`#sidebar .nav-item[data-view="${view}"]`);
const waterOnDisk = async page => ((await readLs(page, 'habit_water_v1'))?.logs ?? []).map(l => l.amount);
const pending = (page, card) => page.textContent(`${card} .wh-goal-pending`);

for (const [where, view, card] of SURFACES) {
  await test(`${where}: valor digitado grava, limpa o campo e continua salvo depois de recarregar`, async () => {
    const { ctx, page, errors } = await openApp();
    await nav(page, view);
    await page.fill(`${card} .wh-custom-input`, '300');
    await page.click(`${card} .wh-custom-btn`);

    assert.deepEqual(await waterOnDisk(page), [300]);
    assert.match(await pending(page, card), /faltam 1\.700 ml/);
    assert.equal(await page.inputValue(`${card} .wh-custom-input`), '');

    await page.reload();
    await waitForApp(page, 'ready');
    await nav(page, view);
    assert.deepEqual(await waterOnDisk(page), [300]);
    assert.match(await pending(page, card), /faltam 1\.700 ml/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await test(`${where}: Enter no campo também grava`, async () => {
    const { ctx, page, errors } = await openApp();
    await nav(page, view);
    await page.fill(`${card} .wh-custom-input`, '450');
    await page.press(`${card} .wh-custom-input`, 'Enter');
    assert.deepEqual(await waterOnDisk(page), [450]);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await test(`${where}: vazio, zero e negativo não gravam nada`, async () => {
    const { ctx, page, errors } = await openApp();
    await nav(page, view);
    for (const invalid of ['', '0', '-50']) {
      await page.fill(`${card} .wh-custom-input`, invalid);
      await page.click(`${card} .wh-custom-btn`);
      assert.deepEqual(await waterOnDisk(page), [], `gravou o valor inválido "${invalid}"`);
    }
    assert.match(await pending(page, card), /faltam 2\.000 ml/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await test(`${where}: botões de valor pronto seguem iguais e somam com o valor digitado`, async () => {
    const { ctx, page, errors } = await openApp();
    await nav(page, view);
    await page.locator(`${card} .wh-preset-btn`).nth(0).click();   // +250
    await page.fill(`${card} .wh-custom-input`, '300');
    await page.click(`${card} .wh-custom-btn`);
    assert.deepEqual(await waterOnDisk(page), [250, 300]);
    assert.match(await pending(page, card), /faltam 1\.450 ml/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

await test('valor digitado em uma tela aparece na outra, e cada cartão tem o próprio campo', async () => {
  const { ctx, page, errors } = await openApp();
  await nav(page, 'saude');
  const ids = await page.locator('.wh-custom-input').evaluateAll(els => els.map(el => el.id));
  assert.equal(new Set(ids).size, ids.length, `ids repetidos: ${ids}`);

  await page.fill('#saude-water-card .wh-custom-input', '300');
  await page.click('#saude-water-card .wh-custom-btn');
  await nav(page, 'dashboard');
  assert.match(await pending(page, '#inicio-water-card'), /faltam 1\.700 ml/);

  await page.fill('#inicio-water-card .wh-custom-input', '200');
  await page.click('#inicio-water-card .wh-custom-btn');
  await nav(page, 'saude');
  assert.match(await pending(page, '#saude-water-card'), /faltam 1\.500 ml/);
  assert.deepEqual(await waterOnDisk(page), [300, 200]);
  assert.deepEqual(errors, []);
  await ctx.close();
});
