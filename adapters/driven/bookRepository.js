/**
 * Repositório de livros da Biblioteca.
 * Armazena: { books: Book[], annualGoal: number }
 */
export function createBookRepository({ onSaveError } = {}) {
  const KEY = 'biblioteca_v1';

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
