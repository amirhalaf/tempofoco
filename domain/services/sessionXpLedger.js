import { expandTaskToUnits } from './taskExpander.js';
import { t2m } from '../../shared/utils.js';

/**
 * AUD-02 — Identidade de sessão para XP e registro de pagamento.
 *
 * Cada sessão representa uma UNIDADE DE TRABALHO da tarefa: o taskExpander
 * transforma a tarefa em ceil(horas × 60 ÷ duração) unidades, numeradas de 0
 * a N−1. A chave `xpKey = "<taskId>#<índice>"` é atribuída pelo gerador e
 * não depende de datas, horários, prioridade, ordem das tarefas nem das
 * etapas — por isso sobrevive a regenerar o cronograma. A reposição copia a
 * sessão original (buildRescheduledSession) e herda a mesma chave.
 *
 * O registro `state.xpAwarded[xpKey] = { base, pomo }` guarda o que já foi
 * pago por unidade: `base` = XP da etapa, `pomo` = bônus do Pomodoro. Cada
 * parte é paga no máximo uma vez, em qualquer ordem (botão e timer).
 */

/** Chave de XP da sessão (fallback só para dado corrompido sem xpKey). */
export function sessionXpKey(session) {
  return session.xpKey ?? `session:${session.id}`;
}

/**
 * Decide o que ainda deve ser pago para uma unidade.
 * @param {{ base?:boolean, pomo?:boolean }|undefined} entry - registro atual da chave
 * @param {{ viaTimer:boolean }} opts - conclusão pelo fim do Pomodoro?
 * @returns {{ payBase:boolean, payPomo:boolean }}
 */
export function planSessionReward(entry, { viaTimer }) {
  return {
    payBase: !entry?.base,
    payPomo: !!viaTimer && !entry?.pomo,
  };
}

/**
 * Migração de cronogramas anteriores ao registro (sem xpKey nem xpAwarded).
 *
 * Reconstrução da chave: dentro de uma tarefa e de uma etapa, o gerador
 * sempre agenda as unidades na ordem do índice (o unitPicker penaliza a
 * posição e unidades da mesma tarefa/etapa são idênticas). Então a k-ésima
 * sessão cronológica da etapa E corresponde à k-ésima unidade da etapa E na
 * expansão da tarefa. Isso é EXATO quando a definição da tarefa (horas,
 * etapas, duração) não mudou desde que aquele cronograma foi gerado.
 *
 * Quando mudou (etapa sumiu ou há mais sessões do que unidades), a
 * identidade individual não pode ser recuperada: usa o primeiro índice livre
 * da mesma etapa, senão o primeiro índice livre da tarefa. A quantidade fica
 * garantida (uma chave por sessão), a identidade é aproximada e a tarefa é
 * listada em `approximateTaskIds`.
 *
 * Reposições recebem a chave da sessão original (cadeia de reschedFromId).
 *
 * Registro inicial: sessões "done" ou "missed" contam como pagas (base e
 * bônus) — "missed" só é alcançado passando por "done", e toda passagem por
 * "done" pagou XP; o histórico não diz se foi pelo timer, então o bônus
 * também conta como pago (escolha que nunca repaga).
 *
 * @param {Object[]} schedule
 * @param {Object[]} tasks - definição atual das tarefas
 * @param {Object<string,string>} completions
 * @param {number} defaultSessionMins
 * @returns {{ schedule:Object[], xpAwarded:Object, approximateTaskIds:string[] }}
 */
export function buildLegacyXpLedger(schedule, tasks, completions, defaultSessionMins) {
  const all = [];
  schedule.forEach(day => (day.sessions || []).forEach(s => all.push({ s, t: new Date(day.date).getTime() })));
  all.sort((a, b) => (a.t - b.t) || (t2m(a.s.startTime) - t2m(b.s.startTime)));

  const byId = new Map(all.map(({ s }) => [s.id, s]));
  const rootOf = (s) => {
    let cur = s;
    const seen = new Set();
    while (cur.rescheduled && byId.has(cur.reschedFromId) && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur = byId.get(cur.reschedFromId);
    }
    return cur;
  };

  // Sessões "raiz" (originais), em ordem cronológica, agrupadas por tarefa.
  const byTask = new Map();
  for (const { s } of all) {
    if (rootOf(s) !== s || s.xpKey) continue;
    const id = String(s.taskId);
    if (!byTask.has(id)) byTask.set(id, []);
    byTask.get(id).push(s);
  }

  const keyOf = new Map();
  const approximateTaskIds = [];
  for (const [taskId, list] of byTask) {
    const task  = tasks.find(t => String(t.id) === taskId);
    const mins  = list[0].sessionMins || defaultSessionMins || 25;
    const plan  = task ? expandTaskToUnits(task, mins) : [];
    const byStage = {};
    plan.forEach((u, i) => (byStage[u.stage] ??= []).push(i));

    const used  = new Set();
    const rank  = {};
    const unmatched = [];
    for (const s of list) {
      rank[s.stage] = (rank[s.stage] ?? -1) + 1;
      const idx = byStage[s.stage]?.[rank[s.stage]];
      if (idx === undefined) { unmatched.push(s); continue; }
      used.add(idx);
      keyOf.set(s.id, `${taskId}#${idx}`);
    }

    let next = 0;
    for (const s of unmatched) {
      let idx = (byStage[s.stage] ?? []).find(i => !used.has(i));
      if (idx === undefined) {
        while (used.has(next)) next++;
        idx = next;
      }
      used.add(idx);
      keyOf.set(s.id, `${taskId}#${idx}`);
    }
    if (unmatched.length > 0 || plan.length === 0) approximateTaskIds.push(taskId);
  }

  const keyFor = (s) => s.xpKey ?? keyOf.get(rootOf(s).id) ?? rootOf(s).xpKey ?? `session:${s.id}`;
  const migrated = schedule.map(day => ({
    ...day,
    sessions: (day.sessions || []).map(s => ({ ...s, xpKey: keyFor(s) })),
  }));

  const xpAwarded = {};
  for (const day of migrated) {
    for (const s of day.sessions) {
      const c = completions[s.id];
      if (c === 'done' || c === 'missed') xpAwarded[s.xpKey] = { base: true, pomo: true };
    }
  }

  return { schedule: migrated, xpAwarded, approximateTaskIds };
}
