import { newId } from '../../shared/utils.js';

/**
 * Entidade resenha — vinculada a um livro da Biblioteca por `bookId`.
 * `page` é opcional: null representa uma resenha geral (sem página específica).
 */
export function createReview({ id, bookId, text, page, createdAt, updatedAt } = {}) {
  const now = new Date().toISOString();
  return {
    id:        id     ?? newId(),
    bookId:    String(bookId || ''),
    text:      String(text || '').trim(),
    page:      Number.isInteger(page) && page > 0 ? page : null,
    createdAt: createdAt ?? now,
    updatedAt: updatedAt ?? createdAt ?? now,
  };
}
