import { newId } from '../../shared/utils.js';

/**
 * Status possíveis de um livro na Biblioteca.
 * 'reading' e 'done' existem desde a v1 — nomes preservados por compatibilidade.
 */
export const BOOK_STATUSES = ['quero_ler', 'reading', 'done', 'abandonado'];

/**
 * Entidade livro da Biblioteca.
 * Campos novos (author, coverUrl, rating, xpBonusClaimed) são opcionais e
 * sempre recebem default seguro — livros antigos (v1) são normalizados ao
 * passar por createBook() sem perda de dados.
 */
export function createBook({
  id,
  title,
  author,
  totalPages,
  pagesRead,
  status,
  coverUrl,
  rating,
  addedAt,
  completedAt,
  xpBonusClaimed,
} = {}) {
  const pages = Math.max(Number(totalPages) || 0, 1);
  const read  = Math.min(Math.max(Number(pagesRead) || 0, 0), pages);
  const validStatus = BOOK_STATUSES.includes(status)
    ? status
    : (read >= pages ? 'done' : 'reading');
  const validRating = Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : null;

  return {
    id:             id          ?? newId(),
    title:          String(title || 'Sem título').trim(),
    author:         author ? String(author).trim() : '',
    totalPages:     pages,
    pagesRead:      read,
    status:         validStatus,
    coverUrl:       coverUrl ? String(coverUrl).trim() : '',
    rating:         validRating,
    addedAt:        addedAt        ?? new Date().toISOString(),
    completedAt:    completedAt    ?? null,
    xpBonusClaimed: xpBonusClaimed ?? false,
  };
}
