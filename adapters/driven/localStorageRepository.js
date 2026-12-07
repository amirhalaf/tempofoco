import { setUidFloor } from '../../shared/utils.js';

const STORAGE_KEY = 'sched_v2';

/**
 * Adapter de saída: implementa StateRepository usando localStorage.
 *
 * Regra de Negócio #11 — Persistência com anti-colisão de IDs:
 * Ao fazer load(), se houver dados salvos, chama setUidFloor() para garantir
 * que o contador _uid nunca gere um ID que colida com IDs já existentes.
 *
 * @returns {import('../../application/ports/stateRepository.js').StateRepository}
 */
export function createLocalStorageRepository({ onSaveError, canWrite, keyFor } = {}) {
  // Etapa 7 (Regra #26): chave física do escopo desta página — no modo local é
  // a chave de sempre; numa conta, `acct:<id>:` + a chave. Resolvida a cada
  // acesso, dentro do try: escopo indisponível = nada é lido nem gravado.
  const key = () => (keyFor ? keyFor(STORAGE_KEY) : STORAGE_KEY);
  function load() {
    try {
      const raw = localStorage.getItem(key());
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      // Anti-colisão de IDs: eleva o contador acima do máximo existente
      setUidFloor(parsed);
      return parsed;
    } catch {
      return null; // dado corrompido — usa estado padrão
    }
  }

  /**
   * @returns {boolean} false se a gravação falhou (quota excedida, modo
   *   privado...) e avisa onSaveError (aviso central, AUD-06). Quem precisa
   *   garantir consistência (XP, nome/classe) usa o retorno para não aplicar
   *   a mudança em memória.
   */
  function save(state) {
    // AUD-05: só a aba que tem o controle grava (sem aviso: a tela de pausa explica).
    if (canWrite && !canWrite()) return false;
    let k = STORAGE_KEY;
    try {
      localStorage.setItem(k = key(), JSON.stringify(state));
      return true;
    } catch {
      onSaveError?.(k);
      return false;
    }
  }

  return { load, save };
}
