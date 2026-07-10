const CALENDAR_KEY = 'calendar_v1';

/**
 * Repositório de eventos do Calendário Inteligente.
 * Persiste em localStorage sob a chave `calendar_v1`,
 * separada do estado principal `sched_v2`.
 *
 * Interface:
 *   load()        → CalendarEvent[]
 *   save(events)  → void
 */
export function createCalendarRepository() {
  function load() {
    try {
      const raw = localStorage.getItem(CALENDAR_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch { return []; }
  }

  function save(events) {
    try { localStorage.setItem(CALENDAR_KEY, JSON.stringify(events)); } catch {}
  }

  return { load, save };
}
