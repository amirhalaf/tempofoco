import { STAGE_CFG } from '../../shared/constants.js';

/**
 * @typedef {Object} WorkUnit
 * @property {string} taskId
 * @property {string} taskName
 * @property {string} taskStart  - YYYY-MM-DD (não agendar antes desta data)
 * @property {string} stage
 * @property {string} color
 * @property {'alta'|'media'|'baixa'} difficulty
 * @property {'alta'|'media'|'baixa'} priority
 * @property {number} urgency
 */

/**
 * Regra de Negócio #2 — Expansão de Tarefas em Unidades de Sessão
 *
 * Converte horas estimadas em unidades discretas de sessão,
 * distribuindo-as pelas etapas de estudo proporcionalmente aos pesos
 * definidos em STAGE_CFG. A última etapa absorve o restante para
 * garantir que o total de sessões seja exato.
 *
 * @param {import('../entities/task.js').Task} task
 * @param {number} sessionMins - duração de cada sessão em minutos
 * @returns {WorkUnit[]}
 */
export function expandTaskToUnits(task, sessionMins) {
  const totalSessions = Math.ceil((task.hours * 60) / sessionMins);
  const stageList     = task.stages.length > 0 ? task.stages : ['leitura', 'revisao'];

  // Calcula a soma dos pesos das etapas selecionadas
  const weights  = {};
  let weightSum  = 0;
  stageList.forEach(s => {
    weights[s] = STAGE_CFG[s] ? STAGE_CFG[s].w : 0.25;
    weightSum += weights[s];
  });

  const units    = [];
  let remaining  = totalSessions;

  stageList.forEach((stage, idx) => {
    const count = idx === stageList.length - 1
      ? remaining  // última etapa: pega o saldo para garantir total exato
      : Math.max(1, Math.round(totalSessions * (weights[stage] / weightSum)));

    remaining -= count;

    for (let j = 0; j < count; j++) {
      units.push({
        taskId:    task.id,
        taskName:  task.name,
        taskStart: task.taskStart || '',
        stage,
        color:     task.color,
        difficulty:task.difficulty,
        priority:  task.priority,
        urgency:   task._urgency || 0,
      });
    }
  });

  return units;
}
