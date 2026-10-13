/**
 * Repositório de fichas de treino da Musculação.
 * Chave separada de musculacao_exercicios_v1 — mesmo padrão de
 * bookRepository.js/reviewRepository.js (cada agregado, sua própria chave).
 * Armazena: { plans: WorkoutPlan[] }
 */
export function createWorkoutPlanRepository() {
  const KEY = 'musculacao_fichas_v1';

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function save(data) {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch {}
  }

  return { load, save };
}
