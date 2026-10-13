/**
 * Validação de entrada do usuário pra séries do Diário de Treino (Regra #18).
 * Mesmo espírito de workoutPlanValidator.js: RECUSA entrada inválida com
 * motivo claro, nunca normaliza silenciosamente. workoutSessionUseCases
 * chama validateSet() ANTES de normalizeSet() (domain/entities/workoutSession.js).
 */

/** Repetições: inteiro ≥ 0 (0 é válido — tentou e não completou nenhuma). */
export function isValidReps(reps) {
  return Number.isInteger(reps) && reps >= 0;
}

/** Carga é opcional (null = peso corporal/sem carga medida); quando informada, finita e ≥ 0. */
export function isValidLoad(load) {
  return load === null || load === undefined || (Number.isFinite(load) && load >= 0);
}

/** Unidade isolada: null/ausente é aceitável (usado quando não há carga nenhuma). */
export function isValidLoadUnit(unit) {
  return unit === null || unit === undefined || (typeof unit === 'string' && unit.trim().length > 0);
}

/**
 * @returns {'reps'|'load'|'unit'|null} motivo da recusa, ou null se válida.
 * Carga informada SEM unidade é recusada — nunca inventa uma unidade.
 * Diferente de isValidLoadUnit() isolada (que aceita null): aqui a ausência
 * de unidade só é válida se também não houver carga nenhuma.
 */
export function validateSet({ reps, load, loadUnit }) {
  if (!isValidReps(reps)) return 'reps';
  if (!isValidLoad(load)) return 'load';
  const hasLoad = load !== null && load !== undefined;
  if (hasLoad && !(typeof loadUnit === 'string' && loadUnit.trim().length > 0)) return 'unit';
  return null;
}
