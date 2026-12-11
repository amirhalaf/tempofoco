import { createBook }                                        from '../../domain/entities/book.js';
import { applyPages, applyStatusChange, calcBookCompletionBonus } from '../../domain/services/bookProgressCalculator.js';
import {
  getGoalBookIds, addBookToGoal, removeBookFromGoal, calcGoalShelfStats,
}                                                             from '../../domain/services/annualGoalShelf.js';
import { isValidImageUrl, asArray }                          from '../../shared/utils.js';
import { compensateFailedXp }                                from './xpCompensation.js';
import { xpKeys }                                            from '../../domain/services/xpLedger.js';

const DEFAULT_ANNUAL_GOAL = 12;

function _buildDefault() {
  return { books: [], annualGoal: DEFAULT_ANNUAL_GOAL, goalBooksByYear: {} };
}

function _currentYear() {
  return String(new Date().getFullYear());
}

/**
 * Use cases da Biblioteca.
 * @param {{ repository, playerUC, notifier }} _
 * - playerUC/notifier são usados exclusivamente para o bônus de conclusão de
 *   livro (regra #12) — o XP de progresso diário continua 100% no hábito
 *   "Leitura" (habitUseCases), que não é tocado por este arquivo.
 */
export function makeBookUseCases({ repository, playerUC, notifier }) {

  function _load() {
    const raw  = repository.load();
    const data = raw ? { ..._buildDefault(), ...raw } : _buildDefault();
    // Normaliza cada livro via createBook: livros antigos (v1) ganham os
    // campos novos (author/coverUrl/rating/xpBonusClaimed) com default
    // seguro, sem perder nenhum dado existente.
    // asArray() + filter(null) protegem contra `books` corrompido (não-array,
    // ou contendo elementos null) sem lançar exceção (BUG-02 da auditoria).
    data.books = asArray(data.books).filter((b) => b != null).map(createBook);
    return data;
  }

  /** @returns {boolean} false se a gravação falhou (o aviso vem do repositório). */
  function _save(data) {
    return repository.save(data) !== false;
  }

  /**
   * Grava o livro alterado e, se ele acabou de ser concluído, concede o bônus
   * (AUD-06). Sem o livro gravado, nada é concedido; se o XP falhar, o livro
   * volta a como estava (compensação) e o bônus continua disponível.
   */
  function _saveAndReward(previous, data, book, bonusAwarded) {
    if (!_save(data)) return { saved: false, bonusAwarded: false };
    if (!bonusAwarded) return { saved: true, bonusAwarded: false };

    const bonus    = calcBookCompletionBonus();
    const bookId   = String(book.id);
    const xpResult = playerUC.addXp(bonus, [{ key: xpKeys.bookCompletion(bookId), amount: bonus, source: 'book_completion', ref: bookId }]);
    if (xpResult?.saved === false) {
      return {
        bonusAwarded: false,
        ...compensateFailedXp({ repository, previous, notifier, undone: 'A conclusão do livro foi desfeita — tente de novo.' }),
      };
    }
    if (xpResult?.duplicate && !(xpResult.gained > 0)) {
      notifier.notify(`📚 "${book.title}" concluído! O bônus deste livro já tinha sido recebido.`, 'ok');
    } else {
      notifier.notify(`📚 "${book.title}" concluído! +${bonus} XP 🎉`, 'ok');
    }
    return { saved: true, bonusAwarded: true, xpResult };
  }

  /** Retorna todos os livros (lista completa). */
  function getBooks() {
    return _load().books;
  }

  /** Retorna livro ativo (em leitura) mais recentemente adicionado. */
  function getCurrentBook() {
    const books = _load().books.filter(b => b.status === 'reading');
    return books[books.length - 1] ?? null;
  }

  /** Adiciona novo livro. @returns {object|null} null se a gravação falhou */
  function addBook({ title, totalPages, author, coverUrl }) {
    const data = _load();
    const book = createBook({
      title,
      totalPages,
      author,
      coverUrl: isValidImageUrl(coverUrl) ? coverUrl : '',
    });
    data.books.push(book);
    return _save(data) ? book : null;
  }

  /** Remove livro pelo id. */
  function removeBook(id) {
    const data = _load();
    data.books = data.books.filter(b => b.id !== id);
    _save(data);
  }

  /**
   * Adiciona páginas lidas a um livro.
   * Se totalPages for atingido, marca como concluído e concede o bônus de
   * XP de conclusão — uma única vez por livro (domain/bookProgressCalculator
   * garante a idempotência via book.xpBonusClaimed).
   * @returns {{ book: object|null, completed: boolean, bonusAwarded: boolean, xpResult?: object,
   *             saved?: boolean, inconsistent?: boolean }} saved:false → nada mudou (AUD-06)
   */
  function addPages(bookId, pages) {
    if (!pages || pages <= 0) return { book: null, completed: false, bonusAwarded: false };
    const previous = _load();
    const data = _load();
    const book = data.books.find(b => b.id === bookId);
    if (!book) return { book: null, completed: false, bonusAwarded: false };
    // Só livro em leitura recebe páginas (concluído, na fila ou abandonado: nada muda).
    if (book.status !== 'reading') return { book: null, completed: false, bonusAwarded: false, saved: false };

    const result = applyPages(book, pages);
    Object.assign(book, result.book);
    const r = _saveAndReward(previous, data, book, result.bonusAwarded);
    if (!r.saved) return { book: null, completed: false, ...r };
    return { book, completed: result.completed, ...r };
  }

  /**
   * Troca o status manualmente (quero_ler | reading | done | abandonado).
   * Marcar como 'done' passa pela mesma regra de conclusão do addPages —
   * não é possível ganhar o bônus de novo saindo e voltando para 'done'.
   * @returns {{ book: object|null, bonusAwarded: boolean, xpResult?: object,
   *             saved?: boolean, inconsistent?: boolean }} saved:false → nada mudou (AUD-06)
   */
  function setStatus(id, newStatus) {
    const previous = _load();
    const data = _load();
    const book = data.books.find(b => b.id === id);
    if (!book) return { book: null, bonusAwarded: false };

    const result = applyStatusChange(book, newStatus);
    Object.assign(book, result.book);
    const r = _saveAndReward(previous, data, book, result.bonusAwarded);
    return { book: r.saved ? book : null, ...r };
  }

  /** Define a avaliação pessoal (1-5 estrelas) ou limpa (null). */
  function setRating(id, stars) {
    const data = _load();
    const book = data.books.find(b => b.id === id);
    if (!book) return;
    const n = Number(stars);
    book.rating = Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
    _save(data);
  }

  /**
   * Edita título, páginas, autor e/ou capa — correção de dados, não um
   * evento de conclusão: nunca concede o bônus de XP nem altera
   * xpBonusClaimed. Só força o status para 'reading' se o livro estava
   * 'done' e a redução de totalPages o tirou da conclusão; não força
   * 'reading' em livros 'quero_ler'/'abandonado'.
   */
  function editBook(id, { title, totalPages, author, coverUrl }) {
    const data = _load();
    const book = data.books.find(b => b.id === id);
    if (!book) return;
    if (title      !== undefined) book.title  = String(title).trim();
    if (author     !== undefined) book.author = String(author || '').trim();
    if (coverUrl   !== undefined) book.coverUrl = isValidImageUrl(coverUrl) ? coverUrl.trim() : '';
    if (totalPages !== undefined) {
      const pages = Math.max(Number(totalPages) || 1, 1);
      book.totalPages = pages;
      book.pagesRead  = Math.min(book.pagesRead, pages);
      if (book.pagesRead < pages && book.status === 'done') {
        book.status      = 'reading';
        book.completedAt = null;
      }
    }
    _save(data);
  }

  /** Marca livro como lendo (reabre um concluído ou um item da wishlist). */
  function reopenBook(id) {
    const data = _load();
    const book = data.books.find(b => b.id === id);
    if (!book) return;
    book.status      = 'reading';
    book.completedAt = null;
    _save(data);
  }

  /** Retorna estatísticas anuais. */
  function getAnnualStats() {
    const data  = _load();
    const year  = new Date().getFullYear();
    const yearStr = String(year);
    const completed = data.books.filter(b =>
      b.status === 'done' && b.completedAt && b.completedAt.startsWith(yearStr)
    );
    return {
      goal:      data.annualGoal,
      completed: completed.length,
      books:     completed,
      year,
    };
  }

  /** Atualiza meta anual. @returns {boolean} false se não gravou */
  function setAnnualGoal(n) {
    const data    = _load();
    data.annualGoal = Math.max(Number(n) || 1, 1);
    return _save(data);
  }

  // ── Estante da Meta Anual (Regra #14) ───────────────────────────────────
  // Seleção curada por ano-calendário, independente de getAnnualStats() —
  // não lê nem altera `annualGoal`.

  /** Adiciona um livro à seleção de um ano (sem duplicar). */
  function addToGoalShelf(bookId, year = _currentYear()) {
    const data = _load();
    data.goalBooksByYear = addBookToGoal(data.goalBooksByYear, year, bookId);
    _save(data);
  }

  /** Remove um livro da seleção — nunca exclui o livro da biblioteca. */
  function removeFromGoalShelf(bookId, year = _currentYear()) {
    const data = _load();
    data.goalBooksByYear = removeBookFromGoal(data.goalBooksByYear, year, bookId);
    _save(data);
  }

  /** Livros selecionados para a meta de um ano. IDs órfãos são ignorados. */
  function getGoalShelf(year = _currentYear()) {
    const data = _load();
    const ids  = getGoalBookIds(data.goalBooksByYear, year);
    return ids.map((id) => data.books.find((b) => b.id === id)).filter(Boolean);
  }

  /** `{ selected, completed }` — quantos selecionados, quantos concluídos. */
  function getGoalShelfStats(year = _currentYear()) {
    const data = _load();
    const ids  = getGoalBookIds(data.goalBooksByYear, year);
    return calcGoalShelfStats(data.books, ids);
  }

  /** Anos com alguma seleção salva, mais recente primeiro. */
  function getGoalShelfYears() {
    const data = _load();
    return Object.keys(data.goalBooksByYear || {}).sort((a, b) => b - a);
  }

  return {
    getBooks, getCurrentBook,
    addBook, removeBook, editBook, reopenBook,
    addPages, setStatus, setRating,
    getAnnualStats, setAnnualGoal,
    addToGoalShelf, removeFromGoalShelf, getGoalShelf, getGoalShelfStats, getGoalShelfYears,
  };
}
