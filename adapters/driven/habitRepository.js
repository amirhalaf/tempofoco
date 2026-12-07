/**
 * Repositório genérico de hábitos.
 * Cada hábito usa sua própria chave de storage (definida em HABIT_CONFIGS[x].storageKey).
 * @param {string} storageKey
 */
export function createHabitRepository(storageKey, { onSaveError, canWrite, keyFor } = {}) {
  // Etapa 7 (Regra #26): chave física do escopo desta página — no modo local é
  // a chave de sempre; numa conta, `acct:<id>:` + a chave. Resolvida a cada
  // acesso, dentro do try: escopo indisponível = nada é lido nem gravado.
  const key = () => (keyFor ? keyFor(storageKey) : storageKey);
  function load() {
    try {
      const raw = localStorage.getItem(key());
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  /** @returns {boolean} false se a gravação falhou (avisa onSaveError — AUD-06). */
  function save(data) {
    // AUD-05: só a aba que tem o controle grava (sem aviso: a tela de pausa explica).
    if (canWrite && !canWrite()) return false;
    let k = storageKey;
    try {
      localStorage.setItem(k = key(), JSON.stringify(data));
      return true;
    } catch {
      onSaveError?.(k);
      return false;
    }
  }

  return { load, save };
}
