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

async function openTreino(storage = BASE, opts = {}) {
  const o = await open({ storage, clock: opts.clock ?? CLOCK, ...opts });
  o.page.setDefaultTimeout(5000);
  if (opts.viewport?.width < 769) await o.page.click('#menu-toggle');
  await o.page.click('#sidebar .nav-item[data-view="treino"]');
  await o.page.waitForSelector('#treino-cardio #cardio-form');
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

await test('Treino: Cardio e Academia; Saúde fica com Água e Creatina; abrir não grava nada', async () => {
  const o = await openTreino();
  const before = await snapshot(o.page);
  const ids = sel => o.page.$$eval(sel, els => els.map(e => e.id));
  assert.deepEqual(await ids('#treino-view .treino-inner > *'), ['treino-cardio', 'treino-academia-card']);
  assert.deepEqual(await ids('#saude-view .saude-inner > *'), ['saude-water-card', 'saude-creatina-card']);
  for (const id of ['treino-cardio', 'treino-academia-card']) assert.ok(await o.page.locator(`#${id}`).isVisible(), id);
  assert.equal(await o.page.locator('text=Treinou hoje?').count(), 1, 'a Academia não aparece duplicada');
  await o.page.click('#sidebar .nav-item[data-view="saude"]');
  for (const id of ['saude-water-card', 'saude-creatina-card']) assert.ok(await o.page.locator(`#${id}`).isVisible(), id);
  await o.page.click('#sidebar .nav-item[data-view="treino"]');
  assert.match(await o.page.textContent('#treino-cardio h3'), /Cardio/);
  assert.match(await o.page.textContent('#cardio-history'), /Nenhuma atividade registrada/);
  assert.equal(await o.page.inputValue('#cardio-date'), '2026-12-05', 'data local de hoje');
  assert.equal(await o.page.getAttribute('#cardio-date', 'max'), '2026-12-05');
  assert.equal(await o.page.isChecked('#cardio-type-corrida'), true);
  assert.deepEqual(await snapshot(o.page), before);
  assert.equal(await readLs(o.page, 'cardio_v1'), null, 'a chave só nasce no primeiro registro');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('Treino: hábitos desativados escondem os cards deles, mas o Cardio continua', async () => {
  const off = { logs: [], settings: { enabled: false } };
  const o = await openTreino({ ...BASE, habit_water_v1: off, habit_academia_v1: off, habit_creatina_v1: off });
  for (const id of ['saude-water-card', 'treino-academia-card', 'saude-creatina-card']) {
    assert.equal(await o.page.locator(`#${id}`).isVisible(), false, id);
  }
  assert.ok(await o.page.locator('#treino-cardio').isVisible());
  await o.ctx.close();
});

await test('registrar corrida: histórico mostra data, distância, duração e ritmo; grava em cardio_v1; continua após recarregar', async () => {
  const o = await openTreino();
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
  await o.page.click('#sidebar .nav-item[data-view="treino"]');
  await o.page.waitForSelector('#cardio-history .cardio-item');
  assert.deepEqual((await historyRows(o.page)).map(r => r.dist), ['5,25 km']);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('registrar caminhada de dia anterior com observação: histórico em ordem (mais recente primeiro)', async () => {
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, activities: [item()] } });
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
  const o = await openTreino();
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
  const o = await openTreino({ ...BASE, habit_water_v1: { logs: [], streak: 2, bestStreak: 5 } });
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
  const o = await openTreino();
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
  const o = await openTreino({ ...BASE, cardio_v1: RAW });
  assert.ok(await o.page.locator('[data-cardio-status="unreadable"]').isVisible());
  assert.equal(await o.page.isDisabled('#cardio-submit'), true);
  assert.equal(await o.page.isDisabled('#cardio-distance'), true);
  // Enter num campo desabilitado não envia nada; a chave não muda
  await o.page.focus('#cardio-notes').catch(() => {});
  await o.page.keyboard.press('Enter');
  assert.equal(await o.page.evaluate(() => localStorage.getItem('cardio_v1')), RAW);
  // a Academia continua funcionando na mesma tela
  await o.page.click('#treino-academia-card .wh-claim-btn');
  await o.page.waitForFunction(() => (JSON.parse(localStorage.getItem('habit_academia_v1') ?? '{}').logs ?? []).length === 1);
  assert.equal(await o.page.evaluate(() => localStorage.getItem('cardio_v1')), RAW, 'ilegível preservado');
  assert.ok(await o.page.locator('[data-cardio-status="unreadable"]').isVisible());
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('registro ilegível dentro da lista: aviso com a contagem e preservado byte a byte ao registrar outro', async () => {
  const broken = { id: 'quebrado', type: 'corrida', distanceM: 'x' };
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, extra: 'mantido', activities: [broken, item()] } });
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
  const o = await openTreino(BASE, {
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

await test('o que foi digitado não some quando outro card do Treino se atualiza', async () => {
  const o = await openTreino();
  await fill(o.page, { type: 'caminhada', distance: '2,5', minutes: '31', notes: 'antes da academia' });
  await o.page.click('#treino-academia-card .wh-claim-btn');
  await o.page.waitForFunction(() => (JSON.parse(localStorage.getItem('habit_academia_v1') ?? '{}').logs ?? []).length === 1);
  assert.equal(await o.page.inputValue('#cardio-distance'), '2,5');
  assert.equal(await o.page.inputValue('#cardio-minutes'), '31');
  assert.equal(await o.page.inputValue('#cardio-notes'), 'antes da academia');
  assert.equal(await o.page.isChecked('#cardio-type-caminhada'), true);
  await o.ctx.close();
});

await test('teclado: preencher com Tab e enviar com Enter', async () => {
  const o = await openTreino();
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
  const o = await openTreino(BASE, { clock: '2026-12-05T23:50:00-03:00' });   // em UTC já seria dia 6
  assert.equal(await o.page.inputValue('#cardio-date'), '2026-12-05');
  await fill(o.page, { distance: '5', minutes: '30', date: '2026-12-06' });
  await submit(o.page);
  await o.page.waitForSelector('#cardio-errors li');
  assert.deepEqual(await errorFields(o.page), ['date']);
  await o.ctx.close();
});

await test('celular: formulário e histórico cabem na tela, sem rolagem lateral', async () => {
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, activities: [item({ notes: 'uma observação bem comprida '.repeat(5) })] } }, { viewport: { width: 375, height: 740 } });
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

// ── C4: editar e excluir ─────────────────────────────────────────────────────
const btn = (kind, id) => `#cardio-history .cardio-${kind}[data-id="${id}"]`;
const formMode = page => page.getAttribute('#cardio-form', 'data-mode');
const formValues = page => page.evaluate(() => ({
  type: document.querySelector('input[name="cardio-type"]:checked')?.value,
  ...Object.fromEntries(['distance', 'hours', 'minutes', 'seconds', 'date', 'notes'].map(k => [k, document.getElementById(`cardio-${k}`).value])),
}));
const rawCardio = page => page.evaluate(() => localStorage.getItem('cardio_v1'));
/** Troca a resposta padrão do harness (aceitar) e registra as mensagens dos diálogos. */
function dialogs(page, answer) {
  const seen = [];
  page.removeAllListeners('dialog');
  page.on('dialog', d => { seen.push(d.message()); return answer ? d.accept() : d.dismiss(); });
  return seen;
}
const OTHER = item({ id: 'c-outro', type: 'corrida', date: '2026-12-02', distanceM: 8000, durationS: 2700, futuro: 'campo desconhecido' });

await test('editar: o formulário recebe o registro; salvar mantém id e createdAt, renova updatedAt; o rascunho volta', async () => {
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, extra: 'mantido', activities: [item({ futuro: 'x' }), OTHER] } });
  await fill(o.page, { distance: '1,5', minutes: '12', notes: 'rascunho novo' });   // registro novo em andamento
  await o.page.click(btn('edit', 'c-old'));
  assert.equal(await formMode(o.page), 'edit');
  assert.deepEqual(await formValues(o.page), { type: 'caminhada', distance: '4', hours: '', minutes: '45', seconds: '', date: '2026-11-28', notes: '' });
  assert.equal(await o.page.textContent('#cardio-submit'), 'Salvar alterações');
  assert.ok(await o.page.locator('#cardio-cancel').isVisible());
  assert.match(await o.page.textContent('#cardio-edit-banner'), /Editando: Caminhada de 28\/11\/2026/);
  assert.equal(await o.page.getAttribute(`#cardio-history [data-cardio-id="c-old"]`, 'class'), 'cardio-item is-editing');
  assert.equal(await o.page.evaluate(() => document.activeElement.id), 'cardio-distance');
  await fill(o.page, { distance: '4,2', minutes: '44', seconds: '30', notes: 'parque' });
  await submit(o.page);
  assert.match(await toastText(o.page), /Caminhada atualizada: 4,20 km em 44:30/);
  const saved = await readLs(o.page, 'cardio_v1');
  assert.equal(saved.extra, 'mantido');
  assert.equal(saved.activities.length, 2);
  assert.deepEqual(saved.activities[1], OTHER, 'o outro registro fica igual');
  const { updatedAt, ...rest } = saved.activities[0];
  assert.deepEqual(rest, (({ updatedAt: _, ...x }) => ({ ...x, distanceM: 4200, durationS: 2670, notes: 'parque' }))(item({ futuro: 'x' })),
    'mesmo id, mesmo createdAt, posição e campos desconhecidos mantidos');
  assert.match(updatedAt, /^2026-12-05T18:3\d:\d\d\.\d{3}Z$/, 'updatedAt renovado com a hora da edição');
  // volta ao modo registro com o rascunho de antes
  assert.equal(await formMode(o.page), 'add');
  assert.equal(await o.page.textContent('#cardio-submit'), 'Registrar atividade');
  assert.equal(await o.page.locator('#cardio-cancel').isVisible(), false);
  assert.equal(await o.page.locator('#cardio-edit-banner').isVisible(), false);
  assert.deepEqual(await formValues(o.page), { type: 'corrida', distance: '1,5', hours: '', minutes: '12', seconds: '', date: '2026-12-05', notes: 'rascunho novo' });
  const rows = await historyRows(o.page);
  assert.deepEqual(rows.map(r => [r.id, r.dist, r.dur, r.notes]), [['c-outro', '8,00 km', '45:00', null], ['c-old', '4,20 km', '44:30', 'parque']]);
  assert.equal(await o.page.textContent('#cardio-count'), '2 atividades', 'editar não duplica');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('cancelar a edição não grava nada, devolve o rascunho e o foco; o modo edição sobrevive à Água', async () => {
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, activities: [item(), OTHER] } });
  const before = await snapshot(o.page);
  await fill(o.page, { type: 'caminhada', distance: '2', minutes: '25' });
  await o.page.click(btn('edit', 'c-outro'));
  await fill(o.page, { distance: '99', minutes: '1', notes: 'não pode gravar' });
  // outro card do Treino se redesenha: a edição continua como estava
  await o.page.click('#treino-academia-card .wh-claim-btn');
  await o.page.waitForFunction(() => (JSON.parse(localStorage.getItem('habit_academia_v1') ?? '{}').logs ?? []).length === 1);
  assert.equal(await formMode(o.page), 'edit');
  assert.equal(await o.page.inputValue('#cardio-distance'), '99');
  assert.ok(await o.page.locator('#cardio-history [data-cardio-id="c-outro"].is-editing').count());
  await o.page.click('#cardio-cancel');
  assert.equal(await formMode(o.page), 'add');
  assert.deepEqual(await formValues(o.page), { type: 'caminhada', distance: '2', hours: '', minutes: '25', seconds: '', date: '2026-12-05', notes: '' });
  const after = await snapshot(o.page);
  assert.equal(after.cardio_v1, before.cardio_v1, 'cardio_v1 byte a byte');
  assert.equal(await o.page.evaluate(() => document.activeElement.dataset.id), 'c-outro', 'foco volta ao botão Editar');
  assert.equal(await o.page.locator('#cardio-history .is-editing').count(), 0);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('editar com valores inválidos: erros no formulário, continua editando, nada gravado', async () => {
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, activities: [item()] } });
  const before = await rawCardio(o.page);
  await o.page.click(btn('edit', 'c-old'));
  await fill(o.page, { distance: '4', minutes: '1', date: '2026-12-06' });   // ritmo impossível e data futura
  await submit(o.page);
  await o.page.waitForSelector('#cardio-errors li');
  assert.deepEqual(await errorFields(o.page), ['date', 'pace']);
  assert.equal(await formMode(o.page), 'edit');
  assert.equal(await rawCardio(o.page), before);
  await o.page.click('#cardio-cancel');
  assert.equal(await o.page.textContent('#cardio-errors'), '', 'erros somem ao cancelar');
  assert.equal(await o.page.getAttribute('#cardio-distance', 'aria-invalid'), null);
  assert.equal(await rawCardio(o.page), before);
  await o.ctx.close();
});

