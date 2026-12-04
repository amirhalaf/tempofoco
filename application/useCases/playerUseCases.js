import { PLAYER_CLASSES } from '../../domain/entities/player.js';
import { applyXp }        from '../../domain/services/xpCalculator.js';
import { isDevelopmentPath } from '../../domain/services/focusPath.js';
import { newId }          from '../../shared/utils.js';

/**
 * @param {{ getState, setState, repository, notifier, xpLedger? }} ctx
 *   xpLedger — livro-razão de XP (Etapa 5, Regra #24). Enquanto a migração
 *   não for confirmada (ou sem livro-razão), addXp funciona exatamente como antes.
 */
export function makePlayerUseCases({ getState, setState, repository, notifier, xpLedger }) {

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
   * @param {{ key:string, amount:number, source:string, date?:string, ref?:string }[]} [entries]
   *   eventos do livro-razão que compõem `amount` (chave = recompensa). Com o
   *   livro-razão ativo, chave já registrada não paga de novo.
   * @returns {{ gained:number, didLevelUp:boolean, newLevel:number, saved:boolean, duplicate?:boolean }}
   *   saved:false → nada foi concedido (quem chamou deve desfazer o que dependia do XP)
   *   duplicate:true → parte (ou tudo) já tinha sido pago; `gained` diz quanto entrou agora
   */
  function addXp(amount, entries) {
    if (xpLedger?.isActive()) {
      return xpLedger.grant(entries ?? [{ key: `xp:${newId()}`, amount, source: 'unkeyed' }]);
    }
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

  /**
   * Só as chaves próprias de PLAYER_CLASSES. `PLAYER_CLASSES[x]` sozinho
   * aceitaria nomes herdados do Object (constructor, __proto__, toString…),
   * que gravariam uma classe que o app não sabe mostrar.
   */
  const _isPlayerClass = (v) => typeof v === 'string' && Object.prototype.hasOwnProperty.call(PLAYER_CLASSES, v);

  /** @returns {boolean} true se a classe foi gravada */
  function setClass(playerClass) {
    if (!_isPlayerClass(playerClass)) return false;
    const s = getState();
    return _commit({ ...s, player: { ...s.player, playerClass, hasChosenClass: true } });
  }

  /**
   * Caminho de desenvolvimento (O1). Só grava `focusPath`: XP, nível, classe,
   * nome e o livro-razão ficam como estão.
   * @returns {boolean} true se o caminho foi gravado
   */
  function setPath(path) {
    if (!isDevelopmentPath(path)) return false;
    const s = getState();
    return _commit({ ...s, player: { ...s.player, focusPath: path } });
  }

  /**
   * Fim do onboarding (O1): caminho e classe numa única gravação — nunca fica
   * uma escolha pela metade. Só muda `focusPath`, `playerClass` e
   * `hasChosenClass`; XP, nível, nome e o livro-razão ficam como estão.
   * @returns {boolean} true se os dois foram gravados
   */
  function completeOnboarding({ path, playerClass } = {}) {
    if (!isDevelopmentPath(path)) return false;
    if (!_isPlayerClass(playerClass)) return false;
    const s = getState();
    return _commit({ ...s, player: { ...s.player, focusPath: path, playerClass, hasChosenClass: true } });
  }

  return { addXp, setName, setClass, setPath, completeOnboarding };
}
