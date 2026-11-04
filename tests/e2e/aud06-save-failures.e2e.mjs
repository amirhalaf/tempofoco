// AUD-06 — falhas de gravação silenciosas e XP sem persistência correspondente.
import assert from 'node:assert/strict';
import { open, readLs, test, totalXp, waitForApp } from './harness.mjs';

const PLAYER = { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true };
const TASK = { id: '1', name: 'Matemática', hours: 2, priority: 'alta', difficulty: 'alta', stages: ['leitura', 'revisao'], color: '#e85d75', taskStart: '2026-10-24', deadline: '2026-10-30' };
const SEED = {
  sched_v2: { player: PLAYER, tasks: [TASK], cfg: { start: '2026-10-24', exam: '2026-10-30', sessionMins: 25, breakMins: 5, usePomodoro: true } },
  biblioteca_v1: { books: [{ id: 'b1', title: 'Conto Curto', totalPages: 10, pagesRead: 0, status: 'reading' }] },
};

// Armazenamento "cheio" só para as chaves em window.__failKeys ('*' = todas).
const failKeysScript = () => {
  const orig = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    const keys = window.__failKeys || [];
    if (keys.includes('*') || keys.includes(k)) throw new DOMException('cheio', 'QuotaExceededError');
    return orig.call(this, k, v);
  };
};

async function openApp() {
  const opened = await open({ storage: SEED, initScript: failKeysScript, clock: '2026-10-24T10:00:00-03:00' });
  opened.page.setDefaultTimeout(5000);
  return opened;
}
const fail  = (page, keys) => page.evaluate(k => { window.__failKeys = k; }, keys);
const toast = async page => ({ text: await page.textContent('#toast'), cls: await page.getAttribute('#toast', 'class') });
const water = page => page.locator('#inicio-water-card .wh-preset-btn');
const xpDisk = async page => totalXp((await readLs(page, 'sched_v2')).player);
const xpLabel = page => page.textContent('#player-card .player-xp-label');
async function reload(page) {
  await page.reload();
  await waitForApp(page, 'ready');
}

