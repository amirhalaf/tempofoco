import { uid, fmtD } from '../../shared/utils.js';

/**
 * Entidade genérica de registro de hábito.
 * 'amount' é agnóstico à unidade (ml, minutos, páginas, etc.) — definida pelo HabitConfig.
 */
export function createHabitLog({ id, date, amount, createdAt } = {}) {
  return {
    id:        id ?? uid(),
    date:      date ?? fmtD(new Date()),
    amount:    Number(amount) || 0,
    createdAt: createdAt ?? new Date().toISOString(),
  };
}
