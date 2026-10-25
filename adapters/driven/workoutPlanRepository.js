/**
 * Repositório de fichas de treino da Musculação.
 * Chave separada de musculacao_exercicios_v1 — mesmo padrão de
 * bookRepository.js/reviewRepository.js (cada agregado, sua própria chave).
 * Armazena: { plans: WorkoutPlan[] }
 */
export function createWorkoutPlanRepository({ onSaveError, canWrite } = {}) {
  const KEY = 'musculacao_fichas_v1';

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  /** @returns {boolean} false se a gravação falhou (avisa onSaveError — AUD-06). */
  function save(data) {
    // AUD-05: só a aba que tem o controle grava (sem aviso: a tela de pausa explica).
    if (canWrite && !canWrite()) return false;
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
      return true;
    } catch {
      onSaveError?.(KEY);
      return false;
    }
  }

  return { load, save };
}
