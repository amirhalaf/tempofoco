/**
 * Regra de negócio #15 — Diário do Leitor.
 *
 * Deriva 100% dos registros já persistidos no hábito "Leitura"
 * (HabitLog[] — ver domain/entities/habitLog.js). Nenhuma estimativa:
 * médias e agregações só consideram dias com registro real. Não é uma
 * segunda fonte de verdade — só lê o que o hábito "Leitura" já guarda.
 */

/** Soma de páginas por dia (só dias com registro), mais antigo primeiro. */
export function aggregateByDay(logs) {
  const byDate = {};
  logs.forEach((l) => { byDate[l.date] = (byDate[l.date] || 0) + l.amount; });
  return Object.entries(byDate)
    .map(([date, amount]) => ({ date, amount }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Soma de páginas por mês ("YYYY-MM"), mais antigo primeiro. */
export function aggregateByMonth(logs) {
  const byMonth = {};
  logs.forEach((l) => {
    const month = l.date.slice(0, 7);
    byMonth[month] = (byMonth[month] || 0) + l.amount;
  });
  return Object.entries(byMonth)
    .map(([month, amount]) => ({ month, amount }))
    .sort((a, b) => a.month.localeCompare(b.month));
}

/**
 * Média de páginas — só sobre os dias em que houve pelo menos um
 * registro (nunca finge dias sem leitura como zero no denominador).
 */
export function calcAverageOnActiveDays(logs) {
  const byDay = aggregateByDay(logs);
  if (byDay.length === 0) return 0;
  const total = byDay.reduce((sum, d) => sum + d.amount, 0);
  return total / byDay.length;
}

/**
 * Os N registros mais recentes, mais novo primeiro — para "acesso aos
 * livros relacionados": cada registro carrega `sourceBookId` quando
 * disponível (null/ausente = leitura geral, nunca um vínculo inventado).
 */
export function recentLogs(logs, limit = 10) {
  return [...logs]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, limit);
}
