// Etapa 4 (contas e sincronização) — registros novos recebem UUID v4; os
// antigos mantêm o id exatamente como está ("30", "mh1a2b3"…), sem migração.
// Cada área cria um registro novo pela interface, ao lado dos antigos do
// perfil completo, e edita/exclui os dois formatos na mesma coleção.
import assert from 'node:assert/strict';
import { open, openMusculacao, readLs, test } from './harness.mjs';
import { CLOCK, fullProfile } from './fixtures/profiles.mjs';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const nav = (page, view) => page.click(`#sidebar .nav-item[data-view="${view}"]`);
const byId = (list, id) => list.find(x => x.id === id);

async function openFull() {
  const o = await open({ storage: fullProfile(), clock: CLOCK });
  o.page.setDefaultTimeout(5000);
  o.original = fullProfile();
  return o;
}
async function done(o) { assert.deepEqual(o.errors, []); await o.ctx.close(); }

await test('Biblioteca: livro e resenha novos ganham UUID; antigos e novos são editados e excluídos lado a lado', async () => {
  const o = await openFull(); const { page } = o;
  await nav(page, 'biblioteca');
  await page.click('[onclick="bibOpenAddForm()"]');
  await page.waitForFunction(() => document.activeElement?.id === 'bib-form-title');   // foco inicial já aplicado
  await page.fill('#bib-form-title', 'Livro novo');
  await page.fill('#bib-form-pages', '120');
  await page.click('[onclick^="bibSaveBook"]');
  let books = (await readLs(page, 'biblioteca_v1')).books;
  const novo = books.find(b => b.title === 'Livro novo');
  assert.match(novo.id, UUID_V4);
  assert.deepEqual(books.slice(0, 3).map(b => b.id), ['30', '31', '32'], 'ids antigos intactos');

  // Detalhe do livro novo: páginas e resenha nova (que aponta para o UUID).
  await page.click(`[onclick="bibOpenDetail('${novo.id}')"]`);
  await page.locator('[onclick^="bibAddPages("]').first().click();
  await page.click('[onclick^="bibOpenReviewForm"]');
  await page.fill('#bib-review-text', 'resenha nova');
  await page.click('[onclick^="bibSaveReview("]');
  let reviews = (await readLs(page, 'biblioteca_resenhas_v1')).reviews;
  const rNova = reviews.find(r => r.text === 'resenha nova');
  assert.match(rNova.id, UUID_V4);
  assert.equal(rNova.bookId, novo.id);
  await page.click('[onclick^="bibCloseDetail"]');

  // Detalhe do livro antigo "30": páginas e edição da resenha antiga "34".
  await page.click(`[onclick="bibOpenDetail('30')"]`);
  await page.locator('[onclick^="bibAddPages("]').first().click();
  await page.click(`[onclick="bibEditReview('34')"]`);
  await page.fill('#bib-review-edit-text-34', 'antiga editada');
  await page.click(`[onclick="bibSaveReviewEdit('34')"]`);
  await page.click('[onclick^="bibCloseDetail"]');

  books = (await readLs(page, 'biblioteca_v1')).books;
  assert.equal(byId(books, novo.id).pagesRead, 5);
  assert.equal(byId(books, '30').pagesRead, 250);
  assert.equal(byId(reviews = (await readLs(page, 'biblioteca_resenhas_v1')).reviews, '34').text, 'antiga editada');

  // Excluir o livro novo leva a resenha nova junto e não toca nos antigos.
  await page.click(`[onclick="bibOpenDetail('${novo.id}')"]`);
  await page.click(`[onclick="bibRemoveBook('${novo.id}')"]`);
  books = (await readLs(page, 'biblioteca_v1')).books;
  reviews = (await readLs(page, 'biblioteca_resenhas_v1')).reviews;
  assert.deepEqual(books.map(b => b.id), ['30', '31', '32']);
  assert.deepEqual(reviews.map(r => r.id), ['33', '34']);
  assert.deepEqual(byId(books, '31'), o.original.biblioteca_v1.books[1], 'livro antigo não tocado continua igual');
  assert.deepEqual(byId(reviews, '33'), o.original.biblioteca_resenhas_v1.reviews[0]);
  await done(o);
});