await test('excluir com confirmação: só aquele registro sai; ilegíveis e campos desconhecidos ficam byte a byte', async () => {
  const broken = { id: 'quebrado', type: 'corrida', distanceM: 'x' };
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, extra: 'mantido', activities: [item(), broken, OTHER] } });
  const seen = dialogs(o.page, true);
  await o.page.evaluate(() => { document.getElementById('toast').textContent = ''; });
  await o.page.click(btn('delete', 'c-old'));
  assert.match(await toastText(o.page), /Caminhada de 28\/11\/2026 excluída/);
  assert.equal(seen.length, 1);
  assert.match(seen[0], /Excluir caminhada de 28\/11\/2026 \(4,00 km em 45:00\)\? Essa ação não pode ser desfeita\./);
  assert.deepEqual(await readLs(o.page, 'cardio_v1'), { version: 1, extra: 'mantido', activities: [broken, OTHER] });
  assert.deepEqual((await historyRows(o.page)).map(r => r.id), ['c-outro']);
  assert.equal(await o.page.textContent('#cardio-count'), '1 atividade');
  assert.equal(await o.page.evaluate(() => document.activeElement.id), 'cardio-history');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('cancelar a exclusão não grava nada e o registro continua no histórico', async () => {
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, activities: [item(), OTHER] } });
  const before = await snapshot(o.page);
  const seen = dialogs(o.page, false);
  await o.page.click(btn('delete', 'c-outro'));
  await o.page.waitForFunction(() => true);
  assert.equal(seen.length, 1);
  assert.deepEqual(await snapshot(o.page), before, 'tudo byte a byte');
  assert.deepEqual((await historyRows(o.page)).map(r => r.id), ['c-outro', 'c-old']);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('excluir o registro que está sendo editado: sai do modo edição e devolve o rascunho', async () => {
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, activities: [item(), OTHER] } });
  dialogs(o.page, true);
  await fill(o.page, { distance: '3', minutes: '20' });
  await o.page.click(btn('edit', 'c-old'));
  await o.page.click(btn('delete', 'c-old'));
  await o.page.waitForFunction(() => document.getElementById('cardio-form').dataset.mode === 'add');
  assert.equal(await o.page.inputValue('#cardio-distance'), '3');
  assert.deepEqual((await readLs(o.page, 'cardio_v1')).activities, [OTHER]);
  await o.ctx.close();
});

