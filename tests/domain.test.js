import assert from 'node:assert/strict';

import { createBook }                               from '../domain/entities/book.js';
import { calcBookPct, applyPages, applyStatusChange, calcPagesToApply } from '../domain/services/bookProgressCalculator.js';
import { filterBooks, sortBooks }                   from '../domain/services/bookFilter.js';
import { isValidImageUrl, setUidFloor, raiseUidFloor, uid, newId, asArray, fmtD } from '../shared/utils.js';
import { createCalendarEvent }                      from '../domain/entities/calendarEvent.js';
import { createReview }                             from '../domain/entities/review.js';
import {
  isValidReviewText, isValidReviewPage,
  sortReviewsByPage, sortReviewsByDate, groupReviewsByBook,
}                                                    from '../domain/services/reviewValidator.js';
import { makeReviewUseCases }                       from '../application/useCases/reviewUseCases.js';
import {
  getGoalBookIds, addBookToGoal, removeBookFromGoal, calcGoalShelfStats,
}                                                    from '../domain/services/annualGoalShelf.js';
import { makeBookUseCases }                         from '../application/useCases/bookUseCases.js';
import { createHabitLog }                           from '../domain/entities/habitLog.js';
import { makeHabitUseCases }                        from '../application/useCases/habitUseCases.js';
import { calcTodayAmount, sessionHabitDate, consecutiveRunEndingAt } from '../domain/services/habitStreakCalculator.js';
import {
  aggregateByDay, aggregateByMonth, calcAverageOnActiveDays, recentLogs,
}                                                    from '../domain/services/readingHistoryAnalyzer.js';
import { makeReadingHistoryUseCases }               from '../application/useCases/readingHistoryUseCases.js';
import { HABIT_CONFIGS, DEFAULT_EXERCISE_CATALOG, MUSCLE_GROUPS } from '../shared/constants.js';
import { createExercise }                           from '../domain/entities/exercise.js';
import { createWorkoutPlan, normalizePlanExercise } from '../domain/entities/workoutPlan.js';
import {
  isValidPlanName, isValidPlanExercises, isValidTargetSets, isValidTargetReps, isValidTargetLoad,
  validatePlanExercise, validatePlan, reorderExercises,
}                                                    from '../domain/services/workoutPlanValidator.js';
import { filterExercises }                          from '../domain/services/exerciseCatalogFilter.js';
import { makeWorkoutPlanUseCases }                  from '../application/useCases/workoutPlanUseCases.js';
import { makeExerciseUseCases }                     from '../application/useCases/exerciseUseCases.js';
import { createWorkoutSession, normalizeSessionEntry, normalizeSet } from '../domain/entities/workoutSession.js';
import { isValidReps, isValidLoad, isValidLoadUnit, validateSet } from '../domain/services/workoutSetValidator.js';
import { finishSessionTransition, reopenSessionTransition } from '../domain/services/workoutSessionStateMachine.js';
import { buildSessionFromPlan, buildAdhocSession }  from '../domain/services/workoutSessionBuilder.js';
import { makeWorkoutSessionUseCases }               from '../application/useCases/workoutSessionUseCases.js';
import {
  validSets, normalizeUnitKey, groupSetsByUnit, calcSessionVolume, getExerciseSessions,
  getLastLoad, getMaxLoadByUnit, getLoadHistoryByUnit, getVolumeHistory, compareSessions,
}                                                    from '../domain/services/workoutProgressAnalyzer.js';
import { makeWorkoutProgressUseCases }              from '../application/useCases/workoutProgressUseCases.js';
import { createDiaryRenderer }                      from '../adapters/driving/ui/diaryRenderer.js';
import { createCalendarRepository }                 from '../adapters/driven/calendarRepository.js';
import { createCalendarViewController }             from '../adapters/driving/ui/calendarViewController.js';
import { esc, jsArg, legacyIdFor }                  from '../shared/utils.js';
import { validatePlayer }                           from '../domain/services/playerValidator.js';
import { createPlayer }                             from '../domain/entities/player.js';
import { PLAYER as FIXTURE_PLAYER, CORRUPT_VARIANTS, fullProfile, LEGACY_ACADEMIC } from './e2e/fixtures/profiles.mjs';
import { BACKUP_KEYS, buildBackup, verifyBackup, backupFileName } from '../domain/services/backupBuilder.js';
import { createBackupExporter }                     from '../adapters/driving/ui/backupExporter.js';
import { createHash }                               from 'node:crypto';
import fs                                           from 'node:fs';

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
    failed++;
  }
}

// ── createBook (normalização/compatibilidade) ────────────────────────────────
console.log('\n[createBook]');

test('livro antigo (sem campos novos) é normalizado com defaults seguros', () => {
  const old = { id: '9', title: 'Dom Quixote', totalPages: 300, pagesRead: 300, status: 'done' };
  const book = createBook(old);
  assert.equal(book.author, '');
  assert.equal(book.coverUrl, '');
  assert.equal(book.rating, null);
  assert.equal(book.xpBonusClaimed, false);
  assert.equal(book.status, 'done');
  assert.equal(book.pagesRead, 300);
});

test('status inválido cai no default calculado por pagesRead/totalPages', () => {
  const book = createBook({ title: 'X', totalPages: 100, pagesRead: 50, status: 'bagulho' });
  assert.equal(book.status, 'reading');
});

test('rating fora de 1-5 é descartado (null)', () => {
  const book = createBook({ title: 'X', totalPages: 10, rating: 9 });
  assert.equal(book.rating, null);
});

// ── bookProgressCalculator ────────────────────────────────────────────────────
console.log('\n[bookProgressCalculator]');

test('calcBookPct calcula porcentagem corretamente', () => {
  const book = createBook({ title: 'X', totalPages: 200, pagesRead: 50 });
  assert.equal(calcBookPct(book), 25);
});

test('applyPages soma páginas sem completar o livro', () => {
  const book = createBook({ title: 'X', totalPages: 100, pagesRead: 10 });
  const { book: updated, completed, bonusAwarded } = applyPages(book, 20);
  assert.equal(updated.pagesRead, 30);
  assert.equal(completed, false);
  assert.equal(bonusAwarded, false);
});

test('applyPages nunca excede totalPages', () => {
  const book = createBook({ title: 'X', totalPages: 100, pagesRead: 90 });
  const { book: updated } = applyPages(book, 500);
  assert.equal(updated.pagesRead, 100);
});

test('applyPages ao cruzar o total concede o bônus uma única vez', () => {
  let book = createBook({ title: 'X', totalPages: 100, pagesRead: 90 });
  const first = applyPages(book, 10);
  assert.equal(first.completed, true);
  assert.equal(first.bonusAwarded, true);
  assert.equal(first.book.xpBonusClaimed, true);

  // Registrar mais páginas (ex: edição) não paga de novo
  const second = applyPages(first.book, 10);
  assert.equal(second.completed, false);
  assert.equal(second.bonusAwarded, false);
});

test('applyStatusChange para done força pagesRead = totalPages e paga bônus uma vez', () => {
  const book = createBook({ title: 'X', totalPages: 100, pagesRead: 10, status: 'quero_ler' });
  const result = applyStatusChange(book, 'done');
  assert.equal(result.book.pagesRead, 100);
  assert.equal(result.completed, true);
  assert.equal(result.bonusAwarded, true);
});

test('reabrir e completar de novo não paga o bônus duas vezes', () => {
  const book = createBook({ title: 'X', totalPages: 100, pagesRead: 100, status: 'done', xpBonusClaimed: true });
  const reopened = applyStatusChange(book, 'reading');
  assert.equal(reopened.book.xpBonusClaimed, true, 'flag permanece true após reabrir');

  const completedAgain = applyStatusChange(reopened.book, 'done');
  assert.equal(completedAgain.bonusAwarded, false);
});

test('status abandonado não concede XP', () => {
  const book = createBook({ title: 'X', totalPages: 100, pagesRead: 100, status: 'done', xpBonusClaimed: true });
  const result = applyStatusChange(book, 'abandonado');
  assert.equal(result.bonusAwarded, false);
  assert.equal(result.book.completedAt, null);
});

test('applyPages ignora quantidade inválida (<=0)', () => {
  const book = createBook({ title: 'X', totalPages: 100, pagesRead: 10 });
  const { book: updated, bonusAwarded } = applyPages(book, -5);
  assert.equal(updated.pagesRead, 10);
  assert.equal(bonusAwarded, false);
});

// BUG-01 (auditoria) — calcPagesToApply nunca deixa registrar no hábito de
// leitura mais páginas do que o livro realmente tinha pra avançar.
test('calcPagesToApply: caso normal, dentro do limite, retorna o valor cheio', () => {
  const book = createBook({ title: 'X', totalPages: 100, pagesRead: 10 });
  assert.equal(calcPagesToApply(book, 20), 20);
});

test('calcPagesToApply: conclusão exata (pages bate certinho com o restante)', () => {
  const book = createBook({ title: 'X', totalPages: 100, pagesRead: 90 });
  assert.equal(calcPagesToApply(book, 10), 10);
});

test('calcPagesToApply: excesso é limitado ao que resta — cenário do BUG-01 (livro de 10 páginas, +20)', () => {
  const book = createBook({ title: 'X', totalPages: 10, pagesRead: 0 });
  assert.equal(calcPagesToApply(book, 20), 10);
});

test('calcPagesToApply: livro já concluído (0 restante) retorna 0, mesmo com pages > 0', () => {
  const book = createBook({ title: 'X', totalPages: 100, pagesRead: 100, status: 'done' });
  assert.equal(calcPagesToApply(book, 20), 0);
});

test('calcPagesToApply: pages inválido (<=0 ou não-finito) retorna 0', () => {
  const book = createBook({ title: 'X', totalPages: 100, pagesRead: 10 });
  assert.equal(calcPagesToApply(book, 0), 0);
  assert.equal(calcPagesToApply(book, -5), 0);
  assert.equal(calcPagesToApply(book, NaN), 0);
});

test('calcPagesToApply: livro ausente (não encontrado) retorna 0', () => {
  assert.equal(calcPagesToApply(null, 20), 0);
});

// ── bookFilter ────────────────────────────────────────────────────────────────
console.log('\n[bookFilter]');

const shelf = [
  createBook({ title: 'Dom Quixote', author: 'Cervantes', totalPages: 300, pagesRead: 300, status: 'done' }),
  createBook({ title: 'O Hobbit', author: 'Tolkien', totalPages: 300, pagesRead: 100, status: 'reading' }),
  createBook({ title: 'Duna', author: 'Herbert', totalPages: 400, pagesRead: 0, status: 'quero_ler' }),
];

test('filterBooks por busca de título (case-insensitive)', () => {
  const result = filterBooks(shelf, { query: 'hobbit' });
  assert.equal(result.length, 1);
  assert.equal(result[0].title, 'O Hobbit');
});

test('filterBooks por busca de autor', () => {
  const result = filterBooks(shelf, { query: 'tolkien' });
  assert.equal(result.length, 1);
});

test('filterBooks por status', () => {
  const result = filterBooks(shelf, { status: 'quero_ler' });
  assert.equal(result.length, 1);
  assert.equal(result[0].title, 'Duna');
});

test('sortBooks por progresso (decrescente)', () => {
  const result = sortBooks(shelf, 'progress');
  assert.equal(result[0].title, 'Dom Quixote'); // 100%
});

test('sortBooks por título (alfabética)', () => {
  const result = sortBooks(shelf, 'title');
  assert.equal(result[0].title, 'Dom Quixote');
  assert.equal(result[1].title, 'Duna');
  assert.equal(result[2].title, 'O Hobbit');
});

// ── isValidImageUrl ───────────────────────────────────────────────────────────
console.log('\n[isValidImageUrl]');

test('aceita URL http/https válida', () => {
  assert.ok(isValidImageUrl('https://exemplo.com/capa.jpg'));
});

test('rejeita esquema javascript:', () => {
  assert.equal(isValidImageUrl('javascript:alert(1)'), false);
});

test('rejeita string vazia ou inválida', () => {
  assert.equal(isValidImageUrl(''), false);
  assert.equal(isValidImageUrl('nem-url'), false);
});

// ── asArray (BUG-02, auditoria) ──────────────────────────────────────────────
console.log('\n[asArray]');

test('asArray preserva um array válido', () => {
  assert.deepEqual(asArray([1, 2, 3]), [1, 2, 3]);
});

test('asArray normaliza null/undefined/string/número/objeto pra array vazio', () => {
  assert.deepEqual(asArray(null), []);
  assert.deepEqual(asArray(undefined), []);
  assert.deepEqual(asArray('oops'), []);
  assert.deepEqual(asArray(42), []);
  assert.deepEqual(asArray({ a: 1 }), []);
});

// ── Regressão — colisão de IDs entre sched_v2 e dados fora dele ─────────────
// Bug real reportado: dois livros ("Verity" e "1984") acabaram com o mesmo
// `id` depois de um reload, porque setUidFloor() só conhecia o sched_v2 e
// nunca soube dos livros (chave separada `biblioteca_v1`). O painel de
// detalhe então sempre abria o primeiro livro que batia no find() — não o
// livro clicado. raiseUidFloor() fecha esse buraco (Regra #11).
console.log('\n[Regressão — anti-colisão de IDs (Regra #11)]');

test('raiseUidFloor nunca abaixa o contador, só eleva (idempotente/monotônico)', () => {
  const before = Number(uid());
  raiseUidFloor([String(before - 100)]); // valor menor não deve abaixar nada
  const after = Number(uid());
  assert.ok(after > before, 'o contador deve continuar avançando normalmente');
});

test('livro novo nunca colide com o ID de um livro já persistido (cenário Verity vs 1984)', () => {
  // ID numérico "alto", como qualquer ID real gerado por uid() numa sessão
  // anterior — simula "1984" já persistido, bem à frente do contador atual.
  const existing1984Id = String(Number(uid()) + 500);
  const existing1984 = createBook({
    id: existing1984Id, title: '1984', totalPages: 328, pagesRead: 328, status: 'done',
  });

  // Simula o reload: sched_v2 praticamente vazio (poucas tarefas) — sozinho
  // NÃO protege o ID do livro acima (é exatamente o bug original).
  setUidFloor({ tasks: [], routine: [], energy: [], schedule: [], grades: [] });

  // Correção: eleva o contador também pelos IDs de livros persistidos (o
  // que main.js faz no boot via bookRepo.load()).
  raiseUidFloor([existing1984.id]);

  // Cadastra "Verity" logo após o "reload" simulado.
  const verity = createBook({ title: 'Verity', totalPages: 300 });

  assert.notEqual(verity.id, existing1984.id, 'Verity não pode reusar o ID de 1984 após o reload');
  // Etapa 4: livro novo recebe UUID v4 (newId), que nunca coincide com um id
  // numérico antigo — a garantia de não colidir deixou de depender do
  // contador. O contador continua sendo elevado (compatibilidade, Regra #11).
  assert.match(verity.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.ok(Number(uid()) > Number(existing1984.id), 'o contador foi elevado além do id antigo');
});

// ── createReview ──────────────────────────────────────────────────────────────
console.log('\n[createReview]');

test('createReview normaliza página inválida (≤0 ou decimal) pra null', () => {
  assert.equal(createReview({ bookId: '1', text: 'x', page: -5 }).page, null);
  assert.equal(createReview({ bookId: '1', text: 'x', page: 0 }).page, null);
  assert.equal(createReview({ bookId: '1', text: 'x', page: 2.5 }).page, null);
});

test('createReview preserva página inteira positiva válida', () => {
  assert.equal(createReview({ bookId: '1', text: 'x', page: 42 }).page, 42);
});

test('createReview seta updatedAt = createdAt quando não informado', () => {
  const r = createReview({ bookId: '1', text: 'ok' });
  assert.equal(r.updatedAt, r.createdAt);
});

// ── reviewValidator ───────────────────────────────────────────────────────────
console.log('\n[reviewValidator]');

test('isValidReviewText rejeita vazio e espaços em branco', () => {
  assert.equal(isValidReviewText(''), false);
  assert.equal(isValidReviewText('   '), false);
  assert.equal(isValidReviewText(undefined), false);
  assert.equal(isValidReviewText('bom livro'), true);
});

test('isValidReviewPage aceita null — resenha geral', () => {
  assert.equal(isValidReviewPage(null, { totalPages: 100 }), true);
  assert.equal(isValidReviewPage(undefined, { totalPages: 100 }), true);
});

test('isValidReviewPage rejeita zero, negativo e decimal', () => {
  assert.equal(isValidReviewPage(0, { totalPages: 100 }), false);
  assert.equal(isValidReviewPage(-3, { totalPages: 100 }), false);
  assert.equal(isValidReviewPage(1.5, { totalPages: 100 }), false);
});

test('isValidReviewPage rejeita página acima do total de páginas do livro', () => {
  assert.equal(isValidReviewPage(101, { totalPages: 100 }), false);
  assert.equal(isValidReviewPage(100, { totalPages: 100 }), true);
  assert.equal(isValidReviewPage(1, { totalPages: 100 }), true);
});

test('sortReviewsByPage ordena crescente e joga resenhas gerais pro fim', () => {
  const reviews = [
    createReview({ bookId: '1', text: 'c', page: null }),
    createReview({ bookId: '1', text: 'a', page: 10 }),
    createReview({ bookId: '1', text: 'b', page: 3 }),
  ];
  const sorted = sortReviewsByPage(reviews);
  assert.deepEqual(sorted.map((r) => r.page), [3, 10, null]);
});

test('sortReviewsByDate ordena mais recente primeiro', () => {
  const antiga = createReview({ bookId: '1', text: 'antiga', createdAt: '2024-01-01T00:00:00.000Z' });
  const nova   = createReview({ bookId: '1', text: 'nova',   createdAt: '2024-06-01T00:00:00.000Z' });
  const sorted = sortReviewsByDate([antiga, nova]);
  assert.equal(sorted[0].text, 'nova');
});

test('groupReviewsByBook agrupa corretamente por bookId', () => {
  const r1 = createReview({ bookId: 'A', text: '1' });
  const r2 = createReview({ bookId: 'B', text: '2' });
  const r3 = createReview({ bookId: 'A', text: '3' });
  const grouped = groupReviewsByBook([r1, r2, r3]);
  assert.equal(grouped['A'].length, 2);
  assert.equal(grouped['B'].length, 1);
});

// ── reviewUseCases (aplicação) ──────────────────────────────────────────────
console.log('\n[reviewUseCases]');

function _fakeRepo(initial = null) {
  let data = initial;
  return { load: () => data, save: (d) => { data = d; } };
}
function _fakeBookUC(books) {
  return { getBooks: () => books };
}

test('addReview recusa texto vazio', () => {
  const uc = makeReviewUseCases({ repository: _fakeRepo(), bookUC: _fakeBookUC([{ id: 'b1', totalPages: 100 }]) });
  const result = uc.addReview({ bookId: 'b1', text: '   ', page: null });
  assert.equal(result.success, false);
  assert.equal(result.error, 'text');
});

test('addReview recusa página acima do total de páginas do livro', () => {
  const uc = makeReviewUseCases({ repository: _fakeRepo(), bookUC: _fakeBookUC([{ id: 'b1', totalPages: 100 }]) });
  const result = uc.addReview({ bookId: 'b1', text: 'ok', page: 500 });
  assert.equal(result.success, false);
  assert.equal(result.error, 'page');
});

test('addReview recusa livro inexistente', () => {
  const uc = makeReviewUseCases({ repository: _fakeRepo(), bookUC: _fakeBookUC([{ id: 'b1', totalPages: 100 }]) });
  const result = uc.addReview({ bookId: 'nao-existe', text: 'ok', page: null });
  assert.equal(result.success, false);
  assert.equal(result.error, 'book');
});

test('addReview aceita página ausente — resenha geral', () => {
  const uc = makeReviewUseCases({ repository: _fakeRepo(), bookUC: _fakeBookUC([{ id: 'b1', totalPages: 100 }]) });
  const result = uc.addReview({ bookId: 'b1', text: 'ok', page: null });
  assert.equal(result.success, true);
  assert.equal(result.review.page, null);
});

test('editReview preserva createdAt e atualiza updatedAt', () => {
  const uc = makeReviewUseCases({ repository: _fakeRepo(), bookUC: _fakeBookUC([{ id: 'b1', totalPages: 100 }]) });
  const { review } = uc.addReview({ bookId: 'b1', text: 'original', page: 10 });
  const originalCreatedAt = review.createdAt;

  const edited = uc.editReview(review.id, { text: 'editado' });
  assert.equal(edited.success, true);
  assert.equal(edited.review.createdAt, originalCreatedAt, 'createdAt não pode mudar na edição');
  assert.equal(edited.review.text, 'editado');
});

test('editReview recusa esvaziar o texto', () => {
  const uc = makeReviewUseCases({ repository: _fakeRepo(), bookUC: _fakeBookUC([{ id: 'b1', totalPages: 100 }]) });
  const { review } = uc.addReview({ bookId: 'b1', text: 'original', page: null });
  const edited = uc.editReview(review.id, { text: '   ' });
  assert.equal(edited.success, false);
  assert.equal(edited.error, 'text');
});

test('removeReviewsForBook remove só as resenhas daquele livro — isolamento entre livros', () => {
  const uc = makeReviewUseCases({
    repository: _fakeRepo(),
    bookUC: _fakeBookUC([{ id: 'b1', totalPages: 100 }, { id: 'b2', totalPages: 50 }]),
  });
  uc.addReview({ bookId: 'b1', text: '1', page: null });
  uc.addReview({ bookId: 'b2', text: '2', page: null });
  uc.addReview({ bookId: 'b1', text: '3', page: null });

  uc.removeReviewsForBook('b1');
  const remaining = uc.getReviews();
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].bookId, 'b2');
});

test('resenha persiste após "reload" simulado (novo load do mesmo repositório)', () => {
  const repo = _fakeRepo();
  const bookUC = _fakeBookUC([{ id: 'b1', totalPages: 100 }]);
  const uc1 = makeReviewUseCases({ repository: repo, bookUC });
  uc1.addReview({ bookId: 'b1', text: 'persistente', page: 5 });

  const uc2 = makeReviewUseCases({ repository: repo, bookUC }); // "reload"
  const reviews = uc2.getReviewsForBook('b1');
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].text, 'persistente');
});

test('livro antigo sem campos novos é normalizado ao carregar resenhas (compatibilidade)', () => {
  const repo = _fakeRepo({ reviews: [{ id: '1', bookId: 'b1', text: 'resenha antiga', page: 5, createdAt: '2024-01-01T00:00:00.000Z' }] });
  const uc = makeReviewUseCases({ repository: repo, bookUC: _fakeBookUC([{ id: 'b1', totalPages: 100 }]) });
  const [review] = uc.getReviewsForBook('b1');
  assert.equal(review.text, 'resenha antiga');
  assert.equal(review.updatedAt, review.createdAt); // normalizado com default seguro
});

// ── reviewUseCases — resiliência a dado corrompido (BUG-02, auditoria) ─────
console.log('\n[reviewUseCases — resiliência a dado corrompido]');

test('reviews: null não lança exceção — recupera pra lista vazia', () => {
  const uc = makeReviewUseCases({ repository: _fakeRepo({ reviews: null }), bookUC: _fakeBookUC([{ id: 'b1', totalPages: 100 }]) });
  assert.deepEqual(uc.getReviews(), []);
});

test('reviews: número não lança exceção — recupera pra lista vazia', () => {
  const uc = makeReviewUseCases({ repository: _fakeRepo({ reviews: 99 }), bookUC: _fakeBookUC([{ id: 'b1', totalPages: 100 }]) });
  assert.deepEqual(uc.getReviews(), []);
});

test('reviews: array com elemento null não lança exceção — descarta só o elemento inválido', () => {
  const uc = makeReviewUseCases({
    repository: _fakeRepo({ reviews: [null, { id: 'r1', bookId: 'b1', text: 'válida', page: null }] }),
    bookUC: _fakeBookUC([{ id: 'b1', totalPages: 100 }]),
  });
  const reviews = uc.getReviews();
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].text, 'válida');
});

// ── annualGoalShelf (puro) ──────────────────────────────────────────────────
console.log('\n[annualGoalShelf]');

test('getGoalBookIds retorna array vazio pra ano sem seleção (e mapa ausente)', () => {
  assert.deepEqual(getGoalBookIds({}, '2026'), []);
  assert.deepEqual(getGoalBookIds(null, '2026'), []);
  assert.deepEqual(getGoalBookIds(undefined, '2026'), []);
});

test('addBookToGoal adiciona sem duplicar o mesmo livro', () => {
  let map = {};
  map = addBookToGoal(map, '2026', 'b1');
  map = addBookToGoal(map, '2026', 'b1');
  assert.deepEqual(map['2026'], ['b1']);
});

test('addBookToGoal não mistura seleção entre anos diferentes', () => {
  let map = {};
  map = addBookToGoal(map, '2025', 'b1');
  map = addBookToGoal(map, '2026', 'b2');
  assert.deepEqual(map['2025'], ['b1']);
  assert.deepEqual(map['2026'], ['b2']);
});

test('removeBookFromGoal remove só o livro indicado, preserva os demais', () => {
  let map = { '2026': ['b1', 'b2', 'b3'] };
  map = removeBookFromGoal(map, '2026', 'b2');
  assert.deepEqual(map['2026'], ['b1', 'b3']);
});

test('calcGoalShelfStats ignora IDs órfãos sem quebrar', () => {
  const books = [{ id: 'b1', status: 'done' }];
  const stats = calcGoalShelfStats(books, ['b1', 'id-que-nao-existe-mais']);
  assert.equal(stats.selected, 1);
  assert.equal(stats.completed, 1);
});

test('calcGoalShelfStats conta selecionados e concluídos corretamente', () => {
  const books = [
    { id: 'b1', status: 'done' },
    { id: 'b2', status: 'reading' },
    { id: 'b3', status: 'done' },
  ];
  const stats = calcGoalShelfStats(books, ['b1', 'b2', 'b3']);
  assert.equal(stats.selected, 3);
  assert.equal(stats.completed, 2);
});

// ── bookUseCases — Estante da Meta Anual (aplicação) ────────────────────────
console.log('\n[bookUseCases — Estante da Meta Anual]');

function _fakeBookRepo(initial = null) {
  let data = initial;
  return { load: () => data, save: (d) => { data = d; } };
}
function _noopPlayerUC() { return { addXp: () => ({ gained: 0, didLevelUp: false, newLevel: 1 }) }; }
function _noopNotifier() { return { notify: () => {} }; }

test('addToGoalShelf/getGoalShelf: seleção persiste e retorna os livros certos', () => {
  const repo = _fakeBookRepo({
    books: [
      { id: 'b1', title: 'A', totalPages: 100, pagesRead: 0,   status: 'reading' },
      { id: 'b2', title: 'B', totalPages: 100, pagesRead: 100, status: 'done' },
    ],
    annualGoal: 12,
  });
  const uc = makeBookUseCases({ repository: repo, playerUC: _noopPlayerUC(), notifier: _noopNotifier() });

  uc.addToGoalShelf('b1', '2026');
  uc.addToGoalShelf('b2', '2026');
  const shelf = uc.getGoalShelf('2026');
  assert.equal(shelf.length, 2);
});

test('addToGoalShelf não duplica o mesmo livro', () => {
  const repo = _fakeBookRepo({ books: [{ id: 'b1', title: 'A', totalPages: 100, pagesRead: 0, status: 'reading' }], annualGoal: 12 });
  const uc = makeBookUseCases({ repository: repo, playerUC: _noopPlayerUC(), notifier: _noopNotifier() });
  uc.addToGoalShelf('b1', '2026');
  uc.addToGoalShelf('b1', '2026');
  assert.equal(uc.getGoalShelf('2026').length, 1);
});

test('removeFromGoalShelf não exclui o livro da biblioteca', () => {
  const repo = _fakeBookRepo({ books: [{ id: 'b1', title: 'A', totalPages: 100, pagesRead: 0, status: 'reading' }], annualGoal: 12 });
  const uc = makeBookUseCases({ repository: repo, playerUC: _noopPlayerUC(), notifier: _noopNotifier() });
  uc.addToGoalShelf('b1', '2026');
  uc.removeFromGoalShelf('b1', '2026');
  assert.equal(uc.getGoalShelf('2026').length, 0);
  assert.equal(uc.getBooks().length, 1, 'o livro continua na biblioteca');
});

test('seleção de anos diferentes não se mistura (via use case)', () => {
  const repo = _fakeBookRepo({
    books: [
      { id: 'b1', title: 'A', totalPages: 100, pagesRead: 0, status: 'reading' },
      { id: 'b2', title: 'B', totalPages: 100, pagesRead: 0, status: 'reading' },
    ],
    annualGoal: 12,
  });
  const uc = makeBookUseCases({ repository: repo, playerUC: _noopPlayerUC(), notifier: _noopNotifier() });
  uc.addToGoalShelf('b1', '2025');
  uc.addToGoalShelf('b2', '2026');
  assert.deepEqual(uc.getGoalShelf('2025').map((b) => b.id), ['b1']);
  assert.deepEqual(uc.getGoalShelf('2026').map((b) => b.id), ['b2']);
});

test('getGoalShelf ignora ID órfão (livro removido da biblioteca) sem quebrar', () => {
  const repo = _fakeBookRepo({ books: [{ id: 'b1', title: 'A', totalPages: 100, pagesRead: 0, status: 'reading' }], annualGoal: 12 });
  const uc = makeBookUseCases({ repository: repo, playerUC: _noopPlayerUC(), notifier: _noopNotifier() });
  uc.addToGoalShelf('b1', '2026');
  uc.removeBook('b1'); // exclui o livro da biblioteca inteira

  const shelf = uc.getGoalShelf('2026'); // não pode lançar erro
  assert.equal(shelf.length, 0);
  const stats = uc.getGoalShelfStats('2026');
  assert.equal(stats.selected, 0);
});

test('getGoalShelfStats conta concluídos entre os selecionados', () => {
  const repo = _fakeBookRepo({
    books: [
      { id: 'b1', title: 'A', totalPages: 100, pagesRead: 100, status: 'done' },
      { id: 'b2', title: 'B', totalPages: 100, pagesRead: 0,   status: 'reading' },
    ],
    annualGoal: 12,
  });
  const uc = makeBookUseCases({ repository: repo, playerUC: _noopPlayerUC(), notifier: _noopNotifier() });
  uc.addToGoalShelf('b1', '2026');
  uc.addToGoalShelf('b2', '2026');
  const stats = uc.getGoalShelfStats('2026');
  assert.equal(stats.selected, 2);
  assert.equal(stats.completed, 1);
});

test('annualGoal e getAnnualStats não mudam de comportamento com a estante curada', () => {
  const repo = _fakeBookRepo({
    books: [{ id: 'b1', title: 'A', totalPages: 100, pagesRead: 100, status: 'done', completedAt: new Date().toISOString() }],
    annualGoal: 12,
  });
  const uc = makeBookUseCases({ repository: repo, playerUC: _noopPlayerUC(), notifier: _noopNotifier() });
  const before = uc.getAnnualStats();
  uc.addToGoalShelf('b1', String(new Date().getFullYear()));
  const after = uc.getAnnualStats();
  assert.deepEqual(before, after, 'getAnnualStats não pode mudar com a seleção da estante curada');
});

test('biblioteca_v1 sem goalBooksByYear carrega com estante vazia (compatibilidade)', () => {
  const repo = _fakeBookRepo({ books: [{ id: 'b1', title: 'A', totalPages: 100, pagesRead: 0, status: 'reading' }], annualGoal: 12 });
  const uc = makeBookUseCases({ repository: repo, playerUC: _noopPlayerUC(), notifier: _noopNotifier() });
  assert.deepEqual(uc.getGoalShelf('2026'), []);
});

// ── bookUseCases — resiliência a dado corrompido (BUG-02, auditoria) ───────
// Formato inesperado em `books` (não-array, ou elementos null) não pode
// lançar exceção não tratada — recupera pro estado vazio, sem apagar nada
// que fosse válido.
console.log('\n[bookUseCases — resiliência a dado corrompido]');

test('books: null não lança exceção — recupera pra biblioteca vazia', () => {
  const uc = makeBookUseCases({ repository: _fakeBookRepo({ books: null }), playerUC: _noopPlayerUC(), notifier: _noopNotifier() });
  assert.deepEqual(uc.getBooks(), []);
});

test('books: string não lança exceção — recupera pra biblioteca vazia', () => {
  const uc = makeBookUseCases({ repository: _fakeBookRepo({ books: 'corrompido' }), playerUC: _noopPlayerUC(), notifier: _noopNotifier() });
  assert.deepEqual(uc.getBooks(), []);
});

test('books: número não lança exceção — recupera pra biblioteca vazia', () => {
  const uc = makeBookUseCases({ repository: _fakeBookRepo({ books: 42 }), playerUC: _noopPlayerUC(), notifier: _noopNotifier() });
  assert.deepEqual(uc.getBooks(), []);
});

test('books: array com elemento null não lança exceção — descarta só o elemento inválido', () => {
  const uc = makeBookUseCases({
    repository: _fakeBookRepo({ books: [null, { id: 'b1', title: 'Válido', totalPages: 10, pagesRead: 0, status: 'reading' }] }),
    playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });
  const books = uc.getBooks();
  assert.equal(books.length, 1);
  assert.equal(books[0].title, 'Válido');
});

test('repositório sem dado nenhum (primeira vez) continua funcionando normalmente', () => {
  const uc = makeBookUseCases({ repository: _fakeBookRepo(null), playerUC: _noopPlayerUC(), notifier: _noopNotifier() });
  assert.deepEqual(uc.getBooks(), []);
  assert.equal(uc.getAnnualStats().goal, 12);
});

test('dado antigo válido continua carregando normalmente após a normalização (compatibilidade)', () => {
  const repo = _fakeBookRepo({ books: [{ id: 'b1', title: 'Dom Casmurro', totalPages: 200, pagesRead: 50, status: 'reading' }], annualGoal: 12 });
  const uc = makeBookUseCases({ repository: repo, playerUC: _noopPlayerUC(), notifier: _noopNotifier() });
  const books = uc.getBooks();
  assert.equal(books.length, 1);
  assert.equal(books[0].title, 'Dom Casmurro');
  assert.equal(books[0].pagesRead, 50);
});

// ── habitLog — sourceBookId (Regra #15) ─────────────────────────────────────
console.log('\n[habitLog — sourceBookId]');

test('createHabitLog sem sourceBookId vira null', () => {
  const log = createHabitLog({ date: '2026-01-01', amount: 10 });
  assert.equal(log.sourceBookId, null);
});

test('createHabitLog preserva sourceBookId quando informado', () => {
  const log = createHabitLog({ date: '2026-01-01', amount: 10, sourceBookId: 'b1' });
  assert.equal(log.sourceBookId, 'b1');
});

// ── readingHistoryAnalyzer ───────────────────────────────────────────────────
console.log('\n[readingHistoryAnalyzer]');

test('aggregateByDay soma por dia e ordena do mais antigo pro mais recente', () => {
  const logs = [
    createHabitLog({ date: '2026-01-02', amount: 10 }),
    createHabitLog({ date: '2026-01-01', amount: 5 }),
    createHabitLog({ date: '2026-01-01', amount: 7 }),
  ];
  const byDay = aggregateByDay(logs);
  assert.deepEqual(byDay, [
    { date: '2026-01-01', amount: 12 },
    { date: '2026-01-02', amount: 10 },
  ]);
});

test('aggregateByMonth soma por mês ("YYYY-MM")', () => {
  const logs = [
    createHabitLog({ date: '2026-01-15', amount: 20 }),
    createHabitLog({ date: '2026-01-20', amount: 10 }),
    createHabitLog({ date: '2026-02-01', amount: 5 }),
  ];
  const byMonth = aggregateByMonth(logs);
  assert.deepEqual(byMonth, [
    { month: '2026-01', amount: 30 },
    { month: '2026-02', amount: 5 },
  ]);
});

test('calcAverageOnActiveDays calcula só sobre dias com registro, não calendário inteiro', () => {
  const logs = [
    createHabitLog({ date: '2026-01-01', amount: 10 }),
    createHabitLog({ date: '2026-01-05', amount: 20 }), // 4 dias de lacuna, não contam
  ];
  assert.equal(calcAverageOnActiveDays(logs), 15); // (10+20)/2 dias ativos, não /5
});

test('calcAverageOnActiveDays retorna 0 pra histórico vazio (sem inventar dado)', () => {
  assert.equal(calcAverageOnActiveDays([]), 0);
});

test('recentLogs retorna os N mais recentes, mais novo primeiro', () => {
  const logs = [
    createHabitLog({ date: '2026-01-01', amount: 1, createdAt: '2026-01-01T10:00:00.000Z' }),
    createHabitLog({ date: '2026-01-02', amount: 2, createdAt: '2026-01-02T10:00:00.000Z' }),
    createHabitLog({ date: '2026-01-03', amount: 3, createdAt: '2026-01-03T10:00:00.000Z' }),
  ];
  const recent = recentLogs(logs, 2);
  assert.equal(recent.length, 2);
  assert.equal(recent[0].amount, 3);
  assert.equal(recent[1].amount, 2);
});

test('logs antigos sem sourceBookId continuam válidos nas agregações', () => {
  const oldLog = { id: '1', date: '2026-01-01', amount: 10, createdAt: '2026-01-01T00:00:00.000Z' }; // sem sourceBookId, como um log real pré-existente
  const byDay = aggregateByDay([oldLog]);
  assert.equal(byDay[0].amount, 10);
  const recent = recentLogs([oldLog], 5);
  assert.equal(recent[0].sourceBookId, undefined); // não inventa o campo, só não quebra
});

// ── habitUseCases — sourceBookId não interfere em XP/ofensiva/checkpoint ────
console.log('\n[habitUseCases — isolamento do sourceBookId]');

function _fakeHabitRepo(initial = null) {
  let data = initial;
  return { load: () => data, save: (d) => { data = d; } };
}

test('addAmount grava sourceBookId no log quando informado', () => {
  const uc = makeHabitUseCases({
    repository: _fakeHabitRepo(), config: HABIT_CONFIGS.leitura, playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });
  uc.addAmount(10, { sourceBookId: 'b1' });
  const [log] = uc.getData().logs;
  assert.equal(log.sourceBookId, 'b1');
});

test('addAmount sem meta não grava sourceBookId (comportamento idêntico ao de antes)', () => {
  const uc = makeHabitUseCases({
    repository: _fakeHabitRepo(), config: HABIT_CONFIGS.leitura, playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });
  uc.addAmount(10);
  const [log] = uc.getData().logs;
  assert.equal(log.sourceBookId, null);
});

test('XP concedido é idêntico com e sem sourceBookId — o campo é inerte pro cálculo', () => {
  const ucComBook = makeHabitUseCases({
    repository: _fakeHabitRepo(), config: HABIT_CONFIGS.leitura, playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });
  const ucSemBook = makeHabitUseCases({
    repository: _fakeHabitRepo(), config: HABIT_CONFIGS.leitura, playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });

  const resultComBook = ucComBook.addAmount(10, { sourceBookId: 'b1' });
  const resultSemBook = ucSemBook.addAmount(10);

  assert.equal(resultComBook.xpGranted, resultSemBook.xpGranted, 'XP concedido deve ser idêntico');
});

test('água/academia/creatina continuam funcionando normalmente sem o parâmetro meta', () => {
  const uc = makeHabitUseCases({
    repository: _fakeHabitRepo(), config: HABIT_CONFIGS.water, playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });
  const result = uc.addAmount(500); // chamada exatamente como antes, sem segundo argumento
  assert.ok(result.xpGranted >= 0);
  assert.equal(uc.getData().logs[0].sourceBookId, null);
});

// ── habitUseCases — resiliência a dado corrompido (BUG-02, auditoria) ──────
console.log('\n[habitUseCases — resiliência a dado corrompido]');

test('logs: null não lança exceção — addAmount funciona normalmente a partir do zero', () => {
  const uc = makeHabitUseCases({
    repository: _fakeHabitRepo({ logs: null }), config: HABIT_CONFIGS.water, playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });
  const result = uc.addAmount(500);
  assert.ok(result.xpGranted >= 0);
  assert.equal(uc.getData().logs.length, 1);
});

test('logs: string não lança exceção em getData', () => {
  const uc = makeHabitUseCases({
    repository: _fakeHabitRepo({ logs: 'corrompido' }), config: HABIT_CONFIGS.water, playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });
  assert.deepEqual(uc.getData().logs, []);
});

test('logs: array com elemento null não lança exceção — descarta só o elemento inválido', () => {
  const uc = makeHabitUseCases({
    repository: _fakeHabitRepo({ logs: [null, { id: '1', date: '2026-01-01', amount: 5 }] }),
    config: HABIT_CONFIGS.water, playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });
  assert.equal(uc.getData().logs.length, 1);
});

test('completedDates: número não lança exceção em getData', () => {
  const uc = makeHabitUseCases({
    repository: _fakeHabitRepo({ completedDates: 42 }), config: HABIT_CONFIGS.water, playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });
  assert.deepEqual(uc.getData().completedDates, []);
});

test('repositório sem dado nenhum (primeira vez) continua funcionando normalmente', () => {
  const uc = makeHabitUseCases({
    repository: _fakeHabitRepo(null), config: HABIT_CONFIGS.water, playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });
  const result = uc.addAmount(300);
  assert.ok(result.xpGranted >= 0);
});

test('dado antigo válido continua carregando normalmente após a normalização (compatibilidade)', () => {
  const uc = makeHabitUseCases({
    repository: _fakeHabitRepo({ logs: [{ id: '1', date: '2026-01-01', amount: 250 }], streak: 3, bestStreak: 5 }),
    config: HABIT_CONFIGS.water, playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });
  const data = uc.getData();
  assert.equal(data.logs.length, 1);
  assert.equal(data.streak, 3);
  assert.equal(data.bestStreak, 5);
});

// ── bibAddPages (main.js) — coerência livro/hábito (BUG-01, auditoria) ──────
// Reproduz exatamente a orquestração de window.bibAddPages: calcula o
// delta real via calcPagesToApply() ANTES de chamar leituraUC.addAmount(),
// depois chama bookUC.addPages() com o valor bruto (que o domínio já limita
// internamente). Simula em fake repos, sem DOM — mesmo padrão dos demais
// testes de use case.
console.log('\n[bibAddPages — coerência livro/hábito]');

function _simulateBibAddPages(bookUC, leituraUC, bookId, pages) {
  const book      = bookUC.getBooks().find((b) => b.id === bookId);
  const realPages = calcPagesToApply(book, pages);
  if (realPages > 0) leituraUC.addAmount(realPages, { sourceBookId: bookId });
  return bookUC.addPages(bookId, pages);
}

test('cenário do BUG-01: livro de 10 páginas + registro de 20 — só 10 páginas contabilizadas no hábito', () => {
  const bookUC = makeBookUseCases({ repository: _fakeBookRepo({ books: [] }), playerUC: _noopPlayerUC(), notifier: _noopNotifier() });
  const leituraUC = makeHabitUseCases({
    repository: _fakeHabitRepo(), config: HABIT_CONFIGS.leitura, playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });
  const book = bookUC.addBook({ title: 'Livro Curto', totalPages: 10 });

  const result = _simulateBibAddPages(bookUC, leituraUC, book.id, 20);

  assert.equal(result.book.pagesRead, 10, 'livro nunca excede totalPages');
  assert.equal(result.completed, true);
  assert.equal(result.bonusAwarded, true);

  const [log] = leituraUC.getData().logs;
  assert.equal(log.amount, 10, 'o hábito só registra as 10 páginas que de fato avançaram — não as 20 do clique');
  assert.equal(log.sourceBookId, book.id);
});

test('caso normal: registro dentro do limite grava o valor cheio no hábito', () => {
  const bookUC = makeBookUseCases({ repository: _fakeBookRepo({ books: [] }), playerUC: _noopPlayerUC(), notifier: _noopNotifier() });
  const leituraUC = makeHabitUseCases({
    repository: _fakeHabitRepo(), config: HABIT_CONFIGS.leitura, playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });
  const book = bookUC.addBook({ title: 'Livro Longo', totalPages: 300 });

  _simulateBibAddPages(bookUC, leituraUC, book.id, 20);

  const [log] = leituraUC.getData().logs;
  assert.equal(log.amount, 20);
});

test('conclusão exata: páginas registradas batem certinho com o restante do livro', () => {
  const bookUC = makeBookUseCases({ repository: _fakeBookRepo({ books: [{ id: 'b1', title: 'X', totalPages: 100, pagesRead: 90, status: 'reading' }] }), playerUC: _noopPlayerUC(), notifier: _noopNotifier() });
  const leituraUC = makeHabitUseCases({
    repository: _fakeHabitRepo(), config: HABIT_CONFIGS.leitura, playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });

  const result = _simulateBibAddPages(bookUC, leituraUC, 'b1', 10);

  assert.equal(result.book.pagesRead, 100);
  const [log] = leituraUC.getData().logs;
  assert.equal(log.amount, 10);
});

test('livro já concluído: clicar em um preset não registra páginas fantasma no hábito', () => {
  const bookUC = makeBookUseCases({
    repository: _fakeBookRepo({ books: [{ id: 'b1', title: 'X', totalPages: 100, pagesRead: 100, status: 'done', xpBonusClaimed: true }] }),
    playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });
  const leituraUC = makeHabitUseCases({
    repository: _fakeHabitRepo(), config: HABIT_CONFIGS.leitura, playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });

  _simulateBibAddPages(bookUC, leituraUC, 'b1', 20);

  assert.equal(leituraUC.getData().logs.length, 0, 'nenhum log deve ser criado — não houve progresso real');
});

// ── readingHistoryUseCases ───────────────────────────────────────────────────
console.log('\n[readingHistoryUseCases]');

function _fakeLeituraUC(logs) {
  return { getData: () => ({ logs }) };
}
function _fakeBookUCForHistory(annualStats) {
  return { getAnnualStats: () => annualStats, getBooks: () => [] };
}

test('getDailyHistory/getMonthlyHistory delegam pros dados reais do hábito Leitura', () => {
  const logs = [
    createHabitLog({ date: '2026-03-01', amount: 10 }),
    createHabitLog({ date: '2026-03-02', amount: 5 }),
  ];
  const uc = makeReadingHistoryUseCases({ leituraUC: _fakeLeituraUC(logs), bookUC: _fakeBookUCForHistory({}) });
  assert.equal(uc.getDailyHistory().length, 2);
  assert.equal(uc.getMonthlyHistory().length, 1);
  assert.equal(uc.getMonthlyHistory()[0].amount, 15);
});

test('getBooksCompletedThisYear delega 100% para getAnnualStats() — não recalcula nada', () => {
  const stats = { goal: 12, completed: 4, books: [], year: 2026 };
  const uc = makeReadingHistoryUseCases({ leituraUC: _fakeLeituraUC([]), bookUC: _fakeBookUCForHistory(stats) });
  assert.deepEqual(uc.getBooksCompletedThisYear(), stats);
});

test('getRecentEntries respeita o limite', () => {
  const logs = [1, 2, 3, 4, 5].map((n) => createHabitLog({ date: '2026-01-0' + n, amount: n }));
  const uc = makeReadingHistoryUseCases({ leituraUC: _fakeLeituraUC(logs), bookUC: _fakeBookUCForHistory({}) });
  assert.equal(uc.getRecentEntries(3).length, 3);
});

test('histórico vazio não quebra nenhuma das funções (sem inventar dado)', () => {
  const uc = makeReadingHistoryUseCases({ leituraUC: _fakeLeituraUC([]), bookUC: _fakeBookUCForHistory({ goal: 12, completed: 0, books: [], year: 2026 }) });
  assert.deepEqual(uc.getDailyHistory(), []);
  assert.deepEqual(uc.getMonthlyHistory(), []);
  assert.equal(uc.getAverageOnActiveDays(), 0);
  assert.deepEqual(uc.getRecentEntries(5), []);
});

// ── createExercise ───────────────────────────────────────────────────────────
console.log('\n[createExercise]');

test('createExercise normaliza campos ausentes com defaults seguros', () => {
  const e = createExercise({ name: 'Supino' });
  assert.deepEqual(e.muscleGroups, []);
  assert.equal(e.archived, false);
  assert.equal(e.isCustom, true);
  assert.ok(e.id);
});

test('createExercise preserva valores informados', () => {
  const e = createExercise({ id: 'x1', name: 'Agachamento', muscleGroups: ['quadriceps'], equipment: 'barra', archived: true, isCustom: false });
  assert.equal(e.id, 'x1');
  assert.deepEqual(e.muscleGroups, ['quadriceps']);
  assert.equal(e.equipment, 'barra');
  assert.equal(e.archived, true);
  assert.equal(e.isCustom, false);
});

test('createExercise filtra elementos não-string de muscleGroups', () => {
  const e = createExercise({ name: 'X', muscleGroups: ['peito', 42, null, 'costas'] });
  assert.deepEqual(e.muscleGroups, ['peito', 'costas']);
});

// ── createWorkoutPlan / normalizePlanExercise ────────────────────────────────
console.log('\n[createWorkoutPlan]');

test('normalizePlanExercise aplica defaults seguros a dado corrompido/antigo', () => {
  const ex = normalizePlanExercise({ exerciseId: 'e1', targetSets: 0, targetReps: -5, targetLoad: 'x' });
  assert.equal(ex.targetSets, 1);
  assert.equal(ex.targetReps, 1);
  assert.equal(ex.targetLoad, null);
});

test('normalizePlanExercise preserva valores válidos', () => {
  const ex = normalizePlanExercise({ exerciseId: 'e1', targetSets: 4, targetReps: 8, targetLoad: 40, targetLoadUnit: 'kg' });
  assert.equal(ex.targetSets, 4);
  assert.equal(ex.targetReps, 8);
  assert.equal(ex.targetLoad, 40);
  assert.equal(ex.targetLoadUnit, 'kg');
});

test('createWorkoutPlan preserva a ordem exata dos exercícios', () => {
  const plan = createWorkoutPlan({
    name: 'Treino A',
    exercises: [{ exerciseId: 'e3' }, { exerciseId: 'e1' }, { exerciseId: 'e2' }],
  });
  assert.deepEqual(plan.exercises.map((e) => e.exerciseId), ['e3', 'e1', 'e2']);
});

test('createWorkoutPlan descarta elementos null do array de exercícios sem lançar exceção', () => {
  const plan = createWorkoutPlan({ name: 'X', exercises: [null, { exerciseId: 'e1' }] });
  assert.equal(plan.exercises.length, 1);
});

// ── workoutPlanValidator ──────────────────────────────────────────────────────
console.log('\n[workoutPlanValidator]');

test('isValidPlanName rejeita vazio e só espaços', () => {
  assert.equal(isValidPlanName(''), false);
  assert.equal(isValidPlanName('   '), false);
  assert.equal(isValidPlanName('Treino A'), true);
});

test('isValidPlanExercises exige array não vazio', () => {
  assert.equal(isValidPlanExercises([]), false);
  assert.equal(isValidPlanExercises(null), false);
  assert.equal(isValidPlanExercises([{ exerciseId: 'e1' }]), true);
});

test('isValidTargetSets/isValidTargetReps rejeitam zero, negativo e decimal', () => {
  assert.equal(isValidTargetSets(0), false);
  assert.equal(isValidTargetSets(-3), false);
  assert.equal(isValidTargetSets(2.5), false);
  assert.equal(isValidTargetSets(3), true);
  assert.equal(isValidTargetReps(0), false);
  assert.equal(isValidTargetReps(10), true);
});

test('isValidTargetLoad aceita ausência (opcional) e rejeita negativo', () => {
  assert.equal(isValidTargetLoad(null), true);
  assert.equal(isValidTargetLoad(undefined), true);
  assert.equal(isValidTargetLoad(0), true);
  assert.equal(isValidTargetLoad(-1), false);
  assert.equal(isValidTargetLoad(40), true);
});

test('validatePlanExercise retorna o motivo exato da recusa', () => {
  assert.equal(validatePlanExercise({ exerciseId: '', targetSets: 1, targetReps: 1 }), 'exercise');
  assert.equal(validatePlanExercise({ exerciseId: 'e1', targetSets: 0, targetReps: 1 }), 'sets');
  assert.equal(validatePlanExercise({ exerciseId: 'e1', targetSets: 1, targetReps: -1 }), 'reps');
  assert.equal(validatePlanExercise({ exerciseId: 'e1', targetSets: 1, targetReps: 1, targetLoad: -5 }), 'load');
  assert.equal(validatePlanExercise({ exerciseId: 'e1', targetSets: 1, targetReps: 1 }), null);
});

test('validatePlan recusa nome vazio com reason "name"', () => {
  const result = validatePlan({ name: '', exercises: [{ exerciseId: 'e1', targetSets: 1, targetReps: 1 }] });
  assert.equal(result.valid, false);
  assert.equal(result.reason, 'name');
});

test('validatePlan recusa ficha sem exercícios com reason "exercises"', () => {
  const result = validatePlan({ name: 'Treino A', exercises: [] });
  assert.equal(result.valid, false);
  assert.equal(result.reason, 'exercises');
});

test('validatePlan recusa targetSets inválido sem normalizar silenciosamente — reason "sets" + índice', () => {
  const result = validatePlan({
    name: 'Treino A',
    exercises: [
      { exerciseId: 'e1', targetSets: 3, targetReps: 10 },
      { exerciseId: 'e2', targetSets: 0, targetReps: 10 },
    ],
  });
  assert.equal(result.valid, false);
  assert.equal(result.reason, 'sets');
  assert.equal(result.exerciseIndex, 1);
});

test('validatePlan aceita ficha totalmente válida', () => {
  const result = validatePlan({
    name: 'Treino A',
    exercises: [{ exerciseId: 'e1', targetSets: 3, targetReps: 10, targetLoad: 40, targetLoadUnit: 'kg' }],
  });
  assert.equal(result.valid, true);
});

test('reorderExercises move o item pra posição certa, preservando os demais', () => {
  const arr = [{ exerciseId: 'a' }, { exerciseId: 'b' }, { exerciseId: 'c' }];
  const reordered = reorderExercises(arr, 0, 2);
  assert.deepEqual(reordered.map((e) => e.exerciseId), ['b', 'c', 'a']);
});

test('reorderExercises com índice fora do intervalo devolve o array original sem lançar', () => {
  const arr = [{ exerciseId: 'a' }, { exerciseId: 'b' }];
  assert.deepEqual(reorderExercises(arr, 0, 5), arr);
  assert.deepEqual(reorderExercises(arr, -1, 1), arr);
  assert.deepEqual(reorderExercises(null, 0, 1), []);
});

// ── exerciseCatalogFilter ─────────────────────────────────────────────────────
console.log('\n[exerciseCatalogFilter]');

const _sampleExercises = [
  createExercise({ id: 'x1', name: 'Supino reto', muscleGroups: ['peito'], archived: false }),
  createExercise({ id: 'x2', name: 'Agachamento', muscleGroups: ['quadriceps'], archived: false }),
  createExercise({ id: 'x3', name: 'Crucifixo arquivado', muscleGroups: ['peito'], archived: true }),
];

test('filterExercises busca por nome (case-insensitive)', () => {
  const result = filterExercises(_sampleExercises, { query: 'supino' });
  assert.deepEqual(result.map((e) => e.id), ['x1']);
});

test('filterExercises filtra por grupo muscular', () => {
  const result = filterExercises(_sampleExercises, { muscleGroup: 'quadriceps' });
  assert.deepEqual(result.map((e) => e.id), ['x2']);
});

test('filterExercises oculta arquivados por padrão e inclui com includeArchived:true', () => {
  const hidden  = filterExercises(_sampleExercises, {});
  const visible = filterExercises(_sampleExercises, { includeArchived: true });
  assert.equal(hidden.find((e) => e.id === 'x3'), undefined);
  assert.ok(visible.find((e) => e.id === 'x3'));
});

// ── DEFAULT_EXERCISE_CATALOG (seed) ───────────────────────────────────────────
console.log('\n[DEFAULT_EXERCISE_CATALOG]');

test('todo exercício do catálogo seed é isCustom:false, archived:false e tem id "seed-*"', () => {
  DEFAULT_EXERCISE_CATALOG.forEach((e) => {
    assert.equal(e.isCustom, false);
    assert.equal(e.archived, false);
    assert.ok(e.id.startsWith('seed-'), `id inesperado: ${e.id}`);
    assert.ok(Array.isArray(e.muscleGroups) && e.muscleGroups.length > 0);
    assert.ok(e.muscleGroups.every((g) => MUSCLE_GROUPS[g]), `grupo muscular desconhecido em ${e.id}`);
  });
});

test('catálogo seed cobre os grupos citados no pedido (peito, costas, pernas, ombros/abdômen)', () => {
  const allGroups = new Set(DEFAULT_EXERCISE_CATALOG.flatMap((e) => e.muscleGroups));
  ['peito', 'triceps', 'costas', 'biceps', 'quadriceps', 'ombros', 'abdomen'].forEach((g) => {
    assert.ok(allGroups.has(g), `grupo ausente no catálogo: ${g}`);
  });
});

// ── exerciseUseCases ──────────────────────────────────────────────────────────
console.log('\n[exerciseUseCases]');

function _fakeExerciseRepo(initial = null) {
  let data = initial;
  return { load: () => data, save: (d) => { data = d; } };
}
function _fakePlanRepo(initial = null) {
  let data = initial;
  return { load: () => data, save: (d) => { data = d; } };
}

test('addExercise recusa nome vazio', () => {
  const planUC = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  const uc = makeExerciseUseCases({ repository: _fakeExerciseRepo({ custom: [] }), planUC });
  const result = uc.addExercise({ name: '   ' });
  assert.equal(result.success, false);
  assert.equal(result.reason, 'name');
});

test('addExercise cria exercício customizado (isCustom:true)', () => {
  const planUC = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  const uc = makeExerciseUseCases({ repository: _fakeExerciseRepo({ custom: [] }), planUC });
  const result = uc.addExercise({ name: 'Supino declinado', muscleGroups: ['peito'], equipment: 'barra' });
  assert.equal(result.success, true);
  assert.equal(result.exercise.isCustom, true);
});

test('getCatalog combina seed + customizados sem duplicar; seed nunca é persistido', () => {
  const repo = _fakeExerciseRepo({ custom: [] });
  const planUC = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  const uc = makeExerciseUseCases({ repository: repo, planUC });
  uc.addExercise({ name: 'Exercício Novo' });
  const catalog = uc.getCatalog();
  assert.equal(catalog.length, DEFAULT_EXERCISE_CATALOG.length + 1);
  const savedShape = repo.load();
  assert.equal(savedShape.custom.length, 1, 'só o customizado é persistido, nunca o seed');
});

test('editExercise edita metadados sem afetar o id nem outros campos', () => {
  const planUC = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  const uc = makeExerciseUseCases({ repository: _fakeExerciseRepo({ custom: [] }), planUC });
  const { exercise } = uc.addExercise({ name: 'Original', muscleGroups: ['peito'] });
  const result = uc.editExercise(exercise.id, { name: 'Editado' });
  assert.equal(result.success, true);
  assert.equal(result.exercise.name, 'Editado');
  assert.deepEqual(result.exercise.muscleGroups, ['peito']);
});

test('editExercise recusa id de exercício do catálogo seed (nunca está em custom)', () => {
  const planUC = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  const uc = makeExerciseUseCases({ repository: _fakeExerciseRepo({ custom: [] }), planUC });
  const result = uc.editExercise('seed-supino-reto', { name: 'Hackeado' });
  assert.equal(result.success, false);
  assert.equal(result.reason, 'notfound');
});

test('archiveExercise/unarchiveExercise são reversíveis', () => {
  const planUC = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  const uc = makeExerciseUseCases({ repository: _fakeExerciseRepo({ custom: [] }), planUC });
  const { exercise } = uc.addExercise({ name: 'X' });
  uc.archiveExercise(exercise.id);
  assert.equal(uc.getCatalog({ includeArchived: true }).find((e) => e.id === exercise.id).archived, true);
  uc.unarchiveExercise(exercise.id);
  assert.equal(uc.getCatalog({ includeArchived: true }).find((e) => e.id === exercise.id).archived, false);
});

test('removeExercise permite excluir quando não há referência em nenhuma ficha', () => {
  const planUC = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  const uc = makeExerciseUseCases({ repository: _fakeExerciseRepo({ custom: [] }), planUC });
  const { exercise } = uc.addExercise({ name: 'X' });
  const result = uc.removeExercise(exercise.id);
  assert.equal(result.success, true);
  assert.equal(uc.getCatalog({ includeArchived: true }).find((e) => e.id === exercise.id), undefined);
});

test('removeExercise recusa com reason "in_use" quando referenciado em alguma ficha', () => {
  const planRepo = _fakePlanRepo({ plans: [] });
  const planUC = makeWorkoutPlanUseCases({ repository: planRepo });
  const uc = makeExerciseUseCases({ repository: _fakeExerciseRepo({ custom: [] }), planUC });
  const { exercise } = uc.addExercise({ name: 'X' });
  planUC.addPlan({ name: 'Treino A', exercises: [{ exerciseId: exercise.id, targetSets: 3, targetReps: 10 }] });

  const result = uc.removeExercise(exercise.id);
  assert.equal(result.success, false);
  assert.equal(result.reason, 'in_use');
  assert.ok(uc.getCatalog({ includeArchived: true }).find((e) => e.id === exercise.id), 'exercício não foi excluído');
});

test('removeExercise recusa id inexistente com reason "notfound"', () => {
  const planUC = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  const uc = makeExerciseUseCases({ repository: _fakeExerciseRepo({ custom: [] }), planUC });
  const result = uc.removeExercise('id-que-nao-existe');
  assert.equal(result.success, false);
  assert.equal(result.reason, 'notfound');
});

test('exerciseUseCases resiste a dado corrompido (custom: null/string/elemento null) sem lançar exceção', () => {
  const planUC = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  assert.deepEqual(makeExerciseUseCases({ repository: _fakeExerciseRepo({ custom: null }), planUC }).getCatalog({ includeArchived: true }).filter((e) => e.isCustom), []);
  assert.deepEqual(makeExerciseUseCases({ repository: _fakeExerciseRepo({ custom: 'oops' }), planUC }).getCatalog({ includeArchived: true }).filter((e) => e.isCustom), []);
  const uc = makeExerciseUseCases({ repository: _fakeExerciseRepo({ custom: [null, { id: 'c1', name: 'Válido' }] }), planUC });
  const custom = uc.getCatalog({ includeArchived: true }).filter((e) => e.isCustom);
  assert.equal(custom.length, 1);
  assert.equal(custom[0].name, 'Válido');
});

// ── workoutPlanUseCases ───────────────────────────────────────────────────────
console.log('\n[workoutPlanUseCases]');

test('addPlan recusa ficha com nome vazio', () => {
  const uc = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  const result = uc.addPlan({ name: '', exercises: [{ exerciseId: 'e1', targetSets: 3, targetReps: 10 }] });
  assert.equal(result.success, false);
  assert.equal(result.reason, 'name');
});

test('addPlan recusa ficha sem exercícios', () => {
  const uc = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  const result = uc.addPlan({ name: 'Treino A', exercises: [] });
  assert.equal(result.success, false);
  assert.equal(result.reason, 'exercises');
});

test('addPlan recusa targetSets/targetReps inválidos — nunca normaliza silenciosamente', () => {
  const uc = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  const result = uc.addPlan({ name: 'Treino A', exercises: [{ exerciseId: 'e1', targetSets: 0, targetReps: 10 }] });
  assert.equal(result.success, false);
  assert.equal(result.reason, 'sets');
  assert.equal(uc.getPlans().length, 0, 'nada foi persistido');
});

test('addPlan válido cria e persiste a ficha', () => {
  const uc = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  const result = uc.addPlan({ name: 'Treino A', exercises: [{ exerciseId: 'e1', targetSets: 3, targetReps: 10 }] });
  assert.equal(result.success, true);
  assert.equal(uc.getPlans().length, 1);
});

test('editPlan preserva a ordem dos exercícios ao editar', () => {
  const uc = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  const { plan } = uc.addPlan({ name: 'Treino A', exercises: [{ exerciseId: 'e1', targetSets: 3, targetReps: 10 }] });
  const result = uc.editPlan(plan.id, {
    exercises: [
      { exerciseId: 'e3', targetSets: 3, targetReps: 10 },
      { exerciseId: 'e1', targetSets: 3, targetReps: 10 },
      { exerciseId: 'e2', targetSets: 3, targetReps: 10 },
    ],
  });
  assert.equal(result.success, true);
  assert.deepEqual(result.plan.exercises.map((e) => e.exerciseId), ['e3', 'e1', 'e2']);
});

test('editPlan recusa edição inválida sem corromper a ficha original', () => {
  const uc = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  const { plan } = uc.addPlan({ name: 'Treino A', exercises: [{ exerciseId: 'e1', targetSets: 3, targetReps: 10 }] });
  const result = uc.editPlan(plan.id, { name: '   ' });
  assert.equal(result.success, false);
  assert.equal(result.reason, 'name');
  assert.equal(uc.getPlan(plan.id).name, 'Treino A', 'ficha original não foi alterada pela edição recusada');
});

test('removePlan remove a ficha', () => {
  const uc = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  const { plan } = uc.addPlan({ name: 'Treino A', exercises: [{ exerciseId: 'e1', targetSets: 3, targetReps: 10 }] });
  uc.removePlan(plan.id);
  assert.equal(uc.getPlans().length, 0);
});

test('reorderExercise reordena e persiste', () => {
  const uc = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  const { plan } = uc.addPlan({
    name: 'Treino A',
    exercises: [
      { exerciseId: 'e1', targetSets: 3, targetReps: 10 },
      { exerciseId: 'e2', targetSets: 3, targetReps: 10 },
    ],
  });
  uc.reorderExercise(plan.id, 0, 1);
  assert.deepEqual(uc.getPlan(plan.id).exercises.map((e) => e.exerciseId), ['e2', 'e1']);
});

test('ficha com exerciseId órfão (exercício inexistente) não quebra getPlan/getPlans', () => {
  const uc = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  const { plan } = uc.addPlan({ name: 'Treino A', exercises: [{ exerciseId: 'exercicio-removido', targetSets: 3, targetReps: 10 }] });
  const loaded = uc.getPlan(plan.id);
  assert.equal(loaded.exercises[0].exerciseId, 'exercicio-removido');
  assert.equal(uc.getPlans().length, 1);
});

test('workoutPlanUseCases resiste a dado corrompido (plans: null/string/elemento null) sem lançar exceção', () => {
  assert.deepEqual(makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: null }) }).getPlans(), []);
  assert.deepEqual(makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: 'oops' }) }).getPlans(), []);
  const uc = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [null, { id: 'p1', name: 'Válida', exercises: [{ exerciseId: 'e1' }] }] }) });
  assert.equal(uc.getPlans().length, 1);
  assert.equal(uc.getPlans()[0].name, 'Válida');
});

test('musculacao_fichas_v1 ausente (primeira vez) carrega com lista vazia (compatibilidade)', () => {
  const uc = makeWorkoutPlanUseCases({ repository: _fakePlanRepo(null) });
  assert.deepEqual(uc.getPlans(), []);
});

// ── createWorkoutSession / normalizeSessionEntry / normalizeSet ─────────────
console.log('\n[createWorkoutSession]');

test('createWorkoutSession aplica defaults seguros', () => {
  const s = createWorkoutSession({});
  assert.equal(s.status, 'em_andamento');
  assert.deepEqual(s.entries, []);
  assert.equal(s.academiaHabitClaimed, false);
  assert.equal(s.planId, null);
  assert.ok(s.id);
});

test('normalizeSet gera id, aplica defaults a dado corrompido/antigo', () => {
  const set = normalizeSet({ load: -5, reps: -1 });
  assert.equal(set.load, null);
  assert.equal(set.reps, 0);
  assert.ok(set.id);
  assert.equal(set.completed, true);
});

test('normalizeSet preserva valores válidos', () => {
  const set = normalizeSet({ id: 's1', load: 40, loadUnit: 'kg', reps: 10, completed: false });
  assert.equal(set.load, 40);
  assert.equal(set.loadUnit, 'kg');
  assert.equal(set.reps, 10);
  assert.equal(set.completed, false);
});

test('normalizeSessionEntry preserva planejado válido e descarta inválido', () => {
  const valid = normalizeSessionEntry({ exerciseId: 'e1', plannedSets: 3, plannedReps: 10, plannedLoad: 40, plannedLoadUnit: 'kg' });
  assert.equal(valid.plannedSets, 3);
  const invalid = normalizeSessionEntry({ exerciseId: 'e1', plannedSets: -1 });
  assert.equal(invalid.plannedSets, null);
});

// ── workoutSetValidator ───────────────────────────────────────────────────────
console.log('\n[workoutSetValidator]');

test('isValidReps aceita 0, rejeita negativo e decimal', () => {
  assert.equal(isValidReps(0), true);
  assert.equal(isValidReps(10), true);
  assert.equal(isValidReps(-1), false);
  assert.equal(isValidReps(2.5), false);
});

test('isValidLoad aceita ausência (peso corporal) e rejeita negativo', () => {
  assert.equal(isValidLoad(null), true);
  assert.equal(isValidLoad(undefined), true);
  assert.equal(isValidLoad(0), true);
  assert.equal(isValidLoad(-1), false);
});

test('isValidLoadUnit aceita ausência e rejeita string vazia', () => {
  assert.equal(isValidLoadUnit(null), true);
  assert.equal(isValidLoadUnit(''), false);
  assert.equal(isValidLoadUnit('kg'), true);
});

test('validateSet recusa reps inválido', () => {
  assert.equal(validateSet({ reps: -1, load: null, loadUnit: null }), 'reps');
});

test('validateSet recusa load negativo', () => {
  assert.equal(validateSet({ reps: 10, load: -5, loadUnit: 'kg' }), 'load');
});

test('validateSet recusa load sem unidade — nunca inventa unidade', () => {
  assert.equal(validateSet({ reps: 10, load: 40, loadUnit: null }), 'unit');
});

test('validateSet aceita série sem carga (peso corporal), sem exigir unidade', () => {
  assert.equal(validateSet({ reps: 12, load: null, loadUnit: null }), null);
});

test('validateSet aceita série completa e válida', () => {
  assert.equal(validateSet({ reps: 10, load: 40, loadUnit: 'kg' }), null);
});

// ── workoutSessionStateMachine ────────────────────────────────────────────────
console.log('\n[workoutSessionStateMachine]');

test('finishSessionTransition muda status e marca finishedAt', () => {
  const session = createWorkoutSession({});
  const after = finishSessionTransition(session);
  assert.equal(after.status, 'finalizado');
  assert.ok(after.finishedAt);
});

test('finishSessionTransition é idempotente — segunda chamada não muda finishedAt', () => {
  const session = createWorkoutSession({});
  const first = finishSessionTransition(session);
  const second = finishSessionTransition(first);
  assert.equal(second.finishedAt, first.finishedAt);
});

test('reopenSessionTransition volta pra em_andamento e limpa finishedAt', () => {
  const finished = finishSessionTransition(createWorkoutSession({}));
  const reopened = reopenSessionTransition(finished);
  assert.equal(reopened.status, 'em_andamento');
  assert.equal(reopened.finishedAt, null);
});

test('reopenSessionTransition nunca toca academiaHabitClaimed', () => {
  const finished = { ...finishSessionTransition(createWorkoutSession({})), academiaHabitClaimed: true };
  const reopened = reopenSessionTransition(finished);
  assert.equal(reopened.academiaHabitClaimed, true);
});

// ── workoutSessionBuilder ──────────────────────────────────────────────────────
console.log('\n[workoutSessionBuilder]');

test('buildSessionFromPlan copia nomes resolvidos e valores planejados', () => {
  const plan = { id: 'p1', name: 'Treino A', exercises: [{ exerciseId: 'e1', targetSets: 3, targetReps: 10, targetLoad: 40, targetLoadUnit: 'kg' }] };
  const built = buildSessionFromPlan(plan, () => 'Supino Reto');
  assert.equal(built.planId, 'p1');
  assert.equal(built.planName, 'Treino A');
  assert.equal(built.entries[0].exerciseName, 'Supino Reto');
  assert.equal(built.entries[0].plannedSets, 3);
});

test('buildAdhocSession começa sem ficha e sem exercícios', () => {
  const built = buildAdhocSession();
  assert.equal(built.planId, null);
  assert.deepEqual(built.entries, []);
});

// ── workoutSessionUseCases ──────────────────────────────────────────────────────
console.log('\n[workoutSessionUseCases]');

function _fakeSessionRepo(initial = null) {
  let data = initial;
  return { load: () => data, save: (d) => { data = d; } };
}

function _setupSessionUC(sessionsInitial = { sessions: [] }) {
  const planRepo = _fakePlanRepo({ plans: [] });
  const planUC = makeWorkoutPlanUseCases({ repository: planRepo });
  const exerciseUC = makeExerciseUseCases({ repository: _fakeExerciseRepo({ custom: [] }), planUC });
  const sessionUC = makeWorkoutSessionUseCases({ repository: _fakeSessionRepo(sessionsInitial), planUC, exerciseUC });
  return { planUC, exerciseUC, sessionUC };
}

test('startSessionFromPlan copia exercícios e valores planejados da ficha', () => {
  const { planUC, exerciseUC, sessionUC } = _setupSessionUC();
  const { exercise } = exerciseUC.addExercise({ name: 'Supino' });
  const { plan } = planUC.addPlan({ name: 'Treino A', exercises: [{ exerciseId: exercise.id, targetSets: 3, targetReps: 10, targetLoad: 40, targetLoadUnit: 'kg' }] });

  const result = sessionUC.startSessionFromPlan(plan.id);
  assert.equal(result.success, true);
  assert.equal(result.session.entries[0].exerciseName, 'Supino');
  assert.equal(result.session.entries[0].plannedSets, 3);
});

test('editar a ficha depois de iniciada a sessão não altera a sessão já criada', () => {
  const { planUC, exerciseUC, sessionUC } = _setupSessionUC();
  const { exercise } = exerciseUC.addExercise({ name: 'Supino' });
  const { plan } = planUC.addPlan({ name: 'Treino A', exercises: [{ exerciseId: exercise.id, targetSets: 3, targetReps: 10 }] });
  const { session } = sessionUC.startSessionFromPlan(plan.id);

  planUC.editPlan(plan.id, { exercises: [{ exerciseId: exercise.id, targetSets: 99, targetReps: 99 }] });

  const reloaded = sessionUC.getSession(session.id);
  assert.equal(reloaded.entries[0].plannedSets, 3, 'sessão preserva o valor planejado original');
});

test('startSessionFromPlan recusa com reason "notfound" pra ficha inexistente', () => {
  const { sessionUC } = _setupSessionUC();
  const result = sessionUC.startSessionFromPlan('ficha-que-nao-existe');
  assert.equal(result.success, false);
  assert.equal(result.reason, 'notfound');
});

test('startAdhocSession cria sessão vazia sem ficha', () => {
  const { sessionUC } = _setupSessionUC();
  const result = sessionUC.startAdhocSession();
  assert.equal(result.success, true);
  assert.equal(result.session.planId, null);
});

test('só uma sessão em andamento por vez — startSessionFromPlan recusa com a outra ativa', () => {
  const { planUC, exerciseUC, sessionUC } = _setupSessionUC();
  const { exercise } = exerciseUC.addExercise({ name: 'Supino' });
  const { plan } = planUC.addPlan({ name: 'Treino A', exercises: [{ exerciseId: exercise.id, targetSets: 3, targetReps: 10 }] });
  sessionUC.startSessionFromPlan(plan.id);

  const second = sessionUC.startAdhocSession();
  assert.equal(second.success, false);
  assert.equal(second.reason, 'already_in_progress');
});

test('reopenSession recusa se já existir outra sessão em andamento diferente', () => {
  const { planUC, exerciseUC, sessionUC } = _setupSessionUC();
  const { exercise } = exerciseUC.addExercise({ name: 'Supino' });
  const { plan } = planUC.addPlan({ name: 'Treino A', exercises: [{ exerciseId: exercise.id, targetSets: 3, targetReps: 10 }] });
  const { session: s1 } = sessionUC.startSessionFromPlan(plan.id);
  sessionUC.finishSession(s1.id);
  sessionUC.markHabitSynced(s1.id);
  const { session: s2 } = sessionUC.startAdhocSession(); // s2 fica em_andamento

  const result = sessionUC.reopenSession(s1.id);
  assert.equal(result.success, false);
  assert.equal(result.reason, 'already_in_progress');
  assert.equal(s2.status, 'em_andamento');
});

test('addEntry adiciona exercício fora do planejado, sem valores planejados', () => {
  const { exerciseUC, sessionUC } = _setupSessionUC();
  const { exercise } = exerciseUC.addExercise({ name: 'Rosca Direta' });
  const { session } = sessionUC.startAdhocSession();
  const result = sessionUC.addEntry(session.id, exercise.id);
  assert.equal(result.success, true);
  assert.equal(result.session.entries[0].plannedSets, null);
  assert.equal(result.session.entries[0].exerciseName, 'Rosca Direta');
});

test('addEntry recusa numa sessão que não está em andamento', () => {
  const { sessionUC } = _setupSessionUC();
  const { session } = sessionUC.startAdhocSession();
  sessionUC.finishSession(session.id);
  const result = sessionUC.addEntry(session.id, 'e1');
  assert.equal(result.success, false);
  assert.equal(result.reason, 'not_active');
});

test('addSet recusa reps/load/unit inválidos sem persistir', () => {
  const { exerciseUC, sessionUC } = _setupSessionUC();
  const { exercise } = exerciseUC.addExercise({ name: 'Supino' });
  const { session } = sessionUC.startAdhocSession();
  sessionUC.addEntry(session.id, exercise.id);

  assert.equal(sessionUC.addSet(session.id, exercise.id, { reps: -1, load: null, loadUnit: null }).reason, 'reps');
  assert.equal(sessionUC.addSet(session.id, exercise.id, { reps: 10, load: -5, loadUnit: 'kg' }).reason, 'load');
  assert.equal(sessionUC.addSet(session.id, exercise.id, { reps: 10, load: 40, loadUnit: null }).reason, 'unit');
  assert.equal(sessionUC.getSession(session.id).entries[0].sets.length, 0, 'nada foi persistido');
});

test('addSet válido persiste imediatamente — "reload" simulado confirma', () => {
  const { exerciseUC, sessionUC } = _setupSessionUC();
  const { exercise } = exerciseUC.addExercise({ name: 'Supino' });
  const { session } = sessionUC.startAdhocSession();
  sessionUC.addEntry(session.id, exercise.id);
  sessionUC.addSet(session.id, exercise.id, { reps: 10, load: 40, loadUnit: 'kg' });

  const reloaded = sessionUC.getActiveSession(); // nova leitura, simula reabrir o app
  assert.equal(reloaded.entries[0].sets.length, 1);
  assert.equal(reloaded.entries[0].sets[0].reps, 10);
});

test('updateSet edita em lugar sem duplicar, preserva campos não enviados', () => {
  const { exerciseUC, sessionUC } = _setupSessionUC();
  const { exercise } = exerciseUC.addExercise({ name: 'Supino' });
  const { session } = sessionUC.startAdhocSession();
  sessionUC.addEntry(session.id, exercise.id);
  const { set } = sessionUC.addSet(session.id, exercise.id, { reps: 10, load: 40, loadUnit: 'kg' });

  const result = sessionUC.updateSet(session.id, exercise.id, set.id, { reps: 12 });
  assert.equal(result.success, true);
  assert.equal(result.set.reps, 12);
  assert.equal(result.set.load, 40, 'carga não enviada permanece a mesma');
  assert.equal(sessionUC.getSession(session.id).entries[0].sets.length, 1, 'não duplicou');
});

test('removeSet remove só a série indicada', () => {
  const { exerciseUC, sessionUC } = _setupSessionUC();
  const { exercise } = exerciseUC.addExercise({ name: 'Supino' });
  const { session } = sessionUC.startAdhocSession();
  sessionUC.addEntry(session.id, exercise.id);
  const { set: set1 } = sessionUC.addSet(session.id, exercise.id, { reps: 10, load: 40, loadUnit: 'kg' });
  sessionUC.addSet(session.id, exercise.id, { reps: 8, load: 42, loadUnit: 'kg' });

  sessionUC.removeSet(session.id, exercise.id, set1.id);
  const remaining = sessionUC.getSession(session.id).entries[0].sets;
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].reps, 8);
});

test('addSet/updateSet/removeSet recusados numa sessão finalizada', () => {
  const { exerciseUC, sessionUC } = _setupSessionUC();
  const { exercise } = exerciseUC.addExercise({ name: 'Supino' });
  const { session } = sessionUC.startAdhocSession();
  sessionUC.addEntry(session.id, exercise.id);
  const { set } = sessionUC.addSet(session.id, exercise.id, { reps: 10, load: 40, loadUnit: 'kg' });
  sessionUC.finishSession(session.id);

  assert.equal(sessionUC.addSet(session.id, exercise.id, { reps: 5, load: null, loadUnit: null }).reason, 'not_active');
  assert.equal(sessionUC.updateSet(session.id, exercise.id, set.id, { reps: 5 }).reason, 'not_active');
  assert.equal(sessionUC.removeSet(session.id, exercise.id, set.id).reason, 'not_active');
});

test('discardSession só funciona em sessão em_andamento', () => {
  const { sessionUC } = _setupSessionUC();
  const { session } = sessionUC.startAdhocSession();
  sessionUC.finishSession(session.id);
  const result = sessionUC.discardSession(session.id);
  assert.equal(result.success, false);
  assert.equal(result.reason, 'not_active');
});

test('discardSession remove o rascunho em andamento', () => {
  const { sessionUC } = _setupSessionUC();
  const { session } = sessionUC.startAdhocSession();
  const result = sessionUC.discardSession(session.id);
  assert.equal(result.success, true);
  assert.equal(sessionUC.getActiveSession(), null);
});

test('exercício excluído depois de referenciado na sessão não quebra getSession (nome snapshot preservado)', () => {
  const { exerciseUC, sessionUC } = _setupSessionUC();
  const { exercise } = exerciseUC.addExercise({ name: 'Rosca Concentrada' });
  const { session } = sessionUC.startAdhocSession();
  sessionUC.addEntry(session.id, exercise.id);
  exerciseUC.removeExercise(exercise.id); // não está em nenhuma ficha, exclusão permitida

  const reloaded = sessionUC.getSession(session.id);
  assert.equal(reloaded.entries[0].exerciseName, 'Rosca Concentrada', 'nome snapshot preservado mesmo após exclusão');
});

test('workoutSessionUseCases resiste a dado corrompido (sessions: null/string/elemento null) sem lançar exceção', () => {
  const { planUC: p1, exerciseUC: e1 } = _setupSessionUC();
  assert.deepEqual(makeWorkoutSessionUseCases({ repository: _fakeSessionRepo({ sessions: null }), planUC: p1, exerciseUC: e1 }).getSessions(), []);
  assert.deepEqual(makeWorkoutSessionUseCases({ repository: _fakeSessionRepo({ sessions: 'oops' }), planUC: p1, exerciseUC: e1 }).getSessions(), []);
  const uc = makeWorkoutSessionUseCases({
    repository: _fakeSessionRepo({ sessions: [null, { id: 's1', status: 'em_andamento', entries: [] }] }),
    planUC: p1, exerciseUC: e1,
  });
  assert.equal(uc.getSessions().length, 1);
});

test('musculacao_sessoes_v1 ausente (primeira vez) carrega vazio (compatibilidade)', () => {
  const { planUC: p1, exerciseUC: e1 } = _setupSessionUC();
  const uc = makeWorkoutSessionUseCases({ repository: _fakeSessionRepo(null), planUC: p1, exerciseUC: e1 });
  assert.deepEqual(uc.getSessions(), []);
  assert.equal(uc.getActiveSession(), null);
});

// ── Integração: idempotência XP/Academia ao finalizar sessão ───────────────
// Simula exatamente a orquestração de window.mscFinishSession (main.js):
// finishSession() calcula needsHabitSync; só se true, tenta claimReward();
// markHabitSynced() SÓ é chamado se claimReward() retornar normalmente
// (sucesso ou success:false) — nunca se lançar uma exceção inesperada.
console.log('\n[workoutSessionUseCases — idempotência XP/Academia]');

function _simulateFinishSession(sessionUC, claimRewardFn, id) {
  const result = sessionUC.finishSession(id);
  if (!result.success) return result;
  let claimResult = null;
  let threw = false;
  if (result.needsHabitSync) {
    try {
      claimResult = claimRewardFn();
      sessionUC.markHabitSynced(id);
    } catch {
      threw = true;
    }
  }
  return { ...result, claimResult, threw };
}

test('finalização normal: claimReward bem-sucedido marca a flag permanentemente', () => {
  const { exerciseUC, sessionUC } = _setupSessionUC();
  const { session } = sessionUC.startAdhocSession();
  const out = _simulateFinishSession(sessionUC, () => ({ success: true, xpResult: {} }), session.id);
  assert.equal(out.claimResult.success, true);
  assert.equal(out.threw, false);
  assert.equal(sessionUC.getSession(session.id).academiaHabitClaimed, true);
});

test('meta diária já cumprida (claimReward retorna success:false): flag ainda marcada, sem exceção, sem retry', () => {
  const { sessionUC } = _setupSessionUC();
  const { session } = sessionUC.startAdhocSession();
  const out = _simulateFinishSession(sessionUC, () => ({ success: false }), session.id);
  assert.equal(out.claimResult.success, false);
  assert.equal(out.threw, false);
  assert.equal(sessionUC.getSession(session.id).academiaHabitClaimed, true);

  // reabrir + finalizar de novo não tenta mais uma vez (needsHabitSync já é false)
  sessionUC.reopenSession(session.id);
  const second = sessionUC.finishSession(session.id);
  assert.equal(second.needsHabitSync, false);
});

test('duas sessões finalizadas no mesmo dia: 1ª concede XP, 2ª recebe success:false — nenhuma exceção, ambas marcadas', () => {
  const { sessionUC } = _setupSessionUC();
  let claimed = false;
  const fakeClaimReward = () => {
    if (claimed) return { success: false }; // meta do dia já cumprida pela 1ª sessão
    claimed = true;
    return { success: true, xpResult: {} };
  };

  const { session: s1 } = sessionUC.startAdhocSession();
  const out1 = _simulateFinishSession(sessionUC, fakeClaimReward, s1.id);
  const { session: s2 } = sessionUC.startAdhocSession();
  const out2 = _simulateFinishSession(sessionUC, fakeClaimReward, s2.id);

  assert.equal(out1.claimResult.success, true);
  assert.equal(out2.claimResult.success, false);
  assert.equal(out1.threw, false);
  assert.equal(out2.threw, false);
  assert.equal(sessionUC.getSession(s1.id).academiaHabitClaimed, true);
  assert.equal(sessionUC.getSession(s2.id).academiaHabitClaimed, true);
});

test('hábito já marcado manualmente antes de finalizar: mesmo resultado — flag marcada, sem erro', () => {
  const { sessionUC } = _setupSessionUC();
  const { session } = sessionUC.startAdhocSession();
  // simula que o usuário já clicou "Treinou hoje?" manualmente — claimReward já retornaria false
  const out = _simulateFinishSession(sessionUC, () => ({ success: false }), session.id);
  assert.equal(out.threw, false);
  assert.equal(sessionUC.getSession(session.id).academiaHabitClaimed, true);
});

test('exceção inesperada durante claimReward: flag NÃO é marcada — sessão continua elegível pra nova tentativa', () => {
  const { sessionUC } = _setupSessionUC();
  const { session } = sessionUC.startAdhocSession();
  const throwingClaimReward = () => { throw new Error('falha inesperada simulada'); };

  const out = _simulateFinishSession(sessionUC, throwingClaimReward, session.id);
  assert.equal(out.threw, true);
  assert.equal(sessionUC.getSession(session.id).academiaHabitClaimed, false, 'flag NÃO marcada após exceção — nunca afirma sincronização concluída sem verificar');
});

test('após exceção, reabrir + finalizar de novo tenta sincronizar outra vez — e dessa vez funciona', () => {
  const { sessionUC } = _setupSessionUC();
  const { session } = sessionUC.startAdhocSession();
  const throwingClaimReward = () => { throw new Error('falha inesperada simulada'); };
  _simulateFinishSession(sessionUC, throwingClaimReward, session.id);
  assert.equal(sessionUC.getSession(session.id).academiaHabitClaimed, false);

  sessionUC.reopenSession(session.id);
  const retry = _simulateFinishSession(sessionUC, () => ({ success: true, xpResult: {} }), session.id);
  assert.equal(retry.threw, false);
  assert.equal(retry.claimResult.success, true);
  assert.equal(sessionUC.getSession(session.id).academiaHabitClaimed, true, 'nova tentativa concedeu XP e marcou a flag normalmente');
});

test('reabrir e refinalizar (mesmo simulando outro dia) nunca gera uma 2ª tentativa depois de já sincronizada', () => {
  const { sessionUC } = _setupSessionUC();
  const { session } = sessionUC.startAdhocSession();
  let attempts = 0;
  const countingClaimReward = () => { attempts++; return { success: true, xpResult: {} }; };

  _simulateFinishSession(sessionUC, countingClaimReward, session.id);
  sessionUC.reopenSession(session.id);
  _simulateFinishSession(sessionUC, countingClaimReward, session.id); // "outro dia" simulado — flag já true, needsHabitSync é false

  assert.equal(attempts, 1, 'claimReward só foi chamado uma vez, mesmo reabrindo e finalizando de novo');
});

// Regressão (só foi pega pela validação ao vivo, não pelos testes com fake
// claimReward acima): o hábito "academia" é modo booleano — claimReward()
// sozinho NÃO concede XP, porque exige a meta diária (todayAmt >= goalAmount)
// já cumprida. window.mscFinishSession precisa do mesmo pré-passo que
// window.habitClaim já faz pra hábitos booleanos: addAmount(1) antes de
// claimReward(), só se ainda não cumprida hoje.
test('integração real com o hábito booleano "academia": precisa de addAmount(1) antes de claimReward() pra conceder XP', () => {
  const academiaUC = makeHabitUseCases({
    repository: _fakeHabitRepo(), config: HABIT_CONFIGS.academia, playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });

  function claimAcademiaForSession() {
    if (academiaUC.getData().claimedDate !== fmtD(new Date())) academiaUC.addAmount(1);
    return academiaUC.claimReward();
  }

  const withoutPrestep = academiaUC.claimReward();
  assert.equal(withoutPrestep.success, false, 'sem o pré-passo, claimReward() sozinho não concede nada pra hábito booleano');

  const withPrestep = claimAcademiaForSession();
  assert.equal(withPrestep.success, true, 'com addAmount(1) prévio, claimReward() concede a recompensa normalmente');
});

// ── Idempotência do amount bruto diário em retries (ALT-04) ─────────────────
// Reproduz exatamente a lógica corrigida de _claimAcademiaForSession()
// (main.js): decide chamar addAmount(1) olhando a QUANTIDADE REAL já
// lançada hoje (calcTodayAmount < goalAmount), nunca claimedDate — que só é
// setado quando claimReward() termina com sucesso, e por isso não serve
// pra saber se addAmount(1) já rodou numa tentativa anterior que falhou
// depois desse ponto.
console.log('\n[main.js (_claimAcademiaForSession) — idempotência do amount diário em retries (ALT-04)]');

function _simulateClaimAcademiaForSession(academiaUC, { throwClaimReward = false } = {}) {
  const data = academiaUC.getData();
  const todayAmt = calcTodayAmount(data.logs, fmtD(new Date()));
  if (todayAmt < data.goalAmount) {
    academiaUC.addAmount(1);
  }
  if (throwClaimReward) throw new Error('falha simulada em claimReward');
  return academiaUC.claimReward();
}

function _realAcademiaUC() {
  return makeHabitUseCases({
    repository: _fakeHabitRepo(), config: HABIT_CONFIGS.academia, playerUC: _noopPlayerUC(), notifier: _noopNotifier(),
  });
}

function _todayLogsTotal(academiaUC) {
  return calcTodayAmount(academiaUC.getData().logs, fmtD(new Date()));
}

test('ALT-04 sucesso normal (sem falha): uma chamada adiciona exatamente 1 ao log de hoje e concede XP', () => {
  const academiaUC = _realAcademiaUC();
  const result = _simulateClaimAcademiaForSession(academiaUC);
  assert.equal(result.success, true);
  assert.equal(_todayLogsTotal(academiaUC), 1);
  assert.equal(academiaUC.getData().claimedDate, fmtD(new Date()));
});

test('ALT-04 falha intermediária: addAmount(1) roda e persiste, claimReward lança — log de hoje fica em 1, não em 0 nem perdido', () => {
  const academiaUC = _realAcademiaUC();
  assert.throws(() => _simulateClaimAcademiaForSession(academiaUC, { throwClaimReward: true }));
  assert.equal(_todayLogsTotal(academiaUC), 1, 'addAmount já persistiu antes do throw simulado — o lançamento não desaparece');
  assert.equal(academiaUC.getData().claimedDate, null, 'claimReward nunca terminou — claimedDate não foi setado');
});

test('ALT-04 retry após falha: NÃO chama addAmount(1) de novo (meta já atingida pelo lançamento da 1ª tentativa) — log de hoje continua em 1, e dessa vez concede XP', () => {
  const academiaUC = _realAcademiaUC();
  assert.throws(() => _simulateClaimAcademiaForSession(academiaUC, { throwClaimReward: true }));
  assert.equal(_todayLogsTotal(academiaUC), 1);

  const retry = _simulateClaimAcademiaForSession(academiaUC); // sem falha desta vez
  assert.equal(retry.success, true);
  assert.equal(_todayLogsTotal(academiaUC), 1, 'retry não duplicou o amount — continua em 1 após a 2ª tentativa');
  assert.equal(academiaUC.getData().claimedDate, fmtD(new Date()));
});

test('ALT-04 múltiplas tentativas (3 falhas seguidas antes de suceder): log de hoje nunca passa de 1', () => {
  const academiaUC = _realAcademiaUC();
  for (let i = 0; i < 3; i++) {
    assert.throws(() => _simulateClaimAcademiaForSession(academiaUC, { throwClaimReward: true }));
    assert.equal(_todayLogsTotal(academiaUC), 1, `continua em 1 após a tentativa falha #${i + 1}`);
  }
  const finalTry = _simulateClaimAcademiaForSession(academiaUC);
  assert.equal(finalTry.success, true);
  assert.equal(_todayLogsTotal(academiaUC), 1, 'nenhuma das 3 falhas nem a tentativa final duplicou o lançamento diário');
});

test('ALT-04 integração completa com finishSession/markHabitSynced: sessão pendente após falha, recuperada no retry, sem duplicar log diário', () => {
  const { sessionUC } = _setupSessionUC();
  const academiaUC = _realAcademiaUC();

  function simulateFinish(id, { throwClaimReward = false } = {}) {
    const result = sessionUC.finishSession(id);
    if (!result.success || !result.needsHabitSync) return result;
    try {
      _simulateClaimAcademiaForSession(academiaUC, { throwClaimReward });
      sessionUC.markHabitSynced(id);
    } catch { /* fica pendente, igual a mscFinishSession real */ }
    return result;
  }

  const { session } = sessionUC.startAdhocSession();
  simulateFinish(session.id, { throwClaimReward: true });
  assert.equal(sessionUC.getSession(session.id).academiaHabitClaimed, false, 'sessão continua pendente após a falha');
  assert.equal(_todayLogsTotal(academiaUC), 1, 'addAmount já rodou uma vez, mesmo com a sessão ainda pendente');

  sessionUC.reopenSession(session.id);
  simulateFinish(session.id); // retry sem falha
  assert.equal(sessionUC.getSession(session.id).academiaHabitClaimed, true, 'sessão sincronizada no retry');
  assert.equal(_todayLogsTotal(academiaUC), 1, 'log diário continua em 1 depois do retry bem-sucedido — nunca duplicou');
});

test('ALT-04 preserva o comportamento de duas sessões finalizadas no mesmo dia, sem nenhuma falha (regressão)', () => {
  const { sessionUC } = _setupSessionUC();
  const academiaUC = _realAcademiaUC();

  function simulateFinish(id) {
    const result = sessionUC.finishSession(id);
    if (!result.success || !result.needsHabitSync) return result;
    try {
      _simulateClaimAcademiaForSession(academiaUC);
      sessionUC.markHabitSynced(id);
    } catch { /* não esperado neste teste */ }
    return result;
  }

  const { session: s1 } = sessionUC.startAdhocSession();
  simulateFinish(s1.id);
  const { session: s2 } = sessionUC.startAdhocSession();
  simulateFinish(s2.id);

  assert.equal(sessionUC.getSession(s1.id).academiaHabitClaimed, true);
  assert.equal(sessionUC.getSession(s2.id).academiaHabitClaimed, true);
  assert.equal(_todayLogsTotal(academiaUC), 1, '2 sessões no mesmo dia continuam resultando em 1 único lançamento diário, não 2');
});

// ── window.habitClaim — mesma correção de idempotência (ALT-04 generalizado) ─
// Reproduz exatamente a lógica corrigida de window.habitClaim (main.js) pro
// bloco cfg.mode === 'boolean' — usado por Academia E Creatina. Água/Leitura
// (mode:'amount') nunca entram nesse bloco, nem antes nem depois da correção.
console.log('\n[main.js (window.habitClaim) — idempotência do lançamento diário (Academia/Creatina)]');

function _realHabitUC(config) {
  return makeHabitUseCases({ repository: _fakeHabitRepo(), config, playerUC: _noopPlayerUC(), notifier: _noopNotifier() });
}

function _simulateHabitClaim(uc, cfg, { throwClaimReward = false } = {}) {
  if (cfg.mode === 'boolean') {
    const data = uc.getData();
    const todayAmt = calcTodayAmount(data.logs, fmtD(new Date()));
    if (todayAmt < data.goalAmount) {
      uc.addAmount(1);
    }
  }
  if (throwClaimReward) throw new Error('falha simulada em claimReward');
  return uc.claimReward();
}

test('habitClaim (Academia) — primeiro clique do dia registra a quantidade e concede a recompensa', () => {
  const uc = _realHabitUC(HABIT_CONFIGS.academia);
  const result = _simulateHabitClaim(uc, HABIT_CONFIGS.academia);
  assert.equal(result.success, true);
  assert.equal(_todayLogsTotal(uc), 1);
  assert.equal(uc.getData().claimedDate, fmtD(new Date()));
});

test('habitClaim (Academia) — falha intermediária: addAmount já persistiu, retry não duplica o lançamento diário', () => {
  const uc = _realHabitUC(HABIT_CONFIGS.academia);
  assert.throws(() => _simulateHabitClaim(uc, HABIT_CONFIGS.academia, { throwClaimReward: true }));
  assert.equal(_todayLogsTotal(uc), 1, 'addAmount já rodou antes do throw simulado');
  assert.equal(uc.getData().claimedDate, null);

  const retry = _simulateHabitClaim(uc, HABIT_CONFIGS.academia); // sem falha desta vez
  assert.equal(retry.success, true);
  assert.equal(_todayLogsTotal(uc), 1, 'retry não duplicou — continua em 1 lançamento');
  assert.equal(uc.getData().claimedDate, fmtD(new Date()));
});

test('habitClaim (Academia) — repetidas tentativas depois da meta já atingida não geram lançamentos adicionais', () => {
  const uc = _realHabitUC(HABIT_CONFIGS.academia);
  _simulateHabitClaim(uc, HABIT_CONFIGS.academia); // 1º clique normal, já concede a recompensa
  assert.equal(_todayLogsTotal(uc), 1);

  // cliques repetidos no mesmo dia (botão clicado de novo por engano, etc.)
  for (let i = 0; i < 3; i++) {
    const repeat = _simulateHabitClaim(uc, HABIT_CONFIGS.academia);
    assert.equal(repeat.success, false, 'já reclamado hoje — claimReward recusa normalmente, sem exceção');
  }
  assert.equal(_todayLogsTotal(uc), 1, 'nenhum clique repetido gerou lançamento adicional');
});

test('habitClaim (Academia) — múltiplas falhas seguidas antes de suceder: lançamento diário nunca passa de 1, XP concedido uma única vez', () => {
  const uc = _realHabitUC(HABIT_CONFIGS.academia);
  for (let i = 0; i < 3; i++) {
    assert.throws(() => _simulateHabitClaim(uc, HABIT_CONFIGS.academia, { throwClaimReward: true }));
    assert.equal(_todayLogsTotal(uc), 1, `continua em 1 após a tentativa falha #${i + 1}`);
  }
  const finalTry = _simulateHabitClaim(uc, HABIT_CONFIGS.academia);
  assert.equal(finalTry.success, true);
  assert.equal(_todayLogsTotal(uc), 1);
  assert.equal(uc.getData().streak, 1, 'XP/streak concedido uma única vez, não uma vez por tentativa');
});

test('habitClaim (Creatina) — mesma proteção se aplica, idêntica à Academia', () => {
  const uc = _realHabitUC(HABIT_CONFIGS.creatina);
  assert.throws(() => _simulateHabitClaim(uc, HABIT_CONFIGS.creatina, { throwClaimReward: true }));
  assert.equal(_todayLogsTotal(uc), 1, 'addAmount já persistiu antes do throw simulado');

  const retry = _simulateHabitClaim(uc, HABIT_CONFIGS.creatina);
  assert.equal(retry.success, true);
  assert.equal(_todayLogsTotal(uc), 1, 'retry não duplicou o lançamento diário da Creatina');
  assert.equal(uc.getData().streak, 1);
});

test('habitClaim (Água, mode:"amount") — bloco de proteção nunca roda, comportamento inalterado', () => {
  const uc = _realHabitUC(HABIT_CONFIGS.water);
  // Sem nenhum addAmount manual prévio — pra um hábito de quantidade, o
  // claim sozinho nunca deveria lançar nada: o bloco inteiro de
  // addAmount(1)/goalAmount é exclusivo de cfg.mode === 'boolean'.
  const result = _simulateHabitClaim(uc, HABIT_CONFIGS.water);
  assert.equal(_todayLogsTotal(uc), 0, 'nenhum lançamento foi criado pelo claim — hábito de quantidade não passa pelo bloco booleano');
  assert.equal(result.success, false, 'sem quantidade lançada ainda, meta não foi atingida — comportamento idêntico ao de antes da correção');
});

test('habitClaim (Leitura, mode:"amount") — bloco de proteção nunca roda, comportamento inalterado', () => {
  const uc = _realHabitUC(HABIT_CONFIGS.leitura);
  const result = _simulateHabitClaim(uc, HABIT_CONFIGS.leitura);
  assert.equal(_todayLogsTotal(uc), 0);
  assert.equal(result.success, false);
});

// ── Recuperação de recompensa pendente no boot (ALT-03) ──────────────────────
// Simula exatamente a orquestração de _recoverPendingAcademiaRewards (main.js):
// pra cada sessão finalizada com academiaHabitClaimed:false, tenta
// claimReward() de novo; markHabitSynced só é chamado se não lançar.
console.log('\n[workoutSessionUseCases — recuperação de recompensa pendente (ALT-03)]');

function _simulateRecoverPendingAcademiaRewards(sessionUC, claimRewardFn) {
  const pending = sessionUC.getSessionsPendingHabitSync();
  const attempts = [];
  pending.forEach(({ id }) => {
    try {
      const claimResult = claimRewardFn();
      sessionUC.markHabitSynced(id);
      attempts.push({ id, threw: false, claimResult });
    } catch {
      attempts.push({ id, threw: true });
    }
  });
  return attempts;
}

test('getSessionsPendingHabitSync retorna vazio quando não há sessão pendente', () => {
  const { sessionUC } = _setupSessionUC();
  const { session } = sessionUC.startAdhocSession();
  _simulateFinishSession(sessionUC, () => ({ success: true, xpResult: {} }), session.id);
  assert.deepEqual(sessionUC.getSessionsPendingHabitSync(), []);
});

test('getSessionsPendingHabitSync encontra sessão finalizada cuja última tentativa lançou exceção', () => {
  const { sessionUC } = _setupSessionUC();
  const { session } = sessionUC.startAdhocSession();
  _simulateFinishSession(sessionUC, () => { throw new Error('falha simulada'); }, session.id);

  const pending = sessionUC.getSessionsPendingHabitSync();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].id, session.id);
});

test('recuperação no boot: sessão pendente sincroniza com sucesso na próxima tentativa, sem exceção propagar', () => {
  const { sessionUC } = _setupSessionUC();
  const { session } = sessionUC.startAdhocSession();
  _simulateFinishSession(sessionUC, () => { throw new Error('falha simulada'); }, session.id);
  assert.equal(sessionUC.getSession(session.id).academiaHabitClaimed, false, 'pré-condição: ficou pendente');

  const attempts = _simulateRecoverPendingAcademiaRewards(sessionUC, () => ({ success: true, xpResult: {} }));

  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].threw, false);
  assert.equal(sessionUC.getSession(session.id).academiaHabitClaimed, true, 'recuperada automaticamente, sem precisar reabrir manualmente');
  assert.deepEqual(sessionUC.getSessionsPendingHabitSync(), []);
});

test('recuperação no boot: se a tentativa falhar de novo, a sessão continua pendente e nada escapa como exceção não tratada', () => {
  const { sessionUC } = _setupSessionUC();
  const { session } = sessionUC.startAdhocSession();
  _simulateFinishSession(sessionUC, () => { throw new Error('falha simulada'); }, session.id);

  // chamar a função de recuperação diretamente (sem try/catch no teste) —
  // se a implementação deixasse a exceção escapar, este teste falharia aqui.
  const attempts = _simulateRecoverPendingAcademiaRewards(sessionUC, () => { throw new Error('ainda falhando'); });

  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].threw, true);
  assert.equal(sessionUC.getSession(session.id).academiaHabitClaimed, false, 'continua pendente — não finge que sincronizou');
  assert.equal(sessionUC.getSessionsPendingHabitSync().length, 1, 'ainda aparece pra uma próxima tentativa de recuperação');
});

test('recuperação no boot rodada duas vezes seguidas nunca tenta sincronizar de novo uma sessão já recuperada (sem XP duplicado)', () => {
  const { sessionUC } = _setupSessionUC();
  const { session } = sessionUC.startAdhocSession();
  _simulateFinishSession(sessionUC, () => { throw new Error('falha simulada'); }, session.id);

  let attempts = 0;
  const countingClaimReward = () => { attempts++; return { success: true, xpResult: {} }; };

  _simulateRecoverPendingAcademiaRewards(sessionUC, countingClaimReward); // 1º "boot" — recupera
  _simulateRecoverPendingAcademiaRewards(sessionUC, countingClaimReward); // 2º "boot" — nada pendente

  assert.equal(attempts, 1, 'claimReward só foi chamado uma vez no total, mesmo simulando dois reloads seguidos');
});

test('recuperação no boot trata múltiplas sessões pendentes de forma independente — uma falhando não bloqueia a outra', () => {
  const { sessionUC } = _setupSessionUC();
  const { session: sA } = sessionUC.startAdhocSession();
  _simulateFinishSession(sessionUC, () => { throw new Error('falha simulada A'); }, sA.id);
  sessionUC.reopenSession(sA.id);
  sessionUC.finishSession(sA.id); // sA de volta a finalizado, ainda pendente (sem tentar sync de novo aqui)

  const { session: sB } = sessionUC.startAdhocSession();
  _simulateFinishSession(sessionUC, () => { throw new Error('falha simulada B'); }, sB.id);

  assert.equal(sessionUC.getSessionsPendingHabitSync().length, 2, 'pré-condição: as duas estão pendentes');

  let call = 0;
  const halfFailingClaimReward = () => {
    call++;
    if (call === 1) return { success: true, xpResult: {} }; // 1ª sessão processada recupera
    throw new Error('continua falhando pra essa'); // 2ª sessão processada continua falhando
  };

  const attempts = _simulateRecoverPendingAcademiaRewards(sessionUC, halfFailingClaimReward);

  assert.equal(attempts.length, 2);
  const stillPending = sessionUC.getSessionsPendingHabitSync();
  assert.equal(stillPending.length, 1, 'uma das duas foi recuperada, a outra continua pendente — nenhuma trava a outra');
});

// ── workoutProgressAnalyzer ───────────────────────────────────────────────────
console.log('\n[workoutProgressAnalyzer]');

function _set(fields) { return normalizeSet(fields); }
function _entry(exerciseId, sets) { return normalizeSessionEntry({ exerciseId, sets }); }
function _finSession(fields) {
  return createWorkoutSession({ status: 'finalizado', finishedAt: new Date().toISOString(), ...fields });
}

test('validSets exclui séries com completed:false', () => {
  const sets = [_set({ reps: 10 }), { ..._set({ reps: 8 }), completed: false }];
  assert.equal(validSets(sets).length, 1);
});

test('groupSetsByUnit separa por unidade; sets sem carga ficam em grupo próprio, nunca misturados', () => {
  const sets = [_set({ load: 40, loadUnit: 'kg', reps: 10 }), _set({ load: 90, loadUnit: 'lb', reps: 10 }), _set({ load: null, reps: 15 })];
  const groups = groupSetsByUnit(sets);
  assert.equal(groups['kg'].length, 1);
  assert.equal(groups['lb'].length, 1);
  assert.equal(groups['__sem_carga__'].length, 1);
});

test('calcSessionVolume soma só por unidade, ignora sets sem carga e completed:false', () => {
  const entry = _entry('e1', [
    _set({ load: 40, loadUnit: 'kg', reps: 10 }),
    _set({ load: 40, loadUnit: 'kg', reps: 8 }),
    { ..._set({ load: 100, loadUnit: 'kg', reps: 100 }), completed: false },
    _set({ load: null, reps: 15 }),
  ]);
  const volume = calcSessionVolume(entry);
  assert.deepEqual(volume, { kg: 720 }); // 40*10 + 40*8 — nunca inclui a série não confirmada nem a sem carga
});

test('getExerciseSessions retorna só finalizadas, ordenadas por startedAt', () => {
  const s1 = _finSession({ startedAt: '2026-01-02T00:00:00.000Z', entries: [_entry('e1', [])] });
  const s2 = _finSession({ startedAt: '2026-01-01T00:00:00.000Z', entries: [_entry('e1', [])] });
  const draft = createWorkoutSession({ status: 'em_andamento', entries: [_entry('e1', [])] });
  const result = getExerciseSessions([s1, s2, draft], 'e1');
  assert.equal(result.length, 2);
  assert.equal(result[0].startedAt, '2026-01-01T00:00:00.000Z', 'mais antiga primeiro');
});

test('getLastLoad pega a carga mais recente, nunca mistura unidade', () => {
  const s1 = _finSession({ startedAt: '2026-01-01T00:00:00.000Z', entries: [_entry('e1', [_set({ load: 40, loadUnit: 'kg', reps: 10 })])] });
  const s2 = _finSession({ startedAt: '2026-01-02T00:00:00.000Z', entries: [_entry('e1', [_set({ load: 45, loadUnit: 'kg', reps: 10 })])] });
  const last = getLastLoad([s1, s2], 'e1');
  assert.equal(last.load, 45);
  assert.equal(last.loadUnit, 'kg');
});

test('getMaxLoadByUnit calcula máximo separadamente por unidade — nunca compara kg com lb', () => {
  const s1 = _finSession({ startedAt: '2026-01-01T00:00:00.000Z', entries: [_entry('e1', [_set({ load: 40, loadUnit: 'kg', reps: 10 }), _set({ load: 90, loadUnit: 'lb', reps: 10 })])] });
  const s2 = _finSession({ startedAt: '2026-01-02T00:00:00.000Z', entries: [_entry('e1', [_set({ load: 35, loadUnit: 'kg', reps: 10 }), _set({ load: 95, loadUnit: 'lb', reps: 10 })])] });
  const max = getMaxLoadByUnit([s1, s2], 'e1');
  assert.equal(max.kg.load, 40, 'máximo em kg é 40, da primeira sessão, não comparado com lb');
  assert.equal(max.lb.load, 95);
});

test('getVolumeHistory inclui totalReps/totalSets mesmo sem nenhuma carga registrada', () => {
  const s1 = _finSession({ startedAt: '2026-01-01T00:00:00.000Z', entries: [_entry('e1', [_set({ load: null, reps: 15 }), _set({ load: null, reps: 12 })])] });
  const history = getVolumeHistory([s1], 'e1');
  assert.deepEqual(history[0].volumeByUnit, {});
  assert.equal(history[0].totalReps, 27);
  assert.equal(history[0].totalSets, 2);
});

test('compareSessions: mesma unidade — carga e volume comparáveis', () => {
  const s1 = _finSession({ startedAt: '2026-01-01T00:00:00.000Z', entries: [_entry('e1', [_set({ load: 40, loadUnit: 'kg', reps: 10 })])] });
  const s2 = _finSession({ startedAt: '2026-01-02T00:00:00.000Z', entries: [_entry('e1', [_set({ load: 45, loadUnit: 'kg', reps: 10 })])] });
  const result = compareSessions(s1, s2, 'e1');
  assert.equal(result.comparable, true);
  assert.equal(result.load.comparable, true);
  assert.equal(result.load.deltaMax, 5);
});

test('compareSessions: unidades incompatíveis — carga/volume não comparável, motivo explícito', () => {
  const s1 = _finSession({ entries: [_entry('e1', [_set({ load: 40, loadUnit: 'kg', reps: 10 })])] });
  const s2 = _finSession({ entries: [_entry('e1', [_set({ load: 90, loadUnit: 'lb', reps: 10 })])] });
  const result = compareSessions(s1, s2, 'e1');
  assert.equal(result.comparable, true, 'reps/séries ainda são comparáveis');
  assert.equal(result.load.comparable, false);
  assert.equal(result.load.reason, 'incompatible_units');
});

test('compareSessions: uma sessão sem carga nenhuma — "no_load_data"', () => {
  const s1 = _finSession({ entries: [_entry('e1', [_set({ load: null, reps: 15 })])] });
  const s2 = _finSession({ entries: [_entry('e1', [_set({ load: 40, loadUnit: 'kg', reps: 10 })])] });
  const result = compareSessions(s1, s2, 'e1');
  assert.equal(result.load.comparable, false);
  assert.equal(result.load.reason, 'no_load_data');
});

test('compareSessions: exercício ausente numa das sessões — "exercise_not_in_session"', () => {
  const s1 = _finSession({ entries: [_entry('e1', [_set({ reps: 10 })])] });
  const s2 = _finSession({ entries: [_entry('e2', [_set({ reps: 10 })])] });
  const result = compareSessions(s1, s2, 'e1');
  assert.equal(result.comparable, false);
  assert.equal(result.reason, 'exercise_not_in_session');
});

test('compareSessions: só séries com completed:false — "no_valid_sets"', () => {
  const s1 = _finSession({ entries: [_entry('e1', [{ ..._set({ reps: 10 }), completed: false }])] });
  const s2 = _finSession({ entries: [_entry('e1', [_set({ reps: 10 })])] });
  const result = compareSessions(s1, s2, 'e1');
  assert.equal(result.comparable, false);
  assert.equal(result.reason, 'no_valid_sets');
});

test('compareSessions: exclui séries completed:false do cálculo de reps/séries', () => {
  const s1 = _finSession({ entries: [_entry('e1', [_set({ reps: 10 }), { ..._set({ reps: 99 }), completed: false }])] });
  const s2 = _finSession({ entries: [_entry('e1', [_set({ reps: 10 })])] });
  const result = compareSessions(s1, s2, 'e1');
  assert.equal(result.reps.a, 10, 'a série não confirmada (99 reps) nunca entra na soma');
});

// ── workoutProgressAnalyzer — normalização de unidade (ALT-02) ──────────────
console.log('\n[workoutProgressAnalyzer — normalização de unidade de carga]');

test('normalizeUnitKey trata "Kg", "kg" e " kg " como a mesma unidade', () => {
  assert.equal(normalizeUnitKey('Kg'), 'kg');
  assert.equal(normalizeUnitKey('kg'), 'kg');
  assert.equal(normalizeUnitKey(' kg '), 'kg');
  assert.equal(normalizeUnitKey('KG'), 'kg');
});

test('normalizeUnitKey mantém kg e lb como unidades genuinamente diferentes', () => {
  assert.notEqual(normalizeUnitKey('kg'), normalizeUnitKey('lb'));
  assert.equal(normalizeUnitKey('Lb'), 'lb');
});

test('groupSetsByUnit: "Kg", "kg" e " kg " caem no mesmo grupo, nunca tratadas como unidades diferentes', () => {
  const sets = [
    _set({ load: 40, loadUnit: 'Kg', reps: 10 }),
    _set({ load: 42, loadUnit: 'kg', reps: 8 }),
    _set({ load: 44, loadUnit: ' kg ', reps: 6 }),
    _set({ load: 90, loadUnit: 'lb', reps: 10 }),
  ];
  const groups = groupSetsByUnit(sets);
  assert.equal(groups['kg'].length, 3, 'as 3 variações de "kg" caem no mesmo grupo');
  assert.equal(groups['lb'].length, 1, 'lb continua separado, unidade genuinamente diferente');
  assert.equal(groups['Kg'], undefined, 'não existe grupo com a grafia original — só a chave normalizada');
});

test('calcSessionVolume soma variações de case/espaço da mesma unidade num único total', () => {
  const entry = _entry('e1', [
    _set({ load: 40, loadUnit: 'Kg', reps: 10 }),
    _set({ load: 40, loadUnit: ' kg ', reps: 8 }),
  ]);
  const volume = calcSessionVolume(entry);
  assert.deepEqual(volume, { kg: 720 }); // 40*10 + 40*8, uma única chave "kg"
});

test('getMaxLoadByUnit: carga digitada como "KG" numa sessão e "kg" noutra é comparada como a mesma unidade', () => {
  const s1 = _finSession({ startedAt: '2026-01-01T00:00:00.000Z', entries: [_entry('e1', [_set({ load: 40, loadUnit: 'KG', reps: 10 })])] });
  const s2 = _finSession({ startedAt: '2026-01-02T00:00:00.000Z', entries: [_entry('e1', [_set({ load: 45, loadUnit: ' kg', reps: 10 })])] });
  const max = getMaxLoadByUnit([s1, s2], 'e1');
  assert.equal(Object.keys(max).length, 1, 'uma única chave de unidade, não duas');
  assert.equal(max.kg.load, 45, 'máximo calculado entre as duas sessões, não perdido por divergência de grafia');
});

test('getLoadHistoryByUnit: "Kg" e "kg" em sessões diferentes geram uma única série no gráfico', () => {
  const s1 = _finSession({ startedAt: '2026-01-01T00:00:00.000Z', entries: [_entry('e1', [_set({ load: 40, loadUnit: 'Kg', reps: 10 })])] });
  const s2 = _finSession({ startedAt: '2026-01-02T00:00:00.000Z', entries: [_entry('e1', [_set({ load: 45, loadUnit: 'kg', reps: 10 })])] });
  const history = getLoadHistoryByUnit([s1, s2], 'e1');
  assert.equal(Object.keys(history).length, 1, 'uma única série "kg", não duas séries quase vazias');
  assert.equal(history.kg.length, 2);
});

test('compareSessions: "Kg" numa sessão e "kg" na outra são comparáveis (mesma unidade normalizada)', () => {
  const s1 = _finSession({ startedAt: '2026-01-01T00:00:00.000Z', entries: [_entry('e1', [_set({ load: 40, loadUnit: 'Kg', reps: 10 })])] });
  const s2 = _finSession({ startedAt: '2026-01-02T00:00:00.000Z', entries: [_entry('e1', [_set({ load: 45, loadUnit: ' kg ', reps: 10 })])] });
  const result = compareSessions(s1, s2, 'e1');
  assert.equal(result.load.comparable, true, 'antes da normalização isso cairia em incompatible_units por engano');
  assert.equal(result.load.unit, 'kg');
  assert.equal(result.load.deltaMax, 5);
});

test('compareSessions: "Kg" e "LB" continuam genuinamente incompatíveis mesmo normalizadas', () => {
  const s1 = _finSession({ entries: [_entry('e1', [_set({ load: 40, loadUnit: 'Kg', reps: 10 })])] });
  const s2 = _finSession({ entries: [_entry('e1', [_set({ load: 90, loadUnit: 'LB', reps: 10 })])] });
  const result = compareSessions(s1, s2, 'e1');
  assert.equal(result.load.comparable, false);
  assert.equal(result.load.reason, 'incompatible_units');
});

// ── workoutProgressUseCases ──────────────────────────────────────────────────
console.log('\n[workoutProgressUseCases]');

function _setupProgressUC() {
  const planRepo = _fakePlanRepo({ plans: [] });
  const planUC = makeWorkoutPlanUseCases({ repository: planRepo });
  const exerciseUC = makeExerciseUseCases({ repository: _fakeExerciseRepo({ custom: [] }), planUC });
  const sessionUC = makeWorkoutSessionUseCases({ repository: _fakeSessionRepo({ sessions: [] }), planUC, exerciseUC });
  const progressUC = makeWorkoutProgressUseCases({ sessionUC, exerciseUC });
  return { planUC, exerciseUC, sessionUC, progressUC };
}

test('getExercisesWithHistory agrupa por exerciseId, nunca por nome — dois exercícios de nome igual nunca se combinam', () => {
  const { exerciseUC, sessionUC, progressUC } = _setupProgressUC();
  const { exercise: dup1 } = exerciseUC.addExercise({ name: 'Rosca' });
  const { exercise: dup2 } = exerciseUC.addExercise({ name: 'Rosca' }); // mesmo nome, id diferente
  assert.notEqual(dup1.id, dup2.id);

  const { session: s1 } = sessionUC.startAdhocSession();
  sessionUC.addEntry(s1.id, dup1.id);
  sessionUC.addSet(s1.id, dup1.id, { reps: 10, load: null, loadUnit: null });
  sessionUC.finishSession(s1.id);

  const { session: s2 } = sessionUC.startAdhocSession();
  sessionUC.addEntry(s2.id, dup2.id);
  sessionUC.addSet(s2.id, dup2.id, { reps: 12, load: null, loadUnit: null });
  sessionUC.finishSession(s2.id);

  const list = progressUC.getExercisesWithHistory();
  const roscaEntries = list.filter((e) => e.name === 'Rosca');
  assert.equal(roscaEntries.length, 2, 'dois exercícios com mesmo nome aparecem como 2 entradas distintas, nunca combinadas');
  assert.notEqual(roscaEntries[0].exerciseId, roscaEntries[1].exerciseId);
});

test('getExercisesWithHistory: exercício arquivado continua aparecendo, com nome do catálogo', () => {
  const { exerciseUC, sessionUC, progressUC } = _setupProgressUC();
  const { exercise } = exerciseUC.addExercise({ name: 'Supino' });
  const { session } = sessionUC.startAdhocSession();
  sessionUC.addEntry(session.id, exercise.id);
  sessionUC.addSet(session.id, exercise.id, { reps: 10, load: null, loadUnit: null });
  sessionUC.finishSession(session.id);
  exerciseUC.archiveExercise(exercise.id);

  const entry = progressUC.getExercisesWithHistory().find((e) => e.exerciseId === exercise.id);
  assert.ok(entry, 'exercício arquivado continua navegável no histórico');
  assert.equal(entry.archived, true);
  assert.equal(entry.name, 'Supino');
});

test('getExercisesWithHistory: exercício excluído do catálogo aparece com o nome do snapshot (deleted:true)', () => {
  const { exerciseUC, sessionUC, planUC, progressUC } = _setupProgressUC();
  const { exercise } = exerciseUC.addExercise({ name: 'Rosca Concentrada' });
  const { session } = sessionUC.startAdhocSession();
  sessionUC.addEntry(session.id, exercise.id);
  sessionUC.addSet(session.id, exercise.id, { reps: 10, load: null, loadUnit: null });
  sessionUC.finishSession(session.id);
  exerciseUC.removeExercise(exercise.id); // não está em nenhuma ficha, exclusão permitida

  const entry = progressUC.getExercisesWithHistory().find((e) => e.exerciseId === exercise.id);
  assert.ok(entry);
  assert.equal(entry.deleted, true);
  assert.equal(entry.name, 'Rosca Concentrada', 'nome vem do snapshot da sessão, não do catálogo (que não tem mais o exercício)');
});

test('getExerciseStats: sessão em_andamento não entra nas estatísticas, mas sinaliza hasActiveEdit', () => {
  const { exerciseUC, sessionUC, progressUC } = _setupProgressUC();
  const { exercise } = exerciseUC.addExercise({ name: 'Supino' });
  const { session } = sessionUC.startAdhocSession();
  sessionUC.addEntry(session.id, exercise.id);
  sessionUC.addSet(session.id, exercise.id, { reps: 10, load: 40, loadUnit: 'kg' });
  // sessão permanece em_andamento — nunca finalizada

  const stats = progressUC.getExerciseStats(exercise.id);
  assert.equal(stats.sessionCount, 0, 'sessão em andamento não conta nas estatísticas');
  assert.equal(stats.hasActiveEdit, true);
});

test('getExerciseStats: sessão reaberta some do histórico até ser finalizada de novo', () => {
  const { exerciseUC, sessionUC, progressUC } = _setupProgressUC();
  const { exercise } = exerciseUC.addExercise({ name: 'Supino' });
  const { session } = sessionUC.startAdhocSession();
  sessionUC.addEntry(session.id, exercise.id);
  sessionUC.addSet(session.id, exercise.id, { reps: 10, load: 40, loadUnit: 'kg' });
  sessionUC.finishSession(session.id);

  assert.equal(progressUC.getExerciseStats(exercise.id).sessionCount, 1);

  sessionUC.reopenSession(session.id);
  assert.equal(progressUC.getExerciseStats(exercise.id).sessionCount, 0, 'some do histórico enquanto está sendo editada');
  assert.equal(progressUC.getExerciseStats(exercise.id).hasActiveEdit, true);

  sessionUC.finishSession(session.id);
  assert.equal(progressUC.getExerciseStats(exercise.id).sessionCount, 1, 'reaparece ao finalizar de novo');
});

test('getExerciseStats: sem nenhuma sessão finalizada retorna stats vazias, sem lançar exceção', () => {
  const { progressUC } = _setupProgressUC();
  const stats = progressUC.getExerciseStats('exercicio-sem-historico');
  assert.equal(stats.sessionCount, 0);
  assert.equal(stats.lastLoad, null);
  assert.deepEqual(stats.maxLoadByUnit, {});
  assert.deepEqual(stats.volumeHistory, []);
});

test('compareTwoSessions recusa sessão inexistente', () => {
  const { progressUC } = _setupProgressUC();
  const result = progressUC.compareTwoSessions('nao-existe-a', 'nao-existe-b', 'e1');
  assert.equal(result.comparable, false);
  assert.equal(result.reason, 'session_not_found');
});

test('compareTwoSessions recusa sessão não finalizada', () => {
  const { exerciseUC, sessionUC, progressUC } = _setupProgressUC();
  const { exercise } = exerciseUC.addExercise({ name: 'Supino' });
  const { session: s1 } = sessionUC.startAdhocSession();
  sessionUC.addEntry(s1.id, exercise.id);
  sessionUC.addSet(s1.id, exercise.id, { reps: 10, load: 40, loadUnit: 'kg' });
  sessionUC.finishSession(s1.id);
  const { session: s2 } = sessionUC.startAdhocSession(); // continua em_andamento

  const result = progressUC.compareTwoSessions(s1.id, s2.id, exercise.id);
  assert.equal(result.comparable, false);
  assert.equal(result.reason, 'session_not_finalized');
});

test('workoutProgressUseCases não lança mesmo com dado corrompido herdado de musculacao_sessoes_v1', () => {
  const planUC = makeWorkoutPlanUseCases({ repository: _fakePlanRepo({ plans: [] }) });
  const exerciseUC = makeExerciseUseCases({ repository: _fakeExerciseRepo({ custom: [] }), planUC });
  const sessionUC = makeWorkoutSessionUseCases({ repository: _fakeSessionRepo({ sessions: 'oops' }), planUC, exerciseUC });
  const progressUC = makeWorkoutProgressUseCases({ sessionUC, exerciseUC });
  assert.deepEqual(progressUC.getExercisesWithHistory(), []);
  assert.equal(progressUC.getExerciseStats('qualquer').sessionCount, 0);
});

// ── diaryRenderer — regressão a dado corrompido em diary_v1 (CRIT-01) ───────
console.log('\n[diaryRenderer — resiliência a dado corrompido em diary_v1]');

/**
 * Cria um diaryRenderer com um stub mínimo de localStorage (sem nova
 * dependência) contendo `rawValue` já serializado em diary_v1, chama
 * render() com um stub mínimo de document, e devolve { entries, html }
 * pra inspeção — sem nunca deixar escapar uma exceção real do teste em si
 * (quem decide se deveria ter lançado é o próprio assert dentro de fn).
 */
function _withFakeDiaryStorage(rawValue) {
  const originalLocalStorage = globalThis.localStorage;
  const originalDocument = globalThis.document;
  globalThis.localStorage = {
    getItem: (k) => (k === 'diary_v1' ? rawValue : null),
    setItem: () => {},
  };
  try {
    const renderer = createDiaryRenderer();
    const cardEl = { innerHTML: '' };
    globalThis.document = { getElementById: (id) => (id === 'notes-card' ? cardEl : null) };
    renderer.render();
    return cardEl.innerHTML;
  } finally {
    globalThis.localStorage = originalLocalStorage;
    globalThis.document = originalDocument;
  }
}

test('diary_v1 ausente carrega vazio sem lançar', () => {
  const html = _withFakeDiaryStorage(null);
  assert.ok(html.includes('Nenhuma anotação ainda.'));
  assert.ok(html.includes('0 notas'));
});

test('diary_v1 com JSON inválido carrega vazio sem lançar (comportamento pré-existente, preservado)', () => {
  const html = _withFakeDiaryStorage('not even json{{{');
  assert.ok(html.includes('Nenhuma anotação ainda.'));
});

test('diary_v1 = array só com elementos null carrega vazio sem lançar', () => {
  const html = _withFakeDiaryStorage('[null]');
  assert.ok(html.includes('Nenhuma anotação ainda.'));
});

test('diary_v1 = array com strings e números soltos carrega vazio sem lançar', () => {
  const html = _withFakeDiaryStorage('["oops", 42, true]');
  assert.ok(html.includes('Nenhuma anotação ainda.'));
});

test('diary_v1 = string na raiz (não-array) carrega vazio sem lançar', () => {
  const html = _withFakeDiaryStorage('"não é um array"');
  assert.ok(html.includes('Nenhuma anotação ainda.'));
});

test('diary_v1 = número na raiz (não-array) carrega vazio sem lançar', () => {
  const html = _withFakeDiaryStorage('42');
  assert.ok(html.includes('Nenhuma anotação ainda.'));
});

test('diary_v1 = objeto na raiz (não-array) carrega vazio sem lançar', () => {
  const html = _withFakeDiaryStorage('{"text":"não deveria contar como lista"}');
  assert.ok(html.includes('Nenhuma anotação ainda.'));
});

test('diary_v1 = elementos válidos misturados com null/string/número preserva só os válidos', () => {
  const raw = JSON.stringify([
    { id: 'a', text: 'nota válida 1', createdAt: '2024-01-01T10:00:00.000Z' },
    null,
    'lixo',
    7,
    { id: 'b', text: 'nota válida 2', createdAt: '2024-02-02T10:00:00.000Z' },
  ]);
  const html = _withFakeDiaryStorage(raw);
  assert.ok(html.includes('2 notas'));
  assert.ok(html.includes('nota válida 1'));
  assert.ok(html.includes('nota válida 2'));
  assert.ok(!html.includes('Nenhuma anotação'));
});

test('diary_v1 = objeto sem campo text é descartado, não vira nota vazia', () => {
  const raw = JSON.stringify([{ id: 'x' }, { id: 'y', text: '   ' }]);
  const html = _withFakeDiaryStorage(raw);
  assert.ok(html.includes('Nenhuma anotação ainda.'));
});

test('diary_v1 = entrada com createdAt inválido é preservada com data de hoje, sem gerar "NaN"', () => {
  const raw = JSON.stringify([{ id: 'c', text: 'nota com data ruim', createdAt: 'não é uma data' }]);
  const html = _withFakeDiaryStorage(raw);
  assert.ok(html.includes('1 nota'));
  assert.ok(html.includes('nota com data ruim'));
  assert.ok(!html.includes('NaN'));
});

// ── calendarRepository — regressão a dado corrompido em calendar_v1 (ALT-01) ─
console.log('\n[calendarRepository — resiliência a dado corrompido em calendar_v1]');

function _withFakeCalendarStorage(rawValue, fn) {
  const originalLocalStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (k === 'calendar_v1' ? rawValue : null),
    setItem: () => {},
  };
  try {
    return fn(createCalendarRepository());
  } finally {
    globalThis.localStorage = originalLocalStorage;
  }
}

test('calendar_v1 ausente carrega array vazio', () => {
  _withFakeCalendarStorage(null, (repo) => assert.deepEqual(repo.load(), []));
});

test('calendar_v1 com JSON inválido carrega vazio sem lançar (comportamento pré-existente, preservado)', () => {
  _withFakeCalendarStorage('not even json{{{', (repo) => assert.deepEqual(repo.load(), []));
});

test('calendar_v1 = string na raiz (não-array) carrega vazio sem lançar', () => {
  _withFakeCalendarStorage('"não é um array"', (repo) => assert.deepEqual(repo.load(), []));
});

test('calendar_v1 = número na raiz (não-array) carrega vazio sem lançar', () => {
  _withFakeCalendarStorage('42', (repo) => assert.deepEqual(repo.load(), []));
});

test('calendar_v1 = objeto na raiz (não-array) carrega vazio sem lançar', () => {
  _withFakeCalendarStorage('{"events":[]}', (repo) => assert.deepEqual(repo.load(), []));
});

test('calendar_v1 com array de eventos válidos continua carregando normalmente', () => {
  const events = [{ id: 'e1', title: 'Prova', date: '2024-05-10', type: 'prova', time: null, createdAt: '2024-01-01T00:00:00.000Z' }];
  _withFakeCalendarStorage(JSON.stringify(events), (repo) => assert.deepEqual(repo.load(), events));
});

// ── calendarViewController — regressão a dado corrompido (ALT-01) ───────────
console.log('\n[calendarViewController — resiliência a dado corrompido vindo do repositório]');

function _fakeCalRepo(rawEvents) {
  return { load: () => rawEvents, save: () => {} };
}

/** Stub mínimo de document — só os elementos que render()/selectDay() tocam. */
function _withFakeCalendarDOM(fn) {
  const gridEl  = { innerHTML: '' };
  const panelEl = { innerHTML: '' };
  const originalDocument = globalThis.document;
  globalThis.document = {
    getElementById: (id) => {
      if (id === 'calv-grid-wrap') return gridEl;
      if (id === 'calv-panel')     return panelEl;
      return null;
    },
  };
  try {
    return fn({ gridEl, panelEl });
  } finally {
    globalThis.document = originalDocument;
  }
}

test('array com null/string/número misturado a um evento válido: renderiza sem lançar e preserva o evento válido', () => {
  const raw = [
    { id: 'e1', title: 'Prova de Cálculo', date: '2024-05-10', type: 'prova', time: null, createdAt: '2024-01-01T00:00:00.000Z' },
    null,
    'lixo',
    42,
  ];
  _withFakeCalendarDOM(({ panelEl }) => {
    const ctrl = createCalendarViewController({ repository: _fakeCalRepo(raw), habitSources: () => [], daySummaryFn: () => '' });
    ctrl.selectDay('2024-05-10');
    assert.ok(panelEl.innerHTML.includes('Prova de Cálculo'));
  });
});

test('array só com elementos corrompidos (null/string/número): render() não lança, grade do mês aparece vazia de eventos', () => {
  _withFakeCalendarDOM(({ gridEl, panelEl }) => {
    const ctrl = createCalendarViewController({ repository: _fakeCalRepo([null, 'lixo', 7]), habitSources: () => [], daySummaryFn: () => '' });
    ctrl.render();
    assert.ok(gridEl.innerHTML.length > 0);
    ctrl.selectDay('2024-05-10');
    assert.ok(panelEl.innerHTML.includes('Nenhum evento neste dia.'));
  });
});

test('calendar_v1 com raiz não-array (objeto) propagado pelo repositório: controller não lança', () => {
  _withFakeCalendarDOM(({ gridEl }) => {
    const ctrl = createCalendarViewController({ repository: _fakeCalRepo({ oops: true }), habitSources: () => [], daySummaryFn: () => '' });
    ctrl.render();
    assert.ok(gridEl.innerHTML.length > 0);
  });
});

// ── calendarViewController — validação do formulário de evento (ALT-05) ─────
console.log('\n[calendarViewController — validação do formulário de evento]');

// Como um repositório real: load() devolve o que foi gravado (o controller
// relê o repositório antes de cada desenho e de cada alteração — Etapa 2a).
function _fakeCalRepoWithSave() {
  const state = { saved: null };
  return { repo: { load: () => state.saved ?? [], save: (events) => { state.saved = events; } }, state };
}

test('saveForm recusa título vazio com reason "no_title", sem persistir', () => {
  _withFakeCalendarDOM(() => {
    const { repo, state } = _fakeCalRepoWithSave();
    const ctrl = createCalendarViewController({ repository: repo, habitSources: () => [], daySummaryFn: () => '' });
    ctrl.selectDay('2024-05-10');
    const result = ctrl.saveForm('   ', 'prova', null);
    assert.deepEqual(result, { success: false, reason: 'no_title' });
    assert.equal(state.saved, null);
  });
});

test('saveForm recusa quando nenhum dia foi selecionado, reason "no_date", sem persistir', () => {
  _withFakeCalendarDOM(() => {
    const { repo, state } = _fakeCalRepoWithSave();
    const ctrl = createCalendarViewController({ repository: repo, habitSources: () => [], daySummaryFn: () => '' });
    // nenhum selectDay/openAdd chamado — _selectedDate continua null
    const result = ctrl.saveForm('Prova de Física', 'prova', null);
    assert.deepEqual(result, { success: false, reason: 'no_date' });
    assert.equal(state.saved, null);
  });
});

test('saveForm com título e dia válidos salva o evento normalmente (comportamento preservado)', () => {
  _withFakeCalendarDOM(({ panelEl }) => {
    const { repo, state } = _fakeCalRepoWithSave();
    const ctrl = createCalendarViewController({ repository: repo, habitSources: () => [], daySummaryFn: () => '' });
    ctrl.selectDay('2024-05-10');
    ctrl.openAdd();
    const result = ctrl.saveForm('Prova de Física', 'prova', null);
    assert.deepEqual(result, { success: true });
    assert.equal(state.saved.length, 1);
    assert.equal(state.saved[0].title, 'Prova de Física');
    ctrl.selectDay('2024-05-10');
    assert.ok(panelEl.innerHTML.includes('Prova de Física'));
  });
});

// ── Etapa 2a: o calendário nunca grava uma cópia antiga por cima ──────────────
console.log('\n[calendarViewController — gravações feitas por fora (Etapa 2a)]');

const _calEv = (id, title, date = '2024-05-10') => ({ id, title, date, type: 'prova', time: null, createdAt: '2024-01-01T00:00:00.000Z' });
function _calWithExternalWriter(initial) {
  const state = { saved: initial };
  const repo = { load: () => state.saved, save: (events) => { state.saved = JSON.parse(JSON.stringify(events)); } };
  return { repo, state, external: (fn) => { state.saved = fn(JSON.parse(JSON.stringify(state.saved))); } };
}

test('criar um evento depois de outro ser gravado por fora mantém os dois', () => {
  _withFakeCalendarDOM(() => {
    const { repo, state, external } = _calWithExternalWriter([_calEv('a', 'Antigo')]);
    const ctrl = createCalendarViewController({ repository: repo });
    ctrl.selectDay('2024-05-10');
    external(evs => [...evs, _calEv('b', 'De outro aparelho')]);
    ctrl.openAdd();
    ctrl.saveForm('Local', 'prova', null);
    assert.deepEqual(state.saved.map(e => e.title), ['Antigo', 'De outro aparelho', 'Local']);
  });
});

test('excluir um evento não desfaz a edição que outro fez por fora em outro evento', () => {
  _withFakeCalendarDOM(() => {
    const { repo, state, external } = _calWithExternalWriter([_calEv('a', 'A'), _calEv('b', 'B')]);
    const ctrl = createCalendarViewController({ repository: repo });
    ctrl.selectDay('2024-05-10');
    external(evs => evs.map(e => (e.id === 'b' ? { ...e, title: 'B editado fora' } : e)));
    ctrl.deleteEvent('a');
    assert.deepEqual(state.saved.map(e => [e.id, e.title]), [['b', 'B editado fora']]);
  });
});

test('salvar a edição de um evento excluído por fora: não ressuscita o id e o texto vira evento novo', () => {
  _withFakeCalendarDOM(() => {
    const { repo, state, external } = _calWithExternalWriter([_calEv('a', 'A'), _calEv('b', 'B')]);
    const ctrl = createCalendarViewController({ repository: repo });
    ctrl.selectDay('2024-05-10');
    ctrl.openEdit('a');
    external(evs => evs.filter(e => e.id !== 'a'));
    ctrl.saveForm('A editado', 'meta', '10:00');
    assert.ok(!state.saved.some(e => e.id === 'a'), 'o id excluído voltou');
    assert.deepEqual(state.saved.map(e => e.title), ['B', 'A editado']);
    assert.equal(state.saved[1].type, 'meta');
  });
});

test('o painel mostra um evento gravado por fora ao redesenhar', () => {
  _withFakeCalendarDOM(({ panelEl }) => {
    const { repo, external } = _calWithExternalWriter([]);
    const ctrl = createCalendarViewController({ repository: repo });
    ctrl.selectDay('2024-05-10');
    external(() => [_calEv('x', 'Chegou de fora')]);
    ctrl.selectDay('2024-05-10');
    assert.ok(panelEl.innerHTML.includes('Chegou de fora'));
  });
});

test('evento antigo sem id: o id gerado é o mesmo em toda releitura e excluir funciona', () => {
  _withFakeCalendarDOM(({ panelEl }) => {
    const legacy = { title: 'Sem id', date: '2024-05-10', type: 'prova' };
    const { repo, state } = _calWithExternalWriter([legacy, 'lixo', _calEv('b', 'B')]);
    const ctrl = createCalendarViewController({ repository: repo });
    ctrl.selectDay('2024-05-10');
    const id = panelEl.innerHTML.match(/calVDelete\('([^']+)'\)/)[1];
    ctrl.selectDay('2024-05-10');
    assert.equal(panelEl.innerHTML.match(/calVDelete\('([^']+)'\)/)[1], id, 'o id mudou entre releituras');
    ctrl.deleteEvent(id);
    assert.ok(!state.saved.some(e => e.title === 'Sem id'), 'o evento sem id não foi excluído');
    assert.ok(state.saved.some(e => e.id === 'b'));
  });
});

// ── legacyIdFor: id estável para registro antigo sem id (manutenção da 2a) ───
console.log('\n[legacyIdFor — id pelo conteúdo, não pela posição]');

const _ids = (list) => { const seen = new Map(); return list.map(r => legacyIdFor(r, seen)); };
const _A = { text: 'A', createdAt: '2026-11-01T12:00:00.000Z' };
const _B = { text: 'B', createdAt: '2026-11-02T12:00:00.000Z' };

test('o mesmo registro tem o mesmo id em toda leitura (e em qualquer aba/aparelho: é só o conteúdo)', () => {
  assert.equal(_ids([_A])[0], _ids([_A])[0]);
  assert.equal(_ids([_A])[0], _ids([JSON.parse(JSON.stringify(_A))])[0], 'cópia desserializada');
  assert.match(_ids([_A])[0], /^sem-id-[0-9a-z]+$/);
});

test('inserir, remover ou reordenar outros registros não muda o id', () => {
  const [a, b] = _ids([_A, _B]);
  const X = { id: 'x', text: 'com id' };
  assert.deepEqual(_ids([X, _A, _B]).slice(1), [a, b], 'inserção antes');
  assert.deepEqual(_ids([_B]), [b], 'remoção antes');
  assert.deepEqual(_ids([_B, _A]), [b, a], 'ordem invertida');
});

test('conteúdos diferentes têm ids diferentes, inclusive quando só a data muda', () => {
  const ids = _ids([_A, _B, { ..._A, createdAt: '2026-11-01T12:00:00.001Z' }, { text: 'A' }]);
  assert.equal(new Set(ids).size, 4);
});

test('registros idênticos recebem sufixo pela ordem e os ids não se repetem', () => {
  assert.deepEqual(_ids([_A, _B, _A, _A]).map(id => id.replace(/^sem-id-[0-9a-z]+/, 'H')), ['H', 'H', 'H-1', 'H-2']);
  const ids = _ids([_A, _A, _A]);
  assert.equal(new Set(ids).size, 3);
});

test('colisão de hash: conteúdos diferentes com o mesmo hash continuam com ids distintos', () => {
  const seen = new Map();
  const constant = () => 12345;
  const ids = [_A, _B, 'lixo'].map(r => legacyIdFor(r, seen, constant));
  assert.deepEqual(ids, ['sem-id-9ix', 'sem-id-9ix-1', 'sem-id-9ix-2']);
  assert.equal(new Set(ids).size, 3);
});

test('nenhuma colisão real em 100.000 registros diferentes', () => {
  const seen = new Map();
  const all = new Set();
  for (let i = 0; i < 100000; i++) all.add(legacyIdFor({ text: `nota ${i}`, createdAt: '2026-11-01T12:00:00.000Z' }, seen));
  assert.equal(all.size, 100000);
  assert.ok([...all].every(id => !id.includes('-', 'sem-id-'.length)), 'algum id precisou de sufixo (colisão)');
});

test('valores que não são objeto têm id estável e distinto por tipo e valor', () => {
  const ids = _ids(['lixo', 42, '42', true, [], [1]]);
  assert.equal(new Set(ids).size, 6);
  assert.deepEqual(_ids(['lixo', 42, '42', true, [], [1]]), ids);
  assert.doesNotThrow(() => legacyIdFor(undefined, new Map()));
});

test('Calendário: dois eventos sem id, inserção externa antes; editar o 2º atualiza o 2º e não toca no 1º', () => {
  _withFakeCalendarDOM(({ panelEl }) => {
    const A = { title: 'A sem id', date: '2024-05-10', type: 'prova' };
    const B = { title: 'B sem id', date: '2024-05-10', type: 'prova', createdAt: '2024-01-02T00:00:00.000Z' };
    const { repo, state, external } = _calWithExternalWriter([A, B]);
    const ctrl = createCalendarViewController({ repository: repo });
    ctrl.selectDay('2024-05-10');
    const bId = [...panelEl.innerHTML.matchAll(/calVOpenEdit\('([^']+)'\)/g)].map(m => m[1])[1];
    ctrl.openEdit(bId);
    external(evs => [_calEv('n', 'novo de fora'), ...evs]);
    ctrl.saveForm('B editado', 'prova', null);
    assert.deepEqual(state.saved.map(e => e.title), ['novo de fora', 'A sem id', 'B editado']);
  });
});

test('Calendário: registro sem id alterado por fora durante a edição — a alteração de fora fica e a local vira evento novo', () => {
  _withFakeCalendarDOM(({ panelEl }) => {
    const A = { title: 'A sem id', date: '2024-05-10', type: 'prova' };
    const { repo, state, external } = _calWithExternalWriter([A]);
    const ctrl = createCalendarViewController({ repository: repo });
    ctrl.selectDay('2024-05-10');
    ctrl.openEdit(panelEl.innerHTML.match(/calVOpenEdit\('([^']+)'\)/)?.[1] ?? '');
    external(evs => evs.map(e => ({ ...e, title: 'A alterado fora' })));
    ctrl.saveForm('A editado aqui', 'prova', null);
    assert.deepEqual(state.saved.map(e => e.title), ['A alterado fora', 'A editado aqui']);
  });
});

// ── AUD-01: datas locais + reparo conservador de datas UTC antigas ──────────
console.log('\n[AUD-01 fmtD local / repairUtcShiftedHabitDates]');

test('fmtD usa a data local nas duas pontas do dia (00:30 e 23:30)', () => {
  assert.equal(fmtD(new Date(2026, 9, 24, 0, 30)), '2026-10-24');
  assert.equal(fmtD(new Date(2026, 9, 24, 23, 30)), '2026-10-24');
});

test('fmtD não muda de dia na virada do ano nem em 31/12 à noite', () => {
  assert.equal(fmtD(new Date(2026, 11, 31, 23, 59)), '2026-12-31');
  assert.equal(fmtD(new Date(2027, 0, 1, 0, 1)), '2027-01-01');
});

{
  const { repairUtcShiftedHabitDates } =
    await import('../domain/services/habitDateRepair.js').catch(() => ({}));
  const repair = (...a) => {
    if (!repairUtcShiftedHabitDates) throw new Error('repairUtcShiftedHabitDates não existe');
    return repairUtcShiftedHabitDates(...a);
  };
  // Conversões injetadas: simula um aparelho em UTC−3 sem depender do fuso da máquina.
  const SP = {
    localDateOf: iso => new Date(Date.parse(iso) - 3 * 3_600_000).toISOString().slice(0, 10),
    utcDateOf:   iso => new Date(Date.parse(iso)).toISOString().slice(0, 10),
  };
  const WATER = HABIT_CONFIGS.water;
  const TODAY = '2026-10-24';
  // Estado gravado pelo código antigo às 22:30 de 24/10 em São Paulo (01:30Z de 25/10).
  const shifted = () => ({
    logs: [
      { id: 'a', date: '2026-10-24', amount: 1000, createdAt: '2026-10-24T15:00:00.000Z' },
      { id: 'b', date: '2026-10-25', amount: 1000, createdAt: '2026-10-25T01:30:00.000Z' },
    ],
    streak: 3, bestStreak: 5,
    lastCompletedDate: '2026-10-25', claimedDate: '2026-10-25',
    completedDates: ['2026-10-23', '2026-10-25'],
    progressCheckpointDate: '2026-10-25', progressCheckpoint: 4,
  });

  test('reparo: log noturno com createdAt confiável volta para a data local', () => {
    const { data, changed } = repair(shifted(), TODAY, SP, WATER);
    assert.equal(changed, true);
    assert.deepEqual(data.logs.map(l => l.date), ['2026-10-24', '2026-10-24']);
  });

  test('reparo: claimedDate/lastCompletedDate/completedDates seguem a evidência dos logs', () => {
    const { data } = repair(shifted(), TODAY, SP, WATER);
    assert.equal(data.claimedDate, TODAY);
    assert.equal(data.lastCompletedDate, TODAY);
    assert.deepEqual(data.completedDates, ['2026-10-23', TODAY]);
    assert.equal(data.streak, 3);
    assert.equal(data.bestStreak, 5);
  });

  test('reparo: checkpoint cobre todo o total do dia local (não repaga XP de progresso)', () => {
    const { data } = repair(shifted(), TODAY, SP, WATER);
    assert.equal(data.progressCheckpointDate, TODAY);
    // 2000 ml / 250 = 8 pacotes, teto diário 40/5 = 8
    assert.equal(data.progressCheckpoint, 8);
  });

  test('reparo: completedDates sem duplicata quando o dia local já constava', () => {
    const s = shifted();
    s.completedDates = ['2026-10-24', '2026-10-25'];
    const { data } = repair(s, TODAY, SP, WATER);
    assert.deepEqual(data.completedDates, [TODAY]);
  });

  test('reparo é idempotente', () => {
    const once  = repair(shifted(), TODAY, SP, WATER).data;
    const twice = repair(once, TODAY, SP, WATER);
    assert.equal(twice.changed, false);
    assert.deepEqual(twice.data, once);
  });

  test('reparo preserva log futuro sem createdAt, com createdAt inválido ou sem prova de UTC', () => {
    const s = {
      logs: [
        { id: 'x', date: '2026-10-26', amount: 1 },
        { id: 'y', date: '2026-10-26', amount: 1, createdAt: 'ontem à noite' },
        { id: 'z', date: '2026-10-26', amount: 1, createdAt: '2026-10-24T12:00:00.000Z' },
        { id: 'w', date: '2026-10-26', amount: 1, createdAt: '2026-10-26T15:00:00.000Z' },
      ],
      claimedDate: '2026-10-26', lastCompletedDate: '2026-10-26', completedDates: ['2026-10-26'],
      progressCheckpointDate: '2026-10-26', progressCheckpoint: 1, streak: 1, bestStreak: 1,
    };
    const { data, changed } = repair(s, TODAY, SP, WATER);
    assert.equal(changed, false);
    assert.deepEqual(data, s);
  });

  test('reparo não mexe no dia futuro quando só parte dos logs daquele dia tem evidência', () => {
    const s = shifted();
    s.logs.push({ id: 'c', date: '2026-10-25', amount: 250 });
    const { data, changed } = repair(s, TODAY, SP, WATER);
    assert.equal(changed, false);
    assert.deepEqual(data, s);
  });

  test('reparo trata cada dia futuro separadamente', () => {
    const s = shifted();
    s.logs.push({ id: 'c', date: '2026-10-26', amount: 250 });
    const { data } = repair(s, TODAY, SP, WATER);
    assert.equal(data.logs.find(l => l.id === 'b').date, TODAY);
    assert.equal(data.logs.find(l => l.id === 'c').date, '2026-10-26');
    assert.equal(data.claimedDate, TODAY);
  });

  test('reparo nunca mexe em datas passadas (sem conversão em massa)', () => {
    const s = {
      logs: [{ id: 'p', date: '2026-10-20', amount: 500, createdAt: '2026-10-20T01:30:00.000Z' }],
      completedDates: ['2026-10-20'], claimedDate: '2026-10-20', lastCompletedDate: '2026-10-20',
      progressCheckpointDate: '2026-10-20', progressCheckpoint: 2, streak: 0, bestStreak: 1,
    };
    const { data, changed } = repair(s, TODAY, SP, WATER);
    assert.equal(changed, false);
    assert.deepEqual(data, s);
  });

  test('reparo não move para uma data local que também seria futura', () => {
    // UTC−3, mas "hoje" no aparelho ainda é 23/10: a data local (24/10) também é futura.
    const { changed } = repair(shifted(), '2026-10-23', SP, WATER);
    assert.equal(changed, false);
  });

  test('reparo tolera dados vazios/corrompidos', () => {
    assert.equal(repair({ logs: [], completedDates: [] }, TODAY, SP, WATER).changed, false);
    assert.equal(repair({ logs: [null, { date: 5 }], completedDates: [] }, TODAY, SP, WATER).changed, false);
  });
}

// ── AUD-06: falhas de gravação explícitas e integridade do XP ───────────────
console.log('\n[AUD-06 falhas de gravação / integridade do XP]');
{
  const driven = await import('../adapters/driven/index.js');
  const { makePlayerUseCases } = await import('../application/useCases/playerUseCases.js');
  const clone = o => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
  const totalXp = p => p.level * (p.level - 1) / 2 * 100 + p.xp;

  // localStorage falso: setItem lança para as chaves em `failing`.
  function withFakeStorage(failing, fn) {
    const original = globalThis.localStorage;
    const store = {};
    globalThis.localStorage = {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { if (failing.has(k)) throw new Error('QuotaExceededError'); store[k] = String(v); },
    };
    try { return fn(store); } finally { globalThis.localStorage = original; }
  }

  const REPOS = [
    ['sched_v2',                 o => driven.createLocalStorageRepository(o),        { player: { level: 1, xp: 0 } }],
    ['habit_water_v1',           o => driven.createHabitRepository('habit_water_v1', o), { logs: [] }],
    ['biblioteca_v1',            o => driven.createBookRepository(o),                { books: [] }],
    ['biblioteca_resenhas_v1',   o => driven.createReviewRepository(o),              { reviews: [] }],
    ['musculacao_exercicios_v1', o => driven.createExerciseRepository(o),            { custom: [] }],
    ['musculacao_fichas_v1',     o => driven.createWorkoutPlanRepository(o),         { plans: [] }],
    ['musculacao_sessoes_v1',    o => driven.createWorkoutSessionRepository(o),      { sessions: [] }],
    ['calendar_v1',              o => driven.createCalendarRepository(o),            []],
    ['cardio_v1',                o => driven.createCardioRepository(o),              { version: 1, activities: [] }],
  ];

  for (const [key, make, sample] of REPOS) {
    test(`repositório ${key}: falha de gravação devolve false e avisa onSaveError uma vez`, () => {
      const calls = [];
      withFakeStorage(new Set([key]), (store) => {
        const repo = make({ onSaveError: k => calls.push(k) });
        assert.equal(repo.save(sample), false);
        assert.equal(store[key], undefined);
      });
      assert.deepEqual(calls, [key]);
    });

    test(`repositório ${key}: gravação normal devolve true, grava e não avisa`, () => {
      const calls = [];
      withFakeStorage(new Set(), (store) => {
        const repo = make({ onSaveError: k => calls.push(k) });
        assert.equal(repo.save(sample), true);
        assert.deepEqual(JSON.parse(store[key]), sample);
      });
      assert.deepEqual(calls, []);
    });
  }

  // ── Repositórios falsos para os casos de uso ──────────────────────────────
  /** Repositório de chave única; `failOn` = números das chamadas a save() que falham (1, 2, ...). */
  function fakeRepo(initial = null, failOn = []) {
    const r = { data: clone(initial), calls: 0, failOn: new Set(failOn), failAll: false };
    r.load = () => clone(r.data);
    r.save = (d) => { r.calls++; if (r.failAll || r.failOn.has(r.calls)) return false; r.data = clone(d); return true; };
    return r;
  }
  function playerCtx({ failAll = false } = {}) {
    let state = { player: { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true } };
    const sched = fakeRepo(state);
    sched.failAll = failAll;
    const notes = [];
    const notifier = { notify: (m, t) => notes.push({ m, t }) };
    const playerUC = makePlayerUseCases({ getState: () => state, setState: n => { state = n; }, repository: sched, notifier });
    return { playerUC, sched, notes, notifier, xp: () => totalXp(state.player), state: () => state };
  }
  const WATER = HABIT_CONFIGS.water;
  const habitWith = (habitRepo, p) => makeHabitUseCases({ repository: habitRepo, config: WATER, playerUC: p.playerUC, notifier: p.notifier });

  // ── playerUC ───────────────────────────────────────────────────────────────
  test('addXp: falha ao gravar não muda o XP em memória nem anuncia level up', () => {
    const p = playerCtx({ failAll: true });
    const r = p.playerUC.addXp(250);
    assert.equal(r.saved, false);
    assert.equal(r.gained, 0);
    assert.equal(p.xp(), 0);
    assert.equal(p.notes.filter(n => /Level Up/.test(n.m)).length, 0);
  });

  test('addXp: gravação normal continua concedendo XP e level up', () => {
    const p = playerCtx();
    const r = p.playerUC.addXp(150);
    assert.equal(r.saved, true);
    assert.equal(r.didLevelUp, true);
    assert.equal(p.xp(), 150);
  });

  test('setName/setClass: falha ao gravar não muda o estado e devolve false', () => {
    const p = playerCtx({ failAll: true });
    assert.equal(p.playerUC.setName('Beatriz'), false);
    assert.equal(p.playerUC.setClass('guerreiro'), false);
    assert.equal(p.state().player.name, 'Ana');
    assert.equal(p.state().player.playerClass, 'mago');
  });

  test('setName/setClass: gravação normal devolve true e muda o estado', () => {
    const p = playerCtx();
    assert.equal(p.playerUC.setName('Beatriz'), true);
    assert.equal(p.playerUC.setClass('guerreiro'), true);
    assert.equal(p.sched.data.player.name, 'Beatriz');
  });

  test('setClass: recusa nomes herdados do Object e valores que não são classe, sem gravar nada', () => {
    const p = playerCtx();
    const before = clone(p.sched.data);
    const bad = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', 'isPrototypeOf',
      '', 'Mago', 'ladino', undefined, null, 1, true, {}, ['mago']];
    for (const v of bad) assert.equal(p.playerUC.setClass(v), false, String(v));
    assert.equal(p.sched.calls, 0, 'nenhuma tentativa de gravar');
    assert.deepEqual(p.sched.data, before, 'gravado intacto');
    assert.deepEqual(p.state().player, before.player, 'nada aplicado em memória');
  });

  test('setClass: as três classes continuam aceitas; só classe e hasChosenClass mudam', () => {
    for (const cls of ['guerreiro', 'mago', 'arqueiro']) {
      const p = playerCtx();
      const before = clone(p.sched.data.player);
      assert.equal(p.playerUC.setClass(cls), true, cls);
      assert.equal(p.sched.calls, 1, `${cls}: uma gravação`);
      assert.deepEqual(p.sched.data.player, { ...before, playerClass: cls, hasChosenClass: true }, cls);
      assert.deepEqual(p.state().player, p.sched.data.player, `${cls}: memória igual ao gravado`);
    }
  });

  // ── Hábitos: adicionar quantidade ──────────────────────────────────────────
  test('addAmount: falha ao gravar o hábito não concede XP nem anuncia "+XP"', () => {
    const p = playerCtx();
    const repo = fakeRepo(null); repo.failAll = true;
    const uc = habitWith(repo, p);
    for (let i = 0; i < 4; i++) {
      const r = uc.addAmount(250);
      assert.equal(r.saved, false);
      assert.equal(r.xpGranted, 0);
    }
    assert.equal(p.xp(), 0, 'XP repetível sem lançamento gravado');
    assert.equal(p.notes.filter(n => /\+\d+ XP/.test(n.m)).length, 0);
  });

  test('addAmount: falha ao gravar o XP desfaz o lançamento (compensação)', () => {
    const p = playerCtx({ failAll: true });
    const repo = fakeRepo({ logs: [] });
    const uc = habitWith(repo, p);
    const r = uc.addAmount(250);
    assert.equal(r.saved, false);
    assert.equal(p.xp(), 0);
    assert.deepEqual(repo.data.logs, [], 'lançamento desfeito');
    assert.equal(repo.data.progressCheckpoint ?? 0, 0);
    assert.equal(p.notes.at(-1).t, 'err');
  });

  test('addAmount: se a compensação também falha, avisa a inconsistência e não anuncia sucesso', () => {
    const p = playerCtx({ failAll: true });
    const repo = fakeRepo({ logs: [] }, [2]);       // 1ª gravação ok, 2ª (compensação) falha
    const uc = habitWith(repo, p);
    const r = uc.addAmount(250);
    assert.equal(r.saved, false);
    assert.equal(r.inconsistent, true);
    assert.equal(p.xp(), 0);
    assert.equal(p.notes.at(-1).t, 'err');
    assert.match(p.notes.at(-1).m, /inconsist/i);
    assert.equal(p.notes.filter(n => /\+\d+ XP/.test(n.m)).length, 0);
  });

  test('addAmount: gravação normal mantém lançamento e XP de progresso', () => {
    const p = playerCtx();
    const repo = fakeRepo(null);
    const r = habitWith(repo, p).addAmount(500);
    assert.equal(r.saved, true);
    assert.equal(r.xpGranted, 10);
    assert.equal(p.xp(), 10);
    assert.equal(repo.data.logs.length, 1);
  });

  // ── Hábitos: resgate ───────────────────────────────────────────────────────
  const metGoal = () => {
    const p = playerCtx();
    const repo = fakeRepo(null);
    habitWith(repo, p).addAmount(2000);
    return { repo, before: p.xp() };
  };

  test('claimReward: falha ao gravar o hábito não concede XP', () => {
    const { repo, before } = metGoal();
    const p = playerCtx();
    repo.failAll = true;
    const r = habitWith(repo, p).claimReward();
    assert.equal(r.success, false);
    assert.equal(r.saved, false);
    assert.equal(p.xp(), 0);
    assert.ok(before > 0);
  });

  test('claimReward: falha ao gravar o XP desfaz o resgate e permite resgatar depois', () => {
    const { repo } = metGoal();
    const p = playerCtx({ failAll: true });
    const uc = habitWith(repo, p);
    const r = uc.claimReward();
    assert.equal(r.success, false);
    assert.equal(r.saved, false);
    assert.equal(repo.data.claimedDate, null, 'resgate desfeito');
    assert.equal(repo.data.streak ?? 0, 0);
    assert.equal(p.xp(), 0);
    assert.equal(p.notes.filter(n => /Missão concluída/.test(n.m)).length, 0);
    p.sched.failAll = false;                         // armazenamento volta
    const again = uc.claimReward();
    assert.equal(again.success, true);
    assert.equal(p.xp(), WATER.xpBase);
  });

  test('claimReward: se a compensação também falha, avisa a inconsistência', () => {
    const { repo } = metGoal();
    const p = playerCtx({ failAll: true });
    repo.calls = 0; repo.failOn = new Set([2]);       // resgate grava, compensação falha
    const r = habitWith(repo, p).claimReward();
    assert.equal(r.success, false);
    assert.equal(r.inconsistent, true);
    assert.match(p.notes.at(-1).m, /inconsist/i);
    assert.equal(p.notes.filter(n => /Missão concluída/.test(n.m)).length, 0);
  });

  test('claimReward: gravação normal continua resgatando uma vez', () => {
    const { repo } = metGoal();
    const p = playerCtx();
    const uc = habitWith(repo, p);
    assert.equal(uc.claimReward().success, true);
    assert.equal(uc.claimReward().success, false);
    assert.equal(p.xp(), WATER.xpBase);
  });

  // ── Biblioteca: salvar livro e bônus de conclusão ──────────────────────────
  const bookWith = (repo, p) => makeBookUseCases({ repository: repo, playerUC: p.playerUC, notifier: p.notifier });

  test('addBook: falha ao gravar devolve null (sem livro "fantasma")', () => {
    const p = playerCtx();
    const repo = fakeRepo(null); repo.failAll = true;
    assert.equal(bookWith(repo, p).addBook({ title: 'Dom Casmurro', totalPages: 200 }), null);
  });

  test('addPages: falha ao gravar o livro não concede bônus', () => {
    const p = playerCtx();
    const repo = fakeRepo(null);
    const uc = bookWith(repo, p);
    const book = uc.addBook({ title: 'Curto', totalPages: 10 });
    repo.failAll = true;
    const r = uc.addPages(book.id, 10);
    assert.equal(r.saved, false);
    assert.equal(r.bonusAwarded, false);
    assert.equal(p.xp(), 0);
  });

  test('bônus de conclusão: falha ao gravar o XP desfaz a conclusão do livro (compensação)', () => {
    const p = playerCtx();
    const repo = fakeRepo(null);
    const uc = bookWith(repo, p);
    const book = uc.addBook({ title: 'Curto', totalPages: 10 });
    p.sched.failAll = true;
    const r = uc.setStatus(book.id, 'done');
    assert.equal(r.saved, false);
    assert.equal(r.bonusAwarded, false);
    const stored = repo.data.books[0];
    assert.equal(stored.status, 'reading');
    assert.equal(stored.xpBonusClaimed, false);
    assert.equal(p.notes.filter(n => /concluído! \+/.test(n.m)).length, 0);
    p.sched.failAll = false;
    assert.equal(uc.setStatus(book.id, 'done').bonusAwarded, true, 'bônus continua disponível');
    assert.equal(p.xp(), 100);
  });

  test('bônus de conclusão: se a compensação também falha, avisa a inconsistência', () => {
    const p = playerCtx();
    const repo = fakeRepo(null);
    const uc = bookWith(repo, p);
    const book = uc.addBook({ title: 'Curto', totalPages: 10 });
    p.sched.failAll = true;
    repo.calls = 0; repo.failOn = new Set([2]);
    const r = uc.addPages(book.id, 10);
    assert.equal(r.bonusAwarded, false);
    assert.equal(r.inconsistent, true);
    assert.match(p.notes.at(-1).m, /inconsist/i);
  });

  test('addPages: só livro em leitura recebe páginas (concluído, na fila e abandonado não mudam)', () => {
    for (const status of ['done', 'quero_ler', 'abandonado', 'reading']) {
      const p = playerCtx();
      const uc = bookWith(fakeRepo({ books: [{ id: 'b1', title: 'X', totalPages: 100, pagesRead: 10, status, xpBonusClaimed: true }] }), p);
      const r = uc.addPages('b1', 20);
      assert.equal(uc.getBooks()[0].pagesRead, status === 'reading' ? 30 : 10, status);
      assert.equal(r.saved, status === 'reading', status);
      assert.equal(uc.getBooks()[0].status, status);
    }
  });

  test('bônus de conclusão: gravação normal concede uma vez', () => {
    const p = playerCtx();
    const repo = fakeRepo(null);
    const uc = bookWith(repo, p);
    const book = uc.addBook({ title: 'Curto', totalPages: 10 });
    assert.equal(uc.addPages(book.id, 10).bonusAwarded, true);
    assert.equal(uc.setStatus(book.id, 'done').bonusAwarded, false);
    assert.equal(p.xp(), 100);
  });

  // ── Aviso central ──────────────────────────────────────────────────────────
  const alertMod = await import('../adapters/driven/storageFailureAlert.js').catch(() => ({}));
  const tick = () => new Promise(r => setTimeout(r, 0));
  async function testAsync(name, fn) {
    try { await fn(); console.log(`  ✓ ${name}`); passed++; }
    catch (err) { console.error(`  ✗ ${name}`); console.error(`    ${err.message}`); failed++; }
  }

  await testAsync('aviso central: várias falhas na mesma operação geram um único aviso', async () => {
    if (!alertMod.createStorageFailureAlert) throw new Error('createStorageFailureAlert não existe');
    const notes = [];
    const alert = alertMod.createStorageFailureAlert({ notify: (m, t) => notes.push({ m, t }) });
    alert.onSaveError('a'); alert.onSaveError('b'); alert.onSaveError('a');
    assert.equal(notes.length, 1);
    assert.equal(notes[0].t, 'err');
    await tick();
    alert.onSaveError('a');                          // operação seguinte avisa de novo
    assert.equal(notes.length, 2);
  });
}

// ── AUD-05: controle de aba (Web Locks + cerca síncrona de dono) ────────────
console.log('\n[AUD-05 controle de aba]');
{
  const { createTabOwnership } = await import('../adapters/driven/tabOwnership.js').catch(() => ({}));
  async function testAsync(name, fn) {
    try { await fn(); console.log(`  ✓ ${name}`); passed++; }
    catch (err) { console.error(`  ✗ ${name}`); console.error(`    ${err.message}`); failed++; }
  }
  const need = () => { if (!createTabOwnership) throw new Error('createTabOwnership não existe'); return createTabOwnership; };
  // localStorage falso compartilhado pelas "abas" do teste
  function fakeStorage() {
    const store = {};
    return { store, api: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } } };
  }
  // Web Locks falso: concede se livre; segura até o callback resolver.
  function fakeLocks() {
    let holder = null;
    return {
      request(name, opts, cb) {
        if (holder && !opts.steal) return Promise.reject(new DOMException('timeout', 'TimeoutError'));
        holder = {};
        return Promise.resolve(cb({ name }));
      },
    };
  }
  async function withStorage(fn) {
    const original = globalThis.localStorage;
    const fake = fakeStorage();
    globalThis.localStorage = fake.api;
    try { return await fn(fake.store); } finally { globalThis.localStorage = original; }
  }

  await testAsync('sem controle a aba não grava; com o controle grava e marca tf_owner', () => withStorage(async (store) => {
    const tab = need()({ locks: fakeLocks() });
    assert.equal(tab.canWrite(), false);
    assert.equal(await tab.acquire(), true);
    assert.equal(tab.canWrite(), true);
    assert.equal(store.tf_owner, tab.id);
  }));

  await testAsync('cerca síncrona: dono trocado no disco recusa a gravação mesmo antes do aviso de perda', () => withStorage(async (store) => {
    const tab = need()({ locks: fakeLocks() });
    await tab.acquire();
    store.tf_owner = 'outra-aba';                    // outra aba assumiu; nenhum evento chegou ainda
    assert.equal(tab.hasControl(), true, 'esta aba ainda "acha" que tem a trava');
    assert.equal(tab.canWrite(), false);
  }));

  await testAsync('trava ocupada: acquire devolve false e nada pode ser gravado', () => withStorage(async () => {
    const locks = fakeLocks();
    const a = need()({ locks });
    const b = need()({ locks });
    assert.equal(await a.acquire(), true);
    assert.equal(await b.acquire(), false);
    assert.equal(b.canWrite(), false);
  }));

  await testAsync('release (erro na inicialização) solta o controle', () => withStorage(async () => {
    const tab = need()({ locks: fakeLocks() });
    await tab.acquire();
    tab.release();
    assert.equal(tab.canWrite(), false);
  }));

  await testAsync('sem Web Locks: não se declara protegido; a aba mais nova vira a dona e a anterior para de gravar', () => withStorage(async () => {
    const a = need()({ locks: null });
    const b = need()({ locks: null });
    assert.equal(a.isProtected, false);
    await a.acquire();
    assert.equal(a.canWrite(), true);
    await b.acquire();
    assert.equal(b.canWrite(), true);
    assert.equal(a.canWrite(), false);
  }));

  test('repositório com portão fechado recusa sem gravar e sem o aviso de armazenamento cheio', () => {
    const calls = [];
    const original = globalThis.localStorage;
    const fake = fakeStorage();
    globalThis.localStorage = fake.api;
    try {
      const repo = createCalendarRepository({ onSaveError: k => calls.push(k), canWrite: () => false });
      assert.equal(repo.save([{ id: 1 }]), false);
      assert.equal(fake.store.calendar_v1, undefined);
    } finally { globalThis.localStorage = original; }
    assert.deepEqual(calls, []);
  });
}

// ── Etapa 2b: Academia creditada no dia da sessão (AUD-17) ───────────────────
{
  console.log('\n[Etapa 2b — sessionHabitDate / consecutiveRunEndingAt / claimForDate]');

  const _day = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return fmtD(d); };   // n dias atrás
  const TODAY = _day(0);
  const _academiaUC = (initial, { playerSaved = true, failSaves = 0 } = {}) => {
    let data = initial; let saves = 0; const xp = []; const toasts = [];
    const repository = { load: () => data, save: (d) => { saves++; if (saves <= failSaves) return false; data = d; return true; } };
    const playerUC = { addXp: (n) => { if (!playerSaved) return { saved: false }; xp.push(n); return { gained: n, saved: true }; } };
    const uc = makeHabitUseCases({ repository, config: HABIT_CONFIGS.academia, playerUC, notifier: { notify: (m, t) => toasts.push([m, t]) } });
    return { uc, xp, toasts, data: () => data };
  };
  const _done = (dates, streak) => ({
    logs: dates.map((d, i) => ({ id: `l${i}`, date: d, amount: 1, createdAt: `${d}T12:00:00.000Z`, sourceBookId: null })),
    streak, bestStreak: streak, lastCompletedDate: dates.at(-1) ?? null, claimedDate: dates.at(-1) ?? null,
    completedDates: dates, progressCheckpointDate: null, progressCheckpoint: 0,
  });

  test('sessionHabitDate: data válida no passado ou hoje é mantida', () => {
    assert.equal(sessionHabitDate('2026-11-15', '2026-11-16'), '2026-11-15');
    assert.equal(sessionHabitDate('2026-11-16', '2026-11-16'), '2026-11-16');
  });

  test('sessionHabitDate: ausente, inválida, impossível ou futura → hoje', () => {
    for (const bad of [undefined, null, '', 'xx', 20261115, '2026-11-5', '2026-02-31', '2026-13-01', '2026-11-17', '2027-01-01']) {
      assert.equal(sessionHabitDate(bad, '2026-11-16'), '2026-11-16', String(bad));
    }
  });

  test('consecutiveRunEndingAt: conta dias seguidos até a data, atravessando mês e horário de verão', () => {
    assert.equal(consecutiveRunEndingAt(['2026-11-13', '2026-11-14', '2026-11-15'], '2026-11-15'), 3);
    assert.equal(consecutiveRunEndingAt(['2026-11-13', '2026-11-15'], '2026-11-15'), 1);
    assert.equal(consecutiveRunEndingAt(['2026-11-14'], '2026-11-15'), 0);
    assert.equal(consecutiveRunEndingAt(['2026-10-31', '2026-11-01'], '2026-11-01'), 2);
    assert.equal(consecutiveRunEndingAt(['2026-02-28', '2026-03-01', '2026-03-02'], '2026-03-02'), 3);
  });

  test('claimForDate: recusa hoje e datas futuras (o caminho de hoje é claimReward)', () => {
    const { uc, xp } = _academiaUC(null);
    assert.deepEqual(uc.claimForDate(TODAY), { success: false });
    assert.deepEqual(uc.claimForDate(_day(-3)), { success: false });
    assert.deepEqual(xp, []);
  });

  test('claimForDate: dia passado é lançado e concluído no próprio dia; hoje e o checkpoint não mudam', () => {
    const { uc, xp, data } = _academiaUC(null);
    const r = uc.claimForDate(_day(1));
    assert.equal(r.success, true);
    assert.deepEqual(data().completedDates, [_day(1)]);
    assert.deepEqual(data().logs.map(l => [l.date, l.amount]), [[_day(1), 1]]);
    assert.equal(data().lastCompletedDate, _day(1));
    assert.equal(data().claimedDate, _day(1));
    assert.equal(data().progressCheckpointDate, null);
    assert.deepEqual(xp, [HABIT_CONFIGS.academia.xpBase]);
  });

  test('claimForDate: dia já concluído não lança, não paga e não muda nada', () => {
    const initial = _done([_day(2)], 1);
    const { uc, xp, data } = _academiaUC(initial);
    assert.deepEqual(uc.claimForDate(_day(2)), { success: false });
    assert.equal(data(), initial);
    assert.deepEqual(xp, []);
  });

  test('claimForDate: fechar um buraco junta a ofensiva (3, 2 e 1 dias atrás → 3)', () => {
    const { uc, data } = _academiaUC(_done([_day(3), _day(1)], 1));
    uc.claimForDate(_day(2));
    assert.deepEqual(data().completedDates, [_day(3), _day(2), _day(1)]);
    assert.equal(data().streak, 3);
    assert.equal(data().bestStreak, 3);
    assert.equal(data().lastCompletedDate, _day(1));
  });

  test('claimForDate: dia antigo que não encosta na sequência atual não mexe na ofensiva', () => {
    const { uc, data } = _academiaUC({ ..._done([_day(2), _day(1)], 2), bestStreak: 7 });
    uc.claimForDate(_day(9));
    assert.equal(data().streak, 2);
    assert.equal(data().bestStreak, 7);
    assert.equal(data().lastCompletedDate, _day(1));
    assert.deepEqual(data().completedDates, [_day(9), _day(2), _day(1)], 'datas em ordem');
  });

  test('claimForDate: último dia concluído antes de ontem → ofensiva zerada, como checkStreakReset', () => {
    const { uc, data } = _academiaUC(_done([_day(6)], 1));
    uc.claimForDate(_day(5));
    assert.equal(data().streak, 0);
    assert.equal(data().bestStreak, 2, 'o recorde conta a sequência daquele dia');
  });

  test('claimForDate: hoje já resgatado continua resgatado (claimedDate não volta no tempo)', () => {
    const { uc, data } = _academiaUC(_done([_day(2), TODAY], 1));
    uc.claimForDate(_day(1));
    assert.equal(data().claimedDate, TODAY);
    assert.equal(data().lastCompletedDate, TODAY);
    assert.equal(data().streak, 3);
  });

  test('claimForDate: XP segue a ofensiva daquele dia (6 dias seguidos → bônus de 6)', () => {
    const days = [6, 5, 4, 3, 2].map(_day);
    const { uc, xp } = _academiaUC(_done(days, 0));
    uc.claimForDate(_day(1));
    const cfg = HABIT_CONFIGS.academia;
    assert.deepEqual(xp, [Math.min(cfg.xpBase + Math.floor(6 / 3) * cfg.xpStep, cfg.xpMax)]);
  });

  test('claimForDate: gravação recusada → nada concedido, saved:false', () => {
    const { uc, xp, data } = _academiaUC(null, { failSaves: 1 });
    assert.deepEqual(uc.claimForDate(_day(1)), { success: false, saved: false });
    assert.equal(data(), null);
    assert.deepEqual(xp, []);
  });

  test('claimForDate: XP recusado → o registro do dia é desfeito (compensação, AUD-06)', () => {
    const initial = _done([_day(3)], 0);
    const { uc, data, toasts } = _academiaUC(initial, { playerSaved: false });
    const r = uc.claimForDate(_day(1));
    assert.equal(r.success, false);
    assert.equal(r.saved, false);
    assert.equal(r.inconsistent, false);
    assert.deepEqual(data().completedDates, [_day(3)], 'dia desfeito');
    assert.equal(data().logs.length, 1, 'lançamento desfeito');
    assert.equal(toasts.at(-1)[1], 'err');
  });

  test('claimForDate: retentar depois de uma falha paga uma vez só', () => {
    const { uc, xp, data } = _academiaUC(null, { failSaves: 1 });
    uc.claimForDate(_day(1));
    uc.claimForDate(_day(1));
    uc.claimForDate(_day(1));
    assert.equal(xp.length, 1);
    assert.equal(data().logs.length, 1);
  });
}

// ── Etapa 4: UUID para registros novos; ids antigos intactos ─────────────────
{
  console.log('\n[Etapa 4 — newId() e ids nas entidades]');
  const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const LEGACY_IDS = ['57', '1', 'mh1a2b3', 'seed-supino-reto', 'sem-id-fnoh9xlq3o', 'sem-id-fnoh9xlq3o-1', 'livro-x'];
  const FACTORIES = [
    ['createBook', (f) => createBook(f)],
    ['createCalendarEvent', (f) => createCalendarEvent(f)],
    ['createExercise', (f) => createExercise(f)],
    ['createHabitLog', (f) => createHabitLog(f)],
    ['createReview', (f) => createReview(f)],
    ['createWorkoutPlan', (f) => createWorkoutPlan(f)],
    ['createWorkoutSession', (f) => createWorkoutSession(f)],
    ['normalizeSet', (f) => normalizeSet(f)],
  ];

  test('newId(): UUID v4 válido', () => {
    for (let i = 0; i < 50; i++) assert.match(newId(), UUID_V4);
  });

  test('newId(): 20.000 ids sem nenhuma repetição', () => {
    const s = new Set();
    for (let i = 0; i < 20000; i++) s.add(newId());
    assert.equal(s.size, 20000);
  });

  test('newId(): sem randomUUID (contexto não seguro) usa getRandomValues e continua UUID v4', () => {
    const orig = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    const real = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues: (b) => real.getRandomValues(b) } });
    try {
      const ids = Array.from({ length: 2000 }, newId);
      ids.forEach(id => assert.match(id, UUID_V4));
      assert.equal(new Set(ids).size, 2000);
    } finally { Object.defineProperty(globalThis, 'crypto', orig); }
  });

  test('newId(): sem Web Crypto nenhum ainda devolve um UUID v4 bem formado', () => {
    const orig = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined });
    try { assert.match(newId(), UUID_V4); } finally { Object.defineProperty(globalThis, 'crypto', orig); }
  });

  test('newId() nunca produz um formato de id antigo', () => {
    for (let i = 0; i < 1000; i++) {
      const id = newId();
      assert.ok(!/^\d+$/.test(id) && !id.startsWith('seed-') && !id.startsWith('sem-id-'), id);
    }
  });

  for (const [name, make] of FACTORIES) {
    test(`${name}: registro novo recebe UUID v4`, () => {
      assert.match(make({}).id, UUID_V4);
      assert.notEqual(make({}).id, make({}).id);
    });
    test(`${name}: id antigo é mantido exatamente como está (qualquer formato)`, () => {
      for (const id of LEGACY_IDS) assert.equal(make({ id }).id, id, id);
    });
  }

  // ── CRUD com ids antigos e novos misturados na mesma coleção ──
  const repoOf = (initial) => { let d = initial; return { load: () => d, save: (x) => { d = JSON.parse(JSON.stringify(x)); return true; }, peek: () => d }; };
  const quiet = { notify: () => {} };
  const player = { addXp: (n) => ({ gained: n, saved: true }) };

  test('Biblioteca: livro antigo ("57") e novo (UUID) — editar, páginas e excluir cada um sem tocar no outro', () => {
    const repo = repoOf({ books: [createBook({ id: '57', title: 'Antigo', totalPages: 100 })], annualGoal: 12, goalBooksByYear: { 2026: ['57'] } });
    const uc = makeBookUseCases({ repository: repo, playerUC: player, notifier: quiet });
    const novo = uc.addBook({ title: 'Novo', totalPages: 50 });
    assert.match(novo.id, UUID_V4);
    uc.addToGoalShelf(novo.id, '2026');
    uc.editBook('57', { title: 'Antigo editado', totalPages: 100 });
    uc.addPages(novo.id, 10);
    uc.addPages('57', 5);
    assert.deepEqual(repo.peek().books.map(b => [b.id, b.title, b.pagesRead]), [['57', 'Antigo editado', 5], [novo.id, 'Novo', 10]]);
    assert.deepEqual(repo.peek().goalBooksByYear['2026'], ['57', novo.id]);
    uc.removeBook(novo.id);
    assert.deepEqual(repo.peek().books.map(b => b.id), ['57']);
    uc.removeBook('57');
    assert.deepEqual(repo.peek().books, []);
  });

  test('Resenhas: resenha antiga e nova, apontando para livro antigo e novo; editar e excluir', () => {
    const books = [createBook({ id: '57', title: 'A', totalPages: 100 }), createBook({ title: 'B', totalPages: 100 })];
    const repo = repoOf({ reviews: [createReview({ id: '12', bookId: '57', text: 'antiga' })] });
    const uc = makeReviewUseCases({ repository: repo, bookUC: { getBooks: () => books } });
    const r = uc.addReview({ bookId: books[1].id, text: 'nova', page: null }).review;
    assert.match(r.id, UUID_V4);
    assert.equal(r.bookId, books[1].id);
    uc.editReview('12', { text: 'antiga editada' });
    uc.editReview(r.id, { text: 'nova editada' });
    assert.deepEqual(repo.peek().reviews.map(x => [x.id, x.text]), [['12', 'antiga editada'], [r.id, 'nova editada']]);
    uc.removeReviewsForBook('57');
    assert.deepEqual(repo.peek().reviews.map(x => x.id), [r.id]);
    uc.removeReview(r.id);
    assert.deepEqual(repo.peek().reviews, []);
  });

  test('Hábitos: lançamento antigo e novo; remover cada um pelo id', () => {
    const today = fmtD(new Date());
    const repo = repoOf({ logs: [{ id: '22', date: today, amount: 500, createdAt: new Date().toISOString(), sourceBookId: null }], completedDates: [] });
    const uc = makeHabitUseCases({ repository: repo, config: HABIT_CONFIGS.water, playerUC: player, notifier: quiet });
    uc.addAmount(250);
    const ids = repo.peek().logs.map(l => l.id);
    assert.equal(ids[0], '22');
    assert.match(ids[1], UUID_V4);
    uc.removeLog(ids[1]);
    assert.deepEqual(repo.peek().logs.map(l => l.id), ['22']);
    uc.removeLog('22');
    assert.deepEqual(repo.peek().logs, []);
  });

  test('Musculação: exercício e ficha antigos com novos; editar, arquivar, referenciar e excluir', () => {
    const planRepo = repoOf({ plans: [createWorkoutPlan({ id: '42', name: 'Treino A', exercises: [{ exerciseId: '40', targetSets: 3, targetReps: 10 }] })] });
    const exRepo = repoOf({ custom: [createExercise({ id: '40', name: 'Remada antiga', muscleGroups: ['costas'] })] });
    const planUC = makeWorkoutPlanUseCases({ repository: planRepo });
    const exUC = makeExerciseUseCases({ repository: exRepo, planUC });
    const novoEx = exUC.addExercise({ name: 'Remada nova', muscleGroups: ['costas'] }).exercise;
    assert.match(novoEx.id, UUID_V4);
    const novaFicha = planUC.addPlan({ name: 'Treino B', exercises: [{ exerciseId: '40', targetSets: 2, targetReps: 8 }, { exerciseId: novoEx.id, targetSets: 3, targetReps: 12 }] }).plan;
    assert.match(novaFicha.id, UUID_V4);
    exUC.editExercise('40', { name: 'Remada antiga editada', muscleGroups: ['costas'] });
    exUC.archiveExercise(novoEx.id);
    assert.equal(exUC.removeExercise(novoEx.id).reason, 'in_use', 'novo referenciado por ficha não pode ser excluído');
    planUC.editPlan('42', { name: 'Treino A2', exercises: [{ exerciseId: novoEx.id, targetSets: 4, targetReps: 6 }] });
    assert.deepEqual(planRepo.peek().plans.map(p => [p.id, p.name]), [['42', 'Treino A2'], [novaFicha.id, 'Treino B']]);
    planUC.removePlan(novaFicha.id);
    assert.equal(exUC.removeExercise('40').success, true, 'antigo sem referência pode ser excluído');
    assert.deepEqual(exRepo.peek().custom.map(e => e.id), [novoEx.id]);
  });

  test('Treino: sessão antiga com série antiga + sessão nova com séries novas; atualizar e remover séries', () => {
    const old = createWorkoutSession({ id: '43', planId: '42', planName: 'A', status: 'em_andamento',
      entries: [{ exerciseId: '40', exerciseName: 'Remada', sets: [{ id: '510', reps: 10, load: 20, loadUnit: 'kg' }] }] });
    const repo = repoOf({ sessions: [old] });
    const exUC = { getCatalog: () => [{ id: '40', name: 'Remada' }, { id: 'seed-supino-reto', name: 'Supino' }] };
    const planUC = { getPlan: () => null, getPlans: () => [] };
    const uc = makeWorkoutSessionUseCases({ repository: repo, planUC, exerciseUC: exUC });
    uc.addSet('43', '40', { load: 22, loadUnit: 'kg', reps: 8 });
    const sets = repo.peek().sessions[0].entries[0].sets;
    assert.equal(sets[0].id, '510');
    assert.match(sets[1].id, UUID_V4);
    uc.updateSet('43', '40', '510', { reps: 12, load: 20, loadUnit: 'kg' });
    uc.removeSet('43', '40', sets[1].id);
    assert.deepEqual(repo.peek().sessions[0].entries[0].sets.map(s => [s.id, s.reps]), [['510', 12]]);
    uc.finishSession('43');
    const novo = uc.startAdhocSession().session;
    assert.match(novo.id, UUID_V4);
    uc.addEntry(novo.id, 'seed-supino-reto');
    uc.addSet(novo.id, 'seed-supino-reto', { load: null, loadUnit: null, reps: 5 });
    assert.match(repo.peek().sessions[1].entries[0].sets[0].id, UUID_V4);
    assert.equal(repo.peek().sessions[0].id, '43', 'sessão antiga mantém o id');
  });

  test('Calendário: evento antigo e novo; editar e excluir cada um', () => {
    _withFakeCalendarDOM(() => {
      const state = { saved: [createCalendarEvent({ id: '60', title: 'Antigo', date: '2026-11-18', type: 'entrega' })] };
      const ctrl = createCalendarViewController({ repository: { load: () => state.saved, save: (e) => { state.saved = JSON.parse(JSON.stringify(e)); } } });
      ctrl.selectDay('2026-11-18');
      ctrl.openAdd();
      ctrl.saveForm('Novo', 'meta', null);
      const novo = state.saved[1];
      assert.match(novo.id, UUID_V4);
      ctrl.openEdit('60'); ctrl.saveForm('Antigo editado', 'entrega', null);
      ctrl.openEdit(novo.id); ctrl.saveForm('Novo editado', 'meta', '10:00');
      assert.deepEqual(state.saved.map(e => [e.id, e.title]), [['60', 'Antigo editado'], [novo.id, 'Novo editado']]);
      ctrl.deleteEvent(novo.id);
      assert.deepEqual(state.saved.map(e => e.id), ['60']);
    });
  });

  test('raiseUidFloor: UUIDs e textos não numéricos nunca contam como valor do contador', () => {
    const before = Number(uid());
    raiseUidFloor(['12345678-9abc-4def-8123-456789abcdef', '99999999-0000-4000-8000-000000000000', 'sem-id-5', '7abc']);
    // raiseUidFloor sempre avança 1 (comportamento de sempre); um UUID lido
    // como número (parseInt) faria o contador saltar para 99999999.
    assert.equal(Number(uid()), before + 2, 'o contador subiu por causa de um UUID');
    raiseUidFloor([String(before + 50)]);
    assert.equal(Number(uid()), before + 51, 'id numérico antigo continua elevando o contador');
  });
}

// ── Etapa 2c: validação pura do jogador (sched_v2.player) ───────────────────
{
  console.log('\n[Etapa 2c — validatePlayer]');

  const P = { name: 'Ana', playerClass: 'mago', level: 7, xp: 340, hasChosenClass: true };
  const codes = (r) => r.issues.filter(i => i.severity === 'error').map(i => `${i.field}:${i.code}`).sort();
  const infos = (r) => r.issues.filter(i => i.severity === 'info').map(i => `${i.field}:${i.code}`).sort();
  const deepFreeze = (o) => { if (o && typeof o === 'object') { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };

  test('jogador novo (createPlayer) é válido e sem avisos', () => {
    assert.deepEqual(validatePlayer(createPlayer()), { valid: true, issues: [] });
  });

  test('jogadores válidos em vários níveis, inclusive nos limites do nível', () => {
    for (const [level, xp] of [[1, 0], [1, 99], [2, 0], [2, 199], [7, 340], [50, 4999], [1000, 0]]) {
      const r = validatePlayer({ ...P, level, xp });
      assert.equal(r.valid, true, `${level}/${xp}: ${codes(r)}`);
      assert.deepEqual(r.issues, []);
    }
  });

  test('jogador antigo sem alguns campos é válido: os ausentes são só informados (usam o padrão)', () => {
    const r = validatePlayer({ name: 'Ana' });
    assert.equal(r.valid, true);
    assert.deepEqual(infos(r), ['hasChosenClass:missing', 'level:missing', 'playerClass:missing', 'xp:missing']);
    assert.deepEqual(codes(r), []);
  });

  test('sem jogador nenhum (undefined ou null) é válido: o app usa o jogador padrão', () => {
    for (const p of [undefined, null]) {
      const r = validatePlayer(p);
      assert.equal(r.valid, true, String(p));
      assert.deepEqual(infos(r), ['player:missing']);
    }
  });

  test('campos extras de versões antigas são ignorados', () => {
    assert.deepEqual(validatePlayer({ ...P, avatar: 'x', legacy: { a: 1 } }), { valid: true, issues: [] });
  });

  const INVALID = [
    ['nível em texto numérico', { level: '7' }, ['level:numeric_string']],
    ['XP em texto numérico', { xp: '50' }, ['xp:numeric_string']],
    ['nível e XP em texto (fixture)', { level: '7', xp: '50' }, ['level:numeric_string', 'xp:numeric_string']],
    ['nível em texto não numérico', { level: 'sete' }, ['level:not_number']],
    ['nível null', { level: null }, ['level:not_number']],
    ['nível fracionário', { level: 2.5 }, ['level:not_integer']],
    ['nível zero', { level: 0 }, ['level:below_minimum']],
    ['nível negativo', { level: -3 }, ['level:below_minimum']],
    ['nível NaN', { level: NaN }, ['level:not_finite']],
    ['nível infinito', { level: Infinity }, ['level:not_finite']],
    ['nível além do inteiro seguro', { level: 2 ** 53 }, ['level:unsafe']],
    ['XP negativo (D14)', { level: 5, xp: -30 }, ['xp:negative']],
    ['XP fracionário', { xp: 2.5 }, ['xp:not_integer']],
    ['XP NaN', { xp: NaN }, ['xp:not_finite']],
    ['XP null', { xp: null }, ['xp:not_number']],
    ['XP no limite do nível (2 → 200)', { level: 2, xp: 200 }, ['xp:overflow']],
    ['XP muito acima do nível (fixture)', { level: 2, xp: 950 }, ['xp:overflow']],
    ['nome vazio', { name: '   ' }, ['name:empty']],
    ['nome que não é texto', { name: 42 }, ['name:not_string']],
    ['classe inexistente', { playerClass: 'paladino' }, ['playerClass:unknown_class']],
    ['classe que é propriedade herdada (constructor)', { playerClass: 'constructor' }, ['playerClass:unknown_class']],
    ['classe que é propriedade herdada (toString)', { playerClass: 'toString' }, ['playerClass:unknown_class']],
    ['hasChosenClass em texto', { hasChosenClass: 'true' }, ['hasChosenClass:not_boolean']],
  ];
  for (const [name, patch, expected] of INVALID) {
    test(`inválido — ${name}`, () => {
      const r = validatePlayer({ ...P, ...patch });
      assert.equal(r.valid, false);
      assert.deepEqual(codes(r), expected.sort());
    });
  }

  test('XP com nível inválido não acusa overflow (não há limite para comparar)', () => {
    assert.deepEqual(codes(validatePlayer({ ...P, level: 'x', xp: 999999 })), ['level:not_number']);
  });

  test('jogador que não é objeto (texto, número, lista) é inválido', () => {
    for (const p of ['abc', 7, true, [], [P]]) {
      const r = validatePlayer(p);
      assert.equal(r.valid, false, JSON.stringify(p));
      assert.deepEqual(codes(r), ['player:not_object']);
    }
  });

  test('cada problema traz o valor original, sem alteração', () => {
    const r = validatePlayer({ ...P, level: '7', xp: -30 });
    assert.deepEqual(r.issues.map(i => [i.field, i.value]).sort(), [['level', '7'], ['xp', -30]]);
  });

  test('pura: não altera o objeto recebido (congelado) e o resultado é sempre o mesmo', () => {
    const input = deepFreeze({ ...P, level: '7', xp: '50', playerClass: 'constructor', extra: { a: [1] } });
    const before = JSON.stringify(input);
    const r1 = validatePlayer(input);
    const r2 = validatePlayer(input);
    assert.equal(JSON.stringify(input), before);
    assert.deepEqual(r1, r2);
    assert.equal(r1.valid, false);
  });

  test('nunca lança exceção, para qualquer entrada', () => {
    const weird = [undefined, null, 0, '', NaN, {}, [], () => {}, Object.create(null), { level: {}, xp: [], name: {}, playerClass: 1, hasChosenClass: 0 }];
    weird.forEach((w, i) => assert.doesNotThrow(() => validatePlayer(w), `entrada #${i}`));
  });

  test('fixtures da Etapa 0: o jogador realista é válido e as três variações corrompidas são detectadas', () => {
    assert.equal(validatePlayer(FIXTURE_PLAYER).valid, true);
    const players = CORRUPT_VARIANTS.filter(v => typeof v.patch.sched_v2 === 'object').map(v => [v.name, v.patch.sched_v2.player]);
    assert.equal(players.length, 3);
    for (const [name, p] of players) assert.equal(validatePlayer(p).valid, false, name);
  });
}

// ── Etapa 5: livro-razão local de XP e prévia da migração (Regra #24) ───────
console.log('\n[Etapa 5 — livro-razão de XP: conversão, eventos, migração, falhas]');
{
  const L = await import('../domain/services/xpLedger.js');
  const { makeXpLedgerUseCases } = await import('../application/useCases/xpLedgerUseCases.js');
  const { makePlayerUseCases }   = await import('../application/useCases/playerUseCases.js');
  const { applyXp }              = await import('../domain/services/xpCalculator.js');
  const N = 100;
  const B = (l) => N * l * (l - 1) / 2;
  const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));

  // PRNG determinístico (mulberry32) para as sequências aleatórias.
  const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  // ── Conversão ──────────────────────────────────────────────────────────────
  test('ida e volta: todo nível de 1 a 1000 com 0, meio e N·L−1 de XP', () => {
    for (let l = 1; l <= 1000; l++) {
      for (const xp of [0, Math.floor(l * N / 2), l * N - 1]) {
        const t = L.toTotal({ level: l, xp });
        assert.equal(t, B(l) + xp);
        assert.deepEqual(L.fromTotal(t), { level: l, xp }, `L=${l} xp=${xp}`);
      }
    }
  });

  test('limites B(L)−1, B(L) e B(L)+1 para todo nível de 2 a 1000', () => {
    for (let l = 2; l <= 1000; l++) {
      assert.deepEqual(L.fromTotal(B(l) - 1), { level: l - 1, xp: (l - 1) * N - 1 });
      assert.deepEqual(L.fromTotal(B(l)),     { level: l, xp: 0 });
      assert.deepEqual(L.fromTotal(B(l) + 1), { level: l, xp: 1 });
    }
    assert.deepEqual(L.fromTotal(0), { level: 1, xp: 0 });
  });

  test('exemplos do planejamento: 7/340 = 2440, 50/4999 = 127499, 2/0 = 100', () => {
    assert.equal(L.toTotal({ level: 7, xp: 340 }), 2440);
    assert.equal(L.toTotal({ level: 50, xp: 4999 }), 127499);
    assert.deepEqual(L.fromTotal(127500), { level: 51, xp: 0 });
    assert.deepEqual(L.fromTotal(100), { level: 2, xp: 0 });
  });

  test('1000 sequências aleatórias de ganhos: livro-razão = applyXp antigo, em qualquer ordem', () => {
    const r = rng(42);
    for (let s = 0; s < 1000; s++) {
      const level = 1 + Math.floor(r() * 60);
      const start = { level, xp: Math.floor(r() * level * N) };
      const gains = Array.from({ length: 1 + Math.floor(r() * 25) }, () => Math.floor(r() * 400));
      let p = start;
      for (const g of gains) p = applyXp(p, g).player;
      const total = L.toTotal(start) + gains.reduce((a, b) => a + b, 0);
      assert.deepEqual(L.fromTotal(total), { level: p.level, xp: p.xp }, `sequência ${s}`);
      const shuffled = [...gains].sort(() => r() - 0.5);
      let q = start;
      for (const g of shuffled) q = applyXp(q, g).player;
      assert.deepEqual({ level: q.level, xp: q.xp }, { level: p.level, xp: p.xp });
    }
  });

  test('conversão recusa estados e totais inválidos; nível gigante não é seguro', () => {
    for (const bad of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '5']) assert.throws(() => L.fromTotal(bad), RangeError, String(bad));
    for (const bad of [{ level: 0, xp: 0 }, { level: 2, xp: 200 }, { level: 2, xp: -1 }, { level: '2', xp: 0 }, { level: 2.5, xp: 0 }, null]) {
      assert.throws(() => L.toTotal(bad), RangeError);
    }
    assert.equal(L.isSafeLevel(1000), true);
    assert.equal(L.isSafeLevel(2 ** 30), false);
    const big = 13_000_000;
    assert.equal(L.isSafeLevel(big), true);
    assert.deepEqual(L.fromTotal(L.toTotal({ level: big, xp: big * N - 1 })), { level: big, xp: big * N - 1 });
  });

  // ── Documento e eventos ────────────────────────────────────────────────────
  const AT = '2026-11-16T13:00:00.000Z';
  let _n = 0;
  const seqId = () => `id-${++_n}`;
  const ev = (key, amount, source = 'habit_claim') => ({ id: seqId(), key, amount, source, createdAt: AT });
  const doc = (events, migrations = []) => ({ format: L.LEDGER_FORMAT, version: 1, createdAt: AT, events, migrations });

  test('parseLedger: aceita o formato e recusa JSON quebrado, formato, versão, chave repetida, valor e origem inválidos', () => {
    assert.equal(L.parseLedger(JSON.stringify(doc([ev('a', 5), ev('b', 0, 'marker')]))).ok, true);
    const bad = {
      json: '{quebrado',
      not_object: '[]',
      format: JSON.stringify({ ...doc([]), format: 'outro' }),
      version: JSON.stringify({ ...doc([]), version: 2 }),
      shape: JSON.stringify({ ...doc([]), events: {} }),
      duplicate_key: JSON.stringify(doc([ev('a', 5), ev('a', 5)])),
      event: JSON.stringify(doc([ev('a', -5)])),
      total: JSON.stringify(doc([ev('m', 10, 'migration'), ev('r', -20, 'reconcile')])),
    };
    for (const [reason, text] of Object.entries(bad)) assert.deepEqual(L.parseLedger(text), { ok: false, reason }, reason);
    assert.equal(L.parseLedger(JSON.stringify(doc([{ ...ev('a', 5), source: 'hack' }]))).ok, false);
    assert.equal(L.parseLedger(JSON.stringify(doc([ev('a', 1.5)]))).ok, false);
    assert.equal(L.parseLedger(JSON.stringify(doc([{ ...ev('a', 5), key: '' }]))).ok, false);
    assert.equal(L.parseLedger(JSON.stringify(doc([ev('m', 10, 'migration'), ev('r', -4, 'reconcile')]))).ok, true, 'ajuste negativo é permitido');
  });

  test('appendEvents: chave repetida (no livro ou no mesmo lote) não entra; original intacto; entrada inválida lança', () => {
    const base = doc([ev('habit:water:claim:2026-11-16', 15)]);
    const before = clone(base);
    const r = L.appendEvents(base, [
      { key: 'habit:water:claim:2026-11-16', amount: 15, source: 'habit_claim' },
      { key: 'book:30:completion', amount: 100, source: 'book_completion', ref: '30' },
      { key: 'book:30:completion', amount: 100, source: 'book_completion' },
    ], { createdAt: AT, newId: seqId });
    assert.deepEqual(r.duplicates, ['habit:water:claim:2026-11-16', 'book:30:completion']);
    assert.equal(r.added.length, 1);
    assert.equal(r.added[0].ref, '30');
    assert.equal(L.ledgerTotal(r.ledger), 115);
    assert.deepEqual(base, before, 'não muta o documento recebido');
    const none = L.appendEvents(base, [{ key: 'habit:water:claim:2026-11-16', amount: 15, source: 'habit_claim' }], { createdAt: AT, newId: seqId });
    assert.equal(none.ledger, base, 'nada novo → mesmo objeto');
    assert.throws(() => L.appendEvents(base, [{ key: 'x', amount: -1, source: 'habit_claim' }], { createdAt: AT, newId: seqId }), TypeError);
    assert.throws(() => L.appendEvents(base, [{ key: '', amount: 1, source: 'habit_claim' }], { createdAt: AT, newId: seqId }), TypeError);
  });

  test('chaves: hábito por dia e pacote, resgate por dia, livro permanente', () => {
    assert.equal(L.xpKeys.habitProgress('water', '2026-11-16', 3), 'habit:water:progress:2026-11-16:3');
    assert.equal(L.xpKeys.habitClaim('academia', '2026-11-15'), 'habit:academia:claim:2026-11-15');
    assert.equal(L.xpKeys.bookCompletion('9b1c'), 'book:9b1c:completion');
  });

  // ── Prévia (D14) ───────────────────────────────────────────────────────────
  test('prévia: jogador válido não muda nada e não exige marcação', () => {
    const p = L.proposeMigration({ name: 'Ana', playerClass: 'mago', level: 7, xp: 340, hasChosenClass: true });
    assert.deepEqual(p.target, { level: 7, xp: 340, total: 2440 });
    assert.equal(p.currentTotal, 2440);
    assert.deepEqual(p.changes, []);
    assert.equal(p.requiresAck, false);
  });

  test('prévia: sem jogador ou sem nível/XP usa o padrão que o app já mostra (1 / 0), sem marcação', () => {
    for (const raw of [undefined, {}, { name: 'Ana' }]) {
      const p = L.proposeMigration(raw);
      assert.deepEqual(p.target, { level: 1, xp: 0, total: 0 });
      assert.deepEqual(p.current, { level: 1, xp: 0 });
      assert.equal(p.requiresAck, false);
    }
    const onlyLevel = L.proposeMigration({ level: 4 });
    assert.deepEqual(onlyLevel.target, { level: 4, xp: 0, total: B(4) });
  });

  test('D14: XP negativo mantém o nível, vira 0 e exige marcação', () => {
    const p = L.proposeMigration({ level: 5, xp: -30 });
    assert.deepEqual(p.target, { level: 5, xp: 0, total: B(5) });
    assert.equal(p.currentTotal, null, 'estado atual inválido não tem total');
    assert.deepEqual(p.changes, [{ field: 'xp', code: 'negative', from: -30, to: 0 }]);
    assert.equal(p.requiresAck, true);
  });

  test('XP acima do limite: nível 3 com 450 XP vira nível 4 com 150 XP, total 750 preservado', () => {
    const p = L.proposeMigration({ level: 3, xp: 450 });
    assert.deepEqual(p.target, { level: 4, xp: 150, total: 750 });
    assert.equal(p.currentTotal, 750, 'o total acumulado é o mesmo antes e depois');
    assert.deepEqual(p.changes, [{ field: 'xp', code: 'overflow', from: 450, to: 150, levelFrom: 3, levelTo: 4, limit: 299, total: 750 }]);
    assert.equal(p.requiresAck, true, 'o nível sobe: é mostrado e confirmado');
  });

  test('XP exatamente no limite: N·L−1 é válido; N·L sobe um nível com 0 XP', () => {
    for (let l = 1; l <= 200; l++) {
      const below = L.proposeMigration({ level: l, xp: l * N - 1 });
      assert.deepEqual(below.target, { level: l, xp: l * N - 1, total: B(l) + l * N - 1 });
      assert.equal(below.requiresAck, false);
      const at = L.proposeMigration({ level: l, xp: l * N });
      assert.deepEqual(at.target, { level: l + 1, xp: 0, total: B(l + 1) }, `limite exato no nível ${l}`);
      assert.equal(at.changes[0].code, 'overflow');
    }
  });

  test('XP acima do limite em vários níveis: o total B(L) + xp nunca muda e bate com o applyXp antigo', () => {
    const r = rng(2026);
    for (let i = 0; i < 2000; i++) {
      const level = 1 + Math.floor(r() * 300);
      const xp = level * N + Math.floor(r() * 50000);
      const p = L.proposeMigration({ level, xp });
      assert.equal(p.target.total, B(level) + xp, `sem perda (L=${level}, xp=${xp})`);
      assert.equal(p.currentTotal, p.target.total);
      assert.ok(L.isValidProgress(p.target));
      const old = applyXp({ level, xp: 0 }, xp).player;         // o mesmo XP ganho pelo caminho normal
      assert.deepEqual({ level: p.target.level, xp: p.target.xp }, { level: old.level, xp: old.xp });
    }
    assert.deepEqual(L.proposeMigration({ level: 1, xp: 100000 }).target, { level: 45, xp: 1000, total: 100000 });
    assert.deepEqual(L.proposeMigration({ level: 10, xp: 1000 }).target, { level: 11, xp: 0, total: 5500 });
    assert.deepEqual(L.proposeMigration({ level: '3', xp: '450' }).target, { level: 4, xp: 150, total: 750 }, 'texto numérico também');
  });

  test('XP acima do limite que não cabe num inteiro seguro vira 0 mantendo o nível (inválido, não convertido)', () => {
    const p = L.proposeMigration({ level: 5, xp: Number.MAX_SAFE_INTEGER });
    assert.deepEqual(p.target, { level: 5, xp: 0, total: B(5) });
    assert.equal(p.changes[0].code, 'unsafe');
  });

  test('texto numérico vira número com o mesmo valor (e ainda passa pelas regras de faixa)', () => {
    const p = L.proposeMigration({ level: '7', xp: '340' });
    assert.deepEqual(p.target, { level: 7, xp: 340, total: 2440 });
    assert.deepEqual(p.changes.map((c) => c.code), ['numeric_string', 'numeric_string']);
    assert.equal(p.requiresAck, true);
    assert.deepEqual(L.proposeMigration({ level: '5', xp: '-30' }).target, { level: 5, xp: 0, total: B(5) });
  });

  test('nível inválido volta a 1 com 0 XP, com o motivo; XP inválido com nível válido vira 0', () => {
    const cases = [
      [{ level: 0, xp: 10 }, 'below_minimum'], [{ level: -3, xp: 10 }, 'below_minimum'],
      [{ level: 2.5, xp: 10 }, 'not_integer'], [{ level: '7.5', xp: 10 }, 'not_integer'],
      [{ level: null, xp: 10 }, 'not_number'], [{ level: 'abc', xp: 10 }, 'not_number'],
      [{ level: Infinity, xp: 10 }, 'not_finite'], [{ level: 2 ** 60, xp: 10 }, 'unsafe'],
      [{ level: 2 ** 30, xp: 10 }, 'too_high'],
    ];
    for (const [raw, code] of cases) {
      const p = L.proposeMigration(raw);
      assert.deepEqual(p.target, { level: 1, xp: 0, total: 0 }, code);
      assert.equal(p.changes[0].code, code);
      assert.equal(p.changes[1].code, 'level_reset');
      assert.equal(p.requiresAck, true);
    }
    for (const xp of [null, 'x', 12.5, {}]) {
      const p = L.proposeMigration({ level: 4, xp });
      assert.deepEqual(p.target, { level: 4, xp: 0, total: B(4) });
      assert.equal(p.requiresAck, true);
    }
    const notObj = L.proposeMigration('jogador');
    assert.deepEqual(notObj.target, { level: 1, xp: 0, total: 0 });
    assert.equal(notObj.changes[0].code, 'not_object');
  });

  // ── Cópia em sched_v2 ──────────────────────────────────────────────────────
  test('assessCopy: igual, atrasada (total que o livro-razão já teve) e alterada por fora', () => {
    const led = doc([ev('migration:initial', 2440, 'migration'), ev('a', 15), ev('b', 100)]);
    assert.equal(L.assessCopy(led, { level: 7, xp: 455 }).state, 'in_sync');   // 2440 + 15 + 100
    assert.equal(L.assessCopy(led, { level: 7, xp: 355 }).state, 'copy_behind', 'parou antes do último evento');
    assert.equal(L.assessCopy(led, { level: 7, xp: 340 }).state, 'copy_behind', 'parou na migração');
    assert.equal(L.assessCopy(led, { level: 7, xp: 605 }).state, 'diverged', 'à frente = outra versão do app');
    assert.equal(L.assessCopy(led, { level: 7, xp: 100 }).state, 'diverged');
    assert.equal(L.assessCopy(led, { level: 7, xp: -30 }).state, 'diverged', 'inválido nunca é "atrasado"');
    assert.equal(L.assessCopy(led, { level: '7', xp: 455 }).state, 'diverged', 'texto não é igual a número');
    const afterReconcile = doc([...led.events, ev('reconcile:x', 50, 'reconcile'), ev('c', 10)]);
    assert.equal(L.assessCopy(afterReconcile, { level: 7, xp: 355 }).state, 'diverged', 'totais de antes do ajuste não contam');
    assert.equal(L.assessCopy(afterReconcile, { level: 7, xp: 505 }).state, 'copy_behind');
    assert.equal(L.assessCopy(afterReconcile, { level: 7, xp: 515 }).state, 'in_sync');
  });

  test('marcadores: resgates de todos os dias concluídos, pacotes do dia do checkpoint e livros já bonificados', () => {
    const { entries, summary } = L.collectPaidMarkers({
      habits: [
        { id: 'water', data: { completedDates: ['2026-11-14', '2026-11-16', '2026-11-16', 'lixo', null], progressCheckpointDate: '2026-11-16', progressCheckpoint: 2 } },
        { id: 'academia', data: { completedDates: [], progressCheckpointDate: null, progressCheckpoint: 0 } },
        { id: 'creatina', data: null },
      ],
      books: [{ id: '30', xpBonusClaimed: true }, { id: '31', xpBonusClaimed: false }, { id: 57, xpBonusClaimed: true }, null],
    });
    assert.deepEqual(entries.map((e) => e.key), [
      'habit:water:claim:2026-11-14', 'habit:water:claim:2026-11-16',
      'habit:water:progress:2026-11-16:1', 'habit:water:progress:2026-11-16:2',
      'book:30:completion', 'book:57:completion',
    ]);
    assert.ok(entries.every((e) => e.amount === 0 && e.source === 'marker'));
    assert.deepEqual(summary, { claims: 2, progress: 2, books: 2 });
  });

  // ── Casos de uso: ambiente falso ───────────────────────────────────────────
  const LEGACY = { tasks: [{ id: '1', name: 'Artes' }], completions: { 6: 'done' }, schedGenerated: true };
  const ANA = { name: 'Ana', playerClass: 'mago', level: 7, xp: 340, hasChosenClass: true };

  /** Ambiente com sched_v2, livro-razão e hábitos/livros falsos. failLedger/failState: números das chamadas a save() que falham. */
  function env({ player = ANA, sched, ledgerText = null, paid = { habits: [], books: [] } } = {}) {
    const e = { notes: [], ledgerSaves: 0, stateSaves: 0, failLedger: new Set(), failState: new Set(), failRemove: false, ledgerFailAll: false, stateFailAll: false };
    e.schedData = sched !== undefined ? clone(sched) : { ...clone(LEGACY), player: clone(player) };
    e.ledgerText = ledgerText;
    e.ledgerRepo = {
      loadText: () => ({ ok: true, text: e.ledgerText }),
      save: (d) => { e.ledgerSaves++; if (e.ledgerFailAll || e.failLedger.has(e.ledgerSaves)) return false; e.ledgerText = JSON.stringify(d); return true; },
      remove: () => { if (e.failRemove) return false; e.ledgerText = null; return true; },
    };
    e.stateRepo = {
      load: () => clone(e.schedData),
      save: (d) => { e.stateSaves++; if (e.stateFailAll || e.failState.has(e.stateSaves)) return false; e.schedData = clone(d); return true; },
    };
    e.state = e.schedData ? { ...clone(e.schedData), player: { ...createPlayer(), ...clone(e.schedData.player) } } : { player: createPlayer() };
    e.paid = paid;
    e.notifier = { notify: (m, t) => e.notes.push({ m, t }) };
    let ids = 0;
    e.ledgerUC = makeXpLedgerUseCases({
      ledgerRepository: e.ledgerRepo, stateRepository: e.stateRepo,
      readStateText: () => ({ ok: true, text: e.schedData === null ? null : JSON.stringify(e.schedData) }),
      getState: () => e.state, setState: (n) => { e.state = n; },
      readPaidSources: () => e.paid, notifier: e.notifier,
      now: () => new Date(AT), newId: () => `uuid-${++ids}`,
    });
    e.playerUC = makePlayerUseCases({ getState: () => e.state, setState: (n) => { e.state = n; }, repository: e.stateRepo, notifier: e.notifier, xpLedger: e.ledgerUC });
    e.ledger = () => (e.ledgerText === null ? null : JSON.parse(e.ledgerText));
    e.shown = () => ({ level: e.state.player.level, xp: e.state.player.xp });
    e.migrate = (opts = {}) => { const plan = e.ledgerUC.preview(); return e.ledgerUC.confirm({ fingerprint: plan.fingerprint, ...opts }); };
    e.reboot = () => { e.state = { ...clone(e.schedData), player: { ...createPlayer(), ...clone(e.schedData.player) } }; return e.ledgerUC.boot(); };
    return e;
  }
  const claim = (id, date, amount = 15) => [{ key: L.xpKeys.habitClaim(id, date), amount, source: 'habit_claim', date }];

  test('sem migração: XP segue o caminho antigo, nada é gravado no livro-razão', () => {
    const e = env();
    assert.deepEqual(e.ledgerUC.boot(), { mode: 'pending', kind: 'initial' });
    const r = e.playerUC.addXp(15, claim('water', '2026-11-16'));
    assert.equal(r.saved, true);
    assert.deepEqual(e.schedData.player, { ...ANA, xp: 355 });
    assert.equal(e.ledgerText, null);
    assert.equal(e.ledgerSaves, 0);
  });

  // F5 (opção A): sem nada a migrar, o livro-razão nasce no boot, sem prévia.
  test('F5: perfil sem jogador gravado → livro-razão zerado no boot, ativo; sched_v2 continua ausente', () => {
    const e = env({ sched: null });
    const st = e.ledgerUC.boot();
    assert.equal(st.mode, 'active');
    assert.deepEqual(e.ledger().events.map((x) => [x.key, x.amount, x.source]), [[L.MIGRATION_KEY, 0, 'migration']]);
    assert.deepEqual([e.ledger().migrations[0].kind, e.ledger().migrations[0].auto, e.ledger().migrations[0].original], ['initial', true, null]);
    assert.equal(e.stateSaves, 0);
    assert.equal(e.schedData, null);
    assert.equal(e.ledgerUC.preview(), null, 'nada pendente');
    const r = e.playerUC.addXp(15, claim('water', '2026-11-16'));
    assert.equal(r.gained, 15);
    assert.equal(L.ledgerTotal(e.ledger()), 15);
    assert.equal(e.playerUC.addXp(15, claim('water', '2026-11-16')).duplicate, true, 'a mesma chave não paga duas vezes');
    assert.equal(L.ledgerTotal(e.ledger()), 15);
  });

  test('F5: jogador nível 1 com 0 XP, sem marcadores → automático; sched_v2 não é regravado', () => {
    const e = env({ player: { ...ANA, level: 1, xp: 0 } });
    const before = JSON.stringify(e.schedData);
    assert.equal(e.ledgerUC.boot().mode, 'active');
    assert.equal(e.stateSaves, 0);
    assert.equal(JSON.stringify(e.schedData), before);
    assert.equal(e.ledgerSaves, 1);
    assert.equal(e.reboot().mode, 'active');
    assert.equal(e.ledgerSaves, 1, 'reiniciar não migra de novo');
    assert.equal(e.ledger().events.length, 1);
  });

  test('F5: XP, nível > 1, dado a corrigir ou recompensa paga → continua pendente, nada gravado', () => {
    const paidDay = { habits: [{ id: 'water', data: { completedDates: ['2026-11-15'] } }], books: [] };
    const paidBook = { habits: [], books: [{ id: '9', xpBonusClaimed: true }] };
    for (const [name, opts] of [
      ['XP', { player: { ...ANA, level: 1, xp: 10 } }],
      ['nível', { player: { ...ANA, level: 2, xp: 0 } }],
      ['XP negativo', { player: { ...ANA, level: 1, xp: -5 } }],
      ['nível em texto', { player: { ...ANA, level: '1', xp: 0 } }],
      ['missão paga', { player: { ...ANA, level: 1, xp: 0 }, paid: paidDay }],
      ['livro pago', { player: { ...ANA, level: 1, xp: 0 }, paid: paidBook }],
      ['jogador padrão (Etapa 5)', {}],
    ]) {
      const e = env(opts);
      assert.deepEqual(e.ledgerUC.boot(), { mode: 'pending', kind: 'initial' }, name);
      assert.equal(e.ledgerSaves + e.stateSaves, 0, name);
      assert.equal(e.ledgerText, null, name);
    }
  });

  test('F5: livro-razão recusado no boot → segue pendente (modo antigo), sched_v2 intacto, tenta de novo depois', () => {
    const e = env({ player: { ...ANA, level: 1, xp: 0 } });
    e.ledgerFailAll = true;
    const before = JSON.stringify(e.schedData);
    assert.deepEqual(e.ledgerUC.boot(), { mode: 'pending', kind: 'initial' });
    assert.equal(e.ledgerText, null);
    assert.equal(JSON.stringify(e.schedData), before);
    e.ledgerFailAll = false;
    assert.equal(e.reboot().mode, 'active');
  });

  // O1 (Onboarding RPG): caminho e onboarding nunca passam pelo livro-razão.
  test('O1: setPath/completeOnboarding com livro-razão ativo não gravam no livro-razão nem mudam XP/nível', () => {
    for (const [label, opts, migrate] of [['perfil novo (F5)', { sched: null }, false], ['jogador migrado nível 7', {}, true]]) {
      const e = env(opts);
      e.ledgerUC.boot();
      if (migrate) assert.equal(e.migrate().ok, true, label);
      assert.equal(e.ledgerUC.isActive(), true, label);
      const ledgerBefore = e.ledgerText, ledgerSaves = e.ledgerSaves, shown = e.shown();
      assert.equal(e.playerUC.setPath('saude'), true, label);
      assert.equal(e.playerUC.completeOnboarding({ path: 'inteligencia', playerClass: 'guerreiro' }), true, label);
      assert.equal(e.ledgerText, ledgerBefore, `${label}: livro-razão intacto`);
      assert.equal(e.ledgerSaves, ledgerSaves, `${label}: nenhuma gravação no livro-razão`);
      assert.deepEqual(e.shown(), shown, `${label}: nível/XP na tela`);
      assert.deepEqual([e.schedData.player.level, e.schedData.player.xp], [shown.level, shown.xp], `${label}: cópia em sched_v2`);
      assert.deepEqual([e.schedData.player.focusPath, e.schedData.player.playerClass, e.schedData.player.hasChosenClass], ['inteligencia', 'guerreiro', true], label);
      assert.equal(e.reboot().mode, 'active', `${label}: recarregar`);
      assert.deepEqual(e.shown(), shown, `${label}: nível/XP depois de recarregar`);
      assert.equal(e.state.player.focusPath, 'inteligencia', `${label}: caminho depois de recarregar`);
    }
  });

  test('prévia é só leitura: não grava livro-razão nem sched_v2', () => {
    const e = env({ player: { ...ANA, xp: -30 } });
    e.ledgerUC.boot();
    const before = JSON.stringify(e.schedData);
    const plan = e.ledgerUC.preview();
    assert.equal(plan.kind, 'initial');
    assert.equal(plan.requiresAck, true);
    assert.equal(e.ledgerSaves + e.stateSaves, 0);
    assert.equal(JSON.stringify(e.schedData), before);
    assert.equal(e.ledgerText, null);
  });

  test('migração de jogador válido: total exato, marcadores, cópia do original; sched_v2 não é regravado', () => {
    const paid = { habits: [{ id: 'water', data: { completedDates: ['2026-11-15'], progressCheckpointDate: '2026-11-16', progressCheckpoint: 1 } }], books: [{ id: '32', xpBonusClaimed: true }] };
    const e = env({ paid });
    e.ledgerUC.boot();
    const r = e.migrate();
    assert.deepEqual(r, { ok: true, result: { level: 7, xp: 340 } });
    const led = e.ledger();
    assert.equal(L.ledgerTotal(led), 2440);
    assert.deepEqual(led.events.map((x) => [x.key, x.amount]), [
      ['migration:initial', 2440], ['habit:water:claim:2026-11-15', 0], ['habit:water:progress:2026-11-16:1', 0], ['book:32:completion', 0],
    ]);
    assert.equal(led.migrations.length, 1);
    assert.deepEqual(led.migrations[0].original, ANA, 'cópia exata do jogador original');
    assert.equal(led.migrations[0].markers, 3);
    assert.equal(e.stateSaves, 0, 'nada a corrigir → sched_v2 intacto');
    assert.equal(e.ledgerUC.isActive(), true);
    assert.equal(JSON.stringify(led).includes('Artes'), false, 'nada do sistema acadêmico vai para o livro-razão');
  });

  test('migração repetida: a segunda não faz nada, e reiniciar não grava', () => {
    const e = env();
    e.ledgerUC.boot();
    const plan = e.ledgerUC.preview();
    assert.equal(e.ledgerUC.confirm({ fingerprint: plan.fingerprint }).ok, true);
    const text = e.ledgerText;
    assert.equal(e.ledgerUC.preview(), null);
    assert.deepEqual(e.ledgerUC.confirm({ fingerprint: plan.fingerprint }), { ok: false, reason: 'not_pending' });
    const saves = [e.ledgerSaves, e.stateSaves];
    assert.equal(e.reboot().mode, 'active');
    assert.equal(e.ledgerText, text);
    assert.deepEqual([e.ledgerSaves, e.stateSaves], saves);
    assert.deepEqual(e.shown(), { level: 7, xp: 340 });
  });

  test('confirmação recusa prévia desatualizada e opção inválida, sem gravar', () => {
    const e = env();
    e.ledgerUC.boot();
    const plan = e.ledgerUC.preview();
    e.playerUC.addXp(15, claim('water', '2026-11-16'));   // modo antigo: XP mudou depois da prévia
    const saves = e.ledgerSaves;
    assert.deepEqual(e.ledgerUC.confirm({ fingerprint: plan.fingerprint }), { ok: false, reason: 'changed' });
    assert.equal(e.ledgerSaves, saves);
    assert.equal(e.ledgerText, null);
    const fresh = e.ledgerUC.preview();
    assert.deepEqual(e.ledgerUC.confirm({ fingerprint: fresh.fingerprint, choice: 'keep' }), { ok: false, reason: 'invalid_choice' });
    assert.equal(e.ledgerUC.confirm({ fingerprint: fresh.fingerprint }).ok, true);
    assert.equal(L.ledgerTotal(e.ledger()), 2455, 'migra o valor atual, não o da prévia antiga');
  });

  test('D14 na migração: sem marcar nada muda; marcado mantém o nível, zera o XP e guarda o original', () => {
    const e = env({ player: { ...ANA, level: 5, xp: -30 } });
    e.ledgerUC.boot();
    const plan = e.ledgerUC.preview();
    assert.deepEqual(e.ledgerUC.confirm({ fingerprint: plan.fingerprint }), { ok: false, reason: 'ack' });
    assert.equal(e.ledgerText, null);
    assert.equal(e.stateSaves, 0);
    assert.deepEqual(e.ledgerUC.confirm({ fingerprint: plan.fingerprint, acknowledged: true }), { ok: true, result: { level: 5, xp: 0 } });
    assert.deepEqual(e.schedData.player, { ...ANA, level: 5, xp: 0 }, 'nome, classe e escolha intactos');
    assert.deepEqual(e.schedData.tasks, LEGACY.tasks, 'campos acadêmicos intactos');
    assert.deepEqual(e.ledger().migrations[0].original, { ...ANA, level: 5, xp: -30 });
    assert.equal(e.ledger().migrations[0].acknowledged, true);
    assert.equal(L.ledgerTotal(e.ledger()), B(5));
    assert.deepEqual(e.shown(), { level: 5, xp: 0 });
  });

  test('XP acima do limite e texto numérico: migram com a regra mostrada na prévia', () => {
    const over = env({ player: { ...ANA, level: 3, xp: 450 } });
    over.ledgerUC.boot();
    const plan = over.ledgerUC.preview();
    assert.equal(plan.proposal.target.total - plan.proposal.currentTotal, 0, 'nenhum XP ganho ou perdido');
    assert.deepEqual(over.ledgerUC.confirm({ fingerprint: plan.fingerprint }), { ok: false, reason: 'ack' }, 'sem marcar, nada muda');
    assert.equal(over.ledgerText, null);
    assert.deepEqual(over.ledgerUC.confirm({ fingerprint: plan.fingerprint, acknowledged: true }), { ok: true, result: { level: 4, xp: 150 } });
    assert.deepEqual(over.schedData.player, { ...ANA, level: 4, xp: 150 });
    assert.equal(L.ledgerTotal(over.ledger()), 750);
    assert.equal(over.ledger().migrations[0].original.xp, 450);
    // migração repetida: nada pendente, nenhum evento a mais, boot não grava
    const events = over.ledger().events.length;
    assert.deepEqual(over.ledgerUC.confirm({ fingerprint: plan.fingerprint, acknowledged: true }), { ok: false, reason: 'not_pending' });
    const saves = [over.ledgerSaves, over.stateSaves];
    assert.equal(over.reboot().mode, 'active');
    assert.deepEqual([over.ledgerSaves, over.stateSaves], saves);
    assert.equal(over.ledger().events.length, events);
    assert.deepEqual(over.shown(), { level: 4, xp: 150 });
    const text = env({ player: { ...ANA, level: '7', xp: '340' } });
    text.ledgerUC.boot();
    assert.equal(text.migrate({ acknowledged: true }).ok, true);
    assert.deepEqual(text.schedData.player, ANA, 'texto vira número, mesmo valor');
  });

  // ── Concessões com o livro-razão ativo ─────────────────────────────────────
  function active(opts) { const e = env(opts); e.ledgerUC.boot(); assert.equal(e.migrate({ acknowledged: true }).ok, true); return e; }

  test('concessão ativa: evento com chave, cópia em sched_v2 e level up no limite exato', () => {
    const e = active({ player: { ...ANA, xp: 690 } });
    const r = e.playerUC.addXp(10, claim('water', '2026-11-16', 10));
    assert.deepEqual(r, { gained: 10, didLevelUp: true, newLevel: 8, saved: true, duplicate: false });
    assert.deepEqual(e.schedData.player, { ...ANA, level: 8, xp: 0 });
    assert.deepEqual(e.shown(), { level: 8, xp: 0 });
    assert.ok(e.notes.some((n) => /Level Up/.test(n.m)));
    const last = e.ledger().events.at(-1);
    assert.deepEqual([last.key, last.amount, last.source, last.date], ['habit:water:claim:2026-11-16', 10, 'habit_claim', '2026-11-16']);
  });

  test('evento duplicado: a mesma chave não paga de novo e não grava nada', () => {
    const e = active();
    e.playerUC.addXp(15, claim('water', '2026-11-16'));
    const saves = [e.ledgerSaves, e.stateSaves];
    const r = e.playerUC.addXp(15, claim('water', '2026-11-16'));
    assert.deepEqual(r, { gained: 0, didLevelUp: false, newLevel: 7, saved: true, duplicate: true });
    assert.deepEqual([e.ledgerSaves, e.stateSaves], saves);
    assert.equal(L.ledgerTotal(e.ledger()), 2455);
    const mixed = e.playerUC.addXp(20, [...claim('water', '2026-11-16'), { key: 'book:9:completion', amount: 5, source: 'book_completion' }]);
    assert.equal(mixed.gained, 5, 'só a parte nova entra');
    assert.equal(mixed.duplicate, true);
  });

  test('concessão sem chave (fora do app) ganha chave única e nunca colide', () => {
    const e = active();
    e.playerUC.addXp(5); e.playerUC.addXp(5);
    assert.equal(L.ledgerTotal(e.ledger()), 2450);
    assert.equal(e.ledger().events.filter((x) => x.source === 'unkeyed').length, 2);
  });

  test('falha ao gravar o livro-razão: nada concedido, sched_v2 intocado', () => {
    const e = active();
    const text = e.ledgerText; const sched = JSON.stringify(e.schedData);
    e.ledgerFailAll = true;
    const r = e.playerUC.addXp(15, claim('water', '2026-11-16'));
    assert.equal(r.saved, false);
    assert.equal(e.ledgerText, text);
    assert.equal(JSON.stringify(e.schedData), sched);
    assert.deepEqual(e.shown(), { level: 7, xp: 340 });
  });

  test('falha ao gravar a cópia: o livro-razão volta ao anterior (os dois ficam iguais)', () => {
    const e = active();
    const text = e.ledgerText;
    e.stateFailAll = true;
    const r = e.playerUC.addXp(15, claim('water', '2026-11-16'));
    assert.equal(r.saved, false);
    assert.equal(e.ledgerText, text, 'evento desfeito');
    assert.deepEqual(e.shown(), { level: 7, xp: 340 });
    e.stateFailAll = false;
    assert.equal(e.playerUC.addXp(15, claim('water', '2026-11-16')).gained, 15, 'refazer paga uma vez');
  });

  test('cópia e volta do livro-razão falham: o evento fica, a cópia é corrigida no boot e refazer não paga de novo', () => {
    const e = active();
    e.stateFailAll = true;
    e.failLedger.add(e.ledgerSaves + 2);                 // a gravação do evento passa; a volta falha
    const r = e.playerUC.addXp(15, claim('water', '2026-11-16'));
    assert.equal(r.saved, false);
    assert.ok(e.notes.some((n) => /ficou registrado no livro-razão/.test(n.m)));
    assert.equal(L.ledgerTotal(e.ledger()), 2455, 'o livro-razão (fonte de verdade) tem o evento');
    assert.deepEqual(e.schedData.player, ANA, 'cópia atrasada');
    e.stateFailAll = false;
    const st = e.reboot();
    assert.equal(st.mode, 'active');
    assert.equal(st.copyBehind, true);
    assert.deepEqual(e.schedData.player, { ...ANA, xp: 355 }, 'cópia corrigida a partir do livro-razão');
    assert.equal(e.playerUC.addXp(15, claim('water', '2026-11-16')).gained, 0, 'mesma chave: XP uma vez só');
  });

  test('livro-razão e modo antigo dão o mesmo nível para a mesma sequência de ganhos', () => {
    const r = rng(7);
    const gains = Array.from({ length: 200 }, () => 1 + Math.floor(r() * 120));
    const legacy = env(); legacy.ledgerUC.boot();
    const led = active();
    gains.forEach((g, i) => { legacy.playerUC.addXp(g, claim('water', `k${i}`, g)); led.playerUC.addXp(g, claim('water', `k${i}`, g)); });
    assert.deepEqual(led.shown(), legacy.shown());
    assert.deepEqual(led.schedData.player, legacy.schedData.player);
  });

  // ── Falhas na migração ─────────────────────────────────────────────────────
  test('migração: livro-razão não grava → nada muda e a prévia continua pendente', () => {
    const e = env({ player: { ...ANA, xp: -30 } });
    e.ledgerUC.boot();
    e.ledgerFailAll = true;
    assert.deepEqual(e.migrate({ acknowledged: true }), { ok: false, reason: 'save' });
    assert.equal(e.ledgerText, null);
    assert.equal(e.stateSaves, 0);
    assert.equal(e.ledgerUC.isActive(), false);
  });

  test('migração: cópia não grava → o livro-razão recém-criado é removido; nada muda', () => {
    const e = env({ player: { ...ANA, xp: -30 } });
    e.ledgerUC.boot();
    e.stateFailAll = true;
    assert.deepEqual(e.migrate({ acknowledged: true }), { ok: false, reason: 'save', inconsistent: false });
    assert.equal(e.ledgerText, null);
    assert.deepEqual(e.schedData.player, { ...ANA, xp: -30 });
    assert.equal(e.ledgerUC.getStatus().mode, 'pending');
  });

  test('migração: cópia e remoção falham → no boot a diferença volta para a prévia, sem perder XP', () => {
    const e = env({ player: { ...ANA, xp: -30 } });
    e.ledgerUC.boot();
    e.stateFailAll = true; e.failRemove = true;
    assert.deepEqual(e.migrate({ acknowledged: true }), { ok: false, reason: 'save', inconsistent: true });
    e.stateFailAll = false;
    assert.deepEqual(e.reboot(), { mode: 'pending', kind: 'reconcile' });
    const plan = e.ledgerUC.preview();
    assert.equal(plan.delta, 0, 'a mesma regra leva ao mesmo total');
    assert.deepEqual(e.ledgerUC.confirm({ fingerprint: plan.fingerprint, acknowledged: true }), { ok: true, result: { level: 7, xp: 0 } });
    assert.equal(e.ledgerUC.isActive(), true);
  });

  // ── Reconciliação (versão anterior do app, edição por fora) ────────────────
  test('cópia alterada por fora: fica pendente, o XP segue no modo antigo e nada é sobrescrito', () => {
    const e = active();
    e.schedData.player.xp = 390;                         // versão anterior do app concedeu +50
    const text = e.ledgerText;
    assert.deepEqual(e.reboot(), { mode: 'pending', kind: 'reconcile' });
    assert.deepEqual(e.shown(), { level: 7, xp: 390 }, 'mostra o gravado, como antes');
    e.playerUC.addXp(10, claim('water', '2026-11-16', 10));
    assert.equal(e.schedData.player.xp, 400);
    assert.equal(e.ledgerText, text, 'livro-razão intocado');
  });

  test('reconciliação: "usar o gravado" cria um ajuste com a diferença; "manter" regrava a cópia; ambos exigem marcação', () => {
    const a = active();
    a.schedData.player.xp = 390; a.reboot();
    const plan = a.ledgerUC.preview();
    assert.equal(plan.kind, 'reconcile');
    assert.deepEqual(plan.ledger, { level: 7, xp: 340 });
    assert.equal(plan.delta, 50);
    assert.equal(plan.requiresAck, true);
    assert.deepEqual(a.ledgerUC.confirm({ fingerprint: plan.fingerprint }), { ok: false, reason: 'ack' });
    assert.equal(a.ledgerUC.confirm({ fingerprint: plan.fingerprint, acknowledged: true }).ok, true);
    const ev2 = a.ledger().events.at(-1);
    assert.deepEqual([ev2.source, ev2.amount], ['reconcile', 50]);
    assert.equal(a.ledger().migrations.length, 2);
    assert.equal(a.reboot().mode, 'active');

    const k = active();
    k.schedData.player.xp = 390; k.reboot();
    const plan2 = k.ledgerUC.preview();
    const events = k.ledger().events.length;
    assert.deepEqual(k.ledgerUC.confirm({ fingerprint: plan2.fingerprint, choice: 'keep', acknowledged: true }), { ok: true, result: { level: 7, xp: 340 } });
    assert.equal(k.ledger().events.length, events, 'manter não cria evento');
    assert.equal(k.ledger().migrations.at(-1).choice, 'keep');
    assert.equal(k.ledger().migrations.at(-1).original.xp, 390, 'o valor descartado fica registrado');
    assert.equal(k.schedData.player.xp, 340);
  });

  test('reconciliação para baixo (cópia reduzida por fora) gera ajuste negativo explícito', () => {
    const e = active();
    e.schedData.player.xp = 300; e.reboot();
    const plan = e.ledgerUC.preview();
    assert.equal(plan.delta, -40);
    assert.equal(e.ledgerUC.confirm({ fingerprint: plan.fingerprint, acknowledged: true }).ok, true);
    assert.equal(L.ledgerTotal(e.ledger()), 2400);
    assert.equal(L.parseLedger(e.ledgerText).ok, true);
  });

  // ── Dados ilegíveis ────────────────────────────────────────────────────────
  test('livro-razão ilegível: bloqueado, modo antigo, e o texto nunca é regravado', () => {
    const e = env({ ledgerText: '{quebrado' });
    assert.deepEqual(e.ledgerUC.boot(), { mode: 'blocked', reason: 'ledger_unreadable', detail: 'json' });
    e.playerUC.addXp(15, claim('water', '2026-11-16'));
    assert.equal(e.schedData.player.xp, 355, 'XP continua pelo caminho antigo');
    assert.equal(e.ledgerUC.preview(), null);
    assert.equal(e.ledgerText, '{quebrado');
    assert.equal(e.ledgerSaves, 0);
  });

  test('sched_v2 ilegível: migração indisponível (não sobrescreve o jogador nem os dados antigos)', () => {
    const e = env();
    e.ledgerUC = makeXpLedgerUseCases({
      ledgerRepository: e.ledgerRepo, stateRepository: e.stateRepo, readStateText: () => ({ ok: true, text: '{quebrado' }),
      getState: () => e.state, setState: (n) => { e.state = n; }, readPaidSources: () => e.paid, notifier: e.notifier, newId: () => 'x',
    });
    assert.deepEqual(e.ledgerUC.boot(), { mode: 'blocked', reason: 'state_unreadable' });
    assert.equal(e.ledgerUC.preview(), null);
    assert.equal(e.ledgerSaves, 0);
  });

  test('livro-razão corrompido depois do boot: concessão recusada com aviso, nada gravado', () => {
    const e = active();
    e.ledgerText = '{quebrado';
    const sched = JSON.stringify(e.schedData);
    const r = e.playerUC.addXp(15, claim('water', '2026-11-16'));
    assert.equal(r.saved, false);
    assert.equal(JSON.stringify(e.schedData), sched);
    assert.ok(e.notes.some((n) => /não pôde ser lido/.test(n.m)));
  });

  // ── Integração com hábitos e livros ────────────────────────────────────────
  const today = fmtD(new Date());
  function habitRepo(initial = null) {
    const r = { data: clone(initial), fail: false };
    r.load = () => clone(r.data);
    r.save = (d) => { if (r.fail) return false; r.data = clone(d); return true; };
    return r;
  }

  test('hábito: progresso gera um evento por pacote; resgate gera a chave do dia', () => {
    const e = active();
    const repo = habitRepo();
    const water = makeHabitUseCases({ repository: repo, config: HABIT_CONFIGS.water, playerUC: e.playerUC, notifier: e.notifier });
    const unit = HABIT_CONFIGS.water.xpUnitSize;
    water.addAmount(unit * 2);
    const progress = e.ledger().events.filter((x) => x.source === 'habit_progress').map((x) => x.key);
    assert.deepEqual(progress, [L.xpKeys.habitProgress('water', today, 1), L.xpKeys.habitProgress('water', today, 2)]);
    water.addAmount(HABIT_CONFIGS.water.goalAmount);
    const r = water.claimReward();
    assert.equal(r.success, true);
    assert.equal(e.ledger().events.at(-1).key, L.xpKeys.habitClaim('water', today));
    assert.equal(L.ledgerTotal(e.ledger()) - 2440, L.toTotal(e.shown()) - 2440);
  });

  test('hábito: resgate refeito depois de restaurar dados antigos não paga de novo (e avisa)', () => {
    const e = active();
    const repo = habitRepo();
    const water = makeHabitUseCases({ repository: repo, config: HABIT_CONFIGS.water, playerUC: e.playerUC, notifier: e.notifier });
    water.addAmount(HABIT_CONFIGS.water.goalAmount);
    const beforeClaim = clone(repo.data);
    water.claimReward();
    const total = L.ledgerTotal(e.ledger());
    repo.data = beforeClaim;                             // dados do hábito voltaram a antes do resgate
    const again = water.claimReward();
    assert.equal(again.success, true);
    assert.equal(again.xp, 0);
    assert.equal(L.ledgerTotal(e.ledger()), total);
    assert.match(e.notes.at(-1).m, /já tinha sido recebido/);
  });

  test('hábito: falha do livro-razão desfaz o resgate (compensação) e a recompensa continua disponível', () => {
    const e = active();
    const repo = habitRepo();
    const water = makeHabitUseCases({ repository: repo, config: HABIT_CONFIGS.water, playerUC: e.playerUC, notifier: e.notifier });
    water.addAmount(HABIT_CONFIGS.water.goalAmount);
    const before = clone(repo.data);
    const total = L.ledgerTotal(e.ledger());
    e.ledgerFailAll = true;
    const r = water.claimReward();
    assert.equal(r.success, false);
    assert.equal(r.saved, false);
    assert.deepEqual(repo.data.claimedDate, before.claimedDate, 'resgate desfeito');
    assert.equal(L.ledgerTotal(e.ledger()), total);
    e.ledgerFailAll = false;
    assert.equal(water.claimReward().success, true);
  });

  test('Academia de dia passado (claimForDate) usa a chave do dia da sessão', () => {
    const e = active();
    const repo = habitRepo();
    const acad = makeHabitUseCases({ repository: repo, config: HABIT_CONFIGS.academia, playerUC: e.playerUC, notifier: e.notifier });
    const d = new Date(); d.setDate(d.getDate() - 1);
    const yesterday = fmtD(d);
    assert.equal(acad.claimForDate(yesterday).success, true);
    assert.equal(e.ledger().events.at(-1).key, L.xpKeys.habitClaim('academia', yesterday));
  });

  test('livro: bônus com chave permanente; reconcluir depois de perder a marca não paga de novo', () => {
    const e = active();
    const repo = habitRepo({ books: [{ id: '30', title: 'Duna', totalPages: 10, pagesRead: 0, status: 'reading' }] });
    const books = makeBookUseCases({ repository: repo, playerUC: e.playerUC, notifier: e.notifier });
    assert.equal(books.addPages('30', 10).bonusAwarded, true);
    assert.equal(e.ledger().events.at(-1).key, 'book:30:completion');
    const total = L.ledgerTotal(e.ledger());
    repo.data.books[0] = { ...repo.data.books[0], status: 'reading', pagesRead: 0, xpBonusClaimed: false };   // dado restaurado/alterado
    books.addPages('30', 10);
    assert.equal(L.ledgerTotal(e.ledger()), total);
    assert.match(e.notes.at(-1).m, /já tinha sido recebido/);
  });

  test('marcadores da migração bloqueiam pagar de novo o que já estava no XP antigo', () => {
    const paid = { habits: [{ id: 'water', data: { completedDates: [today], progressCheckpointDate: today, progressCheckpoint: 4 } }], books: [{ id: '30', xpBonusClaimed: true }] };
    const e = active({ paid });
    const total = L.ledgerTotal(e.ledger());
    assert.equal(e.playerUC.addXp(15, claim('water', today)).gained, 0);
    assert.equal(e.playerUC.addXp(100, [{ key: 'book:30:completion', amount: 100, source: 'book_completion' }]).gained, 0);
    assert.equal(e.playerUC.addXp(5, [{ key: L.xpKeys.habitProgress('water', today, 4), amount: 5, source: 'habit_progress' }]).gained, 0);
    assert.equal(e.playerUC.addXp(5, [{ key: L.xpKeys.habitProgress('water', today, 5), amount: 5, source: 'habit_progress' }]).gained, 5);
    assert.equal(L.ledgerTotal(e.ledger()), total + 5);
  });

  test('preservação: depois de migrar e ganhar XP, sched_v2 mantém nome, classe e campos antigos', () => {
    const e = active();
    e.playerUC.addXp(15, claim('water', today));
    e.playerUC.setName('Bia');
    assert.deepEqual(e.schedData.tasks, LEGACY.tasks);
    assert.deepEqual(e.schedData.completions, LEGACY.completions);
    assert.equal(e.schedData.schedGenerated, true);
    assert.deepEqual(e.schedData.player, { ...ANA, name: 'Bia', xp: 355 });
    assert.deepEqual(e.ledger().migrations[0].original, ANA);
  });
}

// ── Etapa 6: ofensiva calculada a partir dos dias concluídos (D4) ───────────
console.log('\n[Etapa 6 — ofensiva derivada de completedDates, gravado como piso]');
{
  const S = await import('../domain/services/habitStreakCalculator.js');
  const { calcXpReward } = await import('../domain/services/xpCalculator.js');
  const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
  const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const days = (end, n) => Array.from({ length: n }, (_, i) => S.shiftDate(end, -(n - 1 - i)));   // n dias seguidos terminando em end

  // ── Datas de calendário ────────────────────────────────────────────────────
  test('shiftDate: virada de mês e de ano, anos bissextos, sem depender de fuso', () => {
    assert.equal(S.shiftDate('2026-12-31', 1), '2027-01-01');
    assert.equal(S.shiftDate('2027-01-01', -1), '2026-12-31');
    assert.equal(S.shiftDate('2026-01-31', 1), '2026-02-01');
    assert.equal(S.shiftDate('2026-02-28', 1), '2026-03-01');
    assert.equal(S.shiftDate('2024-02-28', 1), '2024-02-29');
    assert.equal(S.shiftDate('2000-02-28', 1), '2000-02-29');
    assert.equal(S.shiftDate('1900-02-28', 1), '1900-03-01');
    assert.equal(S.shiftDate('2026-03-01', -1), '2026-02-28');
    assert.equal(S.shiftDate('2026-11-16', 0), '2026-11-16');
    let d = '2020-01-01';
    for (let i = 0; i < 4000; i++) { const n = S.shiftDate(d, 1); assert.equal(S.shiftDate(n, -1), d); assert.ok(n > d); d = n; }
  });

  test('shiftDate dá o mesmo dia seguinte que o fmtD(setDate) local em 11 anos de datas (fuso deste processo)', () => {
    let d = '2020-01-01';
    for (let i = 0; i < 4018; i++) {
      const local = new Date(d + 'T12:00:00'); local.setDate(local.getDate() + 1);
      assert.equal(S.shiftDate(d, 1), fmtD(local), d);
      d = S.shiftDate(d, 1);
    }
  });

  test('isCalendarDate recusa datas que não existem e formatos fora do padrão', () => {
    for (const ok of ['2026-11-16', '2024-02-29', '2026-12-31']) assert.equal(S.isCalendarDate(ok), true, ok);
    for (const bad of ['2026-02-29', '2026-02-30', '2026-13-01', '2026-00-10', '2026-1-5', '16/11/2026', '', null, 20261116, undefined, '2026-11-16T00:00']) {
      assert.equal(S.isCalendarDate(bad), false, String(bad));
    }
  });

  test('dias com evidência: repetidos contam uma vez; futuros e inválidos ficam fora; resultado ordenado', () => {
    const got = S.evidencedDays(['2026-11-15', '2026-11-13', '2026-11-15', '2026-11-17', '2026-02-30', null, 5, '2026-11-16'], '2026-11-16');
    assert.deepEqual(got, ['2026-11-13', '2026-11-15', '2026-11-16']);
    assert.deepEqual(S.evidencedDays(null, '2026-11-16'), []);
    assert.deepEqual(S.evidencedDays('2026-11-16', '2026-11-16'), []);
  });

  test('maior sequência: lacunas quebram; atravessa mês, ano e 29/02', () => {
    assert.equal(S.longestRun([]), 0);
    assert.equal(S.longestRun(['2026-11-10']), 1);
    assert.equal(S.longestRun(['2026-11-10', '2026-11-11', '2026-11-13', '2026-11-14', '2026-11-15']), 3);
    assert.equal(S.longestRun(days('2026-02-02', 5)), 5, 'virada de mês');
    assert.equal(S.longestRun(days('2027-01-02', 4)), 4, 'virada de ano');
    assert.equal(S.longestRun(['2024-02-28', '2024-02-29', '2024-03-01']), 3, 'ano bissexto');
    assert.equal(S.longestRun(['2026-02-28', '2026-03-01']), 2, 'fevereiro sem dia 29');
  });

  test('consecutiveRunEndingAt: aceita lista ou Set; data final inválida → 0', () => {
    assert.equal(S.consecutiveRunEndingAt(days('2026-11-15', 3), '2026-11-15'), 3);
    assert.equal(S.consecutiveRunEndingAt(new Set(days('2026-11-15', 3)), '2026-11-15'), 3);
    assert.equal(S.consecutiveRunEndingAt(days('2026-11-15', 3), '2026-11-16'), 0);
    assert.equal(S.consecutiveRunEndingAt(['2026-02-30'], '2026-02-30'), 0);
  });

  // ── Fórmula ────────────────────────────────────────────────────────────────
  const T = '2026-11-16';
  const habit = (extra) => ({ streak: 0, bestStreak: 0, lastCompletedDate: null, completedDates: [], ...extra });

  test('sequência contínua terminando hoje ou ontem conta; terminando anteontem zera (o recorde fica)', () => {
    assert.equal(S.deriveStreak(habit({ completedDates: days(T, 5), lastCompletedDate: T }), T).streak, 5);
    assert.equal(S.deriveStreak(habit({ completedDates: days('2026-11-15', 5), lastCompletedDate: '2026-11-15' }), T).streak, 5);
    const old = S.deriveStreak(habit({ completedDates: days('2026-11-14', 5), lastCompletedDate: '2026-11-14' }), T);
    assert.equal(old.streak, 0);
    assert.equal(old.bestStreak, 5);
  });

  test('dia ausente quebra a sequência; repetidos não inflam', () => {
    const gap = S.deriveStreak(habit({ completedDates: ['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-14', '2026-11-15'], lastCompletedDate: '2026-11-15' }), T);
    assert.equal(gap.computedStreak, 2);
    assert.equal(gap.computedBest, 3);
    const dup = S.deriveStreak(habit({ completedDates: ['2026-11-15', '2026-11-15', '2026-11-14', '2026-11-15'], lastCompletedDate: '2026-11-15' }), T);
    assert.equal(dup.computedStreak, 2);
  });

  test('datas futuras não contam (nunca se inventa um dia concluído)', () => {
    const r = S.deriveStreak(habit({ completedDates: ['2026-11-15', '2026-11-17', '2026-11-18'] }), T);
    assert.equal(r.computedStreak, 1);
    assert.equal(r.computedBest, 1);
    const onlyFuture = S.deriveStreak(habit({ completedDates: ['2026-11-20'] }), T);
    assert.equal(onlyFuture.streak, 0);
    assert.equal(onlyFuture.bestStreak, 0);
  });

  test('histórico antigo: ofensiva e recorde gravados sem os dias registrados são piso, com a divergência apontada', () => {
    const r = S.deriveStreak(habit({ streak: 10, bestStreak: 30, lastCompletedDate: '2026-11-15', completedDates: days('2026-11-15', 3) }), T);
    assert.equal(r.streak, 10, 'não mostra menos do que mostrava');
    assert.equal(r.bestStreak, 30);
    assert.equal(r.computedStreak, 3);
    assert.deepEqual(r.diverged, ['streak']);
    const noDates = S.deriveStreak(habit({ streak: 7, bestStreak: 7, lastCompletedDate: T }), T);
    assert.equal(noDates.streak, 7, 'sem completedDates (formato antigo) vale o gravado');
  });

  test('piso vencido zera como sempre (checkStreakReset); dias registrados maiores prevalecem', () => {
    const expired = S.deriveStreak(habit({ streak: 10, bestStreak: 12, lastCompletedDate: '2026-11-01', completedDates: ['2026-11-01'] }), T);
    assert.equal(expired.streak, 0);
    assert.equal(expired.bestStreak, 12);
    const higher = S.deriveStreak(habit({ streak: 2, bestStreak: 2, lastCompletedDate: '2026-11-15', completedDates: days('2026-11-15', 6) }), T);
    assert.equal(higher.streak, 6, 'evidência de 6 dias seguidos prevalece sobre o contador 2');
    assert.equal(higher.bestStreak, 6);
    assert.deepEqual(higher.diverged, ['streak', 'bestStreak']);
  });

  test('valores gravados inválidos valem 0; dado vazio dá 0/0', () => {
    for (const v of ['5', -3, 2.5, NaN, null, {}]) {
      const r = S.deriveStreak(habit({ streak: v, bestStreak: v, lastCompletedDate: '2026-11-15', completedDates: ['2026-11-15'] }), T);
      assert.equal(r.streak, 1, String(v));
      assert.equal(r.bestStreak, 1);
    }
    assert.deepEqual(S.deriveStreak({}, T).streak, 0);
    assert.deepEqual(S.deriveStreak(undefined, T).bestStreak, 0);
  });

  test('ofensiva gravada com lastCompletedDate futuro continua como antes (piso), sem contar o dia futuro', () => {
    const r = S.deriveStreak(habit({ streak: 3, bestStreak: 3, lastCompletedDate: '2026-11-17', completedDates: ['2026-11-15', '2026-11-16', '2026-11-17'] }), T);
    assert.equal(r.computedStreak, 2);
    assert.equal(r.streak, 3, 'o app antigo mostrava 3');
  });

  test('perfil completo das fixtures: os quatro hábitos dão exatamente os valores gravados, sem divergência', () => {
    const p = fullProfile();
    for (const key of ['habit_water_v1', 'habit_leitura_v1', 'habit_academia_v1', 'habit_creatina_v1']) {
      const data = p[key];
      const r = S.deriveStreak(data, T);
      const old = S.checkStreakReset(data, T);
      assert.equal(r.streak, old.streak, key);
      assert.equal(r.bestStreak, old.bestStreak, key);
      assert.deepEqual(r.diverged, [], key);
    }
  });

  test('equivalência: 300 históricos simulados pelo resgate antigo dão a mesma ofensiva e o mesmo recorde, dia após dia', () => {
    const r = rng(6);
    for (let h = 0; h < 300; h++) {
      let data = habit({});
      let day = S.shiftDate('2025-01-01', Math.floor(r() * 300));
      const p = 0.4 + r() * 0.55;
      for (let i = 0; i < 120; i++) {
        data = S.checkStreakReset(data, day);
        const derived = S.deriveStreak(data, day);
        assert.equal(derived.streak, data.streak ?? 0, `histórico ${h}, dia ${day}`);
        assert.equal(derived.bestStreak, data.bestStreak, `histórico ${h}, dia ${day}`);
        assert.deepEqual(derived.diverged, []);
        if (r() < p) {                                   // claimReward antigo
          const streak = (data.streak ?? 0) + 1;
          data = { ...data, streak, bestStreak: Math.max(streak, data.bestStreak), lastCompletedDate: day, claimedDate: day, completedDates: [...data.completedDates, day] };
        }
        day = S.shiftDate(day, 1);
      }
    }
  });

  test('applyDerivedStreak devolve o mesmo objeto quando nada muda (nenhuma cópia, nenhuma gravação)', () => {
    const data = habit({ streak: 2, bestStreak: 4, lastCompletedDate: '2026-11-15', completedDates: days('2026-11-15', 2) });
    assert.equal(S.applyDerivedStreak(data, T), data);
    const changed = S.applyDerivedStreak({ ...data, streak: 1 }, T);
    assert.equal(changed.streak, 2);
  });

  test('fuso e horário de verão: mesma resposta com o processo em fusos diferentes, incluindo dias de 23h e 25h', () => {
    const original = process.env.TZ;
    const cases = [
      ['America/Sao_Paulo', '2018-11-05', days('2018-11-05', 4)],   // 04/11/2018: meia-noite não existiu
      ['America/New_York',  '2026-03-09', days('2026-03-09', 4)],   // 08/03/2026: dia de 23h
      ['America/New_York',  '2026-11-02', days('2026-11-02', 4)],   // 01/11/2026: dia de 25h
      ['America/Havana',    '2026-03-09', days('2026-03-09', 4)],
      ['Asia/Tokyo',        '2027-01-01', days('2027-01-01', 4)],
      ['UTC',               '2024-03-01', days('2024-03-01', 4)],
    ];
    try {
      for (const [tz, today, dates] of cases) {
        process.env.TZ = tz;
        const r = S.deriveStreak(habit({ completedDates: dates, lastCompletedDate: today }), today);
        assert.equal(r.streak, 4, `${tz} ${today}`);
        assert.equal(S.consecutiveRunEndingAt(dates, today), 4);
        assert.equal(S.checkStreakReset(habit({ streak: 4, lastCompletedDate: S.shiftDate(today, -1) }), today).streak, 4, `${tz}: ontem é ontem`);
      }
    } finally {
      if (original === undefined) delete process.env.TZ; else process.env.TZ = original;
    }
  });

  // ── Integração com os quatro hábitos ───────────────────────────────────────
  const today = fmtD(new Date());
  const yest = S.shiftDate(today, -1);
  function repoOf(initial) {
    const r = { data: clone(initial), saves: 0 };
    r.load = () => clone(r.data);
    r.save = (d) => { r.saves++; r.data = clone(d); return true; };
    return r;
  }
  const gains = [];
  const fakePlayer = { addXp: (n) => { gains.push(n); return { gained: n, didLevelUp: false, newLevel: 1, saved: true }; } };
  const notifier = { notify: () => {} };
  const ucFor = (cfg, repo) => makeHabitUseCases({ repository: repo, config: cfg, playerUC: fakePlayer, notifier });
  function reachGoal(uc, cfg) { uc.addAmount(uc.getData().goalAmount ?? cfg.goalAmount); }

  for (const cfg of Object.values(HABIT_CONFIGS)) {
    test(`${cfg.id}: getData deriva a ofensiva sem gravar; o resgate de hoje soma 1 e o XP usa a mesma fórmula`, () => {
      const repo = repoOf({ streak: 3, bestStreak: 5, lastCompletedDate: yest, claimedDate: yest, completedDates: days(yest, 3), logs: [], settings: { enabled: true } });
      const uc = ucFor(cfg, repo);
      const d = uc.getData();
      assert.equal(d.streak, 3);
      assert.equal(d.bestStreak, 5);
      assert.deepEqual(d.streakAudit.diverged, []);
      assert.equal(repo.saves, 0, 'ler não grava');
      reachGoal(uc, cfg);
      gains.length = 0;
      const r = uc.claimReward();
      assert.equal(r.success, true);
      assert.equal(repo.data.streak, 4);
      assert.equal(repo.data.bestStreak, 5);
      assert.deepEqual(repo.data.completedDates, [...days(yest, 3), today]);
      assert.deepEqual(gains, [calcXpReward(4, cfg)], 'XP do resgate: calcXpReward(ofensiva nova), regra inalterada');
      assert.equal(uc.getData().streak, 4);
    });
  }

  test('histórico antigo no resgate: piso 10 vira 11, como no app antigo', () => {
    const cfg = HABIT_CONFIGS.creatina;
    const repo = repoOf({ streak: 10, bestStreak: 10, lastCompletedDate: yest, claimedDate: yest, completedDates: [yest], logs: [] });
    const uc = ucFor(cfg, repo);
    reachGoal(uc, cfg);
    uc.claimReward();
    assert.equal(repo.data.streak, 11);
    assert.equal(repo.data.bestStreak, 11);
  });

  test('hoje já em completedDates sem o resgate gravado: o resgate não conta o dia duas vezes', () => {
    const cfg = HABIT_CONFIGS.water;
    const repo = repoOf({ streak: 0, bestStreak: 0, lastCompletedDate: today, claimedDate: null, completedDates: [yest, today], logs: [] });
    const uc = ucFor(cfg, repo);
    reachGoal(uc, cfg);
    assert.equal(uc.getData().streak, 2);
    uc.claimReward();
    assert.equal(repo.data.streak, 2);
    assert.deepEqual(repo.data.completedDates, [yest, today]);
  });

  test('gravação seguinte leva a ofensiva derivada ao disco, sem nunca baixar o recorde', () => {
    const cfg = HABIT_CONFIGS.leitura;
    const repo = repoOf({ streak: 1, bestStreak: 9, lastCompletedDate: yest, claimedDate: yest, completedDates: days(yest, 4), logs: [] });
    const uc = ucFor(cfg, repo);
    uc.addAmount(1);
    assert.equal(repo.data.streak, 4, 'evidência de 4 dias');
    assert.equal(repo.data.bestStreak, 9, 'recorde gravado mantido');
  });

  test('Academia pela data da sessão: dia passado que fecha o buraco junta a sequência; dia isolado não mexe na atual', () => {
    const cfg = HABIT_CONFIGS.academia;
    const d2 = S.shiftDate(today, -2), d3 = S.shiftDate(today, -3), d6 = S.shiftDate(today, -6);
    const repo = repoOf({ streak: 0, bestStreak: 2, lastCompletedDate: d2, claimedDate: d2, completedDates: [d3, d2], logs: [] });
    const uc = ucFor(cfg, repo);
    assert.equal(uc.getData().streak, 0, 'anteontem: ofensiva vencida');
    assert.equal(uc.claimForDate(yest).success, true);
    assert.equal(repo.data.streak, 3);
    assert.equal(uc.getData().streak, 3, 'derivado igual ao gravado');
    assert.deepEqual(uc.getData().streakAudit.diverged, []);
    assert.equal(uc.claimForDate(d6).success, true);
    assert.equal(uc.getData().streak, 3, 'dia isolado no passado não altera a atual');
    assert.equal(uc.getData().bestStreak, 3);
    assert.equal(uc.claimForDate(yest).success, false, 'o mesmo dia não conta de novo');
  });
}

// ── Etapa 7: espaços de nomes do armazenamento (Regra #26) ──────────────────
console.log('\n[Etapa 7 — espaços de nomes: local × conta (Regra #26)]');
{
  const S = await import('../domain/services/storageScope.js');
  const driven = await import('../adapters/driven/index.js');
  const { BACKUP_KEYS } = await import('../domain/services/backupBuilder.js');
  const fs = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const A = '3f2a9c1e-0b7d-4e55-9a1f-2c4d6e8f0a1b';
  const B = 'conta-b';
  const DATA_KEYS = BACKUP_KEYS.filter(k => !S.DEVICE_KEYS.includes(k));

  /** localStorage falso com registro de cada acesso; setItem lança para `failing`. */
  function fakeLs(seed = {}, failing = new Set()) {
    const store = { ...seed }; const log = [];
    const api = {
      getItem: k => { log.push(['get', k]); return k in store ? store[k] : null; },
      setItem: (k, v) => { log.push(['set', k]); if (failing.has(k)) throw new Error('QuotaExceededError'); store[k] = String(v); },
      removeItem: k => { log.push(['remove', k]); delete store[k]; },
    };
    return { store, log, api };
  }
  function withLs(fake, fn) {
    const original = globalThis.localStorage;
    globalThis.localStorage = fake.api;
    try { return fn(); } finally { globalThis.localStorage = original; }
  }
  const keyForOf = scope => k => S.scopedKey(scope, k);
  const ACC_A = S.resolveScope({ enabled: true, read: () => ({ accountId: A }) });
  const ACC_B = S.resolveScope({ enabled: true, read: () => ({ accountId: B }) });

  test('modo local: toda chave do app resolve para ela mesma (as chaves de hoje)', () => {
    for (const k of BACKUP_KEYS) assert.equal(S.scopedKey(S.LOCAL_SCOPE, k), k);
  });

  test('modo conta: toda chave de dados ganha acct:<id>:; chaves do aparelho ficam iguais', () => {
    for (const k of DATA_KEYS) assert.equal(S.scopedKey(ACC_A, k), `acct:${A}:${k}`);
    for (const k of S.DEVICE_KEYS) assert.equal(S.scopedKey(ACC_A, k), k);
    assert.deepEqual([...S.DEVICE_KEYS], ['tf_owner', 'theme', 'tf_auth_v1', 'tf_auth_pkce_v1']);   // Etapa 10: sessão de login e segredo PKCE são do aparelho
  });

  test('escopo bloqueado, desconhecido ou ausente: nenhuma chave é resolvida (lança)', () => {
    for (const scope of [{ mode: 'blocked', reason: 'x' }, { mode: 'outro' }, null, undefined, { mode: 'account', accountId: 'a:b' }]) {
      for (const k of ['sched_v2', 'theme']) assert.throws(() => S.scopedKey(scope, k));
    }
    assert.throws(() => S.scopedKey(S.LOCAL_SCOPE, ''));
    assert.throws(() => S.scopedKey(S.LOCAL_SCOPE, 7));
  });

  test('id de conta: aceita UUID e [A-Za-z0-9_-]{1,64}; recusa vazio, dois-pontos, espaço, acento, longo e não texto', () => {
    for (const ok of [A, 'a', 'A_b-9', 'x'.repeat(64)]) assert.equal(S.isValidAccountId(ok), true, ok);
    for (const bad of ['', 'x'.repeat(65), 'a:b', 'a b', '../x', 'á', 'a\n', null, undefined, 5, {}, ['a']]) {
      assert.equal(S.isValidAccountId(bad), false, String(bad));
      assert.throws(() => S.accountPrefix(bad));
    }
  });

  test('isolamento (2000 pares aleatórios): a chave de uma conta nunca coincide com a de outra, com a local ou com a do aparelho', () => {
    const chars = 'abcAB01_-';
    const rid = () => Array.from({ length: 1 + Math.floor(Math.random() * 6) }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    const localKeys = new Set(BACKUP_KEYS);
    for (let i = 0; i < 2000; i++) {
      const a = rid(); let b = rid(); if (a === b) b += 'x';
      for (const k of DATA_KEYS) {
        const ka = S.scopedKey({ mode: 'account', accountId: a }, k);
        for (const k2 of DATA_KEYS) assert.notEqual(ka, S.scopedKey({ mode: 'account', accountId: b }, k2));
        assert.equal(localKeys.has(ka), false);
        assert.deepEqual(S.classifyKey(ka), { mode: 'account', accountId: a, key: k });
      }
    }
    for (const k of DATA_KEYS) assert.deepEqual(S.classifyKey(k), { mode: 'local', key: k });
    for (const k of S.DEVICE_KEYS) assert.deepEqual(S.classifyKey(k), { mode: 'device', key: k });
    assert.deepEqual(S.classifyKey('acct::x'), { mode: 'local', key: 'acct::x' }, 'prefixo sem id válido não é de conta');
  });

  test('resolveScope: sem provedor ou sessão nula → local; id válido → conta; ilegível → bloqueado com o motivo', () => {
    assert.equal(S.resolveScope(undefined), S.LOCAL_SCOPE);
    assert.equal(S.resolveScope({ enabled: false, read: () => { throw new Error('não deve ler'); } }), S.LOCAL_SCOPE);
    assert.equal(S.resolveScope({ enabled: true, read: () => null }), S.LOCAL_SCOPE);
    assert.equal(S.resolveScope({ enabled: true, read: () => undefined }), S.LOCAL_SCOPE);
    assert.deepEqual(ACC_A, { mode: 'account', accountId: A });
    assert.ok(Object.isFrozen(ACC_A));
    const cases = [['texto', 'shape'], [5, 'shape'], [[{ accountId: A }], 'shape'], [{}, 'account_id'], [{ accountId: 'a:b' }, 'account_id'], [{ accountId: 9 }, 'account_id']];
    for (const [session, reason] of cases) assert.deepEqual(S.resolveScope({ enabled: true, read: () => session }), { mode: 'blocked', reason }, JSON.stringify(session));
    assert.deepEqual(S.resolveScope({ enabled: true, read: () => { throw new Error('x'); } }), { mode: 'blocked', reason: 'provider' });
  });

  test('createAuthSession: sem provedor injetado (app publicado) fica desligado, sem sessão; com provedor repassa sessão e avisos', () => {
    assert.equal(globalThis.__TEMPOFOCO_TEST_AUTH__, undefined);
    const off = driven.createAuthSession();
    assert.equal(off.enabled, false);
    assert.equal(off.read(), null);
    off.onChange(() => { throw new Error('nunca'); });
    assert.equal(S.resolveScope(off), S.LOCAL_SCOPE);
    assert.equal(driven.createAuthSession({}).enabled, false, 'provedor sem getSession não liga nada');
    const cbs = [];
    const on = driven.createAuthSession({ getSession: () => ({ accountId: B }), onChange: cb => cbs.push(cb) });
    on.onChange(() => 'ok');
    assert.equal(on.enabled, true);
    assert.deepEqual(S.resolveScope(on), { mode: 'account', accountId: B });
    assert.equal(cbs.length, 1);
  });

  const REPOS = [
    ['sched_v2',                 o => driven.createLocalStorageRepository(o),          { player: { level: 1, xp: 0 } }],
    ['habit_water_v1',           o => driven.createHabitRepository('habit_water_v1', o), { logs: [] }],
    ['biblioteca_v1',            o => driven.createBookRepository(o),                  { books: [] }],
    ['biblioteca_resenhas_v1',   o => driven.createReviewRepository(o),                { reviews: [] }],
    ['musculacao_exercicios_v1', o => driven.createExerciseRepository(o),              { custom: [] }],
    ['musculacao_fichas_v1',     o => driven.createWorkoutPlanRepository(o),           { plans: [] }],
    ['musculacao_sessoes_v1',    o => driven.createWorkoutSessionRepository(o),        { sessions: [] }],
    ['calendar_v1',              o => driven.createCalendarRepository(o),              [{ id: 'e1' }]],
    ['cardio_v1',                o => driven.createCardioRepository(o),                { version: 1, activities: [] }],
  ];

  for (const [key, make, sample] of REPOS) {
    test(`repositório ${key}: modo local grava e lê exatamente a chave de sempre (igual a sem escopo)`, () => {
      const plain = fakeLs(); const scoped = fakeLs();
      withLs(plain, () => make({}).save(sample));
      withLs(scoped, () => make({ keyFor: keyForOf(S.LOCAL_SCOPE) }).save(sample));
      assert.deepEqual(scoped.store, plain.store);
      assert.deepEqual(Object.keys(scoped.store), [key]);
    });

    test(`repositório ${key}: conta A grava só acct:A:, lê só a sua; conta B não vê A; o local fica intacto`, () => {
      const localText = JSON.stringify(sample) + ' ';
      const ls = fakeLs({ [key]: localText });
      withLs(ls, () => {
        assert.equal(make({ keyFor: keyForOf(ACC_A) }).save(sample), true);
        assert.deepEqual(make({ keyFor: keyForOf(ACC_A) }).load(), sample);
        const fromB = make({ keyFor: keyForOf(ACC_B) }).load();
        assert.ok(fromB === null || (Array.isArray(fromB) && fromB.length === 0), 'conta B começa vazia');
      });
      assert.equal(ls.store[key], localText, 'chave local byte a byte');
      assert.deepEqual(Object.keys(ls.store).sort(), [`acct:${A}:${key}`, key].sort());
      assert.deepEqual([...new Set(ls.log.map(([, k]) => k))].sort(), [`acct:${A}:${key}`, `acct:${B}:${key}`].sort(), 'a chave local nunca foi acessada');
    });

    test(`repositório ${key}: falha de gravação na conta avisa com a chave da conta e não desvia para a local`, () => {
      const calls = [];
      const ls = fakeLs({}, new Set([`acct:${A}:${key}`]));
      withLs(ls, () => assert.equal(make({ keyFor: keyForOf(ACC_A), onSaveError: k => calls.push(k) }).save(sample), false));
      assert.deepEqual(calls, [`acct:${A}:${key}`]);
      assert.deepEqual(ls.store, {});
    });

    test(`repositório ${key}: escopo bloqueado não lê nem grava nenhuma chave`, () => {
      const ls = fakeLs({ [key]: JSON.stringify(sample) });
      const blocked = keyForOf({ mode: 'blocked', reason: 'shape' });
      withLs(ls, () => {
        const r = make({ keyFor: blocked, onSaveError: () => {} });
        const got = r.load();
        assert.ok(got === null || (Array.isArray(got) && got.length === 0));
        assert.equal(r.save(sample), false);
      });
      assert.deepEqual(ls.log, []);
    });
  }

  test('livro-razão de XP: loadText/save/remove usam a chave da conta; o livro-razão local fica intacto', () => {
    const ls = fakeLs({ xp_ledger_v1: 'LOCAL' });
    withLs(ls, () => {
      const r = driven.createXpLedgerRepository({ keyFor: keyForOf(ACC_A) });
      assert.deepEqual(r.loadText(), { ok: true, text: null });
      assert.equal(r.save({ events: [] }), true);
      assert.deepEqual(r.loadText(), { ok: true, text: '{"events":[]}' });
      assert.equal(r.remove(), true);
    });
    assert.deepEqual(ls.store, { xp_ledger_v1: 'LOCAL' });
    assert.ok(ls.log.every(([, k]) => k === `acct:${A}:xp_ledger_v1`));
  });

  test('retrato do backup: indexado pela chave lógica, com o conteúdo da conta; nunca lê as chaves locais', () => {
    const ls = fakeLs({ sched_v2: 'L', [`acct:${A}:sched_v2`]: 'A', theme: 'dark' });
    const snap = withLs(ls, () => driven.readStorageSnapshot(['sched_v2', 'diary_v1', 'theme'], keyForOf(ACC_A)));
    assert.deepEqual(snap, { ok: true, raw: { sched_v2: 'A', diary_v1: null, theme: 'dark' } });
    assert.deepEqual(ls.log.map(([, k]) => k), [`acct:${A}:sched_v2`, `acct:${A}:diary_v1`, 'theme']);
    assert.deepEqual(withLs(ls, () => driven.readStorageSnapshot(['sched_v2'], keyForOf({ mode: 'blocked' }))), { ok: false });
    assert.deepEqual(withLs(fakeLs({ sched_v2: 'L' }), () => driven.readStorageSnapshot(['sched_v2'])), { ok: true, raw: { sched_v2: 'L' } }, 'sem escopo: como antes');
  });

  // ── Verificações estáticas do código do app ───────────────────────────────
  const APP_DIRS = ['shared', 'domain', 'application', 'adapters'];
  const appFiles = () => {
    const out = ['main.js'];
    const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = `${d}/${e.name}`; if (e.isDirectory()) walk(p); else if (p.endsWith('.js')) out.push(p); } };
    const root = fileURLToPath(new URL('..', import.meta.url));
    const cwd = process.cwd(); process.chdir(root);
    try { APP_DIRS.forEach(walk); return out.map(p => [p, fs.readFileSync(p, 'utf8')]); } finally { process.chdir(cwd); }
  };

  test('estático: todo acesso ao localStorage do app passa pela chave do escopo, exceto as chaves do aparelho', () => {
    const allowed = {
      'adapters/driven/tabOwnership.js': ['OWNER_KEY'],
      'main.js': ["'theme'"],
      'adapters/driven/localStorageSnapshot.js': ['keyFor ? keyFor(key) : key'],
      'adapters/driving/ui/diaryRenderer.js': ['_key()'],
    };
    // Primeiro argumento da chamada, com parênteses equilibrados.
    const firstArg = (src, from) => {
      let depth = 0, i = from;
      for (; i < src.length; i++) {
        const c = src[i];
        if (c === '(') depth++;
        else if (c === ')') { if (depth === 0) break; depth--; }
        else if (c === ',' && depth === 0) break;
      }
      return src.slice(from, i);
    };
    const problems = [];
    for (const [file, src] of appFiles()) {
      for (const m of src.matchAll(/localStorage\.(?:getItem|setItem|removeItem)\(/g)) {
        const arg = firstArg(src, m.index + m[0].length);
        const ok = (allowed[file] ?? (/Repository\.js$/.test(file) ? ['key()', 'k = key()'] : [])).includes(arg.trim());
        if (!ok) problems.push(`${file}: localStorage(${arg})`);
      }
    }
    assert.deepEqual(problems, []);
  });

  // Etapa 11b: import ESTÁTICO de um arquivo com rede (import … from, export …
  // from, import 'x' só pelo efeito), inclusive em várias linhas. `import()`
  // dinâmico não conta. (Antes da 11b a expressão tinha `froms+` sem a barra e
  // nunca encontrava nada.)
  const NET_FILES = ['supabaseAuth.js', 'supabaseSync.js'];
  const staticNetImports = (src) => {
    const found = [];
    const re = /(?:^|[;\s}])(?:import|export)\s*(?:[\w*${}\s,]+?\s*from\s*)?['"]([^'"]+)['"]/g;
    for (const m of src.matchAll(re)) if (NET_FILES.some((n) => m[1].endsWith(`/${n}`) || m[1] === n)) found.push(m[1]);
    return found;
  };

  test('estático (11b): a regra de import estático pega todas as formas e deixa passar o import() dinâmico', () => {
    const bad = [
      "import { createSupabaseSync } from './adapters/driven/supabaseSync.js';",
      "import {\n  createSupabaseAuth,\n  AUTH_KEY,\n} from \"./adapters/driven/supabaseAuth.js\";",
      "export { createSupabaseSync } from './supabaseSync.js';",
      "export * from './supabaseAuth.js';",
      "import './adapters/driven/supabaseSync.js';",
      "import * as net from '../driven/supabaseSync.js'",
      "import def, { x } from './supabaseSync.js'",
    ];
    for (const src of bad) assert.equal(staticNetImports(src).length, 1, src);
    const ok = [
      "const { createSupabaseSync } = await import('./adapters/driven/supabaseSync.js');",
      "const m = await import(\"./adapters/driven/supabaseAuth.js\");",
      "import { createLocalSyncSource } from './localSyncSource.js';",
      "import { SYNC_TABLES } from '../../domain/services/syncSchema.js';",
      "// importar supabaseSync.js só por import() dinâmico",
    ];
    for (const src of ok) assert.deepEqual(staticNetImports(src), [], src);
  });

  test('estático: só os adaptadores do Supabase usam rede, e nenhum é importado de forma estática (Etapas 10 e 11b)', () => {
    const NET = /\bfetch\s*\(|XMLHttpRequest|\bWebSocket\b|\bEventSource\b|sendBeacon|import\s*\(\s*['"`]https?:|from\s+['"]https?:/;
    const all = appFiles();
    const hits = all.filter(([, src]) => NET.test(src)).map(([f]) => f);
    assert.deepEqual(hits, ['adapters/driven/supabaseAuth.js', 'adapters/driven/supabaseSync.js']);
    // ninguém importa os adaptadores com rede de forma estática (nem o índice dos adaptadores)
    for (const [f, src] of all) assert.deepEqual(staticNetImports(src), [], `${f} importa um adaptador com rede estaticamente`);
    // main.js: import dinâmico, dentro do if do modo conta
    const main = all.find(([f]) => f === 'main.js')[1];
    const at = main.indexOf("await import('./adapters/driven/supabaseAuth.js')");
    assert.ok(at > 0, 'import dinâmico');
    const guard = main.lastIndexOf('if (_accountMode', at);
    assert.ok(guard > 0 && at - guard < 400, 'o import fica dentro do if (_accountMode …)');
  });

  test('estático (11b): a regra acusaria um import estático posto no índice dos adaptadores ou no main.js de hoje', () => {
    const all = Object.fromEntries(appFiles());
    assert.deepEqual(staticNetImports(all['adapters/driven/index.js']), []);
    assert.equal(staticNetImports(`${all['adapters/driven/index.js']}\nexport { createSupabaseSync } from './supabaseSync.js';\n`).length, 1);
    assert.equal(staticNetImports(`import { createSupabaseSync } from './adapters/driven/supabaseSync.js';\n${all['main.js']}`).length, 1);
    assert.equal(staticNetImports(`${all['main.js']}\nimport './adapters/driven/supabaseAuth.js';\n`).length, 1);
  });

  test('estático (11b): a porta local só acessa o armazenamento pela chave da conta; a do servidor só lê a sessão', () => {
    const all = Object.fromEntries(appFiles());
    const calls = (src) => [...src.matchAll(/storage\.(getItem|setItem|removeItem)\(([^,)]*)/g)].map((m) => [m[1], m[2].trim()]);
    const local = calls(all['adapters/driven/localSyncSource.js']);
    assert.ok(local.length >= 3);
    for (const [, arg] of local) assert.match(arg, /^keyFor\(/, arg);
    assert.deepEqual(calls(all['adapters/driven/supabaseSync.js']), [['getItem', 'SESSION_KEY']]);
    assert.ok(!/localStorage/.test(all['adapters/driven/localSyncSource.js'].replace(/globalThis\.localStorage/g, '')));
    assert.ok(!/service_role|sb_secret_/.test(all['adapters/driven/supabaseSync.js']));
  });

}

// ── Etapa 3: backup local em JSON (só exportação) ────────────────────────────
// buildBackup/verifyBackup são assíncronos: estes testes rodam numa fila
// própria e o sumário espera por eles (ver `asyncTests` no fim do arquivo).
const asyncTests = [];
{
  const atest = (name, fn) => asyncTests.push([name, fn]);
  const sha = async (t) => createHash('sha256').update(t, 'utf8').digest('hex');
  const AT = '2026-11-16T13:00:00.000Z';
  const rawOf = (profile) => Object.fromEntries(Object.entries(profile).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
  const LEGACY_FIELDS = Object.keys(LEGACY_ACADEMIC);
  const EXPECTED_KEYS = ['sched_v2', 'habit_water_v1', 'habit_leitura_v1', 'habit_academia_v1', 'habit_creatina_v1',
    'biblioteca_v1', 'biblioteca_resenhas_v1', 'musculacao_exercicios_v1', 'musculacao_fichas_v1', 'musculacao_sessoes_v1',
    'calendar_v1', 'diary_v1', 'theme', 'xp_ledger_v1', 'cardio_v1'];

  atest('BACKUP_KEYS: exatamente as 15 chaves de dados ativos, sem tf_owner', async () => {
    assert.deepEqual([...BACKUP_KEYS].sort(), [...EXPECTED_KEYS].sort());
    assert.ok(!BACKUP_KEYS.includes('tf_owner'));
    assert.ok(Object.isFrozen(BACKUP_KEYS));
  });

  atest('perfil completo: toda chave ativa entra igual byte a byte; sched_v2 só com o jogador', async () => {
    // Etapa 5: o perfil completo ainda não tem livro-razão; aqui ele entra como texto qualquer.
    const raw = { ...rawOf(fullProfile()), xp_ledger_v1: '{"format":"tempofoco-xp-ledger"}', cardio_v1: '{"version":1,"activities":[]}' };
    const r = await buildBackup(raw, { exportedAt: AT, digest: sha });
    assert.equal(r.ok, true);
    for (const k of EXPECTED_KEYS.filter(k => k !== 'sched_v2')) assert.equal(r.backup.keys[k], raw[k], k);
    assert.equal(r.backup.keys.sched_v2, JSON.stringify({ player: JSON.parse(raw.sched_v2).player }));
    assert.deepEqual(r.backup.missing, []);
    assert.deepEqual(r.backup.warnings, []);
    assert.equal(r.backup.format, 'tempofoco-backup');
    assert.equal(r.backup.version, 1);
    assert.equal(r.backup.exportedAt, AT);
  });

  atest('campos acadêmicos antigos não aparecem em lugar nenhum do arquivo', async () => {
    const r = await buildBackup(rawOf(fullProfile()), { exportedAt: AT, digest: sha });
    assert.deepEqual(Object.keys(JSON.parse(r.backup.keys.sched_v2)), ['player']);
    for (const f of LEGACY_FIELDS) assert.ok(!r.text.includes(`\\"${f}\\"`), `campo ${f} vazou`);
    assert.ok(!r.text.includes('Artes'), 'conteúdo de tarefa antiga vazou');
  });

  atest('chaves de fora da lista (outro projeto na mesma origem, tf_owner) nunca entram', async () => {
    const raw = { ...rawOf(fullProfile()), tf_owner: 'abc', outra_app_token: 'segredo', theme_old: 'x' };
    const r = await buildBackup(raw, { exportedAt: AT, digest: sha });
    assert.deepEqual(Object.keys(r.backup.keys).sort(), EXPECTED_KEYS.filter(k => k !== 'xp_ledger_v1' && k !== 'cardio_v1').sort());   // perfil sem livro-razão nem cardio
    assert.ok(!r.text.includes('segredo'));
  });

  atest('chave ausente (ou null) é listada em missing, sem inventar conteúdo', async () => {
    const r = await buildBackup({ theme: 'light', diary_v1: null }, { exportedAt: AT, digest: sha });
    assert.deepEqual(Object.keys(r.backup.keys), ['theme']);
    assert.deepEqual([...r.backup.missing].sort(), EXPECTED_KEYS.filter(k => k !== 'theme').sort());
  });

  atest('texto que não é JSON (tema) e dado corrompido são preservados como estão, sem conserto', async () => {
    const r = await buildBackup({ theme: 'dark', calendar_v1: '"abc"', diary_v1: '{quebrado' }, { exportedAt: AT, digest: sha });
    assert.equal(r.backup.keys.theme, 'dark');
    assert.equal(r.backup.keys.calendar_v1, '"abc"');
    assert.equal(r.backup.keys.diary_v1, '{quebrado');
  });

  atest('cada chave tem SHA-256 do texto exportado', async () => {
    const r = await buildBackup(rawOf(fullProfile()), { exportedAt: AT, digest: sha });
    for (const [k, t] of Object.entries(r.backup.keys)) assert.equal(r.backup.checksums[k], `sha256-${await sha(t)}`, k);
    assert.deepEqual(Object.keys(r.backup.checksums).sort(), Object.keys(r.backup.keys).sort());
  });

  atest('sched_v2 ilegível: fica fora do arquivo, com aviso (o jogador não pôde ser exportado)', async () => {
    const r = await buildBackup({ sched_v2: '{"player": ', theme: 'dark' }, { exportedAt: AT, digest: sha });
    assert.equal(r.ok, true);
    assert.equal(r.backup.keys.sched_v2, undefined);
    assert.deepEqual(r.backup.warnings.map(w => w.code), ['unreadable']);
  });

  atest('sched_v2 sem jogador (só dados antigos): nada dele é exportado, com aviso', async () => {
    const r = await buildBackup({ sched_v2: JSON.stringify(LEGACY_ACADEMIC) }, { exportedAt: AT, digest: sha });
    assert.equal(r.backup.keys.sched_v2, undefined);
    assert.deepEqual(r.backup.warnings.map(w => w.code), ['no_player']);
    assert.ok(!r.text.includes('Artes'));
  });

  atest('jogador inválido é exportado exatamente como está, com aviso dos problemas (sem corrigir)', async () => {
    const player = { ...FIXTURE_PLAYER, level: '7', xp: -30 };
    const r = await buildBackup({ sched_v2: JSON.stringify({ ...LEGACY_ACADEMIC, player }) }, { exportedAt: AT, digest: sha });
    assert.deepEqual(JSON.parse(r.backup.keys.sched_v2), { player });
    assert.equal(r.backup.warnings[0].code, 'invalid_player');
    assert.match(r.backup.warnings[0].message, /level:numeric_string/);
    assert.match(r.backup.warnings[0].message, /xp:negative/);
  });

  atest('falha de serialização: ok:false, sem arquivo', async () => {
    const boom = await buildBackup(rawOf(fullProfile()), { exportedAt: AT, digest: sha, serialize: () => { throw new RangeError('Invalid string length'); } });
    assert.deepEqual(boom, { ok: false, reason: 'serialize' });
    const notText = await buildBackup(rawOf(fullProfile()), { exportedAt: AT, digest: sha, serialize: () => undefined });
    assert.deepEqual(notText, { ok: false, reason: 'serialize' });
  });

  atest('pura: não altera a entrada e o resultado é o mesmo para a mesma entrada', async () => {
    const raw = Object.freeze(rawOf(fullProfile()));
    const before = JSON.stringify(raw);
    const a = await buildBackup(raw, { exportedAt: AT, digest: sha });
    const b = await buildBackup(raw, { exportedAt: AT, digest: sha });
    assert.equal(JSON.stringify(raw), before);
    assert.equal(a.text, b.text);
  });

  atest('verifyBackup aceita o arquivo gerado e recusa cada tipo de adulteração', async () => {
    const r = await buildBackup(rawOf(fullProfile()), { exportedAt: AT, digest: sha });
    const ok = await verifyBackup(r.text, r.expected, { digest: sha });
    assert.deepEqual(ok, { ok: true });
    const mut = (fn) => { const b = JSON.parse(r.text); fn(b); return JSON.stringify(b); };
    const cases = [
      ['não é JSON', '{', 'not_json'],
      ['formato errado', mut(b => { b.format = 'outro'; }), 'format'],
      ['versão errada', mut(b => { b.version = 2; }), 'format'],
      ['conteúdo alterado', mut(b => { b.keys.diary_v1 = '[]'; }), 'content'],
      ['resumo alterado', mut(b => { b.checksums.theme = 'sha256-0'; }), 'checksum'],
      ['chave a mais', mut(b => { b.keys.tf_owner = 'x'; }), 'keys'],
      ['chave a menos', mut(b => { delete b.keys.calendar_v1; }), 'keys'],
    ];
    for (const [name, text, reason] of cases) assert.equal((await verifyBackup(text, r.expected, { digest: sha })).reason, reason, name);
    const legacyExpected = { ...r.expected, sched_v2: JSON.stringify({ player: FIXTURE_PLAYER, tasks: [] }) };
    const legacyText = mut(b => { b.keys.sched_v2 = legacyExpected.sched_v2; b.checksums.sched_v2 = 'x'; });
    const fixed = JSON.parse(legacyText); fixed.checksums.sched_v2 = `sha256-${await sha(legacyExpected.sched_v2)}`;
    assert.equal((await verifyBackup(JSON.stringify(fixed), legacyExpected, { digest: sha })).reason, 'legacy', 'campo acadêmico em sched_v2');
  });

  atest('nome do arquivo usa a data local', async () => {
    assert.equal(backupFileName('2026-11-16'), 'tempofoco-backup-2026-11-16.json');
  });

  // ── exportador (adaptador da interface) com dependências injetadas ──
  const fakeExporter = (over = {}) => {
    const toasts = []; const downloads = [];
    const exporter = createBackupExporter({
      readSnapshot: (keys) => ({ ok: true, raw: Object.fromEntries(keys.map(k => [k, rawOf(fullProfile())[k] ?? null])) }),
      notifier: { notify: (m, t) => toasts.push([m, t]) },
      now: () => new Date('2026-11-16T13:00:00-03:00'),
      digest: sha,
      download: (name, text) => downloads.push([name, text]),
      ...over,
    });
    return { exporter, toasts, downloads };
  };

  atest('exportador: sucesso baixa um arquivo verificado e avisa', async () => {
    const { exporter, toasts, downloads } = fakeExporter();
    const r = await exporter.exportBackup();
    assert.equal(r.ok, true);
    assert.equal(downloads.length, 1);
    assert.equal(downloads[0][0], 'tempofoco-backup-2026-11-16.json');
    assert.equal(JSON.parse(downloads[0][1]).format, 'tempofoco-backup');
    assert.equal(toasts.at(-1)[1], 'ok');
  });

  atest('exportador: armazenamento ilegível → aviso de erro e nenhum download', async () => {
    const { exporter, toasts, downloads } = fakeExporter({ readSnapshot: () => ({ ok: false }) });
    assert.deepEqual(await exporter.exportBackup(), { ok: false, reason: 'storage' });
    assert.deepEqual(downloads, []);
    assert.equal(toasts.at(-1)[1], 'err');
  });

  atest('exportador: sem Web Crypto (hash lança) → aviso de erro e nenhum download', async () => {
    const { exporter, toasts, downloads } = fakeExporter({ digest: async () => { throw new Error('sem subtle'); } });
    assert.equal((await exporter.exportBackup()).reason, 'digest');
    assert.deepEqual(downloads, []);
    assert.equal(toasts.at(-1)[1], 'err');
  });

  atest('exportador: arquivo que não passa na verificação nunca é baixado', async () => {
    let n = 0;
    const { exporter, downloads } = fakeExporter({ digest: async (t) => `${await sha(t)}${n++}` });   // resumo instável
    assert.equal((await exporter.exportBackup()).reason, 'verify');
    assert.deepEqual(downloads, []);
  });

  atest('exportador: falha no download → aviso de erro', async () => {
    const { exporter, toasts } = fakeExporter({ download: () => { throw new Error('bloqueado'); } });
    assert.equal((await exporter.exportBackup()).reason, 'download');
    assert.equal(toasts.at(-1)[1], 'err');
  });

  atest('exportador: dois cliques seguidos geram um arquivo só', async () => {
    const { exporter, downloads } = fakeExporter();
    const [a, b] = await Promise.all([exporter.exportBackup(), exporter.exportBackup()]);
    assert.deepEqual([a.ok, b.reason], [true, 'busy']);
    assert.equal(downloads.length, 1);
  });

  atest('exportador: com aviso (jogador ilegível) baixa e avisa com o motivo', async () => {
    const { exporter, toasts, downloads } = fakeExporter({ readSnapshot: () => ({ ok: true, raw: { sched_v2: '{x', theme: 'dark' } }) });
    const r = await exporter.exportBackup();
    assert.equal(r.ok, true);
    assert.equal(downloads.length, 1);
    assert.match(toasts.at(-1)[0], /ilegível/);
    assert.equal(toasts.at(-1)[1], 'err');
  });
}

// ── AUD-18: escape de HTML e de argumentos de handlers ───────────────────────
{
  console.log('\n[AUD-18 — esc() e jsArg()]');

  // O que o navegador faz com o valor de um atributo antes de executar o JS.
  const decodeAttr = s => s
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  // Executa a string JS como o handler executaria: fn('<valor>').
  const runHandlerArg = encoded => new Function(`return '${decodeAttr(encoded)}';`)();

  const PAYLOADS = [
    "x');__pwn();//",
    "\\');__pwn();//",
    '"><img src=x onerror=__pwn()>',
    "'\"`${__pwn()}`",
    '</textarea><script>__pwn()</script>',
    'linha 1\nlinha 2\r\nfim',
    'sep\u2028arador\u2029',
    'acentuação, emoji 🗡️ e &amp; literal',
    '42',
    '',
  ];

  test('esc() escapa & < > " e aspa simples', () => {
    assert.equal(esc(`a&b<c>d"e'f`), 'a&amp;b&lt;c&gt;d&quot;e&#39;f');
  });

  test('esc() não altera texto comum, números nem acentos', () => {
    assert.equal(esc('Ação 🗡️ 1.234 ml'), 'Ação 🗡️ 1.234 ml');
    assert.equal(esc(42), '42');
    assert.equal(esc(null), 'null');
  });

  test('esc() sozinho NÃO protege uma string JS em atributo de evento (motivo do jsArg)', () => {
    assert.throws(() => runHandlerArg(esc("x');__pwn();//")), 'o &#39; decodificado fecha a string');
  });

  test('jsArg(): o handler recebe exatamente o valor original, para cada carga maliciosa', () => {
    for (const p of PAYLOADS) assert.equal(runHandlerArg(jsArg(p)), p, JSON.stringify(p));
  });

  test('jsArg(): a saída não tem aspas, < ou > crus que fechem o atributo ou a string', () => {
    for (const p of PAYLOADS) {
      const out = jsArg(p);
      assert.doesNotMatch(out, /["<>]/, JSON.stringify(p));
      assert.doesNotMatch(decodeAttr(out), /(^|[^\\])'/, `aspa simples sem escape: ${JSON.stringify(p)}`);
    }
  });

  test('jsArg() aceita números e null sem quebrar', () => {
    assert.equal(runHandlerArg(jsArg(7)), '7');
    assert.equal(runHandlerArg(jsArg(null)), 'null');
  });

  // Regressão estática: todo valor interpolado entre aspas simples num
  // atributo on*="…" passa por jsArg(); esc() nunca é usado ali dentro.
  const SOURCES = [
    ...fs.readdirSync(new URL('../adapters/driving/ui/', import.meta.url)).filter(f => f.endsWith('.js'))
      .map(f => new URL(`../adapters/driving/ui/${f}`, import.meta.url)),
    new URL('../main.js', import.meta.url),
  ];
  test('nenhum handler on*="…" interpola valor entre aspas sem jsArg()', () => {
    const problems = [];
    for (const url of SOURCES) {
      const src = fs.readFileSync(url, 'utf8');
      for (const [, body] of src.matchAll(/\son[a-z]+="([^"]*)"/g)) {
        for (const [m] of body.matchAll(/'\$\{(?!jsArg\()[^}]*\}'/g)) problems.push(`${url.pathname.split('/').pop()}: ${m}`);
        if (/\$\{esc\(/.test(body)) problems.push(`${url.pathname.split('/').pop()}: esc() em handler: ${body.slice(0, 60)}`);
      }
    }
    assert.deepEqual(problems, []);
  });
}

// ── F4: validação do registro manual (água e leitura) ─────────────────────────
{
  console.log('\\n[Metas e barra de XP]');
  const { validateGoal } = await import('../domain/services/goalValidator.js');
  const { xpBarPct }     = await import('../domain/services/xpCalculator.js');

  test('validateGoal: aceita inteiros dentro dos limites, recusa o resto sem arredondar', () => {
    const W = { min: 250, max: 10000, unit: 'ml' };
    for (const [raw, v] of [['250', 250], [' 2000 ', 2000], ['10000', 10000]]) assert.deepEqual(validateGoal(raw, W), { ok: true, value: v });
    for (const [raw, reason] of [['', 'empty'], [null, 'empty'], ['abc', 'format'], ['2,5', 'decimal'], ['2000.5', 'decimal'], ['249', 'range'], ['10001', 'range'], ['0', 'range'], ['-1', 'range'], ['Infinity', 'format']]) {
      assert.equal(validateGoal(raw, W).reason, reason, String(raw));
    }
    assert.equal(validateGoal('2000', { ...W, badInput: true }).reason, 'format');
  });

  test('xpBarPct: fração do nível atual, de 0 a 100, nunca NaN', () => {
    for (const [level, xp, pct] of [[1, 0, 0], [1, 50, 50], [2, 50, 25], [3, 299, 100], [1, 500, 100], [1, -5, 0], [0, 0, 0], ['x', 1, 0], [1, undefined, 0]]) {
      assert.equal(xpBarPct({ level, xp }), pct, `${level}/${xp}`);
    }
  });

  console.log('\\n[F4 — validateManualAmount]');
  const { validateManualAmount } = await import('../domain/services/manualAmountValidator.js');
  const WATER = { max: HABIT_CONFIGS.water.manualMax, unit: HABIT_CONFIGS.water.manualUnit };
  const PAGES = { max: HABIT_CONFIGS.leitura.manualMax, unit: HABIT_CONFIGS.leitura.manualUnit };

  test('F4: limites configurados — água 5.000 ml, leitura 2.000 páginas', () => {
    assert.equal(WATER.max, 5000);
    assert.equal(PAGES.max, 2000);
  });

  test('F4: inteiros dentro do limite são aceitos, inclusive o próprio limite', () => {
    assert.deepEqual(validateManualAmount('1', WATER), { ok: true, value: 1 });
    assert.deepEqual(validateManualAmount(' 300 ', WATER), { ok: true, value: 300 });
    assert.deepEqual(validateManualAmount('5000', WATER), { ok: true, value: 5000 });
    assert.deepEqual(validateManualAmount('2000', PAGES), { ok: true, value: 2000 });
  });

  test('F4: cada recusa tem o motivo e uma mensagem clara', () => {
    const reason = (raw, o = WATER, extra = {}) => validateManualAmount(raw, { ...o, ...extra });
    assert.equal(reason('').reason, 'empty');
    assert.equal(reason('   ').reason, 'empty');
    assert.equal(reason(null).reason, 'empty');
    assert.equal(reason('', WATER, { badInput: true }).reason, 'format', 'campo com texto que não é número');
    assert.equal(reason('abc').reason, 'format');
    assert.equal(reason('2.5').reason, 'decimal');
    assert.equal(reason('2,5').reason, 'decimal', 'vírgula conta como decimal, não vira 25');
    assert.equal(reason('0').reason, 'min');
    assert.equal(reason('-50').reason, 'min');
    assert.equal(reason('-0.5').reason, 'decimal');
    assert.equal(reason('5001').reason, 'max');
    assert.equal(reason('2001', PAGES).reason, 'max');
    assert.match(reason('5001').message, /5\.000 ml/);
    assert.match(reason('2001', PAGES).message, /2\.000 páginas/);
    assert.match(reason('2.5', PAGES).message, /inteiro de páginas/);
    assert.match(reason('').message, /ml/);
    for (const raw of ['', 'abc', '2.5', '0', '5001']) assert.equal(reason(raw).ok, false);
  });

  test('F4: decimal nunca é truncado em silêncio (nem quando arredondaria para um valor válido)', () => {
    for (const raw of ['300.4', '300.9', '1.0001']) {
      const r = validateManualAmount(raw, WATER);
      assert.equal(r.ok, false, raw);
      assert.equal('value' in r, false);
    }
  });
}

// ── Testes assíncronos (backup, Etapa 3), em sequência, no mesmo placar ─────
console.log('\n[Etapa 3 — backup local (buildBackup / verifyBackup / exportador)]');
for (const [name, fn] of asyncTests) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
    failed++;
  }
}

// ── O1: Onboarding RPG — caminho de desenvolvimento (domínio e casos de uso) ─
{
  console.log('\n[O1 — caminho de desenvolvimento]');
  const { DEVELOPMENT_PATHS, PLAYER_CLASSES } = await import('../domain/entities/player.js');
  const { isDevelopmentPath, resolveFocusPath, orderByPath } = await import('../domain/services/focusPath.js');
  const { makePlayerUseCases } = await import('../application/useCases/playerUseCases.js');

  const PATHS = ['saude', 'inteligencia', 'equilibrio'];
  const OLD = { name: 'Ana', playerClass: 'mago', level: 7, xp: 340, hasChosenClass: true };   // sem focusPath
  const ids = (list) => list.map((x) => x.id);
  // Ordem atual do app: cartões do Início, cartões laterais e missões diárias.
  const NAV   = [{ id: 'biblioteca' }, { id: 'treino' }, { id: 'missoes' }, { id: 'saude' }];
  const HABIT = [{ id: 'water' }, { id: 'leitura' }, { id: 'academia' }, { id: 'creatina' }];

  /** sched_v2 falso: guarda o texto gravado; failAll faz toda gravação falhar. */
  function ctx(player = OLD, { failAll = false } = {}) {
    const c = { saves: 0, notes: [], failAll };
    c.text = JSON.stringify({ player });
    let state = { player: { ...createPlayer(), ...player } };      // como o init() carrega
    const repository = { save: (s) => { c.saves++; if (c.failAll) return false; c.text = JSON.stringify(s); return true; } };
    c.uc = makePlayerUseCases({ getState: () => state, setState: (n) => { state = n; }, repository, notifier: { notify: (m, t) => c.notes.push({ m, t }) } });
    c.state = () => state;
    c.saved = () => JSON.parse(c.text).player;
    c.reload = () => { state = { player: { ...createPlayer(), ...c.saved() } }; };
    return c;
  }

  test('DEVELOPMENT_PATHS: exatamente saude, inteligencia e equilibrio, congelados, com classe sugerida existente', () => {
    assert.deepEqual(Object.keys(DEVELOPMENT_PATHS), PATHS);
    assert.ok(Object.isFrozen(DEVELOPMENT_PATHS));
    for (const id of PATHS) {
      const p = DEVELOPMENT_PATHS[id];
      assert.equal(p.id, id);
      assert.ok(Object.isFrozen(p) && Object.isFrozen(p.priorities), id);
      assert.ok(p.label && p.icon && p.description, id);
      assert.ok(Object.prototype.hasOwnProperty.call(PLAYER_CLASSES, p.suggestedClass), id);
    }
    assert.deepEqual(DEVELOPMENT_PATHS.equilibrio.priorities, []);
  });

  test('isDevelopmentPath: aceita os três; recusa o resto, inclusive chaves herdadas', () => {
    for (const id of PATHS) assert.equal(isDevelopmentPath(id), true, id);
    for (const bad of [undefined, null, '', 'Saude', 'saúde', 'forca', 'constructor', 'toString', '__proto__', 1, true, {}, ['saude']]) {
      assert.equal(isDevelopmentPath(bad), false, String(bad));
    }
  });

  test('resolveFocusPath: gravado e válido → ele; ausente, inválido ou sem jogador → null', () => {
    for (const id of PATHS) assert.equal(resolveFocusPath({ ...OLD, focusPath: id }), id);
    for (const p of [OLD, createPlayer(), { ...OLD, focusPath: 'forca' }, { ...OLD, focusPath: null }, null, undefined, 'saude']) {
      assert.equal(resolveFocusPath(p), null, JSON.stringify(p));
    }
  });

  test('orderByPath: saude e inteligencia sobem as prioridades; equilibrio mantém a ordem atual', () => {
    assert.deepEqual(ids(orderByPath(NAV, 'saude')), ['treino', 'saude', 'biblioteca', 'missoes']);
    assert.deepEqual(ids(orderByPath(HABIT, 'saude')), ['water', 'academia', 'creatina', 'leitura']);
    assert.deepEqual(ids(orderByPath(NAV, 'inteligencia')), ['biblioteca', 'treino', 'missoes', 'saude']);
    assert.deepEqual(ids(orderByPath(HABIT, 'inteligencia')), ['leitura', 'water', 'academia', 'creatina']);
    assert.deepEqual(ids(orderByPath(NAV, 'equilibrio')), ids(NAV));
    assert.deepEqual(ids(orderByPath(HABIT, 'equilibrio')), ids(HABIT));
  });

  test('orderByPath: nunca tira, repete nem acrescenta itens; não altera a lista recebida', () => {
    const extra = [{ id: 'leitura' }, { id: 'x' }, { id: 'water' }, { id: 'leitura', dup: 2 }, { id: undefined }, null];
    for (const list of [NAV, HABIT, extra, []]) {
      const before = JSON.stringify(list);
      for (const path of [...PATHS, null, 'forca']) {
        const out = orderByPath(list, path);
        assert.notEqual(out, list, 'sempre uma lista nova');
        assert.equal(out.length, list.length, `${path}: mesmo tamanho`);
        for (const item of list) assert.equal(out.filter((o) => o === item).length, 1, `${path}: cada item uma vez`);
      }
      assert.equal(JSON.stringify(list), before, 'lista original intacta');
    }
    // Itens sem prioridade mantêm a ordem relativa (estável), inclusive repetidos.
    assert.deepEqual(orderByPath(extra, 'inteligencia').map((x) => x?.dup ?? x?.id ?? null), ['leitura', 2, 'x', 'water', null, null]);
  });

  test('orderByPath: caminho ausente ou inválido → ordem atual; entrada que não é lista → []; chave customizada', () => {
    for (const path of [undefined, null, '', 'forca', 'constructor', 42]) assert.deepEqual(ids(orderByPath(NAV, path)), ids(NAV), String(path));
    for (const bad of [undefined, null, 'abc', { length: 2 }]) assert.deepEqual(orderByPath(bad, 'saude'), []);
    assert.deepEqual(orderByPath(['leitura', 'water', 'saude'], 'saude', (k) => k), ['saude', 'water', 'leitura']);
  });

  test('validatePlayer: os três caminhos são válidos e sem avisos', () => {
    for (const id of PATHS) assert.deepEqual(validatePlayer({ ...OLD, focusPath: id }), { valid: true, issues: [] }, id);
  });

  test('validatePlayer: jogador antigo sem focusPath continua válido e sem aviso nenhum', () => {
    assert.deepEqual(validatePlayer(OLD), { valid: true, issues: [] });
    assert.deepEqual(validatePlayer({ ...OLD, focusPath: undefined }), { valid: true, issues: [] });
    assert.equal('focusPath' in createPlayer(), false, 'createPlayer não inventa caminho');
  });

  test('validatePlayer: caminho inválido só avisa (warning), nunca invalida o jogador', () => {
    for (const bad of ['forca', 'Saude', '', null, 3, true, {}, ['saude'], 'constructor', '__proto__']) {
      const r = validatePlayer({ ...OLD, focusPath: bad });
      assert.equal(r.valid, true, JSON.stringify(bad));
      assert.deepEqual(r.issues.map((i) => [i.field, i.code, i.severity]), [['focusPath', 'unknown_path', 'warning']], JSON.stringify(bad));
    }
    // Junto de um erro de verdade, o jogador é inválido pelo erro, não pelo caminho.
    const r = validatePlayer({ ...OLD, xp: -1, focusPath: 'forca' });
    assert.equal(r.valid, false);
    assert.deepEqual(r.issues.filter((i) => i.severity === 'error').map((i) => i.field), ['xp']);
  });

  test('setPath: os três caminhos gravam focusPath e persistem depois de recarregar', () => {
    for (const id of PATHS) {
      const c = ctx();
      assert.equal(c.uc.setPath(id), true, id);
      assert.equal(c.state().player.focusPath, id);
      assert.equal(c.saved().focusPath, id, 'gravado em sched_v2');
      c.reload();
      assert.equal(c.state().player.focusPath, id, 'depois de recarregar');
    }
  });

  test('setPath: só muda focusPath — XP, nível, classe, nome e hasChosenClass intactos', () => {
    const c = ctx();
    c.uc.setPath('saude');
    c.uc.setPath('equilibrio');
    assert.deepEqual(c.saved(), { ...OLD, focusPath: 'equilibrio' });
    assert.deepEqual(c.state().player, { ...OLD, focusPath: 'equilibrio' });
    assert.equal(c.notes.length, 0, 'sem avisos');
  });

  test('setPath: caminho inválido devolve false e não grava nada', () => {
    const c = ctx({ ...OLD, focusPath: 'saude' });
    const before = c.text;
    for (const bad of [undefined, null, '', 'forca', 'constructor', 1, {}]) {
      assert.equal(c.uc.setPath(bad), false, String(bad));
    }
    assert.equal(c.saves, 0);
    assert.equal(c.text, before);
    assert.equal(c.state().player.focusPath, 'saude');
  });

  test('setPath: falha ao gravar devolve false e não aplica o caminho em memória', () => {
    const c = ctx(OLD, { failAll: true });
    assert.equal(c.uc.setPath('inteligencia'), false);
    assert.equal(c.saves, 1, 'tentou gravar');
    assert.equal('focusPath' in c.state().player, false, 'nada aplicado');
    assert.deepEqual(c.saved(), OLD, 'gravado intacto');
  });

  test('completeOnboarding: grava caminho, classe e hasChosenClass numa única gravação', () => {
    for (const id of PATHS) {
      for (const cls of Object.keys(PLAYER_CLASSES)) {
        const c = ctx(createPlayer());
        assert.equal(c.uc.completeOnboarding({ path: id, playerClass: cls }), true, `${id}/${cls}`);
        assert.equal(c.saves, 1, 'uma gravação só');
        const want = { ...createPlayer(), focusPath: id, playerClass: cls, hasChosenClass: true };
        assert.deepEqual(c.saved(), want);
        c.reload();
        assert.deepEqual(c.state().player, want, 'depois de recarregar');
      }
    }
  });

  test('completeOnboarding: XP, nível e nome intactos (inclusive de quem já tem progresso)', () => {
    const c = ctx({ ...OLD, hasChosenClass: false });
    assert.equal(c.uc.completeOnboarding({ path: 'saude', playerClass: 'guerreiro' }), true);
    assert.deepEqual(c.saved(), { ...OLD, playerClass: 'guerreiro', hasChosenClass: true, focusPath: 'saude' });
  });

  test('completeOnboarding: caminho ou classe inválidos → false, nada gravado nem aplicado', () => {
    const c = ctx(createPlayer());
    const before = c.text;
    const cases = [
      undefined, {}, { path: 'saude' }, { playerClass: 'mago' },
      { path: 'forca', playerClass: 'mago' }, { path: 'saude', playerClass: 'ladino' },
      { path: 'constructor', playerClass: 'mago' }, { path: 'saude', playerClass: 'constructor' },
      { path: 'saude', playerClass: 'toString' }, { path: null, playerClass: null },
    ];
    for (const args of cases) assert.equal(c.uc.completeOnboarding(args), false, JSON.stringify(args));
    assert.equal(c.saves, 0);
    assert.equal(c.text, before);
    assert.deepEqual(c.state().player, createPlayer());
  });

  test('completeOnboarding: falha ao gravar → false; nem caminho nem classe aplicados', () => {
    const c = ctx(createPlayer(), { failAll: true });
    assert.equal(c.uc.completeOnboarding({ path: 'inteligencia', playerClass: 'arqueiro' }), false);
    assert.equal(c.saves, 1);
    assert.deepEqual(c.state().player, createPlayer(), 'sem escolha pela metade');
    assert.deepEqual(c.saved(), createPlayer(), 'gravado intacto');
  });

  test('jogador antigo sem focusPath: setName/setClass/addXp não gravam focusPath', () => {
    const c = ctx();
    assert.equal(c.uc.setName('Beatriz'), true);
    assert.equal(c.uc.setClass('arqueiro'), true);
    assert.equal(c.uc.addXp(15).saved, true);
    assert.equal('focusPath' in c.saved(), false);
    assert.equal(resolveFocusPath(c.saved()), null, 'continua "não escolhido"');
  });
}

// ── Cardio V1 (C1): entidade, validação e evolução — domínio puro ───────────
console.log('\n[Cardio V1 — entidade, validador e analisador]');
{
  const { createCardioActivity, CARDIO_TYPES, CARDIO_TYPE_LABELS } = await import('../domain/entities/cardioActivity.js');
  const V = await import('../domain/services/cardioValidator.js');
  const A = await import('../domain/services/cardioProgressAnalyzer.js');
  const ENTITIES = await import('../domain/entities/index.js');
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const TODAY = '2026-12-05';   // sábado
  const act = (fields) => createCardioActivity({ type: 'corrida', date: '2026-12-01', distanceM: 5000, durationS: 1500, createdAt: '2026-12-01T10:00:00.000Z', ...fields });
  const okVal = (r) => { assert.equal(r.ok, true, r.message); return r.value; };
  const reason = (r) => { assert.equal(r.ok, false, 'deveria recusar'); return r.reason; };

  // ── Entidade ──
  test('cardio: tipos são só corrida e caminhada, congelados, com rótulo', () => {
    assert.deepEqual([...CARDIO_TYPES], ['corrida', 'caminhada']);
    assert.ok(Object.isFrozen(CARDIO_TYPES) && Object.isFrozen(CARDIO_TYPE_LABELS));
    assert.deepEqual({ ...CARDIO_TYPE_LABELS }, { corrida: 'Corrida', caminhada: 'Caminhada' });
    assert.equal(ENTITIES.createCardioActivity, createCardioActivity, 'exportada pelo índice das entidades');
  });

  test('cardio: createCardioActivity monta o registro com UUID, notes vazia e updatedAt = createdAt', () => {
    const a = createCardioActivity({ type: 'caminhada', date: '2026-12-04', distanceM: 3500, durationS: 2400 });
    assert.match(a.id, UUID);
    assert.equal(a.notes, '');
    assert.equal(typeof a.createdAt, 'string');
    assert.equal(a.updatedAt, a.createdAt);
    assert.deepEqual(Object.keys(a).sort(), ['createdAt', 'date', 'distanceM', 'durationS', 'id', 'notes', 'type', 'updatedAt']);
    assert.equal(V.isValidStoredActivity(a), true);
  });

  test('cardio: createCardioActivity mantém id, createdAt e updatedAt informados (edição) e não corrige valores', () => {
    const a = createCardioActivity({ id: 'x1', type: 'corrida', date: '2026-12-01', distanceM: 5000, durationS: 1500, notes: 'leve', createdAt: 'C', updatedAt: 'U' });
    assert.deepEqual(a, { id: 'x1', type: 'corrida', date: '2026-12-01', distanceM: 5000, durationS: 1500, notes: 'leve', createdAt: 'C', updatedAt: 'U' });
    assert.equal(createCardioActivity({ distanceM: '5000' }).distanceM, '5000', 'a fábrica não converte: quem valida é o validador');
  });

  // ── Distância ──
  test('cardio: distância em km vira metros inteiros (vírgula ou ponto, sem ponto flutuante)', () => {
    for (const [raw, m] of [['5', 5000], ['5,25', 5250], ['5.25', 5250], [' 3,5 ', 3500], ['0,01', 10], ['0,1', 100], ['007', 7000], ['42,19', 42190], ['100', 100000], ['100,00', 100000], ['0,07', 70], ['1,10', 1100]]) {
      assert.equal(okVal(V.parseDistanceKm(raw)), m, raw);
    }
  });

  test('cardio: distância inválida é recusada com motivo (nunca arredondada)', () => {
    for (const [raw, why] of [
      ['', 'empty'], ['   ', 'empty'], [undefined, 'empty'], [null, 'empty'],
      ['abc', 'format'], ['-5', 'format'], ['5,', 'format'], [',5', 'format'], ['5e3', 'format'], ['1,2,3', 'format'], ['5 km', 'format'], ['+5', 'format'], ['Infinity', 'format'],
      ['5,255', 'decimal'], ['1.000', 'decimal'], ['0,001', 'decimal'],
      ['0', 'min'], ['0,00', 'min'], ['000', 'min'],
      ['100,01', 'max'], ['101', 'max'], ['999999999999999999999', 'max'],
    ]) {
      const r = V.parseDistanceKm(raw);
      assert.equal(reason(r), why, String(raw));
      assert.equal(r.field, 'distance');
      assert.ok(r.message.length > 0);
    }
  });

  // ── Duração ──
  test('cardio: duração em horas, minutos e segundos vira segundos (vazio vale 0)', () => {
    for (const [raw, s] of [
      [{ minutes: '25' }, 1500], [{ hours: '1', minutes: '2', seconds: '3' }, 3723], [{ minutes: '1' }, 60],
      [{ seconds: '0', minutes: '1', hours: '' }, 60], [{ hours: '24' }, 86400], [{ hours: '23', minutes: '59', seconds: '59' }, 86399],
      [{ minutes: ' 5 ' }, 300], [{ hours: '0', minutes: '59', seconds: '59' }, 3599],
    ]) assert.equal(okVal(V.parseDuration(raw)), s, JSON.stringify(raw));
  });

  test('cardio: duração inválida é recusada com motivo', () => {
    for (const [raw, why] of [
      [{}, 'empty'], [{ hours: '', minutes: ' ', seconds: '' }, 'empty'], [undefined, 'empty'],
      [{ minutes: '1,5' }, 'format'], [{ minutes: '-1' }, 'format'], [{ seconds: 'abc' }, 'format'], [{ hours: '1.0' }, 'format'],
      [{ minutes: '60' }, 'range'], [{ seconds: '60' }, 'range'], [{ minutes: '99999' }, 'range'],
      [{ seconds: '59' }, 'min'], [{ hours: '0', minutes: '0', seconds: '0' }, 'min'],
      [{ hours: '24', seconds: '1' }, 'max'], [{ hours: '25' }, 'max'], [{ hours: '99999999' }, 'max'],
    ]) {
      const r = V.parseDuration(raw);
      assert.equal(reason(r), why, JSON.stringify(raw));
      assert.equal(r.field, 'duration');
    }
  });

  // ── Data, tipo e observação ──
  test('cardio: data real, AAAA-MM-DD, até hoje (comparada como texto local)', () => {
    assert.equal(okVal(V.validateActivityDate(TODAY, TODAY)), TODAY);
    assert.equal(okVal(V.validateActivityDate('2026-12-04', TODAY)), '2026-12-04');
    assert.equal(okVal(V.validateActivityDate('2024-02-29', TODAY)), '2024-02-29', 'ano bissexto');
    assert.equal(okVal(V.validateActivityDate(' 2026-01-01 ', TODAY)), '2026-01-01');
    for (const [raw, why] of [['2026-12-06', 'future'], ['2027-01-01', 'future'], ['2026-02-30', 'format'], ['2025-02-29', 'format'],
      ['2026-1-5', 'format'], ['05/12/2026', 'format'], ['hoje', 'format'], ['', 'empty'], [undefined, 'empty']]) {
      const r = V.validateActivityDate(raw, TODAY);
      assert.equal(reason(r), why, String(raw));
      assert.equal(r.field, 'date');
    }
  });

  test('cardio: tipo aceita só corrida e caminhada', () => {
    assert.equal(okVal(V.validateActivityType('corrida')), 'corrida');
    assert.equal(okVal(V.validateActivityType('caminhada')), 'caminhada');
    for (const t of ['ciclismo', 'Corrida', '', undefined, null, '__proto__', 'constructor', 1]) {
      assert.equal(reason(V.validateActivityType(t)), 'invalid', String(t));
    }
  });

  test('cardio: observação opcional, sem espaços nas pontas, até 200 caracteres', () => {
    assert.equal(okVal(V.validateActivityNotes(undefined)), '');
    assert.equal(okVal(V.validateActivityNotes('  trote leve  ')), 'trote leve');
    assert.equal(okVal(V.validateActivityNotes('a'.repeat(200))).length, 200);
    assert.equal(okVal(V.validateActivityNotes(`  ${'a'.repeat(200)}  `)).length, 200, 'espaços nas pontas não contam');
    assert.equal(reason(V.validateActivityNotes('a'.repeat(201))), 'max');
  });

  // ── Ritmo ──
  test('cardio: limites de ritmo aprovados (D2), inclusive nas pontas', () => {
    assert.deepEqual(JSON.parse(JSON.stringify(V.CARDIO_LIMITS.pace)), { corrida: { min: 150, max: 1800 }, caminhada: { min: 300, max: 3600 } });
    assert.equal(V.CARDIO_LIMITS.maxDistanceM, 100000);
    assert.equal(V.CARDIO_LIMITS.minDurationS, 60);
    assert.equal(V.CARDIO_LIMITS.maxDurationS, 86400);
    assert.ok(Object.isFrozen(V.CARDIO_LIMITS) && Object.isFrozen(V.CARDIO_LIMITS.pace.corrida));
    for (const [type, s, ok] of [['corrida', 150, true], ['corrida', 149, false], ['corrida', 1800, true], ['corrida', 1801, false],
      ['caminhada', 300, true], ['caminhada', 299, false], ['caminhada', 3600, true], ['caminhada', 3601, false]]) {
      assert.equal(V.validatePace(type, 1000, s).ok, ok, `${type} 1 km em ${s}s`);
    }
  });

  test('cardio: ritmo comparado em inteiros, sem erro de arredondamento (5,25 km)', () => {
    // 2:30/km × 5,25 km = 787,5 s → 788 s está dentro, 787 s está fora.
    assert.equal(V.validatePace('corrida', 5250, 788).ok, true);
    assert.equal(V.validatePace('corrida', 5250, 787).ok, false);
    const r = V.validatePace('caminhada', 5000, 300);
    assert.equal(r.field, 'pace');
    assert.match(r.message, /caminhada/);
    assert.match(r.message, /5:00 e 60:00/);
    assert.match(V.validatePace('corrida', 5000, 100).message, /2:30 e 30:00/);
    assert.equal(V.validatePace('ciclismo', 1000, 300).ok, false);
  });

  // ── Formulário inteiro ──
  const FORM = { type: 'corrida', distance: '5,25', hours: '', minutes: '27', seconds: '30', date: '2026-12-04', notes: ' parque ' };

  test('cardio: formulário válido devolve o registro pronto, sem alterar a entrada', () => {
    const input = { ...FORM };
    const r = V.validateCardioInput(input, { today: TODAY });
    assert.equal(r.ok, true);
    assert.deepEqual(r.value, { type: 'corrida', date: '2026-12-04', distanceM: 5250, durationS: 1650, notes: 'parque' });
    assert.deepEqual(input, FORM);
    const a = createCardioActivity(r.value);
    assert.equal(V.isValidStoredActivity(a), true);
  });

  test('cardio: formulário devolve todos os erros de campo de uma vez', () => {
    const r = V.validateCardioInput({ type: 'nado', distance: '', minutes: '61', date: '2026-12-06', notes: 'x'.repeat(201) }, { today: TODAY });
    assert.equal(r.ok, false);
    assert.deepEqual(r.errors.map(e => [e.field, e.reason]), [['type', 'invalid'], ['distance', 'empty'], ['duration', 'range'], ['date', 'future'], ['notes', 'max']]);
    assert.ok(r.errors.every(e => typeof e.message === 'string' && e.message));
  });

  test('cardio: ritmo só é conferido com tipo, distância e duração válidos', () => {
    // caminhada de 5 km em 5 min (1:00/km): erro de digitação típico.
    const typo = V.validateCardioInput({ ...FORM, type: 'caminhada', distance: '5', minutes: '5', seconds: '' }, { today: TODAY });
    assert.deepEqual(typo.errors.map(e => e.field), ['pace']);
    // distância inválida: nenhum erro de ritmo inventado por cima.
    const bad = V.validateCardioInput({ ...FORM, distance: '0', minutes: '1', seconds: '' }, { today: TODAY });
    assert.deepEqual(bad.errors.map(e => e.field), ['distance']);
    // data futura não impede a conferência do ritmo (são independentes).
    const both = V.validateCardioInput({ ...FORM, date: '2026-12-31', minutes: '5', seconds: '' }, { today: TODAY });
    assert.deepEqual(both.errors.map(e => e.field), ['date', 'pace']);
  });

  test('cardio: limites aceitos nas pontas pelo formulário (100 km, 24 h, 1 min)', () => {
    assert.equal(V.validateCardioInput({ ...FORM, type: 'caminhada', distance: '100', hours: '24', minutes: '', seconds: '' }, { today: TODAY }).ok, true, '100 km em 24 h = 14:24/km');
    assert.equal(V.validateCardioInput({ ...FORM, distance: '0,4', hours: '', minutes: '1', seconds: '' }, { today: TODAY }).ok, true, '400 m em 1 min = 2:30/km');
  });

  // ── Registro gravado ──
  test('cardio: isValidStoredActivity recusa formas quebradas', () => {
    const good = act();
    assert.equal(V.isValidStoredActivity(good), true);
    const { notes, ...noNotes } = good;
    assert.equal(V.isValidStoredActivity(noNotes), true, 'sem observação é válido');
    for (const [label, bad] of [
      ['null', null], ['array', [good]], ['texto', 'x'], ['sem id', { ...good, id: '' }], ['id número', { ...good, id: 7 }],
      ['tipo', { ...good, type: 'ciclismo' }], ['data', { ...good, date: '2026-02-30' }], ['data com hora', { ...good, date: '2026-12-01T00:00' }],
      ['distância texto', { ...good, distanceM: '5000' }], ['distância decimal', { ...good, distanceM: 5000.5 }], ['distância 0', { ...good, distanceM: 0 }],
      ['distância > 100 km', { ...good, distanceM: 100001 }], ['duração 59 s', { ...good, durationS: 59 }], ['duração > 24 h', { ...good, durationS: 86401 }],
      ['duração NaN', { ...good, durationS: NaN }], ['notes número', { ...good, notes: 3 }], ['sem createdAt', { ...good, createdAt: undefined }],
    ]) assert.equal(V.isValidStoredActivity(bad), false, label);
  });

  test('cardio: registro gravado com ritmo fora da faixa ou data futura continua válido (nunca some)', () => {
    assert.equal(V.isValidStoredActivity(act({ distanceM: 5000, durationS: 60 })), true, 'ritmo é regra de entrada');
    assert.equal(V.isValidStoredActivity(act({ date: '2099-01-01' })), true, 'relógio errado não esconde registro');
  });

  // ── Analisador ──
  test('cardio: splitActivities separa válidos e conta os ilegíveis, sem copiar nem alterar', () => {
    assert.deepEqual(A.splitActivities(undefined), { valid: [], invalidCount: 0 });
    assert.deepEqual(A.splitActivities({ activities: [] }), { valid: [], invalidCount: 0 });
    const a = act({ id: 'a' }); const b = act({ id: 'b', type: 'caminhada', durationS: 3000 });
    const list = [a, null, { id: 'z' }, b, 'x'];
    const before = JSON.stringify(list);
    const r = A.splitActivities(list);
    assert.deepEqual(r.valid, [a, b]);
    assert.equal(r.valid[0], a, 'mesmo objeto, sem cópia corrigida');
    assert.equal(r.invalidCount, 3);
    assert.equal(JSON.stringify(list), before);
  });

  test('cardio: filterByType (todas, por tipo, desconhecido)', () => {
    const list = [act({ id: 'a' }), act({ id: 'b', type: 'caminhada', durationS: 3000 })];
    assert.deepEqual(A.filterByType(list, 'todas').map(x => x.id), ['a', 'b']);
    assert.deepEqual(A.filterByType(list, undefined).map(x => x.id), ['a', 'b']);
    assert.deepEqual(A.filterByType(list, 'corrida').map(x => x.id), ['a']);
    assert.deepEqual(A.filterByType(list, 'caminhada').map(x => x.id), ['b']);
    assert.deepEqual(A.filterByType(list, 'ciclismo'), []);
    assert.notEqual(A.filterByType(list, 'todas'), list, 'lista nova');
  });

  test('cardio: sortHistory — mais recente primeiro, empate por createdAt e depois id, sem alterar a entrada', () => {
    const list = [
      act({ id: 'old', date: '2026-11-20' }),
      act({ id: 'b', date: '2026-12-03', createdAt: '2026-12-03T08:00:00.000Z' }),
      act({ id: 'c', date: '2026-12-03', createdAt: '2026-12-03T19:00:00.000Z' }),
      act({ id: 'x2', date: '2026-12-04', createdAt: 'T' }),
      act({ id: 'x1', date: '2026-12-04', createdAt: 'T' }),
    ];
    const ids = list.map(a => a.id);
    assert.deepEqual(A.sortHistory(list).map(a => a.id), ['x2', 'x1', 'c', 'b', 'old']);
    assert.deepEqual(list.map(a => a.id), ids);
  });

  test('cardio: ritmo médio (s/km) e formatação', () => {
    assert.equal(A.paceSecPerKm(5000, 1500), 300);
    assert.equal(A.paceSecPerKm(0, 1500), null);
    assert.equal(A.formatPace(A.paceSecPerKm(5000, 1500)), '5:00');
    assert.equal(A.formatPace(A.paceSecPerKm(3330, 1200)), '6:00', '360,36 s/km');
    assert.equal(A.formatPace(A.paceSecPerKm(5250, 1650)), '5:14', '314,29 s/km');
    assert.equal(A.formatPace(299.6), '5:00');
    assert.equal(A.formatPace(299.4), '4:59');
    assert.equal(A.formatPace(59.5), '1:00');
    assert.equal(A.formatPace(3600), '60:00');
    assert.equal(A.formatPace(null), '—');
    assert.equal(A.formatPace(Infinity), '—');
  });

  test('cardio: formatDuration e formatDistanceKm', () => {
    assert.equal(A.formatDuration(59), '0:59');
    assert.equal(A.formatDuration(1500), '25:00');
    assert.equal(A.formatDuration(3723), '1:02:03');
    assert.equal(A.formatDuration(86400), '24:00:00');
    assert.equal(A.formatDistanceKm(5250), '5,25');
    assert.equal(A.formatDistanceKm(5000), '5,00');
    assert.equal(A.formatDistanceKm(10), '0,01');
    assert.equal(A.formatDistanceKm(100000), '100,00');
    assert.equal(A.formatDistanceKm(5255), '5,26');
  });

  test('cardio: weekStartOf — segunda-feira, inclusive na virada do ano', () => {
    assert.equal(A.weekStartOf('2026-12-05'), '2026-11-30', 'sábado');
    assert.equal(A.weekStartOf('2026-11-30'), '2026-11-30', 'segunda');
    assert.equal(A.weekStartOf('2026-12-06'), '2026-11-30', 'domingo fecha a semana');
    assert.equal(A.weekStartOf('2027-01-01'), '2026-12-28');
    assert.equal(A.weekStartOf('2027-01-03'), '2026-12-28');
    assert.equal(A.weekStartOf('2024-03-01'), '2024-02-26', 'ano bissexto');
  });

  test('cardio: weeklyDistance — 8 semanas até a de hoje, vazias com zero, fora da janela ignorado', () => {
    const list = [
      act({ id: '1', date: '2026-12-01', distanceM: 5000 }),
      act({ id: '2', date: '2026-12-05', distanceM: 3000, type: 'caminhada', durationS: 1800 }),
      act({ id: '3', date: '2026-11-29', distanceM: 2000, durationS: 600 }),
      act({ id: '4', date: '2026-10-11', distanceM: 9000, durationS: 2700 }),   // antes da janela
      act({ id: '5', date: '2026-12-06', distanceM: 4000, durationS: 1200 }),   // depois de hoje
      act({ id: '6', date: '2026-10-12', distanceM: 1000, durationS: 300 }),    // primeiro dia da janela
    ];
    const w = A.weeklyDistance(list, TODAY);
    assert.equal(w.length, 8);
    assert.deepEqual(w.map(b => b.weekStart), ['2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
    assert.equal(w[7].weekEnd, '2026-12-06');
    assert.deepEqual(w.map(b => [b.distanceM, b.count]), [[1000, 1], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [2000, 1], [8000, 2]]);
    assert.deepEqual(A.weeklyDistance([], TODAY).map(b => b.distanceM), [0, 0, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(A.weeklyDistance(list, TODAY, 0), []);
    assert.equal(A.weeklyDistance(list, TODAY, 2).length, 2);
  });

  test('cardio: weeklyDistance na virada do ano junta a semana certa', () => {
    const list = [act({ id: 'a', date: '2026-12-29', distanceM: 4000, durationS: 1200 }), act({ id: 'b', date: '2027-01-01', distanceM: 6000, durationS: 1800 })];
    const w = A.weeklyDistance(list, '2027-01-02', 2);
    assert.deepEqual(w.map(b => [b.weekStart, b.weekEnd, b.distanceM, b.count]), [['2026-12-21', '2026-12-27', 0, 0], ['2026-12-28', '2027-01-03', 10000, 2]]);
  });

  test('cardio: summarize — totais, ritmo médio ponderado, maior distância e melhor ritmo', () => {
    assert.deepEqual(A.summarize([]), { count: 0, totalDistanceM: 0, totalDurationS: 0, avgPaceSecPerKm: null, longestDistanceM: 0, bestPace: null });
    const list = [
      act({ id: 'a', date: '2026-12-01', distanceM: 5000, durationS: 1500 }),    // 5:00
      act({ id: 'b', date: '2026-12-02', distanceM: 3000, durationS: 1080 }),    // 6:00
      act({ id: 'c', date: '2026-12-03', distanceM: 10000, durationS: 2900 }),   // 4:50
    ];
    const s = A.summarize(list);
    assert.equal(s.count, 3);
    assert.equal(s.totalDistanceM, 18000);
    assert.equal(s.totalDurationS, 5480);
    assert.equal(A.formatPace(s.avgPaceSecPerKm), '5:04', '5480 s ÷ 18 km = 304,4 s/km');
    assert.equal(s.longestDistanceM, 10000);
    assert.deepEqual(s.bestPace, { secPerKm: 290, activityId: 'c' });
  });

  test('cardio: summarize — empate de melhor ritmo fica com a atividade mais antiga', () => {
    const s = A.summarize([act({ id: 'novo', date: '2026-12-04' }), act({ id: 'antigo', date: '2026-11-01' })]);
    assert.equal(s.bestPace.activityId, 'antigo');
  });

  test('cardio: analisador não altera a lista nem os registros recebidos', () => {
    const list = [act({ id: 'a' }), act({ id: 'b', date: '2026-11-30', type: 'caminhada', durationS: 3000 })];
    const before = JSON.stringify(list);
    A.sortHistory(list); A.summarize(list); A.weeklyDistance(list, TODAY); A.filterByType(list, 'corrida'); A.splitActivities(list);
    assert.equal(JSON.stringify(list), before);
  });

  test('cardio: estático — domínio do Cardio é puro e não conhece XP, hábitos nem armazenamento', () => {
    for (const f of ['entities/cardioActivity.js', 'services/cardioValidator.js', 'services/cardioProgressAnalyzer.js']) {
      const src = fs.readFileSync(new URL(`../domain/${f}`, import.meta.url), 'utf8');
      const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      for (const banned of ['localStorage', 'sessionStorage', 'document', 'window', 'xpLedger', 'xpCalculator', 'addXp', 'playerUC', 'habitUseCases', 'HABIT_CONFIGS', 'fetch(']) {
        assert.ok(!code.includes(banned), `${f} usa ${banned}`);
      }
    }
  });
}

// ── Cardio V1 (C2): repositório cardio_v1 e casos de uso ─────────────────────
console.log('\n[Cardio V1 — repositório e casos de uso]');
{
  const { createCardioRepository, CARDIO_STORAGE_KEY, isCardioDocument } = await import('../adapters/driven/cardioRepository.js');
  const driven = await import('../adapters/driven/index.js');
  const { makeCardioUseCases } = await import('../application/useCases/cardioUseCases.js');
  const appUC = await import('../application/useCases/index.js');
  const S = await import('../domain/services/storageScope.js');
  const KEY = 'cardio_v1';
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  /** localStorage falso com registro de acessos; `throwGet`/`throwSet` simulam armazenamento indisponível ou cheio. */
  function ls(seed = {}, { throwGet = false, throwSet = false } = {}) {
    const store = { ...seed }; const log = [];
    return {
      store, log,
      api: {
        getItem: k => { log.push(['get', k]); if (throwGet) throw new Error('SecurityError'); return k in store ? store[k] : null; },
        setItem: (k, v) => { log.push(['set', k]); if (throwSet) throw new Error('QuotaExceededError'); store[k] = String(v); },
        removeItem: k => { log.push(['remove', k]); delete store[k]; },
      },
    };
  }
  function on(fake, fn) {
    const original = globalThis.localStorage;
    globalThis.localStorage = fake.api;
    try { return fn(); } finally { globalThis.localStorage = original; }
  }
  const DOC = (activities = []) => ({ version: 1, activities });
  const item = (f = {}) => ({ id: 'a1', type: 'corrida', date: '2026-12-01', distanceM: 5000, durationS: 1500, notes: '', createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', ...f });
  const UNREADABLE = ['não é json', '{"version":1,"activities":[', '[]', '{}', 'null', '"texto"', '42',
    '{"version":2,"activities":[]}', '{"version":"1","activities":[]}', '{"version":1,"activities":{}}', '{"activities":[]}'];

  // ── Repositório ──
  test('cardio repo: chave cardio_v1, exportado pelo índice dos adaptadores', () => {
    assert.equal(CARDIO_STORAGE_KEY, KEY);
    assert.equal(driven.createCardioRepository, createCardioRepository);
  });

  test('cardio repo: chave ausente é "missing" e ler não grava nada', () => {
    const f = ls();
    on(f, () => {
      const r = createCardioRepository();
      assert.deepEqual(r.read(), { state: 'missing' });
      assert.equal(r.load(), null);
    });
    assert.deepEqual(f.store, {});
    assert.ok(f.log.every(([op]) => op === 'get'));
  });

  test('cardio repo: documento válido é "ok" com os dados', () => {
    const doc = DOC([item(), { qualquer: 'coisa' }]);
    const f = ls({ [KEY]: JSON.stringify(doc) });
    on(f, () => {
      assert.deepEqual(createCardioRepository().read(), { state: 'ok', data: doc });
      assert.deepEqual(createCardioRepository().load(), doc);
    });
  });

  test('cardio repo: JSON quebrado, formato ou versão desconhecidos são "unreadable" (nunca "missing")', () => {
    for (const raw of UNREADABLE) {
      on(ls({ [KEY]: raw }), () => {
        assert.deepEqual(createCardioRepository().read(), { state: 'unreadable' }, raw);
        assert.equal(createCardioRepository().load(), null, raw);
      });
    }
  });

  test('cardio repo: chave ilegível NUNCA é sobrescrita — save recusa, sem gravar e sem o aviso de armazenamento cheio', () => {
    for (const raw of UNREADABLE) {
      const calls = [];
      const f = ls({ [KEY]: raw });
      on(f, () => assert.equal(createCardioRepository({ onSaveError: k => calls.push(k) }).save(DOC([item()])), false, raw));
      assert.equal(f.store[KEY], raw, `${raw}: byte a byte`);
      assert.ok(!f.log.some(([op]) => op === 'set'), `${raw}: setItem nunca chamado`);
      assert.deepEqual(calls, [], raw);
    }
  });

  test('cardio repo: grava quando ausente e por cima de documento válido; devolve true', () => {
    const f = ls();
    on(f, () => {
      const r = createCardioRepository();
      assert.equal(r.save(DOC([item()])), true);
      assert.equal(r.save(DOC([item(), item({ id: 'a2' })])), true);
    });
    assert.deepEqual(JSON.parse(f.store[KEY]), DOC([item(), item({ id: 'a2' })]));
  });

  test('cardio repo: grava itens como recebidos (quem preserva/valida é o caso de uso)', () => {
    const f = ls();
    const doc = { version: 1, activities: [item(), null, { id: 7 }], extra: 'campo do documento' };
    on(f, () => assert.equal(createCardioRepository().save(doc), true));
    assert.deepEqual(JSON.parse(f.store[KEY]), doc);
  });

  test('cardio repo: documento fora do formato é recusado sem tocar no armazenamento', () => {
    for (const bad of [null, undefined, [], {}, { activities: [] }, { version: 2, activities: [] }, { version: 1, activities: 'x' }]) {
      const f = ls();
      on(f, () => assert.equal(createCardioRepository().save(bad), false));
      assert.deepEqual(f.log, [], JSON.stringify(bad));
    }
    assert.equal(isCardioDocument(DOC()), true);
  });

  test('cardio repo: aba sem controle (canWrite false) não lê nem grava', () => {
    const f = ls({ [KEY]: JSON.stringify(DOC()) });
    on(f, () => assert.equal(createCardioRepository({ canWrite: () => false }).save(DOC([item()])), false));
    assert.deepEqual(f.log, []);
    assert.equal(f.store[KEY], JSON.stringify(DOC()));
  });

  test('cardio repo: armazenamento inacessível → "unavailable"; save devolve false e avisa uma vez', () => {
    const calls = [];
    const f = ls({}, { throwGet: true });
    on(f, () => {
      const r = createCardioRepository({ onSaveError: k => calls.push(k) });
      assert.deepEqual(r.read(), { state: 'unavailable' });
      assert.equal(r.load(), null);
      assert.equal(r.save(DOC()), false);
    });
    assert.deepEqual(calls, [KEY]);
    assert.deepEqual(f.store, {});
  });

  test('cardio repo: conta grava em acct:<id>:cardio_v1 mesmo com a chave local ilegível, que fica intacta', () => {
    const A = 'conta-a';
    const keyFor = k => S.scopedKey({ mode: 'account', accountId: A }, k);
    const f = ls({ [KEY]: 'LOCAL ILEGÍVEL' });
    on(f, () => {
      const r = createCardioRepository({ keyFor });
      assert.deepEqual(r.read(), { state: 'missing' });
      assert.equal(r.save(DOC([item()])), true);
      assert.deepEqual(r.read(), { state: 'ok', data: DOC([item()]) });
    });
    assert.equal(f.store[KEY], 'LOCAL ILEGÍVEL');
    assert.ok(f.log.every(([, k]) => k === `acct:${A}:${KEY}`), 'a chave local nunca foi acessada');
  });

  // ── Casos de uso ──
  const NOW = new Date(2026, 11, 5, 15, 30);   // 05/12/2026 15:30, hora local
  const FORM = { type: 'corrida', distance: '5,25', hours: '', minutes: '27', seconds: '30', date: '2026-12-04', notes: ' parque ' };
  function uc(seed, opts = {}) {
    const f = ls(seed === undefined ? {} : { [KEY]: typeof seed === 'string' ? seed : JSON.stringify(seed) }, opts);
    const calls = [];
    let clock = opts.now ?? NOW;
    const repo = createCardioRepository({ onSaveError: k => calls.push(k), canWrite: opts.canWrite });
    const cardio = makeCardioUseCases({ repository: repo, now: () => clock });
    const run = fn => on(f, () => fn(cardio));
    const saved = () => JSON.parse(f.store[KEY]);
    return { f, calls, run, saved, setNow: d => { clock = d; } };
  }

  test('cardio UC: exportado pelo índice dos casos de uso; não recebe XP, hábitos nem notifier', () => {
    assert.equal(appUC.makeCardioUseCases, makeCardioUseCases);
    for (const f of ['../application/useCases/cardioUseCases.js', '../adapters/driven/cardioRepository.js']) {
      const code = fs.readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      for (const banned of ['playerUC', 'addXp', 'xpLedger', 'habit', 'HABIT_CONFIGS', 'notifier', 'sched_v2', 'fetch(']) {
        assert.ok(!code.includes(banned), `${f} usa ${banned}`);
      }
    }
  });

  test('cardio UC: list sem chave é vazio e não grava nada', () => {
    const t = uc();
    assert.deepEqual(t.run(c => c.list()), { status: 'ok', activities: [], invalidCount: 0 });
    assert.deepEqual(t.f.store, {});
  });

  test('cardio UC: list ordena (mais recente primeiro) e conta os ilegíveis', () => {
    const t = uc(DOC([item({ id: 'old', date: '2026-11-20' }), { id: 'quebrado' }, item({ id: 'new', date: '2026-12-03' }), null]));
    const r = t.run(c => c.list());
    assert.equal(r.status, 'ok');
    assert.deepEqual(r.activities.map(a => a.id), ['new', 'old']);
    assert.equal(r.invalidCount, 2);
  });

  test('cardio UC: list com chave ilegível ou indisponível informa o estado', () => {
    assert.deepEqual(uc('quebrado').run(c => c.list()), { status: 'unreadable', activities: [], invalidCount: 0 });
    assert.deepEqual(uc(undefined, { throwGet: true }).run(c => c.list()), { status: 'unavailable', activities: [], invalidCount: 0 });
  });

  test('cardio UC: add válido cria o documento com o registro (UUID, createdAt = agora, valores convertidos)', () => {
    const t = uc();
    const r = t.run(c => c.add(FORM));
    assert.equal(r.ok, true);
    assert.match(r.activity.id, UUID);
    assert.deepEqual(t.saved(), DOC([r.activity]));
    assert.deepEqual({ ...r.activity, id: 'X' }, { id: 'X', type: 'corrida', date: '2026-12-04', distanceM: 5250, durationS: 1650, notes: 'parque', createdAt: NOW.toISOString(), updatedAt: NOW.toISOString() });
    assert.deepEqual(t.calls, []);
  });

  test('cardio UC: add inválido devolve os erros e não cria a chave', () => {
    const t = uc();
    const r = t.run(c => c.add({ ...FORM, distance: '0', date: '2026-12-06' }));
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'invalid');
    assert.deepEqual(r.errors.map(e => e.field), ['distance', 'date']);
    assert.deepEqual(t.f.store, {});
  });

  test('cardio UC: "hoje" vem do relógio local (data de amanhã recusada, de hoje aceita)', () => {
    const t = uc(undefined, { now: new Date(2026, 11, 5, 23, 50) });   // 23h50 local: em UTC já seria dia 6
    assert.equal(t.run(c => c.add({ ...FORM, date: '2026-12-06' })).reason, 'invalid');
    assert.equal(t.run(c => c.add({ ...FORM, date: '2026-12-05' })).ok, true);
  });

  test('cardio UC: add repetido com o mesmo id (duplo envio) não cria um segundo registro', () => {
    const t = uc();
    const id = '11111111-1111-4111-8111-111111111111';
    const first = t.run(c => c.add(FORM, { id }));
    const sets = t.f.log.filter(([op]) => op === 'set').length;
    const again = t.run(c => c.add(FORM, { id }));
    assert.equal(first.activity.id, id);
    assert.deepEqual(again, { ok: true, activity: first.activity, duplicate: true });
    assert.equal(t.f.log.filter(([op]) => op === 'set').length, sets, 'nada gravado na repetição');
    assert.equal(t.saved().activities.length, 1);
  });

  test('cardio UC: add preserva registros ilegíveis e campos desconhecidos exatamente como estavam', () => {
    const seed = { version: 1, extra: { de: 'outra versão' }, activities: [{ id: 'quebrado', distanceM: 'x' }, item({ futuro: [1, 2] }), null] };
    const t = uc(seed);
    const r = t.run(c => c.add(FORM));
    assert.deepEqual(t.saved(), { ...seed, activities: [...seed.activities, r.activity] });
  });

  test('cardio UC: add lê o armazenamento de novo a cada vez (gravação de fora não se perde)', () => {
    const t = uc();
    t.run(c => c.add(FORM));
    const outside = item({ id: 'de-fora' });
    t.f.store[KEY] = JSON.stringify(DOC([...t.saved().activities, outside]));
    t.run(c => c.add({ ...FORM, type: 'caminhada', distance: '3', minutes: '36', seconds: '' }));
    assert.deepEqual(t.saved().activities.map(a => a.id).includes('de-fora'), true);
    assert.equal(t.saved().activities.length, 3);
  });

  test('cardio UC: chave ilegível — add, update e remove recusam e a deixam byte a byte', () => {
    for (const raw of UNREADABLE) {
      const t = uc(raw);
      assert.deepEqual(t.run(c => c.add(FORM)), { ok: false, reason: 'unreadable' }, raw);
      assert.deepEqual(t.run(c => c.update('a1', FORM)), { ok: false, reason: 'unreadable' }, raw);
      assert.deepEqual(t.run(c => c.remove('a1')), { ok: false, reason: 'unreadable' }, raw);
      assert.equal(t.f.store[KEY], raw);
      assert.ok(!t.f.log.some(([op]) => op === 'set'));
      assert.deepEqual(t.calls, []);
    }
  });

  test('cardio UC: armazenamento indisponível — nada gravado', () => {
    const t = uc(undefined, { throwGet: true });
    assert.deepEqual(t.run(c => c.add(FORM)), { ok: false, reason: 'unavailable' });
    assert.deepEqual(t.run(c => c.remove('a1')), { ok: false, reason: 'unavailable' });
    assert.deepEqual(t.f.store, {});
  });

  test('cardio UC: falha do navegador ao gravar → reason "save", aviso central, nada muda', () => {
    const seed = DOC([item()]);
    const t = uc(seed, { throwSet: true });
    assert.deepEqual(t.run(c => c.add(FORM)), { ok: false, reason: 'save' });
    assert.deepEqual(t.run(c => c.remove('a1')), { ok: false, reason: 'save' });
    assert.equal(t.f.store[KEY], JSON.stringify(seed));
    assert.deepEqual(t.calls, [KEY, KEY]);
  });

  test('cardio UC: aba sem controle → reason "save", nada gravado', () => {
    const t = uc(DOC([item()]), { canWrite: () => false });
    assert.deepEqual(t.run(c => c.add(FORM)), { ok: false, reason: 'save' });
    assert.ok(!t.f.log.some(([op]) => op === 'set'));
  });

  test('cardio UC: update edita no lugar — mantém id, createdAt, posição e campos desconhecidos; atualiza updatedAt', () => {
    const seed = DOC([item({ id: 'x' }), item({ id: 'a1', futuro: 'mantido' }), { id: 'quebrado' }]);
    const t = uc(seed);
    const later = new Date(2026, 11, 5, 18, 0);
    t.setNow(later);
    const r = t.run(c => c.update('a1', { ...FORM, type: 'caminhada', distance: '4', minutes: '40', seconds: '', notes: 'editado' }));
    assert.equal(r.ok, true);
    const saved = t.saved();
    assert.deepEqual(saved.activities[0], seed.activities[0], 'outro registro intacto');
    assert.deepEqual(saved.activities[2], seed.activities[2], 'ilegível intacto');
    assert.deepEqual(saved.activities[1], {
      id: 'a1', type: 'caminhada', date: '2026-12-04', distanceM: 4000, durationS: 2400, notes: 'editado',
      createdAt: '2026-12-01T10:00:00.000Z', updatedAt: later.toISOString(), futuro: 'mantido',
    });
    assert.deepEqual(r.activity, saved.activities[1]);
  });

  test('cardio UC: update de id inexistente ou de registro ilegível → not_found, nada gravado', () => {
    const t = uc(DOC([item(), { id: 'quebrado', type: 'corrida' }]));
    assert.deepEqual(t.run(c => c.update('nao-existe', FORM)), { ok: false, reason: 'not_found' });
    assert.deepEqual(t.run(c => c.update('quebrado', FORM)), { ok: false, reason: 'not_found' });
    assert.ok(!t.f.log.some(([op]) => op === 'set'));
  });

  test('cardio UC: update com entrada inválida devolve os erros e não grava', () => {
    const seed = DOC([item()]);
    const t = uc(seed);
    const r = t.run(c => c.update('a1', { ...FORM, minutes: '1', seconds: '' }));   // 5,25 km em 1 min
    assert.equal(r.reason, 'invalid');
    assert.deepEqual(r.errors.map(e => e.field), ['pace']);
    assert.equal(t.f.store[KEY], JSON.stringify(seed));
  });

  test('cardio UC: remove exclui só aquele registro; o resto fica como estava', () => {
    const seed = { version: 1, extra: 1, activities: [item({ id: 'x' }), { id: 'quebrado' }, item({ id: 'a1' }), item({ id: 'z' })] };
    const t = uc(seed);
    const r = t.run(c => c.remove('a1'));
    assert.equal(r.ok, true);
    assert.equal(r.activity.id, 'a1');
    assert.deepEqual(t.saved(), { ...seed, activities: [seed.activities[0], seed.activities[1], seed.activities[3]] });
    assert.deepEqual(t.run(c => c.remove('a1')), { ok: false, reason: 'not_found' }, 'segunda exclusão não acha nada');
    assert.deepEqual(t.run(c => c.remove('quebrado')), { ok: false, reason: 'not_found' }, 'ilegível nunca é excluído por aqui');
  });

  // ── C4: editar e excluir — cenários que faltavam ──
  test('cardio UC (C4): update — indisponível, falha do navegador e aba sem controle não mudam nada', () => {
    assert.deepEqual(uc(undefined, { throwGet: true }).run(c => c.update('a1', FORM)), { ok: false, reason: 'unavailable' });
    const seed = DOC([item()]);
    const t = uc(seed, { throwSet: true });
    assert.deepEqual(t.run(c => c.update('a1', FORM)), { ok: false, reason: 'save' });
    assert.equal(t.f.store[KEY], JSON.stringify(seed));
    assert.deepEqual(t.calls, [KEY], 'aviso central uma vez');
    const locked = uc(seed, { canWrite: () => false });
    assert.deepEqual(locked.run(c => c.update('a1', FORM)), { ok: false, reason: 'save' });
    assert.deepEqual(locked.run(c => c.remove('a1')), { ok: false, reason: 'save' });
    assert.ok(!locked.f.log.some(([op]) => op === 'set'));
    assert.equal(locked.f.store[KEY], JSON.stringify(seed));
  });

  test('cardio UC (C4): sem chave nenhuma, update e remove dão not_found e a chave não nasce', () => {
    const t = uc();
    assert.deepEqual(t.run(c => c.update('a1', FORM)), { ok: false, reason: 'not_found' });
    assert.deepEqual(t.run(c => c.remove('a1')), { ok: false, reason: 'not_found' });
    assert.deepEqual(t.f.store, {});
  });

  test('cardio UC (C4): registro excluído por fora depois de listado — update dá not_found e NÃO o recria', () => {
    const t = uc(DOC([item({ id: 'x' }), item({ id: 'a1' })]));
    assert.equal(t.run(c => c.list()).activities.length, 2, 'a tela mostrou os dois');
    t.f.store[KEY] = JSON.stringify(DOC([item({ id: 'x' })]));   // outra aba excluiu a1
    const before = t.f.store[KEY];
    assert.deepEqual(t.run(c => c.update('a1', FORM)), { ok: false, reason: 'not_found' });
    assert.deepEqual(t.run(c => c.remove('a1')), { ok: false, reason: 'not_found' });
    assert.equal(t.f.store[KEY], before, 'nada gravado');
    assert.equal(t.run(c => c.get('a1')), null);
  });

  test('cardio UC (C4): registro que virou ilegível por fora não é editado nem excluído (fica byte a byte)', () => {
    const t = uc(DOC([item()]));
    const broken = { ...item(), distanceM: 'x' };
    t.f.store[KEY] = JSON.stringify(DOC([broken]));
    const before = t.f.store[KEY];
    assert.deepEqual(t.run(c => c.update('a1', FORM)), { ok: false, reason: 'not_found' });
    assert.deepEqual(t.run(c => c.remove('a1')), { ok: false, reason: 'not_found' });
    assert.equal(t.f.store[KEY], before);
  });

  test('cardio UC (C4): editar duas vezes mantém id e createdAt, renova updatedAt e não duplica', () => {
    const t = uc(DOC([item()]));
    t.setNow(new Date(2026, 11, 5, 9, 0));
    t.run(c => c.update('a1', { ...FORM, notes: 'primeira' }));
    const t2 = new Date(2026, 11, 5, 10, 0);
    t.setNow(t2);
    const r = t.run(c => c.update('a1', { ...FORM, notes: 'segunda' }));
    const saved = t.saved().activities;
    assert.equal(saved.length, 1);
    assert.equal(saved[0].id, 'a1');
    assert.equal(saved[0].createdAt, '2026-12-01T10:00:00.000Z');
    assert.equal(saved[0].updatedAt, t2.toISOString());
    assert.equal(saved[0].notes, 'segunda');
    assert.deepEqual(r.activity, saved[0]);
  });

  test('cardio UC (C4): excluir depois de uma edição feita por fora exclui o registro atual (pelo id) e preserva o resto', () => {
    const seed = { version: 1, extra: 'x', activities: [item({ id: 'a1' }), { id: 'quebrado' }, item({ id: 'z' })] };
    const t = uc(seed);
    const edited = { ...seed, activities: [item({ id: 'a1', notes: 'editado por fora' }), seed.activities[1], seed.activities[2]] };
    t.f.store[KEY] = JSON.stringify(edited);
    const r = t.run(c => c.remove('a1'));
    assert.equal(r.ok, true);
    assert.equal(r.activity.notes, 'editado por fora');
    assert.deepEqual(t.saved(), { ...seed, activities: [seed.activities[1], seed.activities[2]] });
  });

  test('cardio UI (C4): o renderer só edita e exclui pelos casos de uso — sem XP, hábitos ou localStorage', () => {
    const code = fs.readFileSync(new URL('../adapters/driving/ui/cardioRenderer.js', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const banned of ['localStorage', 'playerUC', 'addXp', 'xpLedger', 'habit', 'sched_v2', 'fetch(']) {
      assert.ok(!code.includes(banned), `cardioRenderer usa ${banned}`);
    }
    assert.ok(code.includes('cardioUC.update('));
    assert.ok(code.includes('cardioUC.remove('));
    assert.ok(/if \(!confirm\(msg\)\) return/.test(code), 'excluir passa pela confirmação antes de qualquer gravação');
  });

  test('cardio UC: get devolve o registro válido pelo id, ou null', () => {
    const t = uc(DOC([item(), { id: 'quebrado' }]));
    assert.deepEqual(t.run(c => c.get('a1')), item());
    assert.equal(t.run(c => c.get('quebrado')), null);
    assert.equal(t.run(c => c.get('nada')), null);
    assert.equal(uc().run(c => c.get('a1')), null);
  });
}

console.log('\n[Cardio V1 — evolução (C5)]');
{
  const A = await import('../domain/services/cardioProgressAnalyzer.js');
  const mk = (id, type, date, distanceM, durationS, createdAt = `${date}T10:00:00.000Z`) =>
    ({ id, type, date, distanceM, durationS, notes: '', createdAt, updatedAt: createdAt });
  const TODAY = '2026-12-05';   // sábado; semana atual começa em 30/11
  const ACTS = [
    mk('a', 'corrida', '2026-12-04', 5250, 1650),     // 5:14/km
    mk('b', 'caminhada', '2026-12-02', 3000, 2160),   // 12:00/km
    mk('c', 'corrida', '2026-11-26', 8000, 2700),     // 5:37/km
    mk('d', 'caminhada', '2026-11-18', 4000, 2700),   // 11:15/km
    mk('e', 'corrida', '2026-09-01', 10000, 2800),    // 4:40/km, fora das 8 semanas
  ];
  const frozen = () => JSON.stringify(ACTS);
  const before = frozen();

  test('C5 cardioProgress: todas — total, contagem, 8 semanas e melhor ritmo de cada tipo, separados', () => {
    const p = A.cardioProgress(ACTS, TODAY);
    assert.equal(p.type, 'todas');
    assert.equal(p.count, 5);
    assert.equal(p.totalDistanceM, 30250, 'total inclui atividades fora das 8 semanas');
    assert.equal(p.weeks.length, 8);
    assert.equal(p.weeks[0].weekStart, '2026-10-12');
    assert.equal(p.weeks[7].weekStart, '2026-11-30');
    assert.equal(p.weeks[7].weekEnd, '2026-12-06');
    assert.deepEqual(p.weeks.map(w => w.distanceM), [0, 0, 0, 0, 0, 4000, 8000, 8250]);
    assert.equal(p.weeksDistanceM, 20250);
    assert.deepEqual(Object.keys(p.bestPace), ['corrida', 'caminhada']);
    assert.deepEqual(p.bestPace.corrida, { secPerKm: 280, activityId: 'e', date: '2026-09-01' });
    assert.deepEqual(p.bestPace.caminhada, { secPerKm: 675, activityId: 'd', date: '2026-11-18' });
    assert.equal(frozen(), before, 'não altera a lista');
  });

  test('C5 cardioProgress: filtro corrida/caminhada vale para total, contagem, semanas e melhor ritmo', () => {
    const c = A.cardioProgress(ACTS, TODAY, 'corrida');
    assert.equal(c.count, 3);
    assert.equal(c.totalDistanceM, 23250);
    assert.deepEqual(c.weeks.map(w => w.distanceM), [0, 0, 0, 0, 0, 0, 8000, 5250]);
    assert.deepEqual(Object.keys(c.bestPace), ['corrida']);
    const w = A.cardioProgress(ACTS, TODAY, 'caminhada');
    assert.equal(w.count, 2);
    assert.equal(w.totalDistanceM, 7000);
    assert.deepEqual(w.weeks.map(x => x.count), [0, 0, 0, 0, 0, 1, 0, 1]);
    assert.deepEqual(Object.keys(w.bestPace), ['caminhada']);
    assert.equal(w.bestPace.caminhada.activityId, 'd');
  });

  test('C5 cardioProgress: filtro desconhecido vira "todas"; lista vazia dá zeros e ritmo null', () => {
    assert.equal(A.cardioProgress(ACTS, TODAY, 'natacao').type, 'todas');
    assert.equal(A.cardioProgress(ACTS, TODAY, undefined).count, 5);
    const z = A.cardioProgress([], TODAY);
    assert.equal(z.count, 0);
    assert.equal(z.totalDistanceM, 0);
    assert.equal(z.weeksDistanceM, 0);
    assert.equal(z.weeks.length, 8);
    assert.deepEqual(z.bestPace, { corrida: null, caminhada: null });
    assert.deepEqual(A.cardioProgress([mk('x', 'corrida', TODAY, 5000, 1500)], TODAY, 'caminhada').bestPace, { caminhada: null });
  });

  test('C5 cardioProgress: empate no melhor ritmo fica com a mais antiga; ids repetidos não trocam a data', () => {
    const list = [mk('z', 'corrida', '2026-12-03', 5000, 1500), mk('z', 'corrida', '2026-11-30', 10000, 3000), mk('y', 'corrida', '2026-12-01', 5000, 1500, '2026-12-01T08:00:00.000Z')];
    assert.deepEqual(A.cardioProgress(list, TODAY).bestPace.corrida, { secPerKm: 300, activityId: 'z', date: '2026-11-30' });
  });

  test('C5 cardioProgress: atividade com data futura entra no total, mas não no gráfico', () => {
    const p = A.cardioProgress([mk('f', 'corrida', '2026-12-06', 5000, 1500)], TODAY);
    assert.equal(p.totalDistanceM, 5000);
    assert.equal(p.weeksDistanceM, 0);
  });

  test('C5 renderer: Evolução só lê (sem localStorage, XP ou hábitos) e o filtro não grava nada', () => {
    const code = fs.readFileSync(new URL('../adapters/driving/ui/cardioRenderer.js', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const setFilter = code.slice(code.indexOf('function setFilter'), code.indexOf('function _clearErrors'));
    assert.ok(setFilter.length > 0);
    for (const banned of ['cardioUC.add', 'cardioUC.update', 'cardioUC.remove', 'localStorage', 'notifier']) {
      assert.ok(!setFilter.includes(banned), `setFilter usa ${banned}`);
    }
    assert.ok(code.includes('cardioProgress(view.activities, day, _filter)'), 'Evolução usa a mesma lista do histórico');
  });
}

// ── Etapa 10: autenticação no Supabase (cliente próprio, sem rede real) ──────
console.log('\n[Etapa 10 — autenticação (supabaseAuth, com fetch falso)]');
{
  const A = await import('../adapters/driven/supabaseAuth.js');
  const { resolveScope } = await import('../domain/services/storageScope.js');
  const { createAuthSession } = await import('../adapters/driven/authSession.js');
  const UID = '11111111-2222-4333-8444-555555555555';
  const NOW = Date.UTC(2026, 11, 7, 12, 0, 0);
  const jwt = (p) => `h.${Buffer.from(JSON.stringify(p)).toString('base64url')}.s`;
  const TOKENS = { access_token: jwt({ sub: UID, email: 'ana@exemplo.com', exp: NOW / 1000 + 3600 }), refresh_token: 'r1', expires_in: 3600, user: { id: UID, email: 'ana@exemplo.com' } };
  const memStorage = (seed = {}) => {
    const m = new Map(Object.entries(seed));
    return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  };
  /** routes: { '/auth/v1/token': {status, body} | (url, init) => … | 'offline' } */
  const fakeNet = (routes = {}) => {
    const calls = [];
    const fetchFn = async (url, init) => {
      const u = new URL(url);
      calls.push({ path: u.pathname, query: Object.fromEntries(u.searchParams), method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
      let r = routes[u.pathname];
      if (typeof r === 'function') r = r(u, init);
      if (!r || r === 'offline') throw new TypeError('Failed to fetch');
      return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => { if (r.body === undefined) throw new Error('vazio'); return r.body; } };
    };
    return { calls, fetchFn };
  };
  const make = ({ routes, seed, hash = '', search = '?conta=1' } = {}) => {
    const net = fakeNet(routes);
    const storage = memStorage(seed);
    const replaced = [];
    const auth = A.createSupabaseAuth({
      url: 'https://proj.supabase.co/', anonKey: 'anon-publica', fetchFn: net.fetchFn, storage, now: () => NOW,
      location: { origin: 'http://localhost:3000', pathname: '/', search, hash },
      history: { replaceState: (...a) => replaced.push(a) }, events: { addEventListener() {} },
    });
    return { auth, net, storage, replaced, saved: () => JSON.parse(storage.m.get(A.AUTH_KEY) ?? 'null') };
  };
  const session = (f = {}) => JSON.stringify({ v: 1, access_token: TOKENS.access_token, refresh_token: 'r1', expires_at: NOW / 1000 + 3600, user: { id: UID, email: 'ana@exemplo.com' }, ...f });
  const etests = [];
  const etest = (name, fn) => etests.push([name, fn]);

  etest('criar o cliente não faz requisição nem grava; sem sessão → getSession null', async () => {
    const t = make();
    assert.equal(t.auth.getSession(), null);
    assert.equal(t.auth.user(), null);
    assert.equal(t.net.calls.length, 0);
    assert.equal(t.storage.m.size, 0);
    assert.equal(t.auth.redirectTo, 'http://localhost:3000/?conta=1');
  });

  etest('entrar: POST /auth/v1/token com a chave anon; grava tf_auth_v1 e vira o escopo da conta', async () => {
    const t = make({ routes: { '/auth/v1/token': { status: 200, body: TOKENS } } });
    assert.deepEqual(await t.auth.signIn(' ana@exemplo.com ', 'segredo123'), { ok: true });
    const c = t.net.calls[0];
    assert.equal(c.method, 'POST');
    assert.deepEqual(c.query, { grant_type: 'password' });
    assert.deepEqual(c.body, { email: 'ana@exemplo.com', password: 'segredo123' });
    assert.equal(c.headers.apikey, 'anon-publica');
    assert.equal(c.headers.Authorization, undefined, 'a chave publicável nunca vai como Bearer');
    assert.deepEqual(t.saved(), { v: 1, access_token: TOKENS.access_token, refresh_token: 'r1', expires_at: NOW / 1000 + 3600, user: { id: UID, email: 'ana@exemplo.com' } });
    assert.deepEqual(t.auth.getSession(), { accountId: UID });
    assert.deepEqual(resolveScope(createAuthSession(t.auth)), { mode: 'account', accountId: UID });
  });

  etest('entrar com erro: mensagens neutras e nada gravado', async () => {
    const cases = [
      [{ status: 400, body: { error_code: 'invalid_credentials', msg: 'Invalid login credentials' } }, A.AUTH_MESSAGES.credentials],
      [{ status: 400, body: { error: 'invalid_grant', error_description: 'Invalid login credentials' } }, A.AUTH_MESSAGES.credentials],
      [{ status: 400, body: { error_code: 'email_not_confirmed', msg: 'Email not confirmed' } }, A.AUTH_MESSAGES.notConfirmed],
      [{ status: 429, body: {} }, A.AUTH_MESSAGES.rate],
      [{ status: 500, body: {} }, A.AUTH_MESSAGES.generic],
      ['offline', A.AUTH_MESSAGES.network],
    ];
    for (const [resp, msg] of cases) {
      const t = make({ routes: { '/auth/v1/token': resp } });
      assert.deepEqual(await t.auth.signIn('ana@exemplo.com', 'x'), { ok: false, message: msg });
      assert.equal(t.storage.m.size, 0);
    }
    const t = make();
    assert.deepEqual(await t.auth.signIn('sem-arroba', 'x'), { ok: false, message: A.AUTH_MESSAGES.email });
    assert.equal(t.net.calls.length, 0, 'e-mail inválido nem chega à rede');
  });

  etest('criar conta: resposta neutra (e-mail novo ou já usado), redirect sempre para a própria página', async () => {
    for (const resp of [{ status: 200, body: { id: UID, email: 'ana@exemplo.com' } }, { status: 422, body: { error_code: 'user_already_exists' } }]) {
      const t = make({ routes: { '/auth/v1/signup': resp } });
      assert.deepEqual(await t.auth.signUp('ana@exemplo.com', 'segredo123'), { ok: true, signedIn: false });
      assert.deepEqual(t.net.calls[0].query, { redirect_to: 'http://localhost:3000/?conta=1' });
      assert.equal(t.storage.m.has(A.AUTH_KEY), false, 'não entra sem confirmar');
      // PKCE: o segredo fica neste navegador; o servidor recebe só o resumo S256
      const pk = JSON.parse(t.storage.m.get(A.PKCE_KEY));
      assert.equal(pk.type, 'signup');
      assert.match(pk.verifier, /^[A-Za-z0-9_-]{43}$/);
      assert.equal(t.net.calls[0].body.code_challenge, await A.codeChallenge(pk.verifier));
      assert.equal(t.net.calls[0].body.code_challenge_method, 's256');
      assert.ok(!JSON.stringify(t.net.calls[0].body).includes(pk.verifier), 'o segredo nunca vai para a rede');
    }
    const t = make();
    assert.deepEqual(await t.auth.signUp('ana@exemplo.com', 'curta'), { ok: false, message: A.AUTH_MESSAGES.weak });
    assert.equal(t.net.calls.length, 0, 'senha curta nem chega à rede');
    const direct = make({ routes: { '/auth/v1/signup': { status: 200, body: TOKENS } } });
    assert.deepEqual(await direct.auth.signUp('ana@exemplo.com', 'segredo123'), { ok: true, signedIn: true });
    assert.equal(direct.saved().user.id, UID);
    assert.equal(direct.storage.m.has(A.PKCE_KEY), false, 'entrou direto: o segredo PKCE não fica sobrando');
  });

  etest('esqueci a senha: resposta neutra; e-mail inválido não vai para a rede', async () => {
    for (const resp of [{ status: 200, body: {} }, { status: 400, body: { msg: 'x' } }]) {
      const t = make({ routes: { '/auth/v1/recover': resp } });
      assert.deepEqual(await t.auth.requestPasswordReset('ana@exemplo.com'), { ok: true });
      assert.deepEqual(t.net.calls[0].query, { redirect_to: 'http://localhost:3000/?conta=1' });
      assert.equal(JSON.parse(t.storage.m.get(A.PKCE_KEY)).type, 'recovery');
      assert.equal(t.net.calls[0].body.code_challenge_method, 's256');
    }
    assert.deepEqual(await make({ routes: { '/auth/v1/recover': { status: 429, body: {} } } }).auth.requestPasswordReset('ana@exemplo.com'), { ok: false, message: A.AUTH_MESSAGES.rate });
    const t = make();
    assert.equal((await t.auth.requestPasswordReset('x')).ok, false);
    assert.equal(t.net.calls.length, 0);
  });

  etest('sair apaga só a sessão do aparelho, mesmo sem rede; os dados da conta ficam', async () => {
    const t = make({ seed: { [A.AUTH_KEY]: session(), [`acct:${UID}:sched_v2`]: '{"player":{}}', sched_v2: '{"player":{}}' } });
    assert.deepEqual(await t.auth.signOut(), { ok: true });
    assert.equal(t.storage.m.has(A.AUTH_KEY), false);
    assert.equal(t.storage.m.get(`acct:${UID}:sched_v2`), '{"player":{}}');
    assert.equal(t.storage.m.get('sched_v2'), '{"player":{}}');
    assert.equal(t.auth.getSession(), null);
    assert.equal(t.net.calls[0]?.path, '/auth/v1/logout', 'tenta invalidar o token (melhor esforço)');
  });

  etest('renovar: longe de expirar não chama a rede; perto, renova; recusado → expirada, conta mantida', async () => {
    const far = make({ seed: { [A.AUTH_KEY]: session() } });
    assert.deepEqual(await far.auth.refreshIfNeeded(), { ok: true });
    assert.equal(far.net.calls.length, 0);
    const near = make({ seed: { [A.AUTH_KEY]: session({ expires_at: NOW / 1000 + 30 }) }, routes: { '/auth/v1/token': { status: 200, body: { ...TOKENS, refresh_token: 'r2' } } } });
    assert.deepEqual(await near.auth.refreshIfNeeded(), { ok: true, refreshed: true });
    assert.deepEqual(near.net.calls[0].body, { refresh_token: 'r1' });
    assert.equal(near.saved().refresh_token, 'r2');
    const denied = make({ seed: { [A.AUTH_KEY]: session({ expires_at: NOW / 1000 - 10 }) }, routes: { '/auth/v1/token': { status: 400, body: { error_code: 'refresh_token_not_found' } } } });
    assert.deepEqual(await denied.auth.refreshIfNeeded(), { ok: false, expired: true });
    assert.equal(denied.saved().expired, true);
    assert.deepEqual(denied.auth.getSession(), { accountId: UID }, 'a conta (e seus dados no aparelho) continua');
    assert.equal(denied.auth.user().expired, true);
    const offline = make({ seed: { [A.AUTH_KEY]: session({ expires_at: NOW / 1000 - 10 }) }, routes: { '/auth/v1/token': 'offline' } });
    const before = offline.storage.m.get(A.AUTH_KEY);
    assert.deepEqual(await offline.auth.refreshIfNeeded(), { ok: false, offline: true });
    assert.equal(offline.storage.m.get(A.AUTH_KEY), before, 'sem rede nada muda');
  });

  etest('nova senha: PUT /auth/v1/user com o token; mesma senha e sessão expirada têm mensagem própria', async () => {
    const t = make({ seed: { [A.AUTH_KEY]: session() }, routes: { '/auth/v1/user': { status: 200, body: {} } } });
    assert.deepEqual(await t.auth.updatePassword('novaSenha123'), { ok: true });
    assert.equal(t.net.calls[0].method, 'PUT');
    assert.equal(t.net.calls[0].headers.Authorization, `Bearer ${TOKENS.access_token}`);
    const same = make({ seed: { [A.AUTH_KEY]: session() }, routes: { '/auth/v1/user': { status: 422, body: { error_code: 'same_password' } } } });
    assert.deepEqual(await same.auth.updatePassword('novaSenha123'), { ok: false, message: A.AUTH_MESSAGES.samePassword });
    const exp = make({ seed: { [A.AUTH_KEY]: session({ expired: true }) } });
    assert.deepEqual(await exp.auth.updatePassword('novaSenha123'), { ok: false, message: A.AUTH_MESSAGES.expired });
    assert.equal(exp.net.calls.length, 0);
  });

  etest('PKCE: link com ?code= troca pela sessão com o segredo deste navegador, limpa o endereço e diz o tipo', async () => {
    const VER = A.newCodeVerifier();
    const pkce = (type) => JSON.stringify({ v: 1, verifier: VER, type, createdAt: NOW });
    const t = make({ search: '?conta=1&code=cod-123', seed: { [A.PKCE_KEY]: pkce('recovery') }, routes: { '/auth/v1/token': { status: 200, body: TOKENS } } });
    assert.deepEqual(await t.auth.consumeRedirect(), { type: 'recovery' });
    assert.deepEqual(t.net.calls[0].query, { grant_type: 'pkce' });
    assert.deepEqual(t.net.calls[0].body, { auth_code: 'cod-123', code_verifier: VER });
    assert.deepEqual(t.replaced, [[null, '', '/?conta=1']], 'o código sai da barra de endereço; ?conta=1 fica');
    assert.equal(t.saved().user.id, UID);
    assert.equal(t.storage.m.has(A.PKCE_KEY), false, 'o segredo é usado uma vez só');
    const signup = make({ search: '?conta=1&code=c', seed: { [A.PKCE_KEY]: pkce('signup') }, routes: { '/auth/v1/token': { status: 200, body: TOKENS } } });
    assert.deepEqual(await signup.auth.consumeRedirect(), { type: 'signup' });
    assert.equal(await make().auth.consumeRedirect(), null, 'sem código nem erro: nada');
  });

  etest('PKCE: link pedido em OUTRO navegador (sem o segredo) não entra — nem chega ao servidor', async () => {
    const t = make({ search: '?conta=1&code=cod-do-atacante' });
    assert.deepEqual(await t.auth.consumeRedirect(), { type: 'error', message: A.AUTH_MESSAGES.otherBrowser });
    assert.equal(t.net.calls.length, 0);
    assert.equal(t.storage.m.has(A.AUTH_KEY), false);
    assert.deepEqual(t.replaced, [[null, '', '/?conta=1']]);
  });

  etest('formato implícito (#access_token=…) é recusado: sem sessão (contra login forjado por link)', async () => {
    const hash = `#access_token=${TOKENS.access_token}&refresh_token=r9&expires_in=3600&token_type=bearer&type=signup`;
    const t = make({ hash });
    assert.deepEqual(await t.auth.consumeRedirect(), { type: 'error', message: A.AUTH_MESSAGES.badLink });
    assert.equal(t.storage.m.size, 0);
    assert.equal(t.net.calls.length, 0);
    assert.deepEqual(t.replaced, [[null, '', '/?conta=1']], 'o token também sai da barra');
  });

  etest('link com erro, código recusado ou sem rede: aviso e nada gravado; o segredo só some no sucesso', async () => {
    const seed = { [A.PKCE_KEY]: JSON.stringify({ v: 1, verifier: A.newCodeVerifier(), type: 'signup', createdAt: NOW }) };
    for (const [opts, msg] of [
      [{ search: '?conta=1&error=access_denied&error_code=otp_expired' }, A.AUTH_MESSAGES.badLink],
      [{ hash: '#error=access_denied&error_code=otp_expired&error_description=x' }, A.AUTH_MESSAGES.badLink],
      [{ search: '?conta=1&code=c', routes: { '/auth/v1/token': { status: 400, body: { error_code: 'flow_state_not_found' } } } }, A.AUTH_MESSAGES.badLink],
      [{ search: '?conta=1&code=c', routes: { '/auth/v1/token': 'offline' } }, A.AUTH_MESSAGES.network],
    ]) {
      const t = make({ seed, ...opts });
      assert.deepEqual(await t.auth.consumeRedirect(), { type: 'error', message: msg });
      assert.equal(t.storage.m.has(A.AUTH_KEY), false);
    }
  });

  etest('segredo PKCE: 43 caracteres aleatórios; resumo S256 conferido com um vetor conhecido (RFC 7636)', async () => {
    const a = A.newCodeVerifier(); const b = A.newCodeVerifier();
    assert.match(a, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(a, b);
    assert.equal(await A.codeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  etest('sessão gravada ilegível: getSession lança e o escopo fica bloqueado (não cai no local)', async () => {
    for (const raw of ['não é json', '{}', '{"v":1}', session({ user: { id: 'a:b' } }), session({ v: 2 })]) {
      const t = make({ seed: { [A.AUTH_KEY]: raw } });
      assert.throws(() => t.auth.getSession(), raw);
      assert.equal(resolveScope(createAuthSession(t.auth)).mode, 'blocked', raw);
      assert.equal(t.auth.user(), null);
    }
  });

  etest('tf_auth_v1 e tf_auth_pkce_v1 são do aparelho e nunca entram no backup', async () => {
    const S = await import('../domain/services/storageScope.js');
    const { BACKUP_KEYS } = await import('../domain/services/backupBuilder.js');
    for (const k of [A.AUTH_KEY, A.PKCE_KEY]) {
      assert.ok(S.DEVICE_KEYS.includes(k), k);
      assert.ok(!BACKUP_KEYS.includes(k), k);
    }
    assert.equal(S.scopedKey({ mode: 'account', accountId: UID }, A.AUTH_KEY), A.AUTH_KEY);
  });

  for (const [name, fn] of etests) {
    try { await fn(); console.log(`  ✓ ${name}`); passed++; }
    catch (err) { console.error(`  ✗ ${name}`); console.error(`    ${err.message.split('\n').slice(0, 8).join('\n    ')}`); failed++; }
  }
}

// ── Etapa 9: SQL do Supabase alinhado com o motor (estático; o teste real de RLS
//    é supabase/tests/rls.sql, rodado no SQL Editor do projeto) ───────────────
console.log('\n[Etapa 9 — SQL do Supabase (estático)]');
{
  const { SYNC_TABLES } = await import('../domain/services/syncSchema.js');
  const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
  const schema = read('../supabase/migrations/0001_schema.sql');
  const rls = read('../supabase/migrations/0002_rls.sql');
  const fns = read('../supabase/migrations/0003_functions.sql');
  const m4 = read('../supabase/migrations/0004_sync_tables.sql');
  const all = [schema, rls, fns, m4].join('\n');
  // when 'tabela' then 'row'|'append' em tf_sync_table_kind — vale a última
  // definição (0004 substitui a de 0001).
  const kindsOf = (sql) => {
    const body = sql.match(/function public\.tf_sync_table_kind[\s\S]*?\$\$;/)[0];
    return Object.fromEntries([...body.matchAll(/when '([a-z_]+)'\s+then '(row|append)'/g)].map((m) => [m[1], m[2]]));
  };
  const kinds = kindsOf(m4);

  test('Etapa 9: toda tabela do motor é aceita pelo SQL com o mesmo tipo (row/append)', () => {
    for (const t of SYNC_TABLES) assert.equal(kinds[t.table], t.kind, t.table);
  });

  test('Etapa 9/11a/11b: o SQL e o motor aceitam exatamente as mesmas tabelas, nada acadêmico', () => {
    // 11b: cardio_activities (Etapa 9) e as quatro da 11a entraram em SYNC_TABLES.
    const extra = Object.keys(kinds).filter((k) => !SYNC_TABLES.some((t) => t.table === k)).sort();
    assert.deepEqual(extra, []);
    assert.deepEqual(SYNC_TABLES.map((t) => t.table).sort(), Object.keys(kinds).sort());
    for (const banned of ['sched_v2', 'tasks', 'schedule', 'grades', 'routine', 'energy', 'theme', 'tf_owner', 'tf_auth_v1']) assert.ok(!(banned in kinds), banned);
  });

  test('Etapa 11a: 0004 mantém todas as tabelas de 0001 com o mesmo tipo e acrescenta as quatro novas', () => {
    const old = kindsOf(schema);
    for (const [t, k] of Object.entries(old)) assert.equal(kinds[t], k, t);
    assert.deepEqual(
      Object.fromEntries(['profile', 'habit_settings', 'reading_goals', 'habit_days'].map((t) => [t, kinds[t]])),
      { profile: 'row', habit_settings: 'row', reading_goals: 'row', habit_days: 'append' });
  });

  test('Etapa 11a: formato de id das tabelas novas (perfil "me", hábito, hábito:data, ano)', () => {
    const fn = m4.match(/function public\.tf_sync_row_id_ok[\s\S]*?\$\$;/)[0];
    assert.match(fn, /when 'profile'\s+then row_id = 'me'/);
    assert.match(fn, /when 'habit_days'\s+then row_id ~ '\^\[a-z\]\[a-z0-9_\]\{0,31\}:\[0-9\]\{4\}-\[0-9\]\{2\}-\[0-9\]\{2\}\$'/);
    assert.match(fn, /when 'reading_goals'\s+then row_id ~ '\^\[0-9\]\{4\}\$'/);
    assert.match(fn, /else true/);
    // conferido no gatilho de INSERT (qualquer caminho de escrita)
    assert.match(m4, /if not public\.tf_sync_row_id_ok\(new\.tbl, new\.row_id\) then/);
  });

  test('Etapa 11a: o cliente não grava direto (insert/update revogados; só tf_apply_changes)', () => {
    assert.match(m4, /revoke insert, update on public\.sync_rows from authenticated;/);
    assert.match(m4, /revoke insert on public\.sync_ops from authenticated;/);
    assert.match(m4, /revoke usage on sequence public\.tf_sync_seq from authenticated;/);
    assert.ok(!/grant[^;]*(insert|update)[^;]*to authenticated/i.test(m4.replace(/--.*$/gm, '')), '0004 não devolve insert/update');
    // políticas de escrita antigas (só para authenticated) removidas; as novas filtram por auth.uid()
    for (const p of ['sync_rows_insert', 'sync_rows_update', 'sync_ops_insert']) assert.match(m4, new RegExp(`drop policy if exists ${p}\\s+on`), p);
    for (const p of ['sync_rows_insert_rpc', 'sync_rows_update_rpc', 'sync_ops_insert_rpc']) {
      assert.match(m4, new RegExp(`create policy ${p} on public\\.sync_(rows|ops)[\\s\\S]{0,160}\\(select auth\\.uid\\(\\)\\)`), p);
    }
    assert.match(m4, /revoke all on function public\.tf_apply_one\(jsonb, uuid\)\s+from public, anon, authenticated;/);
    assert.match(m4, /grant execute on function public\.tf_apply_changes\(jsonb\)\s+to authenticated;/);
  });

  test('Etapa 11a: ofensiva histórica no servidor — bestStreak nunca diminui; streak só cai com dia mais recente', () => {
    const guard = m4.match(/function public\.tf_sync_rows_guard[\s\S]*?\$\$;/)[0];
    assert.match(guard, /if old\.tbl = 'habit_settings' then/);
    assert.match(guard, /v_best := greatest\(v_old_best, v_new_best, v_in_streak, v_old_streak\);/);
    assert.match(guard, /v_new_day < v_old_day/);
    // só valores válidos contam: número >= 0; dia AAAA-MM-DD
    for (const f of ['streak', 'bestStreak']) {
      assert.ok(guard.includes(`jsonb_typeof(old.fields -> '${f}') = 'number'\n                          and (old.fields ->> '${f}')::numeric >= 0`), f);
    }
    assert.equal(guard.split(`~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`).length - 1, 2, 'dia validado nos dois lados');
    // as garantias de 0001 continuam no gatilho substituto
    for (const s of ["exclusão é sempre lógica", "é só de inserção", "dono, tabela e id de um registro não mudam", 'new.version    := old.version + 1']) assert.ok(guard.includes(s), s);
  });

  test('Etapa 9: chave única de XP e FK resenha→livro, como no servidor falso', () => {
    const xp = SYNC_TABLES.find((t) => t.table === 'xp_events');
    assert.equal(xp.uniqueKey, 'key');
    assert.match(schema, /where tbl = 'xp_events'/);
    assert.match(schema, /\(fields ->> 'key'\)/);
    const rev = SYNC_TABLES.find((t) => t.table === 'reviews');
    assert.deepEqual(rev.parent, { table: 'books', field: 'bookId' });
    assert.match(fns, /v_tbl = 'reviews'[\s\S]{0,200}tbl = 'books' and row_id = v_fields ->> 'bookId'/);
  });

  test('Etapa 9: RLS ligada e forçada em toda tabela criada; anon sem acesso; sem DELETE para o cliente', () => {
    const tables = [...schema.matchAll(/create table if not exists public\.([a-z_]+)/g)].map((m) => m[1]);
    assert.deepEqual(tables, ['sync_rows', 'sync_ops']);
    for (const t of tables) {
      assert.match(rls, new RegExp(`alter table public\\.${t}\\s+enable row level security`), t);
      assert.match(rls, new RegExp(`alter table public\\.${t}\\s+force row level security`), t);
      assert.match(rls, new RegExp(`revoke all on public\\.${t}\\s+from anon`), t);
    }
    assert.ok(!/grant[^;]*delete/i.test(rls), 'nenhum grant de delete');
    assert.ok(!/for delete/i.test(rls), 'nenhuma política de delete');
  });

  test('Etapa 9/11a: search_path fixo em toda função; só tf_apply_changes é security definer (e checa o login)', () => {
    const bodies = [...all.matchAll(/create or replace function[\s\S]*?\$\$;/g)].map((m) => m[0]);
    const definer = bodies.filter((b) => /security\s+definer/i.test(b.replace(/--.*$/gm, '')));
    assert.deepEqual(definer.map((b) => b.match(/function public\.([a-z_]+)/)[1]), ['tf_apply_changes']);
    assert.ok(definer[0].includes("if uid is null then") && definer[0].includes('auth.uid()'), 'definer exige login');
    // definer: pg_temp por último, explícito (com '' ele seria procurado primeiro)
    assert.match(definer[0], /set search_path = pg_catalog, pg_temp\n/);
    assert.ok(!/security\s+definer/i.test([schema, rls, fns].join('\n').replace(/--.*$/gm, '')), 'Etapa 9 sem definer');
    assert.ok(bodies.length >= 6);
    for (const b of bodies.filter((x) => !definer.includes(x))) assert.match(b, /set search_path = ''/, b.slice(0, 80));
    assert.match(fns, /revoke all on function public\.tf_apply_changes\(jsonb\)\s+from public, anon/);
    assert.match(rls, /revoke all on function public\.tf_sync_table_kind\(text\) from public, anon/);
    assert.match(rls, /grant execute on function public\.tf_sync_table_kind\(text\) to authenticated/);
  });

  test('Etapa 9: nenhum arquivo do projeto traz uma chave de serviço (service_role) ou JWT', () => {
    const root = new URL('../', import.meta.url);
    const files = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (['node_modules', '.git', 'audit_screenshots'].includes(e.name)) continue;
        const p = new URL(e.name + (e.isDirectory() ? '/' : ''), dir);
        if (e.isDirectory()) walk(p);
        else if (/\.(js|mjs|sql|html|json|md|css)$/.test(e.name)) files.push(p);
      }
    };
    walk(root);
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8');
      assert.ok(!/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/.test(text), `JWT em ${f.pathname}`);
      assert.ok(!/sb_secret_[A-Za-z0-9]/.test(text), `chave secreta em ${f.pathname}`);
    }
  });
}

// ── Etapa 8: motor de mesclagem e fila (Regra #27), assíncronos, no mesmo placar ─
console.log('\n[Etapa 8 — motor de mesclagem e fila (tests/sync/sync.test.mjs)]');
{
  const { syncTests } = await import('./sync/sync.test.mjs');
  for (const [name, fn] of syncTests) {
    try {
      await fn();
      console.log(`  ✓ ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ✗ ${name}`);
      console.error(`    ${err.message.split('\n').slice(0, 8).join('\n    ')}`);
      failed++;
    }
  }
}

// ── Etapa 11b: portas local e do servidor, no mesmo placar ───────────────────
for (const [title, file, name] of [
  ['Etapa 11b — porta local e motor (tests/sync/localSyncSource.test.mjs)', './sync/localSyncSource.test.mjs', 'localSyncTests'],
  ['Etapa 11b — porta do servidor (tests/sync/supabaseSync.test.mjs)', './sync/supabaseSync.test.mjs', 'supabaseSyncTests'],
]) {
  console.log(`\n[${title}]`);
  const list = (await import(file))[name];
  for (const [n, fn] of list) {
    try {
      await fn();
      console.log(`  ✓ ${n}`);
      passed++;
    } catch (err) {
      console.error(`  ✗ ${n}`);
      console.error(`    ${err.message.split('\n').slice(0, 8).join('\n    ')}`);
      failed++;
    }
  }
}

// ── Etapa 11b (achado 3): importação REAL do índice dos adaptadores ─────────
// Num processo Node novo (nenhum módulo já carregado por outro teste mascara o
// resultado), os globais do navegador viram armadilhas que registram qualquer
// acesso: ler o objeto, chamar um método, abrir banco, usar rede ou agendar
// trabalho. Importar o índice não pode tocar em nenhum deles.
console.log('\n[Etapa 11b — importar o índice dos adaptadores não tem efeito colateral]');
{
  const { spawnSync } = await import('node:child_process');
  const os = await import('node:os');
  const path = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const probeImport = (moduleUrl) => {
    const code = `
      const hits = [];
      const trap = (name) => new Proxy(function () {}, {
        get(_, k) { hits.push(name + '.' + String(k)); return trap(name + '.' + String(k)); },
        apply() { hits.push(name + '()'); return trap(name + '()'); },
        construct() { hits.push('new ' + name); return {}; },
      });
      for (const name of ['localStorage', 'sessionStorage', 'indexedDB', 'fetch', 'XMLHttpRequest', 'WebSocket', 'document', 'window', 'location', 'navigator']) {
        try { Object.defineProperty(globalThis, name, { configurable: true, get() { hits.push(name); return trap(name); } }); } catch (e) { hits.push('sem armadilha: ' + name); }
      }
      for (const name of ['setTimeout', 'setInterval', 'queueMicrotask']) {
        const orig = globalThis[name];
        globalThis[name] = (...a) => { hits.push(name); return orig(...a); };
      }
      let error = null;
      try { await import(process.argv[1]); } catch (e) { error = String((e && e.message) || e); }
      process.stdout.write(JSON.stringify({ hits, error }));
    `;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code, moduleUrl], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`sonda falhou: ${r.stderr}`);
    return JSON.parse(r.stdout);
  };
  const run = (name, fn) => {
    try { fn(); console.log(`  ✓ ${name}`); passed++; }
    catch (err) { console.error(`  ✗ ${name}`); console.error(`    ${err.message.split('\n').slice(0, 8).join('\n    ')}`); failed++; }
  };

  run('importar de verdade adapters/driven/index.js não abre banco, não lê dados, não usa rede nem agenda trabalho', () => {
    const r = probeImport(new URL('../adapters/driven/index.js', import.meta.url).href);
    assert.equal(r.error, null);
    assert.deepEqual(r.hits, [], `acessos durante a importação: ${r.hits.join(', ')}`);
  });

  run('a sonda acusa um módulo que lê dados, abre banco, usa rede ou agenda trabalho ao ser importado (e deixa passar acesso só dentro de função)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-sonda-'));
    try {
      const cases = {
        'le.mjs': "const x = localStorage.getItem('acct:a:sched_v2'); export const a = x;",
        'banco.mjs': "indexedDB.open('tempofoco-sync:a'); export const a = 1;",
        'rede.mjs': "fetch('https://exemplo.invalid'); export const a = 1;",
        'global.mjs': 'export const s = globalThis.localStorage;',
        'timer.mjs': 'setTimeout(() => {}, 0); export const a = 1;',
        'reexporta.mjs': "export * from './le.mjs';",
      };
      for (const [f, src] of Object.entries(cases)) fs.writeFileSync(path.join(dir, f), src);
      for (const f of Object.keys(cases)) {
        const r = probeImport(pathToFileURL(path.join(dir, f)).href);
        assert.ok(r.hits.length > 0, `${f} passou sem ser acusado`);
      }
      fs.writeFileSync(path.join(dir, 'limpo.mjs'), 'export function f() { return globalThis.localStorage; }');
      assert.deepEqual(probeImport(pathToFileURL(path.join(dir, 'limpo.mjs')).href).hits, [], 'acesso só dentro de função não conta');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

// ── Sumário ──────────────────────────────────────────────────────────────────
const total = passed + failed;
console.log(`\n${total} testes: ${passed} ✓  ${failed} ✗`);
if (failed > 0) process.exit(1);
