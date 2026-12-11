import { esc, jsArg, fmtD }    from '../../../shared/utils.js';
import { calcTodayAmount }     from '../../../domain/services/habitStreakCalculator.js';
import { calcBookPct }         from '../../../domain/services/bookProgressCalculator.js';
import { filterBooks, sortBooks } from '../../../domain/services/bookFilter.js';
import { BOOK_STATUSES }       from '../../../domain/entities/book.js';
import { sortReviewsByPage, sortReviewsByDate } from '../../../domain/services/reviewValidator.js';
import { ANNUAL_BOOK_GOAL } from '../../../shared/constants.js';
import { goalPresetsHTML }  from './goalPresets.js';

const STATUS_META = {
  quero_ler:  { icon: '🔖', label: 'Quero ler' },
  reading:    { icon: '📖', label: 'Lendo' },
  done:       { icon: '✅', label: 'Concluído' },
  abandonado: { icon: '🚫', label: 'Abandonado' },
};

/**
 * Controller da tela completa de Biblioteca — estante visual estilo Skoob
 * (capas, busca, filtros, ordenação, grade/lista) integrada ao RPG existente.
 *
 * Todos os window.* handlers são registrados em main.js.
 * @param {{ bookUC, habitUC, habitConfig, reviewUC, readingHistoryUC }} _
 */
