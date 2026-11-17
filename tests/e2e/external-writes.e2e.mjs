// Etapa 2a (contas e sincronização) — Anotações e Calendário relêem o
// armazenamento antes de cada alteração. Antes, cada um carregava a lista uma
// vez e gravava essa cópia antiga por cima de tudo: o que outro escritor
// tivesse gravado nesse meio-tempo sumia. Aqui o "outro escritor" (outra aba
// que assumiu o controle; no futuro, a sincronização) grava direto no
// localStorage entre as ações, enquanto a interface é usada normalmente.
import assert from 'node:assert/strict';
import { open, readLs, test } from './harness.mjs';
import { CLOCK, TODAY } from './fixtures/profiles.mjs';

const PLAYER = { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true };
const note = (id, text) => ({ id, text, createdAt: '2026-11-10T12:00:00.000Z' });
const event = (id, title) => ({ id, title, date: TODAY, type: 'prova', time: null, createdAt: '2026-11-10T12:00:00.000Z' });

/** Grava por fora, como outro escritor faria. */
const writeExternally = (page, key, fn) => page.evaluate(([k, src]) => {
  const next = new Function('v', `return (${src})(v)`)(JSON.parse(localStorage.getItem(k) ?? '[]'));
  localStorage.setItem(k, JSON.stringify(next));
}, [key, fn.toString()]);

const nav = (page, view) => page.click(`#sidebar .nav-item[data-view="${view}"]`);
const texts = page => page.locator('#notes-card .diary-entry-text').allTextContents();

async function openWith(storage) {
  const o = await open({ storage: { sched_v2: { player: PLAYER }, ...storage }, clock: CLOCK });
  o.page.setDefaultTimeout(5000);
  return o;
}

// ── Anotações ────────────────────────────────────────────────────────────────

await test('Anotações: adicionar depois de uma gravação por fora mantém a anotação de fora', async () => {
  const { ctx, page, errors } = await openWith({ diary_v1: [note('a', 'antiga')] });
  await nav(page, 'anotacoes');
  await writeExternally(page, 'diary_v1', list => [...list, { id: 'b', text: 'de outro aparelho', createdAt: '2026-11-15T12:00:00.000Z' }]);
  await page.fill('#diary-input', 'local');
  await page.click('.diary-add-btn');
  assert.deepEqual((await readLs(page, 'diary_v1')).map(n => n.text), ['antiga', 'de outro aparelho', 'local']);
  assert.deepEqual(await texts(page), ['local', 'de outro aparelho', 'antiga'], 'a tela mostra as três');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Anotações: excluir uma anotação não desfaz a edição que outro fez em outra', async () => {
  const { ctx, page, errors } = await openWith({ diary_v1: [note('a', 'A'), note('b', 'B')] });
  await nav(page, 'anotacoes');
  await writeExternally(page, 'diary_v1', list => list.map(n => (n.id === 'b' ? { ...n, text: 'B editada fora' } : n)));
  await page.locator('#notes-card .diary-entry', { hasText: /^\s*A/ }).locator('button[title="Excluir"]').click();
  assert.deepEqual((await readLs(page, 'diary_v1')).map(n => [n.id, n.text]), [['b', 'B editada fora']]);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Anotações: salvar a edição de uma anotação excluída por fora não a ressuscita e não perde o texto', async () => {
  const { ctx, page, errors } = await openWith({ diary_v1: [note('a', 'A'), note('b', 'B')] });
  await nav(page, 'anotacoes');
  await page.locator('#notes-card .diary-entry', { hasText: /^\s*A/ }).locator('button[title="Editar"]').click();
  await page.fill('.diary-edit-textarea', 'A editada');
  await writeExternally(page, 'diary_v1', list => list.filter(n => n.id !== 'a'));
  await page.click('.diary-edit-actions .btn-primary');
  const saved = await readLs(page, 'diary_v1');
  assert.ok(!saved.some(n => n.id === 'a'), 'a anotação excluída voltou');
  assert.deepEqual(saved.map(n => n.text), ['B', 'A editada'], 'o texto digitado virou anotação nova');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Anotações: voltar à tela mostra o que foi gravado por fora', async () => {
  const { ctx, page, errors } = await openWith({ diary_v1: [note('a', 'A')] });
  await nav(page, 'anotacoes');
  await writeExternally(page, 'diary_v1', list => [...list, { id: 'b', text: 'nova de fora', createdAt: '2026-11-15T12:00:00.000Z' }]);
  await nav(page, 'dashboard');
  await nav(page, 'anotacoes');
  assert.deepEqual(await texts(page), ['nova de fora', 'A']);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Anotações: anotação antiga sem id pode ser editada e excluída', async () => {
  const { ctx, page, errors } = await openWith({ diary_v1: [{ text: 'sem id', createdAt: '2026-11-01T12:00:00.000Z' }, note('b', 'B')] });
  await nav(page, 'anotacoes');
  await page.locator('#notes-card .diary-entry', { hasText: 'sem id' }).locator('button[title="Editar"]').click();
  await page.fill('.diary-edit-textarea', 'sem id editada');
  await page.click('.diary-edit-actions .btn-primary');
  assert.deepEqual((await readLs(page, 'diary_v1')).map(n => n.text), ['sem id editada', 'B']);
  await page.locator('#notes-card .diary-entry', { hasText: 'sem id editada' }).locator('button[title="Excluir"]').click();
  assert.deepEqual((await readLs(page, 'diary_v1')).map(n => n.text), ['B']);
  assert.deepEqual(errors, []);
  await ctx.close();
});

