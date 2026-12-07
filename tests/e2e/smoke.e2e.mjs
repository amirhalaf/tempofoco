import assert from 'node:assert/strict';
import { finishOnboarding, open, test } from './harness.mjs';

await test('app abre num perfil vazio sem erros de JavaScript', async () => {
  const { ctx, page, errors } = await open();
  assert.ok(await page.locator('#sidebar').isVisible());
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('menu lateral troca de tela pelo clique', async () => {
  const { ctx, page, errors } = await open();
  await finishOnboarding(page);   // perfil vazio: o onboarding (O2) cobre a tela, inclusive o menu
  await page.click('#sidebar .nav-item:has-text("Configurações")');
  assert.ok(await page.locator('#config-view').isVisible());
  assert.deepEqual(errors, []);
  await ctx.close();
});
