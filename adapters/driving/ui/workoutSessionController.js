import { esc, jsArg } from '../../../shared/utils.js';

/**
 * Controller do Diário de Treino (Regra #18) — Musculação, Etapa 2.
 * Não é dono da casca de abas (isso é workoutPlanController.js): expõe
 * `renderBody()` (retorna HTML, nunca toca o DOM diretamente) pra ser
 * embutido na aba "Treino". Toda ação mutante chama `onChange()` — injetado
 * por main.js — pra disparar o re-render de nível superior.
 *
 * Quase sem estado próprio: como cada ação já persiste imediatamente
 * (autosave por construção, mesmo padrão do resto do projeto), a sessão
 * ativa é sempre lida fresca de `sessionUC.getActiveSession()` a cada
 * render — não existe "rascunho em memória" aqui como no editor de fichas.
 * O único estado local é puramente de UI (seletor de exercício extra aberto).
 *
 * @param {{ sessionUC, planUC, exerciseUC, onChange }} _
 */
export function createWorkoutSessionController({ sessionUC, planUC, exerciseUC, onChange }) {

  let _addEntryPickerOpen = false;
  let _addEntryQuery      = '';

  function _notifyChange() {
    if (typeof onChange === 'function') onChange();
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  function _fmtTime(isoStr) {
    if (!isoStr) return '';
    return new Date(isoStr).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  function _fmtDate(isoStr) {
    if (!isoStr) return '';
    return new Date(isoStr).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  // ── Tela inicial (sem sessão ativa) ──────────────────────────────────────

  function _startScreenHTML() {
    const plans = planUC.getPlans();
    const allFinalized = sessionUC.getSessions().filter((s) => s.status === 'finalizado');
    const recent = allFinalized.slice(0, 5);
    // Uma sessão com recompensa da Academia pendente (ALT-03) precisa
    // continuar visível mesmo se não estiver entre as 5 mais recentes —
    // senão o usuário nunca saberia que ela existe pra reabrir e corrigir.
    const recentIds = new Set(recent.map((s) => s.id));
    const stillPendingOutsideRecent = allFinalized.filter((s) => !s.academiaHabitClaimed && !recentIds.has(s.id));
    const toShow = [...recent, ...stillPendingOutsideRecent];

    return `<div class="msc-session-start">
      <p class="bib-review-empty">Nenhum treino em andamento.</p>

      ${plans.length === 0 ? '' : `
        <h4 class="bib-diary-section-title">Iniciar a partir de uma ficha</h4>
        <div class="msc-plan-list">
          ${plans.map((p) => `<div class="msc-plan-card">
            <span class="msc-plan-card-title">🗂️ ${esc(p.name)}</span>
            <button class="btn btn-primary btn-sm" onclick="mscStartSessionFromPlan('${jsArg(p.id)}')">▶ Iniciar</button>
          </div>`).join('')}
        </div>`}

      <button class="btn btn-ghost" style="margin-top:12px" onclick="mscStartAdhocSession()">▶ Treino livre (sem ficha)</button>

      ${toShow.length === 0 ? '' : `
        <h4 class="bib-diary-section-title" style="margin-top:24px">Sessões recentes</h4>
        <div class="msc-plan-list">
          ${toShow.map((s) => `<div class="msc-plan-card">
            <span class="msc-plan-card-title">${esc(s.planName || 'Treino livre')}</span>
            ${!s.academiaHabitClaimed ? '<span class="msc-pending-badge" title="A sincronização com o hábito Academia falhou e ainda não foi confirmada — reabra e finalize de novo pra tentar outra vez.">⚠️ XP da Academia pendente</span>' : ''}
            <span class="msc-plan-card-meta" style="display:block">${_fmtDate(s.startedAt)}</span>
            <button class="btn btn-ghost btn-sm" style="margin-top:6px" onclick="mscReopenSession('${jsArg(s.id)}')">↩ Reabrir pra corrigir</button>
          </div>`).join('')}
        </div>`}
    </div>`;
  }

  // ── Sessão ativa ──────────────────────────────────────────────────────────

  /**
   * Unidade que já vem preenchida (F1): a da última série com carga deste
   * exercício, senão a da ficha, senão "kg". É um valor de verdade, não só um
   * exemplo — antes o campo vinha vazio com "kg" de exemplo e a série com carga
   * era recusada ("Informe a unidade da carga").
   */
  function _defaultUnit(entry) {
    for (let i = entry.sets.length - 1; i >= 0; i--) {
      if (entry.sets[i].load != null && entry.sets[i].loadUnit) return entry.sets[i].loadUnit;
    }
    return entry.plannedLoadUnit || 'kg';
  }

  function _setRowHTML(session, entry, entryIdx, set, setIdx) {
    return `<div class="msc-set-row">
      <span class="msc-set-num">${setIdx + 1}</span>
      <input type="number" id="msc-set-load-${entryIdx}-${setIdx}" class="calv-form-input" placeholder="carga" step="0.5" value="${esc(set.load ?? '')}"/>
      <input type="text" id="msc-set-unit-${entryIdx}-${setIdx}" class="calv-form-input" placeholder="unidade" maxlength="12" value="${esc(set.loadUnit || _defaultUnit(entry))}"/>
      <input type="number" id="msc-set-reps-${entryIdx}-${setIdx}" class="calv-form-input" placeholder="reps" value="${set.reps}"/>
      <button class="calv-action-btn" title="Salvar"
        onclick="mscUpdateSet('${jsArg(session.id)}','${jsArg(entry.exerciseId)}','${jsArg(set.id)}',${entryIdx},${setIdx})">✓</button>
      <button class="calv-action-btn calv-action-btn--del" title="Remover"
        onclick="mscRemoveSet('${jsArg(session.id)}','${jsArg(entry.exerciseId)}','${jsArg(set.id)}')">🗑️</button>
    </div>`;
  }

  function _entryHTML(session, entry, entryIdx) {
    const planned = entry.plannedSets
      ? `<span class="msc-plan-card-meta">planejado: ${entry.plannedSets}×${entry.plannedReps}${entry.plannedLoad != null ? ` @ ${entry.plannedLoad}${esc(entry.plannedLoadUnit || '')}` : ''}</span>`
      : '';
    return `<div class="msc-session-entry">
      <div class="msc-ex-row-head">
        <span class="msc-ex-row-name">${esc(entry.exerciseName)}</span>
      </div>
      ${planned}
      <div class="msc-set-row-list">
        ${entry.sets.map((set, setIdx) => _setRowHTML(session, entry, entryIdx, set, setIdx)).join('')}
      </div>
      <div class="msc-set-row msc-set-add-row">
        <span class="msc-set-num">+</span>
        <input type="number" id="msc-set-new-load-${entryIdx}" class="calv-form-input" placeholder="carga (opc.)" step="0.5"/>
        <input type="text" id="msc-set-new-unit-${entryIdx}" class="calv-form-input" placeholder="unidade" maxlength="12" value="${esc(_defaultUnit(entry))}"/>
        <input type="number" id="msc-set-new-reps-${entryIdx}" class="calv-form-input" placeholder="reps"/>
        <button class="btn btn-primary btn-sm" onclick="mscAddSet('${jsArg(session.id)}','${jsArg(entry.exerciseId)}',${entryIdx})">+ Série</button>
      </div>
    </div>`;
  }

  function _addEntryPickerHTML(session) {
    if (!_addEntryPickerOpen) {
      return `<button class="btn btn-ghost btn-sm" style="margin-top:10px" onclick="mscOpenAddEntryPicker()">+ Adicionar exercício fora do planejado</button>`;
    }
    const q = _addEntryQuery.trim().toLowerCase();
    const already = new Set(session.entries.map((e) => e.exerciseId));
    const candidates = exerciseUC.getCatalog()
      .filter((e) => !already.has(e.id))
      .filter((e) => !q || e.name.toLowerCase().includes(q));

    return `<div class="msc-picker" style="margin-top:10px">
      <input id="msc-add-entry-search" type="text" class="calv-form-input"
        placeholder="Buscar exercício..." value="${esc(_addEntryQuery)}" oninput="mscSearchAddEntryPicker(this.value)"/>
      <div class="msc-picker-list">
        ${candidates.length === 0
          ? `<p class="bib-review-empty">Nenhum exercício encontrado.</p>`
          : candidates.map((e) => `<div class="msc-picker-item">
              <div class="msc-picker-item-info" onclick="mscSelectEntryExercise('${jsArg(e.id)}')">
                <span class="msc-picker-item-name">${esc(e.name)}</span>
              </div>
              <div class="msc-picker-item-actions">
                <button class="btn btn-ghost btn-sm" onclick="mscSelectEntryExercise('${jsArg(e.id)}')">Selecionar</button>
              </div>
            </div>`).join('')}
      </div>
      <div class="bib-form-actions">
        <button class="btn btn-ghost btn-sm" onclick="mscCloseAddEntryPicker()">Fechar</button>
      </div>
    </div>`;
  }

  function _activeSessionHTML(session) {
    return `<div class="msc-session-active">
      <div class="msc-session-head">
        <span class="msc-plan-card-title">${esc(session.planName || '🏋️ Treino livre')}</span>
        <span class="msc-plan-card-meta">iniciado às ${_fmtTime(session.startedAt)}</span>
      </div>

      ${session.entries.length === 0
        ? `<p class="bib-review-empty">Nenhum exercício ainda — adicione um abaixo.</p>`
        : session.entries.map((entry, idx) => _entryHTML(session, entry, idx)).join('')}

      ${_addEntryPickerHTML(session)}

      <div class="bib-form-actions" style="margin-top:16px">
        <button class="btn btn-ghost btn-sm" onclick="mscDiscardSession('${jsArg(session.id)}')">Cancelar e descartar</button>
        <button class="btn btn-primary btn-sm" onclick="mscFinishSession('${jsArg(session.id)}')">✅ Finalizar treino</button>
      </div>
    </div>`;
  }

  // ── Render ────────────────────────────────────────────────────────────────

  /** Retorna o HTML da aba "Treino" — nunca escreve no DOM (quem chama decide onde embutir). */
  function renderBody() {
    const active = sessionUC.getActiveSession();
    return active ? _activeSessionHTML(active) : _startScreenHTML();
  }

  // ── Public API ────────────────────────────────────────────────────────────

  function startSessionFromPlan(planId) {
    const result = sessionUC.startSessionFromPlan(planId);
    if (result.success) _notifyChange();
    return result;
  }

  function startAdhocSession() {
    const result = sessionUC.startAdhocSession();
    if (result.success) _notifyChange();
    return result;
  }

  // Recusa por valor digitado (reps/carga/unidade inválidas): nada mudou no
  // armazenamento, então a tela NÃO é redesenhada — o que a pessoa digitou fica
  // nos campos pra ela corrigir (F1). Qualquer outro resultado redesenha pra
  // refletir o estado atual (sessão finalizada em outra ação, série removida...).
  const _INPUT_REFUSALS = new Set(['reps', 'load', 'unit']);
  function _rerenderUnlessInputRefused(result) {
    if (result?.success || !_INPUT_REFUSALS.has(result?.reason)) _notifyChange();
  }

  function addSet(sessionId, exerciseId, fields) {
    const result = sessionUC.addSet(sessionId, exerciseId, fields);
    _rerenderUnlessInputRefused(result);
    return result;
  }

  function updateSet(sessionId, exerciseId, setId, fields) {
    const result = sessionUC.updateSet(sessionId, exerciseId, setId, fields);
    _rerenderUnlessInputRefused(result);
    return result;
  }

  function removeSet(sessionId, exerciseId, setId) {
    const result = sessionUC.removeSet(sessionId, exerciseId, setId);
    _notifyChange();
    return result;
  }

  function openAddEntryPicker() {
    _addEntryPickerOpen = true;
    _addEntryQuery = '';
    _notifyChange();
  }
  function closeAddEntryPicker() {
    _addEntryPickerOpen = false;
    _notifyChange();
  }
  function searchAddEntryPicker(q) {
    _addEntryQuery = q || '';
    _notifyChange();
    const input = document.getElementById('msc-add-entry-search');
    if (input) {
      input.focus();
      const len = input.value.length;
      input.setSelectionRange(len, len);
    }
  }
  function selectEntryExercise(exerciseId) {
    const active = sessionUC.getActiveSession();
    if (!active) return;
    sessionUC.addEntry(active.id, exerciseId);
    _addEntryPickerOpen = false;
    _notifyChange();
  }

  function reopenSession(id) {
    const result = sessionUC.reopenSession(id);
    if (result.success) _notifyChange();
    return result;
  }

  function discardSession(id) {
    const result = sessionUC.discardSession(id);
    if (result.success) _notifyChange();
    return result;
  }

  // finishSession/markHabitSynced são repassados crus, SEM re-render aqui —
  // main.js orquestra a sincronização com o hábito Academia antes de
  // disparar o render final (evita piscar a tela duas vezes).
  function finishSession(id)     { return sessionUC.finishSession(id); }
  function markHabitSynced(id)   { return sessionUC.markHabitSynced(id); }

  return {
    renderBody,
    startSessionFromPlan, startAdhocSession,
    addSet, updateSet, removeSet,
    openAddEntryPicker, closeAddEntryPicker, searchAddEntryPicker, selectEntryExercise,
    reopenSession, discardSession,
    finishSession, markHabitSynced,
  };
}
