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

/**
 * Etapa 2b — o dia a que uma sessão de treino pertence, para creditar o
 * hábito Academia. Usa a data da própria sessão quando ela é uma data real
 * "YYYY-MM-DD" que não está no futuro; caso contrário (ausente, inválida ou
 * futura — relógio errado, dado corrompido) cai em `today`, como sempre foi.
 * @param {*} dateStr  session.date
 * @param {string} today  "YYYY-MM-DD"
 * @returns {string}
 */
export function sessionHabitDate(dateStr, today) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return today;
  const parsed = new Date(dateStr + 'T00:00:00');
  if (Number.isNaN(parsed.getTime()) || fmtD(parsed) !== dateStr) return today;   // ex.: 2026-02-31
  return dateStr > today ? today : dateStr;
}

/**
 * Quantos dias seguidos, terminando em `endDate`, estão em `dates`
 * (0 se o próprio `endDate` não estiver). Conta dia a dia com setDate, então
 * dias de 23h/25h (horário de verão) não pulam data.
 * @param {string[]} dates  datas "YYYY-MM-DD" concluídas
 * @param {string} endDate
 * @returns {number}
 */
export function consecutiveRunEndingAt(dates, endDate) {
  const set = new Set(dates);
  let n = 0;
  const d = new Date(endDate + 'T00:00:00');
  while (set.has(fmtD(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
