/**
 * Controlador de modais, toasts e collapse de cards de dia.
 * Não depende de estado — apenas manipula classes CSS.
 */
export function createModalController() {

  function openModal() {
    document.getElementById('confirm-modal').classList.add('open');
  }

  function closeModal() {
    document.getElementById('confirm-modal').classList.remove('open');
  }

  /** Recolhe/expande o card e mantém aria-expanded do cabeçalho igual ao que aparece (AUD-09). */
  function _setCollapsed(card, collapsed) {
    card.classList.toggle('collapsed', collapsed);
    card.querySelector('.day-head')?.setAttribute('aria-expanded', String(!collapsed));
  }

  function collapseAll() {
    document.querySelectorAll('.day-card').forEach(c => _setCollapsed(c, true));
  }

  function expandAll() {
    document.querySelectorAll('.day-card').forEach(c => _setCollapsed(c, false));
  }

  function toggleDay(header) {
    const card = header.closest('.day-card');
    _setCollapsed(card, !card.classList.contains('collapsed'));
  }

  return { openModal, closeModal, collapseAll, expandAll, toggleDay };
}
