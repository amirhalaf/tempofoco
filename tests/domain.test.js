import assert from 'node:assert/strict';

import { calcUrgency }                              from '../domain/services/urgencyCalculator.js';
import { nextSessionState }                         from '../domain/services/sessionStateMachine.js';
import { gradePct, gradeLevel, groupGradesBySubject } from '../domain/services/gradeAnalyzer.js';
import { getEnergyAt }                              from '../domain/services/slotCalculator.js';
import { expandTaskToUnits }                        from '../domain/services/taskExpander.js';
import { createBook }                               from '../domain/entities/book.js';
import { calcBookPct, applyPages, applyStatusChange } from '../domain/services/bookProgressCalculator.js';
import { filterBooks, sortBooks }                   from '../domain/services/bookFilter.js';
import { isValidImageUrl, setUidFloor, raiseUidFloor, uid } from '../shared/utils.js';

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

// ── Sumário ──────────────────────────────────────────────────────────────────
const total = passed + failed;
console.log(`\n${total} testes: ${passed} ✓  ${failed} ✗`);
if (failed > 0) process.exit(1);
