import {
  buildDefaultHabitData,
  calcTodayAmount,
  checkStreakReset,
} from '../../domain/services/habitStreakCalculator.js';
import { calcXpReward, calcProgressXp } from '../../domain/services/xpCalculator.js';
import { createHabitLog } from '../../domain/entities/habitLog.js';
import { repairUtcShiftedHabitDates } from '../../domain/services/habitDateRepair.js';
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

  // Carrega dados brutos com defaults e verifica reset de streak.
  function _load() {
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
    return checkStreakReset(repaired, today);
  }

  // Meta efetiva: settings persistida ou padrão do config.
  function _effectiveGoal(data) {
    return data.settings?.goalAmount ?? config.goalAmount;
  }

  /**
   * Retorna dados do hábito com campos calculados de conveniência:
   *   goalAmount — meta efetiva (persistida ou padrão)
   *   enabled    — se o hábito está ativo
   */
  function getData() {
    const data = _load();
    return {
      ...data,
      goalAmount: _effectiveGoal(data),
      enabled:    data.settings?.enabled ?? true,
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
    repository.save(updated);

    if (xp > 0) {
      playerUC.addXp(xp);
      notifier.notify(`${config.icon} +${xp} XP`, 'ok');
    }

    return { data: updated, xpGranted: xp };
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
   * @returns {{ success:boolean, xp?:number, xpResult?:object }}
   */
  function claimReward() {
    const today    = fmtD(new Date());
    const data     = _load();
    const todayAmt = calcTodayAmount(data.logs, today);
    const goalMet  = todayAmt >= _effectiveGoal(data);

    if (!goalMet || data.claimedDate === today) return { success: false };

    const newStreak = (data.streak ?? 0) + 1;
    const newBest   = Math.max(newStreak, data.bestStreak ?? 0);
    const xp        = calcXpReward(newStreak, config);

    const updated = {
      ...data,
      streak:            newStreak,
      bestStreak:        newBest,
      lastCompletedDate: today,
      claimedDate:       today,
      completedDates:    [...(data.completedDates ?? []), today],
    };

    repository.save(updated);
    const xpResult = playerUC.addXp(xp);
    notifier.notify(`${config.icon} Missão concluída! +${xp} XP 🎯`, 'ok');
    return { success: true, xp, xpResult };
  }

  /** Persiste meta diária personalizada dentro de settings. */
  function setGoal(amount) {
    const n    = Math.max(1, Number(amount) || 1);
    const data = _load();
    repository.save({ ...data, settings: { ...(data.settings ?? {}), goalAmount: n } });
  }

  /** Ativa ou desativa o hábito dentro de settings. */
  function setEnabled(bool) {
    const data = _load();
    repository.save({ ...data, settings: { ...(data.settings ?? {}), enabled: !!bool } });
  }

  return { getData, addAmount, removeLog, claimReward, setGoal, setEnabled };
}
