import { CARDIO_TYPES, CARDIO_TYPE_LABELS } from '../entities/cardioActivity.js';
import { isCalendarDate } from './habitStreakCalculator.js';

/**
 * Cardio V1 — validação da entrada do usuário (puro).
 *
 * Mesma postura da Regra #17: valor inválido é RECUSADO com motivo e
 * mensagem, nunca arredondado, truncado ou corrigido em silêncio.
 *
 * Limites (aprovados na auditoria, D2):
 *   - distância: maior que 0 e até 100 km, no máximo 2 casas decimais;
 *   - duração: de 1 minuto a 24 horas;
 *   - ritmo plausível (pega erro de digitação, como metros no lugar de km):
 *     corrida 2:30 a 30:00 min/km; caminhada 5:00 a 60:00 min/km (inclusive);
 *   - data: real, "AAAA-MM-DD", não futura (comparada como texto com o
 *     "hoje" local — nunca new Date('AAAA-MM-DD'), que lê em UTC);
 *   - observação: opcional, até 200 caracteres (sem espaços nas pontas).
 */
export const CARDIO_LIMITS = Object.freeze({
  maxDistanceM: 100_000,
  minDurationS: 60,
  maxDurationS: 24 * 3600,
  maxNotes:     200,
  // segundos por km, inclusive
  pace: Object.freeze({
    corrida:   Object.freeze({ min: 150, max: 1800 }),
    caminhada: Object.freeze({ min: 300, max: 3600 }),
  }),
});

const fail = (field, reason, message) => ({ ok: false, field, reason, message });

/** "5:00" a partir de segundos inteiros (só para mensagens). */
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * Distância digitada em km → metros inteiros. Vírgula ou ponto decimal.
 * @param {string} raw
 * @returns {{ ok:true, value:number } | { ok:false, field:'distance', reason:'empty'|'format'|'decimal'|'min'|'max', message:string }}
 */
export function parseDistanceKm(raw) {
  const text = String(raw ?? '').trim();
  if (text === '') return fail('distance', 'empty', 'Informe a distância em km.');
  const m = /^(\d+)(?:[.,](\d+))?$/.exec(text);
  if (!m) return fail('distance', 'format', 'Distância inválida: use apenas números, como 5 ou 5,25.');
  const [, intPart, frac = ''] = m;
  if (frac.length > 2) return fail('distance', 'decimal', 'Use no máximo 2 casas decimais na distância (ex.: 5,25 km).');
  const intN = Number(intPart);
  if (intN > CARDIO_LIMITS.maxDistanceM / 1000) return fail('distance', 'max', 'A distância máxima é 100 km.');
  // Conta em inteiros: "5,25" → 5·1000 + 250 = 5250 m, sem ponto flutuante.
  const meters = intN * 1000 + Number(frac.padEnd(3, '0'));
  if (meters <= 0) return fail('distance', 'min', 'A distância precisa ser maior que zero.');
  if (meters > CARDIO_LIMITS.maxDistanceM) return fail('distance', 'max', 'A distância máxima é 100 km.');
  return { ok: true, value: meters };
}

/**
 * Duração em três campos (horas, minutos, segundos) → segundos inteiros.
 * Campo vazio vale 0; todos vazios = 'empty'.
 * @param {{ hours?:string, minutes?:string, seconds?:string }} raw
 * @returns {{ ok:true, value:number } | { ok:false, field:'duration', reason:'empty'|'format'|'range'|'min'|'max', message:string }}
 */
export function parseDuration({ hours, minutes, seconds } = {}) {
  const parts = [hours, minutes, seconds].map((v) => String(v ?? '').trim());
  if (parts.every((p) => p === '')) return fail('duration', 'empty', 'Informe a duração.');
  if (parts.some((p) => p !== '' && !/^\d+$/.test(p))) {
    return fail('duration', 'format', 'Duração inválida: use apenas números inteiros em horas, minutos e segundos.');
  }
  const [h, m, s] = parts.map((p) => (p === '' ? 0 : Number(p)));
  if (m > 59 || s > 59) return fail('duration', 'range', 'Minutos e segundos vão de 0 a 59.');
  if (h > 24) return fail('duration', 'max', 'A duração máxima é 24 horas.');
  const total = h * 3600 + m * 60 + s;
  if (total < CARDIO_LIMITS.minDurationS) return fail('duration', 'min', 'A duração mínima é 1 minuto.');
  if (total > CARDIO_LIMITS.maxDurationS) return fail('duration', 'max', 'A duração máxima é 24 horas.');
  return { ok: true, value: total };
}