await test('registro excluído em outra aba antes de salvar a edição: aviso, nada recriado, histórico atualizado', async () => {
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, activities: [item(), OTHER] } });
  await o.page.click(btn('edit', 'c-old'));
  await fill(o.page, { notes: 'editando' });
  // outra aba exclui o registro (o armazenamento muda por fora)
  await o.page.evaluate(o2 => localStorage.setItem('cardio_v1', JSON.stringify({ version: 1, activities: [o2] })), OTHER);
  const before = await rawCardio(o.page);
  await submit(o.page);
  assert.match(await toastText(o.page), /não existe mais neste navegador.*Nada foi gravado/);
  assert.equal(await rawCardio(o.page), before, 'não foi recriado');
  assert.equal(await formMode(o.page), 'add');
  assert.deepEqual((await historyRows(o.page)).map(r => r.id), ['c-outro']);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('registro excluído em outra aba antes de editar ou excluir: aviso, sem confirmação, nada gravado', async () => {
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, activities: [item(), OTHER] } });
  const seen = dialogs(o.page, true);
  await o.page.evaluate(o2 => localStorage.setItem('cardio_v1', JSON.stringify({ version: 1, activities: [o2] })), OTHER);
  const before = await rawCardio(o.page);
  await o.page.evaluate(() => { document.getElementById('toast').textContent = ''; });
  await o.page.click(btn('delete', 'c-old'));
  assert.match(await toastText(o.page), /não existe mais/);
  assert.equal(seen.length, 0, 'não pede confirmação para algo que não existe');
  assert.deepEqual((await historyRows(o.page)).map(r => r.id), ['c-outro'], 'histórico redesenhado');
  // editar um registro que sumiu (histórico desatualizado de novo)
  await o.page.evaluate(() => localStorage.setItem('cardio_v1', '{"version":1,"activities":[]}'));
  await o.page.evaluate(() => { document.getElementById('toast').textContent = ''; });
  await o.page.click(btn('edit', 'c-outro'));
  assert.match(await toastText(o.page), /não existe mais/);
  assert.equal(await formMode(o.page), 'add');
  assert.equal(await rawCardio(o.page), '{"version":1,"activities":[]}');
  assert.notEqual(before, null);
  await o.ctx.close();
});

