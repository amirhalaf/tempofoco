import { createGrade } from '../../domain/entities/grade.js';

/**
 * @param {{ getState, setState, repository, notifier }} ctx
 */
export function makeGradeUseCases({ getState, setState, repository, notifier }) {

  /**
   * Valida e adiciona uma nota ao estado.
   * @param {{ subject: string, value: number, maxValue: number, date: string }} fields
   * @returns {boolean} true se adicionada com sucesso
   */
  function addGrade({ subject, value, maxValue, date }) {
    if (!subject)                  { notifier.notify('Informe a matéria.', 'err'); return false; }
    if (isNaN(value) || value < 0){ notifier.notify('Informe a nota obtida.', 'err'); return false; }
    if (value > maxValue)          { notifier.notify('A nota não pode ser maior que a nota máxima.', 'err'); return false; }
    if (!date)                     { notifier.notify('Informe a data.', 'err'); return false; }

    const grade  = createGrade({ subject, value, maxValue, date });
    const state  = getState();
    const grades = [...state.grades, grade]
      .sort((a, b) => b.date.localeCompare(a.date)); // mais recentes primeiro

    setState({ ...state, grades });
    repository.save(getState());
    notifier.notify('Nota registrada!', 'ok');
    return true;
  }

  function removeGrade(id) {
    const state = getState();
    setState({ ...state, grades: state.grades.filter(g => g.id !== id) });
    repository.save(getState());
  }

  return { addGrade, removeGrade };
}
