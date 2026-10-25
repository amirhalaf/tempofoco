/**
 * Regra de Negócio #10 — Timer Pomodoro
 *
 * - Apenas um timer ativo por vez (gerenciado pelo timerDriver)
 * - Ao zerar: completeSession(sessionId) conclui a sessão e paga o que faltar
 *   da unidade (XP da etapa e/ou bônus do Pomodoro), numa única gravação (AUD-02)
 * - updateTimerDisplay é injetado pelo main.js para atualizar o DOM sem re-render
 *
 * @param {{ getState, setState, repository, notifier,
 *           timerDriver: import('../ports/timerDriver.js').TimerDriver,
 *           completeSession: (sessionId: string) => { saved: boolean },
 *           onTick?: (sessionId: string, remaining: number) => void,
 *           onPomoDone?: (sessionId: string, result: Object) => void }} ctx
 */
export function makeTimerUseCases({ notifier, timerDriver, completeSession, onTick, onPomoDone }) {

  /**
   * Inicia o Pomodoro para a sessão indicada.
   * Se outro timer estiver ativo, ele é cancelado primeiro (pelo timerDriver).
   */
  function startPomodoro(sessionId, durMins) {
    timerDriver.start(
      sessionId,
      durMins * 60,
      (remaining) => {
        if (onTick) onTick(sessionId, remaining);
      },
      () => {
        // Timer concluiu — conclui a sessão e paga o que faltar (uma gravação)
        const result = completeSession(sessionId);
        if (result.saved) notifier.notify('🎉 Pomodoro concluído! Bom trabalho.', 'ok');
        if (onPomoDone) onPomoDone(sessionId, result);
      }
    );
  }

  /**
   * Para o timer ativo sem alterar o estado de conclusão da sessão.
   * @returns {string|null} ID da sessão que estava rodando
   */
  function stopPomodoro() {
    return timerDriver.stop();
  }

  return { startPomodoro, stopPomodoro };
}
