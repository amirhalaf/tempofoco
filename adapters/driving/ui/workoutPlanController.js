import { esc, jsArg }     from '../../../shared/utils.js';
import { MUSCLE_GROUPS }  from '../../../shared/constants.js';
import { filterExercises } from '../../../domain/services/exerciseCatalogFilter.js';

/**
 * Controller da Musculação — dono do shell de 3 abas (Fichas / Treino /
 * Evolução). Fichas e Catálogo são tratados aqui (Etapa 1); o conteúdo das
 * abas "Treino" (Etapa 2) e "Evolução" (Etapa 3) é delegado a
 * `sessionVC.renderBody()`/`progressVC.renderBody()` — nenhum dos dois
 * controllers escreve no DOM, só devolvem HTML, mantendo a separação entre
 * fichas/execução/evolução sem duplicar a marcação das 3 abas em cada um
 * dos três arquivos.
 *
 * Todos os window.* handlers são registrados em main.js.
 * @param {{ planUC, exerciseUC, sessionVC?, progressVC? }} _
 */
export function createWorkoutPlanController({ planUC, exerciseUC, sessionVC, progressVC }) {

  let _activeTab = 'fichas'; // 'fichas' | 'treino' | 'evolucao'

  // Editor de ficha (criar ou editar — _editPlanId null = criando uma nova)
  let _editorOpen     = false;
  let _editPlanId     = null;
  let _draftName      = '';
  let _draftExercises = []; // [{ exerciseId, targetSets, targetReps, targetLoad, targetLoadUnit }]

  // Seletor de exercício (catálogo + cadastro manual)
  let _pickerOpen         = false;
  let _pickerQuery        = '';
  let _pickerMuscleGroup  = 'all';
  let _pickerShowArchived = false;
  let _manualFormOpen     = false;

  // ── Helpers ────────────────────────────────────────────────────────────────

  /** Resolve um exercício pelo id, incluindo arquivados — uma ficha pode referenciar um. */
  function _resolveExercise(exerciseId) {
    return exerciseUC.getCatalog({ includeArchived: true }).find((e) => e.id === exerciseId) || null;
  }

  /** Lê os inputs da DOM do editor pro estado em memória, sem perder edições em outras linhas. */
  function _syncDraftFromDOM() {
    const nameEl = document.getElementById('msc-plan-name');
    if (nameEl) _draftName = nameEl.value;

    _draftExercises = _draftExercises.map((ex, i) => {
      const setsEl = document.getElementById(`msc-ex-sets-${i}`);
      const repsEl = document.getElementById(`msc-ex-reps-${i}`);
      const loadEl = document.getElementById(`msc-ex-load-${i}`);
      const unitEl = document.getElementById(`msc-ex-loadunit-${i}`);
      const sets = setsEl ? parseInt(setsEl.value, 10) : NaN;
      const reps = repsEl ? parseInt(repsEl.value, 10) : NaN;
      const loadRaw = loadEl ? loadEl.value : undefined;
      return {
        ...ex,
        targetSets: Number.isInteger(sets) && sets > 0 ? sets : ex.targetSets,
        targetReps: Number.isInteger(reps) && reps > 0 ? reps : ex.targetReps,
        targetLoad: loadRaw === undefined || loadRaw === ''
          ? null
          : (Number.isFinite(parseFloat(loadRaw)) ? parseFloat(loadRaw) : ex.targetLoad),
        targetLoadUnit: unitEl ? (unitEl.value.trim() || null) : ex.targetLoadUnit,
      };
    });
  }

  // ── Abas ──────────────────────────────────────────────────────────────────

  function _tabsHTML() {
    return `<div class="bib-tabs">
      <button class="bib-tab-btn ${_activeTab === 'fichas'    ? 'active' : ''}" onclick="mscSetTab('fichas')">🗂️ Fichas</button>
      <button class="bib-tab-btn ${_activeTab === 'treino'    ? 'active' : ''}" onclick="mscSetTab('treino')">🏋️ Treino</button>
      <button class="bib-tab-btn ${_activeTab === 'evolucao'  ? 'active' : ''}" onclick="mscSetTab('evolucao')">📈 Evolução</button>
    </div>`;
  }

  function _placeholderHTML(label) {
    return `<div class="bib-empty-section">${label} — disponível em uma próxima etapa.</div>`;
  }

  // ── Lista de fichas ───────────────────────────────────────────────────────

  function _planCardHTML(plan) {
    const exNames = plan.exercises
      .map((pe) => _resolveExercise(pe.exerciseId)?.name || '(exercício removido)')
      .join(', ');
    return `<div class="msc-plan-card">
      <div class="msc-plan-card-head">
        <span class="msc-plan-card-title">🏋️ ${esc(plan.name)}</span>
        <div class="msc-plan-card-actions">
          <button class="calv-action-btn" onclick="mscOpenEditForm('${jsArg(plan.id)}')">✏️</button>
          <button class="calv-action-btn calv-action-btn--del" onclick="mscRemovePlan('${jsArg(plan.id)}')">🗑️</button>
        </div>
      </div>
      <div class="msc-plan-card-meta">${plan.exercises.length} exercício(s)${exNames ? ' · ' + esc(exNames) : ''}</div>
    </div>`;
  }

  function _plansListHTML() {
    const plans = planUC.getPlans();
    if (plans.length === 0) {
      return `<div class="bib-empty-section">Nenhuma ficha ainda. Crie sua primeira ficha abaixo.</div>`;
    }
    return `<div class="msc-plan-list">${plans.map(_planCardHTML).join('')}</div>`;
  }

  // ── Editor de ficha (criar/editar) ───────────────────────────────────────

  function _planExerciseRowHTML(ex, idx, total) {
    const resolved = _resolveExercise(ex.exerciseId);
    const name = resolved ? esc(resolved.name) : '(exercício removido)';
    return `<div class="msc-ex-row">
      <div class="msc-ex-row-head">
        <span class="msc-ex-row-name">${name}</span>
        <div class="msc-ex-row-actions">
          <button class="calv-action-btn" ${idx === 0 ? 'disabled' : ''} onclick="mscMoveExercise(${idx},-1)" title="Mover pra cima">↑</button>
          <button class="calv-action-btn" ${idx === total - 1 ? 'disabled' : ''} onclick="mscMoveExercise(${idx},1)" title="Mover pra baixo">↓</button>
          <button class="calv-action-btn calv-action-btn--del" onclick="mscRemoveExerciseFromDraft(${idx})" title="Remover">🗑️</button>
        </div>
      </div>
      <div class="msc-ex-row-fields">
        <div class="field">
          <label class="lbl">Séries</label>
          <input id="msc-ex-sets-${idx}" type="number" class="calv-form-input" min="1" max="99" value="${ex.targetSets}"/>
        </div>
        <div class="field">
          <label class="lbl">Reps</label>
          <input id="msc-ex-reps-${idx}" type="number" class="calv-form-input" min="1" max="999" value="${ex.targetReps}"/>
        </div>
        <div class="field">
          <label class="lbl">Carga ref. (opcional)</label>
          <input id="msc-ex-load-${idx}" type="number" class="calv-form-input" min="0" step="0.5" value="${ex.targetLoad ?? ''}"/>
        </div>
        <div class="field">
          <label class="lbl">Unidade</label>
          <input id="msc-ex-loadunit-${idx}" type="text" class="calv-form-input" maxlength="12"
            placeholder="kg" value="${esc(ex.targetLoadUnit || '')}"/>
        </div>
      </div>
    </div>`;
  }

  function _editorHTML() {
    const title = _editPlanId ? '✏️ Editar ficha' : '🗂️ Nova ficha';
    return `<div class="bib-form msc-plan-editor" id="msc-plan-editor">
      <p class="bib-form-title">${title}</p>
      <div class="field">
        <label class="lbl">Nome da ficha</label>
        <input id="msc-plan-name" type="text" class="calv-form-input" maxlength="80"
          placeholder="ex: Treino A — Peito e tríceps" value="${esc(_draftName)}"/>
      </div>

      ${_draftExercises.length === 0
        ? `<p class="bib-review-empty">Nenhum exercício adicionado ainda.</p>`
        : `<div class="msc-ex-row-list">${_draftExercises.map((ex, i) => _planExerciseRowHTML(ex, i, _draftExercises.length)).join('')}</div>`}

      ${_pickerOpen ? _pickerHTML() : `<button class="btn btn-ghost btn-sm" style="margin-top:8px" onclick="mscOpenPicker()">+ Adicionar exercício</button>`}

      <div class="bib-form-actions">
        <button class="btn btn-ghost btn-sm" onclick="mscCancelEditor()">Cancelar</button>
        <button class="btn btn-primary btn-sm" onclick="mscSaveEditor()">Salvar ficha</button>
      </div>
    </div>`;
  }

  // ── Seletor de exercício (catálogo + cadastro manual) ────────────────────

  function _muscleGroupOptionsHTML() {
    return `<option value="all" ${_pickerMuscleGroup === 'all' ? 'selected' : ''}>Todos os grupos</option>` +
      Object.entries(MUSCLE_GROUPS).map(([key, label]) =>
        `<option value="${key}" ${_pickerMuscleGroup === key ? 'selected' : ''}>${esc(label)}</option>`
      ).join('');
  }

  function _pickerItemHTML(exercise) {
    const groupLabels = exercise.muscleGroups.map((g) => MUSCLE_GROUPS[g] || g).join(', ');
    const archivedBadge = exercise.archived ? ' <span class="msc-archived-badge">📦 arquivado</span>' : '';
    const customActions = exercise.isCustom
      ? `<button class="calv-action-btn" onclick="${exercise.archived ? 'mscUnarchiveExercise' : 'mscArchiveExercise'}('${jsArg(exercise.id)}')" title="${exercise.archived ? 'Desarquivar' : 'Arquivar'}">${exercise.archived ? '📤' : '📦'}</button>
         <button class="calv-action-btn calv-action-btn--del" onclick="mscRemoveExerciseFromCatalog('${jsArg(exercise.id)}')" title="Excluir">🗑️</button>`
      : '';
    return `<div class="msc-picker-item">
      <div class="msc-picker-item-info" onclick="mscSelectExerciseForPlan('${jsArg(exercise.id)}')">
        <span class="msc-picker-item-name">${esc(exercise.name)}</span>${archivedBadge}
        <span class="msc-picker-item-meta">${esc(groupLabels)}${exercise.equipment ? ' · ' + esc(exercise.equipment) : ''}</span>
      </div>
      <div class="msc-picker-item-actions">
        <button class="btn btn-ghost btn-sm" onclick="mscSelectExerciseForPlan('${jsArg(exercise.id)}')">Selecionar</button>
        ${customActions}
      </div>
    </div>`;
  }

  function _manualFormHTML() {
    if (!_manualFormOpen) {
      return `<button class="btn btn-ghost btn-sm" style="margin-top:8px" onclick="mscOpenManualExerciseForm()">+ Cadastrar exercício novo</button>`;
    }
    const chips = Object.entries(MUSCLE_GROUPS).map(([key, label]) =>
      `<button type="button" class="msc-group-chip" data-group="${key}" onclick="mscToggleGroupChip(this)">${esc(label)}</button>`
    ).join('');
    return `<div class="bib-form" id="msc-manual-exercise-form" style="margin-top:10px">
      <p class="bib-form-title">+ Novo exercício</p>
      <div class="field">
        <label class="lbl">Nome</label>
        <input id="msc-manual-name" type="text" class="calv-form-input" maxlength="80" placeholder="ex: Supino declinado"/>
      </div>
      <div class="field">
        <label class="lbl">Grupos musculares</label>
        <div class="msc-group-chips">${chips}</div>
      </div>
      <div class="field">
        <label class="lbl">Equipamento (opcional)</label>
        <input id="msc-manual-equipment" type="text" class="calv-form-input" maxlength="40" placeholder="ex: halteres"/>
      </div>
      <div class="bib-form-actions">
        <button class="btn btn-ghost btn-sm" onclick="mscCancelManualExerciseForm()">Cancelar</button>
        <button class="btn btn-primary btn-sm" onclick="mscSaveManualExercise()">Cadastrar e adicionar</button>
      </div>
    </div>`;
  }

  function _pickerHTML() {
    const candidates = filterExercises(exerciseUC.getCatalog({ includeArchived: _pickerShowArchived }), {
      query: _pickerQuery, muscleGroup: _pickerMuscleGroup, includeArchived: _pickerShowArchived,
    });

    return `<div class="msc-picker" id="msc-exercise-picker">
      <p class="bib-form-title">🔍 Escolher exercício</p>
      <input id="msc-picker-search" type="text" class="calv-form-input"
        placeholder="Buscar exercício..." value="${esc(_pickerQuery)}" oninput="mscSearchPicker(this.value)"/>
      <div class="msc-picker-filters">
        <select class="bib-select" onchange="mscSetPickerMuscleGroup(this.value)">${_muscleGroupOptionsHTML()}</select>
        <label class="wh-settings-row" style="margin:0">
          <input type="checkbox" ${_pickerShowArchived ? 'checked' : ''} onchange="mscTogglePickerArchived()"/>
          <span class="wh-settings-label">Mostrar arquivados</span>
        </label>
      </div>
      <div class="msc-picker-list">
        ${candidates.length === 0
          ? `<p class="bib-review-empty">Nenhum exercício encontrado.</p>`
          : candidates.map(_pickerItemHTML).join('')}
      </div>
      ${_manualFormHTML()}
      <div class="bib-form-actions">
        <button class="btn btn-ghost btn-sm" onclick="mscClosePicker()">Fechar</button>
      </div>
    </div>`;
  }

  // ── Render ────────────────────────────────────────────────────────────────

  function render() {
    const el = document.getElementById('musculacao-content');
    if (!el) return;

    let body;
    if (_activeTab === 'treino') {
      body = sessionVC ? sessionVC.renderBody() : _placeholderHTML('🏋️ Treino');
    } else if (_activeTab === 'evolucao') {
      body = progressVC ? progressVC.renderBody() : _placeholderHTML('📈 Evolução');
    } else if (_editorOpen) {
      body = _editorHTML();
    } else {
      body = `${_plansListHTML()}
        <button class="btn btn-primary" style="margin-top:8px" onclick="mscOpenCreateForm()">+ Nova ficha</button>`;
    }

    el.innerHTML = `
      <div class="sched-header"><h2>🏋️ Musculação</h2></div>
      ${_tabsHTML()}
      ${body}`;

    if (_editorOpen && !_pickerOpen) {
      requestAnimationFrame(() => document.getElementById('msc-plan-name')?.focus());
    }
  }

  // ── Public API ────────────────────────────────────────────────────────────

  function showView() {
    const view = document.getElementById('musculacao-view');
    if (view) view.style.display = 'block';
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function setTab(tab) {
    _activeTab = tab;
    _editorOpen = false;
    _pickerOpen = false;
    render();
  }

  // ── Editor de ficha ─────────────────────────────────────────────────────

  function openCreateForm() {
    _editorOpen = true;
    _editPlanId = null;
    _draftName = '';
    _draftExercises = [];
    _pickerOpen = false;
    render();
  }

  function openEditForm(id) {
    const plan = planUC.getPlan(id);
    if (!plan) return;
    _editorOpen = true;
    _editPlanId = id;
    _draftName = plan.name;
    _draftExercises = plan.exercises.map((ex) => ({ ...ex }));
    _pickerOpen = false;
    render();
  }

  function cancelEditor() {
    _editorOpen = false;
    _editPlanId = null;
    _pickerOpen = false;
    render();
  }

  /** @returns {{ success: boolean, reason?: string, exerciseIndex?: number }} */
  function saveEditor() {
    _syncDraftFromDOM();
    const fields = { name: _draftName, exercises: _draftExercises };
    const result = _editPlanId ? planUC.editPlan(_editPlanId, fields) : planUC.addPlan(fields);
    if (result.success) {
      _editorOpen = false;
      _editPlanId = null;
      _pickerOpen = false;
      render();
    }
    return result;
  }

  function removePlan(id) {
    planUC.removePlan(id);
    render();
  }

  function moveExercise(idx, direction) {
    _syncDraftFromDOM();
    const toIdx = idx + direction;
    if (toIdx < 0 || toIdx >= _draftExercises.length) return;
    const arr = [..._draftExercises];
    const [moved] = arr.splice(idx, 1);
    arr.splice(toIdx, 0, moved);
    _draftExercises = arr;
    render();
  }

  function removeExerciseFromDraft(idx) {
    _syncDraftFromDOM();
    _draftExercises = _draftExercises.filter((_, i) => i !== idx);
    render();
  }

  // ── Seletor de exercício ──────────────────────────────────────────────────

  function openPicker() {
    _syncDraftFromDOM();
    _pickerOpen = true;
    _pickerQuery = '';
    _manualFormOpen = false;
    render();
    requestAnimationFrame(() => document.getElementById('msc-picker-search')?.focus());
  }

  function closePicker() {
    _pickerOpen = false;
    _manualFormOpen = false;
    render();
  }

  function searchPicker(q) {
    _pickerQuery = q || '';
    render();
    const input = document.getElementById('msc-picker-search');
    if (input) {
      input.focus();
      const len = input.value.length;
      input.setSelectionRange(len, len);
    }
  }

  function setPickerMuscleGroup(g) { _pickerMuscleGroup = g; render(); }
  function togglePickerArchived()  { _pickerShowArchived = !_pickerShowArchived; render(); }

  function selectExerciseForPlan(exerciseId) {
    _syncDraftFromDOM();
    _draftExercises = [..._draftExercises, {
      exerciseId, targetSets: 3, targetReps: 10, targetLoad: null, targetLoadUnit: null,
    }];
    _pickerOpen = false;
    _manualFormOpen = false;
    render();
  }

  function openManualExerciseForm()   { _manualFormOpen = true; render(); }
  function cancelManualExerciseForm() { _manualFormOpen = false; render(); }

  /** @returns {{ success: boolean, reason?: string }} */
  function saveManualExercise(name, muscleGroups, equipment) {
    const result = exerciseUC.addExercise({ name, muscleGroups, equipment });
    if (result.success) {
      selectExerciseForPlan(result.exercise.id); // já fecha o picker e o form manual
    }
    return result;
  }

  function archiveExercise(id)   { exerciseUC.archiveExercise(id); render(); }
  function unarchiveExercise(id) { exerciseUC.unarchiveExercise(id); render(); }

  /** @returns {{ success: boolean, reason?: string }} */
  function removeExerciseFromCatalog(id) {
    const result = exerciseUC.removeExercise(id);
    render();
    return result;
  }

  return {
    render, showView, setTab,
    openCreateForm, openEditForm, cancelEditor, saveEditor, removePlan,
    moveExercise, removeExerciseFromDraft,
    openPicker, closePicker, searchPicker, setPickerMuscleGroup, togglePickerArchived,
    selectExerciseForPlan,
    openManualExerciseForm, cancelManualExerciseForm, saveManualExercise,
    archiveExercise, unarchiveExercise, removeExerciseFromCatalog,
  };
}
