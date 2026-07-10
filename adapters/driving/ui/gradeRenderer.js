import { gradePct, gradeLevel, groupGradesBySubject } from '../../../domain/services/gradeAnalyzer.js';
import { esc, fmtD } from '../../../shared/utils.js';

/**
 * @param {{ getState, useCases: { gradeUC } }} ctx
 */
export function createGradeRenderer({ getState, useCases }) {
  const { gradeUC } = useCases;

  function showView() {
    document.getElementById('wizard').classList.add('hidden');
    document.getElementById('sched-view').style.display  = 'none';
    const calEl = document.getElementById('calendar-view');
    if (calEl) calEl.style.display = 'none';
    document.getElementById('grades-view').style.display = 'block';

    const dateEl = document.getElementById('grd-date');
    if (dateEl && !dateEl.value) dateEl.value = fmtD(new Date());

    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function render() {
    const { grades, tasks } = getState();

    // Monta lista de matérias únicas (notas + tarefas)
    const subjSet = new Set(grades.map(g => g.subject));
    tasks.forEach(t => { if (t.name.trim()) subjSet.add(t.name.trim()); });
    const subjects = [...subjSet];

    // Datalist para autocomplete
    const dl = document.getElementById('grd-subjects-list');
    if (dl) dl.innerHTML = subjects.map(s => `<option value="${esc(s)}">`).join('');

    // Filtro
    const filterSel    = document.getElementById('grd-filter');
    const activeFilter = filterSel ? filterSel.value : 'all';
    if (filterSel) {
      filterSel.innerHTML = `<option value="all">Todas as matérias</option>` +
        subjects.map(s =>
          `<option value="${esc(s)}"${activeFilter === s ? ' selected' : ''}>${esc(s)}</option>`
        ).join('');
    }

    // Cards de resumo por matéria
    const summaryEl = document.getElementById('grade-summary');
    if (summaryEl) {
      if (grades.length === 0) {
        summaryEl.innerHTML = '<p style="color:var(--muted);font-size:.85rem">Nenhuma nota registrada ainda.</p>';
      } else {
        const bySubject = groupGradesBySubject(grades);
        summaryEl.innerHTML = Object.entries(bySubject).map(([subj, d]) => {
          const lvl  = gradeLevel(d.avg);
          const fill = Math.min(d.avg, 100);
          return `<div class="grade-card ${lvl.cls}" onclick="setGradeFilter('${esc(subj)}')">
            <div class="gc-pct" style="color:${lvl.color}">${d.avg}%</div>
            <div class="gc-subject">${esc(subj)}</div>
            <div class="gc-info">${d.count} avaliação(ões)</div>
            <div class="gc-bar"><div class="gc-fill" style="width:${fill}%;background:${lvl.color}"></div></div>
            <div class="gc-last">Última: ${d.lastScore}</div>
          </div>`;
        }).join('');
      }
    }

    // Histórico filtrado
    const histEl = document.getElementById('grade-history');
    if (!histEl) return;

    const filtered = activeFilter === 'all'
      ? grades
      : grades.filter(g => g.subject === activeFilter);

    if (filtered.length === 0) {
      histEl.innerHTML = `<p style="color:var(--muted);font-size:.85rem;padding:4px 0">
        Nenhuma nota${activeFilter !== 'all' ? ' para esta matéria' : ''} registrada.
      </p>`;
      return;
    }

    histEl.innerHTML = filtered.map(g => {
      const pct  = gradePct(g);
      const lvl  = gradeLevel(pct);
      const fill = Math.min(pct, 100);
      const dateFormatted = g.date
        ? new Date(g.date + 'T00:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
        : '—';
      return `
        <div class="grade-entry ${lvl.cls}">
          <div class="ge-strip" style="background:${lvl.color}"></div>
          <div class="ge-body">
            <div class="ge-top">
              <div class="ge-left">
                <div class="ge-subject">${esc(g.subject)}</div>
                <div class="ge-score">${g.value} de ${g.maxValue} pontos</div>
              </div>
              <div class="ge-right">
                <span class="ge-pct ${lvl.cls}-text">${pct}%</span>
                <span class="ge-date">${dateFormatted}</span>
                <button class="del-btn" style="position:static;width:24px;height:24px;font-size:.75rem"
                        onclick="removeGrade('${g.id}')">✕</button>
              </div>
            </div>
            <div class="ge-bar"><div class="ge-fill" style="width:${fill}%;background:${lvl.color}"></div></div>
          </div>
        </div>`;
    }).join('');
  }

  /** Lê o formulário de nota e chama gradeUC.addGrade() */
  function submitForm() {
    const subject  = document.getElementById('grd-subject').value.trim();
    const value    = parseFloat(document.getElementById('grd-value').value);
    const maxValue = parseFloat(document.getElementById('grd-max').value) || 10;
    const date     = document.getElementById('grd-date').value;

    const ok = gradeUC.addGrade({ subject, value, maxValue, date });
    if (ok) {
      document.getElementById('grd-subject').value = '';
      document.getElementById('grd-value').value   = '';
      render();
    }
  }

  function setFilter(subject) {
    const sel = document.getElementById('grd-filter');
    if (sel) { sel.value = subject; render(); }
  }

  return { showView, render, submitForm, setFilter };
}