await test('S1 · resgatar água com o estado principal falhando: sem XP falso, resgate desfeito', async () => {
  const { ctx, page, errors } = await openApp();
  await water(page).nth(2).click(); await water(page).nth(2).click();   // 2000 ml
  const xp0 = await xpDisk(page);
  const label0 = await xpLabel(page);
  await fail(page, ['sched_v2']);
  await page.click('#inicio-water-card .wh-claim-btn');
  const t = await toast(page);
  assert.doesNotMatch(t.text, /Missão concluída/, 'não anuncia sucesso');
  assert.match(t.cls, /toast-err/);
  assert.equal(await xpLabel(page), label0, 'XP na tela não muda');
  await fail(page, []);
  await reload(page);
  assert.equal(await xpDisk(page), xp0);
  assert.equal((await readLs(page, 'habit_water_v1')).claimedDate, null, 'resgate não ficou gravado sem o XP');
  await page.click('#inicio-water-card .wh-claim-btn');                  // armazenamento voltou: resgata uma vez
  assert.equal(await xpDisk(page), xp0 + 15);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('S2 · adicionar água com o hábito falhando: nenhum XP, nada repetível', async () => {
  const { ctx, page } = await openApp();
  await fail(page, ['habit_water_v1']);
  for (let i = 0; i < 4; i++) await water(page).nth(0).click();
  assert.equal(await xpDisk(page), 0, 'XP sem lançamento gravado');
  const t = await toast(page);
  assert.doesNotMatch(t.text, /\+\d+ XP/);
  assert.match(t.cls, /toast-err/);
  assert.equal((await readLs(page, 'habit_water_v1'))?.logs?.length ?? 0, 0);
  await fail(page, []);
  await water(page).nth(0).click();
  assert.equal(await xpDisk(page), 5, 'com o armazenamento de volta, paga normalmente');
  await ctx.close();
});

await test('S3 · salvar livro com o armazenamento cheio: erro explícito, formulário continua aberto', async () => {
  const { ctx, page } = await openApp();
  await page.click('#sidebar .nav-item[data-view="biblioteca"]');
  await page.click('button:has-text("+ Adicionar Livro")');
  await page.fill('#bib-form-title', 'Dom Casmurro');
  await page.fill('#bib-form-pages', '200');
  await fail(page, ['*']);
  await page.click('button.btn-primary:has-text("Salvar")');
  assert.match((await toast(page)).cls, /toast-err/);
  assert.equal(await page.inputValue('#bib-form-title'), 'Dom Casmurro', 'o que foi digitado não se perde');
  assert.equal((await readLs(page, 'biblioteca_v1')).books.length, 1);
  await ctx.close();
});

await test('S4 · trocar o nome com o estado principal falhando: tela não mostra o nome não salvo', async () => {
  const { ctx, page } = await openApp();
  await fail(page, ['sched_v2']);
  await page.click('#player-card .player-name');
  await page.fill('#player-card .player-name-input', 'Beatriz');
  await page.press('#player-card .player-name-input', 'Enter');
  assert.equal(await page.textContent('#player-card .player-name'), 'Ana');
  assert.match((await toast(page)).cls, /toast-err/);
  await fail(page, []);
  await reload(page);
  assert.equal(await page.textContent('#player-card .player-name'), 'Ana');
  await ctx.close();
});

await test('trocar a classe com o estado principal falhando: classe não muda, erro explícito, seletor não prende', async () => {
  const { ctx, page } = await openApp();
  await fail(page, ['sched_v2']);
  await page.click('#player-card .player-change-btn');
  await page.click('#class-picker-modal .class-option:has-text("Arqueiro")');
  assert.match(await page.textContent('#player-card .player-class'), /Mago/);
  assert.match((await toast(page)).cls, /toast-err/);
  assert.equal(await page.locator('#class-picker-modal').isVisible(), false, 'seletor sem botão de fechar não pode prender');
  await fail(page, []);
  await reload(page);
  assert.equal((await readLs(page, 'sched_v2')).player.playerClass, 'mago', 'nada foi gravado');
  await ctx.close();
});

await test('bônus de livro com o XP falhando: conclusão desfeita, sem "+100", sem páginas no hábito', async () => {
  const { ctx, page } = await openApp();
  await page.click('#sidebar .nav-item[data-view="biblioteca"]');
  await page.click('.bib-shelf-card:has-text("Conto Curto")');
  await fail(page, ['sched_v2']);
  await page.fill('#bib-pages-b1', '10');
  await page.click('#bib-pages-b1 ~ button:has-text("Adicionar")');
  const t = await toast(page);
  assert.doesNotMatch(t.text, /concluído! \+/);
  assert.match(t.cls, /toast-err/);
  const book = (await readLs(page, 'biblioteca_v1')).books[0];
  assert.equal(book.status, 'reading');
  assert.equal(book.xpBonusClaimed, false);
  assert.equal(book.pagesRead, 0);
  assert.equal((await readLs(page, 'habit_leitura_v1'))?.logs?.length ?? 0, 0, 'páginas não contadas no hábito');
  await fail(page, []);
  await page.fill('#bib-pages-b1', '10');
  await page.click('#bib-pages-b1 ~ button:has-text("Adicionar")');
  assert.match((await toast(page)).text, /concluído! \+100 XP/);
  assert.equal(await xpDisk(page), 100 + 10);                            // bônus + 2 pacotes de leitura
  await ctx.close();
});

await test('aviso central: falha ao salvar tarefas (fluxo sem XP) avisa explicitamente', async () => {
  const { ctx, page } = await openApp();
  await page.click('#sidebar .nav-item[data-view="config"]');
  await page.click('#config-open-wizard');
  await page.click('#panel-2 button:has-text("← Voltar")');
  await page.locator('#task-list .task-name-in').first().fill('Cálculo');
  await fail(page, ['sched_v2']);
  await page.click('#panel-1 button:has-text("Próximo →")');
  const t = await toast(page);
  assert.match(t.cls, /toast-err/);
  assert.match(t.text, /salvar/i);
  await ctx.close();
});

await test('Academia: recompensa pendente não é dada como sincronizada se a gravação falha', async () => {
  const pendingSession = { id: 's1', planName: 'Treino livre', date: '2026-10-24', status: 'finalizado', entries: [], academiaHabitClaimed: false };
  const { ctx, page } = await open({
    storage: { ...SEED, musculacao_sessoes_v1: { sessions: [pendingSession] } },
    clock: '2026-10-24T10:00:00-03:00',
    // a falha já vale no boot, quando a recuperação da Academia roda
    initScript: () => {
      window.__failKeys = JSON.parse(sessionStorage.getItem('__boot_fail') ?? '["habit_academia_v1"]');
      const orig = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if ((window.__failKeys || []).includes(k)) throw new DOMException('cheio', 'QuotaExceededError');
        return orig.call(this, k, v);
      };
    },
  });
  page.setDefaultTimeout(5000);
  const sessions = async () => (await readLs(page, 'musculacao_sessoes_v1')).sessions;
  assert.equal((await sessions())[0].academiaHabitClaimed, false, 'continua pendente');
  assert.equal(await xpDisk(page), 0);
  await page.evaluate(() => sessionStorage.setItem('__boot_fail', '[]'));  // armazenamento volta
  await reload(page);
  assert.equal((await sessions())[0].academiaHabitClaimed, true, 'recuperada no boot seguinte');
  assert.equal((await readLs(page, 'habit_academia_v1')).claimedDate, '2026-10-24');
  assert.ok(await xpDisk(page) > 0);
  await ctx.close();
});

await test('armazenamento funcionando: água, resgate, nome, classe e bônus de livro sem nenhum aviso de erro', async () => {
  const { ctx, page, errors } = await openApp();
  await water(page).nth(2).click(); await water(page).nth(2).click();
  await page.click('#inicio-water-card .wh-claim-btn');
  assert.match((await toast(page)).text, /Missão concluída/);
  await page.click('#player-card .player-name');
  await page.fill('#player-card .player-name-input', 'Beatriz');
  await page.press('#player-card .player-name-input', 'Enter');
  assert.equal(await page.textContent('#player-card .player-name'), 'Beatriz');
  await page.click('#player-card .player-change-btn');
  await page.click('#class-picker-modal .class-option:has-text("Arqueiro")');
  assert.match(await page.textContent('#player-card .player-class'), /Arqueiro/);
  assert.equal(await page.locator('#class-picker-modal').isVisible(), false);
  await page.click('#sidebar .nav-item[data-view="biblioteca"]');
  await page.click('.bib-shelf-card:has-text("Conto Curto")');
  await page.fill('#bib-pages-b1', '10');
  await page.click('#bib-pages-b1 ~ button:has-text("Adicionar")');
  assert.match((await toast(page)).text, /concluído! \+100 XP/);
  const disk = await readLs(page, 'sched_v2');
  assert.equal(disk.player.name, 'Beatriz');
  assert.equal(disk.player.playerClass, 'arqueiro');
  assert.equal(totalXp(disk.player), 40 + 15 + 100 + 10);
  assert.deepEqual(errors, []);
  await ctx.close();
});
