import { esc } from '../../../shared/utils.js';

const DIARY_KEY = 'diary_v1';
const MAX_ENTRIES = 100;

function _uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
}

/**
 * Normaliza uma entrada bruta vinda do storage. Descarta o que não dá pra
 * recuperar (null, string, número, array, objeto sem texto) e preenche
 * id/createdAt ausentes/inválidos — nunca deixa um elemento passar adiante
 * de um jeito que faria _entryHTML/_fmtDate acessar propriedade de algo
 * que não é objeto.
 */
function _normalizeEntry(e) {
  if (e == null || typeof e !== 'object' || Array.isArray(e)) return null;
  const text = typeof e.text === 'string' ? e.text.trim() : '';
  if (!text) return null;
  const createdAt = typeof e.createdAt === 'string' && !Number.isNaN(Date.parse(e.createdAt))
    ? e.createdAt
    : new Date().toISOString();
  const id = typeof e.id === 'string' || typeof e.id === 'number' ? String(e.id) : _uid();
  return { id, text, createdAt };
}

/**
 * Uma única instância serve todas as superfícies: `_entries` fica em memória e
 * cada gravação escreve a lista inteira, então duas instâncias apagariam as
 * anotações uma da outra.
 * @param {{ canWrite?: () => boolean }} [opts] — portão de gravação entre abas (AUD-05)
 */
export function createDiaryRenderer({ canWrite } = {}) {
  let _entries = _load();
  let _containerId = 'diary-card';

  function _load() {
    try {
      const raw = localStorage.getItem(DIARY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      // Formato totalmente errado na raiz (string/número/objeto em vez de
      // array) não tem o que recuperar parcialmente — mas um array com
      // elementos ruins misturados com válidos preserva os válidos.
      if (!Array.isArray(parsed)) return [];
      return parsed.map(_normalizeEntry).filter((e) => e !== null);
    } catch {
      return [];
    }
  }

  function _save() {
    if (canWrite && !canWrite()) return;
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
    const el = document.getElementById(_containerId);
    if (!el) return;
    const count = _entries.length;
    el.innerHTML = `
      <div class="tool-card-head">
        <span class="tool-card-head-label">📝 Anotações</span>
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

  /** Passa a desenhar em outro container e esvazia o anterior (os ids do formulário são únicos). */
  function mountIn(containerId) {
    if (containerId !== _containerId) {
      const previous = document.getElementById(_containerId);
      if (previous) previous.innerHTML = '';
      _containerId = containerId;
    }
    render();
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

  return { render, mountIn, addEntry, deleteEntry, startEdit, saveEdit };
}
