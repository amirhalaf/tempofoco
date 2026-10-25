import { XP_CONFIG } from '../../shared/constants.js';

/**
 * Retorna o XP base para concluir uma sessão de acordo com seu stage.
 * @param {{ stage?: string }} session
 * @returns {number}
 */
export function calcSessionXp(session) {
  return XP_CONFIG.STAGE[session?.stage] ?? XP_CONFIG.STAGE.leitura;
}

/**
 * XP necessário para avançar do nível atual para o próximo.
 * @param {number} level
 * @returns {number}
 */
export function xpForNextLevel(level) {
  return level * XP_CONFIG.XP_PER_LEVEL;
}

/**
 * Soma XP ao jogador e aplica os level ups (pura — quem chama decide quando
 * gravar). Usada por playerUseCases.addXp e pela conclusão de sessão, que
 * precisa gravar XP, conclusão e registro de pagamento numa única operação.
 * @param {{ level:number, xp:number }} player
 * @param {number} amount
 * @returns {{ player:Object, didLevelUp:boolean, newLevel:number }}
 */
export function applyXp(player, amount) {
  let { level, xp } = player;
  xp += amount;
  let didLevelUp = false;
  while (xp >= level * XP_CONFIG.XP_PER_LEVEL) {
    xp -= level * XP_CONFIG.XP_PER_LEVEL;
    level++;
    didLevelUp = true;
  }
  return { player: { ...player, level, xp }, didLevelUp, newLevel: level };
}

/**
 * XP de bônus ao concluir a missão diária de um hábito.
 * Progressivo com streak; limitado a xpMax.
 * @param {number} streak - streak APÓS o incremento
 * @param {{ xpBase:number, xpStep:number, xpMax:number }} config
 * @returns {number}
 */
export function calcXpReward(streak, config) {
  return Math.min(
    config.xpBase + Math.floor(streak / 3) * config.xpStep,
    config.xpMax,
  );
}

/**
 * XP de progresso incremental para um hábito.
 *
 * Persiste um checkpoint de progresso (não o XP concedido) para garantir
 * resiliência a mudanças futuras de valores, multiplicadores ou bônus de classe.
 *
 * @param {number} newAmount   — total acumulado APÓS este lançamento (soma do dia)
 * @param {{ progressCheckpointDate:string|null, progressCheckpoint:number }} snapshot
 * @param {{ xpUnitSize:number, xpPerUnit:number, xpDailyProgressCap:number }} config
 * @param {string} today       — "YYYY-MM-DD"
 * @returns {{ xp:number, newCheckpoint:number }}
 */
export function calcProgressXp(newAmount, snapshot, config, today) {
  const maxCheckpointToday = Math.floor(config.xpDailyProgressCap / config.xpPerUnit);

  // Reset diário: novo dia zera o checkpoint
  const prevCheckpoint = snapshot.progressCheckpointDate === today
    ? (snapshot.progressCheckpoint ?? 0)
    : 0;

  // Quantos pacotes de progresso foram cruzados no total de hoje
  const totalPackages  = Math.floor(newAmount / config.xpUnitSize);
  const cappedPackages = Math.min(totalPackages, maxCheckpointToday);

  // Apenas os pacotes além do checkpoint atual
  const newPackages = Math.max(0, cappedPackages - prevCheckpoint);

  return {
    xp:            newPackages * config.xpPerUnit,
    newCheckpoint: prevCheckpoint + newPackages,
  };
}
