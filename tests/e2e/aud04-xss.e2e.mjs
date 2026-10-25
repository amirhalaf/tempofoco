// AUD-04 — XSS pelo nome do jogador na tela Perfil.
import assert from 'node:assert/strict';
import { open, readLs, test } from './harness.mjs';

const player = name => ({ sched_v2: { player: { name, playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true } } });

/** Abre o app e registra se algum script injetado chamou window.__pwn(). */
async function openWatching(storage) {
  const opened = await open({ storage });
  opened.fired = false;
  await opened.page.exposeFunction('__pwn', () => { opened.fired = true; });
  return opened;
}

async function openPerfil(page) {
  await page.click('#sidebar .nav-item[data-view="perfil"]');
  await page.waitForTimeout(300);
}

const perfilTitle = page => page.locator('#perfil-content .ctitle').first();

await test('nome digitado pela interface não executa script no Perfil', async () => {
  const opened = await openWatching(player('Ana'));
  const { ctx, page, errors } = opened;
  const payload = '<img src onerror=__pwn()>';
  await page.click('#player-card .player-name');
  await page.fill('#player-card .player-name-input', payload);
  await page.press('#player-card .player-name-input', 'Enter');
  await openPerfil(page);
  assert.equal(opened.fired, false, 'script do nome executou');
  assert.equal(await page.locator('#perfil-content img').count(), 0, 'img injetado no Perfil');
  assert.match(await perfilTitle(page).textContent(), new RegExp(payload.replace(/[()]/g, '\\$&')));
  assert.equal((await readLs(page, 'sched_v2')).player.name, payload, 'nome armazenado sem alteração');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('nome malicioso já salvo não executa script nem injeta HTML', async () => {
  const payload = '<img src=x onerror=__pwn()><b>x</b>';
  const opened = await openWatching(player(payload));
  const { ctx, page } = opened;
  assert.equal(await page.locator('#player-card .player-name').textContent(), payload, 'card do Início');
  await openPerfil(page);
  assert.equal(opened.fired, false, 'script do nome executou');
  assert.equal(await page.locator('#perfil-content img, #perfil-content .ctitle b').count(), 0, 'HTML injetado no Perfil');
  assert.ok((await perfilTitle(page).textContent()).includes(payload));
  await ctx.close();
});

await test('nome comum com caracteres especiais aparece literalmente e fica igual no armazenamento', async () => {
  const name = 'Ana <Bia> & Cia';
  const { ctx, page } = await openWatching(player('Ana'));
  await page.click('#player-card .player-name');
  await page.fill('#player-card .player-name-input', name);
  await page.press('#player-card .player-name-input', 'Enter');
  assert.equal(await page.locator('#player-card .player-name').textContent(), name, 'card');
  await openPerfil(page);
  assert.ok((await perfilTitle(page).textContent()).endsWith(` ${name}`), 'Perfil');
  assert.equal((await readLs(page, 'sched_v2')).player.name, name);
  // A saudação só é redesenhada ao carregar o Início (AUD-16, fora deste escopo):
  // confere depois de recarregar.
  await page.reload();
  await page.waitForFunction(() => typeof window.navTo === 'function');
  assert.ok((await page.textContent('#inicio-greeting')).endsWith(`, ${name}`), 'saudação');
  await ctx.close();
});
