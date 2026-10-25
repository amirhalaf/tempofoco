import { PLAYER_CLASSES } from '../../domain/entities/player.js';
import { applyXp }        from '../../domain/services/xpCalculator.js';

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
    const { player, didLevelUp, newLevel } = applyXp(s.player, amount);

    if (didLevelUp) notifier.notify(`🎉 Level Up! Você alcançou o nível ${newLevel}!`, 'ok');

    setState({ ...s, player });
    repository.save(getState());
    return { gained: amount, didLevelUp, newLevel };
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
