// AUD-18 — XSS por aspas simples e por ids/valores do armazenamento.
// Antes: esc() não escapava ', e argumentos de onclick usavam esc() (que o
// navegador desfaz antes de rodar o JS) ou nem isso. Ids, metas, quantidades,
// tipo/horário de evento e unidade de carga entravam crus no HTML.
// Cada carga chama window.__pwn() se for executada. Os testes dirigem a
// interface de verdade: o texto tem de aparecer literal e os botões que
// recebem esses ids têm de continuar funcionando.
import assert from 'node:assert/strict';
import { open, openMusculacao, readLs, test } from './harness.mjs';
import { CLOCK, TODAY } from './fixtures/profiles.mjs';

const QUOTE = "x');__pwn();//";                  // fecha a string do onclick
const BSLASH = "\\');__pwn();//";                // barra invertida + aspa
const TAG = '"><img src=x onerror=__pwn()>';     // fecha o atributo
const SVG = "'><svg onload=__pwn()>";            // fecha atributo com aspa simples

const ID = {
  book: `livro${QUOTE}`, review: `res${TAG}`, note: `nota${BSLASH}`, event: `ev${SVG}`,
  exercise: `ex${QUOTE}${TAG}`, plan: `ficha${BSLASH}${TAG}`, session: `sess${QUOTE}`,
  set: `serie${SVG}`, waterLog: `agua${TAG}${QUOTE}`,
};
const iso = (d, h = '12') => `${d}T${h}:00:00.000Z`;
const PLAYER = { name: 'Ana', playerClass: 'mago', level: 3, xp: 10, hasChosenClass: true };

function maliciousProfile() {
  return {
    sched_v2: { player: PLAYER },
    biblioteca_v1: {
      books: [{ id: ID.book, title: TAG, author: QUOTE, totalPages: 300, pagesRead: 10, status: 'reading', coverUrl: '', rating: null, addedAt: iso('2026-11-01'), completedAt: null, xpBonusClaimed: false }],
      annualGoal: 12, goalBooksByYear: { 2026: [ID.book] },
    },
    biblioteca_resenhas_v1: { reviews: [{ id: ID.review, bookId: ID.book, text: `${BSLASH} ${TAG}`, page: 5, createdAt: iso('2026-11-02'), updatedAt: iso('2026-11-02') }] },
    diary_v1: [{ id: ID.note, text: `${TAG} ${SVG}`, createdAt: iso('2026-11-15') }],
    calendar_v1: [{ id: ID.event, title: TAG, date: TODAY, type: 'prova', time: '09:00', createdAt: iso('2026-11-10') }],
    musculacao_exercicios_v1: { custom: [{ id: ID.exercise, name: SVG, muscleGroups: ['costas'], equipment: QUOTE, isCustom: true, archived: false, createdAt: iso('2026-10-01') }] },
    musculacao_fichas_v1: { plans: [{ id: ID.plan, name: TAG, exercises: [{ exerciseId: ID.exercise, targetSets: 3, targetReps: 10, targetLoad: 20, targetLoadUnit: 'kg' }], createdAt: iso('2026-10-01'), updatedAt: iso('2026-10-01') }] },
    musculacao_sessoes_v1: {
      sessions: [{
        id: ID.session, planId: ID.plan, planName: TAG, date: '2026-11-14', startedAt: iso('2026-11-14', '20'), finishedAt: iso('2026-11-14', '21'), status: 'finalizado',
        entries: [{ exerciseId: ID.exercise, exerciseName: SVG, plannedSets: 3, plannedReps: 10, plannedLoad: 20, plannedLoadUnit: 'kg', sets: [{ id: ID.set, reps: 10, load: 20, loadUnit: 'kg', completed: true, createdAt: iso('2026-11-14', '20') }] }],
        notes: TAG, academiaHabitClaimed: true, createdAt: iso('2026-11-14', '20'), updatedAt: iso('2026-11-14', '21'),
      }],
    },
    habit_water_v1: { logs: [{ id: ID.waterLog, date: TODAY, amount: 250, createdAt: iso(TODAY), sourceBookId: null }], settings: { enabled: true } },
  };
}

