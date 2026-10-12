/**
 * Regra de negócio #13 — Resenhas.
 *
 * Validação, ordenação e agrupamento puros. Resenhas nunca concedem XP nem
 * alteram progresso de leitura, metas, hábitos ou ofensiva — nenhuma função
 * aqui (nem o use case que as usa) toca em player/hábito/checkpoint.
 */

/** Texto é obrigatório (não vazio após trim). */
export function isValidReviewText(text) {
  return !!(text && String(text).trim().length > 0);
}

/**
 * Página é opcional (null = resenha geral). Quando informada, precisa ser
 * um inteiro positivo que não ultrapasse o total de páginas do livro.
 * @param {number|null} page
 * @param {{ totalPages: number }|null} book
 */
export function isValidReviewPage(page, book) {
  if (page === null || page === undefined) return true;
  if (!Number.isInteger(page) || page <= 0) return false;
  if (book && page > book.totalPages) return false;
  return true;
}

/** Ordena por página crescente; resenhas gerais (sem página) vão para o fim. */
export function sortReviewsByPage(reviews) {
  return [...reviews].sort((a, b) => {
    if (a.page === null && b.page === null) return 0;
    if (a.page === null) return 1;
    if (b.page === null) return -1;
    return a.page - b.page;
  });
}

/** Ordena por data de criação, mais recente primeiro. */
export function sortReviewsByDate(reviews) {
  return [...reviews].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

/** Agrupa resenhas por bookId — usado na visão geral da biblioteca. */
export function groupReviewsByBook(reviews) {
  const map = {};
  reviews.forEach((r) => {
    (map[r.bookId] ??= []).push(r);
  });
  return map;
}
