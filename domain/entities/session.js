import { uid } from '../../shared/utils.js';

/**
 * Estados possíveis de uma sessão de estudo.
 * Ausência da chave em S.completions significa PENDING.
 */
export const SESSION_STATES = {
  PENDING: undefined,
  DONE:    'done',
  MISSED:  'missed',
};

/**
 * @typedef {Object} StudySession
 * @property {string}  id
 * @property {string}  taskId
 * @property {string}  taskName
 * @property {string}  stage       - pesquisa|leitura|escrita|revisao
 * @property {string}  color
 * @property {'alta'|'media'|'baixa'} difficulty
 * @property {'alta'|'media'|'baixa'} priority
 * @property {string}  startTime   - HH:MM
 * @property {string}  endTime     - HH:MM
 * @property {number}  breakAfter  - minutos de pausa após a sessão
 * @property {'alta'|'media'|'baixa'} energy - nível de energia no horário da sessão
 * @property {number}  sessionMins
 * @property {boolean} rescheduled
 * @property {string|null} reschedFromId
 */

/**
 * Cria uma sessão de estudo.
 * @param {Partial<StudySession>} fields
 * @returns {StudySession}
 */
export function createSession({
  id,
  taskId       = '',
  taskName     = '',
  stage        = 'leitura',
  color        = '#6c63ff',
  difficulty   = 'media',
  priority     = 'media',
  startTime    = '08:00',
  endTime      = '08:25',
  breakAfter   = 5,
  energy       = 'media',
  sessionMins  = 25,
  rescheduled  = false,
  reschedFromId = null,
} = {}) {
  return {
    id:           id ?? uid(),
    taskId,
    taskName,
    stage,
    color,
    difficulty,
    priority,
    startTime,
    endTime,
    breakAfter,
    energy,
    sessionMins,
    rescheduled,
    reschedFromId,
  };
}
