import { newId, fmtD } from '../../shared/utils.js';

/**
 * Entidade genérica de registro de hábito.
 * 'amount' é agnóstico à unidade (ml, minutos, páginas, etc.) — definida pelo HabitConfig.
 *
 * 'sourceBookId' é opcional e informativo (Regra #15 — Diário do Leitor):
 * só é preenchido quando o registro vem de `bibAddPages` (páginas de um
 * livro específico da Biblioteca). Registros do card genérico de hábito, e
 * todos os registros antigos (de antes dessa campo existir), continuam
 * sem ele — aparecem como "leitura geral", nunca um vínculo inventado.
 * Nenhum cálculo de XP, ofensiva ou checkpoint lê este campo.
 */
export function createHabitLog({ id, date, amount, createdAt, sourceBookId } = {}) {
  return {
    id:           id ?? newId(),
    date:         date ?? fmtD(new Date()),
    amount:       Number(amount) || 0,
    createdAt:    createdAt ?? new Date().toISOString(),
    sourceBookId: sourceBookId ?? null,
  };
}
