import { esc, jsArg } from '../../../shared/utils.js';

/**
 * Botões com metas prontas ao lado de um campo de meta (água e livros). Só
 * preenchem o campo; quem grava é o "Salvar". Handlers (goalPick, goalSync) em
 * main.js. `inputId` é sempre um id fixo do app, nunca dado do usuário.
 * @param {{ inputId:string, presets:number[], current:number, unit:string }} _
 */
export function goalPresetsHTML({ inputId, presets, current, unit }) {
  return `<div class="goal-presets" role="group" aria-label="Metas prontas">
    ${presets.map((p) => `
      <button type="button" class="btn btn-ghost btn-sm goal-preset" data-goal-for="${esc(inputId)}" data-goal="${p}"
        aria-pressed="${p === current}" onclick="goalPick('${jsArg(inputId)}',${p})">${p.toLocaleString('pt-BR')} ${unit}</button>`).join('')}
  </div>`;
}

/** Marca o botão que corresponde ao valor do campo. */
export function syncGoalPresets(inputId) {
  const value = document.getElementById(inputId)?.value;
  document.querySelectorAll(`[data-goal-for="${inputId}"]`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.goal === value)));
}

/** Preenche o campo com a meta escolhida. */
export function pickGoalPreset(inputId, value) {
  const input = document.getElementById(inputId);
  if (!input) return;
  input.value = value;
  input.removeAttribute('aria-invalid');
  syncGoalPresets(inputId);
}
