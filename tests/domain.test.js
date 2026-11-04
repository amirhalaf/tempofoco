import assert from 'node:assert/strict';

import { calcUrgency }                              from '../domain/services/urgencyCalculator.js';
import { nextSessionState }                         from '../domain/services/sessionStateMachine.js';
import { gradePct, gradeLevel, groupGradesBySubject } from '../domain/services/gradeAnalyzer.js';
import { getEnergyAt }                              from '../domain/services/slotCalculator.js';
import { expandTaskToUnits }                        from '../domain/services/taskExpander.js';
import { createBook }                               from '../domain/entities/book.js';
import { calcBookPct, applyPages, applyStatusChange, calcPagesToApply } from '../domain/services/bookProgressCalculator.js';
import { filterBooks, sortBooks }                   from '../domain/services/bookFilter.js';
import { isValidImageUrl, setUidFloor, raiseUidFloor, uid, asArray, fmtD, esc } from '../shared/utils.js';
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
import { calcTodayAmount }                          from '../domain/services/habitStreakCalculator.js';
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
import { createSessionRenderer }                    from '../adapters/driving/ui/sessionRenderer.js';
import { createDiaryRenderer }                      from '../adapters/driving/ui/diaryRenderer.js';
import { createCalendarRepository }                 from '../adapters/driven/calendarRepository.js';
import { createCalendarViewController }             from '../adapters/driving/ui/calendarViewController.js';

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

// ── urgencyCalculator ────────────────────────────────────────────────────────
console.log('\n[urgencyCalculator]');

test('score positivo para tarefa válida', () => {
  const task = { priority: 'alta', difficulty: 'alta' };
  const exam = Date.now() + 10 * 86_400_000;
  assert.ok(calcUrgency(task, exam) > 0);
});

test('prioridade alta > prioridade baixa', () => {
  const exam = Date.now() + 10 * 86_400_000;
  const alta  = calcUrgency({ priority: 'alta',  difficulty: 'alta'  }, exam);
  const baixa = calcUrgency({ priority: 'baixa', difficulty: 'baixa' }, exam);
  assert.ok(alta > baixa);
});

test('prazo próximo aumenta urgência', () => {
  const task    = { priority: 'media', difficulty: 'media' };
  const longe   = calcUrgency(task, Date.now() + 60 * 86_400_000);
  const proximo = calcUrgency(task, Date.now() +  2 * 86_400_000);
  assert.ok(proximo > longe);
});

test('deadline explícito da tarefa sobrescreve examTimestamp', () => {
  const taskComDeadline = { priority: 'media', difficulty: 'media', deadline: '2099-12-31' };
  const examProximo = Date.now() + 86_400_000;
  const score = calcUrgency(taskComDeadline, examProximo);
  assert.ok(score > 0);
});

// ── sessionStateMachine ──────────────────────────────────────────────────────
console.log('\n[sessionStateMachine]');

// estado pending é undefined (ausência de completion)
test('undefined (pending) → done', () => {
  assert.equal(nextSessionState(undefined), 'done');
});

test('null (pending) → done', () => {
  assert.equal(nextSessionState(null), 'done');
});

test('done → missed', () => {
  assert.equal(nextSessionState('done'), 'missed');
});

test('missed → undefined (pending)', () => {
  assert.equal(nextSessionState('missed'), undefined);
});

// ── gradeAnalyzer ────────────────────────────────────────────────────────────
console.log('\n[gradeAnalyzer]');

test('gradePct 8/10 = 80', () => {
  assert.equal(gradePct({ value: 8, maxValue: 10 }), 80);
});

test('gradePct 0/10 = 0', () => {
  assert.equal(gradePct({ value: 0, maxValue: 10 }), 0);
});

test('gradePct 10/10 = 100', () => {
  assert.equal(gradePct({ value: 10, maxValue: 10 }), 100);
});

test('gradeLevel ≥70 → gd-good', () => {
  assert.equal(gradeLevel(70).cls, 'gd-good');
  assert.equal(gradeLevel(100).cls, 'gd-good');
});

