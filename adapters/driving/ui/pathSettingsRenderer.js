import { DEVELOPMENT_PATHS }  from '../../../domain/entities/player.js';
import { resolveFocusPath }   from '../../../domain/services/focusPath.js';
import { esc, jsArg }         from '../../../shared/utils.js';
import { PATH_COLORS }        from './onboardingRenderer.js';

/**
 * O3 — seção "Caminho de desenvolvimento" das Configurações (#path-box).
 * Mostra os três caminhos; o atual fica com aria-pressed="true" e o selo
 * "Atual". Trocar é livre e grava só `player.focusPath` via
 * `playerUC.setPath` (classe, nome, XP, nível e livro-razão não mudam).
 *
 * A tela sempre é redesenhada a partir do estado: se a gravação falhar
 * (AUD-06) ou o armazenamento estiver bloqueado (AUD-07), o estado não muda,
 * a seleção anterior continua marcada e o aviso de erro vem do repositório.
 * Jogador antigo sem caminho: nenhum marcado, com um texto dizendo isso;
 * nada é gravado só por abrir a tela.
 *
 * @param {{ getState: () => any, useCases: { playerUC } }} deps
 */
export function createPathSettingsRenderer({ getState, useCases: { playerUC } }) {
  let _status = '';   // "Caminho alterado…" só depois de uma troca gravada

  const _box = () => document.getElementById('path-box');

  function render() {
    const box = _box();
    if (!box) return;
    const current = resolveFocusPath(getState().player);
    const cards = Object.values(DEVELOPMENT_PATHS).map((p) => {
      const on = p.id === current;
      return `
        <button type="button" class="class-option path-opt" data-path="${esc(p.id)}"
          style="--opt-color:${PATH_COLORS[p.id]}" aria-pressed="${on}"
          onclick="choosePathSetting('${jsArg(p.id)}')">
          <span class="class-option-icon" aria-hidden="true">${p.icon}</span>
          <span><span class="class-option-name">${esc(p.label)}</span><span class="class-option-motto">${esc(p.description)}</span></span>
          ${on ? '<span class="onb-badge path-current">✓ Atual</span>' : ''}
        </button>`;
    }).join('');
    const state = current
      ? `Caminho atual: <strong>${DEVELOPMENT_PATHS[current].icon} ${esc(DEVELOPMENT_PATHS[current].label)}</strong>.`
      : 'Você ainda não escolheu um caminho. Escolha um abaixo, se quiser.';
    box.innerHTML = `
      <span class="backup-box-title" id="path-box-title">🧭 Caminho de desenvolvimento</span>
      <p class="backup-box-help">Muda só o que aparece primeiro para você. Todas as áreas continuam liberadas, e trocar não custa nada: classe, nome, XP e nível ficam como estão.</p>
      <p class="path-state">${state}</p>
      <div class="class-options path-options" role="group" aria-labelledby="path-box-title">${cards}</div>
      <p class="path-status" role="status">${esc(_status)}</p>`;
  }

  /** @returns {boolean} true se o caminho foi gravado */
  function choose(id) {
    if (resolveFocusPath(getState().player) === id) return true;   // já é o atual: nada a gravar
    const saved = playerUC.setPath(id);
    _status = saved ? `Caminho alterado para ${DEVELOPMENT_PATHS[id].label}.` : '';
    render();
    _box()?.querySelector(`.path-opt[data-path="${CSS.escape(id)}"]`)?.focus();
    return saved;
  }

  /** Ao entrar em Configurações: limpa a mensagem antiga e redesenha. */
  function open() { _status = ''; render(); }

  return { render, open, choose };
}
