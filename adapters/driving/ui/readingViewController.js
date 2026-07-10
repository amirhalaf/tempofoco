import { esc, fmtD }           from '../../../shared/utils.js';
import { calcTodayAmount }     from '../../../domain/services/habitStreakCalculator.js';

/**
 * Controller da tela completa de Biblioteca.
 * Gerencia a UI de livros, meta diária e meta anual.
 *
 * Todos os window.* handlers são registrados em main.js.
 * @param {{ bookUC, habitUC, habitConfig }} _
 */
export function createReadingViewController({ bookUC, habitUC, habitConfig }) {

  let _addFormOpen       = false;
  let _editId            = null;
  let _dailyEditOpen     = false;
  let _annualEditOpen    = false;

  // ── Helpers ────────────────────────────────────────────────────────────────

  function _pct(book) {
    return book.totalPages > 0
      ? Math.round((book.pagesRead / book.totalPages) * 100)
      : 0;
  }

  function _fmtDate(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    return d.toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' });
  }

  // ── HTML builders ──────────────────────────────────────────────────────────

  function _dailyCardHTML() {
    const today    = fmtD(new Date());
    const data     = habitUC.getData();
    const goal     = data.goalAmount;     // meta efetiva (personalizada ou padrão)
    const enabled  = data.enabled;
    const amt      = calcTodayAmount(data.logs, today);
    const pct      = Math.min(amt / goal, 1);
    const claimed  = data.claimedDate === today;
    const streak   = data.streak ?? 0;
    const barColor = claimed ? 'var(--success)' : amt >= goal ? 'var(--yellow)' : 'var(--primary)';
    const label    = claimed
      ? `<span style="color:var(--success);font-weight:600">✅ Concluída</span>`
      : amt >= goal
        ? `<span style="color:var(--yellow);font-weight:600">⚔️ Pronta para concluir</span>`
        : `<span style="color:var(--muted)">${amt} / ${goal} ${habitConfig.unit}</span>`;

    if (_dailyEditOpen) {
      return `<div class="bib-summary-card">
        <div class="bib-summary-label">☀️ Meta Diária</div>
        <div class="bib-form" style="margin-top:8px;background:transparent;padding:0;border:none">
          <div class="field">
            <label class="lbl">Meta (${habitConfig.unit}/dia)</label>
            <input id="bib-daily-goal" type="number" class="calv-form-input"
              min="1" max="9999" value="${goal}"
              onkeydown="if(event.key==='Enter'){bibSaveDailySettings();event.preventDefault()}"/>
          </div>
          <div class="wh-settings-row" style="margin-top:6px">
            <label class="wh-settings-label" for="bib-daily-enabled">Hábito ativo</label>
            <input id="bib-daily-enabled" type="checkbox" ${enabled ? 'checked' : ''}/>
          </div>
          <div class="bib-form-actions">
            <button class="btn btn-ghost btn-sm" onclick="bibCloseDailySettings()">Cancelar</button>
            <button class="btn btn-primary btn-sm" onclick="bibSaveDailySettings()">Salvar</button>
          </div>
        </div>
      </div>`;
    }

    return `<div class="bib-summary-card">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <div class="bib-summary-label">☀️ Meta Diária</div>
        <button class="bib-annual-edit-btn" onclick="bibOpenDailySettings()" title="Editar meta">✏️</button>
      </div>
      <div class="bib-summary-value">${goal} ${habitConfig.unit}/dia${enabled ? '' : ' <span style="color:var(--warn);font-size:.7rem">(desativado)</span>'}</div>
      <div class="wh-progress-bar" style="margin:8px 0 4px">
        <div class="wh-progress-fill" style="width:${Math.round(pct*100)}%;background:${barColor}"></div>
      </div>
      ${label}
      ${streak > 0 ? `<div style="margin-top:6px;font-size:.73rem;color:var(--muted)">🔥 ${streak} dias de ofensiva</div>` : ''}
    </div>`;
  }

  function _annualCardHTML() {
    const stats = bookUC.getAnnualStats();
    const pct   = Math.min(stats.completed / Math.max(stats.goal, 1), 1);

    if (_annualEditOpen) {
      return `<div class="bib-summary-card">
        <div class="bib-summary-label">🏆 Meta Anual</div>
        <div class="bib-form" style="margin-top:8px;background:transparent;padding:0;border:none">
          <div class="field">
            <label class="lbl">Livros em ${stats.year}</label>
            <input id="bib-annual-goal" type="number" class="calv-form-input"
              min="1" max="999" value="${stats.goal}"
              onkeydown="if(event.key==='Enter'){bibSaveAnnualGoal();event.preventDefault()}"/>
          </div>
          <div class="bib-form-actions">
            <button class="btn btn-ghost btn-sm" onclick="bibCloseAnnualEdit()">Cancelar</button>
            <button class="btn btn-primary btn-sm" onclick="bibSaveAnnualGoal()">Salvar</button>
          </div>
        </div>
      </div>`;
    }

    return `<div class="bib-summary-card">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <div class="bib-summary-label">🏆 Meta Anual</div>
        <button class="bib-annual-edit-btn" onclick="bibOpenAnnualEdit()" title="Editar meta">✏️</button>
      </div>
      <div class="bib-summary-value">${stats.goal} livros em ${stats.year}</div>
      <div class="wh-progress-bar" style="margin:8px 0 4px">
        <div class="wh-progress-fill" style="width:${Math.round(pct*100)}%;background:var(--success)"></div>
      </div>
      <span style="color:var(--muted);font-size:.8rem">${stats.completed} / ${stats.goal} concluídos</span>
    </div>`;
  }

  function _bookCardHTML(book) {
    const pct      = _pct(book);
    const isDone   = book.status === 'done';
    const barColor = isDone ? 'var(--success)' : 'var(--primary)';
    const dateNote = isDone && book.completedAt
      ? `<span style="color:var(--muted);font-size:.72rem">concluído em ${_fmtDate(book.completedAt)}</span>`
      : '';

    const actionsHTML = isDone
      ? `<button class="bib-reopen-btn" onclick="bibReopenBook('${esc(book.id)}')">Reabrir</button>`
      : `<div class="bib-add-row" id="bib-add-row-${esc(book.id)}">
          <div class="wh-actions" style="margin-bottom:6px">
            ${habitConfig.presets.map(p =>
              `<button class="btn btn-ghost btn-sm wh-preset-btn" onclick="bibAddPages('${esc(book.id)}',${p})">+${p}</button>`
            ).join('')}
          </div>
          <div class="wh-custom-row">
            <input type="number" id="bib-pages-${esc(book.id)}" class="wh-custom-input"
              min="1" placeholder="ex: 15"
              onkeydown="if(event.key==='Enter'){bibAddPagesManual('${esc(book.id)}');event.preventDefault()}"/>
            <span class="wh-custom-unit">pág</span>
            <button class="btn btn-primary btn-sm" onclick="bibAddPagesManual('${esc(book.id)}')">Adicionar</button>
          </div>
        </div>`;

    return `<div class="bib-book-card${isDone ? ' bib-book-card--done' : ''}" id="bib-book-${esc(book.id)}">
      <div class="bib-book-head">
        <div class="bib-book-icon">${isDone ? '✅' : '📖'}</div>
        <div class="bib-book-info">
          <div class="bib-book-title">${esc(book.title)}</div>
          <div class="bib-book-meta">${book.pagesRead} / ${book.totalPages} pág · ${pct}% concluído ${dateNote}</div>
        </div>
        <div class="bib-book-actions">
          <button class="calv-action-btn" onclick="bibEditBook('${esc(book.id)}')">Editar</button>
          <button class="calv-action-btn calv-action-btn--del" onclick="bibRemoveBook('${esc(book.id)}')">Excluir</button>
        </div>
      </div>
      <div class="wh-progress-bar" style="margin:8px 0">
        <div class="wh-progress-fill" style="width:${pct}%;background:${barColor}"></div>
      </div>
      ${_editId === book.id ? _editFormHTML(book) : actionsHTML}
    </div>`;
  }

  function _addFormHTML() {
    if (!_addFormOpen) return '';
    return `<div class="bib-form" id="bib-add-form">
      <p class="bib-form-title">📖 Novo livro</p>
      <div class="field">
        <label class="lbl">Título</label>
        <input id="bib-form-title" type="text" class="calv-form-input"
          placeholder="ex: Dom Quixote" maxlength="80"
          onkeydown="if(event.key==='Enter'){bibSaveBook();event.preventDefault()}"/>
      </div>
      <div class="field">
        <label class="lbl">Total de páginas</label>
        <input id="bib-form-pages" type="number" class="calv-form-input"
          min="1" max="10000" placeholder="ex: 320"
          onkeydown="if(event.key==='Enter'){bibSaveBook();event.preventDefault()}"/>
      </div>
      <div class="bib-form-actions">
        <button class="btn btn-ghost btn-sm" onclick="bibCancelForm()">Cancelar</button>
        <button class="btn btn-primary btn-sm" onclick="bibSaveBook()">Salvar</button>
      </div>
    </div>`;
  }

  function _editFormHTML(book) {
    if (!_editId || _editId !== book.id) return '';
    return `<div class="bib-form" id="bib-edit-form-${esc(book.id)}">
      <p class="bib-form-title">✏️ Editar livro</p>
      <div class="field">
        <label class="lbl">Título</label>
        <input id="bib-edit-title-${esc(book.id)}" type="text" class="calv-form-input"
          value="${esc(book.title)}" maxlength="80"/>
      </div>
      <div class="field">
        <label class="lbl">Total de páginas</label>
        <input id="bib-edit-pages-${esc(book.id)}" type="number" class="calv-form-input"
          value="${book.totalPages}" min="1" max="10000"/>
      </div>
      <div class="bib-form-actions">
        <button class="btn btn-ghost btn-sm" onclick="bibCancelEdit()">Cancelar</button>
        <button class="btn btn-primary btn-sm" onclick="bibSaveEdit('${esc(book.id)}')">Salvar</button>
      </div>
    </div>`;
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  function render() {
    const el = document.getElementById('biblioteca-content');
    if (!el) return;

    const books   = bookUC.getBooks();
    const reading = books.filter(b => b.status === 'reading');
    const done    = books.filter(b => b.status === 'done');

    const readingHTML = reading.length > 0
      ? reading.map(_bookCardHTML).join('')
      : `<div class="bib-empty-section">Nenhum livro em leitura. Adicione um livro abaixo.</div>`;

    const doneHTML = done.length > 0
      ? done.map(_bookCardHTML).join('')
      : `<div class="bib-empty-section" style="font-size:.82rem">Nenhum livro concluído ainda.</div>`;

    el.innerHTML = `
      <div class="sched-header">
        <h2>📚 Biblioteca</h2>
      </div>
      <div class="bib-summary-row">
        ${_dailyCardHTML()}
        ${_annualCardHTML()}
      </div>

      <div class="bib-section">
        <div class="bib-section-head">📖 Lendo Agora</div>
        ${readingHTML}
      </div>

      <div class="bib-section">
        <div class="bib-section-head bib-section-head--done">✅ Concluídos (${done.length})</div>
        <details class="bib-done-details">
          <summary class="bib-done-summary">Ver livros concluídos</summary>
          <div class="bib-done-list">${doneHTML}</div>
        </details>
      </div>

      ${_addFormHTML()}

      <button class="btn btn-primary" style="margin-top:8px" onclick="bibOpenAddForm()">
        + Adicionar Livro
      </button>`;

    // Auto-focus on form if open
    if (_addFormOpen) {
      requestAnimationFrame(() => document.getElementById('bib-form-title')?.focus());
    }
  }

  // ── Public API ─────────────────────────────────────────────────────────────

  function showView() {
    const bv = document.getElementById('biblioteca-view');
    if (bv) bv.style.display = 'block';
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openAddForm() {
    _addFormOpen = true;
    _editId = null;
    render();
  }

  function cancelForm() {
    _addFormOpen = false;
    render();
  }

  function saveBook(title, totalPages) {
    const t = (title || '').trim();
    const p = parseInt(totalPages, 10);
    if (!t) return false;
    if (!p || p < 1) return false;
    bookUC.addBook({ title: t, totalPages: p });
    _addFormOpen = false;
    render();
    return true;
  }

  function openEditForm(id) {
    _editId = id;
    _addFormOpen = false;
    render();
  }

  function cancelEdit() {
    _editId = null;
    render();
  }

  function saveEdit(id, title, totalPages) {
    const t = (title || '').trim();
    const p = parseInt(totalPages, 10);
    if (t)   bookUC.editBook(id, { title: t });
    if (p > 0) bookUC.editBook(id, { totalPages: p });
    _editId = null;
    render();
  }

  function removeBook(id) {
    bookUC.removeBook(id);
    render();
  }

  function reopenBook(id) {
    bookUC.reopenBook(id);
    render();
  }

  function setAnnualGoal(n) {
    if (n > 0) {
      bookUC.setAnnualGoal(n);
      render();
    }
  }

  // ── Edição inline de metas ─────────────────────────────────────────────────

  function openDailySettings() {
    _dailyEditOpen  = true;
    _annualEditOpen = false;
    render();
    requestAnimationFrame(() => document.getElementById('bib-daily-goal')?.focus());
  }

  function closeDailySettings() {
    _dailyEditOpen = false;
    render();
  }

  function saveDailySettings(goal, enabled) {
    const n = parseInt(goal, 10);
    if (n > 0) habitUC.setGoal(n);
    habitUC.setEnabled(enabled);
    _dailyEditOpen = false;
    render();
  }

  function openAnnualEdit() {
    _annualEditOpen = true;
    _dailyEditOpen  = false;
    render();
    requestAnimationFrame(() => document.getElementById('bib-annual-goal')?.focus());
  }

  function closeAnnualEdit() {
    _annualEditOpen = false;
    render();
  }

  function saveAnnualGoal(n) {
    if (n > 0) bookUC.setAnnualGoal(n);
    _annualEditOpen = false;
    render();
  }

  return {
    render, showView,
    openAddForm, cancelForm, saveBook,
    openEditForm, cancelEdit, saveEdit,
    removeBook, reopenBook,
    setAnnualGoal,
    openDailySettings, closeDailySettings, saveDailySettings,
    openAnnualEdit, closeAnnualEdit, saveAnnualGoal,
  };
}
