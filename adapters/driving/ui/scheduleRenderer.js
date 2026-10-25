import { STAGE_CFG, DAYS_LBL, MONTHS } from '../../../shared/constants.js';
import { esc, fmtTime } from '../../../shared/utils.js';

/**
 * @param {{ getState, timerDriver, sessionRenderer: { renderFeedback } }} ctx
 */
export function createScheduleRenderer({ getState, timerDriver, sessionRenderer }) {

  function render() {
    const state  = getState();
    const today  = new Date(); today.setHours(0, 0, 0, 0);
    const examD  = new Date(state.cfg.exam + 'T00:00:00');

    const totalSessions = state.schedule.reduce((sum, d) => sum + d.sessions.length, 0);
    const totalHours    = state.schedule.reduce((sum, d) => sum + d.totalStudyMins, 0) / 60;
    const daysLeft      = Math.max(0, Math.round((examD - today) / 86400000));
    const totalDone     = Object.values(state.completions).filter(v => v === 'done').length;
    const completePct   = totalSessions > 0 ? Math.round((totalDone / totalSessions) * 100) : 0;

    // Stats
    document.getElementById('stats-row').innerHTML = `
      <div class="stat-c"><div class="stat-v">${state.schedule.length}</div><div class="stat-l">Dias de Estudo</div></div>
      <div class="stat-c"><div class="stat-v">${Math.round(totalHours)}h</div><div class="stat-l">Total de Horas</div></div>
      <div class="stat-c"><div class="stat-v">${totalSessions}</div><div class="stat-l">Sessões de Estudo</div></div>
      <div class="stat-c"><div class="stat-v">${daysLeft}</div><div class="stat-l">Dias p/ Prova</div></div>
      <div class="stat-c"><div class="stat-v">${completePct}%</div><div class="stat-l">Concluído</div></div>`;

    // Legenda de cores
    const seenTasks = new Set();
    let legendHtml  = '';
    state.schedule.forEach(day => {
      day.sessions.forEach(ses => {
        if (!seenTasks.has(ses.taskId)) {
          seenTasks.add(ses.taskId);
          legendHtml += `<div class="leg-item"><div class="leg-dot" style="background:${ses.color}"></div><span>${esc(ses.taskName)}</span></div>`;
        }
      });
    });
    document.getElementById('legend-row').innerHTML = legendHtml;

    // Banner de sessões perdidas
    const missedCount = Object.values(state.completions).filter(v => v === 'missed').length;
    const banner      = document.getElementById('missed-banner');
    banner.classList.toggle('show', missedCount > 0);
    if (missedCount > 0) {
      document.getElementById('missed-text').textContent = `${missedCount} sessão(ões) marcada(s) como perdida(s).`;
    }

    // Cards de dias
    const dayList = document.getElementById('day-list');
    dayList.innerHTML = '';

    state.schedule.forEach((day, idx) => {
      const date      = day.date;
      const isToday   = date.getTime() === today.getTime();
      const isPast    = date < today;
      const allDone   = day.sessions.length > 0 && day.sessions.every(s => state.completions[s.id] === 'done');
      const hasMissed = day.sessions.some(s => state.completions[s.id] === 'missed');
      const missedCnt = day.sessions.filter(s => state.completions[s.id] === 'missed').length;

      const dateStr    = `${DAYS_LBL[date.getDay()]}, ${date.getDate()} de ${MONTHS[date.getMonth()]}`;
      const todayBadge = isToday ? ' <span style="color:var(--success);font-size:.72rem;font-weight:700">● Hoje</span>' : '';
      const badgeClass = allDone ? 'day-ok' : hasMissed ? 'day-warn' : 'day-badge';
      const badgeText  = allDone ? '✅ Concluído' : hasMissed ? `⚠️ ${missedCnt} perdida(s)` : `🕐 ${fmtTime(day.totalStudyMins)}`;

      const sessionsHtml = day.sessions.map(ses => buildSessionHTML(ses, state)).join('');

      const card = document.createElement('div');
      card.className = 'day-card' + (isToday ? ' today' : '');
      card.innerHTML = `
        <div class="day-head" role="button" tabindex="0" aria-expanded="true" onclick="toggleDay(this)">
          <div class="day-info">
            <div class="day-num">${idx + 1}</div>
            <div>
              <div class="day-title">${dateStr}${todayBadge}</div>
              <div class="day-sub">${day.sessions.length} sessão(ões) de estudo &nbsp;·&nbsp; ${fmtTime(day.totalStudyMins)}</div>
            </div>
          </div>
          <div class="day-meta">
            <span class="${badgeClass}">${badgeText}</span>
            <span class="day-toggle">▾</span>
          </div>
        </div>
        <div class="day-body">${sessionsHtml}</div>`;

      if (!isToday && !isPast && idx > 0) {
        card.classList.add('collapsed');
        card.querySelector('.day-head').setAttribute('aria-expanded', 'false');   // AUD-09
      }
      dayList.appendChild(card);
    });

    // Card do dia da prova
    const examCard = document.createElement('div');
    examCard.className = 'day-card exam-day';
    examCard.innerHTML = `
      <div class="day-head" style="cursor:default">
        <div class="day-info">
          <div class="day-num">🎯</div>
          <div>
            <div class="day-title">${DAYS_LBL[examD.getDay()]}, ${examD.getDate()} de ${MONTHS[examD.getMonth()]}</div>
            <div class="day-sub">Dia da prova / prazo final</div>
          </div>
        </div>
        <span class="day-badge day-warn">📝 PROVA</span>
      </div>
      <div class="day-body">
        <div class="session" style="background:rgba(250,112,154,.07);border-color:rgba(250,112,154,.2)">
          <div style="font-size:1.3rem">🚀</div>
          <div style="flex:1">
            <div class="ses-name">Você está preparado!</div>
            <div style="font-size:.78rem;color:var(--muted);margin-top:3px">Descanse bem na noite anterior. Confie no seu planejamento.</div>
          </div>
        </div>
      </div>`;
    dayList.appendChild(examCard);

    sessionRenderer.renderFeedback();
  }

  function buildSessionHTML(session, state) {
    const completionState = state.completions[session.id];
    const isDone   = completionState === 'done';
    const isMissed = completionState === 'missed';

    let stateClass = isDone ? ' done-s' : isMissed ? ' missed-s' : '';
    if (session.rescheduled) stateClass += ' rescheduled-s';

    const stageInfo    = STAGE_CFG[session.stage] || { icon: '📖', label: session.stage };
    const energyClass  = { alta: 'sb-e-alta', media: 'sb-e-media', baixa: 'sb-e-baixa' }[session.energy] || 'sb-e-media';
    const energyLabel  = { alta: '⚡ Alta', media: '💡 Média', baixa: '😌 Baixa' }[session.energy] || '💡 Média';

    const tickIcon  = isDone ? '✓ Feito' : isMissed ? '✕ Perdido' : '○ Concluir';
    const tickClass = isDone ? ' ticked' : isMissed ? ' missed' : '';
    const tickTitle = isDone ? 'Desmarcar' : isMissed ? 'Marcar como feito' : 'Marcar como concluído';

    const reschedBadge  = session.rescheduled
      ? `<span class="ses-badge sb-resched">📋 Reposição</span>` : '';
    // No máximo uma reposição por sessão (AUD-02): sem botão quando ela já existe.
    const hasReplacement = state.schedule.some(d => d.sessions.some(s => s.reschedFromId === session.id));
    const rescheduleBtn = isMissed && !hasReplacement
      ?`<button class="resched-btn" onclick="rescheduleSession('${session.id}')">↩ Tentar novamente</button>` : '';

    const durMins = session.sessionMins || state.cfg.sessionMins || 25;
    const usePomo = state.cfg.usePomodoro !== false;

    // Estado do timer para esta sessão
    const activeId     = timerDriver.getActiveSessionId();
    const isThisTimer  = activeId === session.id;
    const otherRunning = activeId !== null && !isThisTimer;

    let durBadgeText  = `🍅 Pomodoro ${durMins}min`;
    let durBadgeExtra = '';
    if (isThisTimer) {
      durBadgeText  = `🍅 --:--`;
      durBadgeExtra = ' sb-dur-running';
    }

    const timerBtnText  = isThisTimer ? '⏸ Em andamento' : '▶ Iniciar';
    const timerBtnClass = isThisTimer
      ? 'timer-btn timer-running'
      : otherRunning ? 'timer-btn timer-dimmed' : 'timer-btn';
    const timerBtnClick = isThisTimer
      ? `stopPomodoro()`
      : `startPomodoro('${session.id}', ${durMins})`;

    const durBadgeHtml = usePomo
      ? `<span class="ses-badge sb-dur${durBadgeExtra}" id="tdur-${session.id}">${durBadgeText}</span>`
      : '';
    const timerBtnHtml = usePomo
      ? `<button class="${timerBtnClass}" id="tbtn-${session.id}" onclick="${timerBtnClick}">${timerBtnText}</button>`
      : '';

    return `
      <div class="session${stateClass}" id="ses-${session.id}">
        <div class="ses-color" style="background:${session.color}"></div>
        <div class="ses-info">
          <div class="ses-name">${esc(session.taskName)}</div>
          <div class="ses-dur-row">
            ${durBadgeHtml}
            <span class="ses-badge sb-stage">${stageInfo.icon} ${stageInfo.label}</span>
            ${reschedBadge}
            ${timerBtnHtml}
          </div>
          <div class="ses-meta">
            <span class="ses-badge sb-time">🕐 ${session.startTime}–${session.endTime}</span>
            <span class="ses-badge ${energyClass}">${energyLabel}</span>
            ${rescheduleBtn}
          </div>
        </div>
        <div class="ses-actions">
          <button class="tick-btn${tickClass}" onclick="toggleSession('${session.id}')" title="${tickTitle}">
            ${tickIcon}
          </button>
        </div>
      </div>`;
  }

  return { render, buildSessionHTML };
}