await test('falha do navegador ao salvar edição ou exclusão: aviso central, nada muda, edição continua', async () => {
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, activities: [item(), OTHER] } }, {
    initScript: () => {
      const orig = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (String(k).endsWith('cardio_v1') && sessionStorage.getItem('__seeded')) throw new DOMException('cheio', 'QuotaExceededError');
        return orig.call(this, k, v);
      };
    },
  });
  const before = await rawCardio(o.page);
  await o.page.click(btn('edit', 'c-old'));
  await fill(o.page, { notes: 'não pode sumir' });
  await submit(o.page);
  assert.match(await toastText(o.page), /Não foi possível salvar/);
  assert.equal(await formMode(o.page), 'edit');
  assert.equal(await o.page.inputValue('#cardio-notes'), 'não pode sumir');
  assert.equal(await rawCardio(o.page), before);
  dialogs(o.page, true);
  await o.page.evaluate(() => { document.getElementById('toast').textContent = ''; });
  await o.page.click(btn('delete', 'c-outro'));
  assert.match(await toastText(o.page), /Não foi possível salvar/);
  assert.equal(await rawCardio(o.page), before);
  assert.equal((await historyRows(o.page)).length, 2);
  await o.ctx.close();
});

await test('editar e excluir não mexem em XP nem em hábitos (byte a byte)', async () => {
  const o = await openTreino({ ...BASE, xp_ledger_v1: { version: 1, entries: [] }, habit_water_v1: { logs: [], settings: { enabled: true } }, cardio_v1: { version: 1, activities: [item(), OTHER] } });
  const before = withoutCardio(await snapshot(o.page));
  dialogs(o.page, true);
  await o.page.click(btn('edit', 'c-old'));
  await fill(o.page, { distance: '5' });
  await submit(o.page);
  await toastText(o.page);
  await o.page.click(btn('delete', 'c-outro'));
  await o.page.waitForFunction(() => document.querySelectorAll('#cardio-history .cardio-item').length === 1);
  assert.deepEqual(withoutCardio(await snapshot(o.page)), before);
  await o.ctx.close();
});

