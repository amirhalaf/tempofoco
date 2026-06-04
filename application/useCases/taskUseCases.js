import { createTask, isValidTask } from '../../domain/entities/task.js';
import { TASK_COLORS } from '../../shared/constants.js';

/**
 * @param {{ getState: () => Object, setState: (s: Object) => void,
 *           repository: import('../ports/stateRepository.js').StateRepository,
 *           notifier: import('../ports/notifier.js').Notifier }} ctx
 */
export function makeTaskUseCases({ getState, setState, repository, notifier }) {

  function addTask(fields = {}) {
    const state     = getState();
    const colorIdx  = state.tasks.length;
    const task      = createTask({
      ...fields,
      color:     fields.color || TASK_COLORS[colorIdx % TASK_COLORS.length],
      deadline:  fields.deadline  || state.cfg.exam  || '',
      taskStart: fields.taskStart || state.cfg.start || '',
    });
    setState({ ...state, tasks: [...state.tasks, task] });
    repository.save(getState());
    return task;
  }

  function removeTask(id) {
    const state = getState();
    setState({ ...state, tasks: state.tasks.filter(t => t.id !== id) });
    repository.save(getState());
  }

  /**
   * Sincroniza campos editáveis da tarefa (vem do DOM lido pelo renderer).
   * @param {string} id
   * @param {Partial<import('../../domain/entities/task.js').Task>} fields
   */
  function updateTask(id, fields) {
    const state = getState();
    const tasks = state.tasks.map(t => t.id === id ? { ...t, ...fields } : t);
    setState({ ...state, tasks });
    repository.save(getState());
  }

  /**
   * Substitui toda a lista de tarefas (vem de syncTasksFromDOM).
   * @param {import('../../domain/entities/task.js').Task[]} tasks
   */
  function setTasks(tasks) {
    const state = getState();
    setState({ ...state, tasks });
    repository.save(getState());
  }

  function getValidTasks() {
    return getState().tasks.filter(isValidTask);
  }

  return { addTask, removeTask, updateTask, setTasks, getValidTasks };
}
