/**
 * Regra de negócio #19 — Evolução (Musculação).
 * Puro, só leitura — deriva tudo de sessões FINALIZADAS já persistidas
 * (workoutSessionUseCases), nunca escreve, nunca duplica dado. Agrupa
 * estritamente por `exerciseId` — nome é só exibição, nunca identidade:
 * dois exercícios diferentes com o mesmo nome nunca são combinados.
 */

/** Séries "válidas" pras estatísticas: completed !== false exclui séries não confirmadas. */
export function validSets(sets) {
  return (sets || []).filter((s) => s.completed !== false);
}

/**
 * Normaliza uma unidade de carga pra fins de agrupamento/comparação —
 * "Kg", "kg" e " kg " são a mesma unidade, só diferença de maiúscula/
 * espaço não conta como unidade distinta. kg/lb (unidades realmente
 * diferentes) continuam separadas normalmente. Usada só como CHAVE de
 * agrupamento aqui — o valor original do set (`s.loadUnit`, o que o
 * usuário digitou) nunca é alterado no storage nem na entidade.
 */
export function normalizeUnitKey(unit) {
  return (unit || '').trim().toLowerCase();
}

/**
 * Agrupa séries por unidade de carga. Séries sem carga (`load: null`) ficam
 * no grupo `'__sem_carga__'`, nunca misturadas com uma unidade numérica.
 */
export function groupSetsByUnit(sets) {
  const groups = {};
  sets.forEach((s) => {
    const key = s.load != null ? normalizeUnitKey(s.loadUnit) : '__sem_carga__';
    (groups[key] ??= []).push(s);
  });
  return groups;
}

/** Volume de uma entrada (exercício dentro de uma sessão), por unidade — Σ load×reps, só séries válidas e com carga. */
export function calcSessionVolume(entry) {
  const loaded = validSets(entry?.sets).filter((s) => s.load != null);
  const byUnit = {};
  loaded.forEach((s) => {
    const unit = normalizeUnitKey(s.loadUnit);
    byUnit[unit] = (byUnit[unit] || 0) + s.load * s.reps;
  });
  return byUnit;
}

function _entryFor(session, exerciseId) {
  return session.entries.find((e) => e.exerciseId === exerciseId) || null;
}

/** Sessões FINALIZADAS que contêm esse exercício (por ID), ordenadas por `startedAt` — mais antiga primeiro. */
export function getExerciseSessions(sessions, exerciseId) {
  return sessions
    .filter((s) => s.status === 'finalizado' && _entryFor(s, exerciseId))
    .sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt));
}

/** Última carga registrada (mais recente cronologicamente) — nunca mistura unidades. */
export function getLastLoad(sessions, exerciseId) {
  const chrono = getExerciseSessions(sessions, exerciseId);
  for (let i = chrono.length - 1; i >= 0; i--) {
    const entry = _entryFor(chrono[i], exerciseId);
    const loaded = validSets(entry.sets).filter((s) => s.load != null);
    if (loaded.length > 0) {
      const last = loaded[loaded.length - 1];
      return { load: last.load, loadUnit: last.loadUnit, date: chrono[i].startedAt, sessionId: chrono[i].id };
    }
  }
  return null;
}

/** Maior carga histórica, calculada SEPARADAMENTE por unidade — `{ kg: {load,date}, lb: {...} }`. */
export function getMaxLoadByUnit(sessions, exerciseId) {
  const chrono = getExerciseSessions(sessions, exerciseId);
  const result = {};
  chrono.forEach((session) => {
    const entry = _entryFor(session, exerciseId);
    validSets(entry.sets).filter((s) => s.load != null).forEach((s) => {
      const unit = normalizeUnitKey(s.loadUnit);
      if (!result[unit] || s.load > result[unit].load) {
        result[unit] = { load: s.load, date: session.startedAt, sessionId: session.id };
      }
    });
  });
  return result;
}

