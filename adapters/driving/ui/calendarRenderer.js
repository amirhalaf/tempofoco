import { esc, jsArg, fmtD } from '../../../shared/utils.js';
import { createCalendarEvent } from '../../../domain/entities/calendarEvent.js';

const TYPE_ICON = { prova: '📝', trabalho: '📋', entrega: '📦', meta: '🎯' };
const TYPE_LBL  = { prova: 'Prova', trabalho: 'Trabalho', entrega: 'Entrega', meta: 'Meta' };

/**
 * Widget de Calendário Inteligente.
 * Recebe { repository } — createCalendarRepository() — via injeção de dependência.
 * Todos os handlers globais (window.cal*) são registrados em main.js.
 */
export function createCalendarRenderer({ repository }) {
  let _events   = repository.load();
  let _formOpen = false;

  function _daysLeft(dateStr) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const d     = new Date(dateStr + 'T00:00:00');
    return Math.round((d - today) / 86_400_000);
  }

  function _urgencyDot(days) {
    if (days <= 3) return '🔴';
    if (days <= 7) return '🟡';
    return '🟢';
  }

  function _daysLabel(days) {
    if (days < 0)  return `há ${Math.abs(days)} dia${Math.abs(days) !== 1 ? 's' : ''}`;
    if (days === 0) return 'Hoje!';
    if (days === 1) return 'Amanhã';
    return `daqui ${days} dias`;
  }

  function _fmtDateBR(dateStr) {
    const [y, m, d] = dateStr.split('-');
    return esc(`${d}/${m}/${y}`);
  }

  function _eventHTML(ev) {
    const days = _daysLeft(ev.date);
    const dot  = _urgencyDot(days);
    const icon = TYPE_ICON[ev.type] || '📌';
    const lbl  = TYPE_LBL[ev.type]  || ev.type;
    return `
      <div class="cal-event" id="cal-e-${esc(ev.id)}">
        <div class="cal-event-top">
          <span class="cal-dot">${dot}</span>
          <span class="cal-event-type">${icon} ${esc(lbl)}</span>
          <button class="diary-icon-btn" onclick="calDelete('${jsArg(ev.id)}')" title="Excluir">🗑️</button>
        </div>
        <div class="cal-event-title">${esc(ev.title)}</div>
        <div class="cal-event-meta">${_fmtDateBR(ev.date)} · <span class="cal-days-label">${_daysLabel(days)}</span></div>
      </div>`;
  }

  function _formHTML() {
    if (!_formOpen) return '';
    const today = fmtD(new Date());
    return `
      <div class="cal-form">
        <input id="cal-title" class="cal-input" type="text"
          placeholder="Título do evento" maxlength="60"
          onkeydown="if(event.key==='Enter'){event.preventDefault();calSave()}"/>
        <input id="cal-date" class="cal-input" type="date" min="${today}"/>
        <select id="cal-type" class="cal-input">
          <option value="prova">📝 Prova</option>
          <option value="trabalho">📋 Trabalho</option>
          <option value="entrega">📦 Entrega</option>
          <option value="meta">🎯 Meta</option>
        </select>
        <div class="cal-form-actions">
          <button class="btn btn-ghost btn-xs" onclick="calCancelForm()">Cancelar</button>
          <button class="btn btn-primary btn-xs" onclick="calSave()">Salvar</button>
        </div>
      </div>`;
  }

  function render() {
    _events = repository.load(); // sincroniza com storage (mutations do calendarViewController)
    const el = document.getElementById('calendar-card');
    if (!el) return;

    const today = new Date(); today.setHours(0, 0, 0, 0);
    const upcoming = _events
      .filter(ev => new Date(ev.date + 'T00:00:00') >= today)
      .sort((a, b) => a.date.localeCompare(b.date));

    const count = upcoming.length;

    el.innerHTML = `
      <div class="tool-card-head">
        <span class="tool-card-head-label">📅 Próximos Eventos</span>
        <button class="cal-add-btn${_formOpen ? ' cal-add-btn--active' : ''}"
          onclick="calOpenForm()" title="Adicionar evento">+ Adicionar</button>
      </div>
      ${_formHTML()}
      <div class="cal-legend">
        <span>🔴 Urgente</span><span>🟡 Atenção</span><span>🟢 Planejado</span>
      </div>
      <div class="cal-list">
        ${count === 0
          ? '<p class="diary-empty">Nenhum evento próximo.</p>'
          : upcoming.map(_eventHTML).join('')}
      </div>`;
  }

  function openForm() {
    _formOpen = true;
    render();
    const titleEl = document.getElementById('cal-title');
    if (titleEl) titleEl.focus();
  }

  function cancelForm() {
    _formOpen = false;
    render();
  }

  function saveEvent(title, date, type) {
    const t = title.trim();
    if (!t || !date) return false;
    _events.push(createCalendarEvent({ title: t, date, type }));
    repository.save(_events);
    _formOpen = false;
    render();
    return true;
  }

  function deleteEvent(id) {
    _events = _events.filter(ev => ev.id !== id);
    repository.save(_events);
    render();
  }

  return { render, openForm, cancelForm, saveEvent, deleteEvent };
}
