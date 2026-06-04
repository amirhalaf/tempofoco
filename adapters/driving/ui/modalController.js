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

  function collapseAll() {
    document.querySelectorAll('.day-card').forEach(c => c.classList.add('collapsed'));
  }

  function expandAll() {
    document.querySelectorAll('.day-card').forEach(c => c.classList.remove('collapsed'));
  }

  function toggleDay(header) {
    header.closest('.day-card').classList.toggle('collapsed');
  }

  return { openModal, closeModal, collapseAll, expandAll, toggleDay };
}
