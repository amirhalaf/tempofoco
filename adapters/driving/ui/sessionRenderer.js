import { esc } from '../../../shared/utils.js';

/**
 * Renderiza a seção de análise de desempenho (feedback) no cronograma.
 * Também contém updateTimerDisplay — chamado por onTick do timerDriver.
 *
 * @param {{ getState, timerDriver }} ctx
 */
export function createSessionRenderer({ getState, timerDriver }) {

  function renderFeedback() {
    const state = getState();
    const fb    = document.getElementById('fb-section');
    if (!fb || !state.schedule.length) { if (fb) fb.innerHTML = ''; return; }

    // Progresso por tarefa
    const taskStats = {};
    state.tasks.forEach(t => {
      taskStats[t.id] = { name: t.name, color: t.color, total: 0, done: 0 };
    });

    // Eficiência por nível de energia
    const energyStats = { alta: { total: 0, done: 0 }, media: { total: 0, done: 0 }, baixa: { total: 0, done: 0 } };

    state.schedule.forEach(day => {
      day.sessions.forEach(ses => {
        if (taskStats[ses.taskId]) {
          taskStats[ses.taskId].total++;
          if (state.completions[ses.id] === 'done') taskStats[ses.taskId].done++;
        }
        const level = ses.energy || 'media';
        energyStats[level].total++;
        if (state.completions[ses.id] === 'done') energyStats[level].done++;
      });
    });

    // Insights automáticos
    const insights = [];
    const bestEnergy = Object.entries(energyStats)
      .filter(([, v]) => v.total > 0)
      .sort(([, a], [, b]) => (b.done / b.total) - (a.done / a.total))[0];

    if (bestEnergy) {
      const [level, stats] = bestEnergy;
      const pct   = stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0;
      const label = { alta: '⚡ Alta', media: '💡 Média', baixa: '😌 Baixa' }[level];
      if (pct > 0) {
        insights.push({ icon: '🏆', text: `Você é mais produtivo nos períodos de energia ${label} (${pct}% de conclusão).` });
      }
    }

    const totalDone = Object.values(state.completions).filter(v => v === 'done').length;
    const totalSes  = state.schedule.reduce((s, d) => s + d.sessions.length, 0);

    if (totalSes > 0) {
      const pct = Math.round((totalDone / totalSes) * 100);
      if (pct >= 80)      insights.push({ icon: '🌟', text: `Excelente! ${pct}% das sessões concluídas. Continue assim!` });
      else if (pct >= 50) insights.push({ icon: '📈', text: `Bom progresso: ${pct}% concluídas. Você está no caminho certo.` });
      else if (pct > 0)   insights.push({ icon: '💪', text: `${pct}% concluídas. Mantenha a consistência diária para recuperar o ritmo.` });
      else                insights.push({ icon: '🚀', text: 'Cronograma pronto! Inicie sua primeira sessão Pomodoro.' });
    }

    const laggingTasks = Object.values(taskStats)
      .filter(t => t.total > 2 && (t.done / t.total) < 0.3);
    if (laggingTasks.length > 0) {
      insights.push({ icon: '⚠️', text: `"${esc(laggingTasks[0].name)}" está com progresso baixo. Considere priorizar esta matéria.` });
    }

    const taskRowsHtml = Object.values(taskStats).filter(t => t.total > 0).map(t => {
      const pct = Math.round((t.done / t.total) * 100);
      return `<div class="progress-row">
        <div style="display:flex;align-items:center;gap:6px;flex:1;min-width:0">
          <div class="leg-dot" style="background:${t.color};flex-shrink:0"></div>
          <span class="pr-label">${esc(t.name)}</span>
        </div>
        <div style="flex:1;margin:0 8px">
          <div class="progress-bar"><div class="progress-fill" style="width:${pct}%;background:linear-gradient(90deg,${t.color},${t.color}99)"></div></div>
        </div>
        <span class="pr-pct">${pct}%</span>
      </div>`;
    }).join('');

    const energyRowsHtml = Object.entries(energyStats).map(([level, stats]) => {
      const pct   = stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0;
      const label = { alta: '⚡ Alta', media: '💡 Média', baixa: '😌 Baixa' }[level];
      const color = { alta: 'var(--success)', media: 'var(--primary)', baixa: 'var(--warn)' }[level];
      return `<div class="progress-row">
        <span class="pr-label">${label}</span>
        <div style="flex:1;margin:0 8px">
          <div class="progress-bar"><div class="progress-fill" style="width:${pct}%;background:${color}"></div></div>
        </div>
        <span class="pr-pct">${stats.total > 0 ? pct + '%' : '—'}</span>
      </div>`;
    }).join('');

    const insightsHtml = insights.map(i =>
      `<div class="insight-row"><span class="insight-icon">${i.icon}</span><span>${i.text}</span></div>`
    ).join('');

    fb.innerHTML = `
      <hr class="sep" style="margin-bottom:24px"/>
      <div class="ctitle" style="margin-bottom:16px"><span class="ic">📊</span> Análise de Desempenho</div>
      <div class="fb-grid">
        ${taskRowsHtml ? `<div class="fb-card"><div class="fb-title">📚 Progresso por Matéria</div>${taskRowsHtml}</div>` : ''}
        ${energyRowsHtml ? `<div class="fb-card"><div class="fb-title">⚡ Eficiência por Energia</div>${energyRowsHtml}</div>` : ''}
        ${insightsHtml ? `<div class="fb-card"><div class="fb-title">💡 Insights Inteligentes</div>${insightsHtml}</div>` : ''}
      </div>`;
  }

  /**
   * Atualiza apenas o badge e o botão da sessão ativa no timer.
   * Chamado a cada segundo pelo onTick do timerDriver — sem re-render completo.
   *
   * @param {string} sessionId
   * @param {number} remaining - segundos restantes
   */
  function updateTimerDisplay(sessionId, remaining) {
    const badge = document.getElementById(`tdur-${sessionId}`);
    const btn   = document.getElementById(`tbtn-${sessionId}`);
    if (!badge || !btn) return;

    const m = String(Math.floor(remaining / 60)).padStart(2, '0');
    const s = String(remaining % 60).padStart(2, '0');

    badge.textContent = `🍅 ${m}:${s}`;
    badge.classList.add('sb-dur-running');

    btn.textContent = '⏸ Em andamento';
    btn.classList.add('timer-running');
    btn.setAttribute('onclick', 'stopPomodoro()');
  }

  /**
   * Restaura o badge e botão de uma sessão para o estado "parado".
   * Chamado quando stopPomodoro() retorna o prevId.
   */
  function resetTimerDisplay(sessionId, durMins) {
    const badge = document.getElementById(`tdur-${sessionId}`);
    const btn   = document.getElementById(`tbtn-${sessionId}`);
    if (badge) {
      badge.textContent = `🍅 Pomodoro ${durMins}min`;
      badge.classList.remove('sb-dur-running');
    }
    if (btn) {
      btn.textContent = '▶ Iniciar';
      btn.classList.remove('timer-running');
      btn.setAttribute('onclick', `startPomodoro('${sessionId}', ${durMins})`);
    }
  }

  return { renderFeedback, updateTimerDisplay, resetTimerDisplay };
}