await test('Anotações: nota nova ganha UUID; antiga e nova editadas; excluir a nova mantém a antiga', async () => {
  const o = await openFull(); const { page } = o;
  await nav(page, 'anotacoes');
  await page.fill('#diary-input', 'nota nova');
  await page.click('.diary-add-btn');
  let notes = await readLs(page, 'diary_v1');
  const nova = notes.find(n => n.text === 'nota nova');
  assert.match(nova.id, UUID_V4);
  for (const [id, text] of [['mh1a2b3', 'antiga editada'], [nova.id, 'nova editada']]) {
    await page.click(`[onclick="diaryEdit('${id}')"]`);
    await page.fill('.diary-edit-textarea', text);
    await page.click(`.diary-edit-actions [onclick="diarySaveEdit('${id}')"]`);
  }
  await page.click(`[onclick="diaryDelete('${nova.id}')"]`);
  notes = await readLs(page, 'diary_v1');
  assert.deepEqual(notes.map(n => [n.id, n.text]), [['mh1a2b3', 'antiga editada'], ['mh1a2b4', o.original.diary_v1[1].text]]);
  await done(o);
});

await test('Calendário: evento novo ganha UUID; antigo e novo editados; excluir o novo mantém os antigos', async () => {
  const o = await openFull(); const { page } = o;
  await nav(page, 'calendario');
  await page.click('.calv-cell--today');
  await page.click('[onclick^="calVOpenAdd"]');
  await page.fill('#calv-f-title', 'Evento novo');
  await page.click('[onclick^="calVSaveForm"]');
  let events = await readLs(page, 'calendar_v1');
  const novo = events.find(e => e.title === 'Evento novo');
  assert.match(novo.id, UUID_V4);
  for (const [id, title] of [['61', 'Antigo editado'], [novo.id, 'Novo editado']]) {
    await page.click(`[onclick="calVOpenEdit('${id}')"]`);
    await page.fill('#calv-f-title', title);
    await page.click('[onclick^="calVSaveForm"]');
  }
  await page.click(`[onclick="calVDelete('${novo.id}')"]`);
  events = await readLs(page, 'calendar_v1');
  assert.deepEqual(events.map(e => e.id), ['60', '61', '62']);
  assert.equal(byId(events, '61').title, 'Antigo editado');
  assert.deepEqual(byId(events, '60'), o.original.calendar_v1[0], 'evento antigo não tocado continua igual');
  await done(o);
});

await test('Água: lançamento novo ganha UUID; remover o novo e o antigo pelo id', async () => {
  const o = await openFull(); const { page } = o;
  await page.locator('#inicio-water-card .wh-preset-btn').first().click();
  let logs = (await readLs(page, 'habit_water_v1')).logs;
  const novo = logs.at(-1);
  assert.match(novo.id, UUID_V4);
  assert.deepEqual(logs.slice(0, 3).map(l => l.id), ['20', '21', '22']);
  await page.click(`#inicio-water-card [onclick="waterRemoveLog('${novo.id}')"]`);
  await page.click(`#inicio-water-card [onclick="waterRemoveLog('22')"]`);
  logs = (await readLs(page, 'habit_water_v1')).logs;
  assert.deepEqual(logs.map(l => l.id), ['20', '21']);
  assert.deepEqual(logs, o.original.habit_water_v1.logs.slice(0, 2), 'lançamentos antigos iguais');
  await done(o);
});

await test('Musculação: treino da ficha antiga cria sessão e séries com UUID; sessões antigas intactas', async () => {
  const o = await openFull(); const { page } = o;
  await openMusculacao(page);
  await page.click(`[onclick="mscSetTab('treino')"]`);
  await page.click(`[onclick="mscStartSessionFromPlan('42')"]`);
  for (const reps of ['8', '6']) {
    await page.fill('#msc-set-new-reps-0', reps);
    await page.locator('[onclick^="mscAddSet"]').first().click();
  }
  let sessions = (await readLs(page, 'musculacao_sessoes_v1')).sessions;
  const nova = sessions.find(s => s.status === 'em_andamento');
  assert.match(nova.id, UUID_V4);
  assert.equal(nova.planId, '42', 'liga à ficha antiga pelo id antigo');
  assert.deepEqual(nova.entries.map(e => e.exerciseId), ['seed-supino-reto', '40'], 'exercícios: catálogo e antigo');
  const [s1, s2] = nova.entries[0].sets;
  assert.match(s1.id, UUID_V4);
  assert.match(s2.id, UUID_V4);
  await page.click(`[onclick*="mscRemoveSet('${nova.id}','seed-supino-reto','${s1.id}')"]`);
  await page.click(`[onclick="mscFinishSession('${nova.id}')"]`);
  sessions = (await readLs(page, 'musculacao_sessoes_v1')).sessions;
  assert.deepEqual(byId(sessions, nova.id).entries[0].sets.map(s => s.id), [s2.id]);
  assert.equal(byId(sessions, nova.id).status, 'finalizado');
  assert.deepEqual(sessions.slice(0, 2), o.original.musculacao_sessoes_v1.sessions, 'sessões antigas iguais');
  await done(o);
});
