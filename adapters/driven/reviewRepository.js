/**
 * Repositório de resenhas da Biblioteca.
 * Chave separada de `biblioteca_v1` — mesmo padrão de `calendarRepository.js`.
 * Armazena: { reviews: Review[] }
 */
export function createReviewRepository({ onSaveError } = {}) {
  const KEY = 'biblioteca_resenhas_v1';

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
