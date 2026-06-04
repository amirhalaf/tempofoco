import { calcFreeSlots, getEnergyAt } from './slotCalculator.js';
import { uid, t2m, m2t, addM } from '../../shared/utils.js';
import { DAYS_KEY } from '../../shared/constants.js';

/**
 * Regra de Negócio #8 — Reagendamento de Sessões Perdidas
 *
 * O slot livre deve:
 *  1. Estar num dia >= hoje (não reagendar no passado)
 *  2. Não colidir com nenhum bloco de rotina
 *  3. Não colidir com nenhuma sessão já existente no dia (inclusive suas pausas)
 *
 * @param {Object[]} schedule   - S.schedule completo
 * @param {Object[]} routine    - S.routine completo
 * @param {number}   fromDayIdx - índice do dia de início da busca
 * @param {number}   sessionMins
 * @param {number}   breakMins
 * @param {Date}     today      - data de hoje com horas zeradas
 * @returns {{ dayIdx: number, startTime: string }|null}
 */
export function findFreeSlot(schedule, routine, fromDayIdx, sessionMins, breakMins, today) {
  for (let di = fromDayIdx; di < schedule.length; di++) {
    const day     = schedule[di];
    const dateObj = new Date(day.date);
    if (dateObj < today) continue;

    const dayKey       = DAYS_KEY[dateObj.getDay()];
    const routineSlots = calcFreeSlots(routine, dayKey, '06:00', '23:00');

    // Intervalos ocupados pelas sessões já agendadas (+ pausa após cada uma)
    const occupied = day.sessions
      .map(s => ({ s: t2m(s.startTime), e: t2m(s.endTime) + (s.breakAfter || breakMins) }))
      .sort((a, b) => a.s - b.s);

    for (const slot of routineSlots) {
      let cursor    = t2m(slot.start);
      const slotEnd = t2m(slot.end);

      for (const occ of occupied) {
        if (occ.s > cursor) {
          const gapEnd = Math.min(occ.s, slotEnd);
          if (gapEnd - cursor >= sessionMins) {
            return { dayIdx: di, startTime: m2t(cursor) };
          }
        }
        cursor = Math.max(cursor, occ.e);
        if (cursor >= slotEnd) break;
      }

      if (slotEnd - cursor >= sessionMins) {
        return { dayIdx: di, startTime: m2t(cursor) };
      }
    }
  }

  return null;
}

/**
 * Constrói a sessão de reposição a partir de uma sessão original e um slot disponível.
 *
 * @param {Object} originalSession
 * @param {{ dayIdx: number, startTime: string }} slot
 * @param {number} sessionMins
 * @param {number} breakMins
 * @param {Object[]} energy - S.energy (para calcular o nível no novo horário)
 * @returns {Object} nova sessão com rescheduled: true
 */
export function buildRescheduledSession(originalSession, slot, sessionMins, breakMins, energy) {
  return {
    ...originalSession,
    id:           uid(),
    startTime:    slot.startTime,
    endTime:      addM(slot.startTime, sessionMins),
    breakAfter:   breakMins,
    energy:       getEnergyAt(energy, slot.startTime),
    rescheduled:  true,
    reschedFromId:originalSession.id,
  };
}
