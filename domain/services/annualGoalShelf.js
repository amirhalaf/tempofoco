/**
 * Regra de negócio #14 — Estante da Meta Anual.
 *
 * Seleção curada de livros por ano-calendário, independente da contagem
 * automática de `getAnnualStats()` (que conta qualquer livro concluído no
 * ano). `annualGoal` continua sendo o único número-alvo — essas funções
 * nunca o leem nem o alteram.
 *
 * Tudo aqui é puro e imutável: cada função recebe o mapa `goalBooksByYear`
 * (`{ [year]: bookId[] }`) e devolve um novo mapa, nunca muta o recebido.
 */

/** IDs selecionados para a meta de um ano específico (nunca undefined). */
export function getGoalBookIds(goalBooksByYear, year) {
  return (goalBooksByYear && goalBooksByYear[year]) || [];
}

/** Adiciona um livro à seleção do ano, sem duplicar. */
export function addBookToGoal(goalBooksByYear, year, bookId) {
  const current = getGoalBookIds(goalBooksByYear, year);
  if (current.includes(bookId)) return goalBooksByYear || {};
  return { ...(goalBooksByYear || {}), [year]: [...current, bookId] };
}

/** Remove um livro da seleção do ano — nunca mexe na biblioteca em si. */
export function removeBookFromGoal(goalBooksByYear, year, bookId) {
  const current = getGoalBookIds(goalBooksByYear, year);
  return { ...(goalBooksByYear || {}), [year]: current.filter((id) => id !== bookId) };
}

/**
 * Estatísticas da estante curada: quantos livros selecionados, quantos
 * deles já estão concluídos. IDs órfãos (livro excluído da biblioteca
 * depois de selecionado) são ignorados — nunca quebram a contagem.
 */
export function calcGoalShelfStats(books, goalBookIds) {
  const selectedBooks = goalBookIds
    .map((id) => books.find((b) => b.id === id))
    .filter(Boolean);
  const completed = selectedBooks.filter((b) => b.status === 'done').length;
  return { selected: selectedBooks.length, completed };
}
