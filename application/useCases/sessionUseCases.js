import { nextSessionState }          from '../../domain/services/sessionStateMachine.js';
import { findFreeSlot, buildRescheduledSession } from '../../domain/services/rescheduler.js';
import { t2m } from '../../shared/utils.js';

/**
 * @param {{ getState, setState, repository, notifier,
 *           timerDriver: import('../ports/timerDriver.js').TimerDriver }} ctx
 */
export function makeSessionUseCases({ getState, setState, repository, notifier, timerDriver }) {

  /**
   * Cicla o estado da sessão: pending → done → missed → pending.
   * Ao transicionar para 'missed', aciona rescheduleSession automaticamente.
   */
  function toggleSession(id) {
    // Para o timer se estiver rodando para esta sessão
    if (timerDriver.getActiveSessionId() === id) timerDriver.stop();

    const state   = getState();
    const current = state.completions[id];
    const next    = nextSessionState(current);

    const completions = { ...state.completions };
    if (next === undefined) {
      delete completions[id];
    } else {
      completions[id] = next;
    }

    setState({ ...state, completions });

    if (next === 'missed') {
      rescheduleSession(id); // salva + notifica internamente
    } else {
      repository.save(getState());
    }
  }

  /**
   * Encontra o próximo slot livre e cria uma sessão de reposição.
   * Pode ser chamado diretamente pelo botão "Tentar novamente".
   */
  function rescheduleSession(id) {
    const state = getState();
    let session    = null;
    let fromDayIdx = -1;

    state.schedule.forEach((day, di) => {
      day.sessions.forEach(s => { if (s.id === id) { session = s; fromDayIdx = di; } });
    });

    if (!session) return;

    const sessionMins = state.cfg.sessionMins || 25;
    const breakMins   = state.cfg.breakMins   || 5;
    const today       = new Date(); today.setHours(0, 0, 0, 0);

    const slot = findFreeSlot(state.schedule, state.routine, fromDayIdx, sessionMins, breakMins, today);

    if (!slot) {
      notifier.notify('Sem horário disponível para reagendar antes da prova.', 'err');
      return;
    }

    const newSession  = buildRescheduledSession(session, slot, sessionMins, breakMins, state.energy);
    const schedule    = state.schedule.map((day, di) => {
      if (di !== slot.dayIdx) return day;
      const sessions = [...day.sessions, newSession]
        .sort((a, b) => t2m(a.startTime) - t2m(b.startTime));
      return { ...day, sessions, totalStudyMins: day.totalStudyMins + sessionMins };
    });

    const completions = { ...state.completions, [id]: 'missed' };
    setState({ ...state, schedule, completions });
    repository.save(getState());
    notifier.notify('📋 Reposição agendada automaticamente!', 'ok');
  }

  /** Reagenda todas as sessões com estado 'missed'. */
  function rescheduleAll() {
    const missedIds = Object.entries(getState().completions)
      .filter(([, v]) => v === 'missed')
      .map(([k]) => k);

    missedIds.forEach(id => rescheduleSession(id));
  }

  return { toggleSession, rescheduleSession, rescheduleAll };
}
