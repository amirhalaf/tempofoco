import { createBook } from '../../domain/entities/book.js';
import { fmtD }       from '../../shared/utils.js';

const DEFAULT_ANNUAL_GOAL = 12;

function _buildDefault() {
  return { books: [], annualGoal: DEFAULT_ANNUAL_GOAL };
}

/**
 * Use cases da Biblioteca.
 * @param {{ repository }} _
 */
export function makeBookUseCases({ repository }) {

  function _load() {
    const raw = repository.load();
    return raw ? { ..._buildDefault(), ...raw } : _buildDefault();
  }

  function _save(data) {
    repository.save(data);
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

  /** Adiciona novo livro. */
  function addBook({ title, totalPages }) {
    const data = _load();
    const book = createBook({ title, totalPages });
    data.books.push(book);
    _save(data);
    return book;
  }

  /** Remove livro pelo id. */
  function removeBook(id) {
    const data = _load();
    data.books = data.books.filter(b => b.id !== id);
    _save(data);
  }

  /**
   * Adiciona páginas lidas a um livro.
   * Se totalPages for atingido, marca como concluído.
   * @returns {{ book: Book, completed: boolean }}
   */
  function addPages(bookId, pages) {
    if (!pages || pages <= 0) return { book: null, completed: false };
    const data = _load();
    const book = data.books.find(b => b.id === bookId);
    if (!book) return { book: null, completed: false };

    book.pagesRead = Math.min(book.pagesRead + pages, book.totalPages);

    let completed = false;
    if (book.pagesRead >= book.totalPages && book.status === 'reading') {
      book.status      = 'done';
      book.completedAt = new Date().toISOString();
      completed        = true;
    }

    _save(data);
    return { book, completed };
  }

  /** Edita título e/ou total de páginas de um livro. */
  function editBook(id, { title, totalPages }) {
    const data = _load();
    const book = data.books.find(b => b.id === id);
    if (!book) return;
    if (title      !== undefined) book.title      = String(title).trim();
    if (totalPages !== undefined) {
      const pages = Math.max(Number(totalPages) || 1, 1);
      book.totalPages = pages;
      book.pagesRead  = Math.min(book.pagesRead, pages);
      if (book.pagesRead >= pages) {
        book.status      = 'done';
        book.completedAt = book.completedAt ?? new Date().toISOString();
      } else {
        book.status      = 'reading';
        book.completedAt = null;
      }
    }
    _save(data);
  }

  /** Marca livro como lendo (reabre um concluído). */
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

  /** Atualiza meta anual. */
  function setAnnualGoal(n) {
    const data    = _load();
    data.annualGoal = Math.max(Number(n) || 1, 1);
    _save(data);
  }

  return {
    getBooks, getCurrentBook,
    addBook, removeBook, editBook, reopenBook,
    addPages,
    getAnnualStats, setAnnualGoal,
  };
}
