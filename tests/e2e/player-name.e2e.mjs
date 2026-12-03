// F3 — Editar o nome no cartão do jogador atualiza a saudação do Início na
// hora (antes só mudava depois de trocar de tela ou recarregar).
import assert from 'node:assert/strict';
import { open, readLs, waitForApp, test } from './harness.mjs';

const PLAYER = { name: 'Ana', playerClass: 'mago', level: 3, xp: 120, hasChosenClass: true };
const GREETING = '#inicio-greeting';

const greeting = (page) => page.locator(GREETING).innerText();

async function editName(page, value, key = 'Enter') {
  await page.click('#player-card .player-name');
  await page.fill('#player-card .player-name-input', value);
  await page.press('#player-card .player-name-input', key);
}

await test('salvar um nome novo atualiza a saudação na hora e persiste ao recarregar', async () => {
  const { ctx, page, errors } = await open({ storage: { theme: 'dark', sched_v2: { player: PLAYER } } });
  assert.match(await greeting(page), /, Ana$/);

  await editName(page, 'Beatriz');
  assert.match(await greeting(page), /, Beatriz$/, 'saudação atualizada sem trocar de tela');
  assert.equal(await page.locator('#player-card .player-name').innerText(), 'Beatriz');

  // só o nome mudou: classe, nível e XP continuam iguais
  const saved = (await readLs(page, 'sched_v2')).player;
  assert.deepEqual(
    [saved.name, saved.playerClass, saved.level, saved.xp, saved.hasChosenClass],
    ['Beatriz', 'mago', 3, 120, true],
  );

  await page.reload();
  await waitForApp(page, 'ready');
  assert.match(await greeting(page), /, Beatriz$/, 'nome continua depois de recarregar');
  assert.equal(await page.locator('#player-card .player-name').innerText(), 'Beatriz');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('cancelar com Esc ou deixar vazio não muda a saudação', async () => {
  const { ctx, page, errors } = await open({ storage: { theme: 'dark', sched_v2: { player: PLAYER } } });
  await editName(page, 'Carla', 'Escape');
  assert.match(await greeting(page), /, Ana$/);
  await editName(page, '   ');
  assert.match(await greeting(page), /, Ana$/);
  assert.equal((await readLs(page, 'sched_v2')).player.name, 'Ana');
  assert.deepEqual(errors, []);
  await ctx.close();
});