// ── Calendário ───────────────────────────────────────────────────────────────

async function openDay(page) {
  await nav(page, 'calendario');
  await page.click('.calv-cell--today');
}

await test('Calendário: criar um evento depois de uma gravação por fora mantém o evento de fora', async () => {
  const { ctx, page, errors } = await openWith({ calendar_v1: [event('a', 'Antigo')] });
  await openDay(page);
  await writeExternally(page, 'calendar_v1', list => [...list, { id: 'b', title: 'De outro aparelho', date: '2026-11-16', type: 'meta', time: null, createdAt: '2026-11-15T12:00:00.000Z' }]);
  await page.click('[onclick^="calVOpenAdd"]');
  await page.fill('#calv-f-title', 'Local');
  await page.click('[onclick^="calVSaveForm"]');
  assert.deepEqual((await readLs(page, 'calendar_v1')).map(e => e.title), ['Antigo', 'De outro aparelho', 'Local']);
  assert.equal(await page.locator('.calv-panel-event-title').count(), 3, 'a tela mostra os três');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Calendário: excluir um evento não desfaz a edição que outro fez em outro', async () => {
  const { ctx, page, errors } = await openWith({ calendar_v1: [event('a', 'A'), event('b', 'B')] });
  await openDay(page);
  await writeExternally(page, 'calendar_v1', list => list.map(e => (e.id === 'b' ? { ...e, title: 'B editado fora' } : e)));
  await page.click(`[onclick="calVDelete('a')"]`);
  assert.deepEqual((await readLs(page, 'calendar_v1')).map(e => [e.id, e.title]), [['b', 'B editado fora']]);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Calendário: salvar a edição de um evento excluído por fora não o ressuscita e não perde o texto', async () => {
  const { ctx, page, errors } = await openWith({ calendar_v1: [event('a', 'A'), event('b', 'B')] });
  await openDay(page);
  await page.click(`[onclick="calVOpenEdit('a')"]`);
  await page.fill('#calv-f-title', 'A editado');
  await writeExternally(page, 'calendar_v1', list => list.filter(e => e.id !== 'a'));
  await page.click('[onclick^="calVSaveForm"]');
  const saved = await readLs(page, 'calendar_v1');
  assert.ok(!saved.some(e => e.id === 'a'), 'o evento excluído voltou');
  assert.deepEqual(saved.map(e => e.title), ['B', 'A editado'], 'o texto digitado virou evento novo');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Calendário: escolher o dia de novo mostra o que foi gravado por fora', async () => {
  const { ctx, page, errors } = await openWith({ calendar_v1: [] });
  await openDay(page);
  await writeExternally(page, 'calendar_v1', () => [{ id: 'x', title: 'Chegou de fora', date: '2026-11-16', type: 'entrega', time: '08:00', createdAt: '2026-11-15T12:00:00.000Z' }]);
  await page.click('.calv-cell--today');
  assert.equal(await page.textContent('.calv-panel-event-title'), 'Chegou de fora');
  assert.equal(await page.locator('.calv-cell--today .calv-dot').count(), 1, 'o ponto aparece na grade');
  assert.deepEqual(errors, []);
  await ctx.close();
});

// ── Registros antigos SEM id: o id vem do conteúdo, não da posição ───────────
// (manutenção da Etapa 2a). Um id por posição se deslocava quando outro
// escritor inseria, removia ou reordenava algo antes do registro, e a edição
// ou a exclusão caía em outro registro.
import { legacyIdFor } from '../../shared/utils.js';

const legacyNote = (text, day) => ({ text, createdAt: `2026-11-0${day}T12:00:00.000Z` });
const legacyEvent = (title, day = 1) => ({ title, date: TODAY, type: 'prova', time: null, createdAt: `2026-11-0${day}T12:00:00.000Z` });
const NEW_NOTE = { id: 'n', text: 'nova de fora', createdAt: '2026-11-15T12:00:00.000Z' };
const NEW_EVENT = { id: 'n', title: 'novo de fora', date: TODAY, type: 'meta', time: null, createdAt: '2026-11-15T12:00:00.000Z' };
const noteEntry = (page, text) => page.locator('#notes-card .diary-entry', { hasText: text });
const panelEvent = (page, title) => page.locator('.calv-panel-event', { hasText: title });
const noteTexts = async page => (await readLs(page, 'diary_v1')).map(n => n.text);
const eventTitles = async page => (await readLs(page, 'calendar_v1')).map(e => e.title);

