// AUD-09 — controles que só funcionavam com o mouse (div/span com onclick, sem foco).
// Tudo aqui é teclado real: Tab até o controle, Enter/Espaço para acionar.
import assert from 'node:assert/strict';
import { open, openMusculacao, readLs, test } from './harness.mjs';

const SEED = {
  sched_v2: {
    player: { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true },
  },
  biblioteca_v1: { books: [{ id: 'b1', title: 'Dom Casmurro', totalPages: 200, pagesRead: 10, status: 'reading' }] },
  musculacao_sessoes_v1: { sessions: [{
    id: 's1', planName: 'Treino A', date: '2026-10-23', status: 'finalizado', academiaHabitClaimed: true,
    entries: [{ exerciseId: 'seed-supino-reto', exerciseName: 'Supino reto', sets: [{ reps: 10, load: 40, loadUnit: 'kg', completed: true }] }],
  }] },
};

async function openApp(viewport) {
  const opened = await open({ storage: SEED, clock: '2026-10-24T10:00:00-03:00', viewport });
  opened.page.setDefaultTimeout(5000);
  return opened;
}

/** Aperta Tab (a partir do início da página) até o foco chegar no elemento. */
async function tabTo(page, locator, max = 250) {
  const handle = await locator.elementHandle();
  await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(el => document.activeElement === el, handle)) return;
  }
  throw new Error(`Tab nunca chegou em ${locator}`);
}

/** O foco precisa ser visível: contorno ou sombra no elemento focado. */
async function assertVisibleFocus(locator) {
  const st = await locator.evaluate(el => {
    const cs = getComputedStyle(el);
    return { outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0, shadow: cs.boxShadow !== 'none' };
  });
  assert.ok(st.outline || st.shadow, `sem indicação visual de foco em ${locator}`);
}

const nav = (page, view) => page.locator(`#sidebar .nav-item[data-view="${view}"]`);

await test('menu lateral: Tab alcança os itens, o foco aparece e Enter/Espaço trocam de página', async () => {
  const { ctx, page, errors } = await openApp();
  await tabTo(page, nav(page, 'biblioteca'));
  await assertVisibleFocus(nav(page, 'biblioteca'));
  await page.keyboard.press('Enter');
  assert.equal(await nav(page, 'biblioteca').getAttribute('aria-current'), 'page');
  await tabTo(page, nav(page, 'saude'));
  await page.keyboard.press(' ');
  assert.ok(await page.locator('#saude-view').isVisible());
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Início: cards de atalho acessíveis pelo teclado', async () => {
  const { ctx, page } = await openApp();
  const card = page.locator('.inicio-nav-card').first();
  await tabTo(page, card);
  await assertVisibleFocus(card);
  await page.keyboard.press('Enter');
  assert.equal(await nav(page, 'biblioteca').getAttribute('aria-current'), 'page');
  await ctx.close();
});

await test('Calendário: dia escolhido pelo teclado', async () => {
  const { ctx, page } = await openApp();
  await nav(page, 'calendario').click();
  const cell = page.locator('.calv-cell:not(.calv-cell--other)', { has: page.locator('.calv-day-num', { hasText: /^26$/ }) });
  assert.equal(await cell.getAttribute('aria-label'), 'Segunda-feira, 26 de outubro de 2026');
  assert.equal(await cell.getAttribute('aria-pressed'), 'false');
  assert.equal(await page.locator('.calv-cell--other[role]').count(), 0, 'dias de outro mês não viram controle');
  await tabTo(page, cell);
  await assertVisibleFocus(cell);
  await page.keyboard.press('Enter');
  const selected = page.locator('.calv-cell:not(.calv-cell--other)', { has: page.locator('.calv-day-num', { hasText: /^26$/ }) });
  assert.match(await selected.getAttribute('class'), /calv-cell--selected/);
  assert.equal(await selected.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('.calv-cell[aria-pressed="true"]').count(), 1);
  assert.match(await page.locator('.calv-cell--today').getAttribute('aria-label'), /, hoje$/);
  await ctx.close();
});

