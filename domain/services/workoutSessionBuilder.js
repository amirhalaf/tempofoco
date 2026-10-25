/**
 * Monta os dados iniciais de uma sessão — snapshot CONGELADO no momento de
 * iniciar (Regra #18). A partir daqui, a sessão nunca mais relê a ficha ou
 * o catálogo de exercícios ao vivo — editar/arquivar/excluir a ficha ou o
 * exercício depois não afeta sessões já iniciadas.
 */

/**
 * @param {object} plan - WorkoutPlan (domain/entities/workoutPlan.js)
 * @param {(exerciseId: string) => string} resolveExerciseName
 */
export function buildSessionFromPlan(plan, resolveExerciseName) {
  return {
    planId: plan.id,
    planName: plan.name,
    entries: plan.exercises.map((pe) => ({
      exerciseId:      pe.exerciseId,
      exerciseName:    resolveExerciseName(pe.exerciseId),
      plannedSets:     pe.targetSets,
      plannedReps:     pe.targetReps,
      plannedLoad:     pe.targetLoad,
      plannedLoadUnit: pe.targetLoadUnit,
      sets: [],
    })),
  };
}

/** Treino livre, sem ficha — nenhum exercício planejado de antemão. */
export function buildAdhocSession() {
  return { planId: null, planName: null, entries: [] };
}
