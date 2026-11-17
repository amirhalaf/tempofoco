import { newId } from '../../shared/utils.js';

/**
 * @typedef {Object} CalendarEvent
 * @property {string} id
 * @property {string} title     - nome do evento
 * @property {string} date      - YYYY-MM-DD
 * @property {string} type      - 'prova' | 'trabalho' | 'entrega' | 'meta'
 * @property {string} createdAt - ISO timestamp de criação
 */

/**
 * Cria um evento de calendário.
 * @param {Partial<CalendarEvent>} fields
 * @returns {CalendarEvent}
 */
export function createCalendarEvent({
  id,
  title     = '',
  date      = '',
  type      = 'prova',
  time      = null,   // 'HH:MM' | null — horário opcional; prepara integração futura
  createdAt,
} = {}) {
  return {
    id:        id ?? newId(),
    title,
    date,
    type,
    time:      time || null,
    createdAt: createdAt ?? new Date().toISOString(),
  };
}
