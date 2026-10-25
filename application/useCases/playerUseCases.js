import { PLAYER_CLASSES } from '../../domain/entities/player.js';
import { applyXp }        from '../../domain/services/xpCalculator.js';

/**
 * @param {{ getState, setState, repository, notifier }} ctx
 */
export function makePlayerUseCases({ getState, setState, repository, notifier }) {

  /**
   * Grava o próximo estado e só então o aplica em memória (AUD-06): se a
   * gravação falhar, a tela nunca mostra XP, nome ou classe que não foram
   * salvos. O aviso de falha vem do repositório (aviso central).
   * @returns {boolean}
   */
  function _commit(next) {
    if (repository.save(next) === false) return false;
    setState(next);
    return true;
  }

  /**
   * Adiciona XP ao jogador e verifica level up.
   * @param {number} amount
   * @returns {{ gained:number, didLevelUp:boolean, newLevel:number, saved:boolean }}
   *   saved:false → nada foi concedido (quem chamou deve desfazer o que dependia do XP)
   */
  function addXp(amount) {
    const s = getState();
    const { player, didLevelUp, newLevel } = applyXp(s.player, amount);

    if (!_commit({ ...s, player })) {
      return { gained: 0, didLevelUp: false, newLevel: s.player.level, saved: false };
    }
    if (didLevelUp) notifier.notify(`🎉 Level Up! Você alcançou o nível ${newLevel}!`, 'ok');
    return { gained: amount, didLevelUp, newLevel, saved: true };
  }

  /** @returns {boolean} true se o nome foi gravado */
  function setName(name) {
    const trimmed = name.trim();
    if (!trimmed) return false;
    const s = getState();
    return _commit({ ...s, player: { ...s.player, name: trimmed } });
  }

  /** @returns {boolean} true se a classe foi gravada */
  function setClass(playerClass) {
    if (!PLAYER_CLASSES[playerClass]) return false;
    const s = getState();
    return _commit({ ...s, player: { ...s.player, playerClass, hasChosenClass: true } });
  }

  return { addXp, setName, setClass };
}
