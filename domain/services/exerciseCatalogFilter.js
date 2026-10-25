/**
 * Busca e filtro do catálogo de exercícios (Regra #16).
 * @param {object[]} exercises
 * @param {{ query?: string, muscleGroup?: string, includeArchived?: boolean }} opts
 *   muscleGroup 'all' ignora o filtro; includeArchived default false (oculta
 *   exercícios arquivados por padrão, igual ao comportamento do seletor).
 */
export function filterExercises(exercises, { query = '', muscleGroup = 'all', includeArchived = false } = {}) {
  const q = query.trim().toLowerCase();
  return exercises.filter((e) => {
    if (!includeArchived && e.archived) return false;
    if (muscleGroup !== 'all' && !e.muscleGroups.includes(muscleGroup)) return false;
    if (!q) return true;
    return e.name.toLowerCase().includes(q);
  });
}
