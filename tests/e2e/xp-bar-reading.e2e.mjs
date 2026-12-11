// Barra de XP (acompanha o número no Início e aparece no Perfil) e registro de
// páginas só com livro em leitura.
import assert from 'node:assert/strict';
import { open, readLs, waitForApp, test } from './harness.mjs';

const PLAYER = { name: 'Ana', playerClass: 'mago', level: 2, xp: 50, hasChosenClass: true };
const book = (o = {}) => ({ id: 'b1', title: 'Duna', totalPages: 100, pagesRead: 10, status: 'reading', ...o });
const nav = (page, v) => page.click(`#sidebar .nav-item[data-view="${v}"]`);
const boot = (storage = {}) => open({ storage: { sched_v2: { player: PLAYER }, ...storage } });

/** Largura declarada, cor pintada e fração realmente desenhada da barra. */
const bar = (page, root) => page.evaluate((sel) => {
  const f = document.querySelector(`${sel} .player-xp-fill`);
  return { width: f.style.width, bg: getComputedStyle(f).backgroundColor + getComputedStyle(f).backgroundImage };
}, root);
const painted = (b) => assert.ok(!/^rgba\(0, 0, 0, 0\)none$/.test(b.bg), `barra transparente: ${b.bg}`);

await test('barra de XP: aparece com cor e o mesmo valor no Início e no Perfil, para cada classe', async () => {
  for (const playerClass of ['mago', 'guerreiro', 'arqueiro']) {
    const { ctx, page, errors } = await boot({ sched_v2: { player: { ...PLAYER, playerClass } } });
    const home = await bar(page, '#player-card');
    await nav(page, 'perfil');
    const prof = await bar(page, '#perfil-content');
    for (const b of [home, prof]) { painted(b); assert.equal(b.width, '25%', '50 de 200 XP'); }
    assert.equal(prof.bg, home.bg, `${playerClass}: a mesma cor nas duas telas`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

await test('barra de XP: acompanha o XP ganho com água na hora, inclusive ao subir de nível', async () => {
  const { ctx, page, errors } = await boot({ sched_v2: { player: { ...PLAYER, xp: 180 } } });
  const step = async (clicks) => {
    for (let i = 0; i < clicks; i++) await page.locator('#inicio-water-card .wh-preset-btn').nth(1).click();   // +500 ml
    const p = (await readLs(page, 'sched_v2')).player;
    assert.equal((await bar(page, '#player-card')).width, `${Math.round((p.xp / (p.level * 100)) * 100)}%`);
    assert.match((await page.textContent('#player-card .player-xp-label')).replace(/\s/g, ''), new RegExp(`^${p.xp}/${p.level * 100}XP$`));
    assert.match((await page.textContent('#inicio-stats-row')).replace(/\s/g, ''), new RegExp(`${p.xp}/${p.level * 100}XP`));
    return p;
  };
  assert.deepEqual(((p) => [p.level, p.xp])(await step(1)), [2, 190]);
  assert.deepEqual(((p) => [p.level, p.xp])(await step(1)), [3, 0], 'subiu de nível: a barra zera');
  assert.deepEqual(((p) => [p.level, p.xp])(await step(2)), [3, 20]);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('barra de XP: registrar água não interrompe a edição do nome (o valor digitado é salvo)', async () => {
  const { ctx, page, errors } = await boot();
  await page.click('#player-card .player-name');
  await page.fill('#player-card .player-name-input', 'Bia');
  await page.locator('#inicio-water-card .wh-preset-btn').first().click();
  assert.equal((await readLs(page, 'sched_v2')).player.name, 'Bia');
  assert.deepEqual(errors, []);
  await ctx.close();
});

for (const [what, books] of [
  ['sem nenhum livro', []],
  ['só com livro concluído', [book({ status: 'done', pagesRead: 100, completedAt: '2026-01-02T12:00:00.000Z', xpBonusClaimed: true })]],
  ['só com livro na fila', [book({ status: 'quero_ler', pagesRead: 0 })]],
]) {
  await test(`Leitura no Início ${what}: só a opção de adicionar livro, sem registro de páginas`, async () => {
    const { ctx, page, errors } = await boot({ biblioteca_v1: { books } });
    const card = page.locator('#inicio-leitura-card');
    assert.equal(await card.locator('.wh-preset-btn, .wh-custom-row, input').count(), 0);
    assert.match(await card.textContent(), /Nenhum livro em leitura/);
    // nem chamando por fora da tela
    await page.evaluate(() => { leituraAdd(20); bibAddPages('b1', 20); bibAddPages('nao-existe', 20); });
    assert.deepEqual((await readLs(page, 'habit_leitura_v1'))?.logs ?? [], []);
    assert.equal((await readLs(page, 'sched_v2')).player.xp, 50);
    await card.getByText('Adicionar livro').click();
    assert.ok(await page.isVisible('#biblioteca-view'));
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

await test('Leitura no Início com livro: as páginas entram no livro e no hábito, com vínculo; ao concluir, o registro some', async () => {
  const { ctx, page, errors } = await boot({ biblioteca_v1: { books: [book({ pagesRead: 85 })] } });
  const card = page.locator('#inicio-leitura-card');
  await card.locator('.wh-preset-btn').nth(1).click();   // +10 → 95
  assert.match(await card.textContent(), /95\/100/);
  await page.fill('#leitura-custom-amt', '50');          // só faltam 5
  await card.locator('.wh-custom-btn').click();
  const b = (await readLs(page, 'biblioteca_v1')).books[0];
  assert.deepEqual([b.pagesRead, b.status], [100, 'done']);
  const logs = (await readLs(page, 'habit_leitura_v1')).logs;
  assert.deepEqual(logs.map((l) => [l.amount, l.sourceBookId]), [[10, 'b1'], [5, 'b1']]);
  assert.equal(await card.locator('.wh-preset-btn, input').count(), 0, 'concluído: não registra mais');
  assert.match(await card.textContent(), /15 \/ 20 pág/, 'as páginas de hoje continuam à vista');
  await page.evaluate(() => bibAddPages('b1', 20));
  assert.equal((await readLs(page, 'habit_leitura_v1')).logs.length, 2);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Leitura: meta batida com o livro recém-concluído continua podendo ser resgatada; histórico antigo sem livro fica', async () => {
  const old = { id: 'antigo', date: '2026-01-05', amount: 30, createdAt: '2026-01-05T15:00:00.000Z' };
  const { ctx, page, errors } = await boot({
    biblioteca_v1: { books: [book({ totalPages: 30, pagesRead: 10 })] },
    habit_leitura_v1: { logs: [old], completedDates: ['2026-01-05'], streak: 0, bestStreak: 1, lastCompletedDate: '2026-01-05' },
  });
  await page.locator('#inicio-leitura-card .wh-preset-btn').nth(2).click();   // +20
  await page.click('#inicio-leitura-card .wh-claim-btn');
  assert.match(await page.textContent('#inicio-leitura-card'), /Meta concluída/);
  const h = await readLs(page, 'habit_leitura_v1');
  assert.deepEqual(h.logs[0], old);
  assert.equal(h.logs.length, 2);
  assert.ok(h.completedDates.includes('2026-01-05'));
  await page.reload(); await waitForApp(page, 'ready');
  assert.deepEqual((await readLs(page, 'habit_leitura_v1')).logs[0], old);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Biblioteca: o registro de páginas só aparece no livro em leitura', async () => {
  const { ctx, page, errors } = await boot({ biblioteca_v1: { books: [book({ status: 'quero_ler', pagesRead: 0 })] } });
  await nav(page, 'biblioteca');
  await page.click('.bib-shelf-card:has-text("Duna")');
  assert.equal(await page.locator('#bib-pages-b1').count(), 0);
  assert.match(await page.textContent('#biblioteca-content'), /mude o status para “Lendo”/);
  await page.selectOption('.bib-detail select', 'reading');
  await page.fill('#bib-pages-b1', '7');
  await page.click('#bib-pages-b1 ~ button');
  assert.equal((await readLs(page, 'biblioteca_v1')).books[0].pagesRead, 7);
  await page.selectOption('.bib-detail select', 'done');
  assert.equal(await page.locator('#bib-pages-b1').count(), 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});
