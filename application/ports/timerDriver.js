/**
 * Port de saída: Driver de Timer
 *
 * Abstrai o mecanismo de temporização (setInterval, setTimeout, fake timer em testes, etc.).
 * Garante que apenas um timer possa estar ativo por vez.
 *
 * @typedef {Object} TimerDriver
 * @property {(sessionId: string, totalSecs: number, onTick: (remaining: number) => void, onDone: () => void) => void} start
 *   Inicia o timer para a sessão indicada. Cancela automaticamente qualquer timer anterior.
 * @property {() => string|null} stop
 *   Para o timer ativo. Retorna o sessionId que estava ativo (ou null).
 * @property {() => string|null} getActiveSessionId
 *   Retorna o ID da sessão com timer ativo, ou null.
 */

/**
 * Implementação nula — timer que nunca dispara (útil em testes unitários).
 * @returns {TimerDriver}
 */
export function createNullTimerDriver() {
  return {
    start:               () => {},
    stop:                () => null,
    getActiveSessionId:  () => null,
  };
}
