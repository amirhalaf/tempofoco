import { esc, jsArg } from '../../../shared/utils.js';

/**
 * Controller de Evolução (Regra #19) — Musculação, Etapa 3.
 * Mesmo padrão de workoutSessionController.js: não é dono de view/DOM,
 * expõe `renderBody()` (retorna HTML) pra ser embutido na aba "Evolução"
 * por workoutPlanController. Gráfico reaproveita o mesmo padrão de barras
 * CSS já usado no Diário do Leitor — sem biblioteca nova.
 * @param {{ progressUC, onChange }} _
 */
export function createWorkoutProgressController({ progressUC, onChange }) {

  let _selectedExerciseId = null;
  let _compareA = null;
  let _compareB = null;

  function _notifyChange() {
    if (typeof onChange === 'function') onChange();
  }

  function _fmtDate(isoStr) {
    if (!isoStr) return '';
    return new Date(isoStr).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  /** dd/mm — pra caber em .bib-diary-entry-date (largura fixa de 40px, mesma classe do Diário do Leitor). */
  function _fmtShortDate(isoStr) {
    if (!isoStr) return '';
    return new Date(isoStr).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  }

  function _unitLabel(unit) {
    return unit && String(unit).trim() ? unit : '—';
  }

  function _signed(n) {
    return (n >= 0 ? '+' : '') + n;
  }

  // ── Lista de exercícios com histórico ────────────────────────────────────

  function _exerciseListHTML() {
    const exercises = progressUC.getExercisesWithHistory();
    if (exercises.length === 0) {
      return `<div class="bib-empty-section">Nenhum treino finalizado ainda. Finalize um treino na aba "Treino" pra ver sua evolução aqui.</div>`;
    }
    return `<div class="msc-picker-list">
      ${exercises.map((e) => `<div class="msc-picker-item">
        <button type="button" class="msc-picker-item-info" onclick="mscSelectProgressExercise('${jsArg(e.exerciseId)}')">
          <span class="msc-picker-item-name">${esc(e.name)}</span>
          ${e.archived ? ' <span class="msc-archived-badge">📦 arquivado</span>' : ''}
          ${e.deleted ? ' <span class="msc-archived-badge">removido do catálogo</span>' : ''}
        </button>
      </div>`).join('')}
    </div>`;
  }

  // ── Estatísticas de um exercício ─────────────────────────────────────────

  function _loadChartHTML(unit, series) {
    const max = Math.max(1, ...series.map((p) => p.maxLoad));
    return `<h4 class="bib-diary-section-title">Carga máxima por sessão (${esc(_unitLabel(unit))})</h4>
      <div class="bib-diary-bars">
        ${series.map((p) => `<div class="bib-diary-bar-col" title="${_fmtDate(p.date)}: ${p.maxLoad}${esc(_unitLabel(unit))}">
          <div class="bib-diary-bar" style="height:${Math.max(4, Math.round((p.maxLoad / max) * 60))}px"></div>
        </div>`).join('')}
      </div>`;
  }

  function _compareReasonLabel(reason) {
    if (reason === 'exercise_not_in_session')  return 'o exercício não aparece em uma das sessões';
    if (reason === 'no_valid_sets')            return 'uma das sessões não tem séries válidas registradas';
    if (reason === 'no_load_data')             return 'uma das sessões não tem carga registrada';
    if (reason === 'incompatible_units')       return 'as sessões usam unidades de carga diferentes — não dá pra somar/comparar';
    if (reason === 'session_not_found')        return 'sessão não encontrada';
    if (reason === 'session_not_finalized')    return 'uma das sessões não está finalizada';
    return 'dados insuficientes';
  }

  function _comparisonResultHTML(exerciseId) {
    const result = progressUC.compareTwoSessions(_compareA, _compareB, exerciseId);
    if (!result.comparable) {
      return `<div class="bib-empty-section">Não é possível comparar: ${_compareReasonLabel(result.reason)}</div>`;
    }
    const loadSection = result.load.comparable
      ? `<div class="msc-plan-card-meta">Carga máxima: ${result.load.maxA}${esc(_unitLabel(result.load.unit))} → ${result.load.maxB}${esc(_unitLabel(result.load.unit))} (${_signed(result.load.deltaMax)})</div>
         <div class="msc-plan-card-meta">Volume: ${result.load.volumeA} → ${result.load.volumeB} (${_signed(result.load.deltaVolume)})</div>`
      : `<div class="msc-plan-card-meta">Carga/volume não comparável: ${_compareReasonLabel(result.load.reason)}</div>`;

    return `<div class="msc-session-entry">
      <div class="msc-plan-card-meta">Repetições: ${result.reps.a} → ${result.reps.b} (${_signed(result.reps.delta)})</div>
      <div class="msc-plan-card-meta">Séries: ${result.sets.a} → ${result.sets.b} (${_signed(result.sets.delta)})</div>
      ${loadSection}
    </div>`;
  }

  function _compareSectionHTML(exerciseId, sessionsForCompare) {
    if (sessionsForCompare.length < 2) return '';
    const options = (selected) => sessionsForCompare.map((s) =>
      `<option value="${esc(s.sessionId)}" ${selected === s.sessionId ? 'selected' : ''}>${_fmtDate(s.date)}</option>`
    ).join('');

    return `<h4 class="bib-diary-section-title">Comparar sessões</h4>
      <div class="msc-picker-filters">
        <select class="bib-select" onchange="mscSetCompareA(this.value)">
          <option value="">Sessão A...</option>${options(_compareA)}
        </select>
        <select class="bib-select" onchange="mscSetCompareB(this.value)">
          <option value="">Sessão B...</option>${options(_compareB)}
        </select>
      </div>
      ${_compareA && _compareB ? _comparisonResultHTML(exerciseId) : ''}`;
  }

  function _statsHTML(exerciseId) {
    const exercises = progressUC.getExercisesWithHistory();
    const exercise  = exercises.find((e) => e.exerciseId === exerciseId);
    const stats     = progressUC.getExerciseStats(exerciseId);

    if (!exercise || stats.sessionCount === 0) {
      return `<button class="bib-detail-back" onclick="mscBackToProgressList()">← Voltar</button>
        <div class="bib-empty-section">Nenhum treino finalizado com esse exercício ainda.</div>`;
    }

    const lastLoadCard = `<div class="bib-summary-card">
      <div class="bib-summary-label">📌 Última carga</div>
      <div class="bib-summary-value">${stats.lastLoad ? `${stats.lastLoad.load}${esc(_unitLabel(stats.lastLoad.loadUnit))} — ${_fmtDate(stats.lastLoad.date)}` : '—'}</div>
    </div>`;

    const maxLoadEntries = Object.entries(stats.maxLoadByUnit);
    const maxLoadCard = `<div class="bib-summary-card">
      <div class="bib-summary-label">🏆 Maior carga</div>
      ${maxLoadEntries.length === 0
        ? `<div class="bib-summary-value">—</div>`
        : maxLoadEntries.map(([unit, info]) => `<div class="bib-summary-value">${info.load}${esc(_unitLabel(unit))} <span style="color:var(--muted);font-weight:400;font-size:.75rem">— ${_fmtDate(info.date)}</span></div>`).join('')}
    </div>`;

    const activeNote = stats.hasActiveEdit
      ? `<p class="bib-diary-sub">⚠️ Há uma sessão em edição com esse exercício — ela não entra nessas estatísticas até ser finalizada.</p>`
      : '';

    const charts = Object.entries(stats.loadHistoryByUnit)
      .map(([unit, series]) => _loadChartHTML(unit, series)).join('');

    const noLoadNote = Object.keys(stats.loadHistoryByUnit).length === 0
      ? `<p class="bib-diary-sub">Esse exercício ainda não tem carga registrada — evolução aqui é medida por repetições e séries.</p>`
      : '';

    const recentEntries = stats.volumeHistory.slice(-10).reverse();

    return `<button class="bib-detail-back" onclick="mscBackToProgressList()">← Voltar</button>
      <div class="msc-session-head">
        <span class="msc-plan-card-title">${esc(exercise.name)}</span>
        <span class="msc-plan-card-meta">${stats.sessionCount} sessão(ões) finalizada(s)</span>
      </div>
      ${activeNote}
      <div class="bib-summary-row">${lastLoadCard}${maxLoadCard}</div>
      ${noLoadNote}
      ${charts}

      <h4 class="bib-diary-section-title">Histórico recente</h4>
      <div class="bib-diary-entries">
        ${recentEntries.map((h) => {
          const unitParts = Object.entries(h.volumeByUnit).map(([u, v]) => `${v}${esc(_unitLabel(u))}`).join(', ');
          return `<div class="bib-diary-entry">
            <span class="bib-diary-entry-date">${_fmtShortDate(h.date)}</span>
            <span class="bib-diary-entry-amount">${h.totalSets} série(s) · ${h.totalReps} reps</span>
            <span class="bib-diary-entry-book">${unitParts ? 'volume: ' + unitParts : 'sem carga'}</span>
          </div>`;
        }).join('')}
      </div>

      ${_compareSectionHTML(exerciseId, stats.volumeHistory)}`;
  }

  // ── Render ────────────────────────────────────────────────────────────────

  /** Retorna o HTML da aba "Evolução" — nunca escreve no DOM. */
  function renderBody() {
    return _selectedExerciseId ? _statsHTML(_selectedExerciseId) : _exerciseListHTML();
  }

  // ── Public API ────────────────────────────────────────────────────────────

  function selectExercise(exerciseId) {
    _selectedExerciseId = exerciseId;
    _compareA = null;
    _compareB = null;
    _notifyChange();
  }

  function backToList() {
    _selectedExerciseId = null;
    _compareA = null;
    _compareB = null;
    _notifyChange();
  }

  function setCompareA(sessionId) { _compareA = sessionId || null; _notifyChange(); }
  function setCompareB(sessionId) { _compareB = sessionId || null; _notifyChange(); }

  return { renderBody, selectExercise, backToList, setCompareA, setCompareB };
}
