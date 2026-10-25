import { createExercise }           from '../../domain/entities/exercise.js';
import { filterExercises }          from '../../domain/services/exerciseCatalogFilter.js';
import { DEFAULT_EXERCISE_CATALOG } from '../../shared/constants.js';
import { asArray }                  from '../../shared/utils.js';

function _buildDefault() {
  return { custom: [] };
}

/**
 * Use cases de Exercícios (catálogo + cadastro manual — Regra #16).
 * @param {{ repository, planUC }} _
 * - `planUC` (workoutPlanUseCases) é usado só pra leitura (getPlans()), pra
 *   checar se um exercício customizado está referenciado em alguma ficha
 *   antes de permitir exclusão definitiva — mesmo padrão unidirecional de
 *   reviewUseCases recebendo bookUC. planUC nunca sabe que exerciseUC existe.
 */
export function makeExerciseUseCases({ repository, planUC }) {

  function _load() {
    const raw  = repository.load();
    const data = raw ? { ..._buildDefault(), ...raw } : _buildDefault();
    // asArray() + filter(null) protegem contra formato corrompido (BUG-02 da auditoria).
    data.custom = asArray(data.custom).filter((e) => e != null).map(createExercise);
    return data;
  }

  function _save(data) {
    repository.save(data);
  }

  /** Catálogo completo: padrão (constante) + customizados. */
  function getCatalog({ includeArchived = false } = {}) {
    const custom = _load().custom;
    const all = [...DEFAULT_EXERCISE_CATALOG, ...custom];
    return includeArchived ? all : all.filter((e) => !e.archived);
  }

  function searchExercises(opts = {}) {
    return filterExercises(getCatalog({ includeArchived: opts.includeArchived }), opts);
  }

  /** Cadastro manual — sempre customizado (isCustom: true). */
  function addExercise({ name, muscleGroups, equipment }) {
    if (!name || !String(name).trim()) return { success: false, reason: 'name' };
    const data = _load();
    const exercise = createExercise({ name, muscleGroups, equipment, isCustom: true });
    data.custom.push(exercise);
    _save(data);
    return { success: true, exercise };
  }

  /**
   * Edita metadados de um exercício customizado — nunca reescreve snapshots
   * históricos (fichas/sessões guardam seu próprio nome no momento do
   * registro; isso só muda o catálogo daqui pra frente). Exercícios do
   * catálogo padrão (seed) nunca estão em `data.custom` — editExercise
   * sempre retorna 'notfound' pra eles, por construção.
   */
  function editExercise(id, { name, muscleGroups, equipment } = {}) {
    const data = _load();
    const exercise = data.custom.find((e) => e.id === id);
    if (!exercise) return { success: false, reason: 'notfound' };

    if (name !== undefined) {
      if (!String(name).trim()) return { success: false, reason: 'name' };
      exercise.name = String(name).trim();
    }
    if (muscleGroups !== undefined) {
      exercise.muscleGroups = Array.isArray(muscleGroups) ? muscleGroups.filter((g) => typeof g === 'string' && g) : [];
    }
    if (equipment !== undefined) exercise.equipment = String(equipment || '').trim();

    _save(data);
    return { success: true, exercise };
  }

  function _setArchived(id, archived) {
    const data = _load();
    const exercise = data.custom.find((e) => e.id === id);
    if (!exercise) return { success: false, reason: 'notfound' };
    exercise.archived = archived;
    _save(data);
    return { success: true, exercise };
  }

  /** Alternativa segura à exclusão — reversível, preserva fichas/sessões existentes. */
  function archiveExercise(id)   { return _setArchived(id, true); }
  function unarchiveExercise(id) { return _setArchived(id, false); }

  function _isReferencedInPlans(id) {
    return planUC.getPlans().some((plan) => plan.exercises.some((pe) => pe.exerciseId === id));
  }

  /**
   * Exclusão definitiva — só permitida se o exercício não estiver em
   * nenhuma ficha. Etapa 2 vai estender essa checagem pra também considerar
   * sessões históricas (diário de treino) antes de permitir a exclusão.
   * @returns {{ success: boolean, reason?: 'notfound'|'in_use' }}
   */
  function removeExercise(id) {
    const data = _load();
    const exercise = data.custom.find((e) => e.id === id);
    if (!exercise) return { success: false, reason: 'notfound' };
    if (_isReferencedInPlans(id)) return { success: false, reason: 'in_use' };

    data.custom = data.custom.filter((e) => e.id !== id);
    _save(data);
    return { success: true };
  }

  return {
    getCatalog, searchExercises,
    addExercise, editExercise,
    archiveExercise, unarchiveExercise,
    removeExercise,
  };
}
