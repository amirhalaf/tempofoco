/**
 * Repositório de resenhas da Biblioteca.
 * Chave separada de `biblioteca_v1` — mesmo padrão de `calendarRepository.js`.
 * Armazena: { reviews: Review[] }
 */
export function createReviewRepository() {
  const KEY = 'biblioteca_resenhas_v1';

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