test('gradeLevel 50-69 → gd-avg', () => {
  assert.equal(gradeLevel(50).cls, 'gd-avg');
  assert.equal(gradeLevel(69).cls, 'gd-avg');
});

test('gradeLevel <50 → gd-low', () => {
  assert.equal(gradeLevel(49).cls, 'gd-low');
  assert.equal(gradeLevel(0).cls, 'gd-low');
});

test('groupGradesBySubject conta e agrupa corretamente', () => {
  const grades = [
    { id: '1', subject: 'Mat', value: 8, maxValue: 10, date: '2024-01-01' },
    { id: '2', subject: 'Mat', value: 6, maxValue: 10, date: '2024-01-02' },
    { id: '3', subject: 'Fis', value: 9, maxValue: 10, date: '2024-01-03' },
  ];
  const groups = groupGradesBySubject(grades);
  assert.equal(groups['Mat'].count, 2);
  assert.equal(groups['Fis'].count, 1);
  assert.equal(groups['Mat'].avg, 70);   // (80 + 60) / 2
  assert.equal(groups['Fis'].avg, 90);
});

test('groupGradesBySubject lastScore é da data mais recente', () => {
  const grades = [
    { id: '1', subject: 'Mat', value: 5, maxValue: 10, date: '2024-01-01' },
    { id: '2', subject: 'Mat', value: 9, maxValue: 10, date: '2024-02-01' },
  ];
  const groups = groupGradesBySubject(grades);
  assert.equal(groups['Mat'].lastScore, '9/10');
});

// ── slotCalculator ───────────────────────────────────────────────────────────
console.log('\n[slotCalculator — getEnergyAt]');

const energySlots = [
  { start: '06:00', end: '12:00', level: 'alta'  },
  { start: '12:00', end: '18:00', level: 'media' },
  { start: '18:00', end: '23:00', level: 'baixa' },
];

test('retorna alta às 09:00', () => {
  assert.equal(getEnergyAt(energySlots, '09:00'), 'alta');
});

test('retorna media às 14:00', () => {
  assert.equal(getEnergyAt(energySlots, '14:00'), 'media');
});

test('retorna baixa às 20:00', () => {
  assert.equal(getEnergyAt(energySlots, '20:00'), 'baixa');
});

// ── taskExpander ─────────────────────────────────────────────────────────────
console.log('\n[taskExpander]');

const baseTask = {
  id: '1', name: 'Cálculo', color: '#6c63ff', colorIndex: 0,
  priority: 'alta', difficulty: 'media', hours: 2,
  stages: ['pesquisa', 'leitura', 'escrita', 'revisao'],
  taskStart: '2024-01-01',
};

test('gera pelo menos 1 unit para tarefa de 2h (sessões de 25min)', () => {
  const units = expandTaskToUnits(baseTask, 25);
  assert.ok(units.length > 0);
});

test('todas as units têm taskId correto', () => {
  const units = expandTaskToUnits(baseTask, 25);
  assert.ok(units.every(u => u.taskId === '1'));
});

test('todas as units têm stage válido', () => {
  const units = expandTaskToUnits(baseTask, 25);
  const validStages = new Set(['pesquisa', 'leitura', 'escrita', 'revisao']);
  assert.ok(units.every(u => validStages.has(u.stage)));
});

test('tarefa apenas com revisao gera somente units de revisao', () => {
  const task = { ...baseTask, stages: ['revisao'] };
  const units = expandTaskToUnits(task, 25);
  assert.ok(units.every(u => u.stage === 'revisao'));
});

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
  assert.ok(
    Number(verity.id) > Number(existing1984.id),
    'o contador precisa ter sido elevado para além do ID de 1984 — sem isso o teste acima passaria por acaso'
  );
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

// ── sessionRenderer — regressão XSS (CRIT-02, insight "progresso baixo") ─────
console.log('\n[sessionRenderer — regressão XSS no insight de progresso baixo]');

/**
 * Renderiza o feedback com uma única tarefa (nome controlado pelo teste) que
 * satisfaz a condição de "lagging" (total > 2 sessões, 0% concluído), usando
 * um stub mínimo de `document` (sem jsdom) — só precisa capturar o innerHTML
 * escrito em #fb-section.
 */
