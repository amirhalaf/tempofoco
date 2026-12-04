import { DEVELOPMENT_PATHS } from '../entities/player.js';

/**
 * Onboarding RPG (O1) — caminho de desenvolvimento do jogador. Puro: não lê
 * nem grava nada.
 *
 * O caminho só personaliza ordem e destaque. `orderByPath` nunca tira nem
 * acrescenta itens: devolve sempre os mesmos itens, só em outra ordem.
 */

/** Só chaves próprias de DEVELOPMENT_PATHS (nunca constructor, toString…). */
export function isDevelopmentPath(value) {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(DEVELOPMENT_PATHS, value);
}

/**
 * Caminho efetivo do jogador: o gravado, se for válido; senão null
 * ("não escolhido" — jogador antigo ou valor estranho).
 * @returns {'saude'|'inteligencia'|'equilibrio'|null}
 */
export function resolveFocusPath(player) {
  const path = player && typeof player === 'object' ? player.focusPath : undefined;
  return isDevelopmentPath(path) ? path : null;
}

/**
 * Reordena `items` pelas prioridades do caminho: as chaves prioritárias sobem,
 * na ordem do caminho; o resto mantém a ordem original (ordenação estável).
 * Caminho sem prioridades (equilíbrio), inválido ou ausente → ordem original.
 * Nunca altera o array recebido.
 * @template T
 * @param {T[]} items
 * @param {*} path
 * @param {(item: T) => *} [keyOf]  chave de cada item (padrão: item.id)
 * @returns {T[]}
 */
export function orderByPath(items, path, keyOf = (item) => item?.id) {
  const list = Array.isArray(items) ? items.slice() : [];
  const priorities = isDevelopmentPath(path) ? DEVELOPMENT_PATHS[path].priorities : [];
  if (priorities.length === 0) return list;
  const rank = (item) => {
    const i = priorities.indexOf(keyOf(item));
    return i === -1 ? priorities.length : i;
  };
  return list
    .map((item, index) => ({ item, index, rank: rank(item) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ item }) => item);
}
