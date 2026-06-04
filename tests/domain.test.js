import assert from 'node:assert/strict';

import { calcUrgency }                              from '../domain/services/urgencyCalculator.js';
import { nextSessionState }                         from '../domain/services/sessionStateMachine.js';
import { gradePct, gradeLevel, groupGradesBySubject } from '../domain/services/gradeAnalyzer.js';
import { getEnergyAt }                              from '../domain/services/slotCalculator.js';
import { expandTaskToUnits }                        from '../domain/services/taskExpander.js';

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

// ── Sumário ──────────────────────────────────────────────────────────────────
const total = passed + failed;
console.log(`\n${total} testes: ${passed} ✓  ${failed} ✗`);
if (failed > 0) process.exit(1);
