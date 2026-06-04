import { uid } from '../../shared/utils.js';

/**
 * @typedef {Object} Grade
 * @property {string} id
 * @property {string} subject   - nome da matéria
 * @property {number} value     - nota obtida
 * @property {number} maxValue  - nota máxima possível
 * @property {string} date      - YYYY-MM-DD
 */

/**
 * Cria um registro de nota.
 * @param {Partial<Grade>} fields
 * @returns {Grade}
 */
export function createGrade({
  id,
  subject  = '',
  value    = 0,
  maxValue = 10,
  date     = '',
} = {}) {
  return {
    id:       id ?? uid(),
    subject,
    value,
    maxValue,
    date,
  };
}
