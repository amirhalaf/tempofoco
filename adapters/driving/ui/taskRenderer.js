import { STAGE_CFG, TASK_COLORS } from '../../../shared/constants.js';
import { esc } from '../../../shared/utils.js';

/**
 * @param {{ getState, useCases: { taskUC } }} ctx
 */
export function createTaskRenderer({ getState, useCases }) {
  const { taskUC } = useCases;

  function render() {
    const { tasks, cfg } = getState();
    const list = document.getElementById('task-list');
    if (!list) return;
    list.innerHTML = '';

    if (tasks.length === 0) {
      list.innerHTML = '<p style="color:var(--muted);font-size:.85rem;padding:6px 0">Nenhuma tarefa adicionada.</p>';
      return;
    }

    tasks.forEach(task => {
      const div        = document.createElement('div');
      div.className    = 'task-row';
      div.dataset.id   = task.id;

      const stageTags = Object.keys(STAGE_CFG).map(stageKey => {
        const scfg = STAGE_CFG[stageKey];
        const isOn = task.stages.includes(stageKey);
        return `<button type="button" class="stage-tag ${isOn ? 'on' : 'off'}" data-stage="${stageKey}" aria-pressed="${isOn}" onclick="toggleStage(this)">
                  ${scfg.icon} ${scfg.label}
                </button>`;
      }).join('');

      div.innerHTML = `
        <button class="del-btn" onclick="removeTask('${task.id}')">✕</button>
        <div class="task-row-head">
          <div class="task-color-dot" style="background:${task.color}"></div>
          <input class="task-name-in" type="text"
                 value="${esc(task.name)}"
                 placeholder="Nome da tarefa"
                 maxlength="60" />
        </div>
        <div class="task-row-body">
          <div class="field">
            <label class="lbl">Prioridade</label>
            <select class="sel-priority">
              <option value="alta"  ${task.priority === 'alta'  ? 'selected' : ''}>🔴 Alta</option>
              <option value="media" ${task.priority === 'media' ? 'selected' : ''}>🟡 Média</option>
              <option value="baixa" ${task.priority === 'baixa' ? 'selected' : ''}>🟢 Baixa</option>
            </select>
          </div>
          <div class="field">
            <label class="lbl">Dificuldade</label>
            <select class="sel-diff">
              <option value="alta"  ${task.difficulty === 'alta'  ? 'selected' : ''}>🔥 Alta</option>
              <option value="media" ${task.difficulty === 'media' ? 'selected' : ''}>⚡ Média</option>
              <option value="baixa" ${task.difficulty === 'baixa' ? 'selected' : ''}>✅ Baixa</option>
            </select>
          </div>
          <div class="field">
            <label class="lbl">Horas estimadas</label>
            <input type="number" class="inp-hours"
                   min="0.5" max="200" step="0.5"
                   value="${task.hours}" />
          </div>
          <div class="field">
            <label class="lbl">Início dos estudos</label>
            <input type="date" class="inp-taskstart"
                   value="${task.taskStart || cfg.start || ''}" />
          </div>
          <div class="field">
            <label class="lbl">Prazo específico</label>
            <input type="date" class="inp-deadline"
                   value="${task.deadline || cfg.exam || ''}" />
          </div>
        </div>
        <div style="margin-top:10px">
          <label class="lbl" style="margin-bottom:6px">Etapas de estudo</label>
          <div class="stage-checks">${stageTags}</div>
        </div>`;

      list.appendChild(div);
    });
  }

  /**
   * Lê os valores atuais dos campos do DOM e chama taskUC.setTasks() para persistir.
   * Chamado antes de qualquer navegação de etapa ou geração de cronograma.
   */
  function syncTasksFromDOM() {
    const state    = getState();
    const updated  = state.tasks.map(task => {
      const row = document.querySelector(`.task-row[data-id="${task.id}"]`);
      if (!row) return task;

      const stages = [];
      row.querySelectorAll('.stage-tag.on').forEach(tag => stages.push(tag.dataset.stage));

      return {
        ...task,
        name:       row.querySelector('.task-name-in').value.trim(),
        priority:   row.querySelector('.sel-priority').value,
        difficulty: row.querySelector('.sel-diff').value,
        hours:      parseFloat(row.querySelector('.inp-hours').value) || 1,
        deadline:   row.querySelector('.inp-deadline').value  || state.cfg.exam,
        taskStart:  row.querySelector('.inp-taskstart').value || state.cfg.start,
        stages:     stages.length > 0 ? stages : ['leitura', 'revisao'],
      };
    });

    taskUC.setTasks(updated);
  }

  return { render, syncTasksFromDOM };
}
