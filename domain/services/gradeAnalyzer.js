/**
 * Regra de Negócio #9 — Análise de Notas
 *
 * Limiares de desempenho:
 *   ≥ 70% → bom   (verde)
 *   50-69% → médio (amarelo)
 *   < 50%  → baixo (vermelho)
 */

/**
 * Calcula o percentual de acerto de uma nota.
 * @param {{ value: number, maxValue: number }} grade
 * @returns {number} inteiro 0-100
 */
export const gradePct = (grade) => Math.round((grade.value / grade.maxValue) * 100);

/**
 * Retorna a classe CSS e cor correspondente ao percentual.
 * @param {number} pct
 * @returns {{ cls: string, color: string }}
 */
export function gradeLevel(pct) {
  if (pct >= 70) return { cls: 'gd-good', color: 'var(--success)' };
  if (pct >= 50) return { cls: 'gd-avg',  color: 'var(--yellow)'  };
  return              { cls: 'gd-low',  color: 'var(--warn)'    };
}

/**
 * Agrupa notas por matéria e calcula a média percentual de cada uma.
 * @param {import('../entities/grade.js').Grade[]} grades
 * @returns {Record<string, { avg: number, count: number, lastDate: string, lastScore: string }>}
 */
export function groupGradesBySubject(grades) {
  const bySubject = {};

  grades.forEach(g => {
    if (!bySubject[g.subject]) {
      bySubject[g.subject] = { total: 0, count: 0, lastDate: '', lastScore: '' };
    }
    const entry = bySubject[g.subject];
    entry.total += gradePct(g);
    entry.count++;
    if (!entry.lastDate || g.date > entry.lastDate) {
      entry.lastDate  = g.date;
      entry.lastScore = `${g.value}/${g.maxValue}`;
    }
  });

  const result = {};
  Object.entries(bySubject).forEach(([subj, d]) => {
    result[subj] = {
      avg:       Math.round(d.total / d.count),
      count:     d.count,
      lastDate:  d.lastDate,
      lastScore: d.lastScore,
    };
  });

  return result;
}
