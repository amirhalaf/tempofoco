import { fmtD, esc }          from '../../../shared/utils.js';
import {
  calcTodayAmount,
  buildWeekHistory,
} from '../../../domain/services/habitStreakCalculator.js';
import { calcXpReward } from '../../../domain/services/xpCalculator.js';

/**
 * Card lateral simplificado da Biblioteca (habit de leitura diária).
 * Mais compacto que o water card — mostra livro atual + progresso diário.
 *
 * Handlers globais (window.leituraAdd etc.) são registrados em main.js.
 * @param {{ habitUC, config, bookUC, containerId?: string }} _
 */
export function createLeituraRenderer({ habitUC, config, bookUC, containerId = 'leitura-card' }) {

  function render() {
    const el = document.getElementById(containerId);
    if (!el || el.style.display === 'none') return;

    const data      = habitUC.getData();
    const goal      = data.goalAmount;    // meta efetiva (personalizada ou padrão)
    const today     = fmtD(new Date());
    const todayAmt  = calcTodayAmount(data.logs, today);
    const goalMet   = todayAmt >= goal;
    const claimed   = data.claimedDate === today;
    const pct       = Math.min(todayAmt / goal, 1);
    const remaining = Math.max(goal - todayAmt, 0);
    const streak    = data.streak ?? 0;
    const xpReward  = calcXpReward(streak + 1, config);

    const barColor  = claimed ? 'var(--success)' : goalMet ? 'var(--yellow)' : 'var(--primary)';

    // Livro atual (último livro em leitura)
    const currentBook = bookUC.getCurrentBook();
    const bookHTML = currentBook
      ? `<div class="leit-book-row">
          <div class="leit-book-title">${esc(currentBook.title)}</div>
          <div class="leit-book-prog">${esc(currentBook.pagesRead)}/${esc(currentBook.totalPages)} pág</div>
          <div class="wh-progress-bar" style="margin-top:5px">
            <div class="wh-progress-fill" style="width:${Math.round((currentBook.pagesRead / currentBook.totalPages) * 100)}%;background:var(--primary)"></div>
          </div>
        </div>`
      : `<p class="leit-no-book">Nenhum livro em leitura.<br><a href="#" onclick="navTo('biblioteca');return false" style="color:var(--primary);font-size:.78rem">Adicionar livro →</a></p>`;

    const headHTML = `
      <div class="tool-card-head">
        <span class="tool-card-head-label">${config.icon} Leitura</span>
        <span class="leit-streak-badge">🔥 ${esc(streak)}</span>
      </div>`;

    // Sem livro em leitura não há o que registrar: só a opção de adicionar um.
    // Páginas já lidas hoje (livro recém-concluído) continuam à vista, com a
    // recompensa, sem os botões de registro.
    if (!currentBook && todayAmt === 0) {
      el.innerHTML = headHTML + bookHTML;
      return;
    }

    let statusHTML;
    if (claimed) {
      statusHTML = `<span class="wh-goal-met">✅ Meta concluída · 🔥 ${esc(streak)} ${streak === 1 ? 'dia' : 'dias'}</span>`;
    } else if (goalMet) {
      statusHTML = `<div class="wh-mission-ready">
        <span class="wh-mission-label">⚔️ Pronta · +${xpReward} XP</span>
        <button class="btn btn-primary btn-sm wh-claim-btn" onclick="leituraClaim()">Receber recompensa</button>
      </div>`;
    } else {
      statusHTML = `<span class="wh-goal-pending">faltam ${esc(remaining)} ${config.unit} · +${xpReward} XP</span>`;
    }

    el.innerHTML = `${headHTML}
      ${bookHTML}
      <div class="leit-separator"></div>
      <div class="leit-daily-label">☀️ Meta diária</div>
      <div class="wh-progress-wrap" style="margin-bottom:8px">
        <div class="wh-progress-bar">
          <div class="wh-progress-fill" style="width:${Math.round(pct * 100)}%;background:${barColor}"></div>
        </div>
        <div class="wh-progress-label">
          <span>${esc(todayAmt)} / ${esc(goal)} ${config.unit}</span>
          ${statusHTML}
        </div>
      </div>
      ${currentBook ? `<div class="wh-actions">
        ${config.presets.map(p => `
          <button class="btn btn-ghost btn-sm wh-preset-btn" onclick="leituraAdd(${p})">
            ${config.icon} +${p}
          </button>`).join('')}
      </div>
      <div class="wh-custom-row">
        <input type="number" id="leitura-custom-amt" class="wh-custom-input"
          min="1" max="${config.manualMax}" step="1" inputmode="numeric" placeholder="ex: 15"
          onkeydown="if(event.key==='Enter'){event.preventDefault();leituraAddManual()}"/>
        <span class="wh-custom-unit">${config.unit}</span>
        <button class="btn btn-primary btn-sm wh-custom-btn" onclick="leituraAddManual()">+</button>
      </div>` : ''}`;
  }

  return { render };
}
