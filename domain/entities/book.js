import { uid, fmtD } from '../../shared/utils.js';

/**
 * Entidade livro da Biblioteca.
 * status: 'reading' | 'done'
 */
export function createBook({ id, title, totalPages, pagesRead, status, addedAt, completedAt } = {}) {
  const pages = Math.max(Number(totalPages) || 0, 1);
  const read  = Math.min(Math.max(Number(pagesRead) || 0, 0), pages);
  return {
    id:          id          ?? uid(),
    title:       String(title || 'Sem título').trim(),
    totalPages:  pages,
    pagesRead:   read,
    status:      status      ?? (read >= pages ? 'done' : 'reading'),
    addedAt:     addedAt     ?? new Date().toISOString(),
    completedAt: completedAt ?? null,
  };
}
