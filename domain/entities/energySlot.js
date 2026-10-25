import { uid } from '../../shared/utils.js';

/**
 * @typedef {Object} EnergySlot
 * @property {string} id
 * @property {string} start  - HH:MM
 * @property {string} end    - HH:MM (use '24:00' para meia-noite)
 * @property {'alta'|'media'|'baixa'} level
 */

/**
 * Faixas de energia padrão que cobrem 24h.
 * Pré-populadas quando o usuário não configurou nada.
 * @type {EnergySlot[]}
 */
export const DEFAULT_ENERGY_SLOTS = [
  { id: 'e1', start: '05:00', end: '08:00', level: 'media' },
  { id: 'e2', start: '08:00', end: '12:00', level: 'alta'  },
  { id: 'e3', start: '12:00', end: '14:00', level: 'baixa' },
  { id: 'e4', start: '14:00', end: '17:00', level: 'media' },
  { id: 'e5', start: '17:00', end: '20:00', level: 'alta'  },
  { id: 'e6', start: '20:00', end: '22:00', level: 'media' },
  { id: 'e7', start: '22:00', end: '23:59', level: 'baixa' },
];

/**
 * Cria uma faixa de energia.
 * @param {Partial<EnergySlot>} fields
 * @returns {EnergySlot}
 */
export function createEnergySlot({
  id,
  start = '22:00',
  end   = '23:59',
  level = 'baixa',
} = {}) {
  return { id: id ?? uid(), start, end, level };
}
