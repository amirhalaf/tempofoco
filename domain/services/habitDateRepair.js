const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const isDateStr = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);


/**
 * AUD-01 — Reparo conservador de datas de hábito gravadas em UTC.
 *
 * Até a correção do fmtD(), o "hoje" dos hábitos era a data UTC. Em fusos a
 * oeste de UTC (ex.: Brasil, UTC−3), um lançamento feito à noite ficava com a
 * data do dia seguinte. Este reparo só corrige o que tem PROVA de ter vindo
 * desse defeito; todo o resto é preservado como está (sem conversão em massa).
 *
 * Um log tem evidência somente se TODAS as condições valem:
 *   1. log.date está no futuro em relação a `today`;
 *   2. log.createdAt existe e é um ISO UTC válido (formato de toISOString());
 *   3. a data UTC de createdAt é exatamente log.date (a data veio do UTC);
 *   4. a data local de createdAt é diferente de log.date e não é futura.
 *
 * O dia futuro D é corrigido como unidade: somente se TODOS os logs com data
 * D têm evidência e apontam para a mesma data local L. Aí D vira L nos logs e
 * nos campos sem horário próprio (claimedDate, lastCompletedDate,
 * completedDates[], progressCheckpointDate); completedDates é deduplicado.
 * Sem evidência completa, nada de D muda — mover só parte dos logs de um dia
 * desalinharia o checkpoint de XP de progresso.
 *
 * Se o checkpoint de progresso terminar num dia que recebeu logs corrigidos,
 * ele sobe para os pacotes já atingidos no total daquele dia (respeitando o
 * teto diário), para que calcProgressXp não pague de novo o que já foi pago.
 *
 * Limitações conhecidas (não tratadas de propósito):
 *  - ofensiva que subiu duas vezes no mesmo dia local na noite da transição
 *    não é recalculada;
 *  - datas passadas deslocadas continuam como estão (só afetam o histórico);
 *  - a data local é calculada no fuso atual do aparelho.
 *
 * Função pura: as conversões de data são injetadas para que os testes não
 * dependam do fuso da máquina. Idempotente: rodar de novo não muda nada.
 *
 * @param {Object} data   - dados do hábito (formato de buildDefaultHabitData)
 * @param {string} today  - YYYY-MM-DD local
 * @param {{ localDateOf:(iso:string)=>string, utcDateOf:(iso:string)=>string }} dates
 * @param {{ xpUnitSize:number, xpPerUnit:number, xpDailyProgressCap:number }} config
 * @returns {{ data: Object, changed: boolean }}
 */
export function repairUtcShiftedHabitDates(data, today, { localDateOf, utcDateOf }, config) {
  const logs = Array.isArray(data.logs) ? data.logs : [];

  // 1ª passada: para cada data futura D, a data local provada de cada log de D.
  // O dia D é tratado como unidade: ou todos os logs de D têm prova e apontam
  // para a mesma data local L, ou nada de D muda.
  const evidence = new Map(); // D -> { targets:Set<string>, unproven:boolean }
  for (const log of logs) {
    if (!log || !isDateStr(log.date) || log.date <= today) continue;
    const ev = evidence.get(log.date) ?? { targets: new Set(), unproven: false };
    evidence.set(log.date, ev);
    const iso = log.createdAt;
    const trusted = typeof iso === 'string' && ISO_UTC.test(iso) && !Number.isNaN(Date.parse(iso));
    const local = trusted ? localDateOf(iso) : null;
    if (!trusted || utcDateOf(iso) !== log.date || local === log.date || local > today) ev.unproven = true;
    else ev.targets.add(local);
  }

  // D → L somente com evidência completa e inequívoca.
  const remapTo = new Map();
  for (const [d, ev] of evidence) {
    if (!ev.unproven && ev.targets.size === 1) remapTo.set(d, [...ev.targets][0]);
  }
  if (remapTo.size === 0) return { data, changed: false };

  const remap = (d) => remapTo.get(d) ?? d;
  const out = {
    ...data,
    logs: logs.map((l) => (l && remapTo.has(l.date) ? { ...l, date: remapTo.get(l.date) } : l)),
  };
  if ('claimedDate' in data)            out.claimedDate            = remap(data.claimedDate);
  if ('lastCompletedDate' in data)      out.lastCompletedDate      = remap(data.lastCompletedDate);
  if ('progressCheckpointDate' in data) out.progressCheckpointDate = remap(data.progressCheckpointDate);
  if (Array.isArray(data.completedDates)) {
    out.completedDates = [...new Set(data.completedDates.map(remap))];
  }

  // Checkpoint num dia que recebeu logs movidos: cobre tudo o que já foi atingido.
  const receivingDays = new Set(remapTo.values());
  if (receivingDays.has(out.progressCheckpointDate)) {
    const total = out.logs
      .filter((l) => l && l.date === out.progressCheckpointDate)
      .reduce((sum, l) => sum + (Number(l.amount) || 0), 0);
    const maxPackages = Math.floor(config.xpDailyProgressCap / config.xpPerUnit);
    const reached     = Math.min(Math.floor(total / config.xpUnitSize), maxPackages);
    out.progressCheckpoint = Math.max(data.progressCheckpoint ?? 0, reached);
  }

  return { data: out, changed: true };
}
