/**
 * Regra de Negócio #10 — Timer Pomodoro
 *
 * - Apenas um timer ativo por vez (gerenciado pelo timerDriver)
 * - Ao zerar: marca sessão como 'done' e persiste
 * - updateTimerDisplay é injetado pelo main.js para atualizar o DOM sem re-render
 *
 * @param {{ getState, setState, repository, notifier,
 *           timerDriver: import('../ports/timerDriver.js').TimerDriver,
 *           onTick?: (sessionId: string, remaining: number) => void }} ctx
 */
export function makeTimerUseCases({ getState, setState, repository, notifier, timerDriver, onTick, onPomoDone }) {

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
        // Timer concluiu — marca sessão como feita
        const state = getState();
        const wasNotDone = state.completions[sessionId] !== 'done';
        setState({ ...state, completions: { ...state.completions, [sessionId]: 'done' } });
        repository.save(getState());
        notifier.notify('🎉 Pomodoro concluído! Bom trabalho.', 'ok');
        if (onPomoDone && wasNotDone) onPomoDone(sessionId);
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