/** Edita a anotação `target`, deixa `external` gravar por fora e salva. */
async function editNoteWithExternal(storage, target, newText, external) {
  const o = await openWith({ diary_v1: storage });
  await nav(o.page, 'anotacoes');
  await noteEntry(o.page, target).locator('button[title="Editar"]').first().click();
  await o.page.fill('.diary-edit-textarea', newText);
  await writeExternally(o.page, 'diary_v1', external);
  await o.page.click('.diary-edit-actions .btn-primary');
  return o;
}
async function editEventWithExternal(storage, target, newTitle, external) {
  const o = await openWith({ calendar_v1: storage });
  await openDay(o.page);
  await panelEvent(o.page, target).locator('[onclick^="calVOpenEdit"]').first().click();
  await o.page.fill('#calv-f-title', newTitle);
  await writeExternally(o.page, 'calendar_v1', external);
  await o.page.click('[onclick^="calVSaveForm"]');
  return o;
}
async function done(o) { assert.deepEqual(o.errors, []); await o.ctx.close(); }

await test('sem id · Anotações D1: inserção externa antes; salvar a edição atualiza o próprio registro', async () => {
  const o = await editNoteWithExternal([legacyNote('velha sem id', 1)], 'velha sem id', 'velha EDITADA', l => [{ id: 'n', text: 'nova de fora', createdAt: '2026-11-15T12:00:00.000Z' }, ...l]);
  assert.deepEqual(await noteTexts(o.page), ['nova de fora', 'velha EDITADA']);
  await done(o);
});

await test('sem id · Anotações D2: duas sem id, inserção antes; editar a 2ª não toca na 1ª', async () => {
  const o = await editNoteWithExternal([legacyNote('A sem id', 1), legacyNote('B sem id', 2)], 'B sem id', 'B EDITADA', l => [{ id: 'n', text: 'nova de fora', createdAt: '2026-11-15T12:00:00.000Z' }, ...l]);
  assert.deepEqual(await noteTexts(o.page), ['nova de fora', 'A sem id', 'B EDITADA']);
  await done(o);
});

await test('sem id · Anotações D3: duas sem id, inserção antes; excluir a 2ª exclui a 2ª', async () => {
  const o = await openWith({ diary_v1: [legacyNote('A sem id', 1), legacyNote('B sem id', 2)] });
  await nav(o.page, 'anotacoes');
  await writeExternally(o.page, 'diary_v1', l => [{ id: 'n', text: 'nova de fora', createdAt: '2026-11-15T12:00:00.000Z' }, ...l]);
  await noteEntry(o.page, 'B sem id').locator('button[title="Excluir"]').click();
  assert.deepEqual(await noteTexts(o.page), ['nova de fora', 'A sem id']);
  await done(o);
});

await test('sem id · Anotações D4: remoção externa antes; salvar a edição atualiza o próprio registro', async () => {
  const o = await editNoteWithExternal([note('x', 'com id'), legacyNote('A sem id', 1), legacyNote('B sem id', 2)], 'B sem id', 'B EDITADA', l => l.filter(n => n.id !== 'x'));
  assert.deepEqual(await noteTexts(o.page), ['A sem id', 'B EDITADA']);
  await done(o);
});

await test('sem id · Anotações D5: reordenação externa; editar a 1ª atualiza a 1ª', async () => {
  const o = await editNoteWithExternal([legacyNote('A sem id', 1), legacyNote('B sem id', 2)], 'A sem id', 'A EDITADA', l => [...l].reverse());
  assert.deepEqual(await noteTexts(o.page), ['B sem id', 'A EDITADA']);
  await done(o);
});

await test('sem id · Calendário C1: inserção externa antes; salvar a edição atualiza o próprio evento', async () => {
  const o = await editEventWithExternal([legacyEvent('velho sem id')], 'velho sem id', 'velho EDITADO', l => [{ id: 'n', title: 'novo de fora', date: '2026-11-16', type: 'meta', time: null, createdAt: '2026-11-15T12:00:00.000Z' }, ...l]);
  assert.deepEqual(await eventTitles(o.page), ['novo de fora', 'velho EDITADO']);
  await done(o);
});

