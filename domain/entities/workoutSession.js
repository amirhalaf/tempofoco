import { newId, fmtD } from '../../shared/utils.js';

export const SESSION_STATUSES = ['em_andamento', 'finalizado'];

/**
 * Normaliza uma série registrada — proteção contra dado antigo/corrompido,
 * nunca usada pra validar entrada do usuário (isso é workoutSetValidator.js).
 */
export function normalizeSet({ id, load, loadUnit, reps, completed, createdAt } = {}) {
  return {
    id:        id ?? newId(),
    load:      Number.isFinite(load) && load >= 0 ? load : null,
    loadUnit:  loadUnit ? String(loadUnit).trim() : null,
    reps:      Number.isInteger(reps) && reps >= 0 ? reps : 0,
    completed: completed ?? true,
    createdAt: createdAt ?? new Date().toISOString(),
  };
}

/**
 * Normaliza um exercício dentro da sessão. `plannedSets/plannedReps/
 * plannedLoad/plannedLoadUnit` são o snapshot congelado no momento de
 * iniciar (via workoutSessionBuilder.js) — null quando o exercício foi
 * adicionado fora do planejado durante a execução.
 */
export function normalizeSessionEntry({
  exerciseId, exerciseName, plannedSets, plannedReps, plannedLoad, plannedLoadUnit, sets,
} = {}) {
  return {
    exerciseId:      exerciseId != null ? String(exerciseId) : '',
    exerciseName:    exerciseName ? String(exerciseName).trim() : '',
    plannedSets:     Number.isInteger(plannedSets) && plannedSets > 0 ? plannedSets : null,
    plannedReps:     Number.isInteger(plannedReps) && plannedReps > 0 ? plannedReps : null,
    plannedLoad:     Number.isFinite(plannedLoad) && plannedLoad >= 0 ? plannedLoad : null,
    plannedLoadUnit: plannedLoadUnit ? String(plannedLoadUnit).trim() : null,
    sets:            Array.isArray(sets) ? sets.filter((s) => s != null).map(normalizeSet) : [],
  };
}

/**
 * Entidade sessão de treino — Diário de Treino (Regra #18).
 * `entries[]` é o snapshot congelado no início da sessão (nomes e valores
 * planejados) — nunca mais relido da ficha/catálogo depois de criado.
 * `academiaHabitClaimed` é permanente (mesmo papel do `book.xpBonusClaimed`,
 * Regra #12) — ver workoutSessionUseCases.markHabitSynced().
 */
export function createWorkoutSession({
  id, planId, planName, date, startedAt, finishedAt, status, entries, notes,
  academiaHabitClaimed, createdAt, updatedAt,
} = {}) {
  return {
    id:                    id ?? newId(),
    planId:                planId ?? null,
    planName:              planName ? String(planName).trim() : null,
    date:                  date ?? fmtD(new Date()),
    startedAt:             startedAt ?? new Date().toISOString(),
    finishedAt:            finishedAt ?? null,
    status:                SESSION_STATUSES.includes(status) ? status : 'em_andamento',
    entries:               Array.isArray(entries) ? entries.filter((e) => e != null).map(normalizeSessionEntry) : [],
    notes:                 notes ? String(notes).trim() : '',
    academiaHabitClaimed:  academiaHabitClaimed ?? false,
    createdAt:             createdAt ?? new Date().toISOString(),
    updatedAt:             updatedAt ?? createdAt ?? new Date().toISOString(),
  };
}
