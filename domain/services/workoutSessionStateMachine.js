/**
 * Regra de negócio #18 — máquina de estados da sessão de treino.
 * em_andamento ⇄ finalizado — mesmo espírito de sessionStateMachine.js
 * (Regra #7), mas sem ciclo automático: a transição é sempre uma ação
 * explícita do usuário (finalizar/reabrir). Puras — nunca decidem nada
 * sobre XP/hábito Academia (orquestrado em main.js).
 */

/** Idempotente: finalizar uma sessão já finalizada é no-op (preserva finishedAt original). */
export function finishSessionTransition(session) {
  if (session.status === 'finalizado') return session;
  return { ...session, status: 'finalizado', finishedAt: new Date().toISOString() };
}

/**
 * Idempotente: reabrir uma sessão já em andamento é no-op.
 * `academiaHabitClaimed` NUNCA é tocado aqui — permanece o que já era,
 * mesmo reabrindo e finalizando de novo depois.
 */
export function reopenSessionTransition(session) {
  if (session.status === 'em_andamento') return session;
  return { ...session, status: 'em_andamento', finishedAt: null };
}
