/**
 * Adapter de saída: implementa TimerDriver usando setInterval do browser.
 *
 * Regra de Negócio #10 — encapsula todo o estado do timer Pomodoro.
 * Substitui o objeto global TIMER do script.js monolítico.
 *
 * Apenas um timer pode estar ativo por vez.
 * Chamar start() quando outro timer está ativo cancela o anterior.
 *
 * @returns {import('../../application/ports/timerDriver.js').TimerDriver}
 */
export function createIntervalTimerDriver() {
  let _sessionId = null;
  let _interval  = null;
  let _remaining = 0;

  function start(sessionId, totalSecs, onTick, onDone) {
    // Cancela qualquer timer anterior
    if (_interval) { clearInterval(_interval); _interval = null; }

    _sessionId = sessionId;
    _remaining = totalSecs;

    // Dispara o primeiro tick imediatamente para atualizar a UI
    onTick(_remaining);

    _interval = setInterval(() => {
      _remaining--;
      if (_remaining <= 0) {
        clearInterval(_interval);
        _interval  = null;
        _sessionId = null;
        onDone();
      } else {
        onTick(_remaining);
      }
    }, 1000);
  }

  function stop() {
    if (_interval) { clearInterval(_interval); _interval = null; }
    const prev = _sessionId;
    _sessionId = null;
    _remaining = 0;
    return prev; // retorna o ID que estava rodando (pode ser null)
  }

  function getActiveSessionId() {
    return _sessionId;
  }

  return { start, stop, getActiveSessionId };
}
