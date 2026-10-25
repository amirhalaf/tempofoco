import { createReview }                      from '../../domain/entities/review.js';
import { isValidReviewText, isValidReviewPage } from '../../domain/services/reviewValidator.js';
import { asArray }                           from '../../shared/utils.js';

function _buildDefault() {
  return { reviews: [] };
}

/**
 * Use cases de Resenhas.
 * @param {{ repository, bookUC }} _
 * - Recebe só `repository` e `bookUC` (pra validar bookId/página) —
 *   deliberadamente SEM `playerUC`/`notifier`: resenha não tem como conceder
 *   XP nem notificar nada relacionado a progresso, por construção.
 */
export function makeReviewUseCases({ repository, bookUC }) {

  function _load() {
    const raw  = repository.load();
    const data = raw ? { ..._buildDefault(), ...raw } : _buildDefault();
    // Normaliza cada resenha via createReview — mesma estratégia de
    // retrocompatibilidade usada em bookUseCases._load(). asArray() +
    // filter(null) protegem contra `reviews` corrompido (BUG-02 da auditoria).
    data.reviews = asArray(data.reviews).filter((r) => r != null).map(createReview);
    return data;
  }

  function _save(data) {
    repository.save(data);
  }

  function _findBook(bookId) {
    return bookUC.getBooks().find((b) => b.id === bookId) || null;
  }

  /** Todas as resenhas da biblioteca (visão geral). */
  function getReviews() {
    return _load().reviews;
  }

  /** Resenhas de um livro específico. */
  function getReviewsForBook(bookId) {
    return _load().reviews.filter((r) => r.bookId === bookId);
  }

  /**
   * Cria uma resenha. `page` já deve chegar como número inteiro ou `null`
   * (parse feito no controller, mesmo padrão de addBook/editBook).
   * @returns {{ success: boolean, review?: object, error?: 'text'|'book'|'page' }}
   */
  function addReview({ bookId, text, page }) {
    if (!isValidReviewText(text)) return { success: false, error: 'text' };

    const book = _findBook(bookId);
    if (!book) return { success: false, error: 'book' };

    if (!isValidReviewPage(page, book)) return { success: false, error: 'page' };

    const data = _load();
    const review = createReview({ bookId, text, page });
    data.reviews.push(review);
    _save(data);
    return { success: true, review };
  }

  /**
   * Edita texto e/ou página. `createdAt` nunca é tocado; `updatedAt` é
   * sempre atualizado para agora.
   * @returns {{ success: boolean, review?: object, error?: 'text'|'page'|'notfound' }}
   */
  function editReview(id, { text, page }) {
    const data = _load();
    const review = data.reviews.find((r) => r.id === id);
    if (!review) return { success: false, error: 'notfound' };

    const nextText = text !== undefined ? String(text).trim() : review.text;
    if (!isValidReviewText(nextText)) return { success: false, error: 'text' };

    const book = _findBook(review.bookId);
    const nextPage = page !== undefined ? page : review.page;
    if (!isValidReviewPage(nextPage, book)) return { success: false, error: 'page' };

    review.text      = nextText;
    review.page      = nextPage;
    review.updatedAt = new Date().toISOString();
    // createdAt propositalmente não é reatribuído.

    _save(data);
    return { success: true, review };
  }

  /** Remove uma resenha pelo id. */
  function removeReview(id) {
    const data = _load();
    data.reviews = data.reviews.filter((r) => r.id !== id);
    _save(data);
  }

  /** Remove todas as resenhas de um livro — usado na exclusão em cascata. */
  function removeReviewsForBook(bookId) {
    const data = _load();
    data.reviews = data.reviews.filter((r) => r.bookId !== bookId);
    _save(data);
  }

  return {
    getReviews, getReviewsForBook,
    addReview, editReview, removeReview, removeReviewsForBook,
  };
}