/**
 * @param {string} raw   valor do input type="date"
 * @param {string} today "AAAA-MM-DD" local (fmtD)
 */
export function validateActivityDate(raw, today) {
  const text = String(raw ?? '').trim();
  if (text === '') return fail('date', 'empty', 'Informe a data da atividade.');
  if (!isCalendarDate(text)) return fail('date', 'format', 'Data inválida.');
  if (text > today) return fail('date', 'future', 'A data não pode ser no futuro.');
  return { ok: true, value: text };
}

export function validateActivityType(raw) {
  return CARDIO_TYPES.includes(raw)
    ? { ok: true, value: raw }
    : fail('type', 'invalid', 'Escolha corrida ou caminhada.');
}

export function validateActivityNotes(raw) {
  const text = String(raw ?? '').trim();
  if (text.length > CARDIO_LIMITS.maxNotes) {
    return fail('notes', 'max', `A observação pode ter até ${CARDIO_LIMITS.maxNotes} caracteres.`);
  }
  return { ok: true, value: text };
}

/**
 * Ritmo dentro da faixa do tipo. Comparação em inteiros
 * (durationS·1000 contra limite·distanceM), sem divisão.
 */
export function validatePace(type, distanceM, durationS) {
  const range = CARDIO_LIMITS.pace[type];
  if (!range) return fail('type', 'invalid', 'Escolha corrida ou caminhada.');
  const scaled = durationS * 1000;
  if (scaled < range.min * distanceM || scaled > range.max * distanceM) {
    const label = CARDIO_TYPE_LABELS[type].toLowerCase();
    return fail('pace', 'pace',
      `Esse ritmo está fora do esperado para ${label} (entre ${mmss(range.min)} e ${mmss(range.max)} min/km). Confira a distância e a duração.`);
  }
  return { ok: true };
}

/**
 * Valida o formulário inteiro. Devolve TODOS os erros de campo; o ritmo só é
 * conferido quando tipo, distância e duração são válidos.
 * @param {{ type:string, distance:string, hours?:string, minutes?:string, seconds?:string, date:string, notes?:string }} input
 * @param {{ today:string }} ctx
 * @returns {{ ok:true, value:{ type:string, date:string, distanceM:number, durationS:number, notes:string } }
 *         | { ok:false, errors:{ field:string, reason:string, message:string }[] }}
 */
export function validateCardioInput(input = {}, { today }) {
  const type     = validateActivityType(input.type);
  const distance = parseDistanceKm(input.distance);
  const duration = parseDuration(input);
  const date     = validateActivityDate(input.date, today);
  const notes    = validateActivityNotes(input.notes);

  const errors = [type, distance, duration, date, notes]
    .filter((r) => !r.ok)
    .map(({ field, reason, message }) => ({ field, reason, message }));

  if (type.ok && distance.ok && duration.ok) {
    const pace = validatePace(type.value, distance.value, duration.value);
    if (!pace.ok) errors.push({ field: pace.field, reason: pace.reason, message: pace.message });
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: { type: type.value, date: date.value, distanceM: distance.value, durationS: duration.value, notes: notes.value },
  };
}

/**
 * Registro GRAVADO com forma utilizável? Confere estrutura e faixas de
 * distância/duração. De propósito NÃO confere ritmo nem "data no futuro":
 * isso é regra de entrada (pode mudar, e o relógio pode estar errado) e nunca
 * deve esconder um registro já salvo. Registro inválido não é exibido nem
 * calculado — e nunca é apagado ou reescrito por causa disso.
 */
export function isValidStoredActivity(a) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) return false;
  if (typeof a.id !== 'string' || a.id === '') return false;
  if (!CARDIO_TYPES.includes(a.type)) return false;
  if (!isCalendarDate(a.date)) return false;
  if (!Number.isSafeInteger(a.distanceM) || a.distanceM <= 0 || a.distanceM > CARDIO_LIMITS.maxDistanceM) return false;
  if (!Number.isSafeInteger(a.durationS) || a.durationS < CARDIO_LIMITS.minDurationS || a.durationS > CARDIO_LIMITS.maxDurationS) return false;
  if (a.notes !== undefined && typeof a.notes !== 'string') return false;
  if (typeof a.createdAt !== 'string') return false;
  return true;
}
