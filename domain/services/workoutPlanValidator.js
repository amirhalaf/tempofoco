/**
 * Regra de negócio #17 — Fichas de treino.
 *
 * Validação pura de entrada do usuário. Diferente da normalização de
 * domain/entities/workoutPlan.js (que protege contra dado antigo/corrompido
 * vindo do localStorage com defaults seguros), aqui o objetivo é o oposto:
 * RECUSAR entrada inválida com um motivo claro, nunca corrigir silenciosamente
 * pro usuário. workoutPlanUseCases.addPlan/editPlan chamam validatePlan()
 * ANTES de chegar em createWorkoutPlan() — uma ficha inválida nunca é salva.
 */

export function isValidPlanName(name) {
  return !!(name && String(name).trim().length > 0);
}

export function isValidPlanExercises(exercises) {
  return Array.isArray(exercises) && exercises.length > 0;
}

export function isValidTargetSets(value) {
  return Number.isInteger(value) && value > 0;
}

export function isValidTargetReps(value) {
  return Number.isInteger(value) && value > 0;
}

/** Carga planejada é opcional; quando informada, precisa ser finita e ≥ 0. */
export function isValidTargetLoad(value) {
  return value === null || value === undefined || (Number.isFinite(value) && value >= 0);
}

/** Valida um item de exercício dentro da ficha. Retorna o motivo da recusa ou null se válido. */
export function validatePlanExercise(ex) {
  if (!ex || typeof ex.exerciseId !== 'string' || !ex.exerciseId) return 'exercise';
  if (!isValidTargetSets(ex.targetSets)) return 'sets';
  if (!isValidTargetReps(ex.targetReps)) return 'reps';
  if (!isValidTargetLoad(ex.targetLoad)) return 'load';
  return null;
}

/**
 * Valida uma ficha inteira (nome + lista de exercícios) antes de salvar.
 * @returns {{ valid: boolean, reason?: 'name'|'exercises'|'exercise'|'sets'|'reps'|'load', exerciseIndex?: number }}
 */
export function validatePlan({ name, exercises }) {
  if (!isValidPlanName(name)) return { valid: false, reason: 'name' };
  if (!isValidPlanExercises(exercises)) return { valid: false, reason: 'exercises' };
  for (let i = 0; i < exercises.length; i++) {
    const reason = validatePlanExercise(exercises[i]);
    if (reason) return { valid: false, reason, exerciseIndex: i };
  }
  return { valid: true };
}

/**
 * Reordena um item de `fromIdx` para `toIdx`, preservando todos os demais.
 * Pura e imutável — índices fora do intervalo devolvem o array original
 * sem lançar exceção.
 */
export function reorderExercises(exercises, fromIdx, toIdx) {
  if (!Array.isArray(exercises)) return [];
  if (fromIdx < 0 || fromIdx >= exercises.length || toIdx < 0 || toIdx >= exercises.length) return exercises;
  const arr = [...exercises];
  const [moved] = arr.splice(fromIdx, 1);
  arr.splice(toIdx, 0, moved);
  return arr;
}
