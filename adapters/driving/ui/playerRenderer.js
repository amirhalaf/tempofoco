import { PLAYER_CLASSES, getPlayerTitle } from '../../../domain/entities/player.js';
import { XP_CONFIG }                      from '../../../shared/constants.js';
import { xpBarPct }                       from '../../../domain/services/xpCalculator.js';
import { esc }                            from '../../../shared/utils.js';

/**
 * @param {{ getState, useCases: { playerUC }, onNameChange?: () => void }} ctx
 *   onNameChange (F3): chamado depois de salvar um nome novo, para quem mostra
 *   o nome fora do cartão (a saudação do Início) atualizar na hora.
 */
export function createPlayerRenderer({ getState, useCases: { playerUC }, onNameChange }) {

  function render() {
    const el = document.getElementById('player-card');
    if (!el) return;

    const { player } = getState();
    const cls      = PLAYER_CLASSES[player.playerClass] || PLAYER_CLASSES.mago;
    const title    = getPlayerTitle(player);
    const xpNeeded = player.level * XP_CONFIG.XP_PER_LEVEL;
    const pct      = xpBarPct(player);

    el.style.setProperty('--cls-color',  cls.color);
    el.style.setProperty('--cls-border', cls.colorBorder);
    el.style.setProperty('--cls-bg',     cls.colorBg);
    el.style.setProperty('--cls-fill',   cls.colorFill);

    el.innerHTML = `
      <div class="player-top">
        <div class="player-avatar">${cls.icon}</div>
        <div class="player-info">
          <div class="player-name" title="Clique para editar">${esc(player.name)}</div>
          <div class="player-class">${cls.label}&ensp;<span class="player-title">${esc(title)}</span></div>
        </div>
        <div class="player-level-badge">Nv.&nbsp;${esc(player.level)}</div>
      </div>
      <div class="player-xp-row">
        <div class="player-xp-track">
          <div class="player-xp-fill" style="width:${pct}%"></div>
        </div>
        <span class="player-xp-label">${esc(player.xp)}&nbsp;/&nbsp;${xpNeeded}&thinsp;XP</span>
      </div>
      <button class="player-change-btn" onclick="openClassPicker()">✦ Trocar classe</button>`;

    el.querySelector('.player-name').addEventListener('click', _startNameEdit);
  }

  function _startNameEdit() {
    const card   = document.getElementById('player-card');
    const nameEl = card?.querySelector('.player-name');
    if (!nameEl || nameEl.querySelector('input')) return;

    const current = getState().player.name;
    let cancelled = false;

    const input = document.createElement('input');
    input.className = 'player-name-input';
    input.maxLength = 25;
    input.value     = current;
    nameEl.innerHTML = '';
    nameEl.appendChild(input);
    input.focus();
    input.select();

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter')  { e.preventDefault(); input.blur(); }
      if (e.key === 'Escape') { cancelled = true; input.blur(); }
    });

    input.addEventListener('blur', () => {
      if (cancelled) {
        nameEl.textContent = current;
      } else {
        const val = input.value.trim() || current;
        playerUC.setName(val);
        nameEl.textContent = getState().player.name;
        onNameChange?.();
      }
      nameEl.addEventListener('click', _startNameEdit);
    });
  }

  /** Shows a floating "+N XP" or "⬆ LEVEL UP!" pop over the card. */
  function showXpFeedback({ gained, didLevelUp }) {
    const el = document.getElementById('player-card');
    if (!el || (!didLevelUp && !(gained > 0))) return;   // XP já recebido antes (Etapa 5): nada a mostrar
    const pop = document.createElement('div');
    pop.className = 'xp-pop' + (didLevelUp ? ' xp-pop--levelup' : '');
    pop.textContent = didLevelUp ? '⬆ LEVEL UP!' : `+${gained} XP`;
    el.appendChild(pop);
    setTimeout(() => pop.remove(), 1100);
  }

  return { render, showXpFeedback };
}
