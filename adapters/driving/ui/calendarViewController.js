import { esc, jsArg, fmtD, asArray, legacyIdFor } from '../../../shared/utils.js';
import { MONTHS } from '../../../shared/constants.js';
import { createCalendarEvent } from '../../../domain/entities/calendarEvent.js';

const DAY_SHORT = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const DAY_LONG  = ['Domingo','Segunda-feira','Terça-feira','Quarta-feira',
                   'Quinta-feira','Sexta-feira','Sábado'];
const TYPE_LBL  = { prova:'Prova', trabalho:'Trabalho', entrega:'Entrega', meta:'Meta' };

/**
 * Controlador da view de Calendário Visual.
 *
 * @param {{ repository, onMutation?: (events) => void }} ctx
 *   repository — createCalendarRepository()
 *   onMutation — callback chamado após qualquer mutação (ex: calRend.render())
 */
export function createCalendarViewController({ repository, onMutation, habitSources, daySummaryFn }) {
  // asArray()+filter(null) protegem contra `calendar_v1` corrompido (não-array
  // ou elementos null); createCalendarEvent normaliza cada elemento restante
  // (string/número solto no array vira evento com campos default, sem lançar
  // exceção) — mesmo padrão já usado em bookUseCases/reviewUseCases/
  // habitUseCases para corrigir o BUG-02 da auditoria.
  // Evento sem id ganha um id estável derivado do conteúdo gravado
  // (legacyIdFor), igual em toda releitura mesmo que outro escritor mude a
  // lista — nem aleatório (impediria editar/excluir) nem pela posição
  // (apontaria para outro evento depois de uma inserção antes dele).
  const _load = () => {
    const seen = new Map();
    return asArray(repository.load())
      .map((e) => (e == null ? null : createCalendarEvent(typeof e === 'object'
        ? { ...e, id: e.id ?? legacyIdFor(e, seen) }
        : { id: legacyIdFor(e, seen) })))
      .filter((e) => e != null);
  };
  // Etapa 2a: o repositório é a única fonte. `_events` é relido no início de
  // cada desenho e de cada alteração, nunca reaproveitado de antes — um evento
  // gravado por fora (outra aba que assumiu, sincronização futura) nunca é
  // apagado por uma cópia antiga ao criar, editar ou excluir.
  let _events = [];

  const _todayStr = fmtD(new Date());
  const _initDate = new Date();
  let _year         = _initDate.getFullYear();
  let _month        = _initDate.getMonth();   // 0-11
  let _selectedDate = null;                   // 'YYYY-MM-DD' | null
  let _formMode     = null;                   // null | 'add' | { editId: string }

  // ── Helpers ────────────────────────────────────────────────────────────────

  function _dateStr(y, m, d) {
    return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  /** Rótulo lido por leitores de tela na célula do dia (AUD-09). */
  function _cellLabel(cell, isToday) {
    const n = cell.events.length;
    return _longDate(cell.ds)
      + (isToday ? ', hoje' : '')
      + (n > 0 ? `, ${n} ${n === 1 ? 'evento' : 'eventos'}` : '');
  }

  function _longDate(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    return `${DAY_LONG[d.getDay()]}, ${d.getDate()} de ${MONTHS[d.getMonth()].toLowerCase()} de ${d.getFullYear()}`;
  }

  function _groupByDate() {
    const map = {};
    _events.forEach(ev => {
      if (!map[ev.date]) map[ev.date] = [];
      map[ev.date].push(ev);
    });
    return map;
  }

  // ── Grid ──────────────────────────────────────────────────────────────────

  function _renderGrid() {
    const firstDay    = new Date(_year, _month, 1);
    const daysInMonth = new Date(_year, _month + 1, 0).getDate();
    const startDow    = firstDay.getDay();
    const prevLast    = new Date(_year, _month, 0).getDate();
    const byDate      = _groupByDate();

    const cells = [];

    for (let i = startDow - 1; i >= 0; i--) {
      cells.push({ day: prevLast - i, inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = _dateStr(_year, _month, d);
      cells.push({ day: d, inMonth: true, ds, events: byDate[ds] || [] });
    }
    const trailing = 42 - cells.length;
    for (let d = 1; d <= trailing; d++) {
      cells.push({ day: d, inMonth: false });
    }

    const gridHTML = cells.map(cell => {
      if (!cell.inMonth) {
        return `<div class="calv-cell calv-cell--other"><span class="calv-day-num">${cell.day}</span></div>`;
      }
      const isToday    = cell.ds === _todayStr;
      const isSelected = cell.ds === _selectedDate;
      let cls = 'calv-cell';
      if (isToday)    cls += ' calv-cell--today';
      if (isSelected) cls += ' calv-cell--selected';

      let dotsHTML = '';
      if (cell.events.length > 0) {
        const show     = cell.events.slice(0, cell.events.length > 3 ? 2 : 3);
        const overflow = cell.events.length > 3 ? cell.events.length - 2 : 0;
        dotsHTML = `<div class="calv-dots">
          ${show.map(ev => `<span class="calv-dot calv-dot--${esc(ev.type)}"></span>`).join('')}
          ${overflow ? `<span class="calv-dot-overflow">+${overflow}</span>` : ''}
        </div>`;
      }

      let habitHTML = '';
      if (habitSources) {
        const icons = habitSources()
          .filter(s => (s.completedDates ?? []).includes(cell.ds))
          .map(s => s.icon)
          .join('');
        if (icons) habitHTML = `<div class="calv-habit-icons">${icons}</div>`;
      }

      const label = _cellLabel(cell, isToday);
      return `<div class="${cls}" role="button" tabindex="0" aria-pressed="${isSelected}" aria-label="${esc(label)}" onclick="calVSelectDay('${jsArg(cell.ds)}')">
        <span class="calv-day-num">${cell.day}</span>
        ${dotsHTML}
        ${habitHTML}
      </div>`;
    }).join('');

    return `
      <div class="calv-header">
        <button class="calv-nav-btn" onclick="calVPrev()" title="Mês anterior">◀</button>
        <span class="calv-month-label">${MONTHS[_month]} ${_year}</span>
        <button class="calv-nav-btn" onclick="calVNext()" title="Próximo mês">▶</button>
        <button class="calv-today-btn" onclick="calVToday()">Hoje</button>
      </div>
      <div class="calv-weekdays">
        ${DAY_SHORT.map(d => `<div class="calv-weekday">${d}</div>`).join('')}
      </div>
      <div class="calv-grid">${gridHTML}</div>`;
  }

  // ── Panel helpers ──────────────────────────────────────────────────────────

  function _renderFormHTML(dateLabel) {
    const isEdit = typeof _formMode === 'object' && _formMode.editId;
    const ev     = isEdit ? _events.find(e => e.id === _formMode.editId) : null;
    const tvl    = ev ? esc(ev.title) : '';
    const typ    = ev ? ev.type  : 'prova';
    const tim    = ev ? (ev.time || '') : '';
    return `
      <div class="calv-panel-date">${dateLabel}</div>
      <div class="calv-panel-form">
        <p class="calv-form-heading">${isEdit ? 'Editar evento' : 'Novo evento'}</p>
        <div class="field">
          <label class="lbl">Título</label>
          <input id="calv-f-title" type="text" class="calv-form-input"
            placeholder="ex: Prova de Cálculo" maxlength="60" value="${tvl}"
            onkeydown="if(event.key==='Enter'){event.preventDefault();calVSaveForm()}"/>
        </div>
        <div class="field">
          <label class="lbl">Tipo</label>
          <select id="calv-f-type" class="calv-form-input">
            <option value="prova"    ${typ==='prova'    ?'selected':''}>Prova</option>
            <option value="trabalho" ${typ==='trabalho' ?'selected':''}>Trabalho</option>
            <option value="entrega"  ${typ==='entrega'  ?'selected':''}>Entrega</option>
            <option value="meta"     ${typ==='meta'     ?'selected':''}>Meta</option>
          </select>
        </div>
        <div class="field">
          <label class="lbl">Horário <span class="calv-lbl-optional">(opcional)</span></label>
          <input id="calv-f-time" type="time" class="calv-form-input" value="${esc(tim)}"/>
        </div>
        <div class="calv-form-actions">
          <button class="btn btn-ghost btn-sm" onclick="calVCancelForm()">Cancelar</button>
          <button class="btn btn-primary btn-sm" onclick="calVSaveForm()">Salvar</button>
        </div>
      </div>`;
  }

  function _renderSummaryHTML(dateStr) {
    if (!daySummaryFn) return '';
    const summary = daySummaryFn(dateStr);
    if (!summary || !summary.habits || summary.habits.length === 0) return '';
    const habitsHTML = summary.habits.map(h => {
      const pct = h.goal > 0 ? Math.min(h.amount / h.goal, 1) : 0;
      const met = h.amount >= h.goal;
      return `<div class="calv-summary-habit">
        <div class="calv-summary-habit-head">
          <span>${h.icon} ${h.label}</span>
          <span class="calv-summary-habit-val">${esc(h.amount.toLocaleString('pt-BR'))} / ${esc(h.goal.toLocaleString('pt-BR'))} ${h.unit}</span>
        </div>
        <div class="wh-progress-bar" style="margin:4px 0 2px">
          <div class="wh-progress-fill" style="width:${Math.round(pct * 100)}%;background:${met ? 'var(--success)' : 'var(--primary)'}"></div>
        </div>
      </div>`;
    }).join('');
    return `<div class="calv-panel-summary">
      <div class="calv-panel-section-label">📊 Resumo do Dia</div>
      ${habitsHTML}
    </div>`;
  }

  // ── Panel ──────────────────────────────────────────────────────────────────

  function _renderPanel() {
    if (!_selectedDate) {
      return `<div class="calv-panel-idle">
        <div class="calv-panel-idle-icon">🗓️</div>
        <p>Selecione um dia<br>para ver o resumo</p>
      </div>`;
    }

    const dateLabel = _longDate(_selectedDate);

    if (_formMode) return _renderFormHTML(dateLabel);

    const dayEvents = _events
      .filter(ev => ev.date === _selectedDate)
      .sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));

    const eventsHTML = dayEvents.length === 0
      ? '<p class="calv-no-events">Nenhum evento neste dia.</p>'
      : dayEvents.map(ev => `
          <div class="calv-panel-event calv-panel-event--${esc(ev.type)}">
            <div class="calv-panel-event-bar"></div>
            <div class="calv-panel-event-body">
              <span class="calv-panel-event-type">${esc(TYPE_LBL[ev.type] || ev.type)}</span>
              <span class="calv-panel-event-title">${esc(ev.title)}</span>
              ${ev.time ? `<span class="calv-panel-event-time">${esc(ev.time)}</span>` : ''}
            </div>
            <div class="calv-panel-event-actions">
              <button class="calv-action-btn" onclick="calVOpenEdit('${jsArg(ev.id)}')">Editar</button>
              <button class="calv-action-btn calv-action-btn--del" onclick="calVDelete('${jsArg(ev.id)}')">Excluir</button>
            </div>
          </div>`).join('');

    return `
      <div class="calv-panel-date">${dateLabel}</div>
      ${_renderSummaryHTML(_selectedDate)}
      <div class="calv-panel-events-wrap">
        <div class="calv-panel-section-label">📅 Eventos</div>
        <div class="calv-panel-events">${eventsHTML}</div>
        <button class="btn btn-primary calv-panel-add-btn" onclick="calVOpenAdd()">+ Novo evento</button>
      </div>`;
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  function render() {
    const gridEl  = document.getElementById('calv-grid-wrap');
    const panelEl = document.getElementById('calv-panel');
    if (!gridEl || !panelEl) return;
    _events = _load();
    gridEl.innerHTML  = _renderGrid();
    panelEl.innerHTML = _renderPanel();
    if (_formMode) {
      const inp = document.getElementById('calv-f-title');
      if (inp) { inp.focus(); if (_formMode === 'add') inp.select(); }
    }
  }

  // ── Public API ─────────────────────────────────────────────────────────────

  function showView() {
    document.getElementById('calendar-view').style.display = 'block';
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function prevMonth() {
    if (_month === 0) { _month = 11; _year--; } else { _month--; }
    render();
  }

  function nextMonth() {
    if (_month === 11) { _month = 0; _year++; } else { _month++; }
    render();
  }

  function goToday() {
    const now  = new Date();
    _year  = now.getFullYear();
    _month = now.getMonth();
    _selectedDate = _todayStr;
    _formMode = null;
    render();
  }

  function selectDay(dateStr) {
    _selectedDate = dateStr;
    _formMode = null;
    render();
  }

  function openAdd() {
    if (!_selectedDate) return;
    _formMode = 'add';
    render();
  }

  function openEdit(id) {
    _formMode = { editId: id };
    render();
  }

  function cancelForm() {
    _formMode = null;
    render();
  }

  /** @returns {{success: true} | {success: false, reason: 'no_title'|'no_date'}} */
  function saveForm(title, type, time) {
    const t = (title || '').trim();
    if (!t) return { success: false, reason: 'no_title' };
    if (!_selectedDate) return { success: false, reason: 'no_date' };

    _events = _load();
    const ev = typeof _formMode === 'object' && _formMode.editId
      ? _events.find(e => e.id === _formMode.editId)
      : null;
    if (ev) {
      ev.title = t; ev.type = type; ev.time = time || null;
    } else {
      // Evento novo — ou um que foi excluído por fora enquanto era editado:
      // a exclusão é respeitada (o id antigo não volta) e o que foi digitado
      // não se perde, vira um evento novo no dia escolhido.
      _events.push(createCalendarEvent({ title: t, date: _selectedDate, type, time: time || null }));
    }

    repository.save(_events);
    _formMode = null;
    render();
    if (onMutation) onMutation(_events);
    return { success: true };
  }

  function deleteEvent(id) {
    _events = _load().filter(ev => ev.id !== id);
    repository.save(_events);
    render();
    if (onMutation) onMutation(_events);
  }

  return {
    render, showView,
    prevMonth, nextMonth, goToday,
    selectDay, openAdd, openEdit, cancelForm, saveForm, deleteEvent,
  };
}
