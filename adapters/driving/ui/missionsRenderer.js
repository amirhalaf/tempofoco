import { fmtD, esc, jsArg }             from '../../../shared/utils.js';
import { calcTodayAmount } from '../../../domain/services/habitStreakCalculator.js';
import { calcXpReward }   from '../../../domain/services/xpCalculator.js';

/**
 * Renderer da tela de Missões.
 * habitSources  — () => Array<{ config, habitUC }>  (missões diárias de hábito;
 *                 a ordem da lista é a ordem dentro de cada seção — O4: main.js
 *                 já entrega ordenada pelo caminho de desenvolvimento)
 * annualSources — () => Array<AnnualStats>           (missões anuais sem claim)
 *   AnnualStats: { goal, completed, year }
 * isPriority    — (habitId) => boolean (O4, opcional): missão priorizada pelo
 *                 caminho ganha .msn-card--path e a etiqueta "🧭 Seu caminho".
 */
export function createMissionsRenderer({ habitSources, annualSources = null, isPriority = () => false }) {

  function _classify(config, habitUC) {
    const today     = fmtD(new Date());
    const data      = habitUC.getData();
    const goal      = data.goalAmount;    // meta efetiva (personalizada ou padrão)
    const todayAmt  = calcTodayAmount(data.logs, today);
    const goalMet   = todayAmt >= goal;
    const claimed   = data.claimedDate === today;
    const pct       = Math.min(todayAmt / goal, 1);
    const streak    = data.streak ?? 0;
    const xpReward  = calcXpReward(streak + 1, config);
    const remaining = Math.max(goal - todayAmt, 0);
    return { todayAmt, goalMet, claimed, pct, xpReward, remaining, streak, goal };
  }

  function _dailyCardHTML(config, st) {
    const { todayAmt, goalMet, claimed, pct, xpReward, remaining, streak, goal } = st;
    const prio     = isPriority(config.id) === true;
    const barColor = claimed ? 'var(--success)' : goalMet ? 'var(--yellow)' : 'var(--primary)';

    let statusHTML;
    if (claimed) {
      const streakLabel = streak === 1 ? '1 dia de ofensiva' : `${esc(streak)} dias de ofensiva`;
      statusHTML = `<div class="msn-status msn-status--done">✅ Missão concluída hoje · 🔥 ${streakLabel}</div>`;
    } else if (goalMet) {
      statusHTML = `
        <div class="msn-mission-ready">
          <span class="msn-status msn-status--ready">⚔️ Pronta para concluir · +${xpReward} XP</span>
          <button class="btn btn-primary btn-sm msn-claim-btn" onclick="missionClaim('${jsArg(config.id)}')">Concluir Missão</button>
        </div>`;
    } else {
      statusHTML = `<div class="msn-status msn-status--pending">faltam ${esc(remaining.toLocaleString('pt-BR'))} ${config.unit} · +${xpReward} XP</div>`;
    }

    return `
      <div class="msn-card${claimed ? ' msn-card--done' : ''}${prio ? ' msn-card--path' : ''}" data-habit="${esc(config.id)}">
        <div class="msn-card-head">
          <span class="msn-card-icon">${config.icon}</span>
          <span class="msn-card-label">${config.label}</span>${prio ? '<span class="path-tag">🧭 Seu caminho</span>' : ''}
          <span class="msn-card-prog">${esc(todayAmt.toLocaleString('pt-BR'))} / ${esc(goal.toLocaleString('pt-BR'))} ${config.unit}</span>
        </div>
        <div class="msn-bar-track">
          <div class="msn-bar-fill" style="width:${Math.round(pct * 100)}%;background:${barColor}"></div>
        </div>
        ${statusHTML}
      </div>`;
  }

  function _annualCardHTML(stats) {
    const { goal, completed, year } = stats;
    const pct      = Math.min(completed / Math.max(goal, 1), 1);
    const remaining = Math.max(goal - completed, 0);
    return `
      <div class="msn-card${completed >= goal ? ' msn-card--done' : ''}">
        <div class="msn-card-head">
          <span class="msn-card-icon">📚</span>
          <span class="msn-card-label">Ler ${esc(goal)} ${goal === 1 ? 'livro' : 'livros'} em ${year}</span>
          <span class="msn-card-prog">${esc(completed)} / ${esc(goal)}</span>
        </div>
        <div class="msn-bar-track">
          <div class="msn-bar-fill" style="width:${Math.round(pct * 100)}%;background:${completed >= goal ? 'var(--success)' : 'var(--primary)'}"></div>
        </div>
        ${completed >= goal
          ? `<div class="msn-status msn-status--done">✅ Meta anual atingida! Parabéns!</div>`
          : `<div class="msn-status msn-status--pending">faltam ${remaining} ${remaining === 1 ? 'livro' : 'livros'}</div>`
        }
      </div>`;
  }

  function render() {
    const el = document.getElementById('missions-content');
    if (!el) return;

    const sources = habitSources();
    const pending = [];
    const ready   = [];
    const done    = [];

    sources.forEach(({ config, habitUC }) => {
      const st = _classify(config, habitUC);
      if (st.claimed)      done.push({ config, st });
      else if (st.goalMet) ready.push({ config, st });
      else                 pending.push({ config, st });
    });

    let html = '';

    // ── Seção: Missões Diárias ──────────────────────────────────────────────
    if (ready.length) {
      html += `<div class="msn-section">
        <div class="msn-section-head msn-section-head--ready">⚔️ PRONTAS PARA CONCLUIR</div>
        ${ready.map(({ config, st }) => _dailyCardHTML(config, st)).join('')}
      </div>`;
    }

    const inProgress = [...pending];
    const doneDailies = [...done];

    if (inProgress.length || doneDailies.length) {
      html += `<div class="msn-section">
        <div class="msn-section-head">☀️ MISSÕES DIÁRIAS</div>
        ${inProgress.map(({ config, st }) => _dailyCardHTML(config, st)).join('')}
        ${doneDailies.map(({ config, st }) => _dailyCardHTML(config, st)).join('')}
      </div>`;
    }

    // ── Seção: Missões Anuais ───────────────────────────────────────────────
    if (annualSources) {
      const annuals = annualSources();
      if (annuals.length) {
        html += `<div class="msn-section">
          <div class="msn-section-head">🏆 MISSÕES ANUAIS</div>
          ${annuals.map(_annualCardHTML).join('')}
        </div>`;
      }
    }

    // ── Seção: Em Breve ─────────────────────────────────────────────────────
    html += `<div class="msn-section">
      <div class="msn-section-head">📅 MISSÕES MENSAIS</div>
      <div class="msn-card" style="opacity:.55;pointer-events:none">
        <div class="msn-card-head">
          <span class="msn-card-icon">🚀</span>
          <span class="msn-card-label" style="color:var(--muted)">Em breve…</span>
        </div>
        <div class="msn-status msn-status--pending">Novos desafios mensais chegam em breve.</div>
      </div>
    </div>`;

    el.innerHTML = html;
  }

  function showView() {
    const mv = document.getElementById('missions-view');
    if (mv) mv.style.display = '';
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return { render, showView };
}