await test('id com aspas e HTML vindo do armazenamento: botões funcionam e nada é executado', async () => {
  const evil = item({ id: `x" onmouseover="alert(1)'<img src=x onerror=alert(2)>`, notes: '<b>oi</b>' });
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, activities: [evil] } });
  const seen = dialogs(o.page, true);
  await o.page.click('#cardio-history .cardio-edit');
  assert.equal(await formMode(o.page), 'edit');
  assert.equal(await o.page.inputValue('#cardio-notes'), '<b>oi</b>');
  await o.page.click('#cardio-cancel');
  await o.page.click('#cardio-history .cardio-delete');
  await o.page.waitForSelector('#cardio-history .cardio-empty');
  assert.equal(seen.length, 1, 'só a confirmação, nenhum alert');
  assert.deepEqual((await readLs(o.page, 'cardio_v1')).activities, []);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('teclado: Tab até "Editar", Enter edita, Enter salva; botões têm nome acessível', async () => {
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, activities: [item()] } });
  assert.equal(await o.page.getAttribute(btn('edit', 'c-old'), 'aria-label'), 'Editar Caminhada de 28/11/2026');
  assert.equal(await o.page.getAttribute(btn('delete', 'c-old'), 'aria-label'), 'Excluir Caminhada de 28/11/2026');
  // C5: a Evolução fica entre o formulário e o histórico; o último item dela é "Ver em tabela"
  await o.page.focus('#cardio-progress .cardio-chart-table summary');
  await o.page.keyboard.press('Tab');
  assert.equal(await o.page.evaluate(() => document.activeElement.classList.contains('cardio-edit')), true);
  await o.page.keyboard.press('Enter');
  assert.equal(await o.page.evaluate(() => document.activeElement.id), 'cardio-distance');
  await o.page.keyboard.press('Control+A');
  await o.page.keyboard.type('4,5');
  await o.page.keyboard.press('Enter');
  await o.page.waitForFunction(() => document.getElementById('cardio-form').dataset.mode === 'add');
  assert.equal((await readLs(o.page, 'cardio_v1')).activities[0].distanceM, 4500);
  await o.ctx.close();
});

await test('celular: botões Editar e Excluir cabem na tela, sem rolagem lateral', async () => {
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, activities: [item({ notes: 'texto comprido '.repeat(8) })] } }, { viewport: { width: 375, height: 740 } });
  await o.page.locator(btn('delete', 'c-old')).scrollIntoViewIfNeeded();
  assert.ok(await o.page.locator(btn('edit', 'c-old')).isVisible());
  assert.ok(await o.page.locator(btn('delete', 'c-old')).isVisible());
  await o.page.click(btn('edit', 'c-old'));
  assert.ok(await o.page.locator('#cardio-cancel').isVisible());
  const overflow = await o.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `rolagem lateral de ${overflow}px`);
  await o.ctx.close();
});

