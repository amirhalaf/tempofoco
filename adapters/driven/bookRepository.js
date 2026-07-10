/**
 * Repositório de livros da Biblioteca.
 * Armazena: { books: Book[], annualGoal: number }
 */
export function createBookRepository() {
  const KEY = 'biblioteca_v1';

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