function _renderFeedbackWithTaskName(taskName) {
  const fbEl = { innerHTML: '' };
  const originalDocument = globalThis.document;
  globalThis.document = { getElementById: (id) => (id === 'fb-section' ? fbEl : null) };
  try {
    const state = {
      tasks: [{ id: 't1', name: taskName, color: '#6c63ff' }],
      schedule: [{ sessions: [
        { id: 's1', taskId: 't1', energy: 'media' },
        { id: 's2', taskId: 't1', energy: 'media' },
        { id: 's3', taskId: 't1', energy: 'media' },
      ] }],
      completions: {},
    };
    const renderer = createSessionRenderer({ getState: () => state, timerDriver: {} });
    renderer.renderFeedback();
    return fbEl.innerHTML;
  } finally {
    globalThis.document = originalDocument;
  }
}

test('nome de tarefa com tag <img onerror> é escapado, nunca vira elemento executável', () => {
  const html = _renderFeedbackWithTaskName('<img src=x onerror="window.__xss=1">');
  assert.ok(!/<img/i.test(html), 'a tag <img> não deveria aparecer crua no HTML gerado');
  assert.ok(html.includes(esc('<img src=x onerror="window.__xss=1">')), 'o nome deveria aparecer escapado como texto literal');
});

test('nome de tarefa com <script> é escapado, nunca vira tag de script', () => {
  const html = _renderFeedbackWithTaskName('<script>window.__xss=2</script>');
  assert.ok(!/<script/i.test(html), 'a tag <script> não deveria aparecer crua no HTML gerado');
  assert.ok(html.includes(esc('<script>window.__xss=2</script>')));
});

test('nome de tarefa com aspas e atributo de evento não quebra o HTML ao redor', () => {
  const payload = '"><img src=x onerror=alert(1)>';
  const html = _renderFeedbackWithTaskName(payload);
  assert.ok(!/<img/i.test(html), 'a quebra de aspas não deveria permitir uma tag <img> crua');
  assert.ok(html.includes(esc(payload)));
});

