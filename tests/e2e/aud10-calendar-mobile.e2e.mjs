// AUD-10 — calendário inutilizável em 390 px: o painel lateral cobria a grade.
import assert from 'node:assert/strict';
import { open, readLs, test } from './harness.mjs';

const SEED = {
  sched_v2: { player: { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true } },
  calendar_v1: [{ id: 'e1', title: 'Prova de Cálculo', date: '2026-10-16', type: 'prova', createdAt: '2026-10-20T12:00:00.000Z' }],
};
const MOBILE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 900 };

async function openCalendar(viewport, theme = 'dark') {
  const opened = await open({ storage: { ...SEED, theme }, viewport, clock: '2026-10-24T10:00:00-03:00' });
  opened.page.setDefaultTimeout(5000);
  const { page } = opened;
  if (viewport.width <= 768) {
    await page.click('#menu-toggle');
    await page.waitForFunction(() => document.getElementById('sidebar').getBoundingClientRect().left >= 0);
  }
  await page.click('#sidebar .nav-item[data-view="calendario"]');
  await page.locator('.calv-cell').first().waitFor();
  // no mobile, espera o menu terminar de fechar (desliza por 0,28 s)
  if (viewport.width <= 768) await page.waitForFunction(() => getComputedStyle(document.getElementById('sidebar')).visibility === 'hidden');
  return opened;
}

const dayCell = (page, n) => page.locator('.calv-cell:not(.calv-cell--other)', { has: page.locator('.calv-day-num', { hasText: new RegExp(`^${n}$`) }) });

/** Geometria da grade e do painel. */
const layout = page => page.evaluate(() => {
  const r = el => { const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width }; };
  const panel = r(document.getElementById('calv-panel'));
  const cells = [...document.querySelectorAll('.calv-cell')].map(r);
  const covered = cells.filter(c => c.r > panel.l + 1 && c.l < panel.r - 1 && c.b > panel.t + 1 && c.t < panel.b - 1).length;
  return {
    covered, cells: cells.length, panel,
    grid: r(document.getElementById('calv-grid-wrap')),
    minCellW: Math.min(...cells.map(c => c.w)),
    outside: cells.filter(c => c.l < -1 || c.r > innerWidth + 1).length,
    hScroll: document.documentElement.scrollWidth > innerWidth + 1,
  };
});

/** O ponto central do elemento é dele mesmo (não está coberto por outro elemento). */
const notCovered = locator => locator.evaluate(el => {
  el.scrollIntoView({ block: 'center' });
  const b = el.getBoundingClientRect();
  const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
  return el === hit || el.contains(hit);
});

for (const theme of ['dark', 'light']) {
  await test(`390px (${theme}): nenhuma célula coberta pelo painel, nada fora da tela, sem rolagem horizontal`, async () => {
    const { ctx, page, errors } = await openCalendar(MOBILE, theme);
    const g = await layout(page);
    assert.equal(g.covered, 0, `${g.covered} de ${g.cells} células cobertas pelo painel`);
    assert.equal(g.outside, 0, 'células fora da tela');
    assert.equal(g.hScroll, false, 'rolagem horizontal');
    assert.ok(g.minCellW >= 40, `células estreitas demais para tocar (${g.minCellW.toFixed(0)}px)`);
    assert.ok(g.panel.t >= g.grid.b - 1, 'painel deveria ficar abaixo da grade');
    assert.ok(Math.abs(g.panel.w - g.grid.w) < 2, `painel deveria ocupar a largura toda (${g.panel.w} de ${g.grid.w})`);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

// Dias 16 e 17 (sexta/sábado, 3ª linha): ficavam bem atrás do painel no layout antigo.
await test('390px · mouse/toque: escolher o dia, criar evento e ver o evento no dia', async () => {
  const { ctx, page } = await openCalendar(MOBILE);
  assert.ok(await notCovered(dayCell(page, 17)), 'célula do dia 17 coberta');
  await dayCell(page, 17).click();
  assert.match(await page.textContent('.calv-panel-date'), /17 de outubro/);
  assert.ok(await notCovered(page.locator('.calv-panel-add-btn')), 'botão "+ Novo evento" coberto');
  await page.click('.calv-panel-add-btn');
  await page.fill('#calv-f-title', 'Entrega do trabalho');
  await page.click('#calv-panel button:has-text("Salvar")');
  const events = await readLs(page, 'calendar_v1');
  assert.ok(events.some(e => e.title === 'Entrega do trabalho' && e.date === '2026-10-17'));
  assert.equal(await dayCell(page, 17).locator('.calv-dot').count(), 1);
  await ctx.close();
});

await test('390px · navegação entre meses e "Hoje" visíveis e funcionando', async () => {
  const { ctx, page } = await openCalendar(MOBILE);
  for (const sel of ['.calv-nav-btn[title="Mês anterior"]', '.calv-nav-btn[title="Próximo mês"]', '.calv-today-btn']) {
    assert.ok(await notCovered(page.locator(sel)), `${sel} coberto`);
  }
  await page.click('.calv-nav-btn[title="Próximo mês"]');
  assert.match(await page.textContent('.calv-month-label'), /Novembro/i);
  await page.click('.calv-today-btn');
  assert.match(await page.textContent('.calv-month-label'), /Outubro/i);
  await ctx.close();
});

await test('390px · teclado: célula focada visível, Enter escolhe o dia, Tab chega aos controles do painel', async () => {
  const { ctx, page } = await openCalendar(MOBILE);
  const cell = dayCell(page, 16);
  await cell.focus();
  assert.ok(await notCovered(cell), 'célula focada coberta');
  await page.keyboard.press('Enter');
  assert.equal(await dayCell(page, 16).getAttribute('aria-pressed'), 'true');
  // segue por Tab até "Editar" do evento do dia 16 (no painel)
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(() => document.activeElement?.textContent?.trim() === 'Editar')) break;
  }
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), 'Editar');
  assert.ok(await notCovered(page.locator(':focus')), 'controle do painel focado está coberto');
  await ctx.close();
});

await test('desktop 1280px: layout lado a lado preservado (painel à direita da grade)', async () => {
  const { ctx, page } = await openCalendar(DESKTOP);
  const g = await layout(page);
  assert.equal(g.covered, 0);
  assert.ok(g.panel.l >= g.grid.r, 'painel deveria continuar ao lado da grade');
  assert.ok(Math.abs(g.panel.t - g.grid.t) < 2, 'painel deveria começar na mesma altura da grade');
  await ctx.close();
});

await test('768px: layout lado a lado preservado', async () => {
  const { ctx, page } = await openCalendar({ width: 768, height: 900 });
  const g = await layout(page);
  assert.equal(g.covered, 0);
  assert.ok(g.panel.l >= g.grid.r);
  await ctx.close();
});

await test('800px com menu lateral visível (faixa 769–840px também cobria células)', async () => {
  const { ctx, page } = await openCalendar({ width: 800, height: 900 });
  const g = await layout(page);
  assert.equal(g.covered, 0, `${g.covered} células cobertas`);
  assert.ok(g.minCellW >= 40);
  assert.ok(Math.abs(g.panel.w - g.grid.w) < 2, 'painel empilhado deveria ocupar a largura toda');
  for (const sel of ['.calv-nav-btn[title="Mês anterior"]', '.calv-nav-btn[title="Próximo mês"]', '.calv-today-btn']) {
    assert.ok(await notCovered(page.locator(sel)), `${sel} coberto`);
  }
  await ctx.close();
});
