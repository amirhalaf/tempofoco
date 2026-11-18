const STORAGE_KEY = 'xp_ledger_v1';

/**
 * Etapa 5 — livro-razão de XP (Regra #24), chave própria `xp_ledger_v1`.
 *
 * Devolve o TEXTO gravado, sem interpretar: quem decide se ele é legível é o
 * domínio (`parseLedger`). Assim um livro-razão ilegível nunca é confundido
 * com "não existe" e nunca é regravado por cima.
 */
export function createXpLedgerRepository({ onSaveError, canWrite } = {}) {
  /** @returns {{ ok: true, text: string|null } | { ok: false }} ok:false = armazenamento inacessível */
  function loadText() {
    try {
      return { ok: true, text: localStorage.getItem(STORAGE_KEY) };
    } catch {
      return { ok: false };
    }
  }

  /** @returns {boolean} false se a gravação falhou (avisa onSaveError — AUD-06). */
  function save(ledger) {
    if (canWrite && !canWrite()) return false;          // AUD-05
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(ledger));
      return true;
    } catch {
      onSaveError?.(STORAGE_KEY);
      return false;
    }
  }

  /**
   * Só para desfazer a PRIMEIRA migração quando a cópia do jogador não pôde
   * ser gravada (o livro-razão acabou de ser criado e ainda não tem nada além
   * dela). @returns {boolean}
   */
  function remove() {
    if (canWrite && !canWrite()) return false;
    try {
      localStorage.removeItem(STORAGE_KEY);
      return true;
    } catch {
      return false;
    }
  }

  return { loadText, save, remove };
}
