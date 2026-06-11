import { esc } from '../../../shared/utils.js';

const DIARY_KEY = 'diary_v1';
const MAX_ENTRIES = 100;

function _uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
}

export function createDiaryRenderer() {
  let _entries = _load();

  function _load() {
    try {
      const raw = localStorage.getItem(DIARY_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch { return []; }
  }

  function _save() {
    try { localStorage.setItem(DIARY_KEY, JSON.stringify(_entries)); } catch {}
  }

  function _fmtDate(iso) {
    const d = new Date(iso);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${dd}/${mm} ${hh}:${mi}`;
  }

  function _entryHTML(entry) {
    return `
      <div class="diary-entry" id="diary-e-${entry.id}">
        <div class="diary-entry-text">${esc(entry.text)}</div>
        <div class="diary-entry-meta">
          <span class="diary-date">${_fmtDate(entry.createdAt)}</span>
          <div class="diary-entry-actions">
            <button class="diary-icon-btn" onclick="diaryEdit('${entry.id}')" title="Editar">✏️</button>
            <button class="diary-icon-btn" onclick="diaryDelete('${entry.id}')" title="Excluir">🗑️</button>
          </div>
        </div>
      </div>`;
  }

  function render() {
    const el = document.getElementById('diary-card');
    if (!el) return;
    const count = _entries.length;
    el.innerHTML = `
      <div class="tool-card-head">
        <span class="tool-card-head-label">📜 Diário de Estudos</span>
        <span class="tool-card-count">${count} nota${count !== 1 ? 's' : ''}</span>
      </div>
      <div class="diary-compose">
        <textarea id="diary-input" class="diary-textarea"
          placeholder="Nova anotação… (Ctrl+Enter para salvar)"
          onkeydown="if(event.ctrlKey&&event.key==='Enter'){event.preventDefault();diaryAdd()}"></textarea>
        <button class="btn btn-primary btn-xs diary-add-btn" onclick="diaryAdd()">+ Adicionar</button>
      </div>
      <div class="diary-list">
        ${count === 0
          ? '<p class="diary-empty">Nenhuma anotação ainda.</p>'
          : _entries.slice().reverse().map(_entryHTML).join('')}
      </div>`;
  }

  function addEntry(text) {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (_entries.length >= MAX_ENTRIES) _entries.shift();
    _entries.push({ id: _uid(), text: trimmed, createdAt: new Date().toISOString() });
    _save();
    render();
  }

  function deleteEntry(id) {
    _entries = _entries.filter(e => e.id !== id);
    _save();
    render();
  }

  function startEdit(id) {
    const entry = _entries.find(e => e.id === id);
    if (!entry) return;
    const el = document.getElementById(`diary-e-${id}`);
    if (!el) return;
    el.innerHTML = `
      <textarea class="diary-textarea diary-edit-textarea" id="diary-edit-${id}"
        onkeydown="if(event.ctrlKey&&event.key==='Enter'){event.preventDefault();diarySaveEdit('${id}')}"
        >${esc(entry.text)}</textarea>
      <div class="diary-edit-actions">
        <button class="btn btn-primary btn-xs" onclick="diarySaveEdit('${id}')">Salvar</button>
        <button class="btn btn-ghost btn-xs" onclick="diaryCancelEdit()">Cancelar</button>
      </div>`;
    const ta = document.getElementById(`diary-edit-${id}`);
    if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  }

  function saveEdit(id) {
    const ta = document.getElementById(`diary-edit-${id}`);
    if (!ta) return;
    const text = ta.value.trim();
    if (!text) return;
    const entry = _entries.find(e => e.id === id);
    if (entry) entry.text = text;
    _save();
    render();
  }

  return { render, addEntry, deleteEntry, startEdit, saveEdit };
}
