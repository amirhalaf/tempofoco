// F2 — Seletor de classe: na troca dá para desistir (Cancelar, Esc, clique fora)
// sem mudar a classe. A primeira escolha, obrigatória, passou para o
// onboarding (O2, tests/e2e/onboarding.e2e.mjs).
import assert from 'node:assert/strict';
import { finishOnboarding, open, readLs, test } from './harness.mjs';

const PLAYER = { sched_v2: { player: { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true } } };
const MODAL = '#class-picker-modal';
const CANCEL = '#class-picker-cancel';

// Canto inferior direito do fundo escurecido, fora do cartão (o canto superior
// esquerdo é coberto pela barra lateral no desktop).
const clickOutside = async (page) => {
  const vp = page.viewportSize();
  await page.mouse.click(vp.width - 5, vp.height - 5);
};

// O2: a primeira escolha agora é feita no onboarding (introdução → caminho →
// classe), que continua obrigatório; este seletor fica só para a troca.
await test('primeira escolha: vem pelo onboarding obrigatório (Esc e clique fora não fecham); o seletor não abre', async () => {
  const { ctx, page, errors } = await open({ storage: { theme: 'dark' } });
  const modal = page.locator(MODAL);
  const onboarding = page.locator('#onboarding-modal');
  assert.equal(await modal.isVisible(), false, 'o seletor não abre no primeiro acesso');
  assert.ok(await onboarding.isVisible(), 'o onboarding abre sozinho para quem não tem classe');
  await page.keyboard.press('Escape');
  assert.ok(await onboarding.isVisible(), 'Esc não fecha');
  await clickOutside(page);
  assert.ok(await onboarding.isVisible(), 'clique fora não fecha');
  await finishOnboarding(page, { playerClass: 'guerreiro' });
  assert.equal(await onboarding.isVisible(), false);
  assert.equal(await modal.isVisible(), false);
  assert.equal((await readLs(page, 'sched_v2')).player.playerClass, 'guerreiro');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('troca de classe: Cancelar, Esc e clique fora fecham sem mudar a classe', async () => {
  const { ctx, page, errors } = await open({ storage: { theme: 'dark', ...PLAYER } });
  const modal = page.locator(MODAL);
  const trocar = page.getByRole('button', { name: /Trocar classe/ }).first();
  assert.equal(await modal.isVisible(), false, 'quem já tem classe não vê o seletor no início');

  await trocar.click();
  assert.ok(await modal.isVisible());
  await page.click(CANCEL);
  assert.equal(await modal.isVisible(), false, 'Cancelar fecha');

  await trocar.click();
  await page.keyboard.press('Escape');
  assert.equal(await modal.isVisible(), false, 'Esc fecha');

  await trocar.click();
  await page.click(`${MODAL} h3`);
  assert.ok(await modal.isVisible(), 'clique dentro do cartão não fecha');
  await clickOutside(page);
  assert.equal(await modal.isVisible(), false, 'clique fora fecha');

  assert.equal((await readLs(page, 'sched_v2')).player.playerClass, 'mago', 'classe não mudou');
  assert.equal(await page.locator('#sidebar .class-emblem').first().getAttribute('aria-label'), 'Classe: Mago');

  // e trocar de verdade continua funcionando
  await trocar.click();
  await page.click(`${MODAL} .class-option:has-text("Arqueiro")`);
  assert.equal(await modal.isVisible(), false);
  assert.equal((await readLs(page, 'sched_v2')).player.playerClass, 'arqueiro');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('depois da primeira escolha, a troca já oferece Cancelar', async () => {
  const { ctx, page, errors } = await open({ storage: { theme: 'dark' } });
  await finishOnboarding(page, { playerClass: 'mago' });
  await page.getByRole('button', { name: /Trocar classe/ }).first().click();
  assert.ok(await page.locator(CANCEL).isVisible(), 'Cancelar aparece na troca');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator(MODAL).isVisible(), false);
  assert.equal((await readLs(page, 'sched_v2')).player.playerClass, 'mago');
  assert.deepEqual(errors, []);
  await ctx.close();
});
