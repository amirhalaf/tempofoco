import { DEVELOPMENT_PATHS }               from '../../../domain/entities/player.js';
import { orderByPath, resolveFocusPath }   from '../../../domain/services/focusPath.js';
import { PATH_OF }                         from './onboardingRenderer.js';

/**
 * O4 — personalização visual do Início pelo caminho de desenvolvimento.
 * Só apresentação: nada é gravado, nada some, nenhum hábito liga/desliga.
 *
 *  - Ordem: os elementos com `data-path-key` dentro de cada
 *    `[data-path-order]` são reordenados no DOM com `orderByPath` (as
 *    prioridades do caminho sobem; o resto mantém a ordem original do HTML,
 *    guardada em `data-path-index` na primeira vez). Mover no DOM, e não com
 *    `order` do CSS, mantém a ordem do Tab e do leitor de tela igual à da
 *    tela. Elementos sem `data-path-key` (o cartão do jogador) ficam antes.
 *    Equilíbrio, sem caminho ou caminho inválido → ordem original do HTML.
 *  - Destaque: os priorizados ganham `.is-path-priority` e a etiqueta
 *    "🧭 Seu caminho" (texto, não só cor).
 *  - `#inicio-path`: com caminho, o selo "❤️ Caminho da Saúde" e "Trocar";
 *    jogador antigo (com classe, sem caminho), um convite discreto para
 *    escolher em Configurações. Sem classe (onboarding pendente) → nada.
 *
 * @param {{ getState: () => any }} deps
 */
export function createPathPersonalizer({ getState }) {
  const TAG_CLASS = 'path-tag';

  /** Prioridades do caminho atual (lista vazia = ordem original). */
  function priorities() {
    const path = resolveFocusPath(getState().player);
    return path ? DEVELOPMENT_PATHS[path].priorities : [];
  }

  function applyInicio() {
    const path = resolveFocusPath(getState().player);
    document.querySelectorAll('#inicio-view [data-path-order]').forEach((box) => _reorder(box, path));
    _renderBadge(path);
  }

  function _reorder(box, path) {
    const keyed = [...box.children].filter((el) => el.dataset.pathKey);
    keyed.forEach((el, i) => { if (el.dataset.pathIndex === undefined) el.dataset.pathIndex = String(i); });
    const original = keyed.slice().sort((a, b) => Number(a.dataset.pathIndex) - Number(b.dataset.pathIndex));
    const ordered  = orderByPath(original, path, (el) => el.dataset.pathKey);
    const prio     = path ? DEVELOPMENT_PATHS[path].priorities : [];
    // Só move se a ordem mudou: mexer no DOM tiraria o foco de quem está nele.
    const same = ordered.every((el, i) => el === keyed[i]);
    if (!same) ordered.forEach((el) => box.appendChild(el));
    ordered.forEach((el) => _mark(el, prio.includes(el.dataset.pathKey)));
  }

  function _mark(el, on) {
    el.classList.toggle('is-path-priority', on);
    // Cartões de hábito (data-path-tag="css"): o conteúdo é redesenhado por
    // innerHTML (inclusive o formulário de ajustes da Água), então a etiqueta
    // vem do CSS (.is-path-priority::before), presa à classe do cartão.
    if (el.dataset.pathTag === 'css') return;
    let tag = el.querySelector(`:scope > .${TAG_CLASS}`);
    if (on && !tag) {
      tag = document.createElement('span');
      tag.className = TAG_CLASS;
      tag.textContent = '🧭 Seu caminho';
      el.appendChild(tag);
    } else if (!on && tag) {
      tag.remove();
    }
  }

  function _renderBadge(path) {
    const el = document.getElementById('inicio-path');
    if (!el) return;
    const player = getState().player;
    if (path) {
      const p = DEVELOPMENT_PATHS[path];
      el.className = 'inicio-path inicio-path--badge';
      el.dataset.path = path;
      el.innerHTML = `
        <span class="inicio-path-chip"><span aria-hidden="true">${p.icon}</span> Caminho ${PATH_OF[path]}</span>
        <button type="button" class="inicio-path-link" aria-label="Trocar o caminho de desenvolvimento em Configurações" onclick="navTo('config')">Trocar</button>`;
      el.hidden = false;
    } else if (player?.hasChosenClass === true) {
      el.className = 'inicio-path inicio-path--invite';
      delete el.dataset.path;
      el.innerHTML = `
        <span class="inicio-path-text">🧭 Novidade: escolha um caminho de desenvolvimento para destacar o que importa para você. É opcional.</span>
        <button type="button" class="inicio-path-link" aria-label="Escolher um caminho de desenvolvimento em Configurações" onclick="navTo('config')">Escolher caminho</button>`;
      el.hidden = false;
    } else {
      el.hidden = true;
      el.innerHTML = '';
    }
  }

  return { applyInicio, priorities };
}
