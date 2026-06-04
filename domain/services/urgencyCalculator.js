import { PRIO_WEIGHT } from '../../shared/constants.js';

/**
 * Regra de Negócio #1 — Cálculo de Urgência
 *
 * Fórmula: (prioW × 3) + (diffW × 2) + (30 / diasRestantes)
 *
 * - Prioridade alta gera score base maior
 * - Dificuldade alta eleva o score (tarefas difíceis devem ser iniciadas antes)
 * - Prazos próximos adicionam urgência exponencial via (30 / diasRestantes)
 *
 * @param {import('../entities/task.js').Task} task
 * @param {number} examTimestamp - timestamp (ms) do prazo geral
 * @returns {number} score de urgência (maior = mais urgente)
 */
export function calcUrgency(task, examTimestamp) {
  const deadlineTs = task.deadline
    ? new Date(task.deadline + 'T00:00:00').getTime()
    : examTimestamp;

  const daysLeft = Math.max(1, Math.round((deadlineTs - Date.now()) / 86400000));
  const prioW    = PRIO_WEIGHT[task.priority]   ?? 2;
  const diffW    = PRIO_WEIGHT[task.difficulty] ?? 2;

  return (prioW * 3) + (diffW * 2) + (30 / daysLeft);
}
