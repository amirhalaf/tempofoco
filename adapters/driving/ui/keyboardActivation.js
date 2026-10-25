/**
 * AUD-09 — Enter e Espaço acionam os blocos compostos com role="button"
 * (cabeçalho do dia, células do calendário, cards/linhas de livro).
 * Botões nativos (<button>) já fazem isso sozinhos e são ignorados aqui.
 *
 * Um único ouvinte no documento cobre também o HTML redesenhado pelos
 * renderers. preventDefault() impede que o Espaço role a página.
 *
 * @param {Document} doc
 */
export function installKeyboardActivation(doc) {
  doc.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const el = e.target;
    if (!el || el.tagName === 'BUTTON' || el.getAttribute?.('role') !== 'button') return;
    e.preventDefault();
    if (!e.repeat) el.click();
  });
}
