import { uid } from '../../shared/utils.js';
import { TASK_COLORS } from '../../shared/constants.js';

/**
 * @typedef {Object} Task
 * @property {string}   id
 * @property {string}   name
 * @property {'alta'|'media'|'baixa'} priority
 * @property {'alta'|'media'|'baixa'} difficulty
 * @property {number}   hours
 * @property {string[]} stages
 * @property {string}   color
 * @property {string}   deadline   - YYYY-MM-DD (prazo específico da tarefa)
 * @property {string}   taskStart  - YYYY-MM-DD (data a partir da qual pode ser agendada)
 */

/**
 * Cria uma nova tarefa com valores padrão para campos omitidos.
 * @param {Partial<Task> & { colorIndex?: number }} fields
 * @returns {Task}
 */
export function createTask({
  id,
  name        = '',
  priority    = 'media',
  difficulty  = 'media',
  hours       = 2,
  stages      = ['leitura', 'revisao'],
  color,
  colorIndex  = 0,
  deadline    = '',
  taskStart   = '',
} = {}) {
  return {
    id:         id ?? uid(),
    name,
    priority,
    difficulty,
    hours,
    stages:     Array.isArray(stages) ? [...stages] : stages.split(',').map(s => s.trim()),
    color:      color ?? TASK_COLORS[colorIndex % TASK_COLORS.length],
    deadline,
    taskStart,
  };
}

/**
 * Valida se uma tarefa tem os campos mínimos para geração de cronograma.
 * @param {Task} task
 * @returns {boolean}
 */
export function isValidTask(task) {
  return Boolean(task.name && task.name.trim() && task.hours > 0);
}