async function openWatching(storage) {
  const opened = await open({ storage, clock: CLOCK });
  opened.fired = [];
  await opened.page.exposeFunction('__pwn', () => opened.fired.push(new Error().stack));
  opened.page.setDefaultTimeout(5000);
  return opened;
}
const nav = (page, view) => page.click(`#sidebar .nav-item[data-view="${view}"]`);
const settle = page => page.waitForTimeout(150);   // dá tempo a onerror/onload de imagem dispararem

await test('Biblioteca: título, autor e resenha maliciosos aparecem literais e os botões do livro funcionam', async () => {
  const o = await openWatching(maliciousProfile());
  const { page } = o;
  await nav(page, 'biblioteca');
  const card = page.locator('.bib-shelf-card').first();
  assert.ok((await card.textContent()).includes(TAG), 'título literal no cartão');

  await card.click();                                             // bibOpenDetail(id malicioso)
  assert.ok((await page.textContent('#biblioteca-view')).includes(QUOTE), 'autor literal no detalhe');
  assert.ok((await page.textContent('.bib-review-text')).includes(`${BSLASH} ${TAG}`), 'resenha literal');
  await page.locator('[onclick^="bibAddPages("]').first().click();
  assert.equal((await readLs(page, 'biblioteca_v1')).books[0].pagesRead, 15, 'páginas lançadas no livro certo');
  await page.locator('[onclick^="bibSetRating"]').nth(3).click();
  assert.equal((await readLs(page, 'biblioteca_v1')).books[0].rating, 4, 'avaliação gravada');
  await page.click('[onclick^="bibRemoveReview"]');
  assert.deepEqual((await readLs(page, 'biblioteca_resenhas_v1')).reviews, [], 'resenha excluída');
  await page.click('[onclick^="bibCloseDetail"]');

  await page.click(`[onclick="bibSetTab('meta')"]`);
  await page.click('[onclick^="bibRemoveFromGoalShelf"]');
  assert.deepEqual((await readLs(page, 'biblioteca_v1')).goalBooksByYear['2026'], [], 'removido da meta');
  await page.click('[onclick^="bibOpenGoalPicker"]');
  await page.click('[onclick^="bibAddToGoalShelf"]');
  assert.deepEqual((await readLs(page, 'biblioteca_v1')).goalBooksByYear['2026'], [ID.book], 'devolvido à meta');

  await settle(page);
  assert.deepEqual(o.fired, [], 'carga executada');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('Anotações: texto malicioso literal; editar, salvar e excluir com id malicioso', async () => {
  const o = await openWatching(maliciousProfile());
  const { page } = o;
  await nav(page, 'anotacoes');
  assert.equal(await page.textContent('#notes-card .diary-entry-text'), `${TAG} ${SVG}`);
  await page.click('#notes-card button[title="Editar"]');
  assert.equal(await page.inputValue('.diary-edit-textarea'), `${TAG} ${SVG}`, 'texto literal na edição');
  await page.fill('.diary-edit-textarea', `editada ${QUOTE}`);
  await page.click('.diary-edit-actions .btn-primary');
  assert.deepEqual((await readLs(page, 'diary_v1')).map(n => [n.id, n.text]), [[ID.note, `editada ${QUOTE}`]]);
  await page.click('#notes-card button[title="Excluir"]');
  assert.deepEqual(await readLs(page, 'diary_v1'), []);
  await settle(page);
  assert.deepEqual(o.fired, []);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('Calendário: evento malicioso literal; editar e excluir com id malicioso', async () => {
  const o = await openWatching(maliciousProfile());
  const { page } = o;
  await nav(page, 'calendario');
  await page.click('.calv-cell--today');
  assert.equal(await page.textContent('.calv-panel-event-title'), TAG);
  await page.click('[onclick^="calVOpenEdit"]');
  assert.equal(await page.inputValue('#calv-f-title'), TAG, 'título literal no formulário');
  await page.click('[onclick^="calVCancelForm"]');
  await page.click('[onclick^="calVDelete"]');
  assert.deepEqual(await readLs(page, 'calendar_v1'), []);
  await settle(page);
  assert.deepEqual(o.fired, []);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('Musculação: ficha, exercício e sessão com ids maliciosos — editar, treinar, séries e evolução', async () => {
  const o = await openWatching(maliciousProfile());
  const { page } = o;
  await openMusculacao(page);
  assert.ok((await page.textContent('.msc-plan-card-title')).includes(TAG), 'nome da ficha literal');
  await page.click('[onclick^="mscOpenEditForm"]');
  assert.equal(await page.inputValue('#msc-plan-name'), TAG);
  assert.equal(await page.textContent('.msc-ex-row-name'), SVG, 'exercício literal no editor');
  await page.click('[onclick="mscCancelEditor()"]');

  await page.click(`[onclick="mscSetTab('treino')"]`);
  await page.click('[onclick^="mscStartSessionFromPlan"]');
  await page.fill('#msc-set-new-reps-0', '8');
  await page.click('[onclick^="mscAddSet"]');
  let active = (await readLs(page, 'musculacao_sessoes_v1')).sessions.find(s => s.status === 'em_andamento');
  assert.equal(active.planId, ID.plan, 'sessão ligada à ficha certa');
  assert.equal(active.entries[0].exerciseId, ID.exercise);
  assert.equal(active.entries[0].sets.length, 1, 'série adicionada');
  await page.click('[onclick^="mscRemoveSet"]');
  active = (await readLs(page, 'musculacao_sessoes_v1')).sessions.find(s => s.status === 'em_andamento');
  assert.equal(active.entries[0].sets.length, 0, 'série removida');
  await page.click('[onclick^="mscFinishSession"]');
  assert.equal((await readLs(page, 'musculacao_sessoes_v1')).sessions.filter(s => s.status === 'finalizado').length, 2, 'treino finalizado');

  await page.click(`[onclick="mscSetTab('evolucao')"]`);
  await page.click('[onclick^="mscSelectProgressExercise"]');
  assert.ok((await page.textContent('#musculacao-view')).includes(SVG), 'nome literal na evolução');
  await settle(page);
  assert.deepEqual(o.fired, []);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('Água: remover um lançamento com id malicioso funciona', async () => {
  const o = await openWatching(maliciousProfile());
  const { page } = o;
  await page.click('#inicio-water-card .wh-log-del');
  assert.deepEqual((await readLs(page, 'habit_water_v1')).logs, []);
  await settle(page);
  assert.deepEqual(o.fired, []);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

// Valores que deveriam ser números ou opções fixas, adulterados no
// armazenamento (ou, no futuro, vindos de outro aparelho).
await test('valores adulterados (quantidade, meta, ofensiva, nível, tipo/horário, unidade, ano) não executam nada', async () => {
  const storage = maliciousProfile();
  storage.sched_v2 = { player: { ...PLAYER, level: TAG, xp: SVG } };
  storage.habit_water_v1 = { logs: [{ id: '1', date: TODAY, amount: TAG, createdAt: iso(TODAY) }], streak: SVG, bestStreak: TAG, settings: { enabled: true, goalAmount: SVG } };
  storage.habit_leitura_v1 = { logs: [{ id: '2', date: TODAY, amount: SVG, createdAt: iso(TODAY) }], streak: TAG, settings: { enabled: true, goalAmount: TAG } };
  storage.biblioteca_v1 = { ...storage.biblioteca_v1, annualGoal: TAG, goalBooksByYear: { [TAG]: [ID.book] } };
  storage.calendar_v1 = [{ id: '3', title: 'ok', date: TODAY, type: TAG, time: SVG, createdAt: iso(TODAY) }];
  storage.musculacao_sessoes_v1.sessions[0] = { ...storage.musculacao_sessoes_v1.sessions[0], status: 'em_andamento', finishedAt: null };
  storage.musculacao_sessoes_v1.sessions[0].entries[0].plannedLoadUnit = TAG;

  const o = await openWatching(storage);
  const { page } = o;
  for (const view of ['saude', 'missoes', 'perfil', 'calendario', 'biblioteca', 'treino', 'musculacao', 'dashboard']) {
    await (view === 'musculacao' ? openMusculacao(page) : nav(page, view));
    if (view === 'calendario') await page.click('.calv-cell--today');
    if (view === 'biblioteca') {
      await page.click(`[onclick="bibSetTab('meta')"]`);
      await page.locator('select[onchange^="bibSetGoalYear"]').selectOption(TAG);
      await page.click(`[onclick="bibSetTab('diario')"]`);
    }
    if (view === 'musculacao') await page.click(`[onclick="mscSetTab('treino')"]`);
    await settle(page);
  }
  assert.ok((await page.textContent('#inicio-water-card')).includes(TAG), 'quantidade adulterada aparece como texto');
  assert.deepEqual(o.fired, [], 'carga executada');
  await o.ctx.close();
});
