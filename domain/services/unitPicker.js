import { ENERGY_PREF } from '../../shared/constants.js';

/**
 * Regras de Negócio #5 e #6 — Seleção por Energia e Restrição de taskStart
 *
 * Escolhe a melhor unidade de trabalho da fila para o nível de energia atual.
 *
 * Estratégia:
 *  - Examina uma janela de até 4 unidades no topo da fila
 *  - Regra #6: pula unidades cujo taskStart ainda não chegou (comparação de strings YYYY-MM-DD)
 *  - Pontua por: etapa preferida para o nível de energia, dificuldade compatível, urgência
 *  - Penalidade leve para unidades mais ao fundo da janela (favorece variedade)
 *  - Remove e retorna o vencedor via splice (muta a fila passada por referência)
 *
 * @param {import('./taskExpander.js').WorkUnit[]} queue - fila mutável
 * @param {'alta'|'media'|'baixa'} energyLevel
 * @param {string} currentDateStr - YYYY-MM-DD do dia sendo alocado
 * @returns {import('./taskExpander.js').WorkUnit|null}
 */
export function pickBestUnit(queue, energyLevel, currentDateStr) {
  if (queue.length === 0) return null;

  const pref       = ENERGY_PREF[energyLevel] || ENERGY_PREF.media;
  const windowSize = Math.min(4, queue.length);

  let bestIndex = -1;
  let bestScore = -Infinity;

  for (let i = 0; i < windowSize; i++) {
    const unit = queue[i];

    // Regra #6: não agendar tarefas antes de sua data de início
    if (unit.taskStart && currentDateStr < unit.taskStart) continue;

    const stageIdx   = pref.stages.indexOf(unit.stage);
    const stageScore = stageIdx >= 0 ? (pref.stages.length - stageIdx) * 4 : 0;

    const diffIdx    = pref.diffs.indexOf(unit.difficulty);
    const diffScore  = diffIdx >= 0 ? (pref.diffs.length - diffIdx) * 3 : 0;

    const urgScore   = unit.urgency * 0.5;
    const posPenalty = i * 1.5;
    const total      = stageScore + diffScore + urgScore - posPenalty;

    if (total > bestScore) {
      bestScore = total;
      bestIndex = i;
    }
  }

  if (bestIndex === -1) return null;
  return queue.splice(bestIndex, 1)[0];
}
