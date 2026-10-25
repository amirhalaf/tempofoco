import { nextSessionState }          from '../../domain/services/sessionStateMachine.js';
import { findFreeSlot, buildRescheduledSession } from '../../domain/services/rescheduler.js';
import { calcSessionXp, applyXp }    from '../../domain/services/xpCalculator.js';
import { sessionXpKey, planSessionReward, buildLegacyXpLedger } from '../../domain/services/sessionXpLedger.js';
import { XP_CONFIG } from '../../shared/constants.js';
import { t2m } from '../../shared/utils.js';

/**
 * @param {{ getState, setState, repository, notifier,
 *           timerDriver: import('../ports/timerDriver.js').TimerDriver }} ctx
 */
export function makeSessionUseCases({ getState, setState, repository, notifier, timerDriver }) {

  const _findSession = (state, id) => {
    for (const day of state.schedule) {
      const s = day.sessions.find(x => x.id === id);
      if (s) return s;
    }
    return null;
  };

  const _hasReplacement = (state, id) =>
    state.schedule.some(day => day.sessions.some(s => s.reschedFromId === id));

  /**
   * Marca a sessão como concluída e paga o que ainda faltar da unidade
   * (AUD-02). Conclusão, registro de pagamento e XP vão para o disco numa
   * ÚNICA gravação, e o estado em memória só muda depois que ela deu certo.
   * Se falhar, nada muda — a tela nunca mostra uma conclusão que não foi
   * salva nem XP sem a conclusão correspondente.
   *
   * @returns {{ saved:boolean, gained?:number, pomoBonus?:boolean,
   *             alreadyRewarded?:boolean, didLevelUp?:boolean, newLevel?:number }}
   */
  function _complete(id, { viaTimer }) {
    const prev    = getState();
    const session = _findSession(prev, id);
    if (!session) return { saved: false };

    const wasDone = prev.completions[id] === 'done';
    const key     = sessionXpKey(session);
    const entry   = prev.xpAwarded?.[key];
    const { payBase, payPomo } = planSessionReward(entry, { viaTimer });
    const gained  = (payBase ? calcSessionXp(session) : 0) + (payPomo ? XP_CONFIG.POMODORO_BONUS : 0);
    const { player, didLevelUp, newLevel } = applyXp(prev.player, gained);

    const next = {
      ...prev,
      completions: { ...prev.completions, [id]: 'done' },
      xpAwarded:   { ...prev.xpAwarded, [key]: { base: true, pomo: !!(entry?.pomo || payPomo) } },
      player,
    };
    if (repository.save(next) === false) {
      notifier.notify('Não foi possível salvar. A sessão não foi marcada como concluída — tente de novo.', 'err');
      return { saved: false };
    }
    setState(next);

    if (didLevelUp) notifier.notify(`🎉 Level Up! Você alcançou o nível ${newLevel}!`, 'ok');
    return {
      saved: true,
      gained,
      pomoBonus: payPomo,
      alreadyRewarded: !wasDone && gained === 0,
      didLevelUp,
      newLevel,
    };
  }

  /**
   * Cicla o estado da sessão: pending → done → missed → pending.
   * Ao transicionar para 'done', paga o XP (uma vez por unidade).
   * Ao transicionar para 'missed', aciona rescheduleSession automaticamente.
   */
  function toggleSession(id) {
    // Para o timer se estiver rodando para esta sessão
    if (timerDriver.getActiveSessionId() === id) timerDriver.stop();

    const state   = getState();
    const current = state.completions[id];
    const next    = nextSessionState(current);

    if (next === 'done') return _complete(id, { viaTimer: false });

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
    return { saved: true };
  }

  /**
   * Fim do Pomodoro (Regra #10): conclui a sessão se ainda não estava
   * concluída e paga o bônus do timer se ele ainda não foi pago para a unidade.
   */
  function completeFromTimer(id) {
    return _complete(id, { viaTimer: true });
  }

  /**
   * Encontra o próximo slot livre e cria uma sessão de reposição.
   * Pode ser chamado diretamente pelo botão "Tentar novamente".
   * No máximo uma reposição por sessão (AUD-02): se já existe, não cria outra.
   */
  function rescheduleSession(id) {
    const state = getState();
    let session    = null;
    let fromDayIdx = -1;

    state.schedule.forEach((day, di) => {
      day.sessions.forEach(s => { if (s.id === id) { session = s; fromDayIdx = di; } });
    });

    if (!session) return;

    if (_hasReplacement(state, id)) {
      setState({ ...state, completions: { ...state.completions, [id]: 'missed' } });
      repository.save(getState());
      notifier.notify('Esta sessão já tem uma reposição agendada.', 'ok');
      return;
    }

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

  /** Reagenda todas as sessões 'missed' que ainda não têm reposição. */
  function rescheduleAll() {
    const state = getState();
    const missedIds = Object.entries(state.completions)
      .filter(([id, v]) => v === 'missed' && !_hasReplacement(state, id))
      .map(([k]) => k);

    missedIds.forEach(id => rescheduleSession(id));
  }

  /**
   * Migração única (AUD-02): estado salvo antes do registro de XP existir.
   * Atribui xpKey às sessões antigas e cria `xpAwarded` a partir das sessões
   * concluídas/perdidas. Não mexe no XP. Idempotente: com o registro já
   * presente não faz nada.
   * @returns {boolean} true se migrou
   */
  function ensureXpLedger() {
    const state = getState();
    if (state.xpAwarded && typeof state.xpAwarded === 'object') return false;
    const { schedule, xpAwarded } = buildLegacyXpLedger(
      state.schedule || [], state.tasks || [], state.completions || {}, state.cfg?.sessionMins,
    );
    setState({ ...state, schedule, xpAwarded });
    repository.save(getState());
    return true;
  }

  return { toggleSession, completeFromTimer, rescheduleSession, rescheduleAll, ensureXpLedger };
}
