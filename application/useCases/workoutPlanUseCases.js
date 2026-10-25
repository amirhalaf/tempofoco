import { createWorkoutPlan }                          from '../../domain/entities/workoutPlan.js';
import { validatePlan, reorderExercises }             from '../../domain/services/workoutPlanValidator.js';
import { asArray }                                    from '../../shared/utils.js';

function _buildDefault() {
  return { plans: [] };
}

/**
 * Use cases de Fichas de Treino (Regra #17).
 * @param {{ repository }} _
 */
export function makeWorkoutPlanUseCases({ repository }) {

  function _load() {
    const raw  = repository.load();
    const data = raw ? { ..._buildDefault(), ...raw } : _buildDefault();
    // asArray() + filter(null) protegem contra formato corrompido, mesmo
    // padrão de bookUseCases/reviewUseCases/habitUseCases (BUG-02 da auditoria).
    data.plans = asArray(data.plans).filter((p) => p != null).map(createWorkoutPlan);
    return data;
  }

  function _save(data) {
    repository.save(data);
  }

  function getPlans() {
    return _load().plans;
  }

  function getPlan(id) {
    return _load().plans.find((p) => p.id === id) || null;
  }

  /**
   * Cria uma ficha. Recusa com motivo claro se inválida — nunca normaliza
   * silenciosamente targetSets/targetReps/etc. (validatePlan decide antes
   * de createWorkoutPlan ser chamado).
   * @returns {{ success: boolean, plan?: object, reason?: string, exerciseIndex?: number }}
   */
  function addPlan({ name, exercises }) {
    const check = validatePlan({ name, exercises });
    if (!check.valid) return { success: false, reason: check.reason, exerciseIndex: check.exerciseIndex };

    const data = _load();
    const plan = createWorkoutPlan({ name, exercises });
    data.plans.push(plan);
    _save(data);
    return { success: true, plan };
  }

  /**
   * Edita nome e/ou exercícios de uma ficha existente. Preserva a ordem do
   * array `exercises` recebido — nunca reordena por conta própria. Recusa
   * com motivo claro se o resultado final for inválido.
   */
  function editPlan(id, { name, exercises } = {}) {
    const data = _load();
    const idx  = data.plans.findIndex((p) => p.id === id);
    if (idx === -1) return { success: false, reason: 'notfound' };

    const existing      = data.plans[idx];
    const nextName      = name !== undefined ? name : existing.name;
    const nextExercises = exercises !== undefined ? exercises : existing.exercises;

    const check = validatePlan({ name: nextName, exercises: nextExercises });
    if (!check.valid) return { success: false, reason: check.reason, exerciseIndex: check.exerciseIndex };

    const updated = createWorkoutPlan({
      id: existing.id, name: nextName, exercises: nextExercises,
      createdAt: existing.createdAt, updatedAt: new Date().toISOString(),
    });
    data.plans[idx] = updated;
    _save(data);
    return { success: true, plan: updated };
  }

  function removePlan(id) {
    const data = _load();
    data.plans = data.plans.filter((p) => p.id !== id);
    _save(data);
  }

  /** Reordena um exercício dentro da ficha (↑↓). Não recalcula validação — reordenar não pode tornar algo inválido. */
  function reorderExercise(planId, fromIdx, toIdx) {
    const data = _load();
    const plan = data.plans.find((p) => p.id === planId);
    if (!plan) return { success: false, reason: 'notfound' };

    plan.exercises = reorderExercises(plan.exercises, fromIdx, toIdx);
    plan.updatedAt = new Date().toISOString();
    _save(data);
    return { success: true, plan };
  }

  return { getPlans, getPlan, addPlan, editPlan, removePlan, reorderExercise };
}
