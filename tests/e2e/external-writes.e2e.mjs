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
