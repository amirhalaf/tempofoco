/**
 * Repositório genérico de hábitos.
 * Cada hábito usa sua própria chave de storage (definida em HABIT_CONFIGS[x].storageKey).
 * @param {string} storageKey
 */
export function createHabitRepository(storageKey) {
  function load() {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function save(data) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(data));
    } catch {}
  }

  return { load, save };
}