test('nome de tarefa normal (sem HTML) continua aparecendo corretamente no insight', () => {
  const html = _renderFeedbackWithTaskName('Matemática');
  assert.ok(html.includes('"Matemática" está com progresso baixo'));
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
    globalThis.document = { getElementById: (id) => (id === 'diary-card' ? cardEl : null) };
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

test('mountIn: desenha no novo container, esvazia o anterior e mantém uma só lista', () => {
  const originalLocalStorage = globalThis.localStorage;
  const originalDocument = globalThis.document;
  const disk = { diary_v1: JSON.stringify([{ id: 'a', text: 'antiga', createdAt: '2024-01-01T10:00:00.000Z' }]) };
  globalThis.localStorage = { getItem: (k) => disk[k] ?? null, setItem: (k, v) => { disk[k] = v; } };
  const cards = { 'diary-card': { innerHTML: '' }, 'notes-card': { innerHTML: '' } };
  globalThis.document = { getElementById: (id) => cards[id] ?? null };
  try {
    const renderer = createDiaryRenderer();
    renderer.render();
    assert.ok(cards['diary-card'].innerHTML.includes('antiga'));

    renderer.mountIn('notes-card');
    assert.equal(cards['diary-card'].innerHTML, '');
    assert.ok(cards['notes-card'].innerHTML.includes('antiga'));

    renderer.addEntry('nova');
    assert.ok(cards['notes-card'].innerHTML.includes('nova'));
    assert.equal(cards['diary-card'].innerHTML, '');
    assert.deepEqual(JSON.parse(disk.diary_v1).map((e) => e.text), ['antiga', 'nova']);
  } finally {
    globalThis.localStorage = originalLocalStorage;
    globalThis.document = originalDocument;
  }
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

function _fakeCalRepoWithSave() {
  const state = { saved: null };
  return { repo: { load: () => [], save: (events) => { state.saved = events; } }, state };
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

// ── AUD-02: identidade de sessão, XP único e reposição única ────────────────
console.log('\n[AUD-02 identidade de sessão / XP único / reposição única]');
{
  const { generateSchedule }     = await import('../domain/services/scheduleGenerator.js');
  const { makeSessionUseCases }  = await import('../application/useCases/sessionUseCases.js');
  const { makeScheduleUseCases } = await import('../application/useCases/scheduleUseCases.js');
  const { XP_CONFIG }            = await import('../shared/constants.js');
  const ledgerMod = await import('../domain/services/sessionXpLedger.js').catch(() => ({}));
  const need = (fn, name) => { if (typeof fn !== 'function') throw new Error(`${name} não existe`); return fn; };

  const T1 = { id: '1', name: 'Matemática', hours: 6, priority: 'media', difficulty: 'alta', stages: ['pesquisa', 'leitura', 'escrita', 'revisao'], color: '#a', taskStart: '', deadline: '' };
  const T2 = { id: '2', name: 'História',   hours: 3, priority: 'baixa', difficulty: 'media', stages: ['leitura', 'revisao'], color: '#b', taskStart: '', deadline: '' };
  // Janela folgada no futuro: todas as unidades cabem e o "agora" não interfere.
  const CFG = { start: '2030-01-07', exam: '2030-01-21', sessionMins: 25, breakMins: 5, usePomodoro: true };
  const gen       = (tasks, cfg = CFG) => generateSchedule({ tasks, routine: [], energy: [], cfg });
  const sessionsOf = sched => sched.flatMap(d => d.sessions);
  const keyStage  = sched => Object.fromEntries(sessionsOf(sched).map(s => [s.xpKey, s.stage]));
  const units     = (t, mins = 25) => Math.ceil(t.hours * 60 / mins);
  const stageXp   = s => XP_CONFIG.STAGE[s.stage];
  const totalXp   = p => p.level * (p.level - 1) / 2 * 100 + p.xp;
  const clone     = o => JSON.parse(JSON.stringify(o));
  const newKeys   = (oldS, newS) => {
    for (const s of [...sessionsOf(oldS), ...sessionsOf(newS)]) assert.equal(typeof s.xpKey, 'string', 'sessão sem xpKey');
    const old = new Set(sessionsOf(oldS).map(s => s.xpKey));
    return sessionsOf(newS).filter(s => !old.has(s.xpKey));
  };

  test('gerador: cada sessão tem xpKey "taskId#índice", únicos e cobrindo 0..N-1', () => {
    const sched = gen([T1, T2]);
    for (const t of [T1, T2]) {
      const idx = sessionsOf(sched).filter(s => s.taskId === t.id).map(s => s.xpKey)
        .map(k => { assert.match(String(k), new RegExp(`^${t.id}#\\d+$`)); return Number(k.split('#')[1]); })
        .sort((a, b) => a - b);
      assert.deepEqual(idx, [...Array(units(t)).keys()]);
    }
  });

  test('regenerar igual: mesmas chaves, cada uma com a mesma etapa', () => {
    assert.equal(newKeys(gen([T1, T2]), gen([T1, T2])).length, 0);
    assert.deepEqual(keyStage(gen([T1, T2])), keyStage(gen([T1, T2])));
  });

  test('reordenar tarefas não cria chave nova', () => {
    assert.equal(newKeys(gen([T1, T2]), gen([T2, T1])).length, 0);
  });

  test('mudar prioridade/dificuldade não cria chave nova', () => {
    assert.equal(newKeys(gen([T1, T2]), gen([T1, { ...T2, priority: 'alta', difficulty: 'alta' }])).length, 0);
  });

  test('trocar etapas não cria chave nova', () => {
    assert.equal(newKeys(gen([T1, T2]), gen([{ ...T1, stages: ['pesquisa', 'escrita'] }, T2])).length, 0);
  });

  test('mudar a data de início não cria chave nova', () => {
    assert.equal(newKeys(gen([T1, T2]), gen([T1, T2], { ...CFG, start: '2030-01-09' })).length, 0);
  });

  test('renomear tarefa não muda as chaves', () => {
    assert.equal(newKeys(gen([T1, T2]), gen([{ ...T1, name: 'Cálculo' }, T2])).length, 0);
  });

  test('aumentar horas cria exatamente as unidades novas', () => {
    const extra = newKeys(gen([T1, T2]), gen([{ ...T1, hours: 8 }, T2]));
    assert.equal(extra.length, units({ hours: 8 }) - units(T1));
    assert.ok(extra.every(s => s.taskId === '1'));
  });

  // ── Use cases com repositório falso ─────────────────────────────────────────
  const PLAYER0 = { name: 'A', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true };
  function harness(initial) {
    let state = initial;
    const h = { saveOk: true, saves: [], notes: [] };
    const repository = { load: () => null, save: (s) => { if (!h.saveOk) return false; h.saves.push(clone(s)); return true; } };
    const notifier = { notify: (m, t) => h.notes.push({ m, t }) };
    const timerDriver = { getActiveSessionId: () => null, stop: () => null };
    const ctx = { getState: () => state, setState: (n) => { state = n; }, repository, notifier };
    h.sessionUC  = makeSessionUseCases({ ...ctx, timerDriver });
    h.scheduleUC = makeScheduleUseCases(ctx);
    Object.defineProperty(h, 'state', { get: () => state });
    h.sessions = () => sessionsOf(state.schedule);
    h.xp = () => totalXp(state.player);
    h.toggle = id => need(h.sessionUC.toggleSession, 'toggleSession')(id);
    h.timer  = id => need(h.sessionUC.completeFromTimer, 'completeFromTimer')(id);
    h.completeAll = () => h.sessions().filter(s => state.completions[s.id] !== 'done').forEach(s => h.toggle(s.id));
    return h;
  }
  const generated = (tasks = [T1, T2]) => {
    const h = harness({ tasks, routine: [], energy: [], cfg: { ...CFG }, schedule: [], completions: {}, schedGenerated: false, currentStep: 1, player: { ...PLAYER0 }, xpAwarded: {} });
    h.scheduleUC.generate();
    return h;
  };

  test('botão: concluir paga o XP da etapa uma vez; ciclar várias vezes não repaga', () => {
    const h = generated();
    const s = h.sessions()[0];
    h.toggle(s.id);
    assert.equal(h.xp(), stageXp(s));
    h.toggle(s.id); h.toggle(s.id);                 // missed → pending
    const r = h.toggle(s.id);                       // done de novo
    assert.equal(h.state.completions[s.id], 'done');
    assert.equal(h.xp(), stageXp(s));
    assert.equal(r.alreadyRewarded, true);
  });

  test('botão → timer: paga a base no botão e só o bônus no timer', () => {
    const h = generated();
    const s = h.sessions()[0];
    h.toggle(s.id);
    const r = h.timer(s.id);
    assert.equal(r.gained, XP_CONFIG.POMODORO_BONUS);
    assert.equal(h.xp(), stageXp(s) + XP_CONFIG.POMODORO_BONUS);
    h.timer(s.id);
    assert.equal(h.xp(), stageXp(s) + XP_CONFIG.POMODORO_BONUS);
  });

  test('timer → botão: paga base + bônus de uma vez; o botão depois não repaga', () => {
    const h = generated();
    const s = h.sessions()[0];
    h.timer(s.id);
    assert.equal(h.state.completions[s.id], 'done');
    assert.equal(h.xp(), stageXp(s) + XP_CONFIG.POMODORO_BONUS);
    h.toggle(s.id); h.toggle(s.id); h.toggle(s.id);
    assert.equal(h.xp(), stageXp(s) + XP_CONFIG.POMODORO_BONUS);
  });

  test('uma conclusão = uma gravação com conclusão, registro e XP juntos', () => {
    const h = generated();
    const s = h.sessions()[0];
    const before = h.saves.length;
    h.toggle(s.id);
    assert.equal(h.saves.length, before + 1);
    const disk = h.saves.at(-1);
    assert.equal(disk.completions[s.id], 'done');
    assert.equal(disk.xpAwarded[s.xpKey].base, true);
    assert.equal(totalXp(disk.player), stageXp(s));
  });

  test('falha de gravação (botão): estado volta exatamente ao anterior, nada pago, erro avisado', () => {
    const h = generated();
    const s = h.sessions()[0];
    const before = clone(h.state);
    h.saveOk = false;
    const r = h.toggle(s.id);
    assert.equal(r.saved, false);
    assert.deepEqual(clone(h.state), before);
    assert.equal(h.notes.at(-1).t, 'err');
    h.saveOk = true;
    h.toggle(s.id);
    assert.equal(h.xp(), stageXp(s));
    assert.equal(h.saves.at(-1).completions[s.id], 'done');
  });

  test('falha de gravação (timer): estado volta ao anterior e a sessão continua pagável', () => {
    const h = generated();
    const s = h.sessions()[0];
    const before = clone(h.state);
    h.saveOk = false;
    assert.equal(h.timer(s.id).saved, false);
    assert.deepEqual(clone(h.state), before);
    h.saveOk = true;
    h.timer(s.id);
    assert.equal(h.xp(), stageXp(s) + XP_CONFIG.POMODORO_BONUS);
  });

  test('reposição herda a chave da original e concluí-la não repaga', () => {
    const h = generated();
    const s = h.sessions()[0];
    h.toggle(s.id); h.toggle(s.id);                 // done → missed (cria reposição)
    const reps = h.sessions().filter(x => x.reschedFromId === s.id);
    assert.equal(reps.length, 1);
    assert.equal(reps[0].xpKey, s.xpKey);
    const r = h.toggle(reps[0].id);
    assert.equal(r.alreadyRewarded, true);
    assert.equal(h.xp(), stageXp(s));
  });

  test('no máximo uma reposição por sessão (ciclos, "Tentar novamente" e "Reagendar todas")', () => {
    const h = generated();
    const s = h.sessions()[0];
    h.toggle(s.id); h.toggle(s.id);                 // missed + reposição
    h.toggle(s.id); h.toggle(s.id); h.toggle(s.id); // pending → done → missed de novo
    h.sessionUC.rescheduleSession(s.id);
    h.sessionUC.rescheduleAll();
    assert.equal(h.sessions().filter(x => x.reschedFromId === s.id).length, 1);
  });

  test('regenerar preserva o registro: concluir tudo de novo não repaga', () => {
    const h = generated();
    h.completeAll();
    const xp = h.xp();
    assert.ok(xp > 0);
    h.scheduleUC.generate();
    assert.deepEqual(h.state.completions, {});
    h.completeAll();
    assert.equal(h.xp(), xp);
  });

  test('regenerar após mudar prioridade, etapas e ordem não repaga', () => {
    const h = generated();
    h.completeAll();
    const xp = h.xp();
    assert.ok(xp > 0);
    h.state.tasks = [{ ...T2, priority: 'alta' }, { ...T1, stages: ['pesquisa', 'escrita'], priority: 'alta' }];
    h.scheduleUC.generate();
    h.completeAll();
    assert.equal(h.xp(), xp);
  });

  test('regenerar após aumentar horas: só as unidades novas pagam', () => {
    const h = generated();
    h.completeAll();
    const xp = h.xp();
    h.state.tasks = [{ ...T1, hours: 8 }, T2];
    h.scheduleUC.generate();
    const fresh = h.sessions().filter(s => s.taskId === '1' && Number(s.xpKey.split('#')[1]) >= units(T1));
    assert.equal(fresh.length, 5);
    h.completeAll();
    assert.equal(h.xp(), xp + fresh.reduce((sum, s) => sum + stageXp(s), 0));
  });

  // ── Migração de cronogramas antigos (sem xpKey nem xpAwarded) ────────────────
  function legacyState(tasks = [T1, T2]) {
    const sched = gen(tasks);
    const original = Object.fromEntries(sessionsOf(sched).map(s => [s.id, s.xpKey]));
    for (const d of sched) d.sessions = d.sessions.map(({ xpKey, unitIndex, ...rest }) => rest);
    const all = sessionsOf(sched);
    const completions = {};
    // T1: 3 concluídas + 1 perdida com reposição concluída; T2: 1 concluída
    const t1 = all.filter(s => s.taskId === '1');
    const t2 = all.filter(s => s.taskId === '2');
    [t1[0], t1[2], t1[5], t2[1]].forEach(s => { completions[s.id] = 'done'; });
    completions[t1[3].id] = 'missed';
    const rep = { ...t1[3], id: 'r1', rescheduled: true, reschedFromId: t1[3].id, startTime: '22:00', endTime: '22:25' };
    sched.at(-1).sessions.push(rep);
    completions.r1 = 'done';
    const paidKeys = [t1[0], t1[2], t1[5], t2[1], t1[3]].map(s => original[s.id]);
    const state = { tasks, routine: [], energy: [], cfg: { ...CFG }, schedule: sched, completions, schedGenerated: true, currentStep: 1, player: { ...PLAYER0, xp: 50 } };
    return { state, original, paidKeys, repOf: t1[3].id };
  }

  test('migração: reconstrói a chave exata de cada sessão antiga e da reposição', () => {
    const { state, original, repOf } = legacyState();
    const h = harness(state);
    assert.equal(need(h.sessionUC.ensureXpLedger, 'ensureXpLedger')(), true);
    for (const s of h.sessions()) {
      assert.equal(s.xpKey, s.id === 'r1' ? original[repOf] : original[s.id]);
    }
  });

  test('migração: registro = concluídas + perdidas (base e bônus), uma chave por unidade', () => {
    const { state, paidKeys } = legacyState();
    const h = harness(state);
    h.sessionUC.ensureXpLedger();
    assert.deepEqual(Object.keys(h.state.xpAwarded).sort(), [...paidKeys].sort());
    assert.ok(Object.values(h.state.xpAwarded).every(e => e.base === true && e.pomo === true));
    assert.equal(h.saves.length, 1);
    assert.equal(h.state.player.xp, 50, 'migração não mexe no XP');
  });

  test('migração é idempotente e não roda de novo quando o registro já existe', () => {
    const { state } = legacyState();
    const h = harness(state);
    h.sessionUC.ensureXpLedger();
    const once = clone(h.state);
    assert.equal(h.sessionUC.ensureXpLedger(), false);
    assert.deepEqual(clone(h.state), once);
  });

  test('migração: pendentes continuam pagáveis; concluídas não repagam; regenerar paga só o que faltava', () => {
    const { state, paidKeys } = legacyState();
    const h = harness(state);
    h.sessionUC.ensureXpLedger();
    const pending = h.sessions().find(s => !h.state.completions[s.id]);
    h.toggle(pending.id);
    assert.equal(h.xp(), 50 + stageXp(pending));
    h.scheduleUC.generate();
    const owed = h.sessions().filter(s => !paidKeys.includes(s.xpKey) && s.xpKey !== pending.xpKey);
    const xp = h.xp();
    h.completeAll();
    assert.equal(h.xp(), xp + owed.reduce((sum, s) => sum + stageXp(s), 0));
  });

  test('migração com definição alterada: chaves únicas, contagem preservada, tarefa marcada como aproximada', () => {
    const { state, paidKeys } = legacyState();
    state.tasks = [{ ...T1, stages: ['pesquisa', 'escrita'] }, T2];
    const r = need(ledgerMod.buildLegacyXpLedger, 'buildLegacyXpLedger')(state.schedule, state.tasks, state.completions, 25);
    const originals = sessionsOf(r.schedule).filter(s => !s.rescheduled);
    assert.equal(new Set(originals.map(s => s.xpKey)).size, originals.length);
    assert.equal(Object.keys(r.xpAwarded).length, paidKeys.length);
    assert.deepEqual(r.approximateTaskIds, ['1']);
  });

  test('migração em perfil sem cronograma cria registro vazio', () => {
    const h = harness({ tasks: [], routine: [], energy: [], cfg: { ...CFG }, schedule: [], completions: {}, schedGenerated: false, currentStep: 1, player: { ...PLAYER0 } });
    assert.equal(need(h.sessionUC.ensureXpLedger, 'ensureXpLedger')(), true);
    assert.deepEqual(h.state.xpAwarded, {});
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

// ── Sumário ──────────────────────────────────────────────────────────────────
const total = passed + failed;
console.log(`\n${total} testes: ${passed} ✓  ${failed} ✗`);
if (failed > 0) process.exit(1);
