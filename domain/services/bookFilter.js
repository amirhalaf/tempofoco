import { calcBookPct } from './bookProgressCalculator.js';

/**
 * Busca e filtro de livros da estante.
 * @param {object[]} books
 * @param {{ query?: string, status?: string }} opts - status 'all' ignora o filtro
 */
export function filterBooks(books, { query = '', status = 'all' } = {}) {
  const q = query.trim().toLowerCase();
  return books.filter((b) => {
    if (status !== 'all' && b.status !== status) return false;
    if (!q) return true;
    return b.title.toLowerCase().includes(q) || (b.author || '').toLowerCase().includes(q);
  });
}

/**
 * Ordena livros por título, autor, progresso ou data de adição (mais recente primeiro).
 * @param {object[]} books
 * @param {'title'|'author'|'progress'|'recent'} by
 */
export function sortBooks(books, by = 'title') {
  const arr = [...books];
  switch (by) {
    case 'progress':
      return arr.sort((a, b) => calcBookPct(b) - calcBookPct(a));
    case 'recent':
      return arr.sort((a, b) => new Date(b.addedAt) - new Date(a.addedAt));
    case 'author':
      return arr.sort((a, b) => (a.author || '').localeCompare(b.author || ''));
    case 'title':
    default:
      return arr.sort((a, b) => a.title.localeCompare(b.title));
  }
}
