/**
 * Repositório genérico de hábitos.
 * Cada hábito usa sua própria chave de storage (definida em HABIT_CONFIGS[x].storageKey).
 * @param {string} storageKey
 */
export function createHabitRepository(storageKey, { onSaveError, canWrite } = {}) {
  function load() {
    try {
      const raw = localStorage.getItem(storageKey);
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
      localStorage.setItem(storageKey, JSON.stringify(data));
      return true;
    } catch {
      onSaveError?.(storageKey);
      return false;
    }
  }

  return { load, save };
}
