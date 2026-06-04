import { CAT_ICONS, DAYS_KEY, DAYS_LBL } from '../../../shared/constants.js';
import { esc } from '../../../shared/utils.js';

/**
 * @param {{ getState, useCases: { routineUC }, notifier }} ctx
 */
export function createRoutineRenderer({ getState, useCases, notifier }) {
  const { routineUC } = useCases;

  function render() {
    const { routine } = getState();
    const list = document.getElementById('routine-list');
    if (!list) return;
    list.innerHTML = '';

    if (routine.length === 0) {
      list.innerHTML = `<p style="color:var(--muted);font-size:.85rem;padding:6px 0">
        Nenhum compromisso cadastrado — todos os horários do dia estão disponíveis para estudos.
      </p>`;
      return;
    }

    routine.forEach(block => {
      const allDays  = DAYS_KEY.every(d => block.days.includes(d));
      const daysText = allDays
        ? 'Todos os dias'
        : block.days.map(d => DAYS_LBL[DAYS_KEY.indexOf(d)]).join(', ');

      const div = document.createElement('div');
      div.className = 'routine-row';
      div.innerHTML = `
        <div class="routine-icon">${CAT_ICONS[block.cat] || '📌'}</div>
        <div class="routine-info">
          <div class="routine-name">${esc(block.name)}</div>
          <div class="routine-meta">${block.start} – ${block.end} &nbsp;|&nbsp; ${daysText}</div>
        </div>
        <button class="btn btn-ghost btn-xs" onclick="editRoutineBlock('${block.id}')">✏️ Editar</button>
        <button class="btn btn-danger btn-xs" onclick="removeRoutine('${block.id}')">✕</button>`;

      list.appendChild(div);
    });
  }

  function openForm() {
    const form = document.getElementById('routine-form');
    if (!form) return;
    form.classList.add('open');
    form._editId = null;

    document.getElementById('rf-name').value  = '';
    document.getElementById('rf-start').value = '09:00';
    document.getElementById('rf-end').value   = '18:00';
    document.getElementById('rf-cat').value   = 'trabalho';
    document.querySelectorAll('.day-check-btn').forEach(b => b.classList.remove('sel'));
  }

  function closeForm() {
    document.getElementById('routine-form').classList.remove('open');
  }

  function editBlock(id) {
    const block = getState().routine.find(r => r.id === id);
    if (!block) return;

    const form = document.getElementById('routine-form');
    form.classList.add('open');
    form._editId = id;

    document.getElementById('rf-name').value  = block.name;
    document.getElementById('rf-start').value = block.start;
    document.getElementById('rf-end').value   = block.end;
    document.getElementById('rf-cat').value   = block.cat;

    document.querySelectorAll('.day-check-btn').forEach(btn => {
      if (btn.dataset.d === 'todos') {
        btn.classList.toggle('sel', DAYS_KEY.every(d => block.days.includes(d)));
      } else {
        btn.classList.toggle('sel', block.days.includes(btn.dataset.d));
      }
    });

    document.getElementById('routine-form').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /** Lê o formulário do DOM e retorna os dados para saveRoutineBlock(). */
  function readForm() {
    const form = document.getElementById('routine-form');
    const days = [];
    document.querySelectorAll('.day-check-btn.sel').forEach(btn => {
      if (btn.dataset.d !== 'todos') days.push(btn.dataset.d);
    });
    return {
      name:   document.getElementById('rf-name').value.trim(),
      cat:    document.getElementById('rf-cat').value,
      start:  document.getElementById('rf-start').value,
      end:    document.getElementById('rf-end').value,
      days,
      editId: form._editId || null,
    };
  }

  function toggleDay(btn) {
    if (btn.dataset.d === 'todos') {
      const allSel = btn.classList.contains('sel');
      document.querySelectorAll('.day-check-btn').forEach(b => b.classList.toggle('sel', !allSel));
      return;
    }
    btn.classList.toggle('sel');
  }

  return { render, openForm, closeForm, editBlock, readForm, toggleDay };
}
