import { newId } from '../../shared/utils.js';

/**
 * Cardio V1 — atividade de corrida ou caminhada.
 *
 * Unidades inteiras, para não acumular erro de arredondamento:
 *   distanceM — distância em metros (inteiro)
 *   durationS — duração em segundos (inteiro)
 * O ritmo (min/km) é sempre calculado (cardioProgressAnalyzer.paceSecPerKm),
 * nunca gravado. `date` é a data local "AAAA-MM-DD" da atividade (Regra #20).
 *
 * Esta fábrica só monta o registro a partir de valores JÁ validados por
 * cardioValidator.validateCardioInput — não corrige nem completa entrada do
 * usuário. Registros gravados são conferidos por isValidStoredActivity.
 * O Cardio V1 não concede XP nem toca hábitos.
 */
export const CARDIO_TYPES = Object.freeze(['corrida', 'caminhada']);

export const CARDIO_TYPE_LABELS = Object.freeze({
  corrida:   'Corrida',
  caminhada: 'Caminhada',
});

/**
 * @param {{ id?:string, type:string, date:string, distanceM:number, durationS:number,
 *           notes?:string, createdAt?:string, updatedAt?:string }} fields
 */
export function createCardioActivity({ id, type, date, distanceM, durationS, notes, createdAt, updatedAt } = {}) {
  const created = createdAt ?? new Date().toISOString();
  return {
    id:        id ?? newId(),
    type,
    date,
    distanceM,
    durationS,
    notes:     notes ?? '',
    createdAt: created,
    updatedAt: updatedAt ?? created,
  };
}
