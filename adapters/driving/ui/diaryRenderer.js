import { esc, jsArg, legacyIdFor, newId } from '../../../shared/utils.js';

const DIARY_KEY = 'diary_v1';
const MAX_ENTRIES = 100;
const CONTAINER_ID = 'notes-card';

/**
 * Normaliza uma entrada bruta vinda do storage. Descarta o que não dá pra
 * recuperar (null, string, número, array, objeto sem texto) e preenche
 * id/createdAt ausentes/inválidos — nunca deixa um elemento passar adiante
 * de um jeito que faria _entryHTML/_fmtDate acessar propriedade de algo
 * que não é objeto.
 */
function _normalizeEntry(e, seen) {
  if (e == null || typeof e !== 'object' || Array.isArray(e)) return null;
  const text = typeof e.text === 'string' ? e.text.trim() : '';
  if (!text) return null;
  const createdAt = typeof e.createdAt === 'string' && !Number.isNaN(Date.parse(e.createdAt))
    ? e.createdAt
    : new Date().toISOString();
  // Sem id: id estável derivado do conteúdo gravado (legacyIdFor), igual em
  // toda releitura mesmo que outro escritor mude a lista — nem aleatório (o
  // botão nunca acharia a anotação) nem pela posição (apontaria para outra).
  const id = typeof e.id === 'string' || typeof e.id === 'number' ? String(e.id) : legacyIdFor(e, seen);
  return { id, text, createdAt };
}

/**
 * @param {{ canWrite?: () => boolean, keyFor?: (k: string) => string }} [opts] — portão de gravação
 *   entre abas (AUD-05) e chave física do escopo da página (Etapa 7, Regra #26)
 *
 * Etapa 2a: o armazenamento é a única fonte. `_entries` é relido no início de
 * cada desenho e de cada alteração, nunca reaproveitado de antes. Assim uma
 * anotação gravada por fora (outra aba que assumiu, sincronização futura)
 * nunca é apagada por uma cópia antiga ao adicionar, editar ou excluir.
 */
export function createDiaryRenderer({ canWrite, keyFor } = {}) {
  let _entries = [];
  const _key = () => (keyFor ? keyFor(DIARY_KEY) : DIARY_KEY);

  function _load() {
    try {
      const raw = localStorage.getItem(_key());
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      // Formato totalmente errado na raiz (string/número/objeto em vez de
      // array) não tem o que recuperar parcialmente — mas um array com
      // elementos ruins misturados com válidos preserva os válidos.
      if (!Array.isArray(parsed)) return [];
      const seen = new Map();
      return parsed.map((e) => _normalizeEntry(e, seen)).filter((e) => e !== null);
    } catch {
      return [];
    }
  }

  function _save() {
    if (canWrite && !canWrite()) return;
    try { localStorage.setItem(_key(), JSON.stringify(_entries)); } catch {}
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
      <div class="diary-entry" id="diary-e-${esc(entry.id)}">
        <div class="diary-entry-text">${esc(entry.text)}</div>
        <div class="diary-entry-meta">
          <span class="diary-date">${_fmtDate(entry.createdAt)}</span>
          <div class="diary-entry-actions">
            <button class="diary-icon-btn" onclick="diaryEdit('${jsArg(entry.id)}')" title="Editar">✏️</button>
            <button class="diary-icon-btn" onclick="diaryDelete('${jsArg(entry.id)}')" title="Excluir">🗑️</button>
          </div>
        </div>
      </div>`;
  }

  function render() {
    const el = document.getElementById(CONTAINER_ID);
    if (!el) return;
    _entries = _load();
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

  function addEntry(text) {
    const trimmed = text.trim();
    if (!trimmed) return;
    _entries = _load();
    if (_entries.length >= MAX_ENTRIES) _entries.shift();
    _entries.push({ id: newId(), text: trimmed, createdAt: new Date().toISOString() });
    _save();
    render();
  }

  function deleteEntry(id) {
    _entries = _load().filter(e => e.id !== id);
    _save();
    render();
  }

  function startEdit(id) {
    _entries = _load();
    const entry = _entries.find(e => e.id === id);
    if (!entry) return;
    const el = document.getElementById(`diary-e-${id}`);
    if (!el) return;
    el.innerHTML = `
      <textarea class="diary-textarea diary-edit-textarea" id="diary-edit-${esc(id)}"
        onkeydown="if(event.ctrlKey&&event.key==='Enter'){event.preventDefault();diarySaveEdit('${jsArg(id)}')}"
        >${esc(entry.text)}</textarea>
      <div class="diary-edit-actions">
        <button class="btn btn-primary btn-xs" onclick="diarySaveEdit('${jsArg(id)}')">Salvar</button>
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
    _entries = _load();
    const entry = _entries.find(e => e.id === id);
    if (entry) {
      entry.text = text;
    } else {
      // A anotação foi excluída por fora enquanto era editada: a exclusão é
      // respeitada (nada ressuscita) e o texto digitado não se perde — vira
      // uma anotação nova, com o limite de MAX_ENTRIES aplicado.
      if (_entries.length >= MAX_ENTRIES) _entries.shift();
      _entries.push({ id: newId(), text, createdAt: new Date().toISOString() });
    }
    _save();
    render();
  }

  return { render, addEntry, deleteEntry, startEdit, saveEdit };
}
