import { createWorkoutSession, normalizeSet }         from '../../domain/entities/workoutSession.js';
import { validateSet }                                from '../../domain/services/workoutSetValidator.js';
import { finishSessionTransition, reopenSessionTransition } from '../../domain/services/workoutSessionStateMachine.js';
import { buildSessionFromPlan, buildAdhocSession }    from '../../domain/services/workoutSessionBuilder.js';
import { asArray }                                    from '../../shared/utils.js';

function _buildDefault() {
  return { sessions: [] };
}

/**
 * Use cases do Diário de Treino (Regra #18).
 * @param {{ repository, planUC, exerciseUC }} _
 * - `planUC`/`exerciseUC` usados só pra leitura (resolver ficha e nomes de
 *   exercício ao iniciar uma sessão) — mesmo padrão unidirecional de
 *   `reviewUseCases` recebendo `bookUC`. Nenhum dos dois sabe que
 *   `workoutSessionUseCases` existe.
 * - Deliberadamente SEM `playerUC`/`notifier`/`habitUC`: a decisão de
 *   QUANDO tentar sincronizar com o hábito Academia (`needsHabitSync`) é
 *   calculada aqui, mas a EXECUÇÃO da tentativa (`academiaUC.claimReward()`)
 *   e a confirmação de que ela terminou sem lançar exceção (`markHabitSynced`)
 *   são orquestradas em `main.js` — ver finishSession/markHabitSynced abaixo.
 */
