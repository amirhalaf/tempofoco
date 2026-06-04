import { uid } from '../../shared/utils.js';

/**
 * @typedef {Object} SubjectNote
 * @property {string}      id
 * @property {string}      subject   - nome da matéria (igual a task.name)
 * @property {number|null} n1        - Nota 1
 * @property {number|null} n2        - Nota 2
 * @property {number|null} n3        - Nota 3
 * @property {number}      max       - Nota máxima possível (padrão 10)
 * @property {number}      minAvg    - Média mínima para aprovação (padrão 70% do max)
 * @property {Array}       history   - snapshots anteriores (máx. 10)
 */

export function createSubjectNote({
  id,
  subject  = '',
  n1       = null,
  n2       = null,
  n3       = null,
  max      = 10,
  minAvg,
  mode     = 'media',
  history  = [],
} = {}) {
  return { id: id ?? uid(), subject, n1, n2, n3, max, minAvg: minAvg ?? +(max * 0.7).toFixed(2), mode, history };
}