// ── C5: evolução (filtro, totais, melhor ritmo, gráfico semanal) ────────────
const act = (id, type, date, distanceM, durationS) => ({ id, type, date, distanceM, durationS, notes: '', createdAt: `${date}T10:00:00.000Z`, updatedAt: `${date}T10:00:00.000Z` });
const EVO = [
  act('r1', 'corrida', '2026-12-04', 5250, 1650),     // 5:14/km — semana 30/11
  act('w1', 'caminhada', '2026-12-02', 3000, 2160),   // 12:00/km — semana 30/11
  act('r2', 'corrida', '2026-11-26', 8000, 2700),     // 5:37/km — semana 23/11
  act('w2', 'caminhada', '2026-11-18', 4000, 2700),   // 11:15/km — semana 16/11
  act('r3', 'corrida', '2026-09-01', 10000, 2800),    // 4:40/km — fora das 8 semanas
];
const stats = page => page.$$eval('#cardio-progress .cardio-stat', els => Object.fromEntries(els.map(el => [el.dataset.stat, {
  value: el.querySelector('.cardio-stat-value').textContent.replace(/\s+/g, ' ').trim(),
  sub: el.querySelector('.cardio-stat-sub').textContent.trim(),
}])));
const bars = page => page.$$eval('#cardio-progress .cardio-bar-col', els => els.map(el => Number(el.dataset.distanceM)));
const pressed = page => page.$$eval('#cardio-progress .cardio-filter-btn', els => els.filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.filter));
async function pickFilter(page, type) {
  await page.click(`#cardio-progress .cardio-filter-btn[data-filter="${type}"]`);
  await page.waitForFunction(t => document.querySelector(`#cardio-progress .cardio-filter-btn[data-filter="${t}"]`)?.getAttribute('aria-pressed') === 'true', type);
}

