/**
 * Port de saída: Repositório de Estado
 *
 * Define o contrato que qualquer mecanismo de persistência deve implementar.
 * O adapter concreto (ex: LocalStorageRepository) satisfaz este contrato.
 *
 * @typedef {Object} StateRepository
 * @property {() => Object|null} load  - Carrega o estado persistido; null se não houver
 * @property {(state: Object) => void} save  - Persiste o estado atual
 */

/**
 * Implementação nula (null object) — usada em testes ou como fallback.
 * @returns {StateRepository}
 */
export function createNullRepository() {
  return {
    load: () => null,
    save: () => {},
  };
}
