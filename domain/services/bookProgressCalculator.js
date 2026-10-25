import { XP_CONFIG } from '../../shared/constants.js';
import { BOOK_STATUSES } from '../entities/book.js';

/**
 * Regra de negócio #12 — Progresso e conclusão de livros.
 *
 * Ponto único de verdade sobre quando um livro é considerado concluído e
 * quando o bônus de XP de conclusão pode ser pago. Usado tanto por
 * addPages() quanto por setStatus() — nenhum dos dois caminhos decide
 * conclusão por conta própria, ambos passam por aqui.
 *
 * Idempotência: a flag `xpBonusClaimed` é persistida no próprio livro e
 * nunca é resetada por reabertura — um livro só paga o bônus de conclusão
 * uma vez em toda a sua vida, mesmo que seja reaberto e concluído de novo.
 */

/** Porcentagem de progresso de leitura (0-100). */
export function calcBookPct(book) {
  return book.totalPages > 0
    ? Math.round((book.pagesRead / book.totalPages) * 100)
    : 0;
}

/** XP concedido pela conclusão de um livro (bônus único por livro). */
export function calcBookCompletionBonus() {
  return XP_CONFIG.BOOK_COMPLETION_BONUS;
}

/**
 * Quantas páginas de `pages` realmente avançam o livro (nunca mais do que o
 * que falta para `totalPages`). Fonte única de verdade sobre o progresso
 * "real" de um livro — usada para manter o HabitLog da "Leitura" (e, por
 * consequência, o Diário do Leitor e o XP de progresso) coerente com o que
 * de fato foi lido, mesmo quando o registro (ex: um preset de hábito) excede
 * as páginas restantes.
 * @param {object} book
 * @param {number} pages - quantidade de páginas a registrar
 * @returns {number} páginas efetivamente aplicadas (0 a `pages`)
 */
export function calcPagesToApply(book, pages) {
  if (!book || !Number.isFinite(pages) || pages <= 0) return 0;
  const remaining = Math.max(book.totalPages - book.pagesRead, 0);
  return Math.min(pages, remaining);
}

/**
 * Aplica o registro de páginas lidas a um livro.
 * @param {object} book
 * @param {number} pages - quantidade de páginas a somar (deve ser > 0)
 * @returns {{ book: object, completed: boolean, bonusAwarded: boolean }}
 */
export function applyPages(book, pages) {
  if (!book || !Number.isFinite(pages) || pages <= 0) {
    return { book, completed: false, bonusAwarded: false };
  }

  const pagesRead = Math.min(book.pagesRead + pages, book.totalPages);
  const crossedCompletion = pagesRead >= book.totalPages && book.status !== 'done';

  let updated = { ...book, pagesRead };
  let completed = false;
  let bonusAwarded = false;

  if (crossedCompletion) {
    completed = true;
    updated.status = 'done';
    updated.completedAt = updated.completedAt ?? new Date().toISOString();
    if (!updated.xpBonusClaimed) {
      updated.xpBonusClaimed = true;
      bonusAwarded = true;
    }
  }

  return { book: updated, completed, bonusAwarded };
}

/**
 * Aplica uma troca manual de status (quero_ler / reading / done / abandonado).
 * Marcar manualmente como 'done' força pagesRead = totalPages (coerência de
 * dados) e passa pela mesma checagem de xpBonusClaimed — não é possível
 * ganhar o bônus de novo saindo e voltando para 'done'.
 * @returns {{ book: object, completed: boolean, bonusAwarded: boolean }}
 */
export function applyStatusChange(book, newStatus) {
  if (!book || !BOOK_STATUSES.includes(newStatus)) {
    return { book, completed: false, bonusAwarded: false };
  }

  let updated = { ...book, status: newStatus };
  let completed = false;
  let bonusAwarded = false;

  if (newStatus === 'done') {
    completed = book.status !== 'done';
    updated.pagesRead = updated.totalPages;
    updated.completedAt = updated.completedAt ?? new Date().toISOString();
    if (!updated.xpBonusClaimed) {
      updated.xpBonusClaimed = true;
      bonusAwarded = true;
    }
  } else {
    updated.completedAt = null;
  }

  return { book: updated, completed, bonusAwarded };
}
