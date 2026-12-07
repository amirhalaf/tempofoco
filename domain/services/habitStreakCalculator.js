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
  const yesterday = shiftDate(today, -1);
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
 * (0 se o próprio `endDate` não estiver). Conta dia a dia pelo calendário
 * (shiftDate), então dias de 23h/25h (horário de verão) e uma meia-noite que
 * não existe no fuso não pulam nem repetem data.
 * @param {string[]} dates  datas "YYYY-MM-DD" concluídas
 * @param {string} endDate
 * @returns {number}
 */
export function consecutiveRunEndingAt(dates, endDate) {
  const set = dates instanceof Set ? dates : new Set(dates);
  if (!isCalendarDate(endDate)) return 0;
  let n = 0;
  for (let d = endDate; set.has(d); d = shiftDate(d, -1)) n++;
  return n;
}

// ── Etapa 6 — ofensiva calculada a partir dos dias concluídos (D4) ──────────

/**
 * Soma `days` a uma data "YYYY-MM-DD" no calendário, sem hora nem fuso:
 * virada de mês e de ano, ano bissexto e horário de verão não afetam o resultado.
 * @param {string} dateStr
 * @param {number} days
 * @returns {string}
 */
export function shiftDate(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  const pad = (n, w) => String(n).padStart(w, '0');
  return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1, 2)}-${pad(t.getUTCDate(), 2)}`;
}

/** Data de calendário real "YYYY-MM-DD" (recusa 2026-02-30, "2026-1-5", não-texto). */
export function isCalendarDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && shiftDate(s, 0) === s;
}

/**
 * Dias concluídos COM evidência: datas reais em `completedDates` até hoje.
 * Repetidas contam uma vez; datas futuras (relógio errado, dado de outro fuso)
 * e valores inválidos ficam fora — nunca se inventa um dia concluído.
 * @returns {string[]} ordenadas, sem repetição
 */
export function evidencedDays(completedDates, today) {
  const list = Array.isArray(completedDates) ? completedDates : [];
  return [...new Set(list.filter((d) => isCalendarDate(d) && d <= today))].sort();
}

/** Maior sequência de dias seguidos numa lista ORDENADA e sem repetição. */
export function longestRun(sortedDays) {
  let best = 0;
  let run = 0;
  let prev = null;
  for (const d of sortedDays) {
    run = prev !== null && shiftDate(prev, 1) === d ? run + 1 : 1;
    if (run > best) best = run;
    prev = d;
  }
  return best;
}

const _count = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);

/**
 * Ofensiva derivada dos registros de conclusão (`completedDates`), com o valor
 * gravado como piso histórico (D4). Pura: não grava nada.
 *
 *   computedStreak = dias seguidos terminando no último dia concluído, se ele
 *                    for hoje ou ontem; senão 0.
 *   computedBest   = maior sequência de dias seguidos no histórico.
 *   floorStreak    = `streak` gravado com a regra de zerar de sempre
 *                    (checkStreakReset) — dado antigo sem os dias registrados
 *                    nunca mostra menos do que mostrava.
 *   streak         = max(computedStreak, floorStreak)
 *   bestStreak     = max(bestStreak gravado, computedBest, streak) — o recorde nunca cai.
 *
 * `diverged` diz onde o gravado e o calculado diferem (o maior prevalece; os
 * valores gravados continuam no armazenamento até a próxima gravação, que só
 * pode mantê-los ou aumentá-los).
 * @param {object} data dados do hábito
 * @param {string} today "YYYY-MM-DD" local (fmtD)
 */
export function deriveStreak(data, today) {
  const days = evidencedDays(data?.completedDates, today);
  const yesterday = shiftDate(today, -1);
  const last = days.length ? days[days.length - 1] : null;
  const computedStreak = last && last >= yesterday ? consecutiveRunEndingAt(new Set(days), last) : 0;
  const computedBest = longestRun(days);
  const storedStreak = _count(data?.streak);
  const storedBest = _count(data?.bestStreak);
  const floorStreak = _count(checkStreakReset({ ...data, streak: storedStreak }, today).streak);
  const streak = Math.max(computedStreak, floorStreak);
  const bestStreak = Math.max(storedBest, computedBest, streak);
  const diverged = [];
  if (computedStreak !== floorStreak) diverged.push('streak');
  if (bestStreak !== storedBest) diverged.push('bestStreak');
  return { streak, bestStreak, computedStreak, computedBest, storedStreak, storedBest, floorStreak, diverged };
}

/** Dados do hábito com `streak`/`bestStreak` derivados (no load, no lugar do checkStreakReset). */
export function applyDerivedStreak(data, today) {
  const { streak, bestStreak } = deriveStreak(data, today);
  if (data.streak === streak && data.bestStreak === bestStreak) return data;
  return { ...data, streak, bestStreak };
}
