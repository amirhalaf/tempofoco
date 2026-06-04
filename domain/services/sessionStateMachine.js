import { SESSION_STATES } from '../entities/session.js';

/**
 * Regra de Negócio #7 — Máquina de Estados de Sessão
 *
 * Ciclo:  pending → done → missed → pending → ...
 *
 *  - pending (undefined): sessão ainda não interagida
 *  - done    ('done'):    sessão concluída com sucesso
 *  - missed  ('missed'):  sessão marcada como perdida
 *
 * Quando transiciona para 'missed', o chamador deve disparar o reagendamento
 * automático (responsabilidade do use case, não desta função pura).
 *
 * @param {'done'|'missed'|undefined} currentState
 * @returns {'done'|'missed'|undefined}
 */
export function nextSessionState(currentState) {
  if (currentState === undefined || currentState === null) {
    return SESSION_STATES.DONE;    // pending → done
  }
  if (currentState === SESSION_STATES.DONE) {
    return SESSION_STATES.MISSED;  // done → missed
  }
  return SESSION_STATES.PENDING;   // missed → pending
}