await test('sem id · Calendário C2: dois sem id, inserção antes; editar o 2º não toca no 1º', async () => {
  const o = await editEventWithExternal([legacyEvent('A sem id', 1), legacyEvent('B sem id', 2)], 'B sem id', 'B EDITADO', l => [{ id: 'n', title: 'novo de fora', date: '2026-11-16', type: 'meta', time: null, createdAt: '2026-11-15T12:00:00.000Z' }, ...l]);
  assert.deepEqual(await eventTitles(o.page), ['novo de fora', 'A sem id', 'B EDITADO']);
  await done(o);
});

await test('sem id · Calendário C3: dois sem id, inserção antes; excluir o 2º exclui o 2º', async () => {
  const o = await openWith({ calendar_v1: [legacyEvent('A sem id', 1), legacyEvent('B sem id', 2)] });
  await openDay(o.page);
  await writeExternally(o.page, 'calendar_v1', l => [{ id: 'n', title: 'novo de fora', date: '2026-11-16', type: 'meta', time: null, createdAt: '2026-11-15T12:00:00.000Z' }, ...l]);
  await panelEvent(o.page, 'B sem id').locator('[onclick^="calVDelete"]').click();
  assert.deepEqual(await eventTitles(o.page), ['novo de fora', 'A sem id']);
  await done(o);
});

await test('sem id · registros idênticos: editar um deles não altera nem perde o outro', async () => {
  const twin = legacyNote('gêmea', 3);
  const o = await editNoteWithExternal([twin, twin], 'gêmea', 'gêmea EDITADA', l => [{ id: 'n', text: 'nova de fora', createdAt: '2026-11-15T12:00:00.000Z' }, ...l]);
  assert.deepEqual((await noteTexts(o.page)).sort(), ['gêmea', 'gêmea EDITADA', 'nova de fora'].sort());
  await done(o);

  const twinEv = legacyEvent('gêmeo', 3);
  const c = await editEventWithExternal([twinEv, twinEv], 'gêmeo', 'gêmeo EDITADO', l => l);
  assert.deepEqual((await eventTitles(c.page)).sort(), ['gêmeo', 'gêmeo EDITADO'].sort());
  await done(c);
});

await test('sem id · registro alterado por fora durante a edição: a alteração de fora fica e a local vira item novo', async () => {
  const o = await editNoteWithExternal([legacyNote('A sem id', 1)], 'A sem id', 'A editada aqui', l => l.map(n => ({ ...n, text: 'A alterada fora' })));
  assert.deepEqual(await noteTexts(o.page), ['A alterada fora', 'A editada aqui']);
  await done(o);

  const c = await editEventWithExternal([legacyEvent('A sem id')], 'A sem id', 'A editado aqui', l => l.map(e => ({ ...e, title: 'A alterado fora' })));
  assert.deepEqual(await eventTitles(c.page), ['A alterado fora', 'A editado aqui']);
  await done(c);
});

await test('sem id · o navegador calcula o mesmo id que o Node para o mesmo registro (aba ou aparelho)', async () => {
  const raw = legacyNote('mesmo id em todo lugar', 4);
  const expected = legacyIdFor(raw, new Map());
  const o = await openWith({ diary_v1: [raw] });
  await nav(o.page, 'anotacoes');
  assert.equal(await o.page.locator('#notes-card .diary-entry').evaluate(el => el.id), `diary-e-${expected}`);
  await noteEntry(o.page, 'mesmo id').locator('button[title="Editar"]').click();
  await o.page.fill('.diary-edit-textarea', 'gravada');
  await o.page.click('.diary-edit-actions .btn-primary');
  assert.deepEqual((await readLs(o.page, 'diary_v1')).map(n => n.id), [expected], 'o id gravado é o mesmo');
  await done(o);
});

await test('compatibilidade: ids existentes (numéricos, curtos, longos) nunca mudam e os demais campos ficam', async () => {
  const existing = [note('57', 'numérico'), note('mh1a2b3', 'curto'), note('3f2a9c1e-77aa-4c1b-9d10-0b9e2f6a4c21', 'longo'), legacyNote('sem id', 5)];
  const o = await openWith({ diary_v1: existing });
  await nav(o.page, 'anotacoes');
  await noteEntry(o.page, 'sem id').locator('button[title="Excluir"]').click();
  assert.deepEqual(await readLs(o.page, 'diary_v1'), existing.slice(0, 3), 'anotações com id gravadas iguais');
  await done(o);

  const events = [event('57', 'numérico'), { ...event('mh1a2b3', 'curto'), time: '08:30', type: 'entrega' }, legacyEvent('sem id')];
  const c = await openWith({ calendar_v1: events });
  await openDay(c.page);
  await panelEvent(c.page, 'sem id').locator('[onclick^="calVDelete"]').click();
  assert.deepEqual(await readLs(c.page, 'calendar_v1'), events.slice(0, 2), 'eventos com id gravados iguais');
  await done(c);
});
