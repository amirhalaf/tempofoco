const CALENDAR_KEY = 'calendar_v1';

/**
 * Repositório de eventos do Calendário Inteligente.
 * Persiste em localStorage sob a chave `calendar_v1`,
 * separada do estado principal `sched_v2`.
 *
 * Interface:
 *   load()        → CalendarEvent[]
 *   save(events)  → boolean (false se a gravação falhou; avisa onSaveError)
 */
export function createCalendarRepository({ onSaveError, canWrite } = {}) {
  function load() {
    try {
      const raw = localStorage.getItem(CALENDAR_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      // JSON válido mas com raiz que não é array (objeto/string/número) não
      // tem o que recuperar parcialmente — devolve lista vazia em vez de
      // propagar algo sem .filter/.map pros consumidores.
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  }

  function save(events) {
    // AUD-05: só a aba que tem o controle grava (sem aviso: a tela de pausa explica).
    if (canWrite && !canWrite()) return false;
    try {
      localStorage.setItem(CALENDAR_KEY, JSON.stringify(events));
      return true;
    } catch {
      onSaveError?.(CALENDAR_KEY);
      return false;
    }
  }

  return { load, save };
}
