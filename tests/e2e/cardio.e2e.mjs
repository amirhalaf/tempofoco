// Cardio V1 (C3) — seção "🏃 Cardio" na Saúde: registrar corrida e caminhada
// pelo formulário e ver o histórico (data, distância, duração, ritmo).
// Tudo pela interface. Sem XP e sem hábitos: essas chaves ficam byte a byte.
// Chave ilegível: aviso, formulário desabilitado, nada gravado por cima.
import assert from 'node:assert/strict';
import { open, readLs, test } from './harness.mjs';

const PLAYER = { name: 'Ana', playerClass: 'mago', level: 2, xp: 30, hasChosenClass: true, focusPath: 'saude' };
const CLOCK = '2026-12-05T15:30:00-03:00';   // sábado, 05/12/2026, 15h30 em São Paulo
const BASE = { theme: 'dark', sched_v2: { player: PLAYER } };
const item = (f = {}) => ({ id: 'c-old', type: 'caminhada', date: '2026-11-28', distanceM: 4000, durationS: 2700, notes: '', createdAt: '2026-11-28T10:00:00.000Z', updatedAt: '2026-11-28T10:00:00.000Z', ...f });

/** Tudo o que está gravado, menos o controle de aba (muda sozinho). */
const snapshot = page => page.evaluate(() => {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k !== 'tf_owner') out[k] = localStorage.getItem(k); }
  return out;
});
const withoutCardio = snap => Object.fromEntries(Object.entries(snap).filter(([k]) => k !== 'cardio_v1'));

async function openSaude(storage = BASE, opts = {}) {
  const o = await open({ storage, clock: opts.clock ?? CLOCK, ...opts });
  o.page.setDefaultTimeout(5000);
  if (opts.viewport?.width < 769) await o.page.click('#menu-toggle');
  await o.page.click('#sidebar .nav-item[data-view="saude"]');
  await o.page.waitForSelector('#saude-cardio #cardio-form');
  return o;
}

/** Preenche o formulário pela interface (campos ausentes ficam como estão). */
async function fill(page, f) {
  if (f.type) await page.check(`#cardio-type-${f.type}`);
  for (const [k, id] of [['distance', '#cardio-distance'], ['hours', '#cardio-hours'], ['minutes', '#cardio-minutes'], ['seconds', '#cardio-seconds'], ['date', '#cardio-date'], ['notes', '#cardio-notes']]) {
    if (f[k] !== undefined) await page.fill(id, f[k]);
  }
}
async function submit(page) {
  await page.evaluate(() => { document.getElementById('toast').textContent = ''; });
  await page.click('#cardio-submit');
}
const toastText = async page => {
  await page.waitForFunction(() => document.getElementById('toast').textContent.trim() !== '');
  return page.textContent('#toast');
};
const historyRows = page => page.$$eval('#cardio-history .cardio-item', els => els.map(el => ({
  id: el.dataset.cardioId,
  type: el.querySelector('.cardio-item-type').textContent.trim(),
  date: el.querySelector('.cardio-item-date').textContent.trim(),
  dist: el.querySelector('.cardio-dist').textContent.trim(),
  dur: el.querySelector('.cardio-dur-val').textContent.trim(),
  pace: el.querySelector('.cardio-pace').textContent.trim(),
  notes: el.querySelector('.cardio-item-notes')?.textContent.trim() ?? null,
})));
const errorFields = page => page.$$eval('#cardio-errors li', els => els.map(el => el.dataset.field));

