import { t2m } from '../../../shared/utils.js';

/**
 * @param {{ getState, useCases: { energyUC } }} ctx
 */
export function createEnergyRenderer({ getState, useCases }) {
  const { energyUC } = useCases;

  function renderTimeline() {
    renderRows();

    const timeline   = document.getElementById('energy-timeline');
    if (!timeline) return;
    const TOTAL_MINS = 24 * 60;
    timeline.innerHTML = '';

    getState().energy.forEach(entry => {
      const startMins = t2m(entry.start);
      const endMins   = entry.end === '24:00' ? 1440 : t2m(entry.end);
      const duration  = endMins - startMins;
      if (duration <= 0) return;

      const pct     = ((duration / TOTAL_MINS) * 100).toFixed(2);
      const segment = document.createElement('div');
      segment.className        = `energy-seg e-${entry.level}`;
      segment.style.width      = `${pct}%`;
      segment.style.flexShrink = '0';
      segment.title            = `${entry.start}–${entry.end}: ${entry.level}`;

      if (duration > 60) {
        const icons = { alta: '⚡', media: '💡', baixa: '😌' };
        segment.textContent = icons[entry.level] || '';
      }

      timeline.appendChild(segment);
    });
  }

  function renderRows() {
    const container = document.getElementById('energy-rows');
    if (!container) return;
    container.innerHTML = '';

    getState().energy.forEach(entry => {
      const div      = document.createElement('div');
      div.className  = 'energy-row';
      div.dataset.id = entry.id;

      div.innerHTML = `
        <input type="time" class="inp-es" value="${entry.start}"
               oninput="syncEnergy()" />
        <input type="time" class="inp-ee" value="${entry.end === '24:00' ? '23:59' : entry.end}"
               oninput="syncEnergy()" />
        <select class="sel-el" onchange="syncEnergy()">
          <option value="alta"  ${entry.level === 'alta'  ? 'selected' : ''}>⚡ Alta</option>
          <option value="media" ${entry.level === 'media' ? 'selected' : ''}>💡 Média</option>
          <option value="baixa" ${entry.level === 'baixa' ? 'selected' : ''}>😌 Baixa</option>
        </select>
        <button class="del-btn" style="position:static;width:32px;height:32px"
                onclick="removeEnergyRow('${entry.id}')">✕</button>`;

      container.appendChild(div);
    });
  }

  /**
   * Lê campos do DOM e persiste as faixas de energia.
   * Chamado pelo oninput dos campos de energia.
   */
  function syncFromDOM() {
    const state   = getState();
    const updated = state.energy.map(entry => {
      const row = document.querySelector(`.energy-row[data-id="${entry.id}"]`);
      if (!row) return entry;
      return {
        ...entry,
        start: row.querySelector('.inp-es').value || entry.start,
        end:   row.querySelector('.inp-ee').value || entry.end,
        level: row.querySelector('.sel-el').value,
      };
    });
    energyUC.setEnergySlots(updated);
    renderTimeline();
  }

  return { renderTimeline, renderRows, syncFromDOM };
}
