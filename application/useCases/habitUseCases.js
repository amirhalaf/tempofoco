import {
  buildDefaultHabitData,
  calcTodayAmount,
  consecutiveRunEndingAt,
  applyDerivedStreak,
  deriveStreak,
  shiftDate,
} from '../../domain/services/habitStreakCalculator.js';
import { calcXpReward, calcProgressXp } from '../../domain/services/xpCalculator.js';
import { createHabitLog } from '../../domain/entities/habitLog.js';
import { repairUtcShiftedHabitDates } from '../../domain/services/habitDateRepair.js';
import { compensateFailedXp } from './xpCompensation.js';
import { xpKeys } from '../../domain/services/xpLedger.js';
import { fmtD, asArray }  from '../../shared/utils.js';

/**
 * Use case genérico de hábitos.
 * @param {{ repository, config: import('../../shared/constants.js').HABIT_CONFIGS[string], playerUC, notifier }} _
 */
export function makeHabitUseCases({ repository, config, playerUC, notifier }) {

  // Conversões reais usadas pelo reparo de datas UTC antigas (AUD-01).
  const DATES = {
    localDateOf: (iso) => fmtD(new Date(iso)),
    utcDateOf:   (iso) => new Date(iso).toISOString().slice(0, 10),
  };

  // Carrega dados brutos com defaults e o reparo de datas (sem a ofensiva).
  function _loadRepaired() {
    const raw  = repository.load();
    const data = raw ? { ...buildDefaultHabitData(), ...raw } : buildDefaultHabitData();
    // asArray() + filter(null) protegem contra `logs`/`completedDates`
    // corrompidos (não-array, ou elementos null) sem lançar exceção — os
    // demais campos são números/strings simples, já tolerantes a formato
    // inesperado nas contas onde entram (BUG-02 da auditoria).
    data.logs           = asArray(data.logs).filter((l) => l != null);
    data.completedDates = asArray(data.completedDates);
    // AUD-01: corrige só datas com prova de terem sido gravadas em UTC. O
    // resultado vai para o disco no próximo save; o reparo é idempotente.
    const today = fmtD(new Date());
    const { data: repaired } = repairUtcShiftedHabitDates(data, today, DATES, config);
    return repaired;
  }

  // Etapa 6 (D4): ofensiva derivada dos dias concluídos, com o valor gravado
  // como piso (nunca cai). Só em memória — vai para o disco na próxima
  // gravação do hábito, como o zerar da ofensiva sempre foi.
  function _load() {
    return applyDerivedStreak(_loadRepaired(), fmtD(new Date()));
  }

  // Meta efetiva: settings persistida ou padrão do config.
  function _effectiveGoal(data) {
    return data.settings?.goalAmount ?? config.goalAmount;
  }

  /**
   * Retorna dados do hábito com campos calculados de conveniência:
   *   goalAmount  — meta efetiva (persistida ou padrão)
   *   enabled     — se o hábito está ativo
   *   streakAudit — Etapa 6: ofensiva calculada × gravada (`deriveStreak`);
   *                 só leitura, nunca vai para o armazenamento
   */
  function getData() {
    const repaired = _loadRepaired();
    const today    = fmtD(new Date());
    const data     = applyDerivedStreak(repaired, today);
    return {
      ...data,
      goalAmount:  _effectiveGoal(data),
      enabled:     data.settings?.enabled ?? true,
      streakAudit: deriveStreak(repaired, today),
    };
  }

  /**
   * Registra uma quantidade e concede XP de progresso incremental.
   * O bônus de conclusão de missão continua sendo responsabilidade de claimReward().
   * @param {number} amount
   * @param {{ sourceBookId?: string }} [meta] — opcional, só usado pelo hábito
   *   "Leitura" quando a página vem de um livro específico (`bibAddPages`,
   *   Regra #15). Água/academia/creatina nunca passam isso — comportamento
   *   idêntico ao de antes. Puramente informativo: não entra em
   *   calcProgressXp/calcXpReward nem em nenhum cálculo de XP/ofensiva.
   *   `silent` (opcional) suprime só o toast "+N XP" (o XP é concedido igual),
   *   para não cobrir um aviso mais importante da mesma ação.
   * @returns {{ data, xpGranted:number, saved:boolean, inconsistent?:boolean }}
   *   saved:false → nada foi registrado nem concedido (AUD-06)
   */
  function addAmount(amount, meta = {}) {
    const today  = fmtD(new Date());
    const data   = _load();
    const newAmt = calcTodayAmount(data.logs, today) + amount;

    const { xp, newCheckpoint } = calcProgressXp(
      newAmt,
      { progressCheckpointDate: data.progressCheckpointDate, progressCheckpoint: data.progressCheckpoint },
      config,
      today,
    );

    const updated = {
      ...data,
      logs:                   [...data.logs, createHabitLog({ date: today, amount, sourceBookId: meta.sourceBookId })],
      progressCheckpointDate: today,
      progressCheckpoint:     newCheckpoint,
    };
    // AUD-06: sem o lançamento gravado, nenhum XP (senão seria repetível).
    if (repository.save(updated) === false) return { data, xpGranted: 0, saved: false };

    let gained = xp;
    if (xp > 0) {
      // Etapa 5: um evento por pacote cruzado hoje (chave = hábito, dia, pacote).
      const pkgs  = Math.round(xp / config.xpPerUnit);
      const first = newCheckpoint - pkgs + 1;
      const entries = Array.from({ length: pkgs }, (_, i) => ({
        key: xpKeys.habitProgress(config.id, today, first + i), amount: config.xpPerUnit, source: 'habit_progress', date: today,
      }));
      const xpResult = playerUC.addXp(xp, entries);
      if (xpResult?.saved === false) {
        return {
          data, xpGranted: 0,
          ...compensateFailedXp({ repository, previous: data, notifier, undone: 'O lançamento foi desfeito — tente de novo.' }),
        };
      }
      if (xpResult?.duplicate) gained = xpResult.gained ?? 0;
      if (!meta.silent && gained > 0) notifier.notify(`${config.icon} +${gained} XP`, 'ok');
    }

    return { data: updated, xpGranted: gained, saved: true };
  }

  /** Remove um lançamento. O estado de claim permanece intacto. */
  function removeLog(logId) {
    const data    = _load();
    const updated = { ...data, logs: data.logs.filter(l => l.id !== logId) };
    repository.save(updated);
    return { data: updated };
  }

  /**
   * Único ponto de concessão de XP e progressão de streak.
   * Só executa se a meta efetiva estiver atingida e ainda não foi claimed hoje.
   * @returns {{ success:boolean, xp?:number, xpResult?:object, saved?:boolean, inconsistent?:boolean }}
   *   saved:false → o resgate não ficou gravado e nenhum XP foi concedido (AUD-06)
   */
  function claimReward() {
    const today    = fmtD(new Date());
    const data     = _load();
    const todayAmt = calcTodayAmount(data.logs, today);
    const goalMet  = todayAmt >= _effectiveGoal(data);

    if (!goalMet || data.claimedDate === today) return { success: false };

    // data.streak já é a ofensiva derivada (Etapa 6). Hoje já registrado como
    // concluído (dado inconsistente, claimedDate perdido): não conta duas vezes.
    const doneToday = (data.completedDates ?? []).includes(today);
    const newStreak = (data.streak ?? 0) + (doneToday ? 0 : 1);
    const newBest   = Math.max(newStreak, data.bestStreak ?? 0);
    const xp        = calcXpReward(newStreak, config);

    const updated = {
      ...data,
      streak:            newStreak,
      bestStreak:        newBest,
      lastCompletedDate: today,
      claimedDate:       today,
      completedDates:    doneToday ? data.completedDates : [...(data.completedDates ?? []), today],
    };

    if (repository.save(updated) === false) return { success: false, saved: false };
    const xpResult = playerUC.addXp(xp, [{ key: xpKeys.habitClaim(config.id, today), amount: xp, source: 'habit_claim', date: today }]);
    if (xpResult?.saved === false) {
      return {
        success: false,
        ...compensateFailedXp({ repository, previous: data, notifier, undone: 'O resgate foi desfeito — tente de novo.' }),
      };
    }
    const gained = xpResult?.duplicate ? (xpResult.gained ?? 0) : xp;
    notifier.notify(gained > 0
      ? `${config.icon} Missão concluída! +${gained} XP 🎯`
      : `${config.icon} Missão concluída! O XP desta missão já tinha sido recebido.`, 'ok');
    return { success: true, xp: gained, xpResult, saved: true };
  }

  /**
   * Etapa 2b — conclui um hábito BOOLEANO num dia que já passou (a Academia de
   * um treino cuja recompensa ficou pendente). Para hoje, use addAmount +
   * claimReward, o caminho de sempre: este método recusa `date >= hoje`.
   *
   * - Dia já concluído → nada muda, `{ success:false }` (normal, não é erro).
   * - Lança 1 unidade no próprio dia se faltar para a meta (como o pré-passo
   *   de sempre) e, com a meta do dia batida, marca o dia como concluído.
   * - Não mexe em `progressCheckpoint*` (progresso diário é coisa de hoje).
   * - Ofensiva: recalculada pela sequência de dias concluídos que termina no
   *   último dia concluído — um treino que fecha um buraco junta as pontas;
   *   um dia passado que não encosta na sequência atual não a altera. Zera,
   *   como checkStreakReset, se o último dia concluído for antes de ontem.
   * - XP: o bônus da missão para a ofensiva daquele dia. Gravação e
   *   compensação iguais às de claimReward (AUD-06).
   * @param {string} date  "YYYY-MM-DD", anterior a hoje
   * @returns {{ success:boolean, xp?:number, xpResult?:object, saved?:boolean, inconsistent?:boolean }}
   */
  function claimForDate(date) {
    const today = fmtD(new Date());
    if (typeof date !== 'string' || date >= today) return { success: false };
    const data = _load();
    const doneDates = data.completedDates ?? [];
    if (doneDates.includes(date)) return { success: false };

    const goal   = _effectiveGoal(data);
    const dayAmt = calcTodayAmount(data.logs, date);
    const logs   = dayAmt < goal ? [...data.logs, createHabitLog({ date, amount: 1 })] : data.logs;
    if (dayAmt + (logs.length - data.logs.length) < goal) {
      // Meta do dia maior que 1 (não é o caso da Academia): só o lançamento.
      if (logs === data.logs) return { success: false };
      if (repository.save({ ...data, logs }) === false) return { success: false, saved: false };
      return { success: false };
    }

    const completedDates = [...doneDates, date].sort();
    const oldLast = data.lastCompletedDate;
    const newLast = oldLast && oldLast > date ? oldLast : date;
    const yesterday = shiftDate(today, -1);
    const runAfter  = consecutiveRunEndingAt(completedDates, newLast);
    const runBefore = oldLast ? consecutiveRunEndingAt(doneDates, oldLast) : 0;
    const streak = newLast < yesterday
      ? 0
      : (newLast !== oldLast || runAfter !== runBefore ? runAfter : (data.streak ?? 0));
    const runAtDate = consecutiveRunEndingAt(completedDates, date);
    const xp = calcXpReward(runAtDate, config);

    const updated = {
      ...data,
      logs,
      streak,
      bestStreak:        Math.max(data.bestStreak ?? 0, streak, runAtDate),
      lastCompletedDate: newLast,
      claimedDate:       data.claimedDate && data.claimedDate > date ? data.claimedDate : date,
      completedDates,
    };

    if (repository.save(updated) === false) return { success: false, saved: false };
    const xpResult = playerUC.addXp(xp, [{ key: xpKeys.habitClaim(config.id, date), amount: xp, source: 'habit_claim', date }]);
    if (xpResult?.saved === false) {
      return {
        success: false,
        ...compensateFailedXp({ repository, previous: data, notifier, undone: 'O registro do treino foi desfeito — será tentado de novo.' }),
      };
    }
    const [, m, d] = date.split('-');
    const gained = xpResult?.duplicate ? (xpResult.gained ?? 0) : xp;
    notifier.notify(gained > 0
      ? `${config.icon} Treino de ${d}/${m} registrado! +${gained} XP 🎯`
      : `${config.icon} Treino de ${d}/${m} registrado! O XP desse dia já tinha sido recebido.`, 'ok');
    return { success: true, xp: gained, xpResult, saved: true };
  }

  /** Persiste meta diária personalizada dentro de settings. @returns {boolean} false se não gravou */
  function setGoal(amount) {
    const n    = Math.max(1, Number(amount) || 1);
    const data = _load();
    return repository.save({ ...data, settings: { ...(data.settings ?? {}), goalAmount: n } }) !== false;
  }

  /** Ativa ou desativa o hábito dentro de settings. @returns {boolean} false se não gravou */
  function setEnabled(bool) {
    const data = _load();
    return repository.save({ ...data, settings: { ...(data.settings ?? {}), enabled: !!bool } }) !== false;
  }

  return { getData, addAmount, removeLog, claimReward, claimForDate, setGoal, setEnabled };
}
