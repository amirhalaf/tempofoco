/**
 * @param {{ getState, setState, repository, notifier }} ctx
 */
export function makeConfigUseCases({ getState, setState, repository, notifier }) {

  /**
   * Atualiza as configurações gerais (datas, duração de sessão, pausa).
   * @param {{ start?: string, exam?: string, sessionMins?: number, breakMins?: number }} fields
   */
  function updateConfig(fields) {
    const state = getState();
    setState({ ...state, cfg: { ...state.cfg, ...fields } });
    repository.save(getState());
  }

  /**
   * Persiste o passo atual do wizard.
   * @param {number} step
   */
  function setCurrentStep(step) {
    const state = getState();
    setState({ ...state, currentStep: step });
    repository.save(getState());
  }

  return { updateConfig, setCurrentStep };
}
