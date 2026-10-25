import {
  aggregateByDay, aggregateByMonth, calcAverageOnActiveDays, recentLogs,
} from '../../domain/services/readingHistoryAnalyzer.js';

/**
 * Use case do Diário do Leitor (Regra #15).
 *
 * Só leitura — não escreve nada e não cria nenhuma fonte de verdade nova.
 * O hábito "Leitura" (`leituraUC`) continua sendo o único dono do
 * histórico diário de páginas; `bookUC.getAnnualStats()` continua sendo o
 * único dono da contagem de livros concluídos no ano. Este use case só
 * agrega e expõe o que esses dois já persistem.
 * @param {{ leituraUC, bookUC }} _
 */
export function makeReadingHistoryUseCases({ leituraUC, bookUC }) {

  function _logs() {
    return leituraUC.getData().logs || [];
  }

  function getDailyHistory()        { return aggregateByDay(_logs()); }
  function getMonthlyHistory()      { return aggregateByMonth(_logs()); }
  function getAverageOnActiveDays() { return calcAverageOnActiveDays(_logs()); }
  function getRecentEntries(limit)  { return recentLogs(_logs(), limit); }

  /** Delega 100% para getAnnualStats() — sem recalcular nem duplicar. */
  function getBooksCompletedThisYear() {
    return bookUC.getAnnualStats();
  }

  return {
    getDailyHistory, getMonthlyHistory, getAverageOnActiveDays,
    getRecentEntries, getBooksCompletedThisYear,
  };
}