export function createReadingViewController({ bookUC, habitUC, habitConfig, reviewUC, readingHistoryUC }) {

  let _addFormOpen    = false;
  let _editId         = null;
  let _dailyEditOpen  = false;
  let _annualEditOpen = false;
  let _detailId        = null;
  let _query           = '';
  let _statusFilter    = 'all';
  let _sortBy          = 'title';
  let _viewMode        = 'grid'; // 'grid' | 'list'
  let _activeTab       = 'estante'; // 'estante' | 'resenhas'
  let _reviewFormOpen  = false;
  let _reviewEditId    = null;
  let _reviewSort      = 'date'; // 'date' | 'page'
  let _goalYear         = String(new Date().getFullYear());
  let _goalPickerOpen   = false;
  let _goalPickerQuery  = '';

  // ── Helpers ────────────────────────────────────────────────────────────────

  function _fmtDate(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    return d.toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' });
  }

  function _starsText(rating) {
    if (!rating) return '';
    return '★'.repeat(rating) + '☆'.repeat(5 - rating);
  }

  function _fmtDateTime(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
      + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  /** Markup de capa (imagem ou placeholder) — o caller define o wrapper/tamanho via CSS. */
  function _coverHTML(book) {
    const hasCover = !!book.coverUrl;
    return `
      <img class="bib-cover-img" src="${esc(book.coverUrl)}" alt="${esc(book.title)}"
        style="${hasCover ? '' : 'display:none'}"
        onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"/>
      <div class="bib-cover-placeholder" style="${hasCover ? 'display:none' : ''}">📖</div>`;
  }

  // ── HTML builders — resumo (meta diária/anual, inalterados) ─────────────────

  function _dailyCardHTML() {
    const today    = fmtD(new Date());
    const data     = habitUC.getData();
    const goal     = data.goalAmount;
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
        : `<span style="color:var(--muted)">${esc(amt)} / ${esc(goal)} ${habitConfig.unit}</span>`;

    if (_dailyEditOpen) {
      return `<div class="bib-summary-card">
        <div class="bib-summary-label">☀️ Meta Diária</div>
        <div class="bib-form" style="margin-top:8px;background:transparent;padding:0;border:none">
          <div class="field">
            <label class="lbl">Meta (${habitConfig.unit}/dia)</label>
            <input id="bib-daily-goal" type="number" class="calv-form-input"
              min="1" max="9999" value="${esc(goal)}"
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
      <div class="bib-summary-value">${esc(goal)} ${habitConfig.unit}/dia${enabled ? '' : ' <span style="color:var(--warn);font-size:.7rem">(desativado)</span>'}</div>
      <div class="wh-progress-bar" style="margin:8px 0 4px">
        <div class="wh-progress-fill" style="width:${Math.round(pct*100)}%;background:${barColor}"></div>
      </div>
      ${label}
      ${streak > 0 ? `<div style="margin-top:6px;font-size:.73rem;color:var(--muted)">🔥 ${esc(streak)} dias de ofensiva</div>` : ''}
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
            <label class="lbl" for="bib-annual-goal">Livros em ${stats.year}</label>
            <input id="bib-annual-goal" type="number" class="calv-form-input"
              min="${ANNUAL_BOOK_GOAL.min}" max="${ANNUAL_BOOK_GOAL.max}" step="1" inputmode="numeric" value="${esc(stats.goal)}"
              oninput="goalSync('bib-annual-goal')"
              onkeydown="if(event.key==='Enter'){bibSaveAnnualGoal();event.preventDefault()}"/>
          </div>
          ${goalPresetsHTML({ inputId: 'bib-annual-goal', presets: ANNUAL_BOOK_GOAL.presets, current: stats.goal, unit: ANNUAL_BOOK_GOAL.unit })}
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
        <button class="bib-annual-edit-btn" onclick="bibOpenAnnualEdit()" title="Editar meta" aria-label="Editar meta anual">✏️</button>
      </div>
      <div class="bib-summary-value">${esc(stats.goal)} ${stats.goal === 1 ? 'livro' : 'livros'} em ${stats.year}</div>
      <div class="wh-progress-bar" style="margin:8px 0 4px">
        <div class="wh-progress-fill" style="width:${Math.round(pct*100)}%;background:var(--success)"></div>
      </div>
      <span style="color:var(--muted);font-size:.8rem">${stats.completed} / ${esc(stats.goal)} concluídos</span>
      <div style="margin-top:4px;font-size:.68rem;color:var(--muted)">automático — qualquer livro concluído no ano</div>
    </div>`;
  }

  // ── Abas: Estante / Resenhas ──────────────────────────────────────────────

  function _tabsHTML() {
    return `<div class="bib-tabs">
      <button class="bib-tab-btn ${_activeTab === 'estante'  ? 'active' : ''}" onclick="bibSetTab('estante')">📚 Estante</button>
      <button class="bib-tab-btn ${_activeTab === 'meta'     ? 'active' : ''}" onclick="bibSetTab('meta')">🎯 Meta Anual</button>
      <button class="bib-tab-btn ${_activeTab === 'diario'   ? 'active' : ''}" onclick="bibSetTab('diario')">📊 Diário do Leitor</button>
      <button class="bib-tab-btn ${_activeTab === 'resenhas' ? 'active' : ''}" onclick="bibSetTab('resenhas')">📝 Resenhas</button>
    </div>`;
  }

  // ── Toolbar: busca, filtro, ordenação, grade/lista ──────────────────────────

  function _toolbarHTML() {
    return `<div class="bib-toolbar">
      <input class="bib-search-input" id="bib-search" type="text" placeholder="🔍 Buscar título ou autor..."
        value="${esc(_query)}" oninput="bibSearch(this.value)"/>
      <select class="bib-select" onchange="bibSetFilter(this.value)">
        <option value="all"        ${_statusFilter === 'all'        ? 'selected' : ''}>Todos</option>
        <option value="quero_ler"  ${_statusFilter === 'quero_ler'  ? 'selected' : ''}>Quero ler</option>
        <option value="reading"    ${_statusFilter === 'reading'    ? 'selected' : ''}>Lendo</option>
        <option value="done"       ${_statusFilter === 'done'       ? 'selected' : ''}>Concluídos</option>
        <option value="abandonado" ${_statusFilter === 'abandonado' ? 'selected' : ''}>Abandonados</option>
      </select>
      <select class="bib-select" onchange="bibSetSort(this.value)">
        <option value="title"    ${_sortBy === 'title'    ? 'selected' : ''}>Título A-Z</option>
        <option value="author"   ${_sortBy === 'author'   ? 'selected' : ''}>Autor A-Z</option>
        <option value="progress" ${_sortBy === 'progress' ? 'selected' : ''}>Progresso</option>
        <option value="recent"   ${_sortBy === 'recent'   ? 'selected' : ''}>Mais recentes</option>
      </select>
      <div class="bib-view-toggle">
        <button class="bib-view-toggle-btn ${_viewMode === 'grid' ? 'active' : ''}" onclick="bibSetViewMode('grid')" title="Grade">▦</button>
        <button class="bib-view-toggle-btn ${_viewMode === 'list' ? 'active' : ''}" onclick="bibSetViewMode('list')" title="Lista">☰</button>
      </div>
    </div>`;
  }

  // ── Cards da estante ─────────────────────────────────────────────────────────

  function _shelfCardHTML(book) {
    const pct  = calcBookPct(book);
    const meta = STATUS_META[book.status] || STATUS_META.reading;
    return `<div class="bib-shelf-card" role="button" tabindex="0" onclick="bibOpenDetail('${jsArg(book.id)}')">
      <div class="bib-cover-wrap">
        ${_coverHTML(book)}
        <div class="bib-cover-status" title="${esc(meta.label)}">${meta.icon}</div>
      </div>
      <div class="bib-shelf-title">${esc(book.title)}</div>
      <div class="bib-shelf-pct">${book.status === 'quero_ler' ? 'Na fila' : pct + '% lido'}</div>
      ${book.rating ? `<div class="bib-shelf-stars">${_starsText(book.rating)}</div>` : ''}
    </div>`;
  }

  function _listRowHTML(book) {
    const pct  = calcBookPct(book);
    const meta = STATUS_META[book.status] || STATUS_META.reading;
    const progressText = book.status === 'quero_ler'
      ? 'Na fila'
      : `${pct}% · ${esc(book.pagesRead)}/${esc(book.totalPages)} pág`;
    return `<div class="bib-list-row" role="button" tabindex="0" onclick="bibOpenDetail('${jsArg(book.id)}')">
      <div class="bib-list-cover">${_coverHTML(book)}</div>
      <div class="bib-list-info">
        <div class="bib-list-title">${meta.icon} ${esc(book.title)}</div>
        <div class="bib-list-meta">${book.author ? esc(book.author) + ' · ' : ''}${progressText}</div>
      </div>
      ${book.rating ? `<div class="bib-shelf-stars">${_starsText(book.rating)}</div>` : ''}
    </div>`;
  }

  function _gridOrListHTML(items) {
    if (items.length === 0) return `<div class="bib-empty-filtered">Nenhum livro encontrado.</div>`;
    return _viewMode === 'list'
      ? items.map(_listRowHTML).join('')
      : `<div class="bib-shelf-grid">${items.map(_shelfCardHTML).join('')}</div>`;
  }

  /** Modo padrão de navegação (sem busca/filtro ativo): agrupa por status. */
  function _sectionsHTML(books) {
    const groups = [
      { key: 'reading',    label: '📖 Lendo Agora',  collapsed: false },
      { key: 'quero_ler',  label: '🔖 Quero Ler',    collapsed: false },
      { key: 'done',       label: '✅ Concluídos',    collapsed: true  },
      { key: 'abandonado', label: '🚫 Abandonados',   collapsed: true  },
    ];
    const rendered = groups.map((g) => {
      const items = books.filter((b) => b.status === g.key);
      if (items.length === 0) return '';
      const body = _gridOrListHTML(items);
      if (!g.collapsed) {
        return `<div class="bib-section">
          <div class="bib-section-head">${g.label} (${items.length})</div>
          ${body}
        </div>`;
      }
      return `<div class="bib-section">
        <details class="bib-done-details">
          <summary class="bib-done-summary">${g.label} (${items.length})</summary>
          <div class="bib-done-list">${body}</div>
        </details>
      </div>`;
    }).join('');

    return rendered || `<div class="bib-empty-section">Nenhum livro na estante ainda. Adicione um livro abaixo.</div>`;
  }

  // ── Formulários de adicionar/editar ──────────────────────────────────────────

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
        <label class="lbl">Autor (opcional)</label>
        <input id="bib-form-author" type="text" class="calv-form-input"
          placeholder="ex: Cervantes" maxlength="80"/>
      </div>
      <div class="field">
        <label class="lbl">URL da capa (opcional)</label>
        <input id="bib-form-cover" type="text" class="calv-form-input" placeholder="https://..."/>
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
        <label class="lbl">Autor (opcional)</label>
        <input id="bib-edit-author-${esc(book.id)}" type="text" class="calv-form-input"
          value="${esc(book.author)}" maxlength="80"/>
      </div>
      <div class="field">
        <label class="lbl">URL da capa (opcional)</label>
        <input id="bib-edit-cover-${esc(book.id)}" type="text" class="calv-form-input"
          value="${esc(book.coverUrl)}" placeholder="https://..."/>
      </div>
      <div class="field">
        <label class="lbl">Total de páginas</label>
        <input id="bib-edit-pages-${esc(book.id)}" type="number" class="calv-form-input"
          value="${esc(book.totalPages)}" min="1" max="10000"/>
      </div>
      <div class="bib-form-actions">
        <button class="btn btn-ghost btn-sm" onclick="bibCancelEdit()">Cancelar</button>
        <button class="btn btn-primary btn-sm" onclick="bibSaveEdit('${jsArg(book.id)}')">Salvar</button>
      </div>
    </div>`;
  }

  // ── Estante da Meta Anual (Regra #14) ────────────────────────────────────

  function _goalShelfYearsOptions(selectedYear) {
    const years = new Set(bookUC.getGoalShelfYears());
    years.add(String(new Date().getFullYear()));
    years.add(selectedYear);
    return [...years].sort((a, b) => b - a)
      .map((y) => `<option value="${esc(y)}" ${y === selectedYear ? 'selected' : ''}>${esc(y)}</option>`)
      .join('');
  }

  function _goalShelfCardHTML(book, year) {
    const pct  = calcBookPct(book);
    const meta = STATUS_META[book.status] || STATUS_META.reading;
    return `<div class="bib-shelf-card bib-goal-card">
      <button class="bib-goal-remove-btn" onclick="bibRemoveFromGoalShelf('${jsArg(book.id)}','${jsArg(year)}')" title="Remover da seleção">✕</button>
      <div role="button" tabindex="0" onclick="bibOpenDetail('${jsArg(book.id)}')">
        <div class="bib-cover-wrap">
          ${_coverHTML(book)}
          <div class="bib-cover-status" title="${esc(meta.label)}">${meta.icon}</div>
        </div>
        <div class="bib-shelf-title">${esc(book.title)}</div>
        <div class="bib-shelf-pct">${book.status === 'quero_ler' ? 'Na fila' : pct + '% lido'}</div>
      </div>
    </div>`;
  }

  function _goalPickerHTML(candidates, year) {
    if (!_goalPickerOpen) {
      return `<button class="btn btn-ghost btn-sm" style="margin-top:12px" onclick="bibOpenGoalPicker()">+ Adicionar livro à meta</button>`;
    }
    const q = _goalPickerQuery.trim().toLowerCase();
    const filtered = q
      ? candidates.filter((b) => b.title.toLowerCase().includes(q) || (b.author || '').toLowerCase().includes(q))
      : candidates;

    return `<div class="bib-form bib-goal-picker" id="bib-goal-picker">
      <p class="bib-form-title">🎯 Adicionar à meta de ${esc(year)}</p>
      <input id="bib-goal-picker-search" type="text" class="calv-form-input"
        placeholder="Buscar na biblioteca..." value="${esc(_goalPickerQuery)}"
        oninput="bibSearchGoalPicker(this.value)"/>
      <div class="bib-goal-picker-list">
        ${filtered.length === 0
          ? `<p class="bib-review-empty">${candidates.length === 0 ? 'Todos os livros já estão nessa seleção.' : 'Nenhum livro encontrado.'}</p>`
          : filtered.map((b) => `
            <button type="button" class="bib-goal-picker-item" onclick="bibAddToGoalShelf('${jsArg(b.id)}','${jsArg(year)}')">
              <span>${esc(b.title)}</span>
              <span class="bib-goal-picker-add">+ adicionar</span>
            </button>`).join('')}
      </div>
      <div class="bib-form-actions">
        <button class="btn btn-ghost btn-sm" onclick="bibCloseGoalPicker()">Fechar</button>
      </div>
    </div>`;
  }

  function _goalShelfTabHTML() {
    const year       = _goalYear;
    const stats      = bookUC.getGoalShelfStats(year);
    const shelfBooks = bookUC.getGoalShelf(year);
    const pickedIds  = new Set(shelfBooks.map((b) => b.id));
    const candidates = bookUC.getBooks().filter((b) => !pickedIds.has(b.id));
    const pct        = stats.selected ? Math.round((stats.completed / stats.selected) * 100) : 0;

    return `<div class="bib-goal-shelf">
      <div class="bib-goal-shelf-head">
        <div>
          <h3 class="bib-goal-shelf-title">🎯 Seleção de ${esc(year)}</h3>
          <p class="bib-goal-shelf-sub">Livros escolhidos por você para a meta do ano — independente do indicador automático da Estante.</p>
        </div>
        <select class="bib-select" onchange="bibSetGoalYear(this.value)">
          ${_goalShelfYearsOptions(year)}
        </select>
      </div>

      <div class="bib-summary-card" style="margin-bottom:18px">
        <div class="bib-summary-label">📌 Progresso da seleção</div>
        <div class="bib-summary-value">${stats.completed} / ${stats.selected} selecionados concluídos</div>
        <div class="wh-progress-bar" style="margin-top:8px">
          <div class="wh-progress-fill" style="width:${pct}%;background:var(--success)"></div>
        </div>
      </div>

      ${shelfBooks.length === 0
        ? `<div class="bib-empty-section">Nenhum livro selecionado para ${esc(year)} ainda.</div>`
        : `<div class="bib-shelf-grid">${shelfBooks.map((b) => _goalShelfCardHTML(b, year)).join('')}</div>`}

      ${_goalPickerHTML(candidates, year)}
    </div>`;
  }

  // ── Diário do Leitor (Regra #15) ─────────────────────────────────────────

  function _fmtMonthLabel(yyyyMM) {
    const names = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    const [y, m] = yyyyMM.split('-');
    return esc(`${names[Number(m) - 1]}/${y}`);
  }

  function _fmtShortDate(yyyyMMdd) {
    const [, m, d] = yyyyMMdd.split('-');
    return esc(`${d}/${m}`);
  }

  function _readingHistoryTabHTML() {
    const daily   = readingHistoryUC.getDailyHistory();
    const monthly = readingHistoryUC.getMonthlyHistory();
    const avg     = readingHistoryUC.getAverageOnActiveDays();
    const yearStats = readingHistoryUC.getBooksCompletedThisYear();
    const recent  = readingHistoryUC.getRecentEntries(8);
    const bookById = Object.fromEntries(bookUC.getBooks().map((b) => [b.id, b]));

    const recentDaily = daily.slice(-30); // últimos dias COM registro, não dias de calendário
    const maxDaily    = Math.max(1, ...recentDaily.map((d) => d.amount));
    const maxMonthly  = Math.max(1, ...monthly.map((m) => m.amount));

    const emptyState = daily.length === 0
      ? `<div class="bib-empty-section">Nenhum registro de leitura ainda. Adicione páginas pela Estante ou pelo card "Leitura" para ver seu histórico aqui.</div>`
      : '';

    return `<div class="bib-diary">
      <p class="bib-diary-sub">Derivado dos registros reais de páginas lidas — sem estimativas. Considera apenas os dias em que você de fato registrou leitura.</p>

      <div class="bib-diary-stats-row">
        <div class="bib-summary-card">
          <div class="bib-summary-label">📅 Média nos dias em que leu</div>
          <div class="bib-summary-value">${daily.length ? Math.round(avg) + ' pág/dia' : '—'}</div>
          <span style="color:var(--muted);font-size:.78rem">${daily.length} dia(s) com registro, no total</span>
        </div>
        <div class="bib-summary-card">
          <div class="bib-summary-label">📚 Livros concluídos em ${yearStats.year}</div>
          <div class="bib-summary-value">${yearStats.completed} / ${esc(yearStats.goal)}</div>
          <span style="color:var(--muted);font-size:.78rem">mesmo dado do indicador automático da Estante</span>
        </div>
      </div>

      ${emptyState}
      ${daily.length === 0 ? '' : `
        <h4 class="bib-diary-section-title">Páginas por dia (últimos ${recentDaily.length} dia(s) com registro)</h4>
        <div class="bib-diary-bars">
          ${recentDaily.map((d) => `
            <div class="bib-diary-bar-col" title="${_fmtShortDate(d.date)}: ${esc(d.amount)} pág">
              <div class="bib-diary-bar" style="height:${Math.max(4, Math.round((d.amount / maxDaily) * 60))}px"></div>
            </div>`).join('')}
        </div>

        <h4 class="bib-diary-section-title">Páginas por mês</h4>
        <div class="bib-diary-month-list">
          ${monthly.map((m) => `
            <div class="bib-diary-month-row">
              <span class="bib-diary-month-label">${_fmtMonthLabel(m.month)}</span>
              <div class="bib-diary-month-bar-track">
                <div class="bib-diary-month-bar-fill" style="width:${Math.round((m.amount / maxMonthly) * 100)}%"></div>
              </div>
              <span class="bib-diary-month-amount">${esc(m.amount)} pág</span>
            </div>`).join('')}
        </div>

        <h4 class="bib-diary-section-title">Últimos registros</h4>
        <div class="bib-diary-entries">
          ${recent.map((l) => {
            const book = l.sourceBookId ? bookById[l.sourceBookId] : null;
            const bookLabel = book ? esc(book.title) : (l.sourceBookId ? '(livro removido)' : 'leitura geral');
            return `<div class="bib-diary-entry">
              <span class="bib-diary-entry-date">${_fmtShortDate(l.date)}</span>
              <span class="bib-diary-entry-amount">+${esc(l.amount)} pág</span>
              <span class="bib-diary-entry-book">${bookLabel}</span>
            </div>`;
          }).join('')}
        </div>`}
    </div>`;
  }

  // ── Resenhas ───────────────────────────────────────────────────────────────

  function _reviewAddFormHTML(book) {
    if (!_reviewFormOpen) {
      return `<button class="btn btn-ghost btn-sm bib-review-add-btn" onclick="bibOpenReviewForm()">+ Nova resenha</button>`;
    }
    return `<div class="bib-form bib-review-form" id="bib-review-add-form">
      <p class="bib-form-title">📝 Nova resenha</p>
      <div class="field">
        <label class="lbl">Texto</label>
        <textarea id="bib-review-text" class="calv-form-input" rows="3" maxlength="2000"
          placeholder="O que você achou?"></textarea>
      </div>
      <div class="field">
        <label class="lbl">Página (opcional, até ${esc(book.totalPages)})</label>
        <input id="bib-review-page" type="number" class="calv-form-input"
          min="1" max="${esc(book.totalPages)}" placeholder="em branco = resenha geral"/>
      </div>
      <div class="bib-form-actions">
        <button class="btn btn-ghost btn-sm" onclick="bibCancelReviewForm()">Cancelar</button>
        <button class="btn btn-primary btn-sm" onclick="bibSaveReview('${jsArg(book.id)}')">Salvar</button>
      </div>
    </div>`;
  }

  function _reviewEditFormHTML(review, book) {
    return `<div class="bib-form bib-review-form" id="bib-review-edit-form-${esc(review.id)}">
      <p class="bib-form-title">✏️ Editar resenha</p>
      <div class="field">
        <label class="lbl">Texto</label>
        <textarea id="bib-review-edit-text-${esc(review.id)}" class="calv-form-input" rows="3"
          maxlength="2000">${esc(review.text)}</textarea>
      </div>
      <div class="field">
        <label class="lbl">Página (opcional, até ${esc(book.totalPages)})</label>
        <input id="bib-review-edit-page-${esc(review.id)}" type="number" class="calv-form-input"
          min="1" max="${esc(book.totalPages)}" value="${esc(review.page ?? '')}"/>
      </div>
      <div class="bib-form-actions">
        <button class="btn btn-ghost btn-sm" onclick="bibCancelReviewEdit()">Cancelar</button>
        <button class="btn btn-primary btn-sm" onclick="bibSaveReviewEdit('${jsArg(review.id)}')">Salvar</button>
      </div>
    </div>`;
  }

  function _reviewItemHTML(review, book) {
    if (_reviewEditId === review.id) return _reviewEditFormHTML(review, book);
    return `<div class="bib-review-item">
      <div class="bib-review-item-head">
        ${review.page
          ? `<span class="bib-review-page-badge">pág. ${esc(review.page)}</span>`
          : `<span class="bib-review-page-badge bib-review-page-badge--general">geral</span>`}
        <span class="bib-review-date">${_fmtDateTime(review.createdAt)}${review.updatedAt !== review.createdAt ? ' · editado' : ''}</span>
      </div>
      <div class="bib-review-text">${esc(review.text)}</div>
      <div class="bib-review-actions">
        <button class="calv-action-btn" onclick="bibEditReview('${jsArg(review.id)}')">Editar</button>
        <button class="calv-action-btn calv-action-btn--del" onclick="bibRemoveReview('${jsArg(review.id)}')">Excluir</button>
      </div>
    </div>`;
  }

  function _reviewsSectionHTML(book) {
    const raw     = reviewUC.getReviewsForBook(book.id);
    const reviews = _reviewSort === 'page' ? sortReviewsByPage(raw) : sortReviewsByDate(raw);

    const listHTML = reviews.length === 0
      ? `<p class="bib-review-empty">Nenhuma resenha ainda.</p>`
      : reviews.map((r) => _reviewItemHTML(r, book)).join('');

    return `<div class="bib-reviews-block">
      <div class="bib-reviews-head">
        <span class="bib-reviews-title">📝 Resenhas (${reviews.length})</span>
        ${reviews.length > 1 ? `
          <select class="bib-select bib-select-sm" onchange="bibSetReviewSort(this.value)">
            <option value="date" ${_reviewSort === 'date' ? 'selected' : ''}>Mais recentes</option>
            <option value="page" ${_reviewSort === 'page' ? 'selected' : ''}>Por página</option>
          </select>` : ''}
      </div>
      ${listHTML}
      ${_reviewAddFormHTML(book)}
    </div>`;
  }

  /** Visão geral: todas as resenhas da biblioteca, mais recentes primeiro. */
  function _reviewsOverviewHTML() {
    const reviews = sortReviewsByDate(reviewUC.getReviews());
    if (reviews.length === 0) {
      return `<div class="bib-empty-section">Nenhuma resenha ainda. Abra um livro na Estante e escreva a primeira.</div>`;
    }
    const bookById = Object.fromEntries(bookUC.getBooks().map((b) => [b.id, b]));

    return `<div class="bib-reviews-overview">
      ${reviews.map((r) => {
        const book  = bookById[r.bookId];
        const title = book ? esc(book.title) : '(livro removido)';
        return `<div class="bib-review-card">
          <div class="bib-review-card-head">
            ${book
              ? `<button class="bib-review-book-link" onclick="bibOpenDetail('${jsArg(r.bookId)}')">${title}</button>`
              : `<span class="bib-review-book-link bib-review-book-link--gone">${title}</span>`}
            ${r.page ? `<span class="bib-review-page-badge">pág. ${esc(r.page)}</span>` : ''}
          </div>
          <div class="bib-review-text">${esc(r.text)}</div>
          <div class="bib-review-date">${_fmtDateTime(r.createdAt)}${r.updatedAt !== r.createdAt ? ' · editado' : ''}</div>
        </div>`;
      }).join('')}
    </div>`;
  }

  // ── Painel de detalhe do livro ────────────────────────────────────────────────

  function _starButtonsHTML(book) {
    const stars = [1, 2, 3, 4, 5].map((n) =>
      `<button class="bib-star-btn ${book.rating >= n ? 'filled' : ''}" onclick="bibSetRating('${jsArg(book.id)}',${n})" title="${n} estrela(s)">★</button>`
    ).join('');
    const clear = book.rating
      ? `<button class="bib-star-btn" style="margin-left:6px;font-size:.72rem;color:var(--muted)" onclick="bibSetRating('${jsArg(book.id)}',null)">limpar</button>`
      : '';
    return stars + clear;
  }

  function _detailHTML(book) {
    if (_editId === book.id) {
      return `<div class="bib-detail">
        <button class="bib-detail-back" onclick="bibCancelEdit()">← Voltar aos detalhes</button>
        ${_editFormHTML(book)}
      </div>`;
    }

    const pct    = calcBookPct(book);
    const isDone = book.status === 'done';
    const doneNote = isDone && book.completedAt
      ? `<p style="color:var(--success);font-weight:600;margin:10px 0 2px">✅ Concluído em ${_fmtDate(book.completedAt)}</p>`
      : '';

    return `<div class="bib-detail">
      <button class="bib-detail-back" onclick="bibCloseDetail()">← Voltar à estante</button>
      <div class="bib-detail-head">
        <div class="bib-detail-cover">${_coverHTML(book)}</div>
        <div>
          <div class="bib-detail-title">${esc(book.title)}</div>
          ${book.author ? `<div class="bib-detail-author">${esc(book.author)}</div>` : ''}
          <div class="bib-stars">${_starButtonsHTML(book)}</div>
        </div>
      </div>

      <div class="field">
        <label class="lbl">Status</label>
        <select class="calv-form-input" onchange="bibSetStatus('${jsArg(book.id)}', this.value)">
          ${BOOK_STATUSES.map((s) =>
            `<option value="${s}" ${book.status === s ? 'selected' : ''}>${STATUS_META[s].icon} ${STATUS_META[s].label}</option>`
          ).join('')}
        </select>
      </div>

      <div class="wh-progress-bar" style="margin:10px 0 4px">
        <div class="wh-progress-fill" style="width:${pct}%;background:${isDone ? 'var(--success)' : 'var(--primary)'}"></div>
      </div>
      <div class="bib-book-meta">${esc(book.pagesRead)} / ${esc(book.totalPages)} pág · ${pct}% concluído</div>
      ${doneNote}

      ${book.status === 'reading' ? `
        <div class="wh-actions" style="margin:12px 0 6px">
          ${habitConfig.presets.map((p) =>
            `<button class="btn btn-ghost btn-sm wh-preset-btn" onclick="bibAddPages('${jsArg(book.id)}',${p})">+${p}</button>`
          ).join('')}
        </div>
        <div class="wh-custom-row">
          <input type="number" id="bib-pages-${esc(book.id)}" class="wh-custom-input"
            min="1" max="${habitConfig.manualMax}" step="1" inputmode="numeric" placeholder="ex: 15"
            onkeydown="if(event.key==='Enter'){bibAddPagesManual('${jsArg(book.id)}');event.preventDefault()}"/>
          <span class="wh-custom-unit">pág</span>
          <button class="btn btn-primary btn-sm" onclick="bibAddPagesManual('${jsArg(book.id)}')">Adicionar</button>
        </div>` : (isDone ? '' : '<p class="bib-book-meta" style="margin:12px 0 6px">Para registrar páginas, mude o status para “Lendo”.</p>')}

      <div class="bib-form-actions" style="margin-top:16px">
        <button class="calv-action-btn" onclick="bibEditBook('${jsArg(book.id)}')">Editar</button>
        <button class="calv-action-btn calv-action-btn--del" onclick="bibRemoveBook('${jsArg(book.id)}')">Excluir</button>
      </div>

      <div class="bib-detail-divider"></div>
      ${_reviewsSectionHTML(book)}
    </div>`;
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  function render() {
    const el = document.getElementById('biblioteca-content');
    if (!el) return;

    const allBooks = bookUC.getBooks();

    if (_detailId) {
      const book = allBooks.find((b) => b.id === _detailId);
      if (book) {
        el.innerHTML = _detailHTML(book);
        return;
      }
      _detailId = null; // livro foi removido — volta pra estante
    }

    if (_activeTab === 'resenhas') {
      el.innerHTML = `
        <div class="sched-header"><h2>📚 Biblioteca</h2></div>
        ${_tabsHTML()}
        ${_reviewsOverviewHTML()}`;
      return;
    }

    if (_activeTab === 'meta') {
      el.innerHTML = `
        <div class="sched-header"><h2>📚 Biblioteca</h2></div>
        ${_tabsHTML()}
        ${_goalShelfTabHTML()}`;
      if (_goalPickerOpen) {
        requestAnimationFrame(() => document.getElementById('bib-goal-picker-search')?.focus());
      }
      return;
    }

    if (_activeTab === 'diario') {
      el.innerHTML = `
        <div class="sched-header"><h2>📚 Biblioteca</h2></div>
        ${_tabsHTML()}
        ${_readingHistoryTabHTML()}`;
      return;
    }

    const filtered = sortBooks(filterBooks(allBooks, { query: _query, status: _statusFilter }), _sortBy);
    const usingDefaultBrowse = _statusFilter === 'all' && !_query.trim();
    const bodyHTML = usingDefaultBrowse ? _sectionsHTML(filtered) : _gridOrListHTML(filtered);

    el.innerHTML = `
      <div class="sched-header"><h2>📚 Biblioteca</h2></div>
      ${_tabsHTML()}
      <div class="bib-summary-row">${_dailyCardHTML()}${_annualCardHTML()}</div>
      ${_toolbarHTML()}
      ${bodyHTML}
      ${_addFormHTML()}
      <button class="btn btn-primary" style="margin-top:8px" onclick="bibOpenAddForm()">
        + Adicionar Livro
      </button>`;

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

  function openAddForm() { _addFormOpen = true; _editId = null; render(); }
  function cancelForm()  { _addFormOpen = false; render(); }

  /**
   * @returns {true|false|null} false = campos inválidos; null = a gravação
   *   falhou (AUD-06) e o formulário continua aberto com o que foi digitado.
   */
  function saveBook(title, totalPages, author, coverUrl) {
    const t = (title || '').trim();
    const p = parseInt(totalPages, 10);
    if (!t) return false;
    if (!p || p < 1) return false;
    if (!bookUC.addBook({ title: t, totalPages: p, author: author || '', coverUrl: coverUrl || '' })) return null;
    _addFormOpen = false;
    render();
    return true;
  }

  function openEditForm(id) { _editId = id; _addFormOpen = false; render(); }
  function cancelEdit()     { _editId = null; render(); }

  function saveEdit(id, title, totalPages, author, coverUrl) {
    const t = (title || '').trim();
    const p = parseInt(totalPages, 10);
    const fields = { author: author || '', coverUrl: coverUrl || '' };
    if (t) fields.title = t;
    if (p > 0) fields.totalPages = p;
    bookUC.editBook(id, fields);
    _editId = null;
    render();
  }

  function removeBook(id) {
    bookUC.removeBook(id);
    if (_detailId === id) _detailId = null;
    render();
  }

  function reopenBook(id) { bookUC.reopenBook(id); render(); }
  function setAnnualGoal(n) { if (n > 0) { bookUC.setAnnualGoal(n); render(); } }

  // ── Busca, filtro, ordenação, grade/lista ─────────────────────────────────

  function setQuery(q) {
    _query = q || '';
    render();
    // Mantém o foco/caret no campo de busca após o re-render completo.
    const input = document.getElementById('bib-search');
    if (input) {
      input.focus();
      const len = input.value.length;
      input.setSelectionRange(len, len);
    }
  }
  function setStatusFilter(s) { _statusFilter = s; render(); }
  function setSortBy(s)       { _sortBy = s; render(); }
  function setViewMode(m)     { _viewMode = m; render(); }

  // ── Painel de detalhe ────────────────────────────────────────────────────

  function openDetail(id) {
    _detailId = id;
    _editId = null;
    _addFormOpen = false;
    // Evita que um formulário de meta deixado aberto reapareça sozinho ao
    // voltar da tela de detalhe.
    _dailyEditOpen = false;
    _annualEditOpen = false;
    // Evita carregar formulário de resenha de um livro pro outro.
    _reviewFormOpen = false;
    _reviewEditId = null;
    render();
  }
  function closeDetail()   { _detailId = null; render(); }

  function setTab(tab) { _activeTab = tab; _detailId = null; render(); }

  // ── Estante da Meta Anual ─────────────────────────────────────────────────

  function setGoalYear(year) { _goalYear = year; _goalPickerOpen = false; render(); }

  function openGoalPicker() {
    _goalPickerOpen = true;
    _goalPickerQuery = '';
    render();
    requestAnimationFrame(() => document.getElementById('bib-goal-picker-search')?.focus());
  }
  function closeGoalPicker() { _goalPickerOpen = false; render(); }

  function searchGoalPicker(q) {
    _goalPickerQuery = q || '';
    render();
    const input = document.getElementById('bib-goal-picker-search');
    if (input) {
      input.focus();
      const len = input.value.length;
      input.setSelectionRange(len, len);
    }
  }

  function addToGoalShelf(bookId, year) {
    bookUC.addToGoalShelf(bookId, year);
    render();
  }
  function removeFromGoalShelf(bookId, year) {
    bookUC.removeFromGoalShelf(bookId, year);
    render();
  }

  // ── Resenhas ───────────────────────────────────────────────────────────────

  function openReviewForm()   { _reviewFormOpen = true; _reviewEditId = null; render(); }
  function cancelReviewForm() { _reviewFormOpen = false; render(); }

  function saveReview(bookId, text, page) {
    const result = reviewUC.addReview({ bookId, text, page });
    if (result.success) {
      _reviewFormOpen = false;
      render();
    }
    return result;
  }

  function openReviewEdit(id) { _reviewEditId = id; _reviewFormOpen = false; render(); }
  function cancelReviewEdit() { _reviewEditId = null; render(); }

  function saveReviewEdit(id, text, page) {
    const result = reviewUC.editReview(id, { text, page });
    if (result.success) {
      _reviewEditId = null;
      render();
    }
    return result;
  }

  function removeReview(id) { reviewUC.removeReview(id); render(); }
  function setReviewSort(sort) { _reviewSort = sort; render(); }

  // ── Edição inline de metas ─────────────────────────────────────────────────

  function openDailySettings() {
    _dailyEditOpen  = true;
    _annualEditOpen = false;
    render();
    requestAnimationFrame(() => document.getElementById('bib-daily-goal')?.focus());
  }
  function closeDailySettings() { _dailyEditOpen = false; render(); }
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
  function closeAnnualEdit() { _annualEditOpen = false; render(); }
  function saveAnnualGoal(n) {
    if (n > 0 && !bookUC.setAnnualGoal(n)) return;   // não gravou: o aviso já apareceu e o formulário fica aberto
    _annualEditOpen = false;
    render();
  }

  return {
    render, showView,
    openAddForm, cancelForm, saveBook,
    openEditForm, cancelEdit, saveEdit,
    removeBook, reopenBook,
    setAnnualGoal,
    openDetail, closeDetail, setTab,
    setQuery, setStatusFilter, setSortBy, setViewMode,
    openDailySettings, closeDailySettings, saveDailySettings,
    openAnnualEdit, closeAnnualEdit, saveAnnualGoal,
    openReviewForm, cancelReviewForm, saveReview,
    openReviewEdit, cancelReviewEdit, saveReviewEdit,
    removeReview, setReviewSort,
    setGoalYear, openGoalPicker, closeGoalPicker, searchGoalPicker,
    addToGoalShelf, removeFromGoalShelf,
  };
}
