/**
 * @param {{ getState, useCases: { configUC } }} ctx
 */
export function createConfigController({ getState, useCases }) {
  const { configUC } = useCases;

  /** Lê os sliders, atualiza labels e persiste em S.cfg */
  function updateSesDur() {
    const sessionMins = parseInt(document.getElementById('ses-dur').value)   || 25;
    const breakMins   = parseInt(document.getElementById('ses-break').value) || 5;

    document.getElementById('ses-dur-lbl').textContent   = `${sessionMins}min`;
    document.getElementById('ses-break-lbl').textContent = `${breakMins}min`;

    configUC.updateConfig({ sessionMins, breakMins });
  }

  function readForm() {
    const pomoEl = document.getElementById('cfg-use-pomo');
    return {
      start:        document.getElementById('cfg-start').value,
      exam:         document.getElementById('cfg-exam').value,
      sessionMins:  parseInt(document.getElementById('ses-dur').value)   || 25,
      breakMins:    parseInt(document.getElementById('ses-break').value) || 5,
      usePomodoro:  pomoEl ? pomoEl.checked : true,
    };
  }

  function syncForm() {
    const cfg = getState().cfg;
    const startEl = document.getElementById('cfg-start');
    const examEl  = document.getElementById('cfg-exam');
    const durEl   = document.getElementById('ses-dur');
    const brEl    = document.getElementById('ses-break');
    const durLbl  = document.getElementById('ses-dur-lbl');
    const brLbl   = document.getElementById('ses-break-lbl');
    const pomoEl  = document.getElementById('cfg-use-pomo');
    const pomoSet = document.getElementById('pomo-settings');

    if (startEl && cfg.start) startEl.value = cfg.start;
    if (examEl  && cfg.exam)  examEl.value  = cfg.exam;

    const sessionMins = cfg.sessionMins || 25;
    const breakMins   = cfg.breakMins   || 5;
    if (durEl)  durEl.value = sessionMins;
    if (brEl)   brEl.value  = breakMins;
    if (durLbl) durLbl.textContent = `${sessionMins}min`;
    if (brLbl)  brLbl.textContent  = `${breakMins}min`;

    const usePomo = cfg.usePomodoro !== false;
    if (pomoEl)  pomoEl.checked = usePomo;
    if (pomoSet) pomoSet.style.display = usePomo ? '' : 'none';
  }

  return { updateSesDur, readForm, syncForm };
}