await test('Biblioteca: abrir o livro pelo teclado (grade e lista) e lançar páginas', async () => {
  const { ctx, page } = await openApp();
  await nav(page, 'biblioteca').click();
  const card = page.locator('.bib-shelf-card').first();
  await tabTo(page, card);
  await assertVisibleFocus(card);
  await page.keyboard.press('Enter');
  await page.locator('#bib-pages-b1').waitFor();
  await page.keyboard.press('Tab');                     // segue usável pelo teclado dentro do detalhe
  await page.click('.bib-detail-back');
  await page.click('.bib-view-toggle-btn[title="Lista"]');
  const row = page.locator('.bib-list-row').first();
  await tabTo(page, row);
  await page.keyboard.press(' ');
  await page.locator('#bib-pages-b1').waitFor();
  await ctx.close();
});

/** O seletor foca a busca no frame seguinte ao desenho; um Tab antes disso perderia o foco para ela. */
const goalPickerSearchFocused = page =>
  page.waitForFunction(() => document.activeElement?.id === 'bib-goal-picker-search');

await test('Biblioteca: meta anual — adicionar livro e abrir o card pelo teclado', async () => {
  const { ctx, page } = await openApp();
  await nav(page, 'biblioteca').click();
  await page.click('.bib-tab-btn:has-text("Meta Anual")');
  await page.click('button:has-text("+ Adicionar livro à meta")');
  await goalPickerSearchFocused(page);
  const item = page.locator('.bib-goal-picker-item').first();
  await tabTo(page, item);
  await assertVisibleFocus(item);
  await page.keyboard.press('Enter');
  await goalPickerSearchFocused(page);
  const goalOpen = page.locator('.bib-goal-card [role="button"]').first();
  await tabTo(page, goalOpen);
  await page.keyboard.press('Enter');
  await page.locator('#bib-pages-b1').waitFor();
  const lib = await readLs(page, 'biblioteca_v1');
  assert.ok(Object.values(lib.goalBooksByYear ?? {}).some(ids => ids.includes('b1')));
  await ctx.close();
});

await test('Musculação: abrir a evolução de um exercício pelo teclado', async () => {
  const { ctx, page } = await openApp();
  await openMusculacao(page);
  await page.click('.bib-tab-btn:has-text("Evolução")');
  const item = page.locator('.msc-picker-item-info').first();
  await tabTo(page, item);
  await assertVisibleFocus(item);
  await page.keyboard.press('Enter');
  await page.locator('button.bib-detail-back[onclick="mscBackToProgressList()"]').waitFor();
  await ctx.close();
});

await test('Configurações: tema pelo teclado, com foco visível', async () => {
  const { ctx, page } = await openApp();
  await nav(page, 'config').click();
  await tabTo(page, page.locator('input[name="cfg-theme"]:checked'));
  await assertVisibleFocus(page.locator('.theme-choice-opt:has(input:checked)'));
  await ctx.close();
});

await test('mobile 390px: menu fechado fica fora do Tab; ☰ abre e os itens são alcançáveis', async () => {
  const { ctx, page } = await openApp({ width: 390, height: 844 });
  const isVisibleFocus = () => page.evaluate(() => {
    const r = document.activeElement.getBoundingClientRect();
    return r.width > 0 && r.right > 0 && r.left < innerWidth;
  });
  // menu fechado: nenhum Tab cai num item invisível do menu
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.classList.contains('nav-item')), false, 'foco num item do menu fechado');
    assert.ok(await isVisibleFocus(), 'foco fora da tela');
  }
  // ☰ abre pelo teclado e os itens entram na ordem do Tab
  await page.focus('#menu-toggle');
  await page.keyboard.press('Enter');
  // o menu desliza (0,28s): espera a animação terminar
  await page.waitForFunction(() => document.getElementById('sidebar').getBoundingClientRect().left >= 0);
  await tabTo(page, nav(page, 'saude'));
  assert.ok(await isVisibleFocus());
  await page.keyboard.press('Enter');
  assert.ok(await page.locator('#saude-view').isVisible());
  assert.equal(await page.evaluate(() => document.getElementById('sidebar').classList.contains('open')), false);
  await ctx.close();
});
