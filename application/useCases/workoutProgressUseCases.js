import {
  getExerciseSessions, getLastLoad, getMaxLoadByUnit, getLoadHistoryByUnit,
  getVolumeHistory, compareSessions,
} from '../../domain/services/workoutProgressAnalyzer.js';

/**
 * Use cases de Evolução (Regra #19) — só leitura, ZERO repositório próprio.
 * Deriva tudo de `sessionUC.getSessions()` (sessões finalizadas) — nenhum
 * dado é duplicado nem escrito. `exerciseUC` é usado só pra resolver o
 * nome de exibição mais atual na lista de exercícios navegáveis — a
 * identidade usada em TODO o resto (agrupar sessões, calcular stats,
 * comparar) é sempre `exerciseId`, nunca o nome.
 * @param {{ sessionUC, exerciseUC }} _
 */
export function makeWorkoutProgressUseCases({ sessionUC, exerciseUC }) {

  /**
   * Exercícios com ao menos uma sessão finalizada — agrupados por
   * `exerciseId` (nunca por nome: dois exercícios diferentes com nomes
   * iguais nunca aparecem como um só). Exercício arquivado ou excluído do
   * catálogo continua aqui, com o nome resolvido do catálogo se ainda
   * existir, ou do snapshot mais recente salvo nas sessões se não existir mais.
   */
  function getExercisesWithHistory() {
    const sessions = sessionUC.getSessions(); // já vem mais recente primeiro
    const seen = new Map(); // exerciseId -> nome do snapshot mais recente visto
    sessions
      .filter((s) => s.status === 'finalizado')
      .forEach((s) => s.entries.forEach((e) => {
        if (!seen.has(e.exerciseId)) seen.set(e.exerciseId, e.exerciseName);
      }));

    const catalog = exerciseUC.getCatalog({ includeArchived: true });
    return [...seen.entries()].map(([exerciseId, snapshotName]) => {
      const live = catalog.find((ex) => ex.id === exerciseId);
      return {
        exerciseId,
        name: live ? live.name : snapshotName,
        archived: live ? live.archived : false,
        deleted: !live,
      };
    });
  }

  /** Estatísticas completas de um exercício (por ID) — vazias e seguras se não houver histórico. */
  function getExerciseStats(exerciseId) {
    const sessions = sessionUC.getSessions();
    const history = getExerciseSessions(sessions, exerciseId);
    return {
      sessionCount: history.length,
      lastLoad: getLastLoad(sessions, exerciseId),
      maxLoadByUnit: getMaxLoadByUnit(sessions, exerciseId),
      loadHistoryByUnit: getLoadHistoryByUnit(sessions, exerciseId),
      volumeHistory: getVolumeHistory(sessions, exerciseId),
      // true se existir uma sessão em_andamento (inclusive reaberta pra correção)
      // com esse exercício — ela não entra nas estatísticas acima até ser
      // finalizada de novo; sinalizado aqui pra UI explicar, não esconder.
      hasActiveEdit: sessions.some((s) =>
        s.status === 'em_andamento' && s.entries.some((e) => e.exerciseId === exerciseId)
      ),
    };
  }

  /** Compara duas sessões (por id) pro mesmo exercício — só entre sessões finalizadas. */
  function compareTwoSessions(sessionIdA, sessionIdB, exerciseId) {
    const sessionA = sessionUC.getSession(sessionIdA);
    const sessionB = sessionUC.getSession(sessionIdB);
    if (!sessionA || !sessionB) return { comparable: false, reason: 'session_not_found' };
    if (sessionA.status !== 'finalizado' || sessionB.status !== 'finalizado') {
      return { comparable: false, reason: 'session_not_finalized' };
    }
    return compareSessions(sessionA, sessionB, exerciseId);
  }

  return { getExercisesWithHistory, getExerciseStats, compareTwoSessions };
}
