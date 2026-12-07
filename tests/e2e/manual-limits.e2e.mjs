// F4 — Limites e mensagens nos registros digitados à mão: água (Início e Saúde),
// leitura no Início e páginas de um livro na Biblioteca.
// Valor inválido → aviso claro, o valor digitado continua no campo, e nada muda
// no armazenamento (nem registro, nem XP). Antes, "2.5" virava 2 em silêncio e
// não havia teto por registro.
import assert from 'node:assert/strict';
import { open, readLs, totalXp, test } from './harness.mjs';

const PLAYER = { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true };
const BOOK = { id: 'b1', title: 'Livro Longo', totalPages: 2500, pagesRead: 0, status: 'reading' };

const SURFACES = [
  {
    where: 'Água no Início', view: 'dashboard', input: '#inicio-water-card-custom-amt', button: '#inicio-water-card .wh-custom-btn',
    max: 5000, maxMsg: /máximo por registro é 5\.000 ml/, unit: /ml/, decimalMsg: /inteiro de ml/,
    written: async page => ((await readLs(page, 'habit_water_v1'))?.logs ?? []).map(l => l.amount),
  },
  {
    where: 'Água na Saúde', view: 'saude', input: '#saude-water-card-custom-amt', button: '#saude-water-card .wh-custom-btn',
    max: 5000, maxMsg: /máximo por registro é 5\.000 ml/, unit: /ml/, decimalMsg: /inteiro de ml/,
    written: async page => ((await readLs(page, 'habit_water_v1'))?.logs ?? []).map(l => l.amount),
  },
  {
    where: 'Leitura no Início', view: 'dashboard', input: '#leitura-custom-amt', button: '#inicio-leitura-card .wh-custom-btn',
    max: 2000, maxMsg: /máximo por registro é 2\.000 páginas/, unit: /páginas/, decimalMsg: /inteiro de páginas/,
    written: async page => ((await readLs(page, 'habit_leitura_v1'))?.logs ?? []).map(l => l.amount),
  },
  {
    where: 'Páginas de um livro na Biblioteca', view: 'biblioteca', input: '#bib-pages-b1', button: '#bib-pages-b1 ~ button:has-text("Adicionar")',
    max: 2000, maxMsg: /máximo por registro é 2\.000 páginas/, unit: /páginas/, decimalMsg: /inteiro de páginas/,
    before: page => page.click('.bib-shelf-card:has-text("Livro Longo")'),
    written: async page => [(await readLs(page, 'biblioteca_v1')).books[0].pagesRead].filter(n => n > 0),
  },
];

const openApp = () => open({ storage: { theme: 'dark', sched_v2: { player: PLAYER }, biblioteca_v1: { books: [BOOK] } } });

/** Tudo o que está gravado, menos o controle de aba (muda sozinho). */
const snapshot = page => page.evaluate(() => {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k !== 'tf_owner') out[k] = localStorage.getItem(k);
  }
  return out;
});

/** Clica no botão e devolve o texto do aviso que apareceu. */
async function submit(page, s) {
  await page.evaluate(() => { document.getElementById('toast').textContent = ''; });
  await page.click(s.button);
  await page.waitForFunction(() => document.getElementById('toast').textContent.trim() !== '');
  return {
    text: await page.textContent('#toast'),
    cls: await page.getAttribute('#toast', 'class'),
  };
}

for (const s of SURFACES) {
  await test(`${s.where}: inválidos recusados com aviso, valor mantido no campo, nada gravado`, async () => {
    const { ctx, page, errors } = await openApp();
    await page.click(`#sidebar .nav-item[data-view="${s.view}"]`);
    await s.before?.(page);
    const before = await snapshot(page);
    const xpBefore = totalXp((await readLs(page, 'sched_v2')).player);

    const cases = [
      ['', new RegExp(`Digite quant[oa]s ${s.unit.source} quer adicionar`)],
      ['0', /maior que zero/],
      ['-5', /maior que zero/],
      ['2.5', s.decimalMsg],
      [String(s.max + 1), s.maxMsg],
    ];
    for (const [value, msg] of cases) {
      await page.fill(s.input, value);
      const t = await submit(page, s);
      assert.match(t.text, msg, `mensagem para "${value}"`);
      assert.match(t.cls, /toast-err/);
      assert.equal(await page.inputValue(s.input), value, `valor "${value}" continua no campo`);
      assert.equal(await page.getAttribute(s.input, 'aria-invalid'), 'true');
    }

    // vírgula decimal digitada no teclado: também recusada, nunca vira 25
    await page.fill(s.input, '');
    await page.locator(s.input).pressSequentially('2,5');
    const t = await submit(page, s);
    assert.match(t.text, /inteiro|apenas números/);

    assert.deepEqual(await snapshot(page), before, 'nenhum dado mudou');
    assert.equal(totalXp((await readLs(page, 'sched_v2')).player), xpBefore, 'nenhum XP');
    assert.deepEqual(await s.written(page), []);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await test(`${s.where}: depois de corrigir, o valor no limite (${s.max}) é gravado`, async () => {
    const { ctx, page, errors } = await openApp();
    await page.click(`#sidebar .nav-item[data-view="${s.view}"]`);
    await s.before?.(page);
    await page.fill(s.input, String(s.max + 1));
    await submit(page, s);
    await page.fill(s.input, String(s.max));
    await page.click(s.button);
    assert.deepEqual(await s.written(page), [s.max]);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

await test('valor válido comum ainda grava e concede o XP de progresso como antes', async () => {
  const { ctx, page, errors } = await openApp();
  await page.fill('#inicio-water-card-custom-amt', '500');
  await page.click('#inicio-water-card .wh-custom-btn');
  assert.deepEqual(((await readLs(page, 'habit_water_v1')).logs).map(l => l.amount), [500]);
  assert.ok(totalXp((await readLs(page, 'sched_v2')).player) > 0, 'XP de progresso concedido');
  assert.equal(await page.inputValue('#inicio-water-card-custom-amt'), '', 'campo limpo depois de gravar');
  assert.deepEqual(errors, []);
  await ctx.close();
});
