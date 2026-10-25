import { calcUrgency }       from './urgencyCalculator.js';
import { expandTaskToUnits } from './taskExpander.js';
import { calcFreeSlots, getEnergyAt } from './slotCalculator.js';
import { pickBestUnit }      from './unitPicker.js';
import { uid, t2m, m2t, addM, fmtD } from '../../shared/utils.js';
import { DAYS_KEY }          from '../../shared/constants.js';

/**
 * Regras de Negócio #4, #5, #6 — Geração do Cronograma
 *
 * Algoritmo em 5 passos:
 *  1. Calcula urgência de cada tarefa e ordena (mais urgente primeiro)
 *  2. Expande tarefas em unidades de sessão por etapa (respeitando pesos)
 *  3. Pré-calcula slots livres de todos os dias do período
 *  4. Calcula targetPerDay = ceil(totalSessões / diasComTempo)  [distribuição uniforme]
 *  5. Aloca sessões dia a dia, limitando ao targetPerDay por dia,
 *     escolhendo a melhor unidade para o nível de energia do slot
 *
 * @param {Object} input
 * @param {import('../entities/task.js').Task[]}         input.tasks
 * @param {import('../entities/routineBlock.js').RoutineBlock[]} input.routine
 * @param {import('../entities/energySlot.js').EnergySlot[]}    input.energy
 * @param {{ start: string, exam: string, sessionMins: number, breakMins: number }} input.cfg
 * @returns {Object[]} array de dias: { date, sessions[], totalStudyMins }
 */
export function generateSchedule({ tasks, routine, energy, cfg }) {
  const startDate   = new Date(cfg.start + 'T00:00:00');
  const examDate    = new Date(cfg.exam  + 'T00:00:00');
  const sessionMins = cfg.sessionMins || 25;
  const breakMins   = cfg.breakMins   || 5;

  // Horário atual (para não agendar no passado quando o início é hoje)
  const now          = new Date();
  const todayDateStr = fmtD(now);
  const nowMinutes   = now.getHours() * 60 + now.getMinutes();

  // ── Passo 1: urgência ────────────────────────────────────────────────────────
  const examTimestamp = examDate.getTime();
  const sortedTasks   = tasks.map(t => ({
    ...t,
    _urgency: calcUrgency(t, examTimestamp),
  })).sort((a, b) => b._urgency - a._urgency);

  // ── Passo 2: expansão em unidades ───────────────────────────────────────────
  const workQueue = [];
  sortedTasks.forEach(task => {
    // unitIndex = posição da unidade na expansão da tarefa: identidade estável
    // da sessão para o XP (AUD-02), independente de datas, prioridade e ordem.
    expandTaskToUnits(task, sessionMins).forEach((unit, unitIndex) => workQueue.push({ ...unit, unitIndex }));
  });

  // ── Passo 3: pré-calcular slots de todos os dias ─────────────────────────────
  const lastStudyDay = new Date(examDate);
  lastStudyDay.setDate(lastStudyDay.getDate() - 1); // não agenda no dia da prova

  const allDays = [];
  let cursor    = new Date(startDate);

  while (cursor <= lastStudyDay) {
    const dayKey  = DAYS_KEY[cursor.getDay()];
    const dateStr = fmtD(cursor);

    // Se for hoje, começa a partir do horário atual; caso contrário, de 06:00
    const slotStartTime = dateStr === todayDateStr
      ? m2t(Math.max(t2m('06:00'), nowMinutes))
      : '06:00';

    const freeSlots = calcFreeSlots(routine, dayKey, slotStartTime, '23:00');
    const freeMins  = freeSlots.reduce((sum, s) => sum + s.durMins, 0);

    allDays.push({ date: new Date(cursor), dateStr, dayKey, freeSlots, freeMins });
    cursor = new Date(cursor);
    cursor.setDate(cursor.getDate() + 1);
  }

  // ── Passo 4: distribuição uniforme ──────────────────────────────────────────
  const totalSessions = workQueue.length;
  const daysWithTime  = allDays.filter(d => d.freeMins >= sessionMins).length;
  const targetPerDay  = daysWithTime > 0
    ? Math.ceil(totalSessions / daysWithTime)
    : totalSessions;

  // ── Passo 5: alocação ────────────────────────────────────────────────────────
  const schedule = [];
  const queue    = [...workQueue];

  for (const day of allDays) {
    if (queue.length === 0) break;

    const sessions    = [];
    let sessionsToday = 0;

    for (const slot of day.freeSlots) {
      if (queue.length === 0 || sessionsToday >= targetPerDay) break;

      let currentTime   = slot.start;
      let remainingMins = slot.durMins;

      while (remainingMins >= sessionMins && queue.length > 0 && sessionsToday < targetPerDay) {
        const energyLevel = getEnergyAt(energy, currentTime);
        const unit        = pickBestUnit(queue, energyLevel, day.dateStr);
        if (!unit) break;

        sessions.push({
          id:         uid(),
          xpKey:      `${unit.taskId}#${unit.unitIndex}`,
          taskId:     unit.taskId,
          taskName:   unit.taskName,
          stage:      unit.stage,
          color:      unit.color,
          difficulty: unit.difficulty,
          priority:   unit.priority,
          startTime:  currentTime,
          endTime:    addM(currentTime, sessionMins),
          breakAfter: breakMins,
          energy:     energyLevel,
          sessionMins,
        });

        sessionsToday++;
        currentTime   = addM(currentTime, sessionMins + breakMins);
        remainingMins -= (sessionMins + breakMins);
      }
    }

    schedule.push({
      date:           day.date,
      sessions,
      totalStudyMins: sessions.length * sessionMins,
    });
  }

  return schedule;
}
