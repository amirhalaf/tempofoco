import { PLAYER_CLASSES } from '../../domain/entities/player.js';
import { XP_CONFIG }      from '../../shared/constants.js';

/**
 * @param {{ getState, setState, repository, notifier }} ctx
 */
export function makePlayerUseCases({ getState, setState, repository, notifier }) {

  /**
   * Adiciona XP ao jogador e verifica level up.
   * @param {number} amount
   */
  function addXp(amount) {
    const s = getState();
    let { level, xp } = s.player;
    xp += amount;

    let didLevelUp = false;
    while (xp >= level * XP_CONFIG.XP_PER_LEVEL) {
      xp -= level * XP_CONFIG.XP_PER_LEVEL;
      level++;
      didLevelUp = true;
    }

    if (didLevelUp) notifier.notify(`🎉 Level Up! Você alcançou o nível ${level}!`, 'ok');

    setState({ ...s, player: { ...s.player, level, xp } });
    repository.save(getState());
    return { gained: amount, didLevelUp, newLevel: level };
  }

  function setName(name) {
    const trimmed = name.trim();
    if (!trimmed) return;
    const s = getState();
    setState({ ...s, player: { ...s.player, name: trimmed } });
    repository.save(getState());
  }

  function setClass(playerClass) {
    if (!PLAYER_CLASSES[playerClass]) return;
    const s = getState();
    setState({ ...s, player: { ...s.player, playerClass, hasChosenClass: true } });
    repository.save(getState());
  }

  return { addXp, setName, setClass };
}
