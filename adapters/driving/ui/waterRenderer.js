import { fmtD, esc, jsArg } from '../../../shared/utils.js';
import { DAYS_LBL }          from '../../../shared/constants.js';
import {
  calcTodayAmount,
  buildWeekHistory,
} from '../../../domain/services/habitStreakCalculator.js';
import { calcXpReward } from '../../../domain/services/xpCalculator.js';
import { goalPresetsHTML } from './goalPresets.js';

/**
 * Renderer do card de Ofensiva da Água (Início e Saúde).
 * Handlers globais (window.waterAdd, window.waterSettings*) são registrados em main.js.
 * @param {{ habitUC, config: import('../../../shared/constants.js').HABIT_CONFIGS[string] }} _
 */
export function createWaterRenderer({ habitUC, config, containerId = 'water-card' }) {

  // Início e Saúde ficam no DOM ao mesmo tempo: cada cartão precisa do próprio id.
  const customInputId  = `${containerId}-custom-amt`;
  const goalInputId    = `${containerId}-goal`;
  const enabledInputId = `${containerId}-enabled`;
  let _settingsOpen = false;

  function _presetLabel(p) {
    return p >= 1000 ? `${p / 1000}L` : `${p}ml`;
  }

  function _weekHTML(completedDates, today) {
    return buildWeekHistory(completedDates, today).map(({ date, done, isToday }) => {
      const dayOfWeek = new Date(date + 'T00:00:00').getDay();
      return `<div class="wh-day${isToday ? ' wh-today' : ''}">
        <span class="wh-dot">${done ? config.icon : '○'}</span>
        <span class="wh-lbl">${DAYS_LBL[dayOfWeek]}</span>
      </div>`;
    }).join('');
  }

  function _logsHTML(logs, today) {
    const todayLogs = logs.filter(l => l.date === today);
    if (todayLogs.length === 0) return '';
    return `
      <div class="wh-logs">
        <div class="wh-logs-head">Hoje</div>
        ${todayLogs.map(l => `
          <div class="wh-log-item">
            <span class="wh-log-icon">${config.icon}</span>
            <span class="wh-log-amt">+${esc(l.amount.toLocaleString('pt-BR'))} ${config.unit}</span>
            <button class="diary-icon-btn wh-log-del" onclick="waterRemoveLog('${jsArg(l.id)}')" title="Remover">🗑️</button>
          </div>`).join('')}
      </div>`;
  }

  function _settingsFormHTML(goal, enabled) {
    return `
      <div class="wh-settings-form">
        <div class="wh-settings-title">⚙️ Configurações</div>
        <div class="wh-settings-row">
          <label class="wh-settings-label" for="${goalInputId}">Meta diária (${config.unit})</label>
          <input id="${goalInputId}" type="number" class="wh-settings-input"
            min="${config.goalMin}" max="${config.goalMax}" step="1" inputmode="numeric" value="${esc(goal)}"
            oninput="goalSync('${jsArg(goalInputId)}')"
            onkeydown="if(event.key==='Enter'){waterSaveSettings();event.preventDefault()}"/>
        </div>
        ${goalPresetsHTML({ inputId: goalInputId, presets: config.goalPresets, current: goal, unit: config.unit })}
        <div class="wh-settings-row">
          <label class="wh-settings-label" for="${enabledInputId}">Hábito ativo</label>
          <input id="${enabledInputId}" type="checkbox" ${enabled ? 'checked' : ''}/>
        </div>
        <div class="wh-settings-actions">
          <button class="btn btn-ghost btn-sm" onclick="waterCloseSettings()">Cancelar</button>
          <button class="btn btn-primary btn-sm" onclick="waterSaveSettings()">Salvar</button>
        </div>
      </div>`;
  }

  function render() {
    const el = document.getElementById(containerId);
    if (!el) return;

    const data       = habitUC.getData();
    const goal       = data.goalAmount;    // meta efetiva (personalizada ou padrão)
    const enabled    = data.enabled;
    const today      = fmtD(new Date());
    const streak     = data.streak ?? 0;
    const bestStreak = data.bestStreak ?? 0;

    const header = `
      <div class="tool-card-head">
        <span class="tool-card-head-label">${config.icon} Ofensiva da Água</span>
        <button class="tool-card-head-btn" onclick="waterOpenSettings()" title="Configurações">⚙️</button>
      </div>`;

    if (_settingsOpen) {
      el.style.display = '';
      el.innerHTML = header + _settingsFormHTML(goal, enabled);
      requestAnimationFrame(() => document.getElementById(goalInputId)?.focus());
      return;
    }

    if (!enabled) {
      el.innerHTML = '';
      el.style.display = 'none';
      return;
    }
    el.style.display = '';

    const todayAmt  = calcTodayAmount(data.logs, today);
    const goalMet   = todayAmt >= goal;
    const claimed   = data.claimedDate === today;
    const pct       = Math.min(todayAmt / goal, 1);
    const remaining = Math.max(goal - todayAmt, 0);
    const xpReward  = calcXpReward(streak + 1, config);
    const barColor  = claimed ? 'var(--success)' : goalMet ? 'var(--yellow)' : 'var(--primary)';

    let statusHTML;
    if (claimed) {
      statusHTML = `<span class="wh-goal-met">✅ Missão concluída hoje</span>`;
    } else if (goalMet) {
      statusHTML = `<div class="wh-mission-ready">
        <span class="wh-mission-label">⚔️ Pronta para concluir · +${xpReward} XP</span>
        <button class="btn btn-primary btn-sm wh-claim-btn" onclick="waterClaim()">Receber recompensa</button>
      </div>`;
    } else {
      statusHTML = `<span class="wh-goal-pending">faltam ${esc(remaining.toLocaleString('pt-BR'))} ${config.unit} · +${xpReward} XP</span>`;
    }

    el.innerHTML = `${header}
      <div class="wh-streaks">
        <div class="wh-streak-item">
          <span class="wh-streak-val">🔥 ${esc(streak)}</span>
          <span class="wh-streak-lbl">Atual</span>
        </div>
        <div class="wh-streak-divider"></div>
        <div class="wh-streak-item">
          <span class="wh-streak-val">🏆 ${esc(bestStreak)}</span>
          <span class="wh-streak-lbl">Recorde</span>
        </div>
      </div>
      <div class="wh-week">${_weekHTML(data.completedDates ?? [], today)}</div>
      <div class="wh-progress-wrap">
        <div class="wh-progress-bar">
          <div class="wh-progress-fill" style="width:${Math.round(pct * 100)}%;background:${barColor}"></div>
        </div>
        <div class="wh-progress-label">
          <span>${esc(todayAmt.toLocaleString('pt-BR'))} / ${esc(goal.toLocaleString('pt-BR'))} ${config.unit}</span>
          ${statusHTML}
        </div>
        <button type="button" class="wh-goal-edit" onclick="waterOpenSettings()">🎯 Meta diária: ${esc(goal.toLocaleString('pt-BR'))} ${config.unit} · alterar</button>
      </div>
      <div class="wh-actions">
        ${config.presets.map(p => `
          <button class="btn btn-ghost btn-sm wh-preset-btn" onclick="waterAdd(${p})">
            ${config.icon} +${_presetLabel(p)}
          </button>`).join('')}
      </div>
      <div class="wh-custom-row">
        <input type="number" id="${customInputId}" class="wh-custom-input"
          min="1" max="${config.manualMax}" step="1" inputmode="numeric" placeholder="ex: 300"
          onkeydown="if(event.key==='Enter'){event.preventDefault();waterAddManual('${jsArg(customInputId)}')}"/>
        <span class="wh-custom-unit">${config.unit}</span>
        <button class="btn btn-primary btn-sm wh-custom-btn" onclick="waterAddManual('${jsArg(customInputId)}')">Adicionar</button>
      </div>
      ${_logsHTML(data.logs, today)}`;
  }

  function openSettings()  { _settingsOpen = true;  render(); }
  function closeSettings() { _settingsOpen = false; render(); }

  /** Fecha o formulário sem redesenhar (troca de tela). */
  function resetSettings() { _settingsOpen = false; }
  /** Campos do formulário DESTE cartão (cada cartão tem os próprios ids). */
  function settingsInputs() {
    return { goal: document.getElementById(goalInputId), enabled: document.getElementById(enabledInputId) };
  }

  return { render, openSettings, closeSettings, resetSettings, settingsInputs };
}
