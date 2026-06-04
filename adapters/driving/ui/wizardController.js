/**
 * Controlador de navegação do wizard (etapas 1-4) e transição de views.
 *
 * @param {{ getState, useCases: { configUC, taskUC }, notifier,
 *           onStepRenderers: { 3: () => void, 4: () => void },
 *           taskRenderer: { render, syncTasksFromDOM },
 *           routineRenderer: { render } }} ctx
 */
export function createWizardController({
  getState,
  useCases,
  notifier,
  onStepRenderers = {},
  taskRenderer,
  routineRenderer,
}) {
  const { configUC, taskUC } = useCases;

  function updateStepIndicator(currentN) {
    for (let i = 1; i <= 5; i++) {
      const el   = document.getElementById(`stp${i}`);
      if (!el) continue;
      const snum = el.querySelector('.snum');

      if (i < currentN) {
        el.className     = 'step done';
        snum.textContent = '✓';
      } else if (i === currentN) {
        el.className     = 'step active';
        snum.textContent = String(i);
      } else {
        el.className     = 'step';
        snum.textContent = String(i);
      }
    }
  }

  function goStep(n) {
    const state = getState();

    // Validação ao sair da etapa de tarefas
    if (n === 2) {
      taskRenderer.syncTasksFromDOM();
      if (taskUC.getValidTasks().length === 0) {
        notifier.notify('Adicione pelo menos uma tarefa antes de continuar.', 'err');
        return;
      }
    }

    if (n > 1) taskRenderer.syncTasksFromDOM();

    configUC.setCurrentStep(n);

    for (let i = 1; i <= 4; i++) {
      document.getElementById(`panel-${i}`).classList.toggle('hidden', i !== n);
    }

    updateStepIndicator(n);

    // Ações específicas ao entrar em certas etapas
    if (n === 3 && onStepRenderers[3]) onStepRenderers[3]();
    if (n === 4) {
      const cfg = getState().cfg;
      document.getElementById('cfg-start').value  = cfg.start || '';
      document.getElementById('cfg-exam').value   = cfg.exam  || '';
      document.getElementById('ses-dur').value    = cfg.sessionMins || 25;
      document.getElementById('ses-break').value  = cfg.breakMins   || 5;
      if (onStepRenderers[4]) onStepRenderers[4]();
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function showWizard(n) {
    document.getElementById('wizard').classList.remove('hidden');
    document.getElementById('sched-view').style.display  = 'none';
    document.getElementById('grades-view').style.display = 'none';
    document.getElementById('notas-view').style.display  = 'none';
    goStep(n || 1);
  }

  function showSchedule() {
    document.getElementById('wizard').classList.add('hidden');
    document.getElementById('sched-view').style.display  = 'block';
    document.getElementById('grades-view').style.display = 'none';
    document.getElementById('notas-view').style.display  = 'none';
    updateStepIndicator(5);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return { goStep, showWizard, showSchedule, updateStepIndicator };
}
