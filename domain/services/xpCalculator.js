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