await test('evolução: total, melhor ritmo de corrida e de caminhada separados, e 8 semanas no gráfico; abrir não grava nada', async () => {
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, activities: EVO } });
  const before = await snapshot(o.page);
  assert.equal(await o.page.textContent('#cardio-progress h4'), 'Evolução');
  assert.deepEqual(await o.page.$$eval('#treino-cardio > *', els => els.map(e => e.id || e.className)).then(x => x.slice(1, 4)), ['cardio-form', 'cardio-progress', 'cardio-history-head']);
  assert.deepEqual(await pressed(o.page), ['todas']);
  assert.deepEqual(await stats(o.page), {
    total: { value: '30,25 km', sub: '5 atividades' },
    'best-corrida': { value: '4:40 /km', sub: 'em 01/09/2026' },
    'best-caminhada': { value: '11:15 /km', sub: 'em 18/11/2026' },
  });
  assert.deepEqual(await bars(o.page), [0, 0, 0, 0, 0, 4000, 8000, 8250]);
  assert.deepEqual(await o.page.$$eval('.cardio-bar-label', els => els.map(e => e.textContent)), ['12/10', '19/10', '26/10', '02/11', '09/11', '16/11', '23/11', '30/11']);
  assert.match(await o.page.textContent('.cardio-chart-title'), /últimas 8 semanas: 20,25 km/);
  assert.equal(await o.page.textContent('.cardio-bar-value'), '8,25', 'só o pico tem rótulo');
  assert.equal(await o.page.locator('.cardio-bar-col.is-current').getAttribute('data-week-start'), '2026-11-30');
  // barras proporcionais: a maior ocupa a área toda, semana vazia não tem barra
  const h = await o.page.$$eval('.cardio-bar', els => els.map(e => e.getBoundingClientRect().height));
  assert.ok(h[7] > h[6] && h[6] > h[5] && h[5] > 10, String(h));
  assert.ok(h[0] <= 2, String(h));
  // dica ao passar o mouse
  await o.page.hover('.cardio-bar-col:nth-child(7)');
  assert.ok(await o.page.locator('.cardio-bar-col:nth-child(7) .cardio-tip').isVisible());
  assert.equal(await o.page.textContent('.cardio-bar-col:nth-child(7) .cardio-tip'), '23/11–29/11: 8,00 km · 1 atividade');
  assert.deepEqual(await snapshot(o.page), before);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('evolução: filtro corrida/caminhada muda totais, ritmo e gráfico; histórico continua completo; nada é gravado', async () => {
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, activities: EVO } });
  const before = await snapshot(o.page);
  await pickFilter(o.page, 'corrida');
  assert.deepEqual(await stats(o.page), { total: { value: '23,25 km', sub: '3 corridas' }, 'best-corrida': { value: '4:40 /km', sub: 'em 01/09/2026' } });
  assert.deepEqual(await bars(o.page), [0, 0, 0, 0, 0, 0, 8000, 5250]);
  assert.equal((await historyRows(o.page)).length, 5, 'o filtro é só da Evolução');
  assert.equal(await o.page.evaluate(() => document.activeElement.dataset.filter), 'corrida', 'foco fica no filtro');
  await pickFilter(o.page, 'caminhada');
  assert.deepEqual(await stats(o.page), { total: { value: '7,00 km', sub: '2 caminhadas' }, 'best-caminhada': { value: '11:15 /km', sub: 'em 18/11/2026' } });
  assert.deepEqual(await bars(o.page), [0, 0, 0, 0, 0, 4000, 0, 3000]);
  // o filtro sobrevive quando outro card do Treino redesenha a tela
  await o.page.click('#treino-academia-card .wh-claim-btn');
  await o.page.waitForFunction(() => (JSON.parse(localStorage.getItem('habit_academia_v1') ?? '{}').logs ?? []).length === 1);
  assert.deepEqual(await pressed(o.page), ['caminhada']);
  await pickFilter(o.page, 'todas');
  assert.equal((await stats(o.page)).total.value, '30,25 km');
  const after = await snapshot(o.page);
  assert.equal(after.cardio_v1, before.cardio_v1, 'cardio_v1 byte a byte');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('evolução acompanha registrar, editar e excluir na hora', async () => {
  const o = await openTreino();
  assert.match(await o.page.textContent('[data-cardio-progress-empty]'), /Registre atividades para ver sua evolução/);
  assert.deepEqual(await stats(o.page), {
    total: { value: '0,00 km', sub: '0 atividades' },
    'best-corrida': { value: '—', sub: 'Nenhuma corrida ainda' },
    'best-caminhada': { value: '—', sub: 'Nenhuma caminhada ainda' },
  });
  await fill(o.page, { distance: '5', minutes: '30' });
  await submit(o.page);
  await toastText(o.page);
  assert.deepEqual(await stats(o.page), {
    total: { value: '5,00 km', sub: '1 atividade' },
    'best-corrida': { value: '6:00 /km', sub: 'em 05/12/2026' },
    'best-caminhada': { value: '—', sub: 'Nenhuma caminhada ainda' },
  });
  assert.deepEqual(await bars(o.page), [0, 0, 0, 0, 0, 0, 0, 5000]);
  // editar: distância e ritmo mudam
  const id = (await historyRows(o.page))[0].id;
  await o.page.click(btn('edit', id));
  await fill(o.page, { distance: '6', minutes: '30' });
  await submit(o.page);
  await toastText(o.page);
  assert.equal((await stats(o.page)).total.value, '6,00 km');
  assert.equal((await stats(o.page))['best-corrida'].value, '5:00 /km');
  assert.deepEqual(await bars(o.page), [0, 0, 0, 0, 0, 0, 0, 6000]);
  // editar a data para outra semana move a barra
  await o.page.click(btn('edit', id));
  await fill(o.page, { date: '2026-11-25' });
  await submit(o.page);
  await toastText(o.page);
  assert.deepEqual(await bars(o.page), [0, 0, 0, 0, 0, 0, 6000, 0]);
  // excluir: volta ao vazio
  await o.page.click(btn('delete', id));
  await o.page.waitForSelector('[data-cardio-progress-empty]');
  assert.equal((await stats(o.page)).total.value, '0,00 km');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('evolução: filtro sem atividades daquele tipo mostra aviso próprio; registros ilegíveis ficam fora das contas', async () => {
  const broken = { id: 'quebrado', type: 'corrida', date: '2026-12-01', distanceM: 'x' };
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, activities: [broken, act('w1', 'caminhada', '2026-12-02', 3000, 2160)] } });
  assert.equal((await stats(o.page)).total.value, '3,00 km');
  await pickFilter(o.page, 'corrida');
  assert.match(await o.page.textContent('[data-cardio-progress-empty]'), /Nenhuma corrida registrada ainda/);
  assert.deepEqual(await stats(o.page), { total: { value: '0,00 km', sub: '0 corridas' }, 'best-corrida': { value: '—', sub: 'Nenhuma corrida ainda' } });
  assert.deepEqual((await readLs(o.page, 'cardio_v1')).activities[0], broken, 'ilegível preservado');
  await o.ctx.close();
});