export function makeWorkoutSessionUseCases({ repository, planUC, exerciseUC }) {

  function _load() {
    const raw  = repository.load();
    const data = raw ? { ..._buildDefault(), ...raw } : _buildDefault();
    // asArray() + filter(null) protegem contra formato corrompido (BUG-02 da auditoria).
    data.sessions = asArray(data.sessions).filter((s) => s != null).map(createWorkoutSession);
    return data;
  }

  function _save(data) {
    repository.save(data);
  }

  function _findActive(data) {
    return data.sessions.find((s) => s.status === 'em_andamento') || null;
  }

  function _resolveExerciseName(exerciseId) {
    const exercise = exerciseUC.getCatalog({ includeArchived: true }).find((e) => e.id === exerciseId);
    return exercise ? exercise.name : '(exercício removido)';
  }

  function _findEntry(session, exerciseId) {
    return session.entries.find((e) => e.exerciseId === exerciseId) || null;
  }

  // ── Consultas ────────────────────────────────────────────────────────────

  function getActiveSession() {
    return _findActive(_load());
  }

  function getSession(id) {
    return _load().sessions.find((s) => s.id === id) || null;
  }

  /** Todas as sessões, mais recente primeiro; filtra por exercício se informado. */
  function getSessions({ exerciseId } = {}) {
    const sessions = _load().sessions;
    const filtered = exerciseId
      ? sessions.filter((s) => s.entries.some((e) => e.exerciseId === exerciseId))
      : sessions;
    return [...filtered].sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
  }

  /**
   * Sessões finalizadas cuja sincronização com o hábito Academia ainda não
   * foi confirmada (`academiaHabitClaimed: false`) — só podem ficar assim
   * se a última tentativa de `claimReward()` lançou uma exceção inesperada
   * (ver finishSession/markHabitSynced). Usada por `main.js` pra recuperação
   * automática no boot (ALT-03) e pelo controller pra sinalizar visualmente
   * uma sessão com recompensa pendente, mesmo fora da lista de recentes.
   */
  function getSessionsPendingHabitSync() {
    return _load().sessions.filter((s) => s.status === 'finalizado' && !s.academiaHabitClaimed);
  }

  // ── Iniciar sessão ───────────────────────────────────────────────────────

  function startSessionFromPlan(planId) {
    const data = _load();
    const active = _findActive(data);
    if (active) return { success: false, reason: 'already_in_progress', session: active };

    const plan = planUC.getPlan(planId);
    if (!plan) return { success: false, reason: 'notfound' };

    const session = createWorkoutSession(buildSessionFromPlan(plan, _resolveExerciseName));
    data.sessions.push(session);
    _save(data);
    return { success: true, session };
  }

  function startAdhocSession() {
    const data = _load();
    const active = _findActive(data);
    if (active) return { success: false, reason: 'already_in_progress', session: active };

    const session = createWorkoutSession(buildAdhocSession());
    data.sessions.push(session);
    _save(data);
    return { success: true, session };
  }

  /** Adiciona um exercício fora do planejado durante a execução — sem valores planejados (não veio de uma ficha). */
  function addEntry(sessionId, exerciseId) {
    const data = _load();
    const session = data.sessions.find((s) => s.id === sessionId);
    if (!session) return { success: false, reason: 'notfound' };
    if (session.status !== 'em_andamento') return { success: false, reason: 'not_active' };

    session.entries.push({
      exerciseId, exerciseName: _resolveExerciseName(exerciseId),
      plannedSets: null, plannedReps: null, plannedLoad: null, plannedLoadUnit: null, sets: [],
    });
    session.updatedAt = new Date().toISOString();
    _save(data);
    return { success: true, session };
  }

  // ── Registro de séries (autosave = cada chamada já persiste) ────────────

  function addSet(sessionId, exerciseId, { load, loadUnit, reps }) {
    const data = _load();
    const session = data.sessions.find((s) => s.id === sessionId);
    if (!session) return { success: false, reason: 'notfound' };
    if (session.status !== 'em_andamento') return { success: false, reason: 'not_active' };
    const entry = _findEntry(session, exerciseId);
    if (!entry) return { success: false, reason: 'entry_notfound' };

    const invalid = validateSet({ reps, load, loadUnit });
    if (invalid) return { success: false, reason: invalid };

    const set = normalizeSet({ load, loadUnit, reps });
    entry.sets.push(set);
    session.updatedAt = new Date().toISOString();
    _save(data);
    return { success: true, session, set };
  }

  function updateSet(sessionId, exerciseId, setId, { load, loadUnit, reps, completed } = {}) {
    const data = _load();
    const session = data.sessions.find((s) => s.id === sessionId);
    if (!session) return { success: false, reason: 'notfound' };
    if (session.status !== 'em_andamento') return { success: false, reason: 'not_active' };
    const entry = _findEntry(session, exerciseId);
    if (!entry) return { success: false, reason: 'entry_notfound' };
    const set = entry.sets.find((s) => s.id === setId);
    if (!set) return { success: false, reason: 'set_notfound' };

    const nextReps = reps !== undefined ? reps : set.reps;
    const nextLoad = load !== undefined ? load : set.load;
    const nextUnit = loadUnit !== undefined ? loadUnit : set.loadUnit;
    const invalid = validateSet({ reps: nextReps, load: nextLoad, loadUnit: nextUnit });
    if (invalid) return { success: false, reason: invalid };

    set.reps     = nextReps;
    set.load     = nextLoad ?? null;
    set.loadUnit = nextLoad != null ? (nextUnit || null) : null;
    if (completed !== undefined) set.completed = !!completed;
    session.updatedAt = new Date().toISOString();
    _save(data);
    return { success: true, session, set };
  }

  function removeSet(sessionId, exerciseId, setId) {
    const data = _load();
    const session = data.sessions.find((s) => s.id === sessionId);
    if (!session) return { success: false, reason: 'notfound' };
    if (session.status !== 'em_andamento') return { success: false, reason: 'not_active' };
    const entry = _findEntry(session, exerciseId);
    if (!entry) return { success: false, reason: 'entry_notfound' };

    entry.sets = entry.sets.filter((s) => s.id !== setId);
    session.updatedAt = new Date().toISOString();
    _save(data);
    return { success: true, session };
  }

  // ── Finalizar / reabrir / descartar ──────────────────────────────────────

  /**
   * Finaliza a sessão (idempotente — chamar de novo numa já finalizada é
   * no-op). NÃO decide nem marca nada sobre o hábito Academia além de
   * calcular `needsHabitSync` — quem executa a tentativa e confirma que ela
   * terminou sem lançar é `main.js` (ver markHabitSynced).
   * @returns {{ success:boolean, session?:object, needsHabitSync?:boolean, reason?:string }}
   */
  function finishSession(id) {
    const data = _load();
    const idx = data.sessions.findIndex((s) => s.id === id);
    if (idx === -1) return { success: false, reason: 'notfound' };

    const after = finishSessionTransition(data.sessions[idx]);
    data.sessions[idx] = after;
    _save(data);
    return { success: true, session: after, needsHabitSync: !after.academiaHabitClaimed };
  }

  /**
   * Marca a tentativa de sincronização com o hábito Academia como concluída.
   * Chamado por `main.js` SÓ depois que `academiaUC.claimReward()` retornou
   * normalmente — sucesso ou `success:false` por a meta do dia já ter sido
   * cumprida (por essa ou por outra via). NUNCA chamado se `claimReward()`
   * lançou uma exceção inesperada — nesse caso a sessão continua elegível
   * (reabrir + finalizar de novo tenta sincronizar outra vez).
   * Permanente: reabrir a sessão depois não reseta essa flag.
   */
  function markHabitSynced(id) {
    const data = _load();
    const idx = data.sessions.findIndex((s) => s.id === id);
    if (idx === -1) return { success: false, reason: 'notfound' };

    data.sessions[idx] = { ...data.sessions[idx], academiaHabitClaimed: true };
    _save(data);
    return { success: true, session: data.sessions[idx] };
  }

  /** Recusa se já existir outra sessão em andamento diferente — nunca duas simultâneas. */
  function reopenSession(id) {
    const data = _load();
    const active = _findActive(data);
    if (active && active.id !== id) return { success: false, reason: 'already_in_progress', session: active };

    const idx = data.sessions.findIndex((s) => s.id === id);
    if (idx === -1) return { success: false, reason: 'notfound' };

    const after = reopenSessionTransition(data.sessions[idx]);
    data.sessions[idx] = after;
    _save(data);
    return { success: true, session: after };
  }

  /** Só descarta rascunhos (`em_andamento`) — uma sessão finalizada precisa de outro fluxo, não implementado nesta etapa. */
  function discardSession(id) {
    const data = _load();
    const session = data.sessions.find((s) => s.id === id);
    if (!session) return { success: false, reason: 'notfound' };
    if (session.status !== 'em_andamento') return { success: false, reason: 'not_active' };

    data.sessions = data.sessions.filter((s) => s.id !== id);
    _save(data);
    return { success: true };
  }

  return {
    getActiveSession, getSession, getSessions, getSessionsPendingHabitSync,
    startSessionFromPlan, startAdhocSession, addEntry,
    addSet, updateSet, removeSet,
    finishSession, markHabitSynced, reopenSession, discardSession,
  };
}
