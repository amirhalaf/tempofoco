import { CARDIO_TYPES } from '../entities/cardioActivity.js';
import { isValidStoredActivity } from './cardioValidator.js';
import { shiftDate } from './habitStreakCalculator.js';

/**
 * Cardio V1 — histórico e evolução (puro, só leitura).
 *
 * Nada aqui grava, corrige ou remove registros. Registros gravados que não
 * passam em isValidStoredActivity ficam fora de toda conta e de toda lista
 * (só são contados, para a tela avisar), e continuam guardados como estão.
 * Datas são texto "AAAA-MM-DD" local; a aritmética de dias usa shiftDate
 * (sem fuso nem horário de verão). Semanas começam na segunda-feira.
 */

/**
 * @param {unknown} activities  o que veio do armazenamento
 * @returns {{ valid: object[], invalidCount: number }}
 */
export function splitActivities(activities) {
  const list = Array.isArray(activities) ? activities : [];
  const valid = list.filter(isValidStoredActivity);
  return { valid, invalidCount: list.length - valid.length };
}

/** 'todas' (ou vazio) devolve a lista inteira; tipo desconhecido devolve vazio. */
export function filterByType(activities, type) {
  if (!type || type === 'todas') return [...activities];
  if (!CARDIO_TYPES.includes(type)) return [];
  return activities.filter((a) => a.type === type);
}

/**
 * Mais recente primeiro: data, depois createdAt, depois id (ordem estável).
 * Não altera a lista recebida.
 */
export function sortHistory(activities) {
  const desc = (x, y) => (x < y ? 1 : x > y ? -1 : 0);
  return [...activities].sort((a, b) =>
    desc(a.date, b.date) || desc(a.createdAt, b.createdAt) || desc(a.id, b.id));
}

/** Ritmo em segundos por km (não arredondado). null se a distância não for positiva. */
export function paceSecPerKm(distanceM, durationS) {
  if (!(distanceM > 0)) return null;
  return (durationS * 1000) / distanceM;
}

/** Segunda-feira da semana de `date` ("AAAA-MM-DD"). */
export function weekStartOf(date) {
  const [y, m, d] = date.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();   // 0 = domingo
  return shiftDate(date, -((weekday + 6) % 7));
}

/**
 * Distância por semana nas últimas `weeks` semanas, terminando na semana de
 * `today` (inclusive), da mais antiga para a mais recente. Semanas sem
 * atividade aparecem com zero. Atividades depois de `today` (relógio errado)
 * ficam fora.
 * @returns {{ weekStart:string, weekEnd:string, distanceM:number, count:number }[]}
 */
export function weeklyDistance(activities, today, weeks = 8) {
  const lastStart = weekStartOf(today);
  const buckets = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const weekStart = shiftDate(lastStart, -7 * i);
    buckets.push({ weekStart, weekEnd: shiftDate(weekStart, 6), distanceM: 0, count: 0 });
  }
  if (!buckets.length) return buckets;
  const first = buckets[0].weekStart;
  for (const a of activities) {
    if (a.date < first || a.date > today) continue;
    const b = buckets.find((w) => a.date >= w.weekStart && a.date <= w.weekEnd);
    if (b) { b.distanceM += a.distanceM; b.count += 1; }
  }
  return buckets;
}

/**
 * Totais de uma lista (já filtrada por tipo, se for o caso).
 * avgPaceSecPerKm = duração total ÷ distância total (ritmo médio ponderado).
 * bestPace = menor ritmo entre as atividades (empate: a mais antiga).
 * @returns {{ count:number, totalDistanceM:number, totalDurationS:number,
 *             avgPaceSecPerKm:number|null, longestDistanceM:number,
 *             bestPace: { secPerKm:number, activityId:string } | null }}
 */
export function summarize(activities) {
  let totalDistanceM = 0;
  let totalDurationS = 0;
  let longestDistanceM = 0;
  let best = null;
  const chronological = [...activities].sort((a, b) =>
    a.date.localeCompare(b.date) || String(a.createdAt).localeCompare(String(b.createdAt)));
  for (const a of chronological) {
    totalDistanceM += a.distanceM;
    totalDurationS += a.durationS;
    longestDistanceM = Math.max(longestDistanceM, a.distanceM);
    const pace = paceSecPerKm(a.distanceM, a.durationS);
    if (pace !== null && (best === null || pace < best.secPerKm)) best = { secPerKm: pace, activityId: a.id };
  }
  return {
    count: activities.length,
    totalDistanceM,
    totalDurationS,
    avgPaceSecPerKm: paceSecPerKm(totalDistanceM, totalDurationS),
    longestDistanceM,
    bestPace: best,
  };
}

/**
 * Cardio V1 (C5) — tudo o que o bloco "Evolução" mostra, de uma vez.
 * `activities` são os registros válidos (ver splitActivities); `type` é o
 * filtro ('todas' | 'corrida' | 'caminhada'). Distância total e contagem
 * respeitam o filtro; o melhor ritmo é SEMPRE separado por tipo (ritmo de
 * corrida e de caminhada não se comparam) — com filtro, só o tipo filtrado.
 * @returns {{ type:string, count:number, totalDistanceM:number,
 *             weeks:{ weekStart:string, weekEnd:string, distanceM:number, count:number }[],
 *             weeksDistanceM:number,
 *             bestPace: Record<string, { secPerKm:number, activityId:string, date:string } | null> }}
 */
export function cardioProgress(activities, today, type = 'todas', weeks = 8) {
  const kind = CARDIO_TYPES.includes(type) ? type : 'todas';
  const list = filterByType(activities, kind);
  const s = summarize(list);
  const w = weeklyDistance(list, today, weeks);
  const bestPace = {};
  for (const t of (kind === 'todas' ? CARDIO_TYPES : [kind])) {
    // Mesma regra de summarize (empate: a mais antiga), guardando também a data.
    let best = null;
    const chronological = filterByType(activities, t).sort((a, b) =>
      a.date.localeCompare(b.date) || String(a.createdAt).localeCompare(String(b.createdAt)));
    for (const a of chronological) {
      const pace = paceSecPerKm(a.distanceM, a.durationS);
      if (pace !== null && (best === null || pace < best.secPerKm)) best = { secPerKm: pace, activityId: a.id, date: a.date };
    }
    bestPace[t] = best;
  }
  return {
    type: kind,
    count: s.count,
    totalDistanceM: s.totalDistanceM,
    weeks: w,
    weeksDistanceM: w.reduce((n, b) => n + b.distanceM, 0),
    bestPace,
  };
}

// ── Formatação (texto pronto para a tela) ───────────────────────────────────

/** Ritmo "m:ss" arredondado ao segundo (299,6 s → "5:00"). null → "—". */
export function formatPace(secPerKm) {
  if (secPerKm === null || !Number.isFinite(secPerKm)) return '—';
  const s = Math.round(secPerKm);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Duração "h:mm:ss" (com horas) ou "m:ss". */
export function formatDuration(durationS) {
  const h = Math.floor(durationS / 3600);
  const m = Math.floor((durationS % 3600) / 60);
  const s = durationS % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Distância em km com 2 casas e vírgula ("5,25"), arredondada à dezena de metros. */
export function formatDistanceKm(distanceM) {
  const centi = Math.round(distanceM / 10);
  return `${Math.floor(centi / 100)},${String(centi % 100).padStart(2, '0')}`;
}
