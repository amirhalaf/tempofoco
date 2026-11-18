const STORAGE_KEY = 'xp_ledger_v1';

/**
 * Etapa 5 — livro-razão de XP (Regra #24), chave própria `xp_ledger_v1`.
 *
 * Devolve o TEXTO gravado, sem interpretar: quem decide se ele é legível é o
 * domínio (`parseLedger`). Assim um livro-razão ilegível nunca é confundido
 * com "não existe" e nunca é regravado por cima.
 */
export function createXpLedgerRepository({ onSaveError, canWrite, keyFor } = {}) {
  // Etapa 7 (Regra #26): chave física do escopo desta página — no modo local é
  // a chave de sempre; numa conta, `acct:<id>:` + a chave. Resolvida a cada
  // acesso, dentro do try: escopo indisponível = nada é lido nem gravado.
  const key = () => (keyFor ? keyFor(STORAGE_KEY) : STORAGE_KEY);
  /** @returns {{ ok: true, text: string|null } | { ok: false }} ok:false = armazenamento inacessível */
  function loadText() {
    try {
      return { ok: true, text: localStorage.getItem(key()) };
    } catch {
      return { ok: false };
    }
  }

  /** @returns {boolean} false se a gravação falhou (avisa onSaveError — AUD-06). */
  function save(ledger) {
    if (canWrite && !canWrite()) return false;          // AUD-05
    let k = STORAGE_KEY;
    try {
      localStorage.setItem(k = key(), JSON.stringify(ledger));
      return true;
    } catch {
      onSaveError?.(k);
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
      localStorage.removeItem(key());
      return true;
    } catch {
      return false;
    }
  }

  return { loadText, save, remove };
}
