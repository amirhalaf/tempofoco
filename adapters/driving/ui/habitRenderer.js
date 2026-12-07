import { fmtD, esc, jsArg } from '../../../shared/utils.js';
import { calcTodayAmount } from '../../../domain/services/habitStreakCalculator.js';
import { calcXpReward }    from '../../../domain/services/xpCalculator.js';

/**
 * Renderer genérico de hábito — usado por hábitos simples (Academia, Creatina, etc.).
 * Adaptado ao modo declarado em config.mode:
 *   'boolean' — missão de um clique: pergunta + botão de conclusão
 *   'amount'  — barra de progresso + presets + input manual
 *
 * Handlers globais (window.habitClaim, window.habitAdd, window.habitAddManual)
 * são registrados em main.js.
 *
 * @param {{ habitUC, config: import('../../../shared/constants.js').HABIT_CONFIGS[string] }} _
 */
export function createHabitRenderer({ habitUC, config, containerId }) {

  const _containerId = containerId ?? `${config.id}-card`;

  function render() {
    const el = document.getElementById(_containerId);
    if (!el || el.style.display === 'none') return;

    if (config.mode === 'boolean') {
      _renderBoolean(el);
    } else {
      _renderAmount(el);
    }
  }

  // ── Modo booleano ────────────────────────────────────────────────────────────

  function _renderBoolean(el) {
    const data    = habitUC.getData();
    const today   = fmtD(new Date());
    const claimed = data.claimedDate === today;
    const streak  = data.streak    ?? 0;
    const best    = data.bestStreak ?? 0;
    const xpReward = calcXpReward(streak + 1, config);

    let actionHTML;
    if (claimed) {
      actionHTML = `<div class="wh-goal-met">✅ Missão concluída hoje · 🔥 ${esc(streak)} ${streak === 1 ? 'dia' : 'dias'}</div>`;
    } else {
      actionHTML = `
        <div class="wh-mission-ready" style="flex-direction:column;align-items:flex-start;gap:8px">
          <span class="wh-goal-pending">${config.question}</span>
          <button class="btn btn-primary btn-sm wh-claim-btn" onclick="habitClaim('${jsArg(config.id)}')">
            Concluir missão · +${xpReward} XP
          </button>
        </div>`;
    }

    el.innerHTML = `
      <div class="tool-card-head">
        <span class="tool-card-head-label">${config.icon} ${config.label}</span>
      </div>
      <div class="wh-streaks">
        <div class="wh-streak-item">
          <span class="wh-streak-val">🔥 ${esc(streak)}</span>
          <span class="wh-streak-lbl">Atual</span>
        </div>
        <div class="wh-streak-divider"></div>
        <div class="wh-streak-item">
          <span class="wh-streak-val">🏆 ${esc(best)}</span>
          <span class="wh-streak-lbl">Recorde</span>
        </div>
      </div>
      ${actionHTML}`;
  }

  // ── Modo quantidade ──────────────────────────────────────────────────────────

  function _renderAmount(el) {
    const data      = habitUC.getData();
    const goal      = data.goalAmount;
    const today     = fmtD(new Date());
    const todayAmt  = calcTodayAmount(data.logs, today);
    const goalMet   = todayAmt >= goal;
    const claimed   = data.claimedDate === today;
    const pct       = Math.min(todayAmt / goal, 1);
    const remaining = Math.max(goal - todayAmt, 0);
    const streak    = data.streak    ?? 0;
    const best      = data.bestStreak ?? 0;
    const xpReward  = calcXpReward(streak + 1, config);
    const barColor  = claimed ? 'var(--success)' : goalMet ? 'var(--yellow)' : 'var(--primary)';

    let statusHTML;
    if (claimed) {
      statusHTML = `<span class="wh-goal-met">✅ Meta concluída · 🔥 ${esc(streak)} dias</span>`;
    } else if (goalMet) {
      statusHTML = `<div class="wh-mission-ready">
        <span class="wh-mission-label">⚔️ Pronta · +${xpReward} XP</span>
        <button class="btn btn-primary btn-sm wh-claim-btn" onclick="habitClaim('${jsArg(config.id)}')">Receber recompensa</button>
      </div>`;
    } else {
      statusHTML = `<span class="wh-goal-pending">faltam ${esc(remaining.toLocaleString('pt-BR'))} ${config.unit} · +${xpReward} XP</span>`;
    }

    el.innerHTML = `
      <div class="tool-card-head">
        <span class="tool-card-head-label">${config.icon} ${config.label}</span>
      </div>
      <div class="wh-streaks">
        <div class="wh-streak-item">
          <span class="wh-streak-val">🔥 ${esc(streak)}</span>
          <span class="wh-streak-lbl">Atual</span>
        </div>
        <div class="wh-streak-divider"></div>
        <div class="wh-streak-item">
          <span class="wh-streak-val">🏆 ${esc(best)}</span>
          <span class="wh-streak-lbl">Recorde</span>
        </div>
      </div>
      <div class="wh-progress-wrap">
        <div class="wh-progress-bar">
          <div class="wh-progress-fill" style="width:${Math.round(pct * 100)}%;background:${barColor}"></div>
        </div>
        <div class="wh-progress-label">
          <span>${esc(todayAmt.toLocaleString('pt-BR'))} / ${esc(goal.toLocaleString('pt-BR'))} ${config.unit}</span>
          ${statusHTML}
        </div>
      </div>
      <div class="wh-actions">
        ${config.presets.map(p => `
          <button class="btn btn-ghost btn-sm wh-preset-btn" onclick="habitAdd('${jsArg(config.id)}', ${p})">
            ${config.icon} +${p}
          </button>`).join('')}
      </div>
      <div class="wh-custom-row">
        <input type="number" id="${config.id}-custom-amt" class="wh-custom-input"
          min="1" max="99999" placeholder="ex: ${config.presets[0] ?? 1}"
          onkeydown="if(event.key==='Enter'){event.preventDefault();habitAddManual('${jsArg(config.id)}')}"/>
        <span class="wh-custom-unit">${config.unit}</span>
        <button class="btn btn-primary btn-sm wh-custom-btn" onclick="habitAddManual('${jsArg(config.id)}')">+</button>
      </div>`;
  }

  return { render };
}
