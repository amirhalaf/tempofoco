/**
 * Repositório de exercícios customizados da Musculação.
 * Só os customizados — o catálogo padrão (DEFAULT_EXERCISE_CATALOG) é uma
 * constante e nunca passa por aqui.
 * Armazena: { custom: Exercise[] }
 */
export function createExerciseRepository({ onSaveError, canWrite } = {}) {
  const KEY = 'musculacao_exercicios_v1';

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
