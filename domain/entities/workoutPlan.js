import { newId } from '../../shared/utils.js';

/**
 * Item de exercício dentro de uma ficha — ordem = ordem do array, sem campo
 * de ordem redundante. Normaliza dado antigo/corrompido com defaults
 * seguros; a VALIDAÇÃO de entrada do usuário (recusar em vez de normalizar
 * silenciosamente) vive em domain/services/workoutPlanValidator.js, uma
 * camada antes de chegar aqui (Regra #17).
 */
export function normalizePlanExercise({ exerciseId, targetSets, targetReps, targetLoad, targetLoadUnit } = {}) {
  return {
    exerciseId:     exerciseId != null ? String(exerciseId) : '',
    targetSets:     Number.isInteger(targetSets) && targetSets > 0 ? targetSets : 1,
    targetReps:     Number.isInteger(targetReps) && targetReps > 0 ? targetReps : 1,
    targetLoad:     Number.isFinite(targetLoad) && targetLoad >= 0 ? targetLoad : null,
    targetLoadUnit: targetLoadUnit ? String(targetLoadUnit).trim() : null,
  };
}

/**
 * Entidade ficha de treino (Regra #17).
 * `exercises` preserva a ordem exata do array recebido — nunca reordenada
 * aqui. Normaliza dado antigo/corrompido; a ficha só chega aqui depois de
 * passar pela validação do use case (workoutPlanUseCases.addPlan/editPlan).
 */
export function createWorkoutPlan({ id, name, exercises, createdAt, updatedAt } = {}) {
  return {
    id:        id ?? newId(),
    name:      String(name || '').trim(),
    exercises: Array.isArray(exercises) ? exercises.filter((e) => e != null).map(normalizePlanExercise) : [],
    createdAt: createdAt ?? new Date().toISOString(),
    updatedAt: updatedAt ?? createdAt ?? new Date().toISOString(),
  };
}
