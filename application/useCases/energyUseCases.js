import { createEnergySlot } from '../../domain/entities/energySlot.js';

/**
 * @param {{ getState, setState, repository, notifier }} ctx
 */
export function makeEnergyUseCases({ getState, setState, repository, notifier }) {

  function addEnergySlot() {
    const state = getState();
    const slot  = createEnergySlot({ start: '22:00', end: '23:59', level: 'baixa' });
    setState({ ...state, energy: [...state.energy, slot] });
    repository.save(getState());
  }

  function removeEnergySlot(id) {
    const state = getState();
    if (state.energy.length <= 1) {
      notifier.notify('Mantenha pelo menos uma faixa de energia.', 'err');
      return;
    }
    setState({ ...state, energy: state.energy.filter(e => e.id !== id) });
    repository.save(getState());
  }

  /**
   * Substitui todas as faixas de energia (vem de syncEnergy).
   * @param {import('../../domain/entities/energySlot.js').EnergySlot[]} slots
   */
  function setEnergySlots(slots) {
    const state = getState();
    setState({ ...state, energy: slots });
    repository.save(getState());
  }

  return { addEnergySlot, removeEnergySlot, setEnergySlots };
}