await test('Saúde: os três cards continuam como estavam e o Cardio vem logo abaixo; abrir não grava nada', async () => {
  const o = await openSaude();
  const before = await snapshot(o.page);
  assert.deepEqual(await o.page.$$eval('#saude-view .saude-inner > *', els => els.map(e => e.id)),
    ['saude-water-card', 'saude-academia-card', 'saude-creatina-card', 'saude-cardio']);
  for (const id of ['saude-water-card', 'saude-academia-card', 'saude-creatina-card']) {
    assert.ok(await o.page.locator(`#${id}`).isVisible(), id);
  }
  assert.match(await o.page.textContent('#saude-cardio h3'), /Cardio/);
  assert.match(await o.page.textContent('#cardio-history'), /Nenhuma atividade registrada/);
  assert.equal(await o.page.inputValue('#cardio-date'), '2026-12-05', 'data local de hoje');
  assert.equal(await o.page.getAttribute('#cardio-date', 'max'), '2026-12-05');
  assert.equal(await o.page.isChecked('#cardio-type-corrida'), true);
  assert.deepEqual(await snapshot(o.page), before);
  assert.equal(await readLs(o.page, 'cardio_v1'), null, 'a chave só nasce no primeiro registro');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('Saúde: hábitos desativados escondem os cards deles, mas o Cardio continua', async () => {
  const off = { logs: [], settings: { enabled: false } };
  const o = await openSaude({ ...BASE, habit_water_v1: off, habit_academia_v1: off, habit_creatina_v1: off });
  for (const id of ['saude-water-card', 'saude-academia-card', 'saude-creatina-card']) {
    assert.equal(await o.page.locator(`#${id}`).isVisible(), false, id);
  }
  assert.ok(await o.page.locator('#saude-cardio').isVisible());
  await o.ctx.close();
});

await test('registrar corrida: histórico mostra data, distância, duração e ritmo; grava em cardio_v1; continua após recarregar', async () => {
  const o = await openSaude();
  await fill(o.page, { distance: '5,25', minutes: '27', seconds: '30' });
  await submit(o.page);
  assert.match(await toastText(o.page), /Corrida registrada: 5,25 km em 27:30 \(5:14\/km\)/);
  const rows = await historyRows(o.page);
  assert.deepEqual(rows.map(({ id, ...r }) => r), [{ type: 'Corrida', date: '05/12/2026', dist: '5,25 km', dur: '27:30', pace: '5:14 /km', notes: null }]);
  const saved = await readLs(o.page, 'cardio_v1');
  assert.equal(saved.version, 1);
  assert.equal(saved.activities.length, 1);
  const a = saved.activities[0];
  assert.deepEqual({ type: a.type, date: a.date, distanceM: a.distanceM, durationS: a.durationS, notes: a.notes }, { type: 'corrida', date: '2026-12-05', distanceM: 5250, durationS: 1650, notes: '' });
  assert.equal(rows[0].id, a.id);
  assert.match(a.id, /^[0-9a-f-]{36}$/);
  assert.equal(await o.page.textContent('#cardio-count'), '1 atividade');
  // o formulário limpa distância e duração, mantém tipo e data
  assert.equal(await o.page.inputValue('#cardio-distance'), '');
  assert.equal(await o.page.inputValue('#cardio-minutes'), '');
  assert.equal(await o.page.inputValue('#cardio-date'), '2026-12-05');
  await o.page.reload();
  await o.page.click('#sidebar .nav-item[data-view="saude"]');
  await o.page.waitForSelector('#cardio-history .cardio-item');
  assert.deepEqual((await historyRows(o.page)).map(r => r.dist), ['5,25 km']);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('registrar caminhada de dia anterior com observação: histórico em ordem (mais recente primeiro)', async () => {
  const o = await openSaude({ ...BASE, cardio_v1: { version: 1, activities: [item()] } });
  await fill(o.page, { type: 'caminhada', distance: '3', hours: '', minutes: '36', seconds: '', date: '2026-12-03', notes: '  com a família  ' });
  await submit(o.page);
  assert.match(await toastText(o.page), /Caminhada registrada: 3,00 km em 36:00 \(12:00\/km\)/);
  await fill(o.page, { type: 'corrida', distance: '10', hours: '1', minutes: '0', seconds: '5', date: '2026-12-04' });
  await submit(o.page);
  await toastText(o.page);
  const rows = await historyRows(o.page);
  assert.deepEqual(rows.map(({ id, ...r }) => r), [
    { type: 'Corrida', date: '04/12/2026', dist: '10,00 km', dur: '1:00:05', pace: '6:01 /km', notes: null },
    { type: 'Caminhada', date: '03/12/2026', dist: '3,00 km', dur: '36:00', pace: '12:00 /km', notes: 'com a família' },
    { type: 'Caminhada', date: '28/11/2026', dist: '4,00 km', dur: '45:00', pace: '11:15 /km', notes: null },
  ]);
  const saved = await readLs(o.page, 'cardio_v1');
  assert.deepEqual(saved.activities[0], item(), 'registro antigo intacto, na mesma posição');
  assert.equal(await o.page.textContent('#cardio-count'), '3 atividades');
  await o.ctx.close();
});

await test('entradas inválidas: mensagens no formulário, campos marcados, valores mantidos, nada gravado', async () => {
  const o = await openSaude();
  const before = await snapshot(o.page);
  const cases = [
    [{}, ['distance', 'duration']],
    [{ distance: '0', minutes: '30' }, ['distance']],
    [{ distance: '5,255', minutes: '30' }, ['distance']],
    [{ distance: '101', minutes: '30' }, ['distance']],
    [{ distance: 'abc', minutes: '30' }, ['distance']],
    [{ distance: '5', minutes: '75' }, ['duration']],
    [{ distance: '5', minutes: '', seconds: '59' }, ['duration']],
    [{ distance: '5', hours: '25', minutes: '', seconds: '' }, ['duration']],
    [{ distance: '5', hours: '', minutes: '30', date: '2026-12-06' }, ['date']],
    [{ distance: '5', minutes: '30', date: '2026-12-05', notes: 'x'.repeat(201) }, ['notes']],
    [{ type: 'caminhada', distance: '5', minutes: '5', notes: '' }, ['pace']],                   // 1:00/km caminhando
    [{ type: 'corrida', distance: '5', minutes: '', hours: '3', seconds: '' }, ['pace']],       // 36:00/km correndo
  ];
  for (const [f, fields] of cases) {
    await fill(o.page, f);
    await submit(o.page);
    await o.page.waitForSelector('#cardio-errors li');
    assert.deepEqual(await errorFields(o.page), fields, JSON.stringify(f));
    if (f.distance !== undefined) assert.equal(await o.page.inputValue('#cardio-distance'), f.distance, 'valor digitado continua');
    assert.deepEqual(await snapshot(o.page), before, `${JSON.stringify(f)}: nada gravado`);
  }
  // pace marca distância e duração; o primeiro campo marcado recebe o foco
  assert.equal(await o.page.getAttribute('#cardio-distance', 'aria-invalid'), 'true');
  assert.equal(await o.page.getAttribute('#cardio-hours', 'aria-invalid'), 'true');
  assert.equal(await o.page.evaluate(() => document.activeElement.id), 'cardio-distance');
  assert.match(await o.page.textContent('#cardio-errors'), /fora do esperado para corrida \(entre 2:30 e 30:00 min\/km\)/);
  assert.equal(await o.page.getAttribute('#cardio-errors', 'role'), 'alert');
  // corrigido: os erros somem e o registro entra
  await fill(o.page, { distance: '5', hours: '', minutes: '30', seconds: '', date: '2026-12-05', notes: '' });
  await submit(o.page);
  await o.page.waitForSelector('#cardio-history .cardio-item');
  assert.deepEqual(await errorFields(o.page), []);
  assert.equal(await o.page.getAttribute('#cardio-distance', 'aria-invalid'), null);
  assert.equal((await readLs(o.page, 'cardio_v1')).activities.length, 1);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('sem XP e sem hábitos: jogador, livro-razão e hábitos ficam byte a byte depois de registrar', async () => {
  const o = await openSaude({ ...BASE, habit_water_v1: { logs: [], streak: 2, bestStreak: 5 } });
  const before = withoutCardio(await snapshot(o.page));
  for (const [type, distance, minutes] of [['corrida', '5', '25'], ['caminhada', '4', '48'], ['corrida', '8', '44']]) {
    await fill(o.page, { type, distance, minutes, seconds: '' });
    await submit(o.page);
    await toastText(o.page);
  }
  assert.equal((await readLs(o.page, 'cardio_v1')).activities.length, 3);
  assert.deepEqual(withoutCardio(await snapshot(o.page)), before, 'só cardio_v1 mudou');
  assert.doesNotMatch(await o.page.textContent('#toast'), /XP/);
  await o.ctx.close();
});

await test('observação com HTML aparece como texto, sem executar nada (XSS)', async () => {
  const o = await openSaude();
  await o.page.evaluate(() => { window.__xss = 0; });
  await fill(o.page, { distance: '5', minutes: '30', notes: '<img src=x onerror="window.__xss=1"><b>forte</b>' });
  await submit(o.page);
  await o.page.waitForSelector('#cardio-history .cardio-item-notes');
  assert.equal(await o.page.textContent('#cardio-history .cardio-item-notes'), '<img src=x onerror="window.__xss=1"><b>forte</b>');
  assert.equal(await o.page.$('#cardio-history img'), null);
  assert.equal(await o.page.evaluate(() => window.__xss), 0);
  await o.ctx.close();
});

await test('chave cardio_v1 ilegível: aviso, formulário desabilitado e a chave fica byte a byte; o resto da Saúde funciona', async () => {
  const RAW = '{"version":1,"activities":[{"id":"perdido"';
  const o = await openSaude({ ...BASE, cardio_v1: RAW });
  assert.ok(await o.page.locator('[data-cardio-status="unreadable"]').isVisible());
  assert.equal(await o.page.isDisabled('#cardio-submit'), true);
  assert.equal(await o.page.isDisabled('#cardio-distance'), true);
  // Enter num campo desabilitado não envia nada; a chave não muda
  await o.page.focus('#cardio-notes').catch(() => {});
  await o.page.keyboard.press('Enter');
  assert.equal(await o.page.evaluate(() => localStorage.getItem('cardio_v1')), RAW);
  // a Água continua funcionando na mesma tela
  await o.page.fill('#saude-water-card-custom-amt', '250');
  await o.page.click('#saude-water-card .wh-custom-btn');
  await o.page.waitForFunction(() => (JSON.parse(localStorage.getItem('habit_water_v1') ?? '{}').logs ?? []).length === 1);
  assert.equal(await o.page.evaluate(() => localStorage.getItem('cardio_v1')), RAW, 'ilegível preservado');
  assert.ok(await o.page.locator('[data-cardio-status="unreadable"]').isVisible());
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('registro ilegível dentro da lista: aviso com a contagem e preservado byte a byte ao registrar outro', async () => {
  const broken = { id: 'quebrado', type: 'corrida', distanceM: 'x' };
  const o = await openSaude({ ...BASE, cardio_v1: { version: 1, extra: 'mantido', activities: [broken, item()] } });
  assert.equal(await o.page.getAttribute('[data-cardio-invalid]', 'data-cardio-invalid'), '1');
  assert.match(await o.page.textContent('[data-cardio-invalid]'), /1 registro não pôde ser lido/);
  assert.equal((await historyRows(o.page)).length, 1);
  await fill(o.page, { distance: '5', minutes: '30' });
  await submit(o.page);
  await toastText(o.page);
  const saved = await readLs(o.page, 'cardio_v1');
  assert.deepEqual(saved.activities.slice(0, 2), [broken, item()]);
  assert.equal(saved.extra, 'mantido');
  assert.equal(saved.activities.length, 3);
  await o.ctx.close();
});

await test('falha do navegador ao gravar: aviso central, nada no histórico, valores continuam no formulário', async () => {
  const o = await openSaude(BASE, {
    initScript: () => {
      const orig = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (String(k).endsWith('cardio_v1')) throw new DOMException('cheio', 'QuotaExceededError');
        return orig.call(this, k, v);
      };
    },
  });
  await fill(o.page, { distance: '5', minutes: '30', notes: 'não pode sumir' });
  await submit(o.page);
  assert.match(await toastText(o.page), /Não foi possível salvar/);
  assert.equal(await o.page.$('#cardio-history .cardio-item'), null);
  assert.equal(await o.page.inputValue('#cardio-distance'), '5');
  assert.equal(await o.page.inputValue('#cardio-notes'), 'não pode sumir');
  assert.equal(await readLs(o.page, 'cardio_v1'), null);
  await o.ctx.close();
});

await test('o que foi digitado não some quando outro card da Saúde se atualiza', async () => {
  const o = await openSaude();
  await fill(o.page, { type: 'caminhada', distance: '2,5', minutes: '31', notes: 'antes da água' });
  await o.page.fill('#saude-water-card-custom-amt', '300');
  await o.page.click('#saude-water-card .wh-custom-btn');
  await o.page.waitForFunction(() => (JSON.parse(localStorage.getItem('habit_water_v1') ?? '{}').logs ?? []).length === 1);
  assert.equal(await o.page.inputValue('#cardio-distance'), '2,5');
  assert.equal(await o.page.inputValue('#cardio-minutes'), '31');
  assert.equal(await o.page.inputValue('#cardio-notes'), 'antes da água');
  assert.equal(await o.page.isChecked('#cardio-type-caminhada'), true);
  await o.ctx.close();
});

await test('teclado: preencher com Tab e enviar com Enter', async () => {
  const o = await openSaude();
  await o.page.focus('#cardio-distance');
  await o.page.keyboard.type('6');
  await o.page.focus('#cardio-minutes');
  await o.page.keyboard.type('33');
  await o.page.keyboard.press('Tab');
  assert.equal(await o.page.evaluate(() => document.activeElement.id), 'cardio-seconds');
  await o.page.keyboard.type('20');
  await o.page.keyboard.press('Enter');
  await o.page.waitForSelector('#cardio-history .cardio-item');
  assert.deepEqual((await historyRows(o.page)).map(r => [r.dist, r.dur, r.pace]), [['6,00 km', '33:20', '5:33 /km']]);
  // o tipo é escolhido pelo teclado (setas no grupo de rádio)
  await o.page.focus('#cardio-type-corrida');
  await o.page.keyboard.press('ArrowRight');
  assert.equal(await o.page.isChecked('#cardio-type-caminhada'), true);
  await o.ctx.close();
});

await test('perto da meia-noite: a data padrão é o dia local, e amanhã é recusado', async () => {
  const o = await openSaude(BASE, { clock: '2026-12-05T23:50:00-03:00' });   // em UTC já seria dia 6
  assert.equal(await o.page.inputValue('#cardio-date'), '2026-12-05');
  await fill(o.page, { distance: '5', minutes: '30', date: '2026-12-06' });
  await submit(o.page);
  await o.page.waitForSelector('#cardio-errors li');
  assert.deepEqual(await errorFields(o.page), ['date']);
  await o.ctx.close();
});

await test('celular: formulário e histórico cabem na tela, sem rolagem lateral', async () => {
  const o = await openSaude({ ...BASE, cardio_v1: { version: 1, activities: [item({ notes: 'uma observação bem comprida '.repeat(5) })] } }, { viewport: { width: 375, height: 740 } });
  assert.ok(await o.page.locator('#cardio-submit').isVisible());
  await o.page.locator('#cardio-history .cardio-item').scrollIntoViewIfNeeded();
  assert.ok(await o.page.locator('#cardio-history .cardio-item').isVisible());
  const overflow = await o.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `rolagem lateral de ${overflow}px`);
  await fill(o.page, { distance: '5', minutes: '30' });
  await submit(o.page);
  await toastText(o.page);
  assert.equal((await historyRows(o.page)).length, 2);
  await o.ctx.close();
});
