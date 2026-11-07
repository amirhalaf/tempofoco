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
export function createLocalStorageRepository({ onSaveError, canWrite } = {}) {
  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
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
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch {
      onSaveError?.(STORAGE_KEY);
      return false;
    }
  }

  return { load, save };
}
