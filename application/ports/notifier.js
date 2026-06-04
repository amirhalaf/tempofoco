/**
 * Port de saída: Notificador
 *
 * Abstrai qualquer mecanismo de notificação ao usuário (toast, alert, log, etc.).
 *
 * @typedef {Object} Notifier
 * @property {(message: string, type: 'ok'|'err') => void} notify
 */

/**
 * Implementação nula — silencia todas as notificações (útil em testes).
 * @returns {Notifier}
 */
export function createNullNotifier() {
  return {
    notify: () => {},
  };
}
