import { calcMedia, calcStatus, calcFalta } from '../../../domain/services/subjectNoteAnalyzer.js';
import { esc } from '../../../shared/utils.js';

/**
 * @param {{ getState, useCases: { subjectNoteUC } }} ctx
 */
export function createSubjectNoteRenderer({ getState, useCases: { subjectNoteUC } }) {
  const view = document.getElementById('notas-view');

  function showView() {
    document.getElementById('wizard').classList.add('hidden');
    document.getElementById('sched-view').style.display  = 'none';
    const calEl = document.getElementById('calendar-view');
    if (calEl) calEl.style.display = 'none';
    view.style.display = 'block';
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function hideView() {
    view.style.display = 'none';
  }

  function _statusInfo(status) {
    if (status === 'aprovado')    return { label: 'Aprovado',    cls: 'sn-aprovado' };
    if (status === 'recuperacao') return { label: 'Recuperação', cls: 'sn-recuperacao' };
    if (status === 'reprovado')   return { label: 'Reprovado',   cls: 'sn-reprovado' };
    return null;
  }

  function _modeDesc(mode) {
    return mode === 'soma'
      ? 'Soma direta das notas (N1 + N2 + N3)'
      : 'Divide a soma pelo número de notas preenchidas';
  }

  function _liveSummaryHTML(n1, n2, n3, max, minAvg, mode) {
    const media  = calcMedia({ n1, n2, n3 }, mode);
    const status = calcStatus(media, minAvg);
    const info   = _statusInfo(status);
    const label  = mode === 'soma' ? 'Total' : 'Média';
    const txt    = media !== null ? media.toFixed(2) : '—';
    const badge  = info ? `<span class="sn-badge ${info.cls}">${info.label}</span>` : '';
    const falta  = media !== null && status !== 'aprovado'
      ? `<span class="sn-falta">Faltam <strong>${calcFalta(media, minAvg)}</strong> pontos</span>`
      : '';
    return `<span>${label}: <strong>${txt}</strong> / ${esc(String(max))}</span>${badge}${falta}`;
  }

  function _noteCard(task, note) {
    const mode   = note.mode || 'media';
    const media  = calcMedia(note, mode);
    const status = calcStatus(media, note.minAvg);
    const info   = _statusInfo(status);
    const label  = mode === 'soma' ? 'Total' : 'Média';

    const headerBadge = info ? `<span class="sn-badge ${info.cls}">${info.label}</span>` : '';
    const mediaTxt    = media !== null ? media.toFixed(2) : '—';
    const val         = (v) => (v !== null && v !== undefined) ? v : '';

    const histRows = note.history.length
      ? note.history.slice().reverse().map(h => {
          const hMode = h.mode || 'media';
          const hm    = calcMedia({ n1: h.n1, n2: h.n2, n3: h.n3 }, hMode);
          const hLabel = hMode === 'soma' ? 'Σ' : 'x̄';
          return `<tr>
            <td>${esc(h.savedAt || '—')}</td>
            <td>${h.n1 ?? '—'}</td>
            <td>${h.n2 ?? '—'}</td>
            <td>${h.n3 ?? '—'}</td>
            <td>${hm !== null ? hm.toFixed(2) : '—'} <span class="sn-mode-hist">${hLabel}</span></td>
          </tr>`;
        }).join('')
      : `<tr><td colspan="5" class="sn-hist-empty">Nenhum histórico ainda</td></tr>`;

    return `
    <div class="card sn-card" id="sn-card-${task.id}" data-subject="${esc(task.name)}">
      <div class="sn-card-header">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <span class="sn-subject-dot" style="background:${task.color || 'var(--primary)'}"></span>
          <span class="sn-subject-name">${esc(task.name)}</span>
          ${headerBadge}
        </div>
        <span class="sn-media-big">${label}: <strong>${mediaTxt}</strong> / ${note.max}</span>
      </div>

      <div class="sn-inputs">
        <div class="field">
          <label class="lbl">Nota 1</label>
          <input type="number" class="sn-n1" min="0" max="${note.max}" step="0.1"
            value="${val(note.n1)}" placeholder="—"
            oninput="window._snUpdate('${task.id}')"/>
        </div>
        <div class="field">
          <label class="lbl">Nota 2</label>
          <input type="number" class="sn-n2" min="0" max="${note.max}" step="0.1"
            value="${val(note.n2)}" placeholder="—"
            oninput="window._snUpdate('${task.id}')"/>
        </div>
        <div class="field">
          <label class="lbl">Nota 3</label>
          <input type="number" class="sn-n3" min="0" max="${note.max}" step="0.1"
            value="${val(note.n3)}" placeholder="—"
            oninput="window._snUpdate('${task.id}')"/>
        </div>
        <div class="field">
          <label class="lbl">Nota Máx.</label>
          <input type="number" class="sn-max" min="1" step="0.5"
            value="${note.max}"
            oninput="window._snUpdate('${task.id}')"/>
        </div>
        <div class="field">
          <label class="lbl">Mínimo p/ aprovação</label>
          <input type="number" class="sn-min" min="0" step="0.1"
            value="${note.minAvg}"
            oninput="window._snUpdate('${task.id}')"/>
        </div>
      </div>

      <div class="sn-mode-row">
        <span class="sn-mode-label">Cálculo:</span>
        <div class="sn-mode-toggle">
          <button type="button" class="sn-mode-btn${mode === 'media' ? ' active' : ''}"
            data-mode="media" onclick="window._snToggleMode('${task.id}', 'media')">Média</button>
          <button type="button" class="sn-mode-btn${mode === 'soma' ? ' active' : ''}"
            data-mode="soma" onclick="window._snToggleMode('${task.id}', 'soma')">Soma</button>
        </div>
        <span class="sn-mode-desc" id="sn-mode-desc-${task.id}">${_modeDesc(mode)}</span>
      </div>

      <div class="sn-live" id="sn-live-${task.id}">
        ${_liveSummaryHTML(note.n1, note.n2, note.n3, note.max, note.minAvg, mode)}
      </div>

      <button class="btn btn-primary btn-sm" style="margin-top:12px"
        onclick="saveSubjectNote('${task.id}')">💾 Salvar notas</button>

      <details class="sn-history">
        <summary>Histórico de alterações (${note.history.length})</summary>
        <table class="sn-hist-table">
          <thead><tr><th>Data</th><th>N1</th><th>N2</th><th>N3</th><th>Resultado</th></tr></thead>
          <tbody>${histRows}</tbody>
        </table>
      </details>
    </div>`;
  }

  function render() {
    const state    = getState();
    const tasks    = state.tasks || [];
    const noteMap  = {};
    (state.subjectNotes || []).forEach(n => { noteMap[n.subject] = n; });

    const container = view.querySelector('#sn-list');
    if (!tasks.length) {
      container.innerHTML = '<p style="color:var(--muted);padding:8px 0">Nenhuma matéria cadastrada. Adicione tarefas no passo 1.</p>';
      return;
    }

    container.innerHTML = tasks.map(task => {
      const saved = noteMap[task.name];
      const defaultMax = 10;
      const note = saved || { n1: null, n2: null, n3: null, max: defaultMax, minAvg: +(defaultMax * 0.7).toFixed(2), mode: 'media', history: [] };
      if (note.minAvg === undefined) note.minAvg = +(note.max * 0.7).toFixed(2);
      if (note.mode   === undefined) note.mode   = 'media';
      return _noteCard(task, note);
    }).join('');
  }

  function onInputChange(taskId) {
    const card = document.getElementById(`sn-card-${taskId}`);
    if (!card) return;
    const p      = (cls) => { const v = parseFloat(card.querySelector(cls).value); return isNaN(v) ? null : v; };
    const max    = parseFloat(card.querySelector('.sn-max').value) || 10;
    const minAvg = parseFloat(card.querySelector('.sn-min').value) || +(max * 0.7).toFixed(2);
    const mode   = card.querySelector('.sn-mode-btn.active')?.dataset.mode || 'media';
    const el     = document.getElementById(`sn-live-${taskId}`);
    if (el) el.innerHTML = _liveSummaryHTML(p('.sn-n1'), p('.sn-n2'), p('.sn-n3'), max, minAvg, mode);
  }

  function toggleMode(taskId, mode) {
    const card = document.getElementById(`sn-card-${taskId}`);
    if (!card) return;
    card.querySelectorAll('.sn-mode-btn').forEach(b => b.classList.remove('active'));
    card.querySelector(`.sn-mode-btn[data-mode="${mode}"]`).classList.add('active');
    const desc = document.getElementById(`sn-mode-desc-${taskId}`);
    if (desc) desc.textContent = _modeDesc(mode);
    onInputChange(taskId);
  }

  return { showView, hideView, render, onInputChange, toggleMode };
}