/** Série temporal de carga máxima por sessão, uma lista por unidade — pro gráfico. */
export function getLoadHistoryByUnit(sessions, exerciseId) {
  const chrono = getExerciseSessions(sessions, exerciseId);
  const byUnit = {};
  chrono.forEach((session) => {
    const entry = _entryFor(session, exerciseId);
    const loaded = validSets(entry.sets).filter((s) => s.load != null);
    const maxPerUnitInSession = {};
    loaded.forEach((s) => {
      const unit = normalizeUnitKey(s.loadUnit);
      maxPerUnitInSession[unit] = Math.max(maxPerUnitInSession[unit] || 0, s.load);
    });
    Object.entries(maxPerUnitInSession).forEach(([unit, maxLoad]) => {
      (byUnit[unit] ??= []).push({ date: session.startedAt, sessionId: session.id, maxLoad });
    });
  });
  return byUnit;
}

/** Evolução do volume por sessão (por unidade) + métricas sem carga (reps/séries totais) — cobre exercícios de peso corporal. */
export function getVolumeHistory(sessions, exerciseId) {
  const chrono = getExerciseSessions(sessions, exerciseId);
  return chrono.map((session) => {
    const entry = _entryFor(session, exerciseId);
    const valid = validSets(entry.sets);
    return {
      date: session.startedAt,
      sessionId: session.id,
      volumeByUnit: calcSessionVolume(entry),
      totalReps: valid.reduce((sum, s) => sum + s.reps, 0),
      totalSets: valid.length,
    };
  });
}

/**
 * Compara duas sessões finalizadas pro mesmo exercício (por ID).
 * Séries válidas = `completed !== false`. Repetições/séries são comparáveis
 * sempre que ambas as sessões tiverem ao menos uma série válida — métricas
 * unit-agnósticas, nunca inventam dado. Carga/volume só são comparados se
 * as duas sessões compartilharem ao menos uma unidade em comum; senão,
 * retorna explicitamente não comparável com o motivo.
 * @returns {{ comparable:boolean, reason?:string, reps?:object, sets?:object, load?:object }}
 */
export function compareSessions(sessionA, sessionB, exerciseId) {
  const entryA = _entryFor(sessionA, exerciseId);
  const entryB = _entryFor(sessionB, exerciseId);
  if (!entryA || !entryB) return { comparable: false, reason: 'exercise_not_in_session' };

  const validA = validSets(entryA.sets);
  const validB = validSets(entryB.sets);
  if (validA.length === 0 || validB.length === 0) return { comparable: false, reason: 'no_valid_sets' };

  const repsA = validA.reduce((sum, s) => sum + s.reps, 0);
  const repsB = validB.reduce((sum, s) => sum + s.reps, 0);

  const loadedA = validA.filter((s) => s.load != null);
  const loadedB = validB.filter((s) => s.load != null);
  const unitsA = new Set(loadedA.map((s) => normalizeUnitKey(s.loadUnit)));
  const unitsB = new Set(loadedB.map((s) => normalizeUnitKey(s.loadUnit)));
  const common = [...unitsA].filter((u) => unitsB.has(u));

  let load;
  if (loadedA.length === 0 || loadedB.length === 0) {
    load = { comparable: false, reason: 'no_load_data' };
  } else if (common.length === 0) {
    load = { comparable: false, reason: 'incompatible_units' };
  } else {
    const unit = common[0];
    const inUnit = (arr) => arr.filter((s) => normalizeUnitKey(s.loadUnit) === unit);
    const maxA = Math.max(...inUnit(loadedA).map((s) => s.load));
    const maxB = Math.max(...inUnit(loadedB).map((s) => s.load));
    const volA = inUnit(loadedA).reduce((sum, s) => sum + s.load * s.reps, 0);
    const volB = inUnit(loadedB).reduce((sum, s) => sum + s.load * s.reps, 0);
    load = { comparable: true, unit, maxA, maxB, deltaMax: maxB - maxA, volumeA: volA, volumeB: volB, deltaVolume: volB - volA };
  }

  return {
    comparable: true,
    reps: { a: repsA, b: repsB, delta: repsB - repsA },
    sets: { a: validA.length, b: validB.length, delta: validB.length - validA.length },
    load,
  };
}
