import { uid } from '../../shared/utils.js';

/**
 * @typedef {Object} RoutineBlock
 * @property {string}   id
 * @property {string}   name
 * @property {string}   cat    - categoria: trabalho|faculdade|academia|refeicao|lazer|sono|outro
 * @property {string}   start  - HH:MM
 * @property {string}   end    - HH:MM
 * @property {string[]} days   - subconjunto de DAYS_KEY
 */

/**
 * Cria um bloco de rotina semanal.
 * @param {Partial<RoutineBlock>} fields
 * @returns {RoutineBlock}
 */
export function createRoutineBlock({
  id,
  name  = '',
  cat   = 'outro',
  start = '09:00',
  end   = '18:00',
  days  = [],
} = {}) {
  return {
    id:    id ?? uid(),
    name,
    cat,
    start,
    end,
    days:  [...days],
  };
}
