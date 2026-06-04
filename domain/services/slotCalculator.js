import { t2m, m2t } from '../../shared/utils.js';

/**
 * @typedef {{ start: string, end: string, durMins: number }} FreeSlot
 */

/**
 * Regra de Negócio #3 — Cálculo de Slots Livres
 *
 * Extrai os intervalos de tempo disponíveis para estudo em um dia,
 * subtraindo os blocos de rotina cadastrados pelo usuário.
 * Blocos sobrepostos são mesclados antes do cálculo.
 *
 * @param {import('../entities/routineBlock.js').RoutineBlock[]} routine
 * @param {string} dayKey    - chave do dia ('seg', 'ter', ...)
 * @param {string} dayStart  - horário mínimo de estudo, ex: '06:00'
 * @param {string} dayEnd    - horário máximo de estudo, ex: '23:00'
 * @returns {FreeSlot[]}
 */
export function calcFreeSlots(routine, dayKey, dayStart, dayEnd) {
  // Filtra blocos do dia e converte para minutos
  const blocks = routine
    .filter(r => r.days.includes(dayKey))
    .map(r => ({ s: t2m(r.start), e: t2m(r.end) }))
    .sort((a, b) => a.s - b.s);

  // Mescla blocos sobrepostos
  const merged = [];
  blocks.forEach(block => {
    if (merged.length && block.s <= merged[merged.length - 1].e) {
      merged[merged.length - 1].e = Math.max(merged[merged.length - 1].e, block.e);
    } else {
      merged.push({ ...block });
    }
  });

  // Calcula os gaps entre os blocos mesclados
  const free   = [];
  let   cursor = t2m(dayStart);
  const end    = t2m(dayEnd);

  merged.forEach(block => {
    if (block.s > cursor && block.s <= end) {
      const slotEnd = Math.min(block.s, end);
      free.push({ start: m2t(cursor), end: m2t(slotEnd), durMins: slotEnd - cursor });
    }
    cursor = Math.max(cursor, block.e);
  });

  // Gap após o último bloco
  if (cursor < end) {
    free.push({ start: m2t(cursor), end: dayEnd, durMins: end - cursor });
  }

  return free.filter(f => f.durMins > 0);
}

/**
 * Retorna o nível de energia do usuário em um determinado horário.
 * Percorre o perfil de energia; retorna 'media' se nenhuma faixa cobrir o horário.
 *
 * @param {import('../entities/energySlot.js').EnergySlot[]} energy
 * @param {string} timeStr - HH:MM
 * @returns {'alta'|'media'|'baixa'}
 */
export function getEnergyAt(energy, timeStr) {
  const mins = t2m(timeStr);
  for (const entry of energy) {
    const endMins = entry.end === '24:00' ? 1440 : t2m(entry.end);
    if (mins >= t2m(entry.start) && mins < endMins) return entry.level;
  }
  return 'media';
}
