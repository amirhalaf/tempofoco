/**
 * Análise de notas por matéria (N1/N2/N3).
 *
 * Limiares baseados na média mínima configurável (minAvg):
 *   media >= minAvg          → aprovado
 *   minAvg - media <= 1      → recuperação
 *   abaixo disso             → reprovado
 */

/**
 * Calcula a média das notas informadas (ignora null/undefined).
 * @param {{ n1: number|null, n2: number|null, n3: number|null }} note
 * @returns {number|null}
 */
/**
 * @param {{ n1, n2, n3 }} note
 * @param {'media'|'soma'} mode — 'media' divide pelo nº de notas; 'soma' retorna a soma direta
 * @returns {number|null}
 */
export function calcMedia({ n1, n2, n3 }, mode = 'media') {
  const vals = [n1, n2, n3].filter(v => v !== null && v !== undefined && !isNaN(Number(v)));
  if (!vals.length) return null;
  const sum = vals.reduce((acc, v) => acc + Number(v), 0);
  return mode === 'soma' ? sum : sum / vals.length;
}

/**
 * Determina o status com base na média e na média mínima para aprovação.
 * @param {number|null} media
 * @param {number} minAvg - média mínima para aprovação
 * @returns {'aprovado'|'recuperacao'|'reprovado'|null}
 */
export function calcStatus(media, minAvg = 7) {
  if (media === null || media === undefined) return null;
  if (media >= minAvg) return 'aprovado';
  if (minAvg - media <= 1) return 'recuperacao';
  return 'reprovado';
}

/**
 * Calcula quantos pontos faltam para atingir a média mínima.
 * @param {number|null} media
 * @param {number} minAvg
 * @returns {number} — 0 se já aprovado
 */
export function calcFalta(media, minAvg) {
  if (media === null || media === undefined) return minAvg;
  return Math.max(0, +(minAvg - media).toFixed(2));
}
