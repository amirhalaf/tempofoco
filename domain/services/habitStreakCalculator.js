import { fmtD } from '../../shared/utils.js';

export function buildDefaultHabitData() {
  return {
    logs:                   [],
    streak:                 0,
    bestStreak:             0,
    lastCompletedDate:      null,
    claimedDate:            null,
    completedDates:         [],
    progressCheckpointDate: null,
    progressCheckpoint:     0,
  };
}

/** Soma do amount de todos os registros de hoje. */
export function calcTodayAmount(logs, today) {
  return logs
    .filter(l => l.date === today)
    .reduce((sum, l) => sum + l.amount, 0);
}

/**
 * Zera o streak se o último dia completado for anterior a ontem.
 * bestStreak nunca é resetado — mantém o recorde histórico.
 */
export function checkStreakReset(data, today) {
  if (!data.lastCompletedDate) return data;
  const base = new Date(today + 'T00:00:00');
  base.setDate(base.getDate() - 1);
  const yesterday = fmtD(base);
  if (data.lastCompletedDate < yesterday) {
    return { ...data, streak: 0 };
  }
  return data;
}

/**
 * Retorna array de 7 objetos representando os últimos 7 dias (hoje por último).
 * @returns {{ date:string, done:boolean, isToday:boolean }[]}
 */
export function buildWeekHistory(completedDates, today) {
  const result = [];
  const base = new Date(today + 'T00:00:00');
  for (let i = 6; i >= 0; i--) {
    // setDate em vez de subtrair 24h: dias de 23h/25h (horário de verão) não pulam data
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    const dateStr = fmtD(d);
    result.push({
      date:    dateStr,
      done:    completedDates.includes(dateStr),
      isToday: dateStr === today,
    });
  }
  return result;
}