await test('evolução: chave ilegível esconde a Evolução e nada é gravado', async () => {
  const RAW = '{"version":1,"activities":[';
  const o = await openTreino({ ...BASE, cardio_v1: RAW });
  assert.equal(await o.page.locator('#cardio-progress').isVisible(), false);
  assert.equal(await o.page.$('#cardio-progress .cardio-stat'), null);
  assert.equal(await o.page.evaluate(() => localStorage.getItem('cardio_v1')), RAW);
  await o.ctx.close();
});

await test('evolução: tabela equivalente ao gráfico, que continua aberta quando a tela se redesenha', async () => {
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, activities: EVO } });
  assert.equal(await o.page.getAttribute('.cardio-bars', 'aria-hidden'), 'true', 'leitor de tela usa a tabela');
  await o.page.click('.cardio-chart-table summary');
  const rows = await o.page.$$eval('.cardio-chart-table tbody tr', trs => trs.map(tr => [...tr.cells].map(td => td.textContent)));
  assert.equal(rows.length, 8);
  assert.deepEqual(rows[7], ['30/11/2026 a 06/12/2026', '8,25 km', '2']);
  assert.deepEqual(rows[0], ['12/10/2026 a 18/10/2026', '0,00 km', '0']);
  await o.page.click('#treino-academia-card .wh-claim-btn');
  await o.page.waitForFunction(() => (JSON.parse(localStorage.getItem('habit_academia_v1') ?? '{}').logs ?? []).length === 1);
  assert.equal(await o.page.$eval('.cardio-chart-table', d => d.open), true);
  await o.ctx.close();
});

await test('evolução pelo teclado: Tab entre os filtros, Enter e Espaço escolhem', async () => {
  const o = await openTreino({ ...BASE, cardio_v1: { version: 1, activities: EVO } });
  await o.page.focus('#cardio-progress .cardio-filter-btn[data-filter="todas"]');
  await o.page.keyboard.press('Tab');
  assert.equal(await o.page.evaluate(() => document.activeElement.dataset.filter), 'corrida');
  await o.page.keyboard.press('Enter');
  assert.deepEqual(await pressed(o.page), ['corrida']);
  await o.page.keyboard.press('Tab');
  await o.page.keyboard.press('Space');
  assert.deepEqual(await pressed(o.page), ['caminhada']);
  assert.equal(await o.page.evaluate(() => document.activeElement.dataset.filter), 'caminhada');
  await o.ctx.close();
});

await test('evolução: a semana atual vira na segunda-feira, pelo relógio local', async () => {
  const data = { ...BASE, cardio_v1: { version: 1, activities: [act('s', 'corrida', '2026-12-06', 5000, 1500)] } };
  const sun = await openTreino(data, { clock: '2026-12-06T23:50:00-03:00' });   // domingo; em UTC já é segunda
  assert.equal(await sun.page.locator('.cardio-bar-col.is-current').getAttribute('data-week-start'), '2026-11-30');
  assert.deepEqual((await bars(sun.page)).slice(-1), [5000]);
  await sun.ctx.close();
  const mon = await openTreino(data, { clock: '2026-12-07T00:10:00-03:00' });
  assert.equal(await mon.page.locator('.cardio-bar-col.is-current').getAttribute('data-week-start'), '2026-12-07');
  assert.deepEqual((await bars(mon.page)).slice(-2), [5000, 0]);
  await mon.ctx.close();
});

await test('evolução no celular e no computador: sem rolagem lateral; filtros e indicadores visíveis', async () => {
  for (const viewport of [{ width: 375, height: 740 }, { width: 1280, height: 800 }]) {
    const o = await openTreino({ ...BASE, cardio_v1: { version: 1, activities: EVO } }, { viewport });
    await o.page.locator('#cardio-progress .cardio-bars').scrollIntoViewIfNeeded();
    for (const sel of ['.cardio-filter-btn[data-filter="caminhada"]', '.cardio-stat[data-stat="best-caminhada"]', '.cardio-bar-col:last-child .cardio-bar-label']) {
      assert.ok(await o.page.locator(`#cardio-progress ${sel}`).isVisible(), `${viewport.width}: ${sel}`);
    }
    await o.page.hover('.cardio-bar-col:last-child');
    const overflow = await o.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `${viewport.width}px: rolagem lateral de ${overflow}px`);
    await o.ctx.close();
  }
});
