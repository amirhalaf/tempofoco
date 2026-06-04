import { generateSchedule } from '../../domain/services/scheduleGenerator.js';
import { isValidTask } from '../../domain/entities/task.js';

/**
 * @param {{ getState, setState, repository, notifier,
 *           onGenerated?: () => void }} ctx
 */
export function makeScheduleUseCases({ getState, setState, repository, notifier, onGenerated }) {

  /**
   * Valida, gera e persiste o cronograma.
   * Chama onGenerated() ao final para sinalizar à UI que deve exibir a tela de cronograma.
   * @returns {boolean} false se validação falhou
   */
  function generate() {
    const state = getState();

    if (!state.cfg.start || !state.cfg.exam) {
      notifier.notify('Informe as datas de início e da prova.', 'err');
      return false;
    }

    const startDate = new Date(state.cfg.start + 'T00:00:00');
    const examDate  = new Date(state.cfg.exam  + 'T00:00:00');
    if (examDate <= startDate) {
      notifier.notify('A data da prova deve ser posterior à data de início.', 'err');
      return false;
    }

    const validTasks = state.tasks.filter(isValidTask);
    if (validTasks.length === 0) {
      notifier.notify('Adicione pelo menos uma tarefa com horas estimadas acima de 0.', 'err');
      return false;
    }

    const schedule = generateSchedule({
      tasks:   validTasks,
      routine: state.routine,
      energy:  state.energy,
      cfg:     state.cfg,
    });

    setState({ ...state, schedule, completions: {}, schedGenerated: true });
    repository.save(getState());
    notifier.notify('Cronograma gerado com sucesso! 🎉', 'ok');

    if (onGenerated) onGenerated();
    return true;
  }

  /** Descarta o cronograma atual para que o usuário possa editar as configurações. */
  function discardSchedule() {
    const state = getState();
    setState({ ...state, schedGenerated: false });
    repository.save(getState());
  }

  return { generate, discardSchedule };
}
