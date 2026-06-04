import { createRoutineBlock } from '../../domain/entities/routineBlock.js';
import { t2m } from '../../shared/utils.js';
import { DAYS_KEY } from '../../shared/constants.js';

/**
 * @param {{ getState, setState, repository, notifier }} ctx
 */
export function makeRoutineUseCases({ getState, setState, repository, notifier }) {

  /**
   * Salva um bloco de rotina (cria novo ou atualiza existente se editId informado).
   * @param {{ name, cat, start, end, days: string[], editId?: string }} formData
   * @returns {boolean} true se salvo com sucesso
   */
  function saveRoutineBlock({ name, cat, start, end, days, editId }) {
    if (!name || !start || !end) {
      notifier.notify('Preencha todos os campos do compromisso.', 'err');
      return false;
    }
    if (t2m(start) >= t2m(end)) {
      notifier.notify('O horário de início deve ser antes do horário de fim.', 'err');
      return false;
    }

    // Se nenhum dia foi marcado, aplica a todos
    const resolvedDays = days.length === 0 ? [...DAYS_KEY] : days;

    const state = getState();

    if (editId) {
      const routine = state.routine.map(r =>
        r.id === editId ? { ...r, name, cat, start, end, days: resolvedDays } : r
      );
      setState({ ...state, routine });
    } else {
      const block = createRoutineBlock({ name, cat, start, end, days: resolvedDays });
      setState({ ...state, routine: [...state.routine, block] });
    }

    repository.save(getState());
    return true;
  }

  function removeRoutineBlock(id) {
    const state = getState();
    setState({ ...state, routine: state.routine.filter(r => r.id !== id) });
    repository.save(getState());
  }

  return { saveRoutineBlock, removeRoutineBlock };
}
