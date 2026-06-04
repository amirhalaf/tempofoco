/**
 * Adapter de saída: implementa Notifier usando um elemento #toast no DOM.
 *
 * @returns {import('../../application/ports/notifier.js').Notifier}
 */
export function createDomNotifier() {
  function notify(message, type = 'ok') {
    const toast = document.getElementById('toast');
    if (!toast) return;

    toast.textContent    = message;
    toast.className      = `toast toast-${type}`;
    toast.style.display  = 'block';

    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
      toast.style.display = 'none';
    }, 3500);
  }

  return { notify };
}
