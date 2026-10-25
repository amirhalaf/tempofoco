/**
 * Controlador de navegação do wizard (2 etapas: Tarefas e Config).
 *
 * @param {{ getState, useCases: { configUC, taskUC }, notifier,
 *           onStepRenderers?: { [n: number]: () => void },
 *           taskRenderer: { render, syncTasksFromDOM } }} ctx
 */
export function createWizardController({
  getState,
  useCases,
  notifier,
  onStepRenderers = {},
  taskRenderer,
}) {
  const { configUC, taskUC } = useCases;

  function updateStepIndicator(currentN) {
    for (let i = 1; i <= 3; i++) {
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
    if (n > 1) {
      taskRenderer.syncTasksFromDOM();
      if (taskUC.getValidTasks().length === 0) {
        notifier.notify('Adicione pelo menos uma tarefa antes de continuar.', 'err');
        return;
      }
    }

    configUC.setCurrentStep(n);

    for (let i = 1; i <= 2; i++) {
      const panel = document.getElementById(`panel-${i}`);
      if (panel) panel.classList.toggle('hidden', i !== n);
    }

    updateStepIndicator(n);

    if (onStepRenderers[n]) onStepRenderers[n]();

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function showWizard(n) {
    document.getElementById('wizard').classList.remove('hidden');
    // "Ver cronograma" só existe quando há um cronograma gerado para abrir
    // (mesma condição que navTo('cronograma') usa para mostrá-lo).
    const s = getState();
    const existing = document.getElementById('wiz-existing-sched');
    if (existing) existing.hidden = !(s.schedGenerated && s.schedule?.length > 0);
    goStep(n || 1);
  }

  function showSchedule() {
    document.getElementById('wizard').classList.add('hidden');
    document.getElementById('sched-view').style.display = 'block';
    updateStepIndicator(3);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return { goStep, showWizard, showSchedule, updateStepIndicator };
}
